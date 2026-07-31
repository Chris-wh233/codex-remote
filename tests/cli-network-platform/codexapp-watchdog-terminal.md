### Feature: Cross-Platform CodexApp Watchdog Terminal

#### Prerequisites

- Windows 10/11 or a current Linux distribution.
- Node.js 18 or newer, `npx`, a working `codexapp`, and `cloudflared`.
- Optional: authenticated `gh` and a dedicated private GitHub repository.

#### Steps

1. Run `windows\run.cmd` on Windows or `./linux/run.sh` on Linux from
   `tools/codexapp-watchdog`.
2. Run `help`, `help set`, `status`, and `config`; confirm no password appears.
3. Run `set tunnel on`, then `start` with an empty password and confirm startup
   is rejected. Run `start` again and enter a password.
4. Leave the terminal open through one healthy interval. Confirm no periodic
   health log is printed and the `watchdog>` prompt still accepts commands.
5. Run `interval 1`, then `status`; confirm the interval and next check changed.
6. Run `check`; confirm this explicit check prints local and tunnel results.
7. Stop only the `cloudflared` child belonging to the Watchdog process tree.
8. Confirm the first failed probe is silent. After the 10-second confirmation
   probe, confirm one timestamped failure notice appears and codexapp restarts.
9. Confirm the new URL appears and no password prompt is shown during recovery.
10. Configure `github-repo`, `github-branch`, and `github-file`; run
    `github-test`, then `publish`.
11. Confirm the private repository file contains `online`, the verified URL,
    and a UTC timestamp. Run `stop` and confirm it changes to `offline` with a
    null URL.
12. Run `node --test tools/codexapp-watchdog/tests/watchdog.test.mjs`.

#### Expected Results

- Windows and Linux launch the same `watchdog.mjs` logic.
- Tunnel mode cannot start without a password, and the password is not persisted.
- The prompt remains interactive while healthy checks run silently.
- One transient failure does not restart codexapp; two consecutive failures do.
- Only the process tree launched by Watchdog is stopped.
- Recovery pauses after five automatic restarts in 30 minutes.
- Only a healthy new URL is published; healthy periodic probes create no commits.
- Automated tests pass command parsing, URL validation, config redaction,
  recovery policy, startup detection, and supervised child handling.

#### Rollback/Cleanup

- Run `stop`, then `quit`.
- Delete only the Watchdog config file shown by `config` to reset settings.
- Run `gh auth logout` if the GitHub CLI login was created only for this test.
- Uninstall `gh` with the same package manager used to install it, if applicable.
