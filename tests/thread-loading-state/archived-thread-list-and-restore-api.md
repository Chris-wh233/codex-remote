### Feature: Archived thread list, restore API, and permanent delete

#### Prerequisites / setup

- Codex CLI app-server supports `thread/list` and `thread/unarchive`.
- At least two archived test threads exist in the active `CODEX_HOME`.
- One archived test thread is disposable and can be permanently deleted.

#### Actions

1. Send `thread/list` through `/codex-api/rpc` with `archived:true`, `limit:50`, `sortKey:"updated_at"`, and `modelProviders:[]`.
2. If the response has `nextCursor`, repeat with that cursor and a bounded page size.
3. Choose one returned thread id and send `thread/unarchive` with that `threadId`.
4. List archived and unarchived threads again.
5. Open the sidebar `Archived` entry and confirm the `#/archived` route renders the archived groups.
6. Filter by title, preview, project name, and cwd, then clear the filter.
7. Restore one row and confirm it disappears from the archived page and appears in the active sidebar without navigating away.
8. While the archived page remains open, archive or restore a thread from another connected client.
9. Click `Delete` on the disposable archived row, confirm the button changes to `Confirm`, then click it again.
10. Verify the deleted row disappears from the archived page.
11. Refresh the archived page and confirm the deleted row does not return.
12. Verify the page in light and dark themes at 1440x900, 375x812, and 768x1024.

#### Expected results

- Archived listing uses its own cursor and does not alter the active thread-list cursor.
- Archived listing does not include active imported sessions from `.codex/sessions`.
- The restored id disappears from `archived:true` results.
- The restored id appears in `archived:false` results without direct filesystem moves.
- No archived-list request occurs during normal app startup before the archive surface is opened.
- Opening the archive surface issues one initial bounded archived-list request and no per-row detail requests.
- External `thread/archived` and `thread/unarchived` notifications refresh the open archived page without a manual reload.
- The archived page reuses the app's existing notification stream; notification bursts are debounced and do not create another WebSocket or SSE connection.
- Permanent delete first requires inline confirmation and cannot be triggered by one click.
- Permanent delete removes the archived session file, local title cache entry, pinned-thread cache entry, and `state_5.sqlite` thread row when that database exists.
- Search, restore/delete controls, paths, titles, and timestamps do not overlap or overflow at the tested viewports.

#### Rollback / cleanup

- Re-archive the restored test thread with `thread/archive`.
- No rollback is available for the permanently deleted disposable archived thread.
