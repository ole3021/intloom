# intloom.json：项目配置 {#project}

`intloom.json` 位于使用 Loom 的项目根目录。它启用 `usage: project` 的 Loom，限制可用版本，并可保存项目的模型选择。开发一个独立 Loom 无需这个文件。

## 初始化和启用 {#init}

跟着[本地笔记示例](/zh/skills/loom-develop/references/verification#test-a-project-only-loom)构建一个 Loom，就能在单独的项目中启用 `./dist`，无需发布到 npm。

如果要从 npm 启用项目专用 Loom，请在项目目录中运行以下命令。先把 `@example/project-loom` 和 `^1.2` 换成你信任的包名和可接受的版本范围。如果项目内和全局都没有安装这个包，`project add` 会将它安装到全局。

```sh
intloom project init
intloom project add '@example/project-loom@^1.2'
intloom project list
intloom project status
```

`init` 和 `project init` 创建空的 `looms` 映射。已有合法配置原样保留，JSON 或字段损坏时会报错。可用 `--project DIR` 指定根目录。命令不会向上或向下查找。修改设置前需先初始化项目。

`project add NAME` 沿用并复检已有来源，首次添加时锁定选中的版本。`project add NAME@RANGE` 明确选择 npm。请核对已有路径再确认。脚本使用 `--json` 时会得到 `confirmation-required` 和退出码 1，核对后加 `--confirm` 重试。这一步不执行业务代码、不创建业务目录，确认后仍须遵守覆盖规则。

`list` 列出各包的安装情况。要停用某个 Loom，请用包名替换 `NAME`，执行 `intloom project remove NAME`。这会清除路径确认记录，保留业务文件和已安装的软件包。

`project status` 逐项检查操作所需的模型、本机凭据和推理强度。待确认路径和 Store 问题会影响包内的所有操作。就绪状态无法保证远端服务接受密钥或提供指定模型。

`project status --json` 在 `result.looms` 中为每个 Loom 提供 `readiness`：

| `readiness` | `ready` | 含义 |
| --- | --- | --- |
| `ready` | `true` | 全部操作就绪 |
| `partial` | `false` | 部分操作可用。例如，复核操作缺少推理模型时，纯代码操作仍可运行 |
| `unavailable` | `false` | 没有可用操作，或无法加载软件包 |

所有已启用的 Loom 都就绪时，命令退出码为 `0`。只要有一个为 `partial` 或 `unavailable`，退出码就是 `1`。加载成功后，若声明了默认操作，`info.defaultEntry` 会给出它的 ID。可从 `info.entries` 查看每项操作的 `entryId`、`ready`、`missingPurposes` 和 `effortPlan`。即使模型齐全，所选推理强度也可能不受支持，计划中会标明 `unsupported_effort`。

## 文件结构 {#fields}

下面假定 `@example/project-loom` 是一个已经安装的项目专用 Loom。请替换成实际包名和可接受的版本范围。

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

| 字段 | 约束 |
| --- | --- |
| `schemaVersion` | 必填，字符串 `"0.6"` |
| `looms` | 必填，包名到来源的映射。可用确切版本、npm 语义版本范围、`*` 或相对路径形式的 `file:` 来源 |
| `models?` | 项目内按用途保存的模型选择，优先于全局同名用途。见[模型参考](/zh/docs/reference/models#selection) |
| `providers?` | 按 Provider 类型和连接 ID（`instance`）组织的项目连接 |

`*` 不会自动接受预发布版本。`latest`、文件路径和 URL 不能用作这里的版本范围。只读取明确指定的根目录，不向父目录寻找配置。`package.json` 不能替代 `intloom.json`。

## 使用本地构建 {#file}

在 Intloom 项目中执行 `intloom project add ../notes/dist`。如果当前在 Loom 源码目录，则用 `intloom project add ./dist --project ../playground`。请保留 `./` 前缀，单独写 `dist` 会按包名处理，可能触发 npm 全局安装。两种写法都从调用目录解析路径，再保存相对于项目真实根目录的路径：

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/notes": "file:../notes/dist"
  }
}
```

目录必须包含完整的 `usage: project` 构建，包名一致且能解析依赖。`package.json` 中该包的版本范围仍然有效。`project status --json` 显示来源为 `project-file`。若构建移动、损坏或版本不兼容，请修复构建或重新指定目录。Intloom 不会自动构建、安装或回退到 npm。

在 Intloom 项目中用 `intloom run --package @example/notes --project . --entry read` 启动名为 `read` 的操作。新任务检查当前构建，续跑沿用原先的副本。同一真实项目根目录和包名下，切换入口、版本或来源都保留共享 Store。变更后请重新检查已有路径和迁移要求。`project remove` 保留构建和数据。

## 如何选择安装版本？ {#resolve}

npm 来源按以下顺序解析：

1. 优先读取根目录 `node_modules` 里的实际安装，即使没有 `package.json` 也能识别。可以自行选择包管理器。安装损坏或版本不符时，需先修复本地安装。
2. 在 `package.json.dependencies` 中声明时，还支持 Node.js 规则下提升到上层的依赖。非版本形式的来源要求真实的本地安装。不支持仅在开发依赖、peer 依赖中声明或同名可选依赖。
3. 缺少本地安装时，检查 npm 全局安装。所选版本必须同时满足项目和 npm 依赖范围。全局版本不兼容时请手动调整，或在项目内自行安装兼容版本。
4. 本地和全局都缺包时，`project add` 执行 `npm install -g`，禁用生命周期脚本，验证安装的 Loom 后再启用。该操作修改 npm 全局目录，多个项目可共享安装。项目依赖、锁文件和 `node_modules` 保持原样。自动安装要求全局目录与 `npm root -g` 一致。若在路径确认时取消，全局包仍会保留。

## 项目中的模型连接 {#providers}

以下是根配置示例。请替换为你信任的服务地址和实际模型 ID：

```json
{
  "schemaVersion": "0.6",
  "looms": {},
  "providers": {
    "openai_compatible": {
      "team": {
        "baseUrl": "https://models.example.org/v1",
        "authMethod": "api_key",
        "apiKeyEnv": "TEAM_MODEL_KEY",
        "models": { "team/chat": {} }
      }
    }
  },
  "models": {
    "default": { "type": "openai_compatible", "instance": "team", "model": "team/chat" }
  }
}
```

把 `TEAM_MODEL_KEY` 的值写在项目根目录的普通文件 `.env` 中，排除在版本控制和构建资源之外。负责调用模型服务的进程会在需要时读取指定变量。填写密钥前先核对服务地址。本地 Loom 拥有你的文件访问权限。

项目模型先按类型和连接 ID 查找项目连接，再查找全局连接。已选连接失效或缺少密钥会报错。未设置的用途继承完整的全局模型和连接。订阅登录使用全局授权。可以运行 `intloom config show --project . --effective` 核对。

## 查询和运行 {#run}

把 `./my-project` 换成项目目录，`@example/project-loom` 换成已启用的包名，`input.json` 换成自己的输入文件。如果 Loom 有多项操作，可以在 `run` 命令中加上 `--entry ID`。只有声明了默认操作且希望使用它时，才可省略这个选项。

```sh
intloom loom list --project ./my-project
intloom loom info @example/project-loom --project ./my-project
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

项目根目录就是这次任务的工作目录，不能另外指定 `--work-dir`。项目必须在 Kernel 数据目录之外。`config model ... --project DIR` 会修改项目共享选择，请先核对影响范围。参阅 [config 命令](/zh/docs/cli/commands/config#scope)。

`loom info` 展示可识别的 `write`、`mkdir` 和 `remove` 路径。Compiler 从直接调用 `context.fs` 的代码中整理相对路径字面量、简单常量和稳定的目录前缀。动态输入、间接调用和外部工具可能无法识别，这份清单仅辅助核对。克隆或移动到其他真实路径后，需要重新确认已有路径，并由 Loom 从业务文件重建内部状态。

`intloom.json` 的 `approvedFileOperations` 按包保存已确认的文件操作。使用项目之前请检查这些路径及 `file:` 来源的变动。移除绑定会清除对应确认记录。重建本机 Kernel 数据时，项目文件和配置仍然保留。长期业务数据应保存在项目里，使新任务可以重建辅助索引。
