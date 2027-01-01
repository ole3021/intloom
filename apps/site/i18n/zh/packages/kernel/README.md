# @intloom/kernel {#intloomkernel}

Kernel 在 macOS 和 Linux 上执行 0.8 协议的 Loom，提供执行上下文，记录 Run、组件执行、提问和交付事实。

<a id="where-to-make-a-change"></a>

[服务与绑定](#service-and-bindings) · [Run 与历史记录](#runs-and-history) · [执行记录](#executions) · [上下文与存储](#context-and-storage) · [持久化与验证](#persistence-and-verification)

## 服务与绑定 {#service-and-bindings}

`openKernel()` 和诊断入口的 `startServer()` 都接收 `KernelOptions`。按包名解析得到 `ResolvedLoom`，其绑定类型为 `NamedLoomBinding`；按构建目录解析得到 `ResolvedLocalLoom`，其绑定类型为 `LocalBuildBinding`。两种预览都通过 `requiredPurposes` 和 `missingPurposes` 返回所需及未配置的模型用途。

每个 `dataDir`（默认为 `~/.intloom`）由一个宿主负责调度 Run。调用 `openKernel(options)` 可打开嵌入式宿主。它的 `call` 和 `subscribeRunState` 与 HTTP 客户端使用相同的操作。宿主的所有者调用 `close()` 取消工作、完成清理并释放目录。`@intloom/kernel/diagnostics` 公开较底层的 `startServer`、`KernelServer` 和记录类型，供维护、测试和恢复使用。

彼此独立的进程可以共用一个本地服务。

```ts
import { acquireKernel } from "@intloom/kernel/client";

const kernel = await acquireKernel({ dataDir: "/path/to/data" });
const { loom } = await kernel.call("resolveLoom", { directory: "/path/to/build" });
const { runId } = await kernel.call("startRun", { loom, input: { nickname: "Ada" } });
// A later process can use the same directory and Run ID.
const read = await kernel.call("result", { runId });
```

`acquireKernel` 启动或复用一个独立在后台运行的本地 Node 宿主。`probeKernel` 只检查已经存在的目录，返回 `undefined` 表示已停止。若占用目录的宿主不兼容或无法连接，则会报错。`connectKernel(port)` 可以跳过目录发现，直接连接指定端口。SQLite 中的 `runtime_owner` 占用记录决定哪个宿主有权调度 Run。

取得目录使用权后，HTTP 宿主将一个私有文件重命名为 `runtime.json`，借此公布服务位置。该文件只包含 `instanceId`、`pid` 和 `port`。宿主会先移除自己的服务位置提示文件，再释放目录使用权。客户端根据实例 ID 和规范化的数据目录核对正在运行的端点。服务正常时，无须打开 SQLite 即可发现服务。如果提示文件缺失、过期或不可用，客户端就改为只读查询占用记录。这种方式也适用于嵌入式宿主和旧版服务。

如果在线端点超时，发现流程会刷新提示信息并重试就绪检查，前后最多发出三次 GET 请求，每次限时三秒。持续超时会报告连接错误。这样可以避免宿主响应慢时，客户端反复访问同一个已被锁定的数据库。

回退到 SQLite 查询时，只有读取遇忙才会重试，每次重试前都会关闭连接。等待时间上限为 2.5 秒。达到上限会抛出 `LoomError`，将 `details.stage` 设为 `discovery`，将 `details.sqliteCode` 设为 `SQLITE_BUSY`。数据库繁忙不会让客户端自行启动宿主或重放操作。诊断信息会记录 `waitedMs` 和 `attempts`。HTTP 宿主启动、服务请求及 Loom KV 访问阶段遇忙失败时，阶段标记分别为 `startup`、`operation` 和 `store`，`elapsedMs` 记录该阶段总耗时，尝试次数记为一次。只有服务发现阶段采用重试策略。`probeKernel`、`acquireKernel` 和 `connectKernel` 都可在第二个参数中接收可选的 `AbortSignal`，用于取消服务发现和就绪检查。锁、取消和过期端点的测试见 `test/discovery.test.mjs`。

`GET /service` 返回规范化目录、实例 ID、端口、Kernel 包版本、`protocolVersion: "0.18"` 和 `controlVersion: 1`。`discoverKernel` 可以跨版本读取端点，`probeKernel` 和 `connectKernel` 要求业务协议匹配。直接调用方可以向 `127.0.0.1` 的 `/v0.18/<operation>` 发送包含 JSON 对象的 POST 请求，无须凭据。可选的 `If-Match: "<instanceId>"` 前置条件可将请求限定在服务的某一次运行期间。

`KernelOperations` 定义请求和响应类型，位于 `@intloom/kernel/protocol`。`src/operations.ts` 为两个入口提供同一份实现。`src/service/http.ts` 将 HTTP 和 SSE 接入宿主。`src/client/` 负责发现、实例检查、调用和重连。`src/protocol/` 校验接收到的响应和事件，整个过程无须打开数据库或导入调度器。

如果有 Run 正在受理、执行或收尾，普通的 `stop` 会立即返回 `confirmation-required`。强制停止会关闭受理入口并取消进行中的工作。关闭期间，`GET /service` 报告 `accepting: false`。在监听器关闭前，已连接的客户端仍可检查状态并再次请求关闭。实例前置条件过期时，服务返回 HTTP 412。断开连接不会取消 Run。

### 切换本地服务 {#switching-the-local-service}

切换到 0.8 前，请用原版 CLI 完成旧任务、停止服务并备份整个数据目录。为 0.8 指定新的 `--data-dir DIR`，重新配置所需模型。保留旧目录，以便用对应版本访问原有数据。Kernel 拒绝不兼容的服务和数据库，不会自动导入旧任务、设置或 Store。

`acquireKernel` 复用当前构建或兼容的新版宿主，设置 `readOnly: true` 时也会复用兼容的现有服务。变更存在风险时，需要 `confirmUpgrade(plan)` 返回 `true` 或 `"wait"`。拒绝或缺少确认时抛出 `KernelUpgradeRequiredError`。请核对 `plan.busy` 和各任务的 `action`、`step` 和 `needsEnvironment`。若出现未经确认的新任务，可能返回 `upgrade-plan-changed`。有操作正在处理时，请等待完成。

`src/client/runtime.ts` 核验 Kernel 包（`buildId`）和实际依赖树（`runtimeId`）。候选进程从独立副本加载，通过 IPC 报告准备就绪。当前宿主停止受理、记录交接、暂停符合条件的 Workflow、终止独立调用，再释放所有权。此后候选进程才能打开 SQLite。`src/runs/upgrade.ts` 继续本次 `upgradeId` 暂停且符合条件的任务。检查 `info.upgrade.resumed` 和 `info.upgrade.paused`。用户主动暂停和独立提问的等待状态在切换后保留。

如果激活失败且数据库仍允许，客户端可以重启核验过的原运行副本。重启成功会报告 `upgrade-rolled-back`。交接未完成时，请用目标版本的客户端重试。已记录的新版会阻止自动降级。旧版运行副本无法逆转不兼容的数据库迁移。切换版本前请备份数据目录。

### 经过验证的构建产物 {#verified-builds}

Kernel 读取 `loomProtocol: "0.8"` 和[产物格式 5](/zh/docs/reference/artifact)。单入口 `entry` 编译为 `entries.main`。Workflow 预览包含输入和结果 Schema 及递归的 `definition.steps` 节点树。执行进程从固定构建的模块中加载原始 Schema 和回调。

- `src/installations/compiled.ts` 检查清单标识。`buildId` 的计算范围包括规范化后的清单和按顺序排列的交付文件哈希。预览时读取已保存的输入提示、权限、必需的模型用途和 Step 路由。Code 或 Agent 的输入可能没有 JSON Schema 提示。
- `src/installations/snapshot.ts` 解析已安装的依赖图，包括可选依赖和对等依赖，并核验文件清单。`installationId` 还涵盖依赖内容、依赖图中的连接关系和文件执行权限。`artifacts.ts` 在 `builds/<installationId>` 下暂存私有副本，验证通过后才切换到该副本。只要源文件和依赖文件的元数据仍然匹配，后续选择就会复用这份副本。依赖中不支持的链接会被拒绝。这项机制只限定本地执行所使用的内容，不提供沙箱隔离或真实性签名。
- `src/installations/binding.ts` 重新检查所选的逻辑来源、构建产物和安装实例。即使版本未变，更改代码或依赖后也需要重新选择。设置和 Loom KV 跟随逻辑来源。较早的 Run 保留各自的原始副本，以便恢复。安装的不同依赖图越多，磁盘占用也越大。保留的构建产物不会自动回收。
- 预览和受理阶段不会运行业务模块。执行时由单个进程导入锁定的入口，将实际描述与构建产物中的描述核对后，才会调用作者函数、执行 schema 转换或调用模型。

### 发现 npm Loom {#npm-loom-discovery}

`server.listLooms()` 列出受管默认版本和全局候选包。将 `globalModulesDir` 设为 `npm root -g` 返回的路径可指定全局来源。诊断接口中的 `server.refreshLooms()` 重新扫描该目录，且不会导入入口模块。`listLooms({ projectDir })` 列出项目的候选包。

`project` 的 `init` 和 `status` 操作接收 `{ action, projectDir }`，`remove` 还需 `name`。`src/installations/project.ts` 只在指定根目录初始化 `intloom.json`。`add` 接受 `name` 和可选的 `range`，或指向项目专用 Loom 构建产物的绝对路径 `directory`。两种形式都可传 `confirm`，遇到未确认的已有路径返回 `confirmation-required`。参阅[项目配置](/zh/docs/reference/intloom-json)及 `test/project.test.mjs`。

显式指定目录时保存为相对的 `file:` 来源。`src/installations/npm.ts` 检查构建标识、项目用途和依赖版本要求。`project-file` 与 npm 来源按真实根目录和包名共享 Store。目录查找失败时停止选择。仅传包名会复检原来源。显式传入范围会选择 npm，优先使用本地安装，再选全局安装。两处都缺包时，使用 npm 全局目录的服务可以执行禁用生命周期脚本的 `npm install -g`。

| 选择方式 | 来源 |
| --- | --- |
| `resolveLoom({ name })` | 受管默认版本，缺少时使用全局安装的独立包 |
| `resolveLoom({ name, version })` | 已安装的指定确切版本 |
| `resolveLoom({ name, projectDir })` | 已启用的项目专用 Loom，遵循[项目依赖规则](/zh/skills/loom-develop/references/runtime#package-discovery-and-dependencies) |
| `resolveLoom({ directory })` | 独立的本地构建产物 |
| `resolveLoom({ directory, inspectOnly: true })` | 也可静态预览项目专用 Loom，此时不加载项目设置或 Store，不接受 `reasoningEffort`。启用后传入 `name` 和 `projectDir` 检查推理强度 |

可运行绑定的预览包含设置、模型可用性和工作目录选择。缺少的配置列在 `missingPurposes` 中。有多个入口时，`resolveLoom` 和 `acquireLoom` 返回全部 `entries` 和已声明的 `defaultEntry`。包概览没有顶层的 `input`、`entryId` 或 `entryKind`。传入 `entryId` 可预览单个入口。带 `reasoningEffort` 的预览需要选定一个入口，省略 ID 时使用默认入口。

`startRun` 使用指定的 `entryId`、声明的默认入口或唯一入口。若要覆盖默认值，在预览和启动时显式指定同一个 ID。指定未知 ID，或多入口构建没有默认值且未指定入口时，会在创建 Run 前返回可用 ID。每个 Run 恢复时沿用原先选定的 ID 和固定构建。带 `defaultEntry` 的产物和预览要求 Kernel 和客户端都使用 0.9.1 或更高版本。

`effortPlan` 只描述选中的入口。检查整包是否就绪时，逐一解析需要模型的入口，查看 `missingPurposes` 和 `effortPlan[].issue`。待确认路径和 Store 问题会影响所有入口。

`src/installations/acquire.ts` 串行处理受管安装和迁移。`acquireLoom({name, version?})` 复用已安装的版本。只提供包名且没有默认版本时，先尝试导入已有的全局安装。否则 npm 使用 `--ignore-scripts` 在暂存目录中安装。指定确切版本不会改变默认值，原来没有默认值时也不会设置。`installLoom` 设置首个默认值，支持 `fromGlobal: true`。Kernel 在登记前核验包和依赖。全局文件保留原位。

使用 `listInstallations({ name? })` 查询受管版本，通过 `useLoom({ name, version })` 更改默认值。`removeLoom` 保留共享数据和已有任务的构建。`upgradeLoom({ name })` 检查 npm 的 `latest` 标签，激活更新或兼容的版本，返回 `name`、`previousVersion`、`version` 和 `status`（`upgraded` 或 `current`）。这些操作都不创建 Run。

当 `package.json` 缺少 `loom` 字段时，`src/installations/npm.ts` 通过包根目录的 `loom.yaml` 识别旧版全局安装。按名称显式查询时，即使两种标记都不存在，也能诊断包身份匹配的安装。两种情况都报告 `details.reason: "incompatible-loom"`。受管安装权限错误包含 `details.reason: "npm-permission"`。`src/installations/catalog.ts` 记录默认版本和导入来源。更换 npm 前缀后，`source: "managed"` 仍沿用该来源的设置和 Store 标识。历史中的 `installed` 绑定保留原来的标识。

### 设置与目录 {#settings-and-directories}

`getSettings` 返回所选范围保存的配置，`setSettings` 整体替换该范围，`{}` 清空它。对应的嵌入式操作为 `getGlobalSettings` / `setGlobalSettings`、`getProjectSettings` / `setProjectSettings` 和 `getLoomSettings` / `setLoomSettings`。使用 `setModel` 单独修改一个用途，传入 `model: null` 删除该用途的本层选择。项目和独立 Loom 分别按用途继承全局。覆盖会替换整条引用，包括可选参数。嵌入式宿主的 `modelOverrides` 优先级最高，只对当前进程生效。

Agent 可以声明 `modelPurpose` 为 `default`、`reasoning` 或 `coding`，省略时使用 `default`。各用途独立匹配。每个用途可以选择一条 `ModelRef`，包含模板 `type`、稳定的连接 ID（`instance`）、精确的 `model` ID 和可选的 `options.reasoningEffort`。省略强度时采用模型支持的作者建议。字符串表示固定档位，`null` 表示明确交给服务决定，`"none"` 是请求的一个具体档位。旧的 `{ id, capabilities? }` 保留原有宿主适配器和环境变量约定。

`getSettings` 和 `setSettings` 使用扁平的用途映射。磁盘上的全局和独立 Loom 文件使用 `schemaVersion: 1`，把映射放在 `models` 下。独立 Loom 另可保存 `workDir`。受管版本共用设置，同名本地构建单独保存。项目设置要求已有 `intloom.json`。项目 `models` 可以引用本地 `providers`，Provider 进程从根目录 `.env` 读取 `apiKeyEnv` 指定的变量。继承的全局用途沿用全局连接。显式覆盖的设置失效时会阻止提交。


Kernel 在受理和续跑前检查选中入口的全部模型用途，包括条件分支和循环内的步骤。纯 Code 入口无需配置模型。缺少的用途会一次列出。

项目 Run 使用项目根目录。独立 Run 依次选用显式指定的 `workDir`、该 Loom 保存的工作目录，以及允许自动分配时专属于此 Run 的 `runs/<runId>/`。设置 `requireWorkDir: true` 后，必须选定目录。目录移动后，预览仍会显示保存的路径，方便客户端替换或清除设置。受理时会校验实际选用的目录，路径不可用就拒绝请求，不会改用自动分配的目录。

选择结果中的 `effectiveModels` 将已配置的模型用途映射到 `{ model, source, issue? }`，其中 issue 说明本机引用问题。`source` 可为 `global`、`project`、`loom`，或由嵌入式宿主覆盖时的 `host`。`workDir` 描述所选路径及来源。尚未确定目录时，它只标明 `run` 或 `required`。选择时可传入仅对本次预览有效的 `workDir`。只有发起新提交时，才会创建 Run 并应用当时的设置。

### 推理强度 {#reasoning-effort}

`resolveLoom` 和 `acquireLoom` 可以接收临时的 `reasoningEffort`，并为 Agent 位置返回 `effortPlan`。向 `startRun` 传入同一份调整、模型所属的 Loom 绑定和业务输入。预览不会保存调整。以下示例对 Meeting Notes 全程使用低档，仅在执行复检时使用高档。

```ts
const reasoningEffort = {
  all: { mode: "fixed", value: "low" },
  steps: { recheck: { mode: "fixed", value: "high" } }
} as const
const preview = await kernel.call("resolveLoom", { directory, reasoningEffort })
const { runId } = await kernel.call("startRun", {
  loom: preview.loom,
  input: { prompt: "Alex will deliver the report on Friday." },
  reasoningEffort
})
```

1. 先根据模型引用选择账号和模型。`src/runs/effort.ts` 按每个位置依次检查本次步骤、本次全程、已保存选择、作者步骤建议、Agent 建议和服务默认。
2. `author` 跳过优先级较低的用户选择。`service_default` 省略参数。`fixed` 使用精确档位。受理时只检查最终档位。临时选择可以替换失效的固定档位，授权、可见性和启用范围仍需检查。
3. 作者建议不受支持或无法核实时，提示并省略。用户明确选择不支持的值时阻止受理，资料未知时提示并尝试。旧宿主适配器不接受显式档位。Code 或不存在的步骤均不能单独调整。
4. `effortPlan` 给出建议、已保存设置、本次选择、生效值、可用档位和警告或问题。Provider 的 `agent-receipt` 在 `effort` 中记录选择依据，`modelRef` 记录实际请求参数，用量独立记录。
5. `previewResume` 读取固定的 Workflow 构建。它和 `resume` 省略 `reasoningEffort` 时保留原 Run 调整，传入新选择时整体替换，传 `null` 清除。续跑重新检查当前设置，受理后保存新选择，保留已有回执。修改设置或答题不会改变正在进行的尝试。

`test/effort.test.mjs` 验证回环请求、历史重建、跳过的分支和重启后的模型选择。

### Provider {#providers}

`ProviderConfig` 描述模型连接的已保存设置。`ModelRef` 用提供方 `type` 和 `instance` 选择连接，再用 `model` 选择模型。内部类型 `ProviderConnection` 描述运行时解析出的连接。

**Provider** 的模板和模型资料随 `src/providers/provider-catalog.json` 分发。`providerCatalog` 返回表单规则。`listProviders` 返回连接、授权状态、候选和实际启用的模型，可用 `refresh: true` 查询 ChatGPT 订阅或 OpenCode Zen 的账号目录。`saveProvider` 新建或替换一个连接。`removeProvider` 仅删除连接配置。更新和删除可携带 `previous` 检测冲突。连接配置省略 `models` 时跟随来源，设置后只启用列出的 ID。`modelHints` 只补充已有模型，与 `models` 互斥。私有网关使用 `models` 提供 ID。

`catalogSource` 可为 `shared`、`manual` 或 `account`。只有使用账号目录的连接报告 `catalogStatus`。新会话初始为 `not_loaded`，成功后以完整结果替换可见列表，空列表也算成功（`synced`）。刷新失败时保留上次结果并标记 `stale`，没有上次结果则标记 `error`。Kernel 按连接和登录会话在内存中缓存列表，不写入用户文件或共享目录。受理 Run 前，Kernel 会为每个需要的账号连接刷新一次目录。刷新失败会阻止运行。

账号决定哪些模型可见，也决定它明确返回的能力、限制和参数选项。连接配置可缩小启用范围、自定义显示名、补充缺失字段，剩余缺省值来自共享目录。`src/providers/openai/` 负责 OpenAI 授权、账号目录与专有协议处理。通用存储使用 `src/providers/contracts.ts` 的 `Model` 和 `ModelRef`。

MiniMax China 使用 Responses 共享目录。更新其 JSON 模式、工具和强度信息时，请核对[支持的模型](https://platform.minimax.cn/docs/guides/text-models-matrix)。OpenCode Zen 使用[密钥可见的模型列表](https://opencode.ai/docs/console/api/models/)。`src/providers/zen.ts` 保留外部客户端可用的对话模型，读取能力和强度信息。列表无法覆盖模板的推理地址。更换 API Key 后旧账号列表失效。项目密钥在每次受理时单独查询。

OpenAI 订阅同步保留可见模型的顺序。Kernel 将 `context_window` 映射到 `limits.contextWindowTokens`，忽略描述可选最大窗口的 `max_context_window`。可选档位 `parameters.reasoningEffort.choices` 按 `supported_reasoning_levels` 顺序生成。空数组表示不允许指定档位，字段缺失时由连接配置或目录补充，仍缺失则标记为未知。只有列在可选档位中的 `default_reasoning_level` 才会作为目录信息显示。省略强度时由服务决定实际采用的档位。订阅模板独立补充已核实的工具调用和 JSON 能力，与 API Key 模板分开维护。

通过 `@intloom/kernel/client` 的 `authorizeProvider` 调用本机 Provider 完成登录或退出。Provider 子进程处理 API Key 或浏览器登录，使用系统凭据库并核对授权目标。凭据不经过 HTTP 设置接口。要清除授权，应先退出再删除连接。请只在受信任的本机环境中运行，进程分离无法防御同一用户下的恶意代码。参见 `test/provider-settings.test.mjs` 和 `test/provider-runtime.test.mjs`。

**测试**覆盖以下场景。`test/inspection.test.mjs` 统计工作进程的启动次数，测试替换依赖、损坏锁定的构建产物以及原始构建产物消失后的续跑。`test/npm-loom.test.mjs` 验证全局和项目选择。`test/admission.test.mjs` 验证输入快照、回滚和持久化回执。

## Run 与历史记录 {#runs-and-history}

### Code 类型的 Run {#code-runs}

`startRun` 在开始异步准备前为有限的 JSON 输入创建快照。`src/runs/admission.ts` 在 SQLite 之外核验绑定、模型用途和工作目录。`src/runs/records.ts` 一并提交请求回执、创建记录、初始投影以及可能存在的共享工作目录提示。Run 受理后才开始执行并解析业务输入。例如，昵称无效可能导致 Run 失败，且没有产生任何组件执行。

```ts
import { randomUUID } from "node:crypto";
import { openKernel } from "@intloom/kernel";

const kernel = await openKernel({ dataDir: "/path/to/data" });
try {
  const { loom } = await kernel.call("resolveLoom", { directory: "/path/to/build" });
  const requestId = randomUUID();
  const { runId } = await kernel.call("startRun", { requestId, loom, input: { nickname: "Ada" } });
  const read = await kernel.call("state", { runId });
  if (read.status === "found" && read.snapshot.state.status.kind === "open") {
    for await (const event of kernel.subscribeRunState(runId, { cursor: read.snapshot.cursor })) {
      if (event.updateState?.change.set.status?.kind === "ended") break;
    }
  }
  console.log(await kernel.call("result", { runId }));
} finally {
  await kernel.close();
}
```

需要恢复能力的客户端应在提交前保存一个 UUID。省略时，HTTP 客户端也会生成一个。如果传输失败导致无法确认请求是否获受理，可以从 `SubmissionUnknownError.requestId` 取得请求 ID。请在同一数据目录下查询 `receipt({requestId})`。找到回执即可确定原来的 Run。`not-found` 仅表示读取当时没有可见的提交记录。用同一 ID 再次提交会被拒绝，错误详情中会包含两个 ID。写操作不会自动重放。

### 跟踪单个 Run 的状态 {#following-the-state-of-one-run}

只需要状态时使用 `observeRun(client, runId, {signal})`。同时需要状态、有序历史记录和最终结果时使用 `observeRunHistory`，后者会分页读取到初始快照的游标位置。两个函数都会处理记录缺口并重新连接到同一数据目录。

`GET /v0.18/events?runId=…&cursor=…` 以流的形式发送 `RunStateEvent`。自定义读取器即使遇到没有状态变化的事件，也要保留 `event.cursor`。调用 `mergeRunStateUpdate` 时，只传入事件中的 `event.updateState` 作为更新内容。重连时，将起始快照的游标设为最后一条已消费事件的游标。发现缺口时，需要重新取得快照并确定历史记录的读取边界。`change.question` 会新增或更新一条问题记录，并将已关闭的问题移出待处理列表。

启用 `fileDeltas: true`（事件 URL 中写作 `fileDeltas=1`）后，一次交付可以通过 `change.file` 送达。先移除同一路径的旧回执，再追加新回执。较早的修订仍可能通过 `change.set.files` 提供完整列表。`mergeRunStateUpdate` 可处理两种形式，`observeRun` 会自动请求逐项回执。未启用此选项的订阅方会在每次文件变化时收到完整列表，包括在两次交付之间重连的情况。

`observeRun` 在首次读取遇到连接中断时会重试，事件流中断后会从最后一个已应用的游标继续。默认情况下，它会检查已知端口，并可重新发现同一数据目录下已重启的宿主，但不会启动宿主。端点正在停止（HTTP 503）或实例已更换（HTTP 412）时，会抛出 `KernelEndpointUnavailableError`，该错误由 `@intloom/kernel/protocol` 导出，也可能触发重连。调用方可提供自己的 `reconnect` 回调。如果传输继续失败，将持续重试，直到观察器重新连接或收到中止信号。观察器不会重新发送写操作。

### 读取历史与结果 {#reading-history-and-results}

History 保存执行事实与内部恢复材料。Run 记录保存绑定、执行设置、重试位置和已提交值的引用。组件执行和问题各有查询记录。客户端读取 `RunState` 时无须加载 Workflow 输入和中间结果。使用 `phase` 筛选暂停的任务，通过 `RunPage.issues` 和历史中的 `unavailable` 定位不可读的记录。查看结果无须重新打开原构建。

| 问题 | 读取方式 |
| --- | --- |
| 有哪些任务？ | `listRuns(options?)` 默认按创建顺序分页读取摘要。设置 `order: "desc"` 可优先读取最新记录。排序方向和筛选条件必须与游标匹配。`status` 可筛选 `open` 或 `ended`。服务的 `runs` 操作还可以将结果限定为当前实例中活动的 Run。 |
| 本次 Run 发生了什么？ | `history({runId, limit?, cursor?, through?})` 默认读取 100 条摘要，每页最多 1000 条。下一页游标保留读取上界。`readRunHistory` 读取全部页面。可在本地按 `executionId` 或 Step 的 `attempt` 筛选。`getHistoryEntry(historyId)` 读取当时记录的详情，即使续跑成功，也能查到之前的失败。 |
| 这次执行如何结束？ | `getRunOutcome(runId)` 返回 `{ status: "not-found" }`、`{ status: "not-ready" }` 或 `{ status: "ready", outcome }`。从记录中重建结果无须订阅，也无须正在运行的调度进程。 |

每个 Run 保留 `entryId`、`entryKind`、显示信息和固定构建。用 `runs({ entryId: "main" })` 筛选单入口任务，用 `runs({ projectDir })` 按项目筛选。

服务的 `historyDetail` 接受 `runId`，还必须从 `historyId`（正的安全整数）和 `executionId`（UUID）中指定一个且仅一个。`found` 响应包含 `entry` 或 `execution` 之一。记录缺失、ID 属于其他 Run 或执行不属于 Run 时，返回 `not-found`。服务会隐藏宿主内部信息和内部恢复材料。显式查询的详情仍可能含有业务输入、被拒绝的答案、错误及模型输出。嵌入式宿主保留对完整记录的访问权。

`runs` 和 `listRuns` 接受可选的 `text` 筛选条件。查询非空白时，按字面子串匹配，忽略大小写，并在命中的摘要上附加 `hits`。分页以 Run 为单位。所有直接匹配的问题和回执都带有相应的问题 ID，待处理和已推迟的问题排在前面。答案文本和所选标签来自已接受的提交及原问题。若未直接匹配，则依次从文件路径或声明的输出引用、当前公开值、Run 与包的标识、显示名称或项目路径中选取首个匹配项。搜索范围不包括输入、草稿、原始错误和文件内容。摘录可能包含敏感业务文本。只有规范化后的查询和筛选条件相同时，才能复用游标。空白查询走普通摘要读取流程，不读取答题历史。

`src/runs/search.ts` 分批匹配候选项。常规搜索在批次之间让出执行权，以便运行时处理答案。搜索期间可能出现并发变更，因此写入后应刷新之前的结果。`src/runs/history/view.ts` 控制服务对外提供的记录视图。`test/search.test.mjs` 覆盖游标、回执和摘录。`test/history-detail.test.mjs` 检查记录归属、隐私及续跑。

在当前收尾操作提交前，公开的 `status` 为 `{ kind: "open" }`，提交后变为 `{ kind: "ended", reason }`。结束原因可以是 `completed`、`failed` 或 `cancelled`。请求取消或发现宿主中断后，Run 会保持打开状态，直到收尾完成。显式续跑会重新打开同一 ID 的 Run，上一次收尾记录仍保留在 History 中。

`RunOutcome` 包含 Run ID、`workDir`、已结束的 `status`、失败或取消时的技术性 `error`，以及可选的公开 `value`。Workflow 的 `value` 是根流程通过校验的完整返回值，包括 `null` 或名为 `error`、`data`、`next` 的业务字段。`files` 报告已确认的文件写入，`outputs` 单独报告对声明路径的检查结果。即使 Run 失败或取消，两者都会保留。[可选的 Loom 展示格式](/zh/skills/loom-develop/references/code#returning-a-result-for-people-and-programs) 由 SDK 定义。

`locateRunFile({ runId, path })` 在执行宿主上检查已记录的交付。`available` 响应包含当前解析出的路径，指向该 Run 工作目录中一个可读的普通文件。其他响应区分 `not-found`（未找到 Run）、`not-recorded`（未记录路径）、`outside-work-dir` 和 `unavailable`。用户请求打开文件时，客户端会重新检查。本地 CLI 在用户会话中调用系统默认程序。单独查询路径不会打开查看器，也不会改变 Outcome。

客户端入口 `@intloom/kernel/protocol` 导出状态和 Outcome 的 schema 及类型、读取响应，以及状态事件与合并契约，无须启动或加载运行时。`src/protocol/` 定义这些契约，`src/runs/outcome.ts` 根据持久化记录生成相应视图。`getRunResult`、`waitRun` 以及已结束的 History 条目使用存储的 `RunResult` 结构，其中包括 `execution`、入口特有的 `value`、`files` 和 `outputs`。

### 中断与续跑 {#interruption-and-continuation}

`pause({ runId })` 停止 Workflow 当前尝试。`pausing` 和 `paused` 均未结束。Kernel 等待工作进程和受管命令停止，保留临时材料，不执行最终清理。取消优先。独立 Code 和 Agent 任务无法暂停。`abandonResume({ runId, confirmed: true })` 永久放弃符合条件的失败 Workflow 的续跑能力，保留历史。

如果 Code 或 Agent 入口声明了 `mapOutput`，`executions/call.ts` 会先记录组件执行成功，再进入 History 的 `entry.output.transform` 边界。`runs/finalize.ts` 在 Run 开始收尾时写入交付结果。恢复时读取已保存的交付结果。若写入前中断，Run 失败或保留取消状态，没有公开业务值。已完成的组件执行可用于诊断。`test/entry-output.test.mjs` 覆盖取消、两处中断及 History 重放。

`cancelRun(runId, reason?)` 请求取消 Run，清理完成后结果才会就绪。调度宿主异常退出时，下一个宿主会记录中断。本地 HTTP 服务自动检查之前的 Run 工作进程和每个受管命令进程组。确认全部停止后，服务依据持久化记录收尾。已经受理的取消请求优先处理。已完成的入口的组件执行或已提交的终止 Step 可以提供其记录的结果。未完成的调用以失败结束，不返回业务值。恢复过程不执行 Loom 代码。

Kernel 在启动每个进程前预先登记，启动后再记录其 PID。在 macOS 和 Linux 上，每条受管命令都是一个独立进程组的组长。组长退出不足以证明整个进程组已经停止。服务检查剩余的 PID 和进程组 ID，不发送终止信号。只要仍有进程或进程组存在，服务就会继续检查。若缺少 PID 登记，或无法确认某个 ID 已不存在，中断标记和 `not-ready` 状态就会保留。打开页面或查询结果不会触发恢复。

Code Run 在受理时保存输出声明，包括显式的空声明。以后对包的修改不会改变这项检查。为独立 Agent 收尾无须其原始包，也无须新的模型响应。

服务接受 `resume({ runId, env? })`，受理时返回 `{ runId }`。暂停或等待中的 Workflow 保留模型引用和环境变量名。重启后请重新提供变量值。Kernel 不将凭据保存在 RunState 中。Loom 代码仍有可能将这些值写入业务输出。

续跑沿用原 Run ID、入口、固定构建、工作目录和已提交的输入。成功的组件执行或子 Workflow 返回值已落盘时从输出处理继续。Map 已提交时从下一个位置继续。循环 `map`、`reduce` 或 `until` 失败时只重做本轮末尾计算。结果落盘前已经发生的副作用仍可能重复，请使用幂等写入或业务键。

`src/executions/workflow.ts` 和 `loop.ts` 产生 `call`、`iterate`、`value` 三种提交。`src/runs/projection.ts` 中的 `advanceWorkflow` 对工作进程状态和持久化投影应用相同的变更。子流程调用和循环各自拥有独立的栈帧。带索引的 `stepPath` 标识每次调用、问题和循环收集结果。模型计划和工具使用不含索引的静态路径。通过 `test/workflow-composition.test.mjs` 一起检查这些行为及从 History 重建的结果。

`retryFinalization({runId})` 在工作进程停止后重试失败的终态写入，无法执行业务代码。嵌入式宿主独立确认中断的进程均已退出后，可以调用 `confirmStopped(runId, {processesStopped:true})`。远程操作均不接受这种确认。循环内的幂等业务键应包含稳定的条目标识。各轮会复用 `runId` 和 `stepName`，每次新调用的 `executionId` 都会变化。

**源码**中，`src/runtime.ts` 负责调度和关闭。`src/runs/recovery.ts` 负责处理中断的 Run 和重试。`src/runs/lifecycle.ts` 推进单个活动 Run。`src/executions/process/host.ts` 分派工作进程发来的工具调用，`src/runs/finalize.ts` 负责为 Run 收尾。`src/runs/records.ts` 将每条事实及其投影一并提交，`src/runs/rebuild.ts` 则从 History 中重建它们。`src/runs/state/` 和 `src/runs/history/` 负责读取。

**测试**中，`test/run-state.test.mjs` 覆盖重放和缺口，`test/finalization.test.mjs` 检查哪些结论能够恢复。`test/recovery.test.mjs` 测试服务接管，涵盖从进程启动到 PID 登记之间发生的崩溃和仍存活的进程组成员。

## 组件执行 {#executions}

一次组件执行对应一次 Code 或 Agent 调用，调用方可以是入口或 Workflow 步骤。Workflow 协调过程和 Step 转换不产生组件执行。所有模型调用轮次及同一 Loom 内的 Code 工具调用，都归入发起调用的 Agent 执行。通过 `listExecutions({ runId })` 查找调用，通过 `getExecution(executionId)` 检查 Agent 的 `toolCalls`。

Agent 使用根据其[声明用途](#settings-and-directories)选定的模型。如果 `capabilities` 中的能力（`json`、`tools`、`toolsWithJson`）明确不兼容，Kernel 会记录 `model-warning`，并继续尝试使用所选模型。Provider 回执同时记录服务返回的模型、用户选择的引用和用途。

History 的每条 `agent-receipt` 摘要对应详情中 `data.facts` 的一次请求。执行记录的 `completion.agent` 累计各次请求和修正的已知用量，包括工具失败前已记录的回执。运行预览描述请求前的选择。

| 可选回执字段 | 含义 |
| --- | --- |
| `effort.requested` | 明确发给 Provider 的档位。选择服务默认时省略。 |
| `effort.reported` | 服务实际回报的档位，可能与请求不同。不从模型默认值或用量推算。 |
| `usage.reasoningTokens` | 输出 token 中用于推理的用量。不能再加到 `outputTokens` 或 `totalTokens` 中。 |

`state` 区分当前轮和已完成轮数：`index: 7`、`completed: 7`、`total: 19` 表示正在处理第 8 批，已完成 7/19。限次循环显示 `max`。查看 `resumeReason` 判断可续跑的原因。Run 分别统计 Agent 执行、生成、修正、模型请求、工具调用及已知 Token 数；缺失总量时标记用量不完整。结算时 `elapsedMs` 包含执行、等待和暂停时间，模型耗时在执行期间单独统计。

声明 `resultSchema` 后，JSON 无法解析或普通结果校验不通过时，默认额外修正一次。`resultRetries` 设为 `0` 或 `false` 可禁用，也可设为 `1` 到 `5`。修正请求在同一次组件执行中使用上一份回复和校验问题，禁用工具和提问。业务不通过、Schema 回调抛错和额外的 Step 校验失败都不会触发修正。

Kernel 使用 SDK 的 `readDefinition` 读取选定的导出。Code 入口、Code Step 和 Agent 工具都要求 `kind: "code"`。Kernel 以普通函数的方式调用作者回调。例如，动态的 `instructions(context)` 会接收最终提示词和执行上下文，调用时不会把 Agent 绑定为 `this`。如果回调抛出错误或返回被拒绝的 Promise，准备阶段会在调用模型前失败。错误类型为 `execution`，保留原始原因，并将 `details.stage` 设为 `agent.instructions`。

对于结构化结果，Kernel 解码最终回复并根据 Loom 的 `resultSchema` 校验。每次状态修订都会报告各项 token 小计，以及上报对应计数的 Agent 执行数量。未上报的计数视为未知，明确上报零也算一次上报。

**源码**中，`execCode` 位于 `src/executions/call.ts`，`execAgent` 位于 `src/executions/agent/call.ts`。两者都同时服务于入口和 Workflow Step。`src/providers/adapter.ts` 处理模型引用，`src/executions/agent/model.ts` 处理旧 ID，`src/executions/process/` 负责 Node 工作进程及其协议。

**测试**中，`test/agent-tools.test.mjs` 核对工具调用与所属组件执行的关系，`test/agent-responses.test.mjs` 检查哪次回复成为业务结果。

## 上下文与存储 {#context-and-storage}

本地 Loom 可以使用当前用户的文件系统访问权限和命令执行权限，不会弹出审批提示。工作进程会收到 `PATH`、当前 Run 专用的临时目录变量，以及服务器或 Run 显式指定的 `env`。SDK 的函数签名见[作者 Context 参考](/zh/skills/loom-develop/references/code#context)。

相对路径形式的 `path`、`directory` 和 `cwd` 字符串都基于 Run 的工作目录解析。工作进程先使用 SDK schema 检查完整的文件或进程参数，再构造 JSON 请求，省略值为 `undefined` 的顶层可选字段。宿主收到请求后会先校验再执行操作。schema 校验失败归为 `validation` 错误，`details.tool` 指明工具名称，`details.issues` 定位问题，包括路径缺失或路径类型不是字符串。文件系统操作失败和进程输出包含无效 UTF-8 均归为 `execution` 错误。文件系统操作失败时，若有操作系统错误码，就会保存在 `details.code` 中。取消保留独立的错误类别。

- **文件交付**：`context.fs.write` 创建父目录，`overwrite` 和 `deliver` 独立生效，默认均为 `false`。冲突返回 `EEXIST`。History 记录每次交付，`files` 按路径保留最后一条，并发写入部分失败时保留成功回执。
- **业务 KV**：`context.storage` 默认作用域为当前 Run。使用 `{ scope: "loom" }` 可跨 Run 共享键。项目数据按真实项目根目录和包名区分，切换安装来源后保留。找不到某个键时，不会回退到另一个作用域查询。
- **业务提问**通过 `context.user.ask` 创建 Question。`state.questions` 列出待处理或已推迟的问题。快照还包含 `recordedQuestions`，其中也有已回答、已跳过和已取消的问题。宿主按 `questionId` 作答。若答案未通过问题 schema 校验，返回 `pending` 并附带草稿和问题详情，用户可使用同一 ID 修正答案。接受答案后清除草稿和校验问题。History 保留先前的尝试。循环内仅在同一轮的同一 Step 中复用已确认的答案。

Code 和 Workflow 入口收到的标准文件和目录输入是真实绝对路径。Kernel 保留外部文件引用。执行和续跑期间请保持原件可用。自定义 JSON 中的字符串仍由业务解释。

Kernel 一起提交原始回答、校验后的答案、问题、任务状态和历史，再继续执行。Code 步骤可用匹配的 `key` 重新校验后复用答案。Agent 通过 `ask: true` 启用 `askUser`，重试时收到该步骤先前已确认的问答。`ask` 步骤保存 `workflow.waitingFor` 并释放执行进程。问题属于该步骤尝试，无组件执行。`src/runs/questions.ts` 可从锁定的构建重新加载静态 Zod 校验器。若已接受答案但无法继续，`resumeRequired: true` 会提示客户端用已保存的答案续跑。

`src/store/migrations.ts` 将已应用的 SemVer 列表与声明开头的版本核对。选择结果会报告 `ready`、`migration-required` 或 `incompatible`。非受管来源使用 `migrateLoom({ loom })`。激活受管默认版本时会执行所需迁移。使用该 Store 的未结束或可续跑任务会阻止转换。全新 Store 直接以声明的版本为基线。已有 Store 则备份为新一代副本，依次执行待处理的 `up` 和可选的只读 `validate`，最后一起提交数据代际和受管版本选择。失败时原代际保持有效。任务专属存储和外部操作不属于该事务。

**源码**中，`src/executions/context.ts` 将 Context 调用绑定到当前组件执行，`src/tools/` 处理文件、进程和问题，`src/store/sqlite.ts` 实现 KV 存储。

**测试**中，`test/context.test.mjs` 检查冲突、覆盖和文件回执，`test/runs.test.mjs` 测试如何在 Loom 运行期间修正答案。

### 公开网页调研 {#public-web-research}

`openKernel` 和 `startServer` 都接受 `web: { provider, maxRequests, timeoutMs }`。未指定服务商时，宿主启动时读取一次 `TAVILY_API_KEY`，使用 Tavily 的 [Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) 和 [Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)。没有密钥时返回 `not_configured`。即使设置了密钥，也可以通过 `web: false` 禁用服务。凭据只交给宿主，不要写入 `KernelOptions.env` 或 Run 输入。

`src/tools/web.ts` 限制请求次数（默认 20，可设为 1–1000）和单次请求超时毫秒数（默认 15000，可设为 1–60000）。在同一段活跃运行期间，Code 和 Agent 工具共用额度。发出的请求即使失败也计数。暂停或重启后重新开始运行时会重新计数。这个计数无法限制账户的总费用。

自定义 `WebProvider` 接收规范化的选项和取消信号。请处理取消、限制网络目标，且只返回公开资料。宿主拒绝明显的本地地址、IP 字面量、带凭据的网址和非默认端口。服务商负责 DNS 和页面重定向检查。`src/tools/tavily.ts` 内置适配器只向两个固定接口发送请求，拒绝接口重定向，每次响应最多 2 MiB。宿主不会直接请求目标网页。

`test/web.test.mjs` 使用本地样例验证工作进程边界、共享额度、凭据处理、服务响应和取消。

## 持久化与验证 {#persistence-and-verification}

### 目录布局和保留策略 {#layout-and-retention}

宿主创建版本为 17 的系统数据库，拒绝不兼容的版本。只读访问要求数据库已存在且结构版本为当前版本。使用全新的数据目录并重新配置模型后，可从保留的 Loom 和项目发起新任务。长期使用的业务文件应保存在项目中，确保丢失运行历史或辅助存储后仍可重建项目。

| `dataDir` 下的路径 | 内容 |
| --- | --- |
| `providers.json` | 连接和模型偏好 |
| `settings.json`、`looms/<encoded-owner>/settings.json` | 全局和独立 Loom 设置 |
| `system.sqlite` | 宿主所有权、版本与交接、包目录、有效的 Store 代际、回执、Run 和组件执行投影、History、修订与索引 |
| `runtimes/<runtimeId>/` | 经核验的服务 `kernel/` 及 `deps/` |
| `packages/<encoded-name>/<version>/` | 独立 Loom 的受管安装与依赖 |
| `builds/<installationId>/` | 执行和续跑所用的受管构建产物及依赖 |
| `looms/<encoded-owner>/store.sqlite`、`store-<generation>.sqlite` | 初始共享 Store 及迁移后的各代副本 |
| `looms/<encoded-owner>/storage/<runId>.sqlite` | Run 作用域的键值存储 |
| `looms/<encoded-owner>/runs/<runId>/temp/` | `tempDir` |

暂停、等待回答、可恢复失败及等待处理的中断都会保留 `tempDir`。正常完成、取消、无法恢复的失败或显式 `abandon` 后会清理临时目录。需长期保留的文件应写入工作目录。

系统库版本 17 在 `run_events` 中同时记录公开事实及内部恢复材料。`src/runs/projection.ts` 在更新状态的同一事务中推进位置、已提交值引用、轮次及聚合结果。`src/runs/rebuild.ts` 重放 History 时无需导入 Loom 或调用模型与工具。续跑资格由 `src/runs/contracts.ts` 统一判断。验证见 `test/loops.test.mjs`、`test/corrections.test.mjs` 和 `test/project.test.mjs`。

### 事务与重放 {#transactions-and-replay}

- `src/data.ts` 管理连接和 Store 的生命周期。`src/persistence/` 负责数据库结构升级、事务和调度权登记。
- `src/runs/records.ts` 将唯一的请求回执、初始 Run、创建记录和可能存在的目录共享警告一并提交。此后的每次修改都会一并提交对应的 History 事实、投影和状态修订。提交后才唤醒本地订阅方。
- `src/runs/queries.ts` 读取当前投影。每个问题对应一条有索引的记录。状态更新携带发生变化的问题、文件或执行记录。`src/runs/rebuild.ts` 根据 History 重建 Run、组件执行和状态，整个过程无须调用 Loom 代码。
- `src/runs/state/` 在同一事务中读取快照及其在 History 中的位置。`src/runs/history/query.ts` 在不同分页间保持最初的读取上界。要精确读取快照位置当时已有的事实，可将快照游标作为 `through` 传入第一次 `history` 请求。每个事件都有自己的续读游标，未改变状态修订号的事实也不例外。

### 验证 {#verification}

通过 `test/kernel-upgrade.test.mjs` 验证跨进程交接和回退，`test/pause.test.mjs` 验证停止尝试，`test/workflow-ask.test.mjs` 验证持久化等待，`test/recorded-history.test.mjs` 验证历史读取，`test/store-migration.test.mjs` 验证安装与数据变更。

`bun run --cwd packages/kernel test` 构建 Kernel 并运行包内测试。`test/storage.test.mjs` 用于验证索引查询、问题增量、有界分页与重放。`test/persistence.test.mjs` 和 `test/recovery.test.mjs` 验证数据库隔离和宿主中断。`test/protocol.test.mjs` 测试 HTTP 响应和事件解码。状态合并测试还会读取仓库根目录下的 `test/fixtures/run-state-merge.json`。

`bun run verify` 检查工作区，并在 `test/e2e/npm/` 中使用预设的模型回复测试已安装的 npm 归档包。关于归档复用、支持的 Node 版本和单独进行的真实模型提供方检查，请参阅[开发与验证](/zh/docs/maintainers/development#test-scope)。
