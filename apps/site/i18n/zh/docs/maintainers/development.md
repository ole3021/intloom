# 开发与验证 {#development-and-verification}

为代码、文档和界面命名时，请先查阅 [Intloom 术语表](/zh/docs/maintainers/glossary)。新增术语前先确认现有词条能否表达同一概念。提议新术语时请附上英文名、中文名、定义和实际用例。改名前列出受影响的调用方，变更公开契约前先确认兼容方式。同步更新术语表、译页、引用和测试。结合上下文审核含义，并运行 `bun run verify:site` 检查词对、链接和示例。

使用 Node 26.13.0 和 Bun 1.4.4。Bun 管理依赖并执行工作区脚本。库和 CLI 构建会生成供 Node 使用的 ESM JavaScript 和类型声明。

请阅读 [Loom 实现状态](/zh/skills/loom-develop/references/status)，了解当前支持的 Code、Agent 和Workflow 执行路径。核心检查通过不代表整个工作区验证通过。

## 命令 {#commands}

| 命令 | 行为 |
| --- | --- |
| `bun install --frozen-lockfile` | 按锁文件安装固定的依赖关系 |
| `bun run clean` | 移除工作区的 `dist/` 构建产物 |
| `bun run build` | 通过 Turborepo 构建框架和应用工作区以及全部 Loom 示例 |
| `bun run typecheck` | 检查工作区源码和 TypeScript 工具 |
| `bun run check` | 检查开发工具链，运行 Biome 和类型检查 |
| `bun run test` | 测试 SDK 契约、Compiler、Kernel 执行和持久化、CLI 命令和运行、网站输出及 Loom 示例 |
| `bun run test:e2e` | 安装框架归档，构建 Loom 示例和项目专用 Loom 测试夹具，再独立安装和运行其归档并检查公开类型声明。需要当前构建产物及第三方 npm 依赖 |
| `bun run verify:automation` | 检查源码格式、编写文档链接、GitHub 配置、发布计划和发布校验逻辑，无需构建包 |
| `bun run verify:quick` | 执行产品 PR 的快速检查：自动化测试、发布计划、重新构建归档、类型检查，以及 SDK、Compiler、Kernel、CLI 和文档的核心测试 |
| `bun run verify:workspace` | 检查源码，完成产品构建和类型检查，再运行包测试、工程测试和集成测试 |
| `bun run verify:product` | 执行 `verify:workspace`，再验证已安装的 npm 归档 |
| `bun run verify:site` | 检查网站源码、类型和编写文档，再对同一份构建产物运行静态测试和 Chromium 测试 |
| `bun run verify` | 执行 `verify:product` 和 `verify:site` |
| `bun run build:dev` | 构建 CLI 并安装开发命令 `intloom-dev` |

Biome 会检查 `apps/site` 中的网站代码。引入的独立首页参考、打包的预览及设计技能中的副本作为设计快照保留，不按应用源码格式化。

### PR 与发布 {#pull-requests-and-releases}

`CI · Quick Checks` 在 Ubuntu 上验证目标为 `main` 的 PR 和向 `main` 的推送。同一 PR 的新提交会取消旧检查。每次向 `main` 推送都会独立验证。**Detect changes** 根据整个 PR 的差异选择作业，**Merge checks** 要求这些作业全部通过。产品改动运行 `verify:quick`。在 `main` 上手动运行可重新检查产品并构建官网。

仓库管理文件和 npm 发布流程的改动可以单独运行 `verify:automation`。文档、`skills/loom-develop/` 和官网的改动运行 `verify:site`。官网部署流程的改动还会运行自动化测试。共享构建输入和官网读取的包文件会同时触发产品与官网检查。

功能 PR 可以先合并，到集中发布时再升版。获取最新标签后运行 `bun run release:prepare --allow-pending --plan-only`，查看每个包自上次发布以来积累的改动。准备发版时一起更新相关包的版本和发布说明。`bun run release:prepare --plan-only` 要求交付内容有变化的包都已升版。`bun run release:prepare` 还会在本机验证产品并生成归档。

### 完整回归 {#full-regression}

`CI · Full Regression` 在 `main` 上独立执行。按北京时间，Linux 每天 02:17 运行，macOS 每周二、周六 03:17 运行。维护者可以手动选择 `linux`、`macos` 或 `both`，也可输入已合入 `main` 的历史提交 SHA。复验历史提交时会使用该提交中的脚本和本地 Action，因此目标提交须已包含这些文件。每次运行固定目标提交，在 Linux 构建[七份归档](#test-scope)，对计划内的包演练安装和升级，并用 Chromium 验证官网。

每个选中的平台都运行完整工作区测试。Node 26.4.0 和 26.13.0 验证 CLI 和 Loom 的安装与使用。Node 22.22.0、24.0.0 和 26.0.0 安装三个库，运行两个 Loom 入口，重新打开结果，并检查安装 CLI 时是否因 Node 版本过低而失败。macOS 使用一台 Apple 芯片运行器（`macos-26`），先比较本机构建与 Linux 归档，再依次用各个 Node 版本测试同一批 Linux 归档。

两套 CI 都不会发布 npm 包。合入版本号和发布说明后，在 `main` 上手动运行一次 **Release · Verify and Publish**，选择 **Linux + macOS**（默认）或 **Linux**。工作流会等待这次合并的快速检查通过。如果发布条件检查通过且没有待发布的包，工作流会成功结束，跳过完整回归、发包和官网部署。有待发布的包时，工作流会执行完整回归，重新构建并比对归档摘要，发布计划内的 npm 包并创建 GitHub Release，最后部署并核验本次回归通过的官网构建产物。配置与恢复方法见 [npm 发布指南](https://github.com/ole3021/intloom/blob/main/releases/README.md)。

### 本地准备 {#local-setup}

首次检出仓库并按锁文件完成第一次安装后，请准备工作区中编写 Loom 所需的可执行文件和 Chromium。

```sh
bun run build --filter=@intloom/cli
bun install --frozen-lockfile
bun run --cwd apps/site playwright-core install --only-shell chromium
bun run verify
```

声明的可执行文件生成后，Bun 会为工作区创建 `intloom` 链接。按包筛选的构建会准备 CLI 及其框架依赖。CI 使用相同的准备流程。后续执行 `clean` 时会删除构建产物并保留该链接。

## 开发版 CLI {#development-cli}

工作台和单条命令模式共用一个可执行文件。CLI 需要 Node 26.4.0 或更高版本。在终端运行 `intloom-dev` 打开工作台。脚本中请使用 `--json` 并读取 `runId`。设置 `INTLOOM_CLI_LANG=en` 或 `zh-CN` 可核对翻译。

`intloom-dev` 使用 `~/.intloom-dev` 保存 Kernel、运行历史、设置和 Loom 数据。`intloom` 和 `int` 共用 `~/.intloom`。可用 `--data-dir` 指定其他目录。测试升级和恢复时请用临时目录。`provider login` 保存的凭据按数据目录隔离，另存于系统凭据库。

`bun run build:dev` 将 `intloom-dev` 安装到 `bun pm bin -g` 返回的目录。启动器用安装时的 Node 可执行文件运行当前仓库的 `apps/cli/dist/bin.js`。修改 CLI 源码后，请执行 `bun run build --filter=@intloom/cli` 重新构建。Loom 的相对路径以当前目录为基准。在仓库根目录执行以下命令。

```sh
intloom-dev --help
intloom-dev --version
intloom-dev loom build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

上例的 `run` 直接使用已有的 Loom 构建产物。要用一条命令构建并运行 Loom，可执行 `intloom-dev run --source examples/hello-loom --input '{"nickname":"Ada"}'`。构建失败时，CLI 会停止，不会提交 Run。CLI 没有发布包的命令。

如需独立的启动器，请运行 `bun run build:dev --bin-dir /path/to/bin`，再将该目录加入 `PATH`。如果同名命令属于另一份检出的源码，安装程序会保留原命令并报告冲突。运行已安装的包、输入文件、模型、JSON 输出和退出码等用法见 [CLI 指南](/zh/apps/cli/README)。

## 应用外壳 {#application-shells}

- 使用 `bun run --cwd apps/studio dev:web` 在浏览器中预览 Studio。
- 使用 `bun run --cwd apps/studio dev` 启动原生 Studio。Electrobun 可能需要当前平台的原生依赖。
- 使用 `bun run --cwd apps/site dev` 启动网站。

Studio 目前是尚未接入 Kernel 的外壳。首页、Loom 目录和文档均提供中英文版本。英文文档来自仓库中的 Markdown，中文译文位于 `apps/site/i18n/zh/`。其 Cloudflare 配置将 `dist/` 作为静态资源提供。

## 测试范围 {#test-scope}

SDK 测试覆盖组件契约、路由和出口的类型、嵌套循环及静态 Schema。Compiler 测试检查定义加载、递归发现模型和资源、`inspect`、诊断和已有产物保护。`test/integration/workflow-docs.test.mjs` 将教程、参考和作者指南中的完整 Workflow 示例编译为公开入口。Kernel 的 `test/workflow-composition.test.mjs` 检查嵌套恢复、路径隔离和历史重建。

示例的单元测试与源码放在一起。构建工作区依赖后，使用 `bun run --cwd examples/hello-loom test`、`bun run --cwd examples/meeting-notes test` 或 `bun run --cwd examples/trip-planner test` 运行。测试包括昵称与问候规则、天气请求取消、会议输入与 Markdown、行程的不同形式及包内的出行节奏指南。Trip Planner Simple 没有单独的业务转换逻辑。安装后的测试会检查它的输入和文本响应。

归档测试将 `intloom` 启动器安装在独立的工具目录中，从本地归档解析其 Compiler 和 Kernel 依赖。安装后的 CLI 在单独的作者目录中检查并构建示例。随后，测试将这些示例的打包产物和项目专用 Loom 测试夹具与 Kernel 一同安装到独立的运行项目中。消费方对公开声明进行类型检查，运行以 Code 实现的 Hello、两个 Trip Planner Agent 及 Meeting Notes Workflow。两个行程规划示例都分别从新构建产物和 npm 安装运行。测试会将结果与组件执行和已提交的 Step 关联，观察正在执行的 Agent 工具调用，并核对交付的纪要。CLI 会运行同一次编写流程生成的四份构建产物。模型和天气请求使用离线响应。结构化行程检查会通过已安装的模型服务适配器跟踪一次工具调用，核验工具返回的参考资料，并读取最终结果、回执和工具历史。询问目的地的文字属于已完成的业务结果。只有实际待回答的问题才能接收答案。

归档检查通过多个独立的已安装 CLI 进程访问本地 HTTP Kernel。提交任务的 CLI 退出后，测试才允许 Code Loom 提问。后续调用读取状态，按问题 ID 暂缓并作答，然后在重启前后读取同一份 Outcome。检查还覆盖模型设置、全局和项目绑定、JSON 文件及标准输入、校验错误、收到 SIGINT 后脱离运行和显式取消。测试会通过嵌入式 Kernel API 重新打开数据目录，核验已持久化的结果、组件执行、History 和交付物。

恢复测试夹具会在 Workflow 等待受管命令时强制终止该安装的调度宿主。命令进程组的组长退出后，仍有成员留在组内。新宿主必须拒绝续跑，并在该成员自行退出后，在没有原包的情况下完成收尾。还原包并显式续跑时，只重试尚未完成的 Step。

隔离的本机回环 npm 注册表用于验证按包名安装、指定确切版本时保留默认值、拒绝损坏的安装，以及已安装 CLI 显示的模型和工作目录来源。编写检查还会初始化一个 Code Loom，将构建产物打包，并在源码树之外使用类型声明和可执行入口。文件查找检查会确认已移动和重定向的交付物仍保留在结果记录中，并确认不能通过指向工作目录外部的符号链接定位文件。伪终端测试覆盖命令提示以及单条命令和交互工作台之间的交接。

`test/e2e/npm/fixtures/toolbox.mjs` 提供格式 `5` 的项目专用 Loom。归档检查覆盖具名导入和声明、`file:` 绑定、独立输入、共享存储、单个文件交付和相同版本重新构建后的续跑。测试还会核对完整预览列出的整包模型用途，以及提交时所选入口需要的模型用途。`wait` 的测试包括超时、中断、问题及已完成或失败的 Run。

`test/e2e/npm/fixtures/command/upgrade.mjs` 用已发布的 0.7.1 CLI 和候选版验证隔离：0.8 拒绝旧服务与数据库，原 Workflow 可使用原 Store 完成，新数据目录可独立启动。

数据消费测试会对同一个数据目录启动和停止归档中的服务端两次。项目专用 Loom 在第一次 Run 时向两个存储作用域写入键，第二次 Run 时再读取。消费方重新打开后会检查原有的 Run、组件执行和 History，并确认已移除的宿主方法不再存在。第三方依赖来自 npm。测试夹具不会发布包，也不会更改用户的全局 npm 安装前缀。

构建 CLI、其依赖和 Kernel 后，使用以下命令单独运行消费方测试。

```sh
node --test test/e2e/npm/authoring.test.mjs
```

`bun run --cwd packages/kernel test` 会构建 Kernel 并测试加载、Run 与组件执行的边界、模型和目录设置、KV 隔离、文件冲突与覆盖、提问、取消和清理。故障注入测试在运行中断且原包已被修改或移除后重启服务。持久化测试覆盖回滚、History 重建，并验证拒绝旧版系统数据库时原文件保持不变。状态测试使用 `test/fixtures/run-state-merge.json`，涵盖修订号连续、重复和缺失的情况。依赖权限限制来模拟清理失败的测试需要使用非 root 用户。

`bun run test:e2e` 只对五个框架和 CLI 包打包一次，各测试文件在独立目录中安装。设置 `INTLOOM_ARCHIVES_DIR` 可保留这些归档（`packages.json`），以及 Hello 和 Meeting Notes 的构建包（`looms.json`）。指定该目录并设置 `INTLOOM_REQUIRE_ARCHIVES=1` 后，可直接使用同一批归档，无需 Bun 或工作区构建。npm 套件在安装前核对 SHA-256 和 npm integrity，并将两份正式 Loom 的清单及 `buildId` 与新构建比对。两个 Trip Planner 保留为私有示例。`TURBO_FORCE=true` 会重新执行构建和类型检查任务。

Meeting Notes 专项集成测试会构建示例，再通过配置好的适配器运行 Workflow，检查分支、文件交付、命名冲突和续跑。Agent 检查会区分文本、格式错误的 JSON 和未通过作者 Schema 校验的 JSON。最终的结构化候选结果不包含先前工具调用轮次的文本。`test/live/agent-examples.mjs` 独立于 `verify`，会将合成输入发送给指定的模型服务。请将其中的业务断言和 HTTP 响应与离线检查分开报告，也要区分本地 macOS 结果、Linux 结果和远程 CI 结果。
