using System.IO.Pipes;
using System.Security.Principal;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Kritado;

// The host enforces the same limits independently. Reject malformed requests before waking it.
internal sealed record ToolSpec(string Name, string Cli, string Description, JsonElement InputSchema)
{
    public JsonElement Fields => InputSchema.GetProperty("properties");
    public bool Write => Fields.TryGetProperty("requestId", out _) && Name != "get_request_status";
    public bool Valid(IDictionary<string, JsonElement> args)
    {
        foreach (var key in InputSchema.GetProperty("required").EnumerateArray())
            if (!args.ContainsKey(key.GetString()!)) return false;

        foreach (var (key, value) in args)
        {
            if (!Fields.TryGetProperty(key, out var spec)) return false;
            if (spec.GetProperty("type").GetString() == "integer")
            {
                if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var n) ||
                    n < spec.GetProperty("minimum").GetInt32() ||
                    n > spec.GetProperty("maximum").GetInt32()) return false;
                continue;
            }
            if (value.ValueKind != JsonValueKind.String || spec.GetProperty("type").GetString() != "string")
                return false;
            var text = value.GetString()!;
            if (string.IsNullOrWhiteSpace(text) ||
                (spec.TryGetProperty("maxLength", out var max) && text.Length > max.GetInt32()) ||
                (spec.TryGetProperty("minLength", out var min) && text.Length < min.GetInt32()) ||
                (spec.TryGetProperty("enum", out var choices) && !choices.EnumerateArray().Any(c => c.GetString() == text)) ||
                (spec.TryGetProperty("pattern", out var re) &&
                 (text.EndsWith('\n') || !Regex.IsMatch(text, re.GetString()!, RegexOptions.NonBacktracking))))
                return false;
        }
        return true;
    }
}

internal sealed class AssistantClient(string connectionId)
{
    internal const int MaxRequest = 64 * 1024;
    private const int MaxReply = 256 * 1024;
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.General)
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowDuplicateProperties = false,
        MaxDepth = 16,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    private readonly SemaphoreSlim pending = new(1);
    internal static JsonObject Error(string code) => new() { ["ok"] = false, ["error"] = code };

    public async Task<JsonObject> CallAsync(ToolSpec? spec, IDictionary<string, JsonElement> args, CancellationToken token)
    {
        if (spec == null || !spec.Valid(args)) return Error("invalid_arguments");
        var request = new { tool = spec.Name, args };
        if (JsonSerializer.SerializeToUtf8Bytes(request, Json).Length > MaxRequest) return Error("too_large");
        if (!pending.Wait(0)) return Error("busy");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(35));
        try
        {
            var profile = AssistantIdentity.Profile();
            if (!AssistantIdentity.Enabled(profile)) return Error("disabled");
            var client = AssistantIdentity.ClientPath();
            if (client.Length == 0) return Error("denied");
            var credential = AssistantIdentity.Credential(profile, connectionId, client);
            using var pipe = new NamedPipeClientStream(".", AssistantIdentity.PipeName(profile),
                PipeDirection.InOut, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly,
                TokenImpersonationLevel.Identification);
            try { await pipe.ConnectAsync(300, deadline.Token); }
            catch (TimeoutException)
            {
                if (credential.Length == 0 || !AssistantIdentity.Launch(profile)) return Error("app_closed");
                await pipe.ConnectAsync(7000, deadline.Token);
            }
            if (!AssistantIdentity.IsServer(pipe.SafePipeHandle) || !AssistantIdentity.Enabled(profile))
                return Error("denied");
            var bytes = JsonSerializer.SerializeToUtf8Bytes(new { connectionId, client, credential, request }, Json);
            await pipe.WriteAsync(bytes, deadline.Token);
            await pipe.WriteAsync("\n"u8.ToArray(), deadline.Token);
            return await ReadAsync(pipe, deadline.Token);
        }
        catch (OperationCanceledException) { return Error("timeout"); }
        catch (TimeoutException) { return Error("timeout"); }
        catch (Exception) { return Error("unavailable"); }
        finally { pending.Release(); }
    }

    private static async Task<JsonObject> ReadAsync(Stream input, CancellationToken token)
    {
        var bytes = new byte[MaxReply + 1];
        int count = 0;
        while (count < bytes.Length)
        {
            int n = await input.ReadAsync(bytes.AsMemory(count), token);
            if (n == 0) break;
            var end = Array.IndexOf(bytes, (byte)'\n', count, n);
            if (end >= 0)
            {
                var result = JsonNode.Parse(bytes.AsSpan(0, end), documentOptions: new JsonDocumentOptions
                    { MaxDepth = 16, AllowDuplicateProperties = false })?.AsObject();
                if (result?["ok"]?.GetValue<bool>() == true) return result;
                return Error(result?["error"]?.GetValue<string>() ?? "unavailable");
            }
            count += n;
        }
        return Error("unavailable");
    }
}
