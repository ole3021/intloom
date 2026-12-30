# 构建产物与 loom.json {#artifact}

`dist/` 是可以安装的软件包根目录。`dist/loom.json` 描述选中的导出、公开输入、模型要求、资源和文件清单。可执行函数与 Zod Schema 仍在 JavaScript 模块中。

## 软件包内容 {#files}

| 路径 | 用途 |
| --- | --- |
| `package.json` | npm 包配置：包标识、运行和声明依赖、公开元数据和生成的导出 |
| `loom.json` | Loom 构建清单：编译后的入口、资源和构建元数据 |
| `*.js`、`*.mjs` | 保留模块结构的 ESM 实现 |
| `*.d.ts`、`*.d.mts` | 供其他项目使用的类型声明 |
| `*.js.map`、`*.mjs.map` | 内嵌 TypeScript 源码的源映射 |
| `README.md`、资源、Skills | 根目录已有的 README、显式声明的资源和选中的 Skill 目录 |

软件包只公开两个 npm 路径：根路径 `.` 和清单 `./loom.json`。使用 `entry` 时，根路径保留选中模块的导出和类型。使用 `entries` 时，Compiler 生成根模块和类型声明，只按 ID 导出选中的定义，例如 `import { ingest, query, lint } from "@example/notes"`。两种形式都不会额外生成默认导出。开发脚本、`devDependencies` 和 `publishConfig` 留在源码工程中。构建会保留 `private`。

## 编译后的引用 {#references}

使用 `loomProtocol: "0.8"` 时，`migrations` 按包版本记录编译后的模块和导出引用。定义中会标明 Workflow 提问和显式启用的 Agent 提问。Compiler 检查模块，不执行迁移。

`package.name` 和 `package.version` 标识包。每个 `entries[ID].entry` 指定模块、导出和类型（`code`、`agent` 或 `workflow`）。

显式声明的 `defaultEntry` 会写入 `loom.json` 顶层。这个 ID 参与 `artifact.buildId` 的计算，决定新 Run 的默认操作，不改变包的 JavaScript 导出。

`skills` 记录路径和元数据。可选的 `tools.entry` 和 `tools.steps` 提供参数结构。清单中没有实际模型连接、凭据、任务记录或运行时动态保存的文件路径。

## artifact 字段 {#inventory}

Compiler 将 `loomProtocol: "0.8"` 写入 `loom.json`，产物格式为 `5`。单入口 `entry` 编译为 `entries.main`。`entries[ID].output` 描述文件检查。Workflow 业务结果的 Schema 位于 `entries[ID].definition.result.schema`。`tools.steps` 使用 `documents.review.check` 这样的静态路径定位 Agent。可执行回调保留在模块中。

| 字段 | 约定 |
| --- | --- |
| `formatVersion` | `5` |
| `files` | 排序且不重复的 `{ path, sha256 }` 清单，包括 `package.json`，不含 `loom.json` |
| `buildId` | 对包含文件清单的规范化声明计算的 SHA-256，计算时排除该编号本身 |
| `definition.input` | `kind` 为 `default` 或 `custom`，可附带 `schema` 结构提示和 `display` 显示信息 |
| `definition.result.schema` | Workflow 必填，`definition.input.schema` 同样必填 |
| `definition.requiredPurposes` | 所有分支、循环和子流程需要的模型用途，已去重 |
| `definition.entryAgent?`、`definition.steps?` | Agent 元数据以及由 Code、Agent、Ask、Map、循环和 Workflow 构成的递归节点树。循环和子流程包含 `steps`，子流程还包含两个 Schema。路由记录固定目标，或带有 `by` 或 `select: true` 的分支表 |
| `definition.mapOutput?` | 入口有输出适配器时为 `true` |

修改交付文件后应重新构建。构建编号覆盖软件包内容，Kernel 的安装编号还考虑实际解析到的依赖。验证时请对照 `artifact.files` 和 `loom.json` 检查压缩包，并进行[独立安装](/zh/docs/develop/distribution#consumer)。详见[构建与加载原理](/zh/docs/internals/loading)。
