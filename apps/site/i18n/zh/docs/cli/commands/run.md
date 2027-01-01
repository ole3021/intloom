# 启动任务：run {#run}

`intloom run` 默认等待结果。在交互终端里，你可以查看进度、直接回答问题，完成后查看业务结论和实际写入的文件。有些 Loom 会说明无法交付的原因，不生成文件。

如果缺少模型配置，在交互终端中执行提示的 `intloom open` 命令，选择操作，按 `m` [配置模型](/zh/docs/guide/models)，然后重新执行原命令。

如果想在服务受理后立即拿到回执，请加 `--detach`。用 `runId` [等待结果](/zh/docs/cli/commands/result#wait)，用 `requestId` [查询提交回执](/zh/docs/cli/commands/receipt)。下面两条命令分别启动一次运行。

```sh
intloom run @intloom/hello-loom --field nickname=Ada
intloom run @intloom/hello-loom --field nickname=Lin --detach
```

- `--json` 也会等待，只输出一个对象，不会提问。需要立即拿到 JSON 回执时，使用 `--detach --json`。从 0.8 迁移时，请去掉 `run` 的 `--wait`。
- 使用重定向、`--input-file -` 或 `--json` 时，遇到待答问题，命令以退出码 `3` 返回。用问题编号执行 [answer](/zh/docs/cli/commands/answer)，再用 `intloom wait RUN_ID` 等待。如果回执提示需要续跑，请先执行 [resume](/zh/docs/cli/commands/cancel-resume)。暂缓后仍用原来的问题编号作答。
- 按 `Ctrl+C` 只退出前台。任务可能继续运行并产生费用。用 `intloom wait RUN_ID` 重新等待，或用 `intloom cancel RUN_ID` 请求取消。

## 选择要运行的 Loom {#target}

`intloom run --source DIR` 先构建源码，再等待完成或需要处理的情况。构建失败即停止提交，即使已有 `dist/`。`usage: project` 需要加 `--project ROOT`，并事先用 `project add` 绑定同一份 `dist/`。运行不会初始化项目或更改绑定。`intloom runs --project ROOT` 按真实项目目录筛选。

下面几行是不同的启动方式，每执行一行都会尝试创建新任务：

```sh
intloom run --package @intloom/hello-loom --field nickname=Ada
intloom run @intloom/hello-loom --field nickname=Ada
intloom run ./my-greeting/dist --prompt Ada
```

直接在 `run` 后写目标时，CLI 会先检查当前目录下是否有同名路径，即使目标看起来像包名或带有版本号。例如，若 `./@intloom/hello-loom` 存在，第二条命令会选中这个路径。要运行已安装的包，请用第一条命令。

| 写法 | 选择规则 |
| --- | --- |
| `--package NAME` | 只用已安装的版本。独立 Loom 可写成 `--package NAME@VERSION`。项目专用 Loom 使用不带版本的包名和 `--project DIR` |
| `./path` | 明确指定本地构建目录 |
| `NAME`，无同名路径 | 优先使用默认版本，其次导入完整的全局安装，最后按 npm 配置的标签安装 |
| `NAME@VERSION`，无同名路径 | 使用或获取指定版本，与其他版本共存。即使首次运行也不会设置或更换默认版本 |

位置参数、`--package` 与 `--source` 三选一。如果提示使用 [loom upgrade](/zh/docs/cli/commands/loom#upgrade)，请升级后再试。已安装的版本若需要迁移共享数据，先用 `loom use NAME@VERSION` 切换并迁移，才能启动。运行 Loom 或迁移数据前，请先[确认来源](/zh/docs/guide/security)。

## 选择操作 {#entry}

用 `--entry ID` 指定操作。省略时，`run` 会使用唯一入口或 Loom 声明的默认入口。在[双入口示例](/zh/docs/develop/entry#operations)中，第一次运行向 Ada 问好，第二次运行检查昵称。

```sh
intloom loom info ./dist --inputs
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --entry check --field nickname=Ada --json
```

如果有多项操作且未声明默认操作，交互终端会提示选择，脚本、管道和 `--json` 模式则需要传入 `--entry ID`。漏选必选项或指定未知 ID 时，命令会列出可用 ID，以退出码 `2` 结束，不创建 Run。指定错误的 ID 不会回退到默认操作。所选操作缺少输入或模型时，CLI 也不会改用其他操作。

## 提供输入 {#input}

先用 [loom info](/zh/docs/cli/commands/loom#inputs) 查看字段。以下三种方式任选一种：

1. 简写字段：`--prompt TEXT`、`--field KEY=VALUE`、`--file PATH`、`--folder DIR`。后两项分别填入 `files` 和 `folders` 数组。单个自定义路径字段可以写 `--field source=notes.txt`。
2. 完整 JSON：`--input '{"nickname":"Ada"}'`。字符串、数字和数组都保留原来的类型。输入有多种结构，字段类型不明确时，建议用这种方式。
3. UTF-8 JSON 文件：`--input-file input.json`。使用 `--input-file -` 从标准输入读取。两种方式都支持开头带 UTF-8 字节顺序标记（BOM）的数据。JSON 内部的路径遵循 Loom 的约定。

以下写法把一份纯文本文件交给已经[配置模型](/zh/docs/cli/commands/config)的 Meeting Notes：

```sh
intloom run --package @intloom/meeting-notes --file "./Team Notes.txt" --json
```

终端里可以按提示补齐简单字段。非交互式运行未提供输入时会提交 `{}`，这可能无法通过 Loom 自己的检查。

## 附件、目录和环境 {#resources}

- Code 或 Workflow 入口可以重复使用 `--attach-file PATH` 和 `--attach-dir DIR`。服务会单独检查并记录路径，[当前 SDK 没有提供读取附件列表的接口](/zh/docs/reference/loom-input#attachments)。要填写 `files` 或 `folders`，请用 `--file` 或 `--folder`。Agent 入口不接受附件。
- `--work-dir DIR` 为独立 Loom 指定本次工作目录，优先于已保存的位置。项目使用项目目录，不能同时指定 `--project` 和 `--work-dir`。
- `--env NAME` 将当前终端中指定变量的值传给 Code。每个名称写一次。缺少变量或写成 `NAME=value` 都会报错。模型账号请使用 [provider](/zh/docs/cli/commands/provider) 管理。
- `--data-dir DIR` 选择服务数据目录。`--global-modules-dir DIR` 只适用于 npm 包。服务已在运行时，指定的目录必须与服务当前使用的目录一致。切换方法见 [kernel](/zh/docs/cli/commands/kernel#modules)。

## 临时调整推理强度 {#effort}

`--effort LEVEL` 适用于这次任务的所有 Agent，`--step-effort STEP=LEVEL` 优先用于指定的静态 Agent 路径，可为不同位置重复填写。用 `--step-effort documents.review.check=high` 调整嵌套 Agent 的所有轮次。可以用 [loom inspect](/zh/docs/cli/dev/inspect) 或 `loom info` 查找路径。`@author` 采用受支持的作者建议，`@service` 省略强度参数。`none` 是某些模型支持的一个实际值。

Kernel 在受理和续跑前检查选中入口的全部模型用途，包括条件分支和循环内的步骤。纯 Code 入口无需配置模型。缺少的用途会一次列出。

Code 和 Workflow 入口收到的标准文件和目录输入是真实绝对路径。Kernel 保留外部文件引用。执行和续跑期间请保持原件可用。自定义 JSON 中的字符串仍由业务解释。
