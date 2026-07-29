using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace CodexAppWatchdog
{
    internal sealed class HealthProbeResult
    {
        public bool Success { get; private set; }
        public int? StatusCode { get; private set; }
        public TimeSpan Elapsed { get; private set; }
        public string Detail { get; private set; }

        public static HealthProbeResult Healthy(int statusCode, TimeSpan elapsed)
        {
            return new HealthProbeResult
            {
                Success = true,
                StatusCode = statusCode,
                Elapsed = elapsed,
                Detail = "Codex Web 页面可达"
            };
        }

        public static HealthProbeResult Failed(
            int? statusCode,
            TimeSpan elapsed,
            string detail)
        {
            return new HealthProbeResult
            {
                Success = false,
                StatusCode = statusCode,
                Elapsed = elapsed,
                Detail = detail
            };
        }
    }

    internal sealed class EndpointHealthProbe : IDisposable
    {
        private const int MaximumBodyBytes = 64 * 1024;
        private readonly HttpClient client;

        public EndpointHealthProbe()
        {
            HttpClientHandler handler = new HttpClientHandler
            {
                AllowAutoRedirect = true,
                AutomaticDecompression =
                    DecompressionMethods.Deflate | DecompressionMethods.GZip,
                UseProxy = true
            };
            client = new HttpClient(handler)
            {
                Timeout = TimeSpan.FromSeconds(15)
            };
            client.DefaultRequestHeaders.UserAgent.ParseAdd("CodexAppWatchdog/1.0");
            client.DefaultRequestHeaders.CacheControl =
                new System.Net.Http.Headers.CacheControlHeaderValue
                {
                    NoCache = true,
                    NoStore = true
                };
        }

        public async Task<HealthProbeResult> ProbeAsync(
            Uri endpoint,
            CancellationToken cancellationToken)
        {
            if (endpoint == null)
            {
                return HealthProbeResult.Failed(null, TimeSpan.Zero, "缺少检测地址");
            }

            UriBuilder targetBuilder = new UriBuilder(endpoint);
            targetBuilder.Path = "/";
            targetBuilder.Query = "watchdog=" + DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            Stopwatch stopwatch = Stopwatch.StartNew();

            try
            {
                using (HttpResponseMessage response = await client.GetAsync(
                    targetBuilder.Uri,
                    HttpCompletionOption.ResponseHeadersRead,
                    cancellationToken))
                {
                    int statusCode = (int)response.StatusCode;
                    string body = await ReadLimitedBodyAsync(
                        response,
                        cancellationToken);
                    stopwatch.Stop();

                    if (IsHealthyResponse(statusCode, body))
                    {
                        return HealthProbeResult.Healthy(statusCode, stopwatch.Elapsed);
                    }

                    string detail = statusCode < 200 || statusCode >= 400
                        ? "HTTP " + statusCode
                        : "响应不是 Codex Web 页面";
                    return HealthProbeResult.Failed(
                        statusCode,
                        stopwatch.Elapsed,
                        detail);
                }
            }
            catch (TaskCanceledException)
            {
                stopwatch.Stop();
                return HealthProbeResult.Failed(
                    null,
                    stopwatch.Elapsed,
                    cancellationToken.IsCancellationRequested
                        ? "检测已取消"
                        : "连接超时");
            }
            catch (HttpRequestException error)
            {
                stopwatch.Stop();
                return HealthProbeResult.Failed(
                    null,
                    stopwatch.Elapsed,
                    error.GetBaseException().Message);
            }
            catch (Exception error)
            {
                stopwatch.Stop();
                return HealthProbeResult.Failed(
                    null,
                    stopwatch.Elapsed,
                    error.Message);
            }
        }

        internal static bool IsHealthyResponse(int statusCode, string body)
        {
            return statusCode >= 200
                && statusCode < 400
                && !string.IsNullOrEmpty(body)
                && body.IndexOf(
                    "<title>Codex Web</title>",
                    StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static async Task<string> ReadLimitedBodyAsync(
            HttpResponseMessage response,
            CancellationToken cancellationToken)
        {
            using (Stream stream = await response.Content.ReadAsStreamAsync())
            using (MemoryStream buffer = new MemoryStream())
            {
                byte[] chunk = new byte[4096];
                while (buffer.Length < MaximumBodyBytes)
                {
                    int remaining = MaximumBodyBytes - (int)buffer.Length;
                    int read = await stream.ReadAsync(
                        chunk,
                        0,
                        Math.Min(chunk.Length, remaining),
                        cancellationToken);
                    if (read == 0)
                    {
                        break;
                    }
                    buffer.Write(chunk, 0, read);
                }

                return Encoding.UTF8.GetString(buffer.ToArray());
            }
        }

        public void Dispose()
        {
            client.Dispose();
        }
    }
}
