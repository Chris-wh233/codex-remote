### Feature: Archived thread list and restore API

#### Prerequisites / setup

- Codex CLI app-server supports `thread/list` and `thread/unarchive`.
- At least one archived thread exists in the active `CODEX_HOME`.

#### Actions

1. Send `thread/list` through `/codex-api/rpc` with `archived:true`, `limit:50`, `sortKey:"updated_at"`, and `modelProviders:[]`.
2. If the response has `nextCursor`, repeat with that cursor and a bounded page size.
3. Choose one returned thread id and send `thread/unarchive` with that `threadId`.
4. List archived and unarchived threads again.

#### Expected results

- Archived listing uses its own cursor and does not alter the active thread-list cursor.
- The restored id disappears from `archived:true` results.
- The restored id appears in `archived:false` results without direct filesystem moves.
- No archived-list request occurs during normal app startup before the archive surface is opened.

#### Rollback / cleanup

- Re-archive the restored test thread with `thread/archive`.
