# Managing AI Service Connections {#providers}

A connection records how to reach an AI service. You can create separate work and personal connections to the same service and choose the right account for each task.

Press Space, open **Settings**, and use `Tab` to switch to **Connections**. Press `/` to search by name, then `Enter` to finish searching. Highlight a connection and press `Enter` again to view its details and available actions.

## Create or Repair a Connection {#connect}

- Choose the new connection option for guided connection and model setup. Press `n` to create just the connection.
- Press `a` on an existing connection to authorize it. Confirm the destination and account before signing in. Create a new connection for a different subscription account.
- Press `u` to reread local settings. To ask the service for an updated account catalog, open the connection and select **Refresh account models**.

Account sign-in can succeed even if the model list fails to sync. A stale list is read-only. You can retry the sync separately.

## Manage Available Models {#enabled}

Press `m` on a connection. Search with `/`, then press `Enter` to return to the list. Use `f` to cycle through all, enabled, or referenced models. Press `Enter` to toggle a model, `n` to enter a model ID where allowed, and `s` to save. If prompted, review the affected settings before confirming with `y`.

Filtering hides some rows but preserves their selections. Once you switch to an explicit list, newly listed models won't be enabled automatically. Press `g` to [assign enabled models to purposes](models.md).

## Before Disabling or Removing a Connection {#remove}

Check which purposes still use the connection. The preview covers Global and the current scope only. Other projects or Looms might use the same connection. Switch those purposes to another account first.

To clear local authorization, sign out in connection details before pressing `x` to remove the connection. Removing a connection alone leaves authorization data and saved model selections in place.
