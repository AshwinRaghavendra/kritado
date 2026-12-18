// Offline peer for the Mac wire contract. Uses only an ephemeral local socket,
// a synthetic key and a test task. No native shim, app profile or Keychain.
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Kritado;

const string caller = "/Applications/Example Client/bin/codex";
const string title = "Pack the books 🌅";
string id = Guid.NewGuid().ToString("D");
var helper = new AssistantClient(id);
var key = RandomNumberGenerator.GetBytes(32);
var request = new { tool = "add_task", args = new { title, requestId = Guid.NewGuid().ToString("D") } };
using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(12));
var token = deadline.Token;

static void Check(bool condition, string label)
{
    if (!condition) throw new InvalidOperationException(label);
}

// A relative address also works in Windows sandboxes with a long TEMP path.
Directory.CreateDirectory(".build");
var path = Path.Combine(".build", "wire-" + Path.GetRandomFileName());
bool bound = false;
try
{
    using var listener = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
    var address = new UnixDomainSocketEndPoint(path);
    listener.Bind(address);
    bound = true;
    listener.Listen(1);
    byte[]? replay = null;

    async Task Test(string mode)
    {
        using var socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
        await socket.ConnectAsync(address, token);
        using var peer = await listener.AcceptAsync(token);
        using var server = new NetworkStream(peer);
        using var client = new NetworkStream(socket);
        using var reader = new StreamReader(server, Encoding.ASCII);
        using var call = CancellationTokenSource.CreateLinkedTokenSource(token);
        var result = helper.ExchangeAsync(client, key, caller, request, call.Token);

        var challenge = (await reader.ReadLineAsync(token))!.Split(':');
        Check(challenge.Length == 2 && challenge[0] == "C1" &&
            Convert.FromBase64String(challenge[1]).Length == 32, "Bad challenge");
        if (mode == "cancel")
        {
            call.Cancel();
            try { await result; throw new Exception("Ignored cancellation"); }
            catch (OperationCanceledException) when (call.IsCancellationRequested) { return; }
        }

        string nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        byte[] Derive(string label) => HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(
            label + ":" + challenge[1] + ":" + nonce));
        var proof = Derive("S1");
        if (mode == "bad proof") proof[0] ^= 1;
        string hello = "S1:" + nonce + ":" + Convert.ToBase64String(proof);
        if (mode == "oversized hello") hello = new string('a', 129);
        if (mode == "CRLF") hello += "\r";
        await server.WriteAsync(Encoding.ASCII.GetBytes(hello[..3]), token);
        await server.WriteAsync(Encoding.ASCII.GetBytes(hello[3..] + "\n"), token);

        if (mode is "bad proof" or "oversized hello" or "CRLF")
        {
            try { Check((await result)["error"]?.GetValue<string>() == "denied", "Accepted wrong host"); }
            catch (InvalidDataException) when (mode != "bad proof") { }
            socket.Shutdown(SocketShutdown.Send);
            Check(await reader.ReadLineAsync(token) == null, "Sent request to unverified peer");
            return;
        }

        string line = (await reader.ReadLineAsync(token))!;
        Check(line.StartsWith("Q1:", StringComparison.Ordinal) && !line.Contains("Pack"), "Plaintext request");
        using var aes = new AesGcm(Derive("K1"), 16);
        var payload = Convert.FromBase64String(line[3..]);
        var clear = new byte[payload.Length - 28];
        aes.Decrypt(payload[..12], payload[12..^16], payload[^16..], clear, "Q1"u8);
        using var envelope = JsonDocument.Parse(clear);
        var json = envelope.RootElement;
        Check(json.GetProperty("connectionId").GetString() == id && json.GetProperty("client").GetString() == caller,
            "Wrong connection or parent");
        Check(json.GetProperty("request").GetRawText() == JsonSerializer.Serialize(request, AssistantClient.Json),
            "Request changed in transit");

        byte[] body = mode switch
        {
            "oversized reply" => new byte[256 * 1024 + 1],
            "denied" => """{"ok":false,"error":"denied"}"""u8.ToArray(),
            "duplicate" => """{"ok":true,"ok":false}"""u8.ToArray(),
            _ => JsonSerializer.SerializeToUtf8Bytes(new { ok = true, title })
        };
        var iv = RandomNumberGenerator.GetBytes(12);
        var tag = new byte[16];
        var encrypted = new byte[body.Length];
        aes.Encrypt(iv, body, encrypted, tag, "R1"u8);
        byte[] response = [..iv, ..encrypted, ..tag];
        if (mode == "valid") replay = response;
        if (mode == "replay") response = replay!;
        if (mode == "reflected") response = payload;
        if (mode == "tampered") response[^1] ^= 1;
        await server.WriteAsync(Encoding.ASCII.GetBytes("R1:" + Convert.ToBase64String(response) + "\n"), token);
        try
        {
            var reply = await result;
            if (mode == "valid") Check(reply["title"]?.GetValue<string>() == title, "Lost reply");
            else if (mode == "denied") Check(reply["error"]?.GetValue<string>() == "denied", "Lost denial");
            else Check(mode == "oversized reply" && reply["ok"]?.GetValue<bool>() == false, "Accepted " + mode);
        }
        catch (AuthenticationTagMismatchException) when (mode is "tampered" or "replay" or "reflected") { }
        catch (JsonException) when (mode == "duplicate") { }
    }

    foreach (var mode in new[] { "valid", "denied", "bad proof", "oversized hello", "CRLF", "tampered",
        "reflected", "replay", "duplicate", "oversized reply", "cancel" }) await Test(mode);
    Console.WriteLine("Mac helper socket, mutual authentication, encryption, replay, limits and cancellation passed.");
}
finally
{
    if (bound) File.Delete(path);
}
