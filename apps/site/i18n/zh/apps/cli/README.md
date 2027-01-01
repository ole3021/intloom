# Intloom CLI {#intloom-cli}

在 macOS 或 Linux 上使用 Node.js **26.4.0 或更高版本**。运行 `intloom` 打开工作台，脚本中可直接使用命令。

**只使用可信的 Loom 及其依赖。** 检查和构建都会加载作者代码。运行中的 Loom 可以用当前账户的权限访问文件和执行命令。权限摘要说明预期用途，Kernel 不提供安全沙箱，也不会逐项请求批准。

用 `npm install -g intloom` 或 `bun add -g intloom` 在本机安装 CLI。请保留 npm 以便管理 Loom。用 `npx intloom run @intloom/hello-loom` 试用时，终端会直接显示问候语。之后可以在同一数据目录下用 `intloom runs` 找到这次运行。

全局安装 `intloom` 包还会提供快捷命令 `int`。两个命令共用配置、内核、运行历史和数据目录。安装前请用 `type -a int intloom` 检查已有的程序或别名。脚本中使用 `intloom`，临时调用使用 `npx intloom`。npm 上名为 `int` 的包属于其他项目。

`@intloom/cli` 提供 CLI 实现，供项目开发使用的命令只有 `intloom`。在同一前缀下全局安装两个包可能导致 `EEXIST`。若之前单独用 npm 全局安装了 `@intloom/cli`，请等活动任务结束后停服，执行 `npm uninstall -g @intloom/cli`，再安装 `intloom`。保留项目内的开发依赖。

## 终端工作台 {#terminal-workspace}

```sh
intloom
intloom ./my-loom/dist
intloom ./my-project
intloom --data-dir ./local-data
intloom RUN_ID
```

工作台默认打开「运行列表」。浏览时按空格键可查找运行任务、问题、回执、已安装的 Loom、已保存的草稿和命令。按 `n` 打开「浏览 Loom」，按 Tab 查看详情，按 Enter 准备运行。「运行设置」如果直接打开输入框，就可以开始填写。看到列表时，用方向键选择字段，按 Enter 编辑。单行输入按 Enter 继续下一必填项，多行输入按 Enter 换行。按 Esc 查看字段列表和「运行选项」。按 Tab 核对内容，选中「启动 Run」后按 Enter 提交。确认提交后，工作台会打开相应的任务。搜索范围可能包括已接收的回答和结果片段，里面可能含有隐私信息。

### 首次运行时配置模型 {#set-up-models-on-the-first-run}

打开 Loom 后可以先填运行设置。缺少模型时按 `m`，或按 Tab 聚焦「配置模型」再按 Enter。已有连接需要授权时也可以从这里恢复。无需模型的 Loom 会跳过引导。

1. 选择已有连接或模板。名称和连接 ID 可留空，使用默认名称并自动生成 ID。核对服务地址后按 `y` 保存并继续。ChatGPT 登录会打开系统默认浏览器，成功后自动同步当前账号。使用 API Key 时，只在授权程序的隐藏输入提示中填写密钥。内置模型目录不能保证账号有调用权限。兼容服务需填写 API 根地址和第一个模型 ID，本机免密服务需明确选择免密。
2. 按 `/` 搜索，在已启用的模型上按 Enter。不同账号提供同名模型时，请核对连接。选用模型会保留原有启用范围。
3. 按 Enter 切换用途。初始只勾选尚未配置的用途。例如 Meeting Notes 可以用同一个模型处理默认和推理两个用途。保留两个勾选项，按 `s` 一次保存，推理强度为自动。要使用两个不同的模型，取消其中一个用途，保存第一项后继续选模。两个用途仍可分别修改。
4. 保存范围默认跟随独立 Loom 或当前项目，选中保存范围行按 Enter 可切换到全局。项目设置影响项目内所有 Loom，连接标识会写入 `intloom.json`。写入项目文件或替换已有选择（包括覆盖继承）之前，请核对变化并按 `y` 确认。
5. 返回原草稿后核对内容，按 Tab 聚焦启动，再按 Enter 提交。配置模型不会自动启动 Run。

按 Esc 返回上一步。已保存的连接、已完成的授权和已经应用的用途会分别保留。重新进入引导即可继续。账号同步失败时可单独重试同步，模型全部停用时可选择要启用的模型。授权期间由授权程序接管终端。未提交的运行输入和临时强度仅在本次工作台会话中保留。

在**设置**的模型页选择首次连接提示，或按 `g` 将模型用于多个用途。全局配置初始只勾选尚未设置的默认用途。在**模型连接**页选择「新建连接」进入引导，也可选中已有连接按 `g`。按 `n` 单独编辑新连接。

### 单独调整设置 {#edit-individual-settings}

在浏览 Run、Loom 或运行设置时按 `m`，可修改后续运行使用的模型。「模型用途」列出默认、推理、编程各自使用的模型、连接和来源。星号标出当前 Loom 需要的用途。移动光标可对照全局选择、本层覆盖及当前生效值，有步骤信息时还会列出相关步骤。按 `.` 查看完整信息和快捷键。

| 操作 | 按键和效果 |
| --- | --- |
| 切换模型或账号 | 在用途上按 Enter。列表优先显示当前选择、其他连接上的同型号和当前连接的其他模型。选中候选按 Enter，核对账号、范围和强度后按 `y`。确认时按 Enter 取消。再次选择当前项不会写入。 |
| 搜索模型 | 按 `/` 输入多个词，例如 `work gpt`。每个词可以分别匹配连接、模板、模型的名称或 ID。按 Enter 结束输入。用 `c` 限定到单个连接。Esc 依次清除搜索、取消连接筛选、返回。 |
| 切换范围 | 按 `v` 在全局和当前项目或独立 Loom 间切换。项目内的项目专用 Loom 共用设置。独立 Loom 直接继承全局，即使工作目录指向项目。修改全局会保留已有的本层覆盖。 |
| 恢复继承 | 在覆盖项按 `r`，预览恢复后的选择，按 `y` 删除覆盖。在全局使用此操作会清除该用途。引用缺失或失效时需手动处理，系统不会自动切换账号。 |
| 保存强度 | 在用途上或单项确认时按 `e`。对继承项保存强度会把连接和模型一起固定在本层。更换模型或账号时默认为自动强度，按需指定支持的档位或服务默认。 |
| 同时应用到多个用途 | 按 `g` 选择模型，Enter 勾选用途，按 `s` 保存。替换已有选择或写入项目时按 `y` 确认。已使用该连接和模型的用途保留原强度。 |

以 Meeting Notes 为例，可以让起草使用继承的默认模型，只为分析和复核覆盖推理模型。想继续跟随全局变化时，选择恢复继承。显式覆盖与全局同值时仍会固定在本层。按 Esc 返回原草稿，不会启动 Run。

按空格键打开**设置**，默认编辑全局。已打开项目时也可以用 `v` 切到该项目。Tab 切换到**模型连接**。同一数据目录中的各范围共用连接。按 `/` 查找，Enter 查看详情和操作，`a` 授权，`n` 手动新建，`x` 移除。按 `u` 重读本机配置。刷新账号目录是针对所选连接的单独操作。过期列表只供查看，可修复原连接或手动切换。

在连接上按 `m` 管理启用清单。按 `/` 搜索，`f` 循环切换全部、已启用和已引用。按 Enter 勾选，模板允许时按 `n` 添加 ID，按 `s` 保存。过滤不会改变隐藏的勾选项。跟随目录改为仅启用已选模型后，新增型号不会自动启用。停用模型、更改连接目标、退出授权或移除连接前，先核对受影响的引用。检查只覆盖全局和当前上下文。这些操作都会保留原用途绑定。按 `g` 选择此连接的已启用模型并分配用途。

在运行设置中按 `f`，或选中推理强度行按 Enter，只调整本次草稿。可以统一调整全部 Agent，也可以为单独步骤指定档位。清除某步选择后恢复本次运行的选择，全部清除后恢复已保存的设置。对于可以续跑的任务，按 `r` 后用 `f` 查看或调整强度，再按 `y` 确认。

只提供一个目标时，CLI 会打开对应的 Run、构建产物、已安装的包或项目，不会执行安装或启动运行。命令名优先。请使用 `./runs` 表示 `runs` 目录，也可以用 `intloom open TARGET` 明确指定目标。按 Esc 返回。按 Ctrl-C 会关闭工作台，服务和 Run 仍继续运行。未提交的草稿仅保留到本次工作台会话结束。

Loom 有多项操作时，工作台会预选作者声明的默认操作。用方向键切换，按 Enter 确认。每项操作单独保存草稿。在运行详情中按 `n` 可用原来的操作、输入、受支持的附件和当时明确指定的工作目录新建草稿。工作台会先按原记录核对当前构建及安装的依赖。如果其中任何一项有变化，请回到「浏览 Loom」核对。确认提交后才会启动新任务。

在独立 Loom 列表中按 `v` 管理版本。在 Run 详情按 `p` 暂停 Workflow，按 `r` 续跑，按 `b` 永久放弃失败 Workflow 的续跑机会。核对提示后按 `y` 确认。运行列表提示无法读取的记录时，按 `i` 查看详情。

完整工作台在独立的 Node 进程中运行，通过实验性的 FFI 使用 OpenTUI。标准输入、标准输出和标准错误都需要连接到可用终端。没有终端时，直接调用 CLI 会打印帮助信息。传入 Run ID 后，CLI 会持续跟踪该 Run，直到需要回答或续跑、运行中断或结果就绪。要单次读取状态或结果，请用 `state` 和 `result`。单条命令不会初始化渲染器。如果启动工作台时提示缺少平台库，请启用可选依赖并重新安装。

默认界面语言为英文。系统时区为 `Asia/Shanghai` 或 `Asia/Urumqi` 时，CLI 会选用简体中文。可以为单次调用设置 `INTLOOM_CLI_LANG=en`、`zh-CN` 或 `auto`。这项设置只影响界面文字。命令名、选项值、JSON 键、回执中的时间戳和 Loom 返回的内容保持原意。

## 使用项目 {#use-a-project}

在已有目录中运行 `intloom project init`。只检查选中的根目录，可用 `--project DIR` 指定其他目录。项目可以为空，无需 `package.json`。

```sh
intloom project add '@example/project-loom@^1'
intloom project list
intloom project status
intloom loom info @example/project-loom --project .
intloom run --package @example/project-loom --project .
intloom project remove @example/project-loom
```

npm 来源在本地和全局都缺包时，`add` 通过 `npm install -g --ignore-scripts` 全局安装。项目本地依赖请自行安装。请核对已有路径后再使用 `--confirm`。`remove` 会保留文件和已安装的软件包。安装优先级、项目模型连接、`.env` 和模型继承见[项目配置](/zh/docs/reference/intloom-json)。

在项目专用 Loom 的源码目录用 `intloom loom info ./dist` 预览构建产物。初始化 Intloom 项目后，用 `intloom project add ./dist --project ../playground` 绑定。CLI 在 `intloom.json` 保存相对的 `file:` 路径。新 Run 使用当前构建，构建缺失或损坏时阻止启动。`project add NAME` 复检已有来源，`project add NAME@RANGE` 切换到 npm。不同入口和来源按真实项目根目录和包名共享 Store。

`project status --json` 为每个 Loom 返回 `readiness`：`ready`（全部就绪）、`partial`（部分可用）或 `unavailable`（不可用）。只有所有已启用的 Loom 都就绪时，退出码才是 `0`。部分可用或不可用的 Loom 会标记为 `ready: false`，命令退出码为 `1`。从 `info.entries` 查看各项操作的 `ready`、`missingPurposes` 和 `effortPlan`。若声明了默认操作，`info.defaultEntry` 会给出它的 ID。例如，复核操作缺少模型时，默认的搜索操作仍可能可用。项目专用构建产物的静态预览不接受 `--effort` 和 `--step-effort`，请在启用后配合 `loom info NAME --project DIR --entry ID` 检查推理强度。

## 检查与构建 {#check-and-build}

`intloom loom init [DIR]` 创建最小 Code 入口。运行前请替换 `main.ts` 中的占位逻辑；占位入口可以构建，执行时会提示尚未实现。创建项目专用 Loom 时加 `--usage project`。

默认使用 `--usage standalone`。加上 `--json` 后，`loom init`、`loom inspect` 和 `loom build` 的回执都用 `sourceDir` 表示源码目录。

```sh
intloom loom init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
# Implement main.ts before running.
intloom loom build
intloom run ./dist --input '{"prompt":"Ada"}'
```

新包默认为私有包，包名取自 `--name` 或目录名，SDK 依赖声明为 `^0.9.1`。已有的兼容 `package.json` 提供包名，声明的 SDK 版本或范围须与 CLI 所用的 SDK 匹配。CLI 会保留 README 等已有文件。包配置不兼容或已存在 `loom.yaml`、`loom.json`、`main.ts` 时会停止初始化。`loom init` 不会安装依赖或启动 Kernel。JSON 回执中的 `result.name` 为包名。要测试打包后的构建产物，请参阅[独立验证包](/zh/skills/loom-develop/references/verification#verify-an-independent-installation)。

```sh
intloom loom inspect ./my-loom --entry main --json
intloom loom build ./my-loom
intloom run --source ./my-loom --json
```

默认使用当前工作目录。相对路径从执行命令的位置解析。路径含空格时要加引号。请在目录前加 `--` 来处理以 `-` 开头的目录名，例如 `intloom loom build --json -- '-my-loom'`。

[`intloom loom inspect [DIR] [--entry ID] [--json]`](/zh/docs/cli/dev/inspect) 检查整个源码包，预览全部或指定入口。该命令保留现有 `dist/`，不创建 Run。可在 JSON 的 `result.entries` 中检查 Schema、嵌套步骤、路由、模型和工具。检查会导入本地模块，请仅对可信项目使用。

`intloom loom build` 检查声明、TypeScript、依赖、组件和资源，成功后替换 `dist/`。准备失败时保留原有构建。

`intloom run --source DIR` 先构建源码，再等待完成或需要处理的情况。构建失败即停止提交，即使已有 `dist/`。`usage: project` 需要加 `--project ROOT`，并事先用 `project add` 绑定同一份 `dist/`。运行不会初始化项目或更改绑定。`intloom runs --project ROOT` 按真实项目目录筛选。

## 运行 Loom {#run-a-loom}

在终端里运行 Loom，直接查看成果。前台运行时可以查看进度、按提示回答问题。按 `Ctrl+C` 只退出前台，任务可能继续运行并产生费用。用 `intloom wait RUN_ID` 重新等待，或用 `intloom cancel RUN_ID` 请求取消。

```sh
intloom run ./my-greeting/dist --prompt Ada
```

脚本使用 `run --json`。任务结束或需要处理时，命令返回一个对象，请检查 `result.reason` 和 `result.outcome`。使用 `--json`、重定向或 `--input-file -` 时，遇到待答问题会以退出码 3 返回。脚本应按题型明确提供答案，例如用 `intloom answer QUESTION_ID --yes --json` 回答确认问题，再跟进同一次运行。

从 0.8 迁移时，去掉 `run` 的 `--wait`。要在受理后立即返回，请加 `--detach`。下例用 jq 从回执读取编号，随后最多等待 60 秒。

```sh
receipt=$(intloom run ./my-greeting/dist --prompt Ada --detach --json) || exit $?
run_id=$(printf '%s\n' "$receipt" | jq -er '.runId') || exit $?
intloom state "$run_id" --json
intloom wait "$run_id" --timeout 60 --json
```

直接在 `run` 后写目标时，CLI 会先检查当前目录下是否有同名路径，再尝试按包名或 `NAME@VERSION` 解析。用 `./name` 可以明确选择本地构建。即使有同名路径，也可以用 `--package NAME` 明确选择已安装的包。

例如，当前目录下没有 `./@intloom/hello-loom` 这个路径时，下面的命令会运行独立的 npm 包：

```sh
intloom run @intloom/hello-loom --input '{"nickname":"Ada"}'
```

只提供包名时，优先使用受管的默认版本。尚无默认值时，Kernel 会导入已有的完整全局安装，否则按 npm 配置的标签安装。服务在数据目录的 `packages/` 下验证包和依赖。指定确切版本可以并存安装，不会改变默认值。安装损坏或加载出错时，CLI 会报告问题，不会启动 Run。

```sh
intloom loom install @intloom/hello-loom
intloom loom versions @intloom/hello-loom
intloom loom use @intloom/hello-loom@0.8.0
intloom loom upgrade @intloom/hello-loom --json
```

首次明确执行 `loom install NAME[@VERSION]` 时会设置默认版本。加 `--from-global` 可复制全局安装及其依赖，沿用原数据和设置。`loom use NAME@VERSION` 选择一个已安装版本。`loom upgrade NAME` 检查 npm 的 `latest` 标签，切到较新版本或替换不兼容的旧选择。查看 `result.previousVersion`、`result.version` 和 `result.status`（`upgraded` 或 `current`）。`loom remove NAME@VERSION` 会保留数据和已有任务锁定的构建。

受管版本共用设置和 Store。修改默认版本前请核对来源：虽然 npm 安装脚本已禁用，切换版本仍可能执行作者提供的数据迁移。用 `loom info TARGET --json` 查看 `result.store`。显示 `migration-required` 时，受管版本使用 `loom use NAME@VERSION`，其他来源使用 `loom migrate TARGET`。迁移失败会保留之前的数据和默认版本。标记为 `incompatible` 的版本无法使用迁移后的数据。切换前请核对[迁移条件](/zh/docs/cli/commands/loom#migrate)。

如需**只选择已安装的包**（包括项目专用 Loom），请使用以下形式。

```sh
intloom run --package @example/welcome-loom --input '{"nickname":"Ada"}'
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

按包选择时，Kernel 遵循[包发现和项目依赖规则](/zh/skills/loom-develop/references/runtime#package-discovery-and-dependencies)。服务启动时通过 `npm root -g` 查找全局包。没有全局目录时，项目仍然可以使用自己的本地安装。要改用其他全局根目录，请用 `kernel start --global-modules-dir DIR` 启动相应数据目录的 Kernel。

| 选项 | 含义 |
| --- | --- |
| `--package NAME` | 选择已安装的包。用 `--package NAME@VERSION` 指定独立 Loom 的确切版本 |
| `--source DIR` | 构建 Loom 源码工程，成功后提交本次构建产物 |
| `--project DIR` | 为 `--package` 或已绑定的 `--source` 构建产物选择 Intloom 项目 |
| `--entry ID` | 按 ID 指定操作，覆盖本次 Run 的默认选择 |
| `--global-modules-dir DIR` | 只适用于 npm 包。服务已在运行时，必须与服务使用的全局目录一致 |
| `--input JSON` | 提供 JSON 值，保留原始类型 |
| `--input-file FILE` | 从 UTF-8 文件读取 JSON。用 `-` 从标准输入读取 |
| `--work-dir DIR` | 选择独立 Loom 的业务工作目录。不能与 `--project` 同用 |
| `--data-dir DIR` | 选择 Kernel 数据目录。默认为 `~/.intloom` |
| `--effort LEVEL` | 为本次运行的所有 Agent 选择推理强度 |
| `--step-effort STEP=LEVEL` | 按静态路径调整 Agent。例如 `documents.review.check=high` 对每一轮生效。可为不同路径重复指定 |
| `--env NAME` | 将宿主中指定名称的环境变量传给 Code。多个变量可重复使用此选项 |
| `--request-id UUID` | 提供唯一的提交 ID。默认由 CLI 生成 |
| `--json` | 等待结果，期间不提问。顶层保留 `runId` 和 `requestId`。任务结束后读取 `result.outcome.entryId`，等待回答时读取 `result.entryId` |
| `--detach` | 受理后立即返回。配合 `--json` 时回执包含 `command`、`runId`、`requestId` 和 `entryId`，用 `entry` 声明单个入口时 ID 为 `main` |

使用 `loom list` 和 `loom info TARGET` 查找 Loom。`loom info` 和 `loom inspect` 都会列出所有操作，并用 **[默认]** 标出作者声明的默认操作。使用 `--json` 时查看 `result.defaultEntry`。用 `loom info TARGET --entry ID --inputs` 查看单项操作。

省略 `--entry ID` 时，`run` 选择唯一操作或作者声明的默认操作。如果有多项操作且没有默认操作，请在终端中选择一项。脚本、管道和 `--json` 模式需要传入 `--entry ID`。漏选必选项或指定未知 ID 时会列出可用 ID，以退出码 `2` 结束，不创建 Run。所选操作的输入或模型不符合要求时，CLI 会说明问题，不会改用其他操作。

在 `--input`、`--input-file` 或简写字段（`--prompt TEXT`、`--field KEY=VALUE`、`--file PATH`、`--folder PATH`）中选择一种输入方式。只有 `run` 和 `answer` 会在终端中询问缺少的简单值。非交互运行未提供输入时会提交 `{}`，Loom 可能拒绝该输入。

复杂输入请使用完整 JSON。JSON 字符串、数字、数组及其他 JSON 值会直接传入，不会包在 `prompt` 对象中。文件和标准输入必须是有效的 UTF-8。CLI 在打开 Kernel 数据目录之前就会拒绝编码错误或格式不正确的 JSON。有效的 JSON 仍可能无法通过 Loom 的输入 schema 校验。CLI 中的相对路径以调用方的工作目录为基准。JSON 业务输入中的路径遵循该 Loom 的契约，CLI 不会改写。

对于 Code 和 Workflow 入口，Kernel 会单独检查并记录 `--attach-file PATH` 和 `--attach-dir PATH` 指定的路径。SDK 的执行上下文不提供附件列表。要把路径传给 Loom，请用 `--file` 填写 `files`，用 `--folder` 填写 `folders`，或按要求填写 Loom 自己定义的输入字段。Agent 入口不接受附件。

Kernel 在受理和续跑前检查选中入口的全部模型用途，包括条件分支和循环内的步骤。纯 Code 入口无需配置模型。缺少的用途会一次列出。

如果独立 Loom 保存的工作目录已移动，可用 `--work-dir DIR` 为本次 Run 指定新目录。要修复保存的路径，先用 `config show --loom TARGET --json` 读取设置，修改 `result` 对象里的 `workDir`，再将该对象完整写入文件，交给 `config set --loom TARGET --input-file FILE`。未指定新目录时，保存的目录不可用会阻止 Run 启动。

Code 工作进程会收到 Kernel 的基础环境以及通过 `--env` 显式选择的变量。例如，`--env SERVICE_API_KEY` 会将当前 shell 中该变量的值传给这次 Run。如果此命令同时启动了 Kernel，新服务的环境中会省略所选变量。变量不存在或使用 `NAME=value` 形式的参数都会产生输入错误。诊断信息不会打印传入的值。请勿通过 `--env` 传递模型连接的授权凭据。

如需搜索和读取公开网页，请在启动 `intloom kernel start` 的进程环境中设置 `TAVILY_API_KEY`。若服务已在运行，先用 `intloom runs --active` 检查，空闲时再带上该环境变量执行 `intloom kernel restart`。不要通过 `--env` 或 Loom 输入传递密钥。启用后，受信任的 Loom 可将搜索词和公开网址发送给 Tavily，可能产生费用。未配置密钥时，内置服务对这两类请求都返回 `not_configured`。

工作台可显示 Loom 提供的字段名、输入提示、选项名称和路径选择器。用 `intloom loom info TARGET --inputs` 查看实际键名。单个路径字段 `source` 可用 `--field source=notes.txt`。`--file` 和 `--folder` 分别传入 `files` 和 `folders` 数组。其他键名的路径数组可用工作台或完整 JSON 提交。Meeting Notes 只接受一个文件。选择业务字段中的路径不会附加资源或授予访问权限。

如果输入有多个分支，可提供区分分支的字符串，例如 `--field mode=count --field value=17`。CLI 先根据字面量和枚举值判断适用的字段类型，再转换 `17`。如果类型仍有歧义，请提交完整 JSON。即使已提供路径，终端也能补问其他必填项。两种入口都会拒绝超出有限数值范围的 JSON 数字。

## 添加模型连接 {#connect-a-provider}

用 `provider catalog` 选择接入模板。每个连接都有稳定的 ID 和独立的显示名称。命令中的 `INSTANCE` 和模型引用中的 `instance` 都表示连接 ID。省略 `--id` 时会自动生成 ID。可以用同一个模板添加多个账号。

```sh
intloom provider catalog
intloom provider catalog openai_api_key
intloom provider add openai_api_key --id work --name Work
intloom provider login openai_api_key work
intloom provider add openai_api_key --id home --name Personal --model gpt-5.4
intloom provider list
intloom provider show openai_api_key work
intloom provider models openai_api_key work
```

请在授权前核对目标地址。授权程序负责隐藏密钥输入、发起浏览器登录并将凭据保存到系统凭据库。在自动化脚本中，用管道把可信密钥管理器的输出直接交给 `intloom provider login TYPE INSTANCE --stdin --json`。请勿将 API Key 写进命令参数或 JSON 文件。浏览器登录需要终端。要解除本机授权，请先运行 `provider logout TYPE INSTANCE`，再用 `provider remove TYPE INSTANCE` 删除连接。单独删除连接只会移除配置，原有凭据和模型引用仍会保留。

订阅登录需要在终端发起，并在系统浏览器中完成。登录成功后会自动获取一次账号目录。如果加载失败，登录仍然有效。用 `--refresh` 单独重试目录请求即可。使用其他账号时请另建连接，原连接再次登录会核对原账号身份。

```sh
intloom provider add openai_subscription --id personal
intloom provider login openai_subscription personal
intloom provider models openai_subscription personal
intloom provider models openai_subscription personal --refresh --json
```

`provider list`、`show` 和 `models` 都会标明目录来源。账号目录在当前 Kernel 会话内按连接缓存。可在工作台中选择**刷新账号模型**，也可在 `provider show` 或 `provider models` 后加 `--refresh` 请求最新列表。显式刷新失败时退出码为 1，回执会保留目录状态。使用 `--json` 时可查看 `result.catalogSource`、`result.catalogStatus` 和可选的 `result.catalogError`。

| 账号目录状态 | 含义 |
| --- | --- |
| `not_loaded` | 本次会话尚未加载账号目录 |
| `synced` | 已成功获取目录，可能为空列表 |
| `stale` | 刷新失败，仍可查看上次成功获取的列表 |
| `error` | 加载失败且没有可用缓存 |

OpenAI 订阅连接的 `provider models` 会列出已知的推理档位和上下文窗口。**目录默认**是模型资料标注的档位。选择**服务默认**会省略请求中的强度字段，服务实际采用的档位可能不同。某次任务需要特定档位时，请显式选择。

共享目录列出 Kernel 已知的模型，账号权限还需另行核实。接入私有网关时，填写 API 根地址和准确的模型 ID。只有接受免密请求的服务才应选择 `--auth-method none`。

```sh
intloom provider add openai_compatible --id local --base-url http://127.0.0.1:8080/v1 --auth-method none --model team/chat
intloom provider update openai_compatible local --name Lab --model team/chat --model team/review
intloom provider update openai_api_key home --all-models
```

修改个别字段时，其他设置保持不变。重复指定 `--model` 可替换启用列表。`--no-models` 停用所有模型。`--all-models` 移除显式列表，改为跟随模板。共享目录和账号目录保留用户补充的模型资料。手填连接没有目录，此操作会清空列表及其资料。要配置模型的详细资料，请用 `provider add TYPE --input-file FILE` 或 `provider update TYPE INSTANCE --input-file FILE` 提供**单个连接**的完整配置。`-` 表示标准输入。`provider show TYPE INSTANCE --json` 返回的 `result.config` 是相同格式的对象。也可手动编辑数据目录中的 `providers.json`。

## 按用途选择模型 {#choose-models-by-purpose}

用 `config model PURPOSE TYPE INSTANCE MODEL` 保存一个用途的选择。常规任务选 `default`，分析推理选 `reasoning`，编程选 `coding`。省略 `--effort` 或选择 `@author` 保存自动模式。可选择具体档位固定强度，也可用 `@service` 始终采用服务默认。用 `config inherit PURPOSE` 只清除这一项覆盖。

```sh
intloom config model default openai_api_key work gpt-5.4
intloom config model reasoning openai_api_key work gpt-5.4 --effort high --project ./my-project
intloom config model coding openai_compatible local team/chat --project ./my-project
intloom config model default openai_compatible local team/chat --loom ./my-loom/dist
intloom config show --effective --loom ./my-loom/dist
intloom config inherit default --loom ./my-loom/dist
```

### 只调整一次运行的推理强度 {#adjust-reasoning-effort-for-one-run}

用 `loom info` 预览，运行时将相同选项传给 `run`。例如，构建 Meeting Notes 并配置默认和推理模型后，在仓库根目录试用以下命令。

```sh
intloom loom info ./examples/meeting-notes/dist --effort low --step-effort recheck=high
intloom run ./examples/meeting-notes/dist --prompt "Alex will ship on Friday." --effort low --step-effort recheck=high
intloom run ./examples/meeting-notes/dist --input-file meeting.json --effort '@author'
```

前两条命令为本次任务选择低档，仅在执行最终复检时请求高档。第三条采用各个步骤的作者建议。示例中的 `meeting.json` 可以写成 `{"prompt":"Alex will ship on Friday."}`。

Kernel 会检查所选入口中每一个可能执行的 Agent 位置，包括条件分支。推理强度依次取本次指定步骤、本次整个 Run、已保存的模型设置、开发者的步骤建议、Agent 建议和服务默认值。调整强度会保留所选模型和账号。

| 选择 | 行为 |
| --- | --- |
| 模型档位，如 `high` | 请求具体档位。已知不兼容时阻止提交，模型服务提供方可能拒绝未核实的值 |
| `@author` | 跳过优先级更低的用户选择。采用模型支持的步骤或 Agent 建议，否则省略参数 |
| `@service` | 即使有作者建议，也省略参数。长期设置中将 `options.reasoningEffort` 保存为 `null` |
| `none` | 给支持此档位的模型发送原始值 `none` |

用 `loom info TARGET --json` 查看本机预览中的 `result.effortPlan`。每个位置会列出模型用途、生效值及来源，还有可能存在的警告或问题。无问题且没有生效值时会省略参数。Kernel 在受理时重新检查账号可见性。只显示输入的 `--inputs` 不能与强度选项同用。纯 Code Loom 不接受推理强度选项。

临时选择不会改写设置。Agent 运行期间修改设置不会改变本次执行。`resume RUN_ID` 沿用原临时选择并检查模型访问权限。暂停的 Workflow 保留原模型引用。可用 `--clear-effort` 清除全部临时选择，或用新的强度选项整体替换。已提交步骤保持原记录。用 `history RUN_ID --json` 查看新增的 `agent-receipt` 中的 `effort`。请求档位无法直接反映实际算力消耗和成本。


`config show` 读取已保存的全局设置。可用 `--project DIR` 或 `--loom TARGET` 选择要查看或修改的作用域。全局设置在数据目录中的 `settings.json`，项目设置在项目中的 `intloom.json`，独立 Loom 设置在数据目录中的 `looms/<key>/settings.json`。三个文件都在 `models` 下保存模型选择。有关设置继承和工作目录的规则，请参阅 [Kernel 设置](/zh/packages/kernel/README#settings-and-directories)。

`config set` 整体替换所选范围的设置，输入与 `config show --json` 返回的 `result` 相同，采用**扁平** JSON 对象。空对象 `{}` 清除当前范围的设置。下例替换一个独立构建产物的设置。

```sh
printf '%s\n' '{"default":{"type":"openai_api_key","instance":"work","model":"gpt-5.4"}}' |
  intloom config set --loom ./my-loom/dist --input-file -
```

使用 `config show --effective` 查看选择的模型、来源及无法解析的引用。加上 `--project DIR` 可查看该项目的生效配置。要检查指定构建产物或已安装的包，请使用 `--loom TARGET`。如果是项目中已启用的包，还需加上 `--project DIR`。选中 Loom 后，报告还会列出实际绑定、所需及缺失的模型用途，以及工作目录的选择方式（项目 `project`、请求 `request`、保存的 `loom` 设置、按次分配的 `run` 或必须提供的 `required`）。`--work-dir DIR` 用于预览独立 Loom 的一次性工作目录。这些查询不会安装包或创建 Run。

不加 `--project DIR` 时，`loom info` 和带 `--loom TARGET` 的 `config` 命令都会优先选择同名本地路径。用 `config show --effective --loom TARGET --json` 确认 `result.loom.source` 是 `managed`、`npm-global` 还是 `local-build`。

## 找回提交回执 {#recover-a-submission-receipt}

编写自动化脚本时，请在每次提交前生成并保存一个新的 UUID，再传给 `run`。这样，即使客户端在显示回复前退出，也能查询请求是否已被受理。

```sh
request_id=$(node -p 'crypto.randomUUID()')
intloom run ./my-greeting/dist --request-id "$request_id" --prompt Ada --json
intloom receipt "$request_id" --json
```

两条命令要使用同一个 Kernel 数据目录。找到回执时，返回的 `result.status` 为 `"found"`，并包含 `result.requestId` 和 `result.runId`。未找到回执时，返回 `"not-found"`，退出码为 1。原提交可能仍在处理中。请再次查询，再决定是否提交另一个任务。

如果提交过程中连接断开，`run --json` 会在 `error.info` 中提供请求 ID 和查询命令。CLI 不会自动重复提交。重复使用已受理的 ID 会产生冲突，`error.details` 中会给出已有 Run 的引用。每个新业务任务都应使用新的 ID。

## 查找 Run 并回答问题 {#find-a-run-and-answer-a-question}

`intloom runs` 按时间从新到旧列出 Run。文本默认显示 10 条，JSON 默认返回 100 条。分页时使用 `--limit N` 和 `--cursor CURSOR` 并保持筛选条件一致。`--active` 选择由当前服务调度的 Run。使用 `--loom`、`--entry ID`、`--phase` 或 `--status` 可进一步筛选。`runs --entry main` 选择入口 ID 为 `main` 的 Run。`history --entry HISTORY_ID` 选择一条历史事件。

`intloom wait RUN_ID [--timeout SECONDS] --json` 在结果就绪时返回与 `result` 相同的 Outcome，另附 `result.reason`。检查 `completed`、`failed`、`cancelled` 或 `not-found`。遇到 `question`、`paused`、`interrupted` 或 `timeout` 也会返回。超时设为 1–2147483 整秒，也可省略。超时或按 `Ctrl+C` 均保留任务。新结果用 `entryId`、`entryKind` 和 `buildId` 标识操作与构建。失败时检查可能存在的 `failedStep`。

`intloom state RUN_ID --questions --json` 在 `result.snapshot.state.questions` 中列出待回答和已暂缓的问题。要回答指定问题，可以在终端运行 `intloom answer QUESTION_ID`，或根据问题允许的方式提供 `--yes`、`--no`、`--text TEXT`、`--text-file FILE`、`--choice VALUE`、`--custom TEXT`、`--skip` 或 `--defer`。多选时重复提供选项。标志参数和位置参数两种形式只能选一种。

使用 `intloom answer QUESTION_ID ANSWER` 时，只需从 `state` 取得问题 ID。确认类问题用 `/true` 或 `/false`。单选用选项的稳定值，多选用 JSON 数组，例如 `'["rail","walk"]'`。开头的 `//` 用来转义字面斜杠。问题允许时可以使用 `/skip`、`/defer` 或 `/custom 'your text'`。暂缓或提交无效答案时保留原问题 ID。答案一经接收就不能替换。已结束 Loom 的业务输出中即使包含问句，也没有这种问题 ID。

`accepted` 表示校验后的答案已经保存。若 `result.resumeRequired` 为真，使用 `intloom resume RUN_ID` 续跑，无需重复作答。Workflow 的独立问题可以跨 Kernel 重启等待回答，期间无需保留执行进程。Code 或 Agent 内的问题依赖当前执行。

`intloom pause RUN_ID` 停止 Workflow 的当前尝试。`pausing` 和 `paused` 都属于 `open`。使用 `intloom runs --status open` 可同时查看暂停和待答的 Workflow。若有无法读取的记录，查看 `result.issues`。续跑保留原 Run ID、固定构建、实际输入、已提交结果和已接受答案。调用失败时会重新尝试。输出转换或路由失败时可复用已记录的成功调用。重试前请核对已写入的文件、Store 变更、模型费用或外部请求。

`intloom cancel RUN_ID` 请求取消，取消优先于暂停。宿主崩溃后，新服务会检查原工作进程及其管理的命令进程组。确认全部停止前，`result` 保持 `not-ready`。失败的 Workflow 可能需要手动续跑。`intloom abandon RUN_ID --confirm` 永久放弃这个机会，保留已有结果。

`history RUN_ID` 显示关键事件。加上 `--json` 可获取按顺序排列的摘要。可以选择 `--failures`、`--entry HISTORY_ID` 或 `--execution EXECUTION_ID` 之一。后两项分别读取 `result.entry.data` 或 `result.execution`。组件执行成功后，所在步骤仍可能失败。主动查询的详情可能包含输入和答案。`resume RUN_ID --env NAME` 为符合条件的续跑提供新的环境变量值，续跑返回 `result.runId`。尚未提交的步骤可能会重复产生外部影响。

**Agent 回执**会显示请求强度、服务回报的强度和推理 Token。例如，撰写步骤可以请求服务默认，实际回报 `medium`。服务可能只回报其中一项。明确回报的 0 会保留。多轮工具调用中，用量不完整或档位不一致也可能导致对应字段缺失。`state RUN_ID` 显示已知的推理用量小计和有回报的 Agent 执行次数。输出 Token 已包含推理 Token。

工作台按 `h` 查看历史，按 `l` 查看事件。按 `/` 可按模型或步骤筛选。选中 Agent 回执后按 Enter 查看详情，按 `e` 查看组件执行记录。按 `c` 查看用量和回报覆盖情况。使用 `history RUN_ID --json` 时，可从每条 `agent-receipt` 读取 `effort.requested`、`effort.reported` 和 `usage.reasoningTokens`。这三项均可缺省。

`result RUN_ID` 读取最新结果。可选择 `--value`、`--files` 或 `--outputs` 之一，限定回执内容。业务结果给出的位置仅供参考。文件回执记录一次写入。使用 `result RUN_ID --locate ABSOLUTE_PATH` 检查文件当前是否可用。工作台将已记录的文件交给 macOS 的 `open` 或 Linux 的 `xdg-open` 之前，会再次通过 Kernel 检查。移动文件不会改写原回执。

`completed` 也可能只有说明，没有文件。对于 Meeting Notes，请查看 `result.outcome.value.summary` 中的说明，并用 `result.outcome.files` 核对实际写入的文件。如果有 `result.outcome.value.data`，脚本还可以读取其中的 `delivered` 和 `reason`。

## 管理本地 Kernel {#manage-the-local-kernel}

运行、查询和设置命令共用 `--data-dir` 对应的常驻服务。`kernel status` 只探测状态。`kernel start` 启动或复用服务。客户端退出后服务仍继续运行。如果存在活跃的 Run 或正在提交的请求，`kernel stop` 和 `kernel restart` 会返回 `confirmation-required`，退出码为 1。请先检查 `runs --active`。只有同意取消**该实例的所有活跃 Run** 时才使用 `--force`。工作台会列出受影响的 Run 供你确认。强制关闭可能在受理前拒绝提交。正常停止会等待清理完成。服务操作、Run 请求和事件共用同一个本机回环 HTTP 端口，无需令牌或登录。

重启正在运行的服务会保留其全局 npm 模块目录。用 `kernel restart --global-modules-dir DIR` 切换目录。如果服务尚未运行，`kernel restart` 使用与 `kernel start` 相同的目录发现规则。

安装遇到权限错误时，检查数据目录和 npm 缓存的写入权限。若导入时找不到全局包，对照 `intloom kernel status --json` 中的 `result.globalModulesDir` 和 `npm root -g` 的输出。更换全局目录不会移动受管安装或其数据。

工作台复用当前连接刷新状态，断开后会重新发现服务。每条新命令都会检查本地服务端点。如果端点不可用，客户端会检查该目录的调度记录。遇到繁忙的查询时可按 Ctrl-C 中断。如果查询超时，`--json` 会报告 `error.details.stage` 为 `discovery`、`error.details.sqliteCode` 为 `SQLITE_BUSY`，并提供 `waitedMs` 和 `attempts`。其他 SQLite 繁忙错误会在详情中标明是 `startup`、`operation` 还是 `store`。重试前请检查 `kernel status` 和对应的 Run。回执丢失时，CLI 不会自动重新发送提交请求。

CLI 0.9.2 使用 Kernel 0.9.2，可以沿用 CLI 0.8.4 的数据目录。从 0.8 以前的 Kernel 升级时，请用原版 CLI 完成旧任务、停止服务并备份整个数据目录。指定新的 `--data-dir DIR`，重新配置所需模型。保留旧目录，以便用对应版本访问原有数据。Kernel 拒绝不兼容的服务和数据库，不会自动导入旧任务、设置或 Store。

服务支持暂停时，确认后将终止独立的 Code 和 Agent 任务，暂停符合条件的 Workflow。只有本次升级暂停的 Workflow 才会尝试自动续跑。查看 `result.upgrade` 确认是否有任务仍在暂停。旧客户端无法自动降级新版 Kernel。如需备份，请先停服再复制整个数据目录。

## JSON、帮助和退出码 {#json-help-and-exit-codes}

`loom build` 或 `run --source` 构建失败时，检查 JSON 回执中的 `result.built` 和 `result.issues`。`previousBuild: true` 表示 `dist/` 中仍保留上次的构建产物。构建失败不会提交 Run。以下为回执示意：

```json
{"command":"loom build","sourceDir":"/absolute/my-loom","result":{"built":false,"issues":[{"code":"SOURCE_ERROR","file":"loom.yaml","message":"Cannot read loom.yaml (ENOENT).","suggestion":"Check that loom.yaml is a readable file in the source directory."}]}}
```

检查或构建失败时，`result` 包含按顺序排列的 Compiler 问题列表。问题中 `file` 的相对路径以 `sourceDir` 为基准。命令意外失败时，返回值中会用 `error: { "code": "CLI_ERROR", "message": "..." }` 替代 `result`。

直接从 `run --json` 读取 `result.outcome`。需要查看后台任务或复查结果时，调用 `result RUN_ID --json`。返回的 `result` 字段有三种形式，分别为 `{ "status": "not-ready" }`、`{ "status": "not-found" }` 或 `{ "status": "ready", "outcome": … }`。结果就绪后，`result.outcome` 是完整的[运行结果](/zh/packages/kernel/README#reading-history-and-results)。`value` 可能不存在，也可能显式为 `null`。查看 `result.outcome.status.reason` 了解技术执行结论。

在 Outcome 可用之前，JSON 失败响应采用 `{ "command": "run", "error": { "code": "CLI_ERROR", "message": "..." } }` 形式。无效的 UTF-8、格式错误的 JSON 和无效的 `--env` 选择使用 `INPUT_ERROR`，退出码为 2。参数错误使用 `USAGE_ERROR`。使用 `--json` 时，即使命令失败，也应从标准输出读取一个对象。CLI 在 JSON 模式下不会提示输入。帮助和版本始终采用文本格式。成功文本写入标准输出，失败文本、终端进度和输入提示写入标准错误。

| 退出码 | 含义 |
| --- | --- |
| `0` | `run --detach` 表示已受理，前台 `run`、`wait` 和 `result` 表示正常完成。请另行核对业务结果和交付文件 |
| `1` | 命令失败，回执、Run 或问题不存在，停止操作未经确认，或 Outcome 表明运行失败或已取消 |
| `2` | 不支持的命令、参数错误、输入编码或 JSON 无效、环境变量选择无效，或答案需要修正 |
| `3` | `result` 尚未就绪、`run` 或 `wait` 需要处理，或 `wait` 超时 |
| `130` / `143` | CLI 被 SIGINT / SIGTERM 中断 |

使用 `intloom --help`、`intloom help run`、`intloom loom build --help` 或 `intloom --version`。帮助和版本命令不会加载 Compiler 或 Kernel。

## 开发与维护 {#development-and-maintenance}

请在仓库根目录执行以下命令。

```sh
bun run build:dev
intloom-dev --help
intloom-dev loom build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

开发版启动器保留调用方的工作目录，服务和数据使用 `~/.intloom-dev`。`intloom` 和 `int` 通过同一个 npm 启动器调用匹配版本的 `@intloom/cli`，共用 `~/.intloom`。显式指定 `--data-dir` 可覆盖默认目录。参阅[开发与验证](/zh/docs/maintainers/development)。

`src/bin.ts` 和 `src/route.ts` 将调用分派到 `command/` 或 `interactive/`。参数解析、回执和 Clack 提示放在 `command/`。OpenTUI、导航和会话草稿放在 `interactive/`。字段投影、提交、服务控制和客户端操作在 `operations/` 中共享。在 `i18n/<locale>/` 下添加翻译，并对照英文检查键名和消息参数。Compiler 负责准备工作。Kernel 负责持久化 Run 事实和执行任务。

包测试覆盖命令解析、开发版启动器和真实的 Kernel 运行，包括输入、提问、取消和结果报告。仓库根目录的归档消费检查会独立安装启动器及其依赖。请将这些检查与真实模型服务验证、业务质量验证分开报告。
