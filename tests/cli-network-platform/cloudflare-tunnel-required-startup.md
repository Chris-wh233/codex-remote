### Cloudflare tunnel required startup

Explicit `--tunnel` startup treats Cloudflare tunnel creation as required, while automatic tunnel startup can still fall back to local-only mode.

#### Prerequisites
- `cloudflared` is installed.
- The target port is free.
- A test environment can temporarily block Cloudflare quick tunnel creation or run with `cloudflared` unavailable.

#### Actions
1. Start `codexapp --port 5900 --tunnel --password test --sandbox-mode workspace-write --approval-policy on-request`.
2. Confirm the printed `Tunnel:` value is a generated quick tunnel hostname, not `https://api.trycloudflare.com`.
3. Temporarily make `cloudflared` unavailable, then start with explicit `--tunnel`.
4. Start without an explicit tunnel flag in an environment that auto-enables tunnel and make `cloudflared` unavailable.
5. Start with a working tunnel, then stop the `cloudflared` child process while leaving `codexapp` running.

#### Expected results
- Explicit `--tunnel` exits with `Tunnel required but not started` if no valid tunnel URL is created.
- Automatic tunnel startup logs `Tunnel not started` and keeps the local app available.
- `https://api.trycloudflare.com` is never printed as the user-facing `Tunnel:` URL.
- If the `cloudflared` process exits after startup, the terminal warns that remote access is no longer available.

#### Rollback / cleanup
- Stop any test `codexapp` or `cloudflared` processes.
