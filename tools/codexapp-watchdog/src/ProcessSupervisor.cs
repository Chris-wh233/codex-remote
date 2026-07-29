using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace CodexAppWatchdog
{
    internal static class TunnelOutputParser
    {
        private static readonly Regex TunnelPattern = new Regex(
            @"Tunnel:\s+(https://[a-zA-Z0-9-]+\.trycloudflare\.com)\b",
            RegexOptions.Compiled | RegexOptions.IgnoreCase);

        private static readonly Regex BindPattern = new Regex(
            @"Bind:\s+http://0\.0\.0\.0:(\d+)\b",
            RegexOptions.Compiled | RegexOptions.IgnoreCase);

        public static Uri ParseTunnelUrl(string line)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                return null;
            }

            Match match = TunnelPattern.Match(line);
            Uri uri;
            if (!match.Success
                || !Uri.TryCreate(match.Groups[1].Value, UriKind.Absolute, out uri)
                || string.Equals(
                    uri.Host,
                    "api.trycloudflare.com",
                    StringComparison.OrdinalIgnoreCase))
            {
                return null;
            }

            return uri;
        }

        public static int? ParseBoundPort(string line)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                return null;
            }

            Match match = BindPattern.Match(line);
            int port;
            return match.Success
                && int.TryParse(match.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out port)
                ? (int?)port
                : null;
        }
    }

    internal sealed class ProcessSupervisor : IDisposable
    {
        private readonly object sync = new object();
        private Process process;
        private bool stopping;

        public event Action<string> LogLine;
        public event Action<Uri> TunnelUrlDiscovered;
        public event Action<int> BoundPortDiscovered;
        public event Action<int> ProcessExited;

        public bool IsRunning
        {
            get
            {
                lock (sync)
                {
                    return process != null && !process.HasExited;
                }
            }
        }

        public int? ProcessId
        {
            get
            {
                lock (sync)
                {
                    return process != null && !process.HasExited ? (int?)process.Id : null;
                }
            }
        }

        public void Start(LaunchOptions options)
        {
            if (options == null)
            {
                throw new ArgumentNullException("options");
            }

            if (string.IsNullOrWhiteSpace(options.NpxPath) || !File.Exists(options.NpxPath))
            {
                throw new InvalidOperationException("找不到 npx.cmd，请检查启动程序路径。");
            }

            lock (sync)
            {
                if (process != null && !process.HasExited)
                {
                    throw new InvalidOperationException("codexapp 已经在运行。");
                }

                if (process != null)
                {
                    process.Dispose();
                    process = null;
                }

                stopping = false;
                ProcessStartInfo startInfo = CreateStartInfo(options);
                process = new Process();
                process.StartInfo = startInfo;
                process.EnableRaisingEvents = true;
                process.OutputDataReceived += HandleOutputData;
                process.ErrorDataReceived += HandleOutputData;
                process.Exited += HandleExited;

                if (!process.Start())
                {
                    process.Dispose();
                    process = null;
                    throw new InvalidOperationException("无法启动 codexapp。");
                }

                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                RaiseLog("已启动 codexapp，进程 PID " + process.Id + "。");
            }
        }

        public async Task StopAsync()
        {
            Process target;
            lock (sync)
            {
                target = process;
                stopping = true;
            }

            if (target == null)
            {
                return;
            }

            try
            {
                if (!target.HasExited)
                {
                    ProcessStartInfo killInfo = new ProcessStartInfo
                    {
                        FileName = Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.System),
                            "taskkill.exe"),
                        Arguments = "/PID " + target.Id + " /T /F",
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    };

                    using (Process killer = Process.Start(killInfo))
                    {
                        if (killer != null)
                        {
                            await Task.Run(delegate { killer.WaitForExit(10000); });
                        }
                    }

                    await Task.Run(delegate
                    {
                        try
                        {
                            target.WaitForExit(5000);
                        }
                        catch
                        {
                            // The target may already have been disposed by an exit callback.
                        }
                    });
                }
            }
            finally
            {
                lock (sync)
                {
                    if (ReferenceEquals(process, target))
                    {
                        process = null;
                    }
                }

                target.Dispose();
                RaiseLog("codexapp 已停止。");
            }
        }

        private static ProcessStartInfo CreateStartInfo(LaunchOptions options)
        {
            const string script =
                "$ErrorActionPreference='Stop';" +
                "$launchArgs=@('--yes','codexapp','--port',$env:CODEXAPP_WATCHDOG_PORT," +
                "'--sandbox-mode','workspace-write','--approval-policy','on-request','--no-open');" +
                "if($env:CODEXAPP_WATCHDOG_TUNNEL -eq '1'){" +
                "$launchArgs+=@('--tunnel','--password',$env:CODEXAPP_WATCHDOG_PASSWORD)" +
                "}else{" +
                "$launchArgs+='--no-tunnel';" +
                "if([string]::IsNullOrEmpty($env:CODEXAPP_WATCHDOG_PASSWORD)){" +
                "$launchArgs+='--no-password'}else{" +
                "$launchArgs+=@('--password',$env:CODEXAPP_WATCHDOG_PASSWORD)}}" +
                "& $env:CODEXAPP_WATCHDOG_NPX @launchArgs;" +
                "exit $LASTEXITCODE";

            string encodedCommand = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
            ProcessStartInfo startInfo = new ProcessStartInfo
            {
                FileName = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.System),
                    "WindowsPowerShell\\v1.0\\powershell.exe"),
                Arguments = "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand "
                    + encodedCommand,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };

            startInfo.EnvironmentVariables["CODEXAPP_WATCHDOG_NPX"] = options.NpxPath;
            startInfo.EnvironmentVariables["CODEXAPP_WATCHDOG_PORT"] =
                options.Port.ToString(CultureInfo.InvariantCulture);
            startInfo.EnvironmentVariables["CODEXAPP_WATCHDOG_TUNNEL"] =
                options.UseTunnel ? "1" : "0";
            startInfo.EnvironmentVariables["CODEXAPP_WATCHDOG_PASSWORD"] =
                options.Password ?? string.Empty;
            return startInfo;
        }

        private void HandleOutputData(object sender, DataReceivedEventArgs eventArgs)
        {
            string line = eventArgs.Data;
            if (string.IsNullOrWhiteSpace(line))
            {
                return;
            }

            RaiseLog(line);

            Uri tunnelUrl = TunnelOutputParser.ParseTunnelUrl(line);
            if (tunnelUrl != null)
            {
                Action<Uri> handler = TunnelUrlDiscovered;
                if (handler != null)
                {
                    handler(tunnelUrl);
                }
            }

            int? boundPort = TunnelOutputParser.ParseBoundPort(line);
            if (boundPort.HasValue)
            {
                Action<int> handler = BoundPortDiscovered;
                if (handler != null)
                {
                    handler(boundPort.Value);
                }
            }
        }

        private void HandleExited(object sender, EventArgs eventArgs)
        {
            Process exitedProcess = sender as Process;
            int exitCode = -1;
            try
            {
                if (exitedProcess != null)
                {
                    exitCode = exitedProcess.ExitCode;
                }
            }
            catch
            {
                // Keep the fallback exit code when Windows no longer exposes it.
            }

            bool wasStopping;
            bool isCurrentProcess;
            lock (sync)
            {
                wasStopping = stopping;
                isCurrentProcess = ReferenceEquals(process, exitedProcess);
            }

            if (isCurrentProcess && !wasStopping)
            {
                RaiseLog("codexapp 意外退出，退出码 " + exitCode + "。");
                Action<int> handler = ProcessExited;
                if (handler != null)
                {
                    handler(exitCode);
                }
            }
        }

        private void RaiseLog(string line)
        {
            Action<string> handler = LogLine;
            if (handler != null)
            {
                handler(line);
            }
        }

        public void Dispose()
        {
            Process target;
            lock (sync)
            {
                target = process;
                process = null;
                stopping = true;
            }

            if (target != null)
            {
                target.Dispose();
            }
        }
    }
}
