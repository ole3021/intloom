# Managing Model Connections: provider {#provider}

`provider` manages service addresses, authorization, and available models. Once a connection is ready, use [config](config.md) to choose models for a Loom.

## Choose a Template and Connect {#connect}

Check templates and existing connections first. This sequence uses a work account with an API key:

```sh
intloom provider catalog
intloom provider catalog openai_api_key
intloom provider list
intloom provider add openai_api_key --id work --name Work
intloom provider login openai_api_key work
intloom provider show openai_api_key work
intloom provider models openai_api_key work
```

`openai_api_key` is the template type, `work` the connection ID, and `Work` the display name. Omit `--id` to generate an ID. Check the destination before authorizing. Enter the key only at the hidden prompt. If you see **System credential storage is unavailable**, [check the system credential store](../../guide/faq.md#credentials) before retrying.

Scripts can pipe a trusted secret manager's output directly to `intloom provider login TYPE INSTANCE --stdin --json`. Keep keys out of arguments and configuration files. For a subscription requiring browser sign-in, use a terminal:

```sh
intloom provider add openai_subscription --id personal
intloom provider login openai_subscription personal
intloom provider models openai_subscription personal --refresh --json
```

## Check Available Models {#catalog}

The connection template sets the destination and access method. Use the same `add`, `login` and `models` commands above with the type for your account.

| Type | Authorization | Default model list |
| --- | --- | --- |
| `minimax_china_api_key` | MiniMax China API key | Built-in Responses models, subject to account access |
| `opencode_zen_api_key` | OpenCode Zen API key | Chat models available to the key, excluding the free tier reserved for OpenCode |
| `openai_api_key` | OpenAI API key | Built-in models for the selected protocol, subject to account access |
| `openai_subscription` | ChatGPT browser sign-in | Models visible to the signed-in account |

Zen and ChatGPT sign-in request the account catalog once after authorization. If sync fails, keep the login and retry the catalog separately with `--refresh` on `show` or `models`.

| `result.catalogStatus` | Account catalog state |
| --- | --- |
| `not_loaded` | No list loaded in this service session |
| `synced` | Loaded successfully, possibly empty |
| `stale` | Refresh failed; the previous successful list remains available |
| `error` | Loading failed with no previous list available |

An explicit refresh that fails exits with `1`. Check `result.catalogSource` and the optional `result.catalogError`. Create another connection for a different subscription account.

## Edit Compatible Services and Enabled Models {#edit}

Suppose you have a local compatible service that explicitly allows anonymous access at the following address with these model IDs:

```sh
intloom provider add openai_compatible --id local --base-url http://127.0.0.1:8080/v1 --auth-method none --model team/chat
intloom provider update openai_compatible local --name Lab --model team/chat --model team/review
```

Use `intloom provider catalog TYPE --json` to check the template's `fields` before adding or updating a connection. In the example, `openai_compatible` defaults to `chat_completions`. If the service uses the Responses API, add `--protocol responses`. Include the version path in `--base-url` and leave out credentials, queries, and fragments. Authenticated connections require HTTPS except on loopback addresses.

For `openai_api_key`, `--organization-id ID` and `--project-id ID` select the organization and project at the provider. Check the destination and billing details before signing in. Changing either ID, the service address, or the authentication method can require fresh authorization.

`update` retains unspecified settings. Repeated `--model` options **replace the entire enabled list**. `--no-models` disables all models. `--all-models` resumes following the catalog. Manual connections have no catalog, so the last option clears manual models and their metadata.

To replace one connection's settings, run `intloom provider show TYPE INSTANCE --json`. Save just the `result.config` object to a file, edit it, then run `intloom provider update TYPE INSTANCE --input-file FILE`. Keep file and field options separate.

## Sign Out and Remove a Connection {#remove}

Check which purposes still refer to the connection before using either command:

```sh
intloom provider logout openai_api_key work
intloom provider remove openai_api_key work
```

The first line clears local authorization. The second deletes connection settings. Removing the connection alone leaves credentials in place. Update existing model selections separately.
