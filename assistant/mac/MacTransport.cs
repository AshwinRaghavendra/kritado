using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kritado;

internal sealed partial class AssistantClient
{
    // Only a tool call loads the signed, adjacent shim. MCP discovery never
    // contacts Keychain, starts an app or attempts a connection.
    private static class Identity
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        internal delegate int Resolve([Out] byte[] socket, [Out] byte[] client, [Out] byte[] key);

        static Identity()
        {
            var path = Path.Combine(AppContext.BaseDirectory, "libKritadoMac.dylib");
            var handle = NativeLibrary.Load(path);
            Read = Marshal.GetDelegateForFunctionPointer<Resolve>(
                NativeLibrary.GetExport(handle, "kritado_mac_identity"));
        }

        internal static readonly Resolve Read;
    }

    private static string AbsolutePath(byte[] buffer)
    {
        var end = Array.IndexOf(buffer, (byte)0);
        if (end <= 1 || buffer[0] != '/') throw new InvalidDataException();
        var value = new UTF8Encoding(false, true).GetString(buffer, 0, end);
        if (value.Any(char.IsControl)) throw new InvalidDataException();
        return value;
    }

    private async Task<JsonObject> SendAsync(object request, CancellationToken token)
    {
        var key = GC.AllocateArray<byte>(32, pinned: true);
        try
        {
            var path = new byte[104];
            var caller = new byte[4096];
            var status = Identity.Read(path, caller, key);
            if (status != 0) return Error(status switch
            {
                1 => "disabled", 2 => "denied", 4 => "socket_path_too_long", _ => "unavailable"
            });
            var endpoint = new UnixDomainSocketEndPoint(AbsolutePath(path));
            var client = AbsolutePath(caller);
            using var socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
            try { await socket.ConnectAsync(endpoint, token); }
            catch (SocketException e) when (!token.IsCancellationRequested)
            {
                return Error(e.SocketErrorCode == SocketError.AccessDenied ? "denied" : "app_closed");
            }
            using var stream = new NetworkStream(socket);
            return await ExchangeAsync(stream, key, client, request, token);
        }
        finally { CryptographicOperations.ZeroMemory(key); }
    }

    // One call per socket. Authenticate the host before transmitting user data.
    // Each session has a fresh key. Direction labels prevent reflecting a
    // request back to the client as its reply.
    internal async Task<JsonObject> ExchangeAsync(Stream stream, byte[] key, string client,
        object request, CancellationToken token)
    {
        string nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        await stream.WriteAsync(Encoding.ASCII.GetBytes("C1:" + nonce + "\n"), token);
        var hello = (await ReadLineAsync(stream, 128, token)).Split(':');
        if (hello.Length != 3 || hello[0] != "S1" || Decode(hello[1]).Length != 32)
            return Error("denied");

        string nonces = nonce + ":" + hello[1];
        byte[] Derive(string role) => HMACSHA256.HashData(key, Encoding.ASCII.GetBytes(role + ":" + nonces));
        if (!CryptographicOperations.FixedTimeEquals(Derive("S1"), Decode(hello[2]))) return Error("denied");

        var session = Derive("K1");
        try
        {
            using var aes = new AesGcm(session, 16);
            var json = JsonSerializer.SerializeToUtf8Bytes(new { connectionId, client, request }, Json);
            var box = new byte[12 + json.Length + 16];
            var iv = box.AsSpan(0, 12);
            RandomNumberGenerator.Fill(iv);
            aes.Encrypt(iv, json, box.AsSpan(12, json.Length), box.AsSpan(12 + json.Length), "Q1"u8);
            string line = "Q1:" + Convert.ToBase64String(box);
            if (line.Length > 100 * 1024) return Error("too_large");
            await stream.WriteAsync(Encoding.ASCII.GetBytes(line + "\n"), token);

            string reply = await ReadLineAsync(stream, 350 * 1024, token);
            if (!reply.StartsWith("R1:", StringComparison.Ordinal)) return Error("unavailable");
            var sealedReply = Decode(reply[3..]);
            int size = sealedReply.Length - 28;
            if (size < 1 || size > MaxReply) return Error("unavailable");
            var plain = new byte[size];
            aes.Decrypt(sealedReply.AsSpan(0, 12), sealedReply.AsSpan(12, size),
                sealedReply.AsSpan(12 + size), plain, "R1"u8);
            return ReadResult(plain);
        }
        finally { CryptographicOperations.ZeroMemory(session); }
    }

    private static byte[] Decode(string text)
    {
        var bytes = Convert.FromBase64String(text);
        if (Convert.ToBase64String(bytes) != text) throw new InvalidDataException();
        return bytes;
    }

    private static async Task<string> ReadLineAsync(Stream stream, int limit, CancellationToken token)
    {
        var bytes = new byte[limit + 1];
        int count = 0;
        while (count < bytes.Length)
        {
            int n = await stream.ReadAsync(bytes.AsMemory(count), token);
            if (n == 0) throw new EndOfStreamException();
            int end = count + n;
            for (; count < end; count++)
            {
                if (bytes[count] == '\n' && count + 1 == end)
                    return Encoding.ASCII.GetString(bytes, 0, count);
                if (bytes[count] < 33 || bytes[count] > 126) throw new InvalidDataException();
            }
        }
        throw new InvalidDataException();
    }
}
