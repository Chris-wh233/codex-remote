# CodexApp Watchdog

CodexApp Watchdog is a Windows companion program for starting `codexapp`,
capturing its TryCloudflare URL, and stopping the exact process tree that it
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

## Current scope

- Start `npx --yes codexapp` with the selected port.
- Require a password when TryCloudflare is enabled.
- Keep the password only for the current Watchdog process.
- Capture the actual local port and generated `trycloudflare.com` URL.
- Stop only the process tree started by Watchdog.

Tunnel health monitoring, guarded restart, and GitHub publication are added in
the next implementation stages.
