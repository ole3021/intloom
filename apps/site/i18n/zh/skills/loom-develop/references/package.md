# 包与声明 {#package-and-declaration}

对照[实现状态](/zh/skills/loom-develop/references/status)核对工具链对 0.8 协议的支持。

## 源码包 {#source-package}

```text
my-loom/
├── package.json
├── loom.yaml
├── README.md
├── main.ts
├── agents/
│   └── writer.ts
├── codes/
│   ├── read-reference.ts
│   └── save-report.ts
├── schemas/
│   └── input.ts
├── skills/
│   └── writing/SKILL.md
├── resources/
│   └── template.md
├── src/
│   └── format.ts
└── test/
    └── format.test.ts
```

从 `package.json`、`loom.yaml` 和 `main.ts` 开始。按需增加上述推荐的根目录，也可以按业务领域自行组织。目录名不会注册组件。在代码中导入所需的定义，用 `loom.yaml` 指定入口。

`agents/` 存放 Agent 定义，`codes/` 存放 Code 定义。同一个 Code 可用作 Workflow 步骤或 Agent 工具；作为工具时需要名称和描述。共享 schema 放在 `schemas/`，补充代码和业务逻辑放在 `src/`，测试放在 `test/`。

Compiler 使用固定的严格 TypeScript 规则，忽略 `tsconfig.json`，无须配置编译参数。使用 `.ts` 或 `.mts` 实现模块。相对导入可以直接写源码扩展名，也可以用对应的 `.js` 或 `.mjs`。Compiler 自动生成类型声明，不支持本地 JavaScript 源模块或手写声明输入。导入 JSON 数据时应提供相应的导入属性。仍可通过显式资源交付 JavaScript 工具脚本。

源码、资源和 Skill 都应使用 Loom 源码工程内的普通文件，不要使用符号链接或根目录下的 `dist/` 作为输入。源码目录本身和已安装依赖可以使用链接。即使文件位于 `resources/`，也要在 `loom.yaml` 中列出所需资源。每个显式路径都必须存在，包括已列目录下单独列出的子项。所选 Skill 必须包含名称完全匹配的 `SKILL.md`。

用独立文件保存 JSON 业务数据，例如 `import settings from "./settings.json" with { type: "json" }`。根目录 `package.json` 和 `loom.json` 供包元数据和构建清单使用。导出数据类型时可写 `export type Settings = typeof import("./settings.json")`。Compiler 会从使用方的角度检查生成的声明。

## package.json {#packagejson}

- `name` 是完整的 npm 包名，`version` 是这个包自身的语义化版本。
- `type` 设为 `"module"`。
- `description` 向用户简要说明这项能力的用途，省去框架实现细节。
- `dependencies` 列出生成的 JavaScript **或公开类型声明**所需的包，包括其中引用的 SDK 和业务库。要用 `loom init` 复用现有包，请为 `@intloom/loom-sdk` 声明与 CLI 所用 SDK 匹配的版本或范围，例如 `^0.9.1`。`latest` 标签无法通过这项检查。
- `devDependencies` 列出作者使用的开发工具。要固定本地 CLI 版本，就在此处声明 `@intloom/cli`。CLI 自带 Compiler 依赖。
- 集中提供或全局安装的 CLI 可以替代本地的工具依赖。若作者源码或已发布的声明文件需要 SDK 才能解析导入，CLI 无法替代这项 SDK 依赖。
- 需要分发的依赖应使用可安装的包版本或 URL，避免使用仅在当前工作区有效的路径。
- Loom 只使用 `dependencies` 和 `devDependencies`，请移除 `optionalDependencies`、`peerDependencies` 和 `peerDependenciesMeta`。Compiler 会按版本、范围和 npm 别名核对直接导入的运行时包。构建前请安装声明的版本。
- 仅实现需要 Node 类型时，将 `@types/node` 加入 `devDependencies`；交付的类型也需要时，加入 `dependencies`。Compiler 自动启用这些类型。

### SDK 依赖 {#sdk-dependency}

使用 `import { z } from "@intloom/loom-sdk/zod"` 获得 SDK 已验证的 Zod 版本。也可以自行声明兼容的 `zod` 或其他 schema 包。如果导出的类型直接引用这些包，请将它们列入 `dependencies`。

直接使用 SDK 的公开类型，避免在本地复制一份。以下情况须将 SDK 列入 `dependencies`，即生成的 JavaScript 或 `.d.ts` 文件引用了 SDK。仅当 SDK 只在编写期间使用，且这两类发布文件都没有引用它时，才可以只声明为开发依赖。完全没有引用 SDK 的 Loom 无须为了使用 Kernel 提供的能力而安装 SDK。

仅用于类型的导入会从 JavaScript 中消失，却可能保留在声明文件里。例如，导出的函数接受 `CodeContext` 参数时，使用该函数的 TypeScript 项目仍须能解析这个类型。随 Compiler 安装的 SDK 无法满足 Loom 自身的依赖契约。

只有 Loom 实际依赖某个包，才需要声明它。即使 Intloom 内部使用了 Kernel、模型框架或 Compiler，也无须因此把这些包添加到 Loom 的运行时依赖中。

## loom.yaml {#loomyaml}

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `loomProtocol` | 是 | 必须是字符串 `"0.8"` |
| `name` | 是 | 面向用户的显示名称，与 npm 包名分开 |
| `entry` 或 `entries` | 必须二选一 | 选择一个模块导出，或在 `"0.8"` 中提供非空映射，选择多个公开的 Code、Agent 或 Workflow 入口 |
| `defaultEntry` | 否 | 调用方省略 `--entry` 时使用的入口 ID，必须是 `entries` 中的键 |
| `description` | 否 | 面向用户的能力简介 |
| `mapInput` | 否 | 仅用于直接导出的 Code 或 Agent 的适配器引用 |
| `agent` | 否 | 可选的对话式 Agent 定义。运行时支持情况见实现状态说明 |
| `usage` | 否 | 默认为 `standalone`。设为 `project` 后，即使全局安装了该包，也必须有已启用的 [Intloom 项目](/zh/skills/loom-develop/references/runtime#package-discovery-and-dependencies) |
| `requireWorkDir` | 否 | 布尔值。省略或设为 `false` 时，无须用户选择工作目录 |
| `permissions` | 否 | 能力需求摘要，目前支持 `input.read` 和 `storage.create`。声明需求不会自动获得运行时授权。 |
| `output` | 否 | Code 的静态输出检查，在 Run 获受理时一并保存。通过 `context.fs.write` 的 `deliver: true` 交付文件无须在此声明路径。 |
| `resources` | 否 | 运行时需要的其他包内文件或目录 |
| `migrations` | 否 | 在 `"0.8"` 中按包版本指定共享 Store 迁移模块 |

两种声明都不支持 `0.5` 的 `execution.scope` 和 YAML 中的 `input` 区块。项目文件 `intloom.json` 的版本独立管理。

### 模块引用 {#module-references}

`loom.yaml` 中的 `entry`、`agent`、`mapInput` 和 `migrations` 中的每个值必须以 `./` 开头，指向相对于包根目录的 `.ts` 或 `.mts` 实现文件。追加 `#exportName` 可以选择具名导出，例如 `./main.ts#run`。以下示例使用默认导出。

```yaml
loomProtocol: "0.8"
name: Personal welcome
description: Enter a nickname to receive a personal welcome to Intloom.
entry: ./main.ts
```

引用必须能解析到包内真实存在的文件和导出项，不接受 URL 或第三方包引用。由库导入的 schema 可以通过包内模块重新导出。即使某个模块只由 YAML 引用，Compiler 也必须将它纳入模块图。

编译生成的 `loom.json` 包含权限摘要，方便在执行前检查。默认的 `LoomInput` 支持选择输入文件，因此编译后的摘要会包含 `input.read`。使用自定义 schema 时，如果调用方会向 Loom 提供输入文件或文件夹，请声明 `input.read`。Compiler 在加载定义前，会拒绝 Loom 代码直接导入原生文件系统和子进程模块。这项检查无法提供安全沙箱的隔离能力，请通过 Kernel 提供的能力进行 I/O。

### 具名入口 {#named-entries}

使用稳定的 ID 标识用户可以独立启动的各项操作。例如：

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
    description: Report broken references.
    entry: ./checks.ts#lint
```

每个键既是 CLI 使用的 ID，也是 TypeScript 的具名导出。须匹配 `^[A-Za-z_$][\w$]*$`，且不能用 `default` 和 `__proto__`。更改 ID 会影响脚本、导入及从历史生成的草稿。省略显示名称 `name` 时使用 ID。单独声明 `entry` 时 ID 为 `main`。

字符串直接选择模块导出。对象必填 `entry`，可增加 `name`、`description`、`mapInput` 和 `output`。用 `entries` 时，输入适配器和输出检查分别写在对应操作下。用 `entry()` 包装时，适配器写在包装内。每个入口独立拥有 schema、输入提示、结果、Workflow 执行图和 Agent 工具。不同 Workflow 的步骤可以同名。

本例中，`run` 默认执行 `query`。调用方可用 `--entry lint` 等方式选择其他操作。调整排列顺序不影响默认操作。顶层的 `defaultEntry` 只能与 `entries` 搭配。填写未知 ID 会导致检查和构建失败。单项操作不需要声明默认值。多项操作都未设为默认时，调用方必须选择一项。显式指定错误 ID 时不会回退到默认操作。

各入口共享包、项目、资源、权限、设置、Loom Store 和迁移。Code、工具和动态 Agent 指令可读取 `context.entryId`。 Kernel 在受理和续跑前检查选中入口的全部模型用途，包括条件分支和循环内的步骤。纯 Code 入口无需配置模型。缺少的用途会一次列出。

### 共享 Store 迁移 {#shared-store-migrations}

同一安装的各版本共用 Loom Store。尽量让新版本继续兼容已有数据。例如新增一个可选偏好时，缺少键就使用默认值。只有在新版代码运行前必须转换旧值时，才需要声明迁移。

假设包版本 `2.0.0` 要更改一个偏好设置的键名，在 `0.8` 声明中加上：

```yaml
migrations:
  "2.0.0": "./migrations/v2.ts"
```

在 `migrations/v2.ts` 中编写：

```ts
import { migration } from "@intloom/loom-sdk";

export default migration({
  async up(store) {
    const old = await store.get("nickname");
    if (old === undefined) return;
    if (typeof old !== "string") throw new Error("Expected a nickname");
    await store.set("displayName", old);
    await store.delete("nickname");
  },
  async validate(store) {
    const name = await store.get("displayName");
    return name === undefined || typeof name === "string";
  },
});
```

后续版本保留原来的迁移项。如果 `3.1.0` 又需转换，追加 `"3.1.0": "./migrations/v3.ts"`。使用完整的语义化版本号，不得高于包版本。Compiler 按 SemVer 顺序检查并打包引用的导出。检查时会运行模块初始化代码，因此把所有迁移操作放在回调中。

Kernel 核对已应用的版本是否与声明列表的开头一致。删除、重排或插入历史节点都会导致不兼容。请勿改写已发布的迁移。Kernel 在暂存副本上依次执行待处理的 `up`，再调用对应的可选 `validate`，后者只能使用 `get` 和 `list`。返回 `true` 表示校验通过。抛出异常或校验返回 `false` 时，原 Store 保持有效。新建的空 Store 直接以当前版本为基线，跳过所有回调。新数据请在正常业务逻辑中初始化。

迁移只处理共享 Store。请勿修改 Run 独立数据、历史、结果、文件或外部服务。执行进程没有沙箱，回滚无法撤销外部操作。使用独立数据目录验证全新安装、各种受支持旧结构的升级、无效数据和失败恢复。

迁移前请完成或取消使用该 Store 的未结束任务。对于可以续跑的失败 Workflow，请先续跑或明确放弃。受管版本通过 `intloom loom use NAME@VERSION` 切换默认值，本地构建通过 `intloom loom migrate ./dist` 迁移。缺少已应用迁移的旧版本无法继续使用新数据，历史仍然可读。

## 公开输入 {#public-input}

对于 Code 或 Agent，用 `entry()` 将公开 Schema 和可选适配器与组件放在一起。在 `loom.yaml` 中用 `entry` 或 `entries` 中的一项选定该导出。未提供自定义 Schema 时，调用方传入 `LoomInput`，其中 `prompt`、`files` 和 `folders` 均为可选字段。自定义 Schema 会完全取代这个结构。

如果 Code 需要读取文件或目录，请在公开输入中提供路径。CLI 用 `--file` 填写 `files`，用 `--folder` 填写 `folders`。对于 Code 和 Workflow 入口，Kernel 会将 `--attach-file` 和 `--attach-dir` 指定的附件作为 `inputResources` 单独检查和记录。附件不会填入公开输入，SDK 的执行上下文也不提供附件列表。

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default entry({
  inputSchema: z.object({ title: z.string().trim().min(1) }),
  mapInput: async ({ title }) => title,
  component: code({ fn: (title: string) => title.toUpperCase() }),
});
```

调用方提交 `z.input<typeof schema>`。Kernel 只解析一次，然后等待适配器返回 JSON 结果。未配置适配器时，Code 直接接收解析后的值。Code 定义自身的 `inputSchema` 用于 Step 和工具。Agent 接受字符串或 `{ prompt, instructions? }`，默认提示词的处理方式见 [Agent 调用](/zh/skills/loom-develop/references/agent#agent)。直接导出的 Code 或 Agent 可以使用模块级 `inputSchema` 和 YAML 中的 `mapInput: ./src/adapt.ts#adapt`。Compiler 在不调用适配器的前提下检查参数类型与异步解析后的返回类型。

[Workflow](/zh/skills/loom-develop/references/workflow#workflow-and-step) 使用 `workflow({ inputSchema, outputSchema })`。需要标准文件选择、路径解析和 `input.read` 时显式使用 `loomInputSchema`。直接导出构建后的 Workflow，或使用 `entry({ component, inputHints })`。入口继承两个 Schema，禁止覆盖 `inputSchema`、`mapInput` 和 `mapOutput`，也不能配置 YAML 适配器。直接导出 Workflow 的模块可重新导出同一个输入 Schema。首个节点和 `step.input` 收到解析后的输入，可用 Step 转换或 Map 做适配。

客户端根据 Loom 的公开输入契约提供材料。规划中的跨 Loom 调用也将使用同一套契约。当前尚不支持跨 Loom 执行，请勿依赖另一个 Loom 的内部函数或自建私有输入协议。

### 描述输入并交付结果 {#describe-the-input-and-deliver-a-result}

用 `inputHints` 指定静态文案和控件。这个例子只把任务发给模型，交付时再把调用方提供的业务编号和回复放在一起。该编号与查询提交回执所用的 `requestId` 相互独立。

```ts
import { agent, entry, type InputHints } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.object({
  reference: z.string().trim(),
  task: z.string().trim().min(1),
});
const inputHints = {
  fields: {
    reference: { label: "Case number", placeholder: "A-12" },
    task: { control: "multiline", description: "Describe the decision." },
  },
} satisfies InputHints<typeof inputSchema>;

export default entry({
  component: agent({ instructions: "Summarize the decision in one sentence." }),
  inputSchema,
  inputHints,
  mapInput: ({ task }) => task,
  mapOutput: (reply, input) => ({ reference: input.reference, reply }),
});
```

直接在入口写描述时，SDK 按 `z.input` 推导提交值的形状，也支持 Workflow 自身的输入 Schema。没有公开 Schema 时，`InputHints` 对应 `LoomInput`。各节点都可写 `label` 和 `description`。`fields` 使用对象的原键名，`items` 描述数组或单元素元组中的元素。字段说明优先于 Zod 的 `.describe()`。自由文本或数值可以用 `placeholder`，已有的字符串枚举可用 `enumLabels` 为部分或全部选项命名。标签不改变提交值。

`control` 支持 `text`、`multiline`、`file` 和 `folder`。路径控件支持字符串、字符串数组或单元素字符串元组。形状、数量、默认值和校验规则都由原 schema 决定。选择路径不会授予访问权限。联合输入的提示须适用于所有含该字段的分支。复杂输入可用 JSON 编辑。构建时略过 default、prefault 和 catch 的值。递归对象可以用 getter 表达。含 `z.lazy()` 的公开输入和工具参数无法静态投影，包括 `z.json()` 和管道输出端的 lazy。

Code 和 Agent 入口可用 `mapOutput(value, input)` 转换组件成功且校验通过的结果。第二个参数是 `mapInput` 之前已解析的公开输入。可同步或异步直接返回业务值或 `outcome(...)`。此处的 `data`、`error` 和 `next` 都是普通业务键。组件执行保留自身结果，交付失败或中断时不会将其作为后备结果公开。将组件用于 Step 或工具时不会调用入口适配器。Workflow 始终交付实际终止步骤的结果。

## 面向用户的 README {#user-facing-readme}

包内的 `README.md` 应说明以下内容。

1. 这个 Loom 能做什么，怎样选择操作，各项操作分别适合哪些场景。
2. 用户需要提供什么，使用前要满足哪些条件。
3. 用户将收到哪些文字、结构化信息或文件。
4. 相关的语言、网络、权限或可用性限制。

SDK 类型、构建脚本、框架迁移说明和实现证据应放在开发者文档中，包简介专注于用户需要的信息。如果某个版本尚不可用，可以在简介中明确说明。

如果包根目录下有 `README.md`，默认应随包交付，无须在 `resources` 中声明。缺少 README 不会阻止检查或构建，Compiler 也不会自动生成 README。默认包含 README 是已约定的契约，当前支持情况见[实现状态](/zh/skills/loom-develop/references/status)。

## 分发 {#distribution}

构建目标是生成可独立安装的 npm 包，包含 ESM、公开类型声明、`loom.json`、包元数据和必要资源。保留编译后的模块布局，不要把依赖打包到一起或复制整个源码工程。`.ts` 生成 `.js` 和 `.d.ts`，`.mts` 生成 `.mjs` 和 `.d.mts`。函数和 Zod schema 保留为可执行模块，不会序列化成 JSON。包入口模块保留原有导出，选中具名定义时也不会额外生成默认导出。

安装后的包只公开根路径和 `./loom.json`。使用 `loom.yaml.entry` 时，根路径保留选中的模块及其声明。使用 `entries` 时，Compiler 生成根 ESM 模块和配套类型声明，只导出选中的 ID，例如 `import { ingest, query, lint } from "@example/notes"`。其他模块、资源和 Skill 没有单独的 npm 子路径。源码中的 `package.json` 无须包含 `exports` 字段，其中的别名不会发布。

在 Loom 内部，使用相对路径导入或重新导出本地模块。`check` 和 `build` 都会拒绝生成的 JavaScript 和交付的声明文件通过 Loom 自身的 npm 包名引用它，包括使用字面量的 `import()` 引用。单独声明 `entry` 时可以从入口模块重新导出类型。

```ts
// In the entry module of @demo/trip
export type { Model } from "./model.js";

// In a consuming package
import type { Model } from "@demo/trip";
```

`export type { Model }` 和 `export type *` 只需要目标模块的类型声明。重新导出值（`export *`）或执行有副作用的导入（`import "./setup.js"`）则需要对应的 JavaScript 实现。

`check` 和 `build` 检查使用方能否导入所选入口并访问公开输入 schema。所有交付的类型声明都必须从已声明的依赖中解析外部类型，包括公开入口的类型没有引用的模块。

开发工具、作者脚本和项目私有配置不应进入运行时包。JavaScript 和公开类型声明所需的依赖仍须保留为包依赖。当前环境的加载检查通过，无法证明包能独立安装或能由 Kernel 执行。

Compiler 单独生成 JavaScript 源码映射，并将对应的 TypeScript 源码嵌入其中。保留公开类型声明，但不生成声明映射。请勿将密钥或项目私有材料嵌入映射文件。

### 编译后的引用和默认值 {#compiled-references-and-defaults}

`loom.json` 中可选的 `fileOperations` 列出直接调用文件工具时可识别的相对路径。每项含 `action`（`write`、`mkdir`、`remove`）、`path` 和 `kind`（`file`、`directory`、`path`）。动态文件名可以显示固定目录前缀。清单参与 `buildId` 计算，无需在 YAML 中重复声明。[启用项目专用 Loom](https://intloom.ai/zh/docs/reference/intloom-json#init) 时检查已有路径，不执行业务代码。预览无法预测全部动态路径，也不限制实际访问权限。

Loom 构建清单保留声明版本以及包的实际名称和版本。公开入口显式指定相对于包目录的 `module`、导出名 `export` 和类型 `kind`（`code`、`agent` 或 `workflow`）。自定义公开输入 Schema `inputSchema` 和可选的 `mapInput` 都通过模块及导出名引用。对于包装后的入口，两项引用都指向该入口的导出。对于未包装的 Workflow，Schema 引用还会选择入口的 `inputSchema` 属性。Kernel 直接使用这些编译后的引用。

Compiler 将 `loomProtocol: "0.8"` 写入 `loom.json`，产物格式为 `5`。单入口 `entry` 编译为 `entries.main`。显式声明的 `defaultEntry` 会保留在清单中并参与 `buildId` 计算，不改变具名导出。每个 `entries[ID]` 保存入口引用、`definition`、`output` 以及可选的适配器和工具。Workflow 记录 `definition.input.schema` 和 `definition.result.schema`。`output` 描述文件检查。嵌套调用和循环各自包含 `steps` 数组。可执行回调保留在模块中。

`requiredPurposes` 覆盖所有分支和子工作流。客户端可以直接读取编译后的定义，无需加载模块。源码预览在准备阶段会导入模块。Code 和 Agent 输入的 JSON Schema 省略默认值和回退值，使用惰性 Schema 时可能无法生成。工具参数必须能投影为对象。Workflow 契约必须能静态投影。

Agent 位置记录模型用途，以及 Agent 或步骤提供的推理强度建议。

`artifact.files` 列出每个交付文件的规范化相对路径和 SHA-256 摘要，涵盖 `package.json`、模块代码、声明文件、源码映射和资源。Compiler 对规范化后的清单计算哈希，其中包含排序后的文件清单并排除 `artifact.buildId` 自身，所得结果即为 `buildId`。这样既能覆盖 `loom.json` 的内容，又能避免文件摘要依赖自身。安装时单独解析依赖。要改变包内内容，请重新构建。

资源目录和 Skill 目录树中不要包含 `.npmignore`、`.gitignore`、空目录或 npm 会从归档中排除的文件。嵌套的忽略规则可能悄悄排除其他文件。两条作者命令都会拒绝这类资源。分发前，请将实际的 tarball 与文件清单和 `loom.json` 逐项比对，并单独测试安装。

编译后可选的 `tools` 元数据包含面向模型的参数描述，分别对应 Agent 的 `entry` 或按静态调用路径（如 `documents.review.check`）索引的 `steps`。工具没有输入 Schema 时，Compiler 会提供一个不允许附加属性的空对象 Schema。这个过程不会修改底层 Code 定义，也不会序列化其可执行的 Zod Schema。

缺少 `inputSchema` 和对话式 `agent` 引用时，直接省略对应字段，不要写入 `null` 或占位模块。省略公开输入声明仍表示使用 SDK 默认的 `LoomInput`。输出时，将未指定的 `usage` 规范为 `standalone`，未指定的 `requireWorkDir` 规范为 `false`，缺少的资源和 Skill 集合规范为空数组。Workflow 写入的文件属于运行时记录，无须在 `output` 中编译成路径。

SDK 在 Loom 声明和构建清单的 Schema 中定义上述默认值。准备资源时，默认包文档、显式声明的资源以及发现的 Skill 共用同一套路径范围检查、去重和冲突处理规则。缺少可选的默认 README 不会报错，缺少显式声明的资源则会报错。不要在 Loom 构建清单中写入作者机器上的绝对路径、运行中的实例或 Kernel 的执行记录。

### 源码、构建与发布元数据 {#source-build-and-publishing-metadata}

开发者维护源码中的 npm 包配置 `package.json`，定义包标识、依赖、开发工具、公开信息和发布策略。Compiler 另行生成 `dist/package.json`，沿用包名和版本，路径相对于构建根目录。Loom 构建清单 `dist/loom.json` 描述 Kernel 可以运行的内容。

- Compiler 相对于构建根目录生成 `loom` 和包导出等供使用方读取的字段。它保留 JavaScript 和公开类型声明所需的依赖，以及作者提供的公开信息，包括描述、许可、代码仓库、主页、关键词、作者和问题反馈地址。面向用户的 README 和许可材料应随包交付，不应归入开发专用工具。
- 开发依赖、作者脚本和项目私有配置保留在源码工程里。Compiler 不会仅凭某个导入看似未使用，就删除已声明的运行时依赖来缩减依赖集合。
- `publishConfig` 等发布策略保留在源码工程中。向 npm 提交其他目录时，npm 不会自动沿用源码中 npm 包配置的发布设置。计划中的 CLI 发布命令会从源码工程读取发布策略并发布构建产物。具体选项仍待确定。
- 构建产物本身就是一份包含公开信息、可供安装的包，无须另行生成发布专用的包配置。

Compiler 在 `dist/package.json` 中保留源码的 `private` 设置。按照 npm 的约定，`private: true` 表示禁止发布。访问限制由 npm 单独配置。不得为发布而删除这一标志或将其改为 `false`。未设置该标志或将其设为假，也不会授予注册表访问权或发布许可。发布授权同样不意味着可以更改名称、版本、访问级别、注册表或账号，也不意味着可以将认证文件复制到输出目录。

细节与限制见[共享读取器](/zh/skills/loom-develop/references/runtime#shared-definition-reading)、[准备流程](/zh/skills/loom-develop/references/verification#check-and-build)和[实现状态](/zh/skills/loom-develop/references/status)。更丰富的文件产物语义和 CLI 发布功能仍待实现。
