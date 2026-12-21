# loom.yaml：Loom 声明 {#manifest}

源码包根目录的 `loom.yaml` 选择公开入口，声明用途、工作目录要求和资源。新包使用 `0.7`。以下是 Meeting Notes 仍受支持的 `0.6` 声明：

```yaml
schemaVersion: "0.6"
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
| `schemaVersion` | 字符串 `"0.7"` 或 `"0.6"`，请保留引号 |
| `name` | 非空显示名称，去掉首尾空白 |
| `entry` | 指向公开入口的模块引用 |
| `description?` | 给使用者看的用途说明 |
| `fromEntryInput?` | 直接导出组件时可用的输入适配函数引用。使用 `entry()` 时在代码中声明 |
| `agent?` | 可选的主 Agent 定义引用。当前不能据此开启对话式运行 |
| `usage?` | `standalone`（默认）或 `project`。后者需要在项目中启用 |
| `requireWorkDir?` | 布尔值，默认 `false`。独立 Loom 设为 `true` 后需要可用的指定或已保存目录 |
| `permissions?` | `input.read`、`storage.create` 组成的数组，源码默认 `[]` |
| `output?` | Code 的静态输出声明，默认 `{}`。见[文件交付](/zh/docs/reference/files#declared) |
| `resources?` | 相对文件或目录路径数组，默认 `[]` |
| `migrations?` | 在 `"0.7"` 中用完整的包版本号指定[共享 Store 迁移模块](/zh/docs/loom-authoring/references/package#shared-store-migrations)。按 SemVer 顺序追加 |

不要在 YAML 里写 `input`、`inputSchema` 或旧版 `execution.scope`。输入由[入口模块](/zh/docs/reference/entry)声明。

## 模块引用 {#modules}

引用从 `./` 开始，指向包内 `.ts` 或 `.mts` 实现。`./main.ts` 选择默认导出，`./main.ts#review` 选择名为 `review` 的导出。不能用包名、URL、声明文件或指向包外的路径。`entry`、`agent` 和 `fromEntryInput` 各自引用的值必须符合对应类型。

## 资源和权限摘要 {#resources}

普通资源需显式列出，例如 `resources: ["./resources/template.md"]`。根目录的 `README.md` 存在时默认收录。选中的 [Skill](/zh/docs/reference/skills) 单独收录。避免符号链接、`..`、反斜杠、通配符、空目录和会被 npm 忽略的内容。不能把根目录的 `dist/` 当作输入。

默认 `LoomInput` 支持选择文件，构建摘要会包含 `input.read`。自定义输入要读取使用者的文件时应显式声明。权限摘要用于说明预期行为，当前没有按此隔离进程或逐次授权。
