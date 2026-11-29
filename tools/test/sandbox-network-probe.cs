using System;
using System.IO;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text;

// Benign FakeNet-NG probe. Only loopback and a documentation address are used.
internal static class SandboxNetworkProbe
{
    private const int TimeoutMs = 2500;

    private static void Main()
    {
        foreach (var address in new[] { IPAddress.Loopback, IPAddress.Parse("192.0.2.10") })
        {
            Run("DNS", address, 53, ProbeDns);
            Run("HTTP", address, 80, (ip, port) => ProbeHttp(ip, port, false));
            Run("HTTPS", address, 443, (ip, port) => ProbeHttp(ip, port, true));
            Run("TCP", address, 49471, ProbeTcp);
            Run("UDP", address, 49472, (ip, port) => SendUdp(ip, port, Encoding.ASCII.GetBytes("kovan-probe-udp")));
        }
    }

    private static void Run(string protocol, IPAddress address, int port, Func<IPAddress, int, int> probe)
    {
        Console.WriteLine("{0}\t{1}\t{2}\tattempt", protocol, address, port);
        try
        {
            Console.WriteLine("{0}\t{1}\t{2}\tresponse\t{3}", protocol, address, port, probe(address, port));
        }
        catch (Exception error)
        {
            Console.WriteLine("{0}\t{1}\t{2}\tfailed\t{3}", protocol, address, port, error.GetBaseException().Message);
        }
    }

    private static TcpClient Connect(IPAddress address, int port)
    {
        var client = new TcpClient(AddressFamily.InterNetwork);
        try
        {
            var connection = client.ConnectAsync(address, port);
            if (!connection.Wait(TimeoutMs)) throw new TimeoutException("Connect timed out");
            client.ReceiveTimeout = TimeoutMs;
            client.SendTimeout = TimeoutMs;
            return client;
        }
        catch
        {
            client.Dispose();
            throw;
        }
    }

    private static int ProbeHttp(IPAddress address, int port, bool tls)
    {
        using (var client = Connect(address, port))
        using (var transport = client.GetStream())
        {
            if (!tls) return WriteHttp(transport, address);

            // Only this test connection accepts FakeNet's simulated TLS certificate.
            using (var stream = new SslStream(transport, true, (sender, certificate, chain, errors) => true))
            {
                stream.AuthenticateAsClient("kovan-probe.invalid", null, SslProtocols.Tls12, false);
                return WriteHttp(stream, null);
            }
        }
    }

    private static int WriteHttp(Stream stream, IPAddress downloadAddress)
    {
        var request = Encoding.ASCII.GetBytes("GET /kovan-probe HTTP/1.1\r\nHost: kovan-probe.invalid\r\nConnection: close\r\n\r\n");
        stream.Write(request, 0, request.Length);
        if (downloadAddress == null) return ReadResponse(stream);

        using (var response = new MemoryStream())
        {
            var buffer = new byte[4096];
            int count;
            while (response.Length < 65536 && (count = stream.Read(buffer, 0, buffer.Length)) > 0)
                response.Write(buffer, 0, count);

            var bytes = response.ToArray();
            var headers = Encoding.ASCII.GetString(bytes);
            var bodyOffset = headers.IndexOf("\r\n\r\n", StringComparison.Ordinal) + 4;
            if (bodyOffset > 3 && bytes.Length > bodyOffset && headers.StartsWith("HTTP/1.", StringComparison.Ordinal))
            {
                var body = new byte[bytes.Length - bodyOffset];
                Buffer.BlockCopy(bytes, bodyOffset, body, 0, body.Length);
                var path = Path.Combine(Path.GetTempPath(), "kovan-probe-" + downloadAddress + ".bin");
                File.WriteAllBytes(path, body);
                using (var sha256 = SHA256.Create())
                {
                    var hash = BitConverter.ToString(sha256.ComputeHash(body)).Replace("-", "");
                    Console.WriteLine("HTTP\t{0}\t80\tfile-written\t{1}\t{2}", downloadAddress, path, hash);
                }
            }
            return bytes.Length;
        }
    }

    private static int ProbeTcp(IPAddress address, int port)
    {
        using (var client = Connect(address, port))
        using (var stream = client.GetStream())
        {
            var request = Encoding.ASCII.GetBytes("kovan-probe-tcp\r\n");
            stream.Write(request, 0, request.Length);
            return ReadResponse(stream);
        }
    }

    private static int ReadResponse(Stream stream)
    {
        var response = new byte[1024];
        return stream.Read(response, 0, response.Length);
    }

    private static int ProbeDns(IPAddress address, int port)
    {
        using (var request = new MemoryStream())
        {
            var header = new byte[] { 0x4b, 0x56, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0 };
            request.Write(header, 0, header.Length);
            foreach (var label in new[] { "kovan-probe", "invalid" })
            {
                var bytes = Encoding.ASCII.GetBytes(label);
                request.WriteByte((byte)bytes.Length);
                request.Write(bytes, 0, bytes.Length);
            }
            var aRecord = new byte[] { 0, 0, 1, 0, 1 };
            request.Write(aRecord, 0, aRecord.Length);
            return SendUdp(address, port, request.ToArray());
        }
    }

    private static int SendUdp(IPAddress address, int port, byte[] request)
    {
        using (var client = new UdpClient(AddressFamily.InterNetwork))
        {
            client.Client.ReceiveTimeout = TimeoutMs;
            client.Connect(address, port);
            client.Send(request, request.Length);
            var remote = new IPEndPoint(IPAddress.Any, 0);
            return client.Receive(ref remote).Length;
        }
    }
}
