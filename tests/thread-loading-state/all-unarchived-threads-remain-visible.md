### Feature: All unarchived threads remain visible

#### Prerequisites / setup

- At least one unarchived thread belongs to a configured workspace root.
- At least one unarchived thread belongs to an unregistered or moved project path.
- Optionally include a projectless chat with an empty cwd.

#### Actions

1. Start the app and wait for the active thread list to finish loading.
2. Expand the project and chat sections in the sidebar.
3. Confirm configured workspace projects retain their saved order.
4. Locate the unregistered or moved project thread and the projectless chat.
5. Refresh the page and repeat the visibility check.

#### Expected results

- Every thread returned by `thread/list` with `archived:false` remains visible.
- Workspace roots affect project disambiguation, placeholders, and ordering only.
- Unregistered or path-mismatched projects are not removed from the sidebar.
- No additional thread-list request is introduced by the visibility change.

#### Rollback / cleanup

- Archive any temporary test threads and remove temporary workspace roots.
