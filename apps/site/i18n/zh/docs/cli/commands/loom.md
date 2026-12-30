# 查看和升级 Loom：loom {#loom}

`loom list` 用来核对已经安装或在项目中启用的 Loom。`loom info` 进一步显示某一个 Loom 的使用要求。这两条命令都不会安装软件包或创建任务。

## 列出当前可用的 Loom {#list}

```sh
intloom loom list
intloom loom list --project ./my-project --json
```

第一条列出 Intloom 管理的默认版本和全局安装。同名时优先显示默认版本。第二条查看已有项目中的 Loom。项目需要先在 [intloom.json](/zh/docs/reference/intloom-json) 中启用相应的软件包。若某项不可用，先核对提示中的安装位置和版本。

## 管理独立 Loom 的版本 {#versions}

```sh
intloom loom install @intloom/hello-loom
intloom loom versions @intloom/hello-loom --json
intloom loom install @intloom/hello-loom@0.8.0
intloom loom use @intloom/hello-loom@0.8.0
```

`loom install NAME[@VERSION]` 通过 npm 获取包，禁用安装脚本，将验证后的副本保存在数据目录的 `packages/` 下。首次明确安装时设置默认版本，之后安装其他版本会保留原默认值。加 `--from-global` 可复制已有的 npm 全局安装及依赖，沿用原设置和共享数据，保留全局文件。

`loom versions` 列出所有受管版本。单次运行指定版本用 `intloom run --package NAME@VERSION`，不会改变默认值。用 `loom use NAME@VERSION` 切换默认版本。若同时装有其他版本，在用 `loom remove NAME@VERSION` 移除默认版本前，请先另选一个默认版本。移除后仍保留数据和已有任务使用的构建。

## 升级默认版本 {#upgrade}

用 `loom upgrade` 更新已安装的独立 Loom。若本机缺少这些命令，请先[更新 CLI](/zh/docs/guide/install#update)。

填写不带版本号的包名。命令查询 npm 的 `latest` 标签，有更新版本时切换过去。对于已识别的不兼容旧安装，也可切换到 Intloom 管理的发行版。升级不会创建任务。切换默认版本可能执行作者提供的迁移代码，请先核对来源。

```sh
intloom loom upgrade @intloom/hello-loom --json
intloom loom info @intloom/hello-loom
```

`result.status` 为 `upgraded`（已升级）或 `current`（无需更新）。可对比升级前的 `result.previousVersion` 和最终选中的 `result.version`。兼容的默认版本高于 `latest` 时会沿用该版本。已有任务继续使用原构建。各版本共用 Loom 设置和共享 Store。

升级保留项目依赖和全局文件。沿用原来的 `--data-dir`。如果遇到权限错误，请[核对安装和缓存目录](/zh/docs/cli/commands/kernel#modules)。

## 迁移共享数据 {#migrate}

用 `loom info TARGET --json` 查看 `result.store`（如有）。`ready` 表示当前构建可以使用这些数据。显示 `migration-required` 时，受管版本用 `loom use NAME@VERSION` 切换并迁移。本地构建或项目使用以下对应命令：

```sh
intloom loom migrate ./my-greeting/dist
intloom loom migrate NAME --project ./my-project
```

Intloom 在副本上执行作者提供的迁移，原 Store 保留为备份。迁移失败时，原数据和默认版本仍有效。`incompatible` 表示所选构建缺少已应用的迁移，请选择兼容版本。切回旧版代码无法撤销数据变更。

`migration-blocked` 列出仍需使用共享数据的旧任务。请完成或取消未结束的任务，包括已暂停的任务。失败的 Workflow 需先[续跑或放弃续跑](/zh/docs/cli/commands/cancel-resume#abandon)，再重试迁移。历史结果、文件和每次任务独立的 Store 不在迁移范围内。

## 查输入名称和格式 {#inputs}

```sh
intloom loom info @intloom/hello-loom --inputs
intloom loom info @intloom/meeting-notes --inputs
intloom loom info ./my-greeting/dist --inputs --json
```

参数可以是已安装的包名、已安装的确切版本或本地构建目录。加上 `--project DIR` 时，请填写该项目已启用的包名，省略版本号。

尚未启用项目专用 Loom 时也能执行 `intloom loom info ./dist`。命令校验构建和依赖，展示入口、输入提示、模型用途、权限、已知路径和构建编号。预览不导入业务代码、不初始化 Store，也不提交 Run。启用后还要在实际项目中检查设置、路径和迁移要求。

静态预览没有项目设置，因此不接受 `--effort` 和 `--step-effort`。启用后，用 `intloom loom info NAME --project DIR --entry ID --effort low` 检查所选模型是否支持该推理强度。

有多个入口时，`loom info` 列出所有操作，并标注已声明的默认操作。加上 `--json` 可查看 `result.entries` 和可选的 `result.defaultEntry`。完整预览列出整包需要的模型用途。用 `intloom loom info ./dist --entry save --inputs` 可以只看一个操作的输入字段。

不加 `--project` 时，当前目录下的同名路径优先。可以在输出的第一行核对来源，或加 `--json` 查看 `result.loom.source`。如果预期来源是 `managed` 或 `npm-global`，看到的却是 `local-build`，请换到没有同名路径的目录再查。`loom upgrade` 始终按包名查找。

Hello Loom 要填 `nickname`。Meeting Notes 则从 `prompt` 或 `files` 读取原文。请按这里列出的字段名[构造输入](/zh/docs/cli/commands/run#input)，即使工作台给它们显示了更易读的标题。

## 预览模型和工作目录 {#preview}

```sh
intloom loom info @intloom/meeting-notes
intloom loom info @intloom/meeting-notes --effort low --step-effort recheck=high --json
```

不加 `--inputs` 时，可以看到所需模型、缺少的设置和工作目录的选择。第二条假设模型支持这两个档位。查看 `result.effortPlan`，检查各步预计使用的推理强度和警告。只有执行到第二次复核时才会用到 `recheck` 的设置。

`--inputs` 不能与强度选项一起使用。预览不会保存选择，提交时还会再次核对账号。要调整长期设置，请使用 [config](/zh/docs/cli/commands/config)。
