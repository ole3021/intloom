# 管理模型服务连接：provider {#provider}

`provider` 管理服务地址、账号授权和可选的模型。连接准备好后，再用 [config](/zh/docs/cli/commands/config) 决定哪个 Loom 用哪个模型。

## 选择模板并连接账号 {#connect}

先查可用模板和已保存的连接。下面以使用 API Key 的工作账号为例：

```sh
intloom provider catalog
intloom provider catalog openai_api_key
intloom provider list
intloom provider add openai_api_key --id work --name Work
intloom provider login openai_api_key work
intloom provider show openai_api_key work
intloom provider models openai_api_key work
```

`openai_api_key` 是模板类型，`work` 是连接 ID，`Work` 是显示名称。省略 `--id` 时自动生成 ID。登录前核对服务地址，只在隐藏输入提示中输入密钥。如果看到 **System credential storage is unavailable**，请先[检查系统凭据库](/zh/docs/guide/faq#credentials)再重试。

脚本可以把可信密钥管理工具的输出直接传给 `intloom provider login TYPE INSTANCE --stdin --json`。不要把密钥写入参数或配置文件。需要在浏览器登录的订阅账号请在终端操作：

```sh
intloom provider add openai_subscription --id personal
intloom provider login openai_subscription personal
intloom provider models openai_subscription personal --refresh --json
```

## 核对可用模型 {#catalog}

选择连接模板后即可使用预设地址和授权方式。把上面 `add`、`login` 和 `models` 命令中的类型换成与账号对应的类型。

| 类型 | 授权方式 | 默认模型列表 |
| --- | --- | --- |
| `minimax_china_api_key` | MiniMax China API Key | 内置 Responses 模型，实际访问权限取决于账号 |
| `opencode_zen_api_key` | OpenCode Zen API Key | 密钥可用的对话模型，排除仅供 OpenCode 使用的免费模型 |
| `openai_api_key` | OpenAI API Key | 所选协议的内置模型，实际访问权限取决于账号 |
| `openai_subscription` | 在浏览器登录 ChatGPT | 登录账号可见的模型 |

Zen 和 ChatGPT 在授权成功后会自动同步一次账号模型。同步失败时，保留登录，使用 `show` 或 `models` 的 `--refresh` 单独重试。

| `result.catalogStatus` | 账号清单状态 |
| --- | --- |
| `not_loaded` | 本次服务启动后尚未读取 |
| `synced` | 已成功读取，清单可能为空 |
| `stale` | 刷新失败，仍保留上次成功读取的清单 |
| `error` | 读取失败，也没有可用的旧清单 |

主动刷新失败的退出码为 `1`。检查 `result.catalogSource` 和可能提供的 `result.catalogError`。换用另一个订阅账号时新建连接。

## 管理兼容服务和启用范围 {#edit}

假设本机已经有一个允许匿名访问的兼容服务，地址和模型 ID 如下：

```sh
intloom provider add openai_compatible --id local --base-url http://127.0.0.1:8080/v1 --auth-method none --model team/chat
intloom provider update openai_compatible local --name Lab --model team/chat --model team/review
```

添加或修改连接前，用 `intloom provider catalog TYPE --json` 查看模板的 `fields`。上例中的 `openai_compatible` 默认使用 `chat_completions`。如果服务使用 Responses API，请加上 `--protocol responses`。`--base-url` 要包含版本路径，不能带凭据、查询参数或片段标识。需要授权的连接必须使用 HTTPS，本机回环地址除外。

使用 `openai_api_key` 时，可以用 `--organization-id ID` 和 `--project-id ID` 指定服务商侧的组织和项目。登录前请核对服务地址和计费归属。更改组织、项目、服务地址或授权方式后，可能需要重新授权。

`update` 保留未指定的设置。重复 `--model` 会**替换整个启用清单**。`--no-models` 停用全部；`--all-models` 恢复跟随清单。手动连接没有清单可供跟随，后一个选项会清除手填模型及其信息。

要替换某个连接的全部设置，请先运行 `intloom provider show TYPE INSTANCE --json`。只把 `result.config` 里的对象保存到文件，修改后执行 `intloom provider update TYPE INSTANCE --input-file FILE`。不要混用文件和逐项编辑选项。

## 退出账号和删除连接 {#remove}

先检查有哪些用途仍引用这个连接，再根据需要操作：

```sh
intloom provider logout openai_api_key work
intloom provider remove openai_api_key work
```

第一行清除本机授权，第二行删除连接设置。只执行第二行会保留凭据。原来的模型选择也需要单独调整。
