using System.IO.Pipes;
using System.Security.Principal;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kritado;

internal sealed partial class AssistantClient
{
    private async Task<JsonObject> SendAsync(object request, CancellationToken token)
    {
        var profile = AssistantIdentity.Profile();
        if (!AssistantIdentity.Enabled(profile)) return Error("disabled");
        var client = AssistantIdentity.ClientPath();
        if (client.Length == 0) return Error("denied");
        var credential = AssistantIdentity.Credential(profile, connectionId, client);
        using var pipe = new NamedPipeClientStream(".", AssistantIdentity.PipeName(profile),
            PipeDirection.InOut, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly,
            TokenImpersonationLevel.Identification);
        try { await pipe.ConnectAsync(300, token); }
        catch (TimeoutException)
        {
            if (credential.Length == 0 || !AssistantIdentity.Launch(profile)) return Error("app_closed");
            await pipe.ConnectAsync(7000, token);
        }
        if (!AssistantIdentity.IsServer(pipe.SafePipeHandle) || !AssistantIdentity.Enabled(profile))
            return Error("denied");
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { connectionId, client, credential, request }, Json);
        await pipe.WriteAsync(bytes, token);
        await pipe.WriteAsync("\n"u8.ToArray(), token);
        return await ReadAsync(pipe, token);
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
                return ReadResult(bytes.AsSpan(0, end));
            }
            count += n;
        }
        return Error("unavailable");
    }
}
