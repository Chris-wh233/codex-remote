# CodexApp Watchdog

CodexApp Watchdog is a Windows companion program for starting `codexapp`,
monitoring its TryCloudflare URL, and recovering the exact process tree that it
started.

The program does not install a service, request administrator privileges,
modify the registry, or change `PATH`. Non-secret settings are stored in:

```text
%LOCALAPPDATA%\CodexAppWatchdog\settings.json
```

The CodexApp password is kept only in process memory and is never written to
the settings file or event log.

## Build

Run from Windows PowerShell:

```powershell
& .\tools\codexapp-watchdog\build.ps1
```

The executable is written to:

```text
tools\codexapp-watchdog\artifacts\CodexAppWatchdog.exe
```

No .NET SDK is required. The build uses the C# compiler included with Windows
.NET Framework.

## Runtime behavior

- Start `npx --yes codexapp` with the selected port.
- Require a password when TryCloudflare is enabled.
- Keep the password only for the current Watchdog process.
- Capture the actual local port and generated `trycloudflare.com` URL.
- Stop only the process tree started by Watchdog.
- Check both localhost and the public URL for a real Codex Web page.
- Retry one failed probe after 10 seconds before restarting.
- Restart at most five times in a rolling 30-minute window.
- Pause automatic recovery instead of entering an unlimited restart loop.

The monitoring interval is configurable from 1 to 120 minutes. Each probe is
bounded by a 15-second timeout and reads at most 64 KiB of response data.

GitHub publication is added in the next implementation stage.
