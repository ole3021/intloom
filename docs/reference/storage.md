# context.storage: Key-Value Storage {#storage}

`context.storage` stores [JSON values](data.md) under string keys. All methods return promises. The default scope is the current Run. To share data between Runs of this Loom, pass `{ scope: "loom" }` on every relevant operation.

## Methods {#methods}

| Call | Resolved value and behavior |
| --- | --- |
| `get(key, options?)` | `JsonValue \| undefined`. A missing key returns `undefined` without checking another scope |
| `set(key, value, options?)` | `void`. Inserts or replaces the entire value |
| `delete(key, options?)` | `void`. Removes the key if present |
| `list(options?)` | `{ entries, nextCursor? }`. Each entry contains `key` and `value` |

`StorageOptions.scope` is `"run"` or `"loom"`. Keys must be valid UTF-8 strings. `StorageSet` is the SDK type for passing the setter to another function. Stored `null` remains distinct from a missing key.

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    await context.storage.set("review:round", 1);
    const page = await context.storage.list({ prefix: "review:", limit: 10 });
    return page.entries;
  },
});
```

## Listing Keys {#list}

`list` also accepts a `prefix` (default `""`), `limit` (1–1000, default 100), and `cursor`. Keys are ordered by binary comparison. If `nextCursor` is present, pass it unmodified as `cursor` with the same store, scope, and prefix. A cursor marks a position. Concurrent writes can affect subsequent pages.

## Data Lifetime {#scope}

Managed versions of a standalone Loom share one Loom Store. An import preserves the global installation's data identity. When existing values need conversion, declare [shared Store migrations](../../skills/loom-develop/references/package.md#shared-store-migrations). Kernel applies them to a copy and retains the previous version. Historical results and per-Run data stay unchanged.

Run data survives finalization and is available on continuation. A fresh Run starts with a separate Run store. Rebuilding a local Loom at the same canonical path retains its Loom store.

For a project-only Loom the real project root and package name identify the shared Store. Changing versions or installation sources keeps that identity. A different root or a new Kernel data directory starts fresh at the selected build's migration baseline. Keep durable business data in project files so the Loom can rebuild internal state after a move or clone. Existing data still requires explicit migration.

Keep credentials out of both stores. Keep transient files in [tempDir](context.md#info) and use [fs.write with deliver](fs.md#save) for deliverables. The CLI has no command to clear all data for a single Loom.
