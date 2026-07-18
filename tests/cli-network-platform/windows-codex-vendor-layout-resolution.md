### Feature: Windows Codex vendor layout resolution

#### Prerequisites / setup

- Windows with `@openai/codex` installed globally.
- A release using either the current `vendor/x86_64-pc-windows-msvc/bin` and `codex-path` layout or the legacy `codex` and `path` layout.
- `CODEXUI_CODEX_COMMAND` and `CODEXUI_RG_COMMAND` are unset for automatic resolution coverage.

#### Actions

1. Run `codexapp --no-open --no-tunnel` without command override environment variables.
2. Confirm startup reaches the Codex app-server instead of reinstalling the CLI or reporting that the binary is unavailable.
3. Open a project and use a file-search flow that invokes the bundled ripgrep executable.
4. Repeat with a legacy Codex package layout when a compatible fixture or installation is available.

#### Expected results

- Current packages resolve `bin/codex.exe` and `codex-path/rg.exe` automatically.
- Legacy packages continue to resolve `codex/codex.exe` and `path/rg.exe`.
- No persistent command override environment variable is required.

#### Rollback / cleanup

- Stop the local `codexapp` process.
- Restore any temporarily swapped Codex package fixture or installation.
