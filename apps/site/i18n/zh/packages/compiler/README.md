# @intloom/compiler {#intloomcompiler}

## 检查与构建 {#check-and-build}

`check(sourceDir)`、`inspect(sourceDir)` 和 `build(sourceDir)` 共用准备流程。传入非空目录路径，当前目录用 `"."`。参数缺失、类型不是字符串、为空或含 NUL 时返回 `INVALID_SOURCE_DIR`。路径无法解析为可访问的目录时返回 `SOURCE_ERROR`。第二个参数传选项对象会返回 `UNSUPPORTED_OPTIONS`。CLI 用法见[验证指南](/zh/skills/loom-develop/references/verification#check-and-build)。

`check` 成功返回 `{ passed: true }`，`inspect` 成功返回 `{ passed: true, manifest }`，`build` 成功返回 `{ built: true, outputDir, manifest }`。绝对路径 `outputDir` 保留调用方使用的源码路径和链接。内部使用源码工程的真实根目录。`manifest` 是生成的清单。清理失败时，成功结果可包含非空的 `warnings`。

失败时，相应的标志为 `false`，`issues` 非空。每项问题都有代码和消息，并尽可能提供相对于源码目录的文件路径、字段路径、从 1 开始的行列和修正建议。`src/contracts.ts` 定义结果类型，CLI 负责展示与退出码。

## 编译阶段 {#compilation-stages}

源码读取和 CLI 初始化共用 `packageNameIssue`，拒绝 Node 内置模块名和 npm 保留名称。`src/typescript/program.ts` 将源码根目录的 `package.json` 和 `loom.json` 留给生成的元数据。`src/typescript/declarations.ts` 允许声明引用随包交付的 JSON 数据，保留严格 NodeNext 使用方报告的错误。`src/components/inspect.ts` 根据公开 schema 的投影检查输入提示，也覆盖 TypeScript 类型已被擦除的定义。

`src/prepare.ts` 管理临时目录。每个阶段接收上一阶段的结果。`check` 和 `inspect` 完成最终复验，不写入 `dist/`。准备阶段加载模块，不调用业务回调。两次模块检查的进程均会从继承的环境中移除宿主的 `TAVILY_API_KEY`。它们仍会以本地账号权限执行模块初始化代码。

| 阶段 | 职责 |
| --- | --- |
| `src/source/package.ts` | 读取包元数据和 `loom.yaml`，解析入口、可选主 Agent、适配器和迁移导出 |
| `src/analyze-source.ts` | 生成 ESM、声明和源码映射，准备普通资源，检查导入、声明和定义 |
| `src/output/assemble.ts` | 复制所选 Skill，核对文件清单并写入 `loom.json` |
| `src/output/verify.ts` | 独立加载完整的包，比对定义和文件内容 |

`src/source/read.ts` 依次报告 `loom.yaml` 和 `package.json` 的问题。文件不可读时报告 `SOURCE_ERROR`，解析失败时报告 `INVALID_YAML` 或 `INVALID_JSON`，结构或 npm 包身份无效时报告 `INVALID_DECLARATION`。`package-json.ts` 在生成对象前检查重复键，包括嵌套或转义后相同的键。

`checkPackageForInit` 使用同一个包读取器，在 CLI 创建文件前检查已有源码包和 SDK 依赖。

Compiler 将 `loomProtocol: "0.8"` 写入 `loom.json`，使用[产物格式 5](/zh/docs/reference/artifact)。单入口 `entry` 编译为 `entries.main`。SDK 生成递归的 `definition.steps` 节点树。Workflow 结果见 `definition.result.schema`，声明的文件检查见 `output`。可执行回调保留在模块中。

使用 `entries` 时，SDK 会检查可选的 `defaultEntry` 是否指向已声明的 ID。`inspect` 和 `build` 都会将这个 ID 保留在 `manifest.defaultEntry` 中，并计入构建标识。省略时，无论入口如何排列，清单都不含此字段。与 `entry` 同时使用会导致校验失败。

使用 `entries` 时分别检查每项操作的输入和适配器。两次检查都覆盖所有声明的操作。Workflow 自己提供两个 Schema，禁止入口适配器。通过 SDK 的 `walkWorkflow` 查找循环和子流程中的 Agent。模型和工具引用使用静态路径。整个包共用资源、Skill 和一份文件清单。`src/output/manifest.ts` 选择生成的 `./intloom-entries.js` 及配套声明作为根入口，仅导出声明的 ID。单独声明 `entry` 时保留原模块的导出。

`src/typescript/file-operations.ts` 检查生成模块中直接调用的 `fs.write`、`fs.mkdir` 和 `fs.remove`，将已知相对路径及固定目录前缀写入 `loom.json` 的可选 `fileOperations`。`test/artifact.test.ts` 检查排序和动态输入。Kernel 负责路径确认和实际写入。

[源码契约](/zh/skills/loom-develop/references/package#source-package)不依赖目录名。`src/typescript/program.ts` 使用固定的严格 NodeNext 设置，忽略作者的 `tsconfig.json`。声明 `@types/node` 即启用 Node 类型。`assertions.ts` 生成的断言导入清单中的所有根模块。优先使用作者声明且已安装的 SDK，以保留唯一符号的标识，缺少时使用 Compiler 自带的 SDK。通过 `--listFiles` 检查 `.ts`、`.mts` 和 JSON 输入。拒绝本地手写声明、JavaScript 实现、链接、私有路径和根目录构建产物（`OUTPUT_AS_INPUT`）。已安装依赖可以使用链接。

源码读取器使用 npm 解析器统一解析 `dependencies`。本地引用和无效声明分别返回 `LOCAL_DEPENDENCY` 和 `INVALID_DEPENDENCY`。Loom 自身不能声明可选依赖、对等依赖或对等依赖元数据。`devDependencies` 留在源码工程中。`src/typescript/imports.ts` 检查生成代码的静态导入和字面量动态导入，包括包自引用、受管能力和 JSON 属性。根据直接依赖的 SemVer 声明和 npm 别名检查已安装包名与版本。版本检查不覆盖标签、远程 URL 和传递依赖。

`src/typescript/declarations.ts` 通过严格的消费方检查，从 `exports["."].types` 导入所选入口值。按暂存声明的英文 `--explainFiles` 记录识别类型提供方，包括 `@types` 包和别名。入口类型图之外的外部引用单独解析，以免为消费方引入额外的环境类型。首次检查定义后，使用原消费方配置验证能否在实际公开位置访问 schema 及其 `parse` 方法。

`src/components/inspect.ts` 加载生成的模块，使用 SDK 读取器检查所选入口、主 Agent 及其组合的组件。未选中的导出不会注册定义或 Skill。两个 Node 进程分别限时 30 秒，使用各自的结果文件，须正常退出并提供有效结果。丢弃标准输出，失败时最多保留标准错误末尾 8 KiB。模块初始化使用进程自身的权限。

`src/resources/` 逐项检查显式资源，包括已列目录覆盖的子项。所选 Skill 必须包含名称完全匹配的 `SKILL.md`。拒绝符号链接、路径冲突、空目录和 npm 排除的文件。`src/output/inventory.ts` 在两次加载前后核对文件路径和 SHA-256 摘要。首次加载后只允许增加 Compiler 为所选 Skill 实际复制的文件。`manifest.ts` 将清单和规范化元数据封装为[构建产物](/zh/skills/loom-develop/references/package#compiled-references-and-defaults)。源码映射采用交付布局。最终加载须保持所有文件（包括 `loom.json`）以及 SDK 提取的定义、适配器、schema、Skill 和工具信息不变。

## 写入 dist/ {#writing-dist}

`src/output/replace.ts` 先移开旧目录，再将已验证的包重命名到目标位置。两次重命名之间可能暂时看不到该目录。写入失败时报告 `OUTPUT_WRITE_FAILED`，并尝试恢复旧版。恢复失败时，`OUTPUT_RESTORE_FAILED` 指出保留的 `.intloom-previous-*/dist` 备份。新版就位后，清理失败只返回 `CLEANUP_FAILED` 警告。操作失败时，清理诊断排在主要错误之后。

## 测试 {#testing}

先构建 SDK，然后在本包中运行 `bun run typecheck`、`bun run build` 和 `bun run test`。构建会先清空本包的 `dist/`。npm 归档包含库的 JavaScript 映射引用的源码。在工作区根目录运行 `bun run verify` 检查归档内容、映射、独立安装的 CLI、严格类型消费及独立 Loom 运行。Compiler 本地检查不会安装依赖或执行 Kernel Run。
