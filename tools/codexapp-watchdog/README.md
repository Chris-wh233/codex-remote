# CodexApp Watchdog

CodexApp Watchdog is an interactive terminal program for Windows and Linux. It
starts `codexapp`, verifies the local page and TryCloudflare URL, and restarts
only the process tree it created when the tunnel fails twice in succession.

There is no GUI, service installation, registry change, scheduled task, or
background daemon. Healthy checks are silent and the `watchdog>` prompt remains
available while monitoring runs.

## Requirements

- Node.js 18 or newer with `npx`.
- A working `codexapp` package.
- `cloudflared` available to `codexapp` when tunnel mode is enabled.
- Optional: authenticated GitHub CLI (`gh`) for remote URL publication.

No build step or project dependency installation is required.

## Run

Windows PowerShell or Command Prompt:

```powershell
.\tools\codexapp-watchdog\windows\run.cmd
```

Linux:

```bash
./tools/codexapp-watchdog/linux/run.sh
```

The common entry point also works on both systems:

```bash
node tools/codexapp-watchdog/watchdog.mjs
```

At the prompt, run:

```text
help
start
status
interval 3
check
stop
quit
```

`help <command>` shows command-specific usage. `start` asks for a hidden
password when tunnel mode is enabled. The password is cached only for the
current Watchdog process and reused after an automatic restart.

To start without a password prompt, provide the password for the new process only:

Windows PowerShell:

```powershell
$env:CODEXAPP_WATCHDOG_PASSWORD='your password'
.\tools\codexapp-watchdog\windows\run.cmd --start
```

Linux:

```bash
CODEXAPP_WATCHDOG_PASSWORD='your password' ./tools/codexapp-watchdog/linux/run.sh --start
```

The entry point reads and deletes that variable from its own environment. It
does not persist the password.

## Configuration

Use runtime commands to change persistent non-secret settings:

```text
set port 5900
set tunnel on
set npx auto
interval 5
```

Port, tunnel, and `npx` settings can be changed only while stopped. The interval
can be changed while running and immediately replaces the pending timer.

Default config paths:

- Windows: `%LOCALAPPDATA%\CodexAppWatchdog\config.json`
- Linux: `$XDG_CONFIG_HOME/codexapp-watchdog/config.json`, or
  `~/.config/codexapp-watchdog/config.json`

Use `config` to display the active path and non-secret settings. Use
`--config <path>` for a different file. The password is never included.

## Monitoring And Recovery

- Startup schedules a check even if `codexapp` never prints a Tunnel URL.
- Each cycle performs at most one localhost request and one public request.
- A response is healthy only when it is HTTP 2xx/3xx and contains the Codex Web
  page title.
- Requests time out after 15 seconds and read at most 64 KiB.
- Checks never overlap and successful periodic checks produce no output.
- The first failure is silent and is retried after 10 seconds.
- The second consecutive failure prints one timestamped notice and restarts the
  recorded process tree.
- Automatic recovery pauses after five restarts in a rolling 30-minute window.

`check` is an explicit diagnostic command, so it prints that probe's result.

## Remote URL Publication

A dedicated private GitHub repository is the recommended remote observation
target. It avoids storing SMTP credentials and provides a small auditable JSON
file. Watchdog delegates authentication to `gh`; it never reads or stores a
GitHub token.

Authenticate first:

```bash
gh auth login
```

Then configure Watchdog:

```text
set github-repo owner/private-repository
set github-branch main
set github-file status/codexapp-tunnel.json
github-test
```

A verified new URL writes `online`; a controlled stop writes `offline`. Normal
checks do not create commits. To disable publication, run:

```text
set github-repo off
```

Installing `gh` is an optional persistent host change. Use your OS package
manager if it is absent, and use the matching uninstall command to roll it back.
`gh auth logout` removes the GitHub CLI login created for this feature.

## Safety Boundaries

- Stop and recovery target only the PID started by Watchdog and its descendants.
- Windows uses scoped `taskkill /PID <recorded-pid> /T /F`; Linux signals the
  detached process group with `SIGTERM`, then `SIGKILL` only after a timeout.
- The program never searches for and kills all Node or `cloudflared` processes.
- Child stdout and stderr are consumed internally for `Bind:` and `Tunnel:`
  state. The latest 30 lines are retained in memory for diagnostics, not logged.
- GitHub is contacted only for explicit verification/publication, a newly
  verified URL, or a controlled offline transition.

## Tests

```bash
node --test tools/codexapp-watchdog/tests/watchdog.test.mjs
```
