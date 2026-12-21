# 构建产物与 loom.json {#artifact}

`dist/` 是可以安装的软件包根目录。`dist/loom.json` 描述选中的导出、公开输入、模型要求、资源和文件清单。可执行函数与 Zod Schema 仍在 JavaScript 模块中。

## 软件包内容 {#files}

| 路径 | 用途 |
| --- | --- |
| `package.json` | 包身份、运行和声明依赖、公开元数据和生成的导出 |
| `loom.json` | 编译后的声明和构建元数据 |
| `*.js`、`*.mjs` | 保留模块结构的 ESM 实现 |
| `*.d.ts`、`*.d.mts` | 供其他项目使用的类型声明 |
| `*.js.map`、`*.mjs.map` | 内嵌 TypeScript 源码的源映射 |
| `README.md`、资源、Skills | 根目录已有的 README、显式声明的资源和选中的 Skill 目录 |

软件包只公开两个 npm 路径：根路径 `.` 和清单 `./loom.json`。使用 `entry` 时，根路径保留选中模块的导出和类型。使用 `entries` 时，Compiler 生成根模块和类型声明，只按 ID 导出选中的定义，例如 `import { ingest, query, lint } from "@example/notes"`。两种形式都不会额外生成默认导出。开发脚本、`devDependencies` 和 `publishConfig` 留在源码项目中。构建会保留 `private`。

## 编译后的引用 {#references}

使用 `schemaVersion: "0.7"` 时，`migrations` 按包版本记录编译后的模块和导出引用。定义中会标明 Workflow 提问和显式启用的 Agent 提问。Compiler 检查模块，不执行迁移。

`package.name` 和 `package.version` 标识 npm 软件包，`name` 是显示名称。`entry` 给出 `module`、`export` 和 `kind`（`code`、`agent` 或 `workflow`）。`inputSchema` 和 `fromEntryInput` 存在时指向相应导出。直接导出的 Workflow 还可以通过 `inputSchema` 属性定位 Schema。

`skills` 记录路径和元数据。可选的 `tools.entry` 和 `tools.steps` 提供参数结构。清单中没有实际模型连接、凭据、任务记录或运行时动态保存的文件路径。

## artifact 字段 {#inventory}

格式 `1` 和 `2` 把 `definition` 放在 `artifact` 下。格式 `3` 把每项操作的 `definition` 放在 `entries[ID]` 下，与该操作的 `entry`、`output`、可选适配器、输入 schema 和工具并列。整个包共用一份文件清单和一个构建编号。

| 字段 | 约定 |
| --- | --- |
| `formatVersion` | `schemaVersion: "0.6"` 对应数字 `1`，`schemaVersion: "0.7"` 对应 `2` 或 `3` |
| `files` | 排序且不重复的 `{ path, sha256 }` 清单，包括 `package.json`，不含 `loom.json` |
| `buildId` | 对包含文件清单的规范化声明计算的 SHA-256，计算时排除该编号本身 |
| `definition.input` | `kind` 为 `default` 或 `custom`，可附带 `schema` 结构提示和 `display` 显示信息 |
| `definition.requiredModels` | 所有分支中需要的模型用途，已去重 |
| `definition.entryAgent?`、`definition.steps?` | 按实际情况记录 Agent 位置、步骤名、组件类型、强度建议和路由映射 |
| `definition.toEntryOutput?` | 入口有输出适配器时为 `true` |

修改交付文件后应重新构建。构建编号覆盖软件包内容，Kernel 的安装编号还考虑实际解析到的依赖。验证时请对照 `artifact.files` 和 `loom.json` 检查压缩包，并进行[独立安装](/zh/docs/develop/distribution#consumer)。详见[构建与加载原理](/zh/docs/internals/loading)。
