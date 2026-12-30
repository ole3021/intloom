# loom.yaml：Loom 声明 {#manifest}

在包根目录声明协议、入口、用途、工作目录要求和资源。以 Meeting Notes 为例：

```yaml
loomProtocol: "0.8"
name: Meeting Notes
description: Turn meeting text into reviewed Markdown minutes and a short summary.
entry: ./main.ts
permissions:
  - input.read
  - storage.create
```

## 字段 {#fields}

| 名称 | 类型、默认值与用途 |
| --- | --- |
| `loomProtocol` | 必填字符串 `"0.8"`，保留引号 |
| `name` | 非空显示名称，去掉首尾空白 |
| `entry` 或 `entries` | 必须二选一。单个入口用模块引用，`"0.8"` 还支持非空的具名操作映射 |
| `defaultEntry?` | 调用方省略 `--entry` 时使用的入口 ID，必须是 `entries` 中的键。不能与 `entry` 同用 |
| `description?` | 给使用者看的用途说明 |
| `mapInput?` | 直接导出 Code 或 Agent 时可用的输入适配函数引用。包装这两类组件时在 `entry()` 中声明。Workflow 禁止入口适配器 |
| `agent?` | 可选的主 Agent 定义引用。当前不能据此开启对话式运行 |
| `usage?` | `standalone`（默认）或 `project`。后者需要在项目中启用 |
| `requireWorkDir?` | 布尔值，默认 `false`。独立 Loom 设为 `true` 后需要可用的指定或已保存目录 |
| `permissions?` | `input.read`、`storage.create` 组成的数组，源码默认 `[]` |
| `output?` | Code 的静态输出声明，默认 `{}`。见[文件交付](/zh/docs/reference/files#declared) |
| `resources?` | 相对文件或目录路径数组，默认 `[]` |
| `migrations?` | 在 `"0.8"` 中用完整的包版本号指定[共享 Store 迁移模块](/zh/skills/loom-develop/references/package#shared-store-migrations)。按 SemVer 顺序追加 |

不要在 YAML 里写 `input`、`inputSchema` 或旧版 `execution.scope`。输入由[入口模块](/zh/docs/reference/entry)声明。

## 具名入口 {#entries}

```yaml
loomProtocol: "0.8"
name: Notes
usage: project
defaultEntry: query
entries:
  ingest: ./ingest.ts
  query: ./main.ts#query
  lint:
    name: Check notes
    description: List broken references.
    entry: ./checks.ts#lint
```

设置 `defaultEntry: query` 后，即使 `ingest` 排在首位，`run` 也会默认执行 `query`。传入 `--entry lint` 可以改为执行检查。若 `defaultEntry` 指向不存在的 ID，或与 `entry` 同时出现，检查和构建都会失败。

只有一个入口时会自动选中它。`entries` 中只有一项时保留该项的 ID。多个入口都没设为默认时，调用方需要选择一项。分发带默认入口的 Loom 前，请核对[版本要求](/zh/docs/reference/versions#update)。

每个键既是稳定的 ID，也是包的具名导出。用 ASCII 字母、`_` 或 `$` 开头，后续可包含字母、数字、`_` 或 `$`。不能使用保留的 `default` 和 `__proto__`。省略 `name` 时，界面显示 ID。单独声明 `entry` 时，ID 为 `main`。

每项可以直接写模块引用，也可以写对象。对象必填 `entry`，可选 `name`、`description`、`mapInput` 和 `output`。使用 `entries` 时，把适配器和输出写在对应入口下。每项操作可独立定义输入、工具和步骤名。设置、权限、资源、迁移和共享数据属于整个包。参阅[可运行的示例](/zh/docs/develop/entry#operations)。

## 模块引用 {#modules}

引用从 `./` 开始，指向包内 `.ts` 或 `.mts` 实现。`./main.ts` 选择默认导出，`./main.ts#review` 选择名为 `review` 的导出。不能用包名、URL、声明文件或指向包外的路径。`entry`、`agent` 和 `mapInput` 各自引用的值必须符合对应类型。

## 资源和权限摘要 {#resources}

普通资源需显式列出，例如 `resources: ["./resources/template.md"]`。根目录的 `README.md` 存在时默认收录。选中的 [Skill](/zh/docs/reference/skills) 单独收录。避免符号链接、`..`、反斜杠、通配符、空目录和会被 npm 忽略的内容。不能把根目录的 `dist/` 当作输入。

默认 `LoomInput` 支持选择文件，构建摘要会包含 `input.read`。自定义输入要读取使用者的文件时应显式声明。权限摘要用于说明预期行为，当前没有按此隔离进程或逐次授权。
