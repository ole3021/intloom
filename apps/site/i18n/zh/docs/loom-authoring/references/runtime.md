# 执行模型 {#execution-model}

本页记录已确认的运行时职责。当前实现尚未覆盖完整模型，尝试启动 RUN 前请先查阅[实现状态](/zh/docs/loom-authoring/references/status)。

## 边界与职责归属 {#boundaries-and-ownership}

- Kernel 协调 RUN 的生命周期、实际包绑定、能力、资源、取消和执行事实。
- 每次受理 Loom 调用时都会为选中的一个入口创建一个 RUN。扁平 Workflow 的所有步骤共用这个 RUN，按顺序执行。不同 Run 的执行时间可以重叠。
- 入口或 Workflow 步骤每执行一次 Code 或 Agent，就会创建一条 EXE。Agent 调用的 Code 工具共用该 Agent 的 EXE。Workflow 的编排和步骤之间的数据转换不会单独创建 EXE。
- 跨 Loom 调用尚未实现。按照目前的设计，调用另一个 Loom 的公开入口时，将创建子 RUN。子 RUN 负责自己的进度、结束状态和文件产物，父 RUN 保存依赖引用。
- Code 的辅助函数在已有执行中按普通函数调用，不会动态调度子 EXE。提供给作者的上下文中没有 `context.exec`。

## 包发现与依赖 {#package-discovery-and-dependencies}

`package.json` 定义包标识。npm 分发包、解析依赖。Intloom 在数据目录里管理独立版本。只有当 Loom 必须在项目中运行时，才需要声明 `usage: project`。Kernel 仍会从宿主指定的目录读取 npm 全局元数据，并检查明确选中的项目目录里的项目包。发现阶段不加载作者模块。

项目由目录自身的 `intloom.json` 标识。上级目录的配置、`package.json` 或选作输出位置的目录都不能确定项目身份。配置中的 `looms` 映射用于启用项目 Loom 并限定运行时可用的版本。

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

npm 来源使用确切版本、语义化版本范围或 `*`（默认不含预发布版本）。即使没有 `package.json`，Kernel 也会优先使用根目录 `node_modules` 中的实际安装。在 `dependencies` 中声明后还可以按 Node 的规则查找提升到上级的包。项目本地安装由用户自行管理。本地和全局都缺包时，`intloom project add` 可以通过 `npm install -g --ignore-scripts` 全局安装。详见[安装解析](/zh/docs/reference/intloom-json#resolve)。

npm 来源的实际版本必须满足 `looms` 以及所有可比较的 npm 版本要求。本地安装损坏或不兼容时会报错，不会改用全局版本。如果 npm 指定的来源无法用版本描述，必须使用实际安装的本地依赖。

要测试项目构建，使用 `intloom project add ../notes/dist`。CLI 从调用目录解析路径，再相对真实项目根目录保存为 `file:../notes/dist` 等值。`project-file` 来源必须是完整的项目 Loom，包名和依赖版本范围须匹配。构建无效时直接报错，不回退 npm，也不会自动构建。`project add NAME` 复检已有来源，`project add NAME@RANGE` 切换到 npm，`project remove NAME` 停用该包并保留构建和数据。

在普通 Run 中准备业务目录和文件。启用时可针对 Compiler 识别的已有路径提示用户，不会执行 Loom 或授予覆盖权限。真实根目录和包名标识共享 Store，切换版本或安装来源时保持一致。项目文件应保留足够的业务信息，支持克隆或移动后从全新 Store 开始使用。

对于独立 Loom，[CLI](/zh/apps/cli/README#run-a-loom) 将位置参数解析为包名后，可以请求安装。省略版本时优先使用默认版本，其次导入完整的全局安装，最后才从 npm 获取。`NAME@VERSION` 可以新增一个版本，保留默认值。使用 `--package NAME` 时，包必须已经安装。导入后的 Loom 沿用原设置和共享 Store，更换 npm 前缀也不影响。该名称下的所有受管版本都共享这些数据。

绑定记录实际的包标识、版本、目录和来源，并单独记录项目目录。即使用了全局安装的包，仍在所选项目中运行。有关如何列出、加载和启动选定的 npm Loom，请参阅 [Kernel 发现 API](/zh/packages/kernel/README#npm-loom-discovery)。安装发生变化后必须重新选择。Kernel 将经过验证的构建产物及其实际解析出的运行时依赖以固定副本保存在所选数据目录中。构建 ID 描述打包的文件和结构，安装 ID 还涵盖实际解析出的依赖树。

将来支持子 Loom 后，应按 npm 的常规依赖规则，从调用方 Loom 的实际安装树中解析依赖。子依赖缺失或不兼容时，需要修复安装。请勿借用无关的全局包，也不要从业务工作目录中选择其他版本。目前尚未实现跨 Loom 执行。

## 共享的定义读取逻辑 {#shared-definition-reading}

SDK 负责通用的语义规则，包括选择模块导出、定义分类与校验、识别受支持的 schema、匹配引用类型和报告共通的失败信息。Compiler 和 Kernel 遵循同一套规则，避免各自解释 Loom。

各宿主仍负责实际文件解析、原生模块导入及其运行环境。SDK 不会因此引入 Node 的文件系统或进程代码、Kernel 服务或额外的加载器包。各宿主分别创建自己的函数和 schema 对象，不会把已检查的对象序列化后交给另一个进程还原。语义一致并不能保证未来的依赖树、权限或平台行为相同。

SDK 提供以下共享读取器。

```ts
readDefinition(namespace, exportName, expectedKind?);
readSchema(namespace, exportName);
readEntryTransform(namespace, exportName);
```

这些同步读取器来自 `@intloom/loom-sdk/framework`。`readDefinition` 解析带类型的入口或直接声明的 Code、Agent、Workflow，并检查是否符合预期类型。`readSchema` 和 `readEntryTransform` 选择公开 schema 和适配器，不会解析样例数据或执行回调。业务 schema 仍然可以是异步的。读取成功时保留原始值或引用。遇到预期的契约错误时返回 `{ ok: false, issues }`，每个问题都带有 `code`、`message` 和逻辑 `path`。宿主补充文件和源码位置，并处理原生模块导入失败。指定的具名导出不存在时，不会自动改用其他导出。

除了检查声明、类型和资源，Compiler 的产物验收还能证明准备好的输出在**当前环境**下可以加载和解析。它不会独立安装该包、启动 Kernel 或调用业务函数及模型。准备阶段先在一个新进程中发现定义，再补全清单和资源，随后用生成的引用在另一个新进程中加载准备完毕的包。完整的检查和构建流程见[编写与验证](/zh/docs/loom-authoring/references/authoring#4-check-and-build)。

`openKernel()` 创建的嵌入式宿主和本地服务客户端使用相同的操作。`kernel.call("loadLoom", { directory })` 选择已构建的独立包。选择受管默认版本或全局包时传入 `{ name }`，选择确切版本时传入 `{ name, version }`，选择项目 Loom 时传入 `{ name, projectDir }`。响应中的 `loom` 给出绑定信息，响应还包括展示信息和所选入口的输入提示。预览只读取清单，不导入业务模块。调用方负责收集输入。Run 进程在准备阶段将加载的结构与清单比对，并执行输入校验。详见 [Kernel API](/zh/packages/kernel/README#code-runs)。

有多个入口时，初次响应列出 `entries`。传入 `entryId` 选中一项，获取对应的 `input` 和 `entryKind`。调用 `startRun` 时传入同一个 ID。未选择或指定未知入口时在受理前失败。还可向 `loadLoom` 传入 `{ directory, inspectOnly: true }` 预览项目包，无须启用、打开 Store 或检查项目设置。启动时使用项目绑定。

独立 Loom 的本地构建通过构建目录的真实路径和 Loom 包名标识来源。在同一路径重新构建时保留 Store。不同目录或受管 npm 安装各自保存数据，即使包版本相同。

源码、构建元数据和 `context.loom` 中都应保留原始包名和版本。由宿主在来源标识中注明本地来源，不要改写 npm 包。RUN 会记录本次调用实际使用的包、版本、位置和来源。即使版本未变，重新构建后构建 ID 也可能变化。续跑时，Kernel 会核验为原 RUN 保留的副本。如果副本缺失或已被修改，Kernel 会拒绝续跑。

[CLI](/zh/apps/cli/README#run-a-loom) 能够运行本地构建产物或已安装的包、收集 JSON 输入、回答问题、读取 History，并显式续跑符合条件的 Workflow。它采用常规的 Kernel 服务、数据根目录和结果契约。App 尚未接入运行功能，也尚不支持手动清除单个 Loom 的数据。重新构建不会清除数据。使用客户端或恢复功能前，请查阅[实现状态](/zh/docs/loom-authoring/references/status)。

## 目录与本地访问 {#directories-and-local-access}

包来源、项目目录、业务工作目录 `workDir` 和 Kernel 数据目录 `dataDir` 各有用途。全局 npm 安装目录永远不会成为默认的业务工作目录。服务进程的当前目录也不会被隐式当作客户端请求的目录。

- 项目 Loom 无论安装在哪里，都绑定到所选项目的真实根目录。传入不同的工作目录会报错，不会因此切换项目或退回全局版本。
- 独立 Run 优先使用为本次 Run 选择的工作目录，其次使用为此 Loom 保存的目录。如果两者均未设置且允许自动分配，Kernel 会使用所绑定 Loom 的 `runs/<runId>/` 目录。选择某个项目作为输出目录不会改变包绑定。
- 设置 `requireWorkDir: true` 后，必须提供项目根目录或明确选择的目录。自动分配的目录不符合要求。
- 每个 Run 都有独立的 `tempDir`。未来子 Loom 的目录选项尚未确定。

交付文件的相对路径从本次 Run 的工作目录开始解析。Run 结束时，Kernel 会清理 `tempDir`，保留工作目录。结束后还要使用的文件请放在 `tempDir` 之外。

受信任的本地 Loom 具有用户本人访问文件系统和执行命令的权限。文件和命令操作不会触发 Kernel 的审批提示，但仍可能因常规操作系统限制而失败。用户选定的输入用于标识任务资源。声明的权限摘要只起说明作用。内部数据根目录及其子目录不能选作外部 `workDir`。当不同 Loom 使用同一个外部工作目录时，Kernel 会记录这一情况。

Workflow 在准备阶段解析标准 `LoomInput.files` 和文件附件。位于 `workDir` 或选定文件夹内的文件保留原路径。Kernel 将其他所选文件复制到任务中，标准文件输入使用相应副本的路径。请保留原路径引用的目录和文件。独立 Code 仍直接访问所选文件。自定义 JSON 中的路径属于业务数据，Kernel 无法从任意字符串推断要保留的内容。

## 业务结果与运行时事实 {#business-results-and-runtime-facts}

### 执行时的运行环境信息 {#execution-runtime-information}

目前已实现两组来自不同进程的信息。**`context.runtime` 描述 Kernel 进程的环境**，**EXE 诊断元数据描述实际调用 Code 或 Agent 的进程**。两者都只提供只读信息，不包含 Kernel 服务、客户端计算机配置档案、`local-build` 标记或原始环境变量字典。当前运行时支持的执行能力见[实现状态](/zh/docs/loom-authoring/references/status)。

| 字段 | 含义 |
| --- | --- |
| `locale` | 所描述的进程中实际生效的区域设置 |
| `timeZone` | 该进程中实际生效的时区标识符 |
| `platform` | 该进程所在的操作系统平台 |
| `arch` | 进程架构，不代表物理 CPU 的型号 |
| `nodeVersion` | 该进程使用的 Node.js 版本，与 `context.kernel.version` 中的框架包版本分开记录 |

两组信息共用以下包含五个字段的类型。

```ts
interface ExecutionRuntimeInfo {
  readonly locale: string;
  readonly timeZone: string;
  readonly platform: string;
  readonly arch: string;
  readonly nodeVersion: string;
}

// On CodeContext:
// readonly runtime: ExecutionRuntimeInfo;
```

SDK 负责公开类型和只读契约。Kernel 通过专用模块只采集这些字段，形成不含敏感信息的视图。组装 Context 时只需调用简单的信息读取函数，编排代码无需了解底层采集细节。采集器不管理任务状态、权限、存储或业务工作。

启动或续跑 RUN 时，Kernel 记录自身环境，通过 `context.runtime` 提供给 Code。Code 执行器在实际可执行文件及其配置生效后，另行记录工作进程的环境信息。Agent EXE 记录适配器所在的 Kernel 宿主进程的运行环境。内置适配器将与模型服务的通信交给独立进程处理。比较这两组信息可以解释 `nodePath`、架构或执行设置造成的差异，二者不能相互替代。后续读取使用已记录的快照，不会重新探测环境或调用时钟 API。

EXE 的诊断上下文只保留明确指定的必要信息，包括提供给执行方的 Kernel 和 Loom 信息、Kernel 运行环境快照，以及一份单独的实际执行环境快照。它们持久化在 `ExeRecord.metadata` 中，分为 `context: { kernel, loom, runtime }` 和记录实际环境的独立字段 `runtime`。既有的执行关联和输入数据仍由原模块负责。目录信息从关联的 RUN 读取，不复制到运行环境信息中。请勿序列化整个 CodeContext、取消信号、方法、资源句柄或原始环境。诊断元数据与作者的业务 `value` 及输出 schema 分开处理。

Kernel 在创建 EXE 时便记录元数据，此时还未调用作者的 Code 或 Agent 适配器，无需等到执行成功。即使执行失败、取消或进程崩溃，已知的元数据仍会保留。如果输入准备阶段没有创建 EXE，系统也不会为了诊断而补建一条。缺少元数据的历史记录仍可读取，不会用后来的环境信息补齐缺失字段。

这份信息中不得包含用户名、主机名、用户主目录路径、IP、PID、凭据、令牌、原始 `process.env` 或完整的 `process.versions` 对象。既有的执行标识、目录、Kernel 和 Loom 版本、能力及运行时观测信息各自遵循原有契约，不在此处重复记录。

执行设置决定环境。Kernel 和 Code 分别报告各自实际生效的环境值，无法通过这些信息修改环境。该契约本身不会改变环境变量的继承方式，也没有规定自动转发宿主区域设置的策略。服务超时和 Kernel 调度同样不受影响。等待期间的反馈由 CLI 或 App 负责。

每个进程在相应边界使用专用的运行环境信息采集器。Code 收到冻结的 Kernel 运行环境快照，SDK 将其字段和引用都声明为只读。Hello 使用其中的区域设置和时区。Code 工作进程配置的时区仍可能不同，EXE 诊断信息中可以看到这一差异。

作者通过 CodeContext 接入这些信息。Workflow 编排不会创建自己的 EXE，模型提示词也不会收到内部诊断封装。上述行为不能证明 CLI 或 App 的运行界面或某个发布版本已经通过验证。

### 内部 EXE 结果封装 {#internal-exe-result-envelope}

Kernel 将 Code 和 Agent 的实际调用统一封装为内部结果 `{ result, value?, metadata, agent? }`。`result` 记录技术层面的成功、失败或取消。存在业务返回值时，`value` 保存经过校验的值。`metadata` 提供诊断信息。可选的 `agent` 包含 Kernel 采集到的模型及用量信息。RUN 受理后，准备阶段可能在任何调用发生前就失败。此时失败信息记录在 RUN 上，不会创建 EXE。

Loom 作者无需返回、导入、解包或校验这层封装。`fn` 直接返回业务值或抛出普通错误。它的输出 schema 只看到业务值。Workflow 的输出转换同样只收到业务值，不接收 Kernel 元数据。没有返回值与返回 `null`、`false`、零或空文本含义不同。失败或取消的结果封装不会把迟到或未经校验的数据当成业务值。

运行时只在创建 EXE 时持久化一次元数据。完成记录保留技术结果、可选的业务值和 Agent 执行信息。用 `kernel.call("historyDetail", { runId, exeId })` 查看一次调用。状态为 `found` 时，响应中的 `execution` 包含已记录的 `metadata`，调用结束后还会包含 `completion`。Executor 负责调用准备好的函数，Kernel 负责选择 schema、管理 RUN 状态和采集元数据。

一个 Agent EXE 可以包含多轮模型交互和多次 Code 工具调用。宿主侧的适配器请求受管执行进程在本次 Run 的 Context 中调用已声明的工具。如有调用记录，可在 `execution.toolCalls` 中查看。History 和 Run 订阅会报告每次调用的开始和结果，不保留完整的参数或工具返回值。中断时仍未结束的活动不会被标记为成功。只有适配器取得模型用量时才会报告相应数据。

### RUN 状态、更新与结果 {#run-state-updates-and-results}

Kernel 通过 `{ kind: "open" }` 或 `{ kind: "ended", reason: "completed" | "failed" | "cancelled" }` 表示本次执行是否已经提交最终结论。尚未结束的 RUN 可能处于准备、等待回答、暂停中、已暂停、取消中或中断状态。执行阶段、待回答问题和文件情况是单独记录的事实。Loom 代码不会收到或设置自身 RUN 的技术结论。

| 操作 | 职责 |
| --- | --- |
| `kernel.call("state", { runId })` | 返回 `not-found` 或带有 `snapshot` 的 `found`。快照包括 `state`、`revision` 和对应的事件游标 `cursor` |
| `kernel.subscribeRunState(runId, { cursor })` | 从快照游标之后按顺序接收通知，续跑前后保持连续。只有包含 `updateState` 的事件会改变本地状态。还可传入 `signal` 和 `fileDeltas`，详见 [Kernel 使用示例](/zh/packages/kernel/README#following-the-state-of-one-run) |
| `kernel.call("history", { runId })` | 按提交顺序读取一页摘要。将 `nextCursor` 作为 `cursor` 传入可继续翻页。用 `kernel.call("historyDetail", { runId, historyId })` 查看单条记录的详情，详见[历史与结果](/zh/packages/kernel/README#reading-history-and-results) |
| `kernel.call("result", { runId })` | 即使没有订阅，也会立即返回 `not-found`、`not-ready` 或带有当前 `outcome` 的 `ready` |

`kernel.call("runs", { status: "open" })` 按状态筛选摘要。要查看已结束的任务，将状态改为 `"ended"`。`waitRun`、`getRunResult` 等读取底层记录的方法由 `@intloom/kernel/diagnostics` 提供的诊断服务使用。通过 `openKernel()` 接入的应用用 `call("result", …)` 读取公开结果。

Kernel 持久化 RunState 及续跑需要的事实，包括准备好的输入、已提交的步骤结果和已接受的答案。客户端的 `state` 视图包含生命周期、标识、进度、交互、诊断信息和结果可用性。快照与游标对应同一个一致的读取时点。客户端从该游标之后继续接收更新，并根据变更类型更新本地视图。Kernel 连接、执行进程句柄和凭据不写入记录。

业务结果正文不通过状态流传输。重新连接时，可以按 ID 读取当前 Outcome，也可以从最后应用的游标处继续。如果回放存在缺口，需要重新获取快照。使用相同 ID 续跑失败的 Workflow 时，RUN 会重新变为 `open`，当前 Outcome 变为 `not-ready`。此前已提交的最终结论仍保留在 History 中。

结果就绪后，`snapshot.state.elapsedMs` 是 `updatedAt` 与 `createdAt` 相差的毫秒数，包括等待和中断的时间。执行期间，`updatedAt` 表示最后一次更新的时刻，显示实时耗时应使用当前观察时间。EXE 的 `createdAt` 和 `completedAt` 记录一次调用的起止时间，其中也包括等待时间。

### 业务值与观测信息 {#business-values-and-observations}

`RunOutcome.value` 可以是 Code 的返回值、Agent 校验后的文本或结构化返回值，也可以是 Workflow 最后一个已提交 Step 的 `data` 或 `error` 分支值。Kernel 只移除自身添加的入口封装。普通对象保留原有的键，`null`、`false`、`0` 和空字符串都保留为有效值。如果没有返回值，即使 RUN 已完成，结果中也不会出现 `value`。

客户端调用 SDK 的 `readLoomOutcome(outcome.value)`。该函数**只在根节点**识别 SDK 的 `intloom.loom-outcome/v1` 格式，并忽略已知 v1 对象中的附加字段。如果返回 `undefined` 且原始结果有值，应展示原始文本或 JSON。未知格式和格式错误的展示字段不会影响 Run 的技术结论。详见[作者侧示例](/zh/docs/loom-authoring/references/components#returning-a-result-for-people-and-programs)。

Kernel 分别报告 Run 的技术 `status`、可能出现的技术 `error`、已确认的 `files`（包括失败或取消之前写入的文件），以及检查声明路径得到的 `outputs`。声明的文件缺失属于一项检查结果。文件缺失或业务拒绝都不会将正常完成的执行改判为技术失败。

文件回执标识路径，不保留文件内容的历史副本。当前尚不支持跨 Loom 执行，也没有 `step.childRun` 视图。按照目前的规划，子 RUN 完成收尾后，父 RUN 才能取得它的业务结果。

## Code 调用前的准备 {#code-invocation-preparation}

提交时可以携带客户端生成的请求 UUID。如果提交响应丢失，可通过 [CLI 回执查询命令](/zh/apps/cli/README#recover-a-submission-receipt)找到已受理的 Run。暂时查不到的回执稍后仍可能出现。请求 ID 用于防止重复受理，但重新执行尚未提交的 Workflow Step 仍可能再次产生外部影响。

创建 RUN 前，Kernel 校验请求，解析来源及所需目录，并检查所有可执行入口及条件分支中 Agent 步骤所需的模型用途。如果缺少配置，系统会一次返回所有缺失项，不提供 RUN ID。推理强度计划和实际执行只针对选中的入口。已受理的 RUN 从 `preparing` 开始，在校验公开输入 schema 期间也能被观测和取消。

实际调用 Code 前，Kernel 会校验公开输入。输入校验失败时，准备失败信息保留在 RUN 上，不会调用 `fn` 或虚构 Code EXE。准备成功后创建 Code EXE 并调用 Exec。Kernel 先校验返回的输出，再执行转换或继续后续流程。EXE 和 RUN 的结论及收尾由 Kernel 负责。Exec 不决定业务 schema 策略，也不会因为 `fn` 返回了结果就认定任务成功。

Agent 入口在准备公开输入和 Agent 请求期间也保持 `preparing` 状态。准备成功后启动一个 Agent EXE，不会启动 Workflow。Kernel 调用配置好的模型，校验结果后再结束 RUN。即使 RUN 已受理，不可用的输入、结果 schema 或工具声明仍可能使其在发出模型请求或创建 EXE 之前失败。

业务数据跨越进程或持久化边界时必须是兼容 JSON 的普通值，包括为 Exec 准备的输入及其原始返回结果。没有业务返回值时还允许使用 `void`。`null`、`false`、零和空文本仍是实际值。这一契约不提供对任意 JavaScript 实例的有损自动转换，也不允许先返回实例再依赖后续 schema 修复。

Kernel 在同一个受管执行环境中编排调用，先用选定的输入 schema 解析数据，再调用无需了解业务 schema 的轻量 Executor，最后用选定的输出 schema 解析结果。连接、能力和执行事实仍由 Kernel 主进程负责。整个过程无需第二个 Kernel 服务，也不会为每个 schema 单独启动工作进程。

## 取消、错误与恢复 {#cancellation-errors-and-recovery}

作者使用普通错误报告失败，并通过收到的信号配合取消。运行时负责任务结论，会忽略可能推动已取消 RUN 继续执行的迟到结果。返回 Workflow 的 `error` 分支与抛出执行异常含义不同。

准备阶段、等待 schema 解析和实际执行都受同一次 RUN 取消操作控制。异步解析本身无法中断任意回调。取消宽限期结束后，宿主可以终止受管进程。关闭观测迭代器只会停止观测，不会停止任务。系统没有针对 schema 单独设置超时或重试策略。

使用 `pause` 停止 Workflow 的当前尝试，任务仍未结束。Kernel 等待工作进程和受管命令停止，保留临时材料。取消优先。独立 `ask` 步骤保留待答问题和原步骤尝试。已终止的 Code 或 Agent 调用中的提问需要重新尝试。独立的 Code 和 Agent 入口无法暂停或续跑。

续跑保持原 RUN，核对原构建、共享数据、工作目录、输入和模型访问权限。Kernel 在执行前记录步骤位置，只有 `step.commit` 推进 Workflow。未完成的 Code 或 Agent 步骤发起新尝试并生成新 EXE ID，已有准备好的输入时直接复用。之前提交的结果保持不变。JavaScript 状态和模型会话会丢失。重试可能重复写文件、修改 Store、产生费用或调用外部服务。必须只发生一次的操作请使用业务幂等键。

暂停和等待中的 Workflow 保留模型引用。Kernel 只记录环境变量名，重启后请重新提供值。若回答已保存但未能继续执行，请续跑原 RUN，无需再次提交答案。

续跑加载的是 Kernel 为原 RUN 保留并核验过的构建和依赖副本。重新构建或移除原目录不会替换这份副本。如果保留的副本缺失或已被修改，Kernel 会拒绝续跑。外部输入和工作目录中的文件仍可能发生变化。

宿主崩溃后，本地 Kernel 服务会检查之前的工作进程和受管命令进程组。确认它们停止后，即可根据已记录的事实完成 RUN 收尾，无需加载原始构建产物或调用 Step。如果无法充分确认它们已停止，结果会保持 `not-ready`。只有显式续跑才会再次执行 Step。

确认升级时，旧 Kernel 会暂停符合条件的 Workflow，终止独立的 Code 和 Agent 执行。新服务只会尝试自动继续本次 `upgradeId` 暂停的 Workflow。用户主动暂停的任务仍然暂停。`0.6.x` 服务可等待活动任务结束，或在用户确认后终止它们。
