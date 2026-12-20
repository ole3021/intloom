# 查看和升级 Loom：loom {#loom}

`loom list` 用来核对已经安装或在项目中启用的 Loom。`loom info` 进一步显示某一个 Loom 的使用要求。这两条命令都不会安装软件包或创建任务。

## 列出当前可用的 Loom {#list}

```sh
intloom loom list
intloom loom list --project ./my-project --json
```

第一条查看全局安装，第二条查看已有项目中的 Loom。项目需要先在 [intloom.json](/zh/docs/reference/intloom-json) 中启用相应的软件包。若某项不可用，先核对提示中的安装位置和版本。

## 升级全局安装 {#upgrade}

用 `loom upgrade` 更新全局安装的独立 Loom。如果 `intloom help loom` 只列出 `list` 和 `info`，请按 Loom 作者的安装说明更新，或[更新 CLI](/zh/docs/guide/install#update)。

填写已全局安装的独立 Loom 包名，省略版本号。`loom upgrade` 查询 npm 的 `latest` 标签，只安装更高版本，不创建任务。安装可能执行软件包的脚本。请先核对来源，升级后再检查使用要求。

```sh
intloom loom upgrade @intloom/hello-loom --json
intloom loom info @intloom/hello-loom
```

`result.status` 为 `upgraded`（已升级）或 `current`（没有更新的版本）。可对比升级前的 `result.previousVersion` 和实际安装的 `result.version`。本机版本高于 `latest` 时会保留本机版本。已有任务继续使用原构建，原目录升级会保留 Loom 设置和存储。

`run` 或 `loom info` 识别出不兼容的旧安装时，会提示使用这条命令。升级不会替换项目依赖、符号链接或其他损坏的安装。如果当前服务不支持升级，请等待活动任务结束，再用更新后的 CLI 执行 `intloom kernel restart`。沿用原来的 `--data-dir`。如果遇到权限错误，请[核对服务的 npm 目录](/zh/docs/cli/commands/kernel#modules)。

## 查输入名称和格式 {#inputs}

```sh
intloom loom info @intloom/hello-loom --inputs
intloom loom info @intloom/meeting-notes --inputs
intloom loom info ./my-greeting/dist --inputs --json
```

参数可以是不带版本号的已安装包名，也可以是本地构建目录。加上 `--project DIR` 时，请填写该项目已启用的包名。

不加 `--project` 时，当前目录下的同名路径优先。可以在输出的第一行核对来源，或加 `--json` 查看 `result.loom.source`。如果想查全局安装的包，看到的却是 `local-build`，请换到没有同名路径的目录再查，确认来源为 `npm-global`。`loom upgrade` 始终按包名查找。

Hello Loom 要填 `nickname`。Meeting Notes 则从 `prompt` 或 `files` 读取原文。请按这里列出的字段名[构造输入](/zh/docs/cli/commands/run#input)，即使工作台给它们显示了更易读的标题。

## 预览模型和工作目录 {#preview}

```sh
intloom loom info @intloom/meeting-notes
intloom loom info @intloom/meeting-notes --effort low --step-effort recheck=high --json
```

不加 `--inputs` 时，可以看到所需模型、缺少的设置和工作目录的选择。第二条假设模型支持这两个档位。查看 `result.effortPlan`，检查各步预计使用的推理强度和警告。只有执行到第二次复核时才会用到 `recheck` 的设置。

`--inputs` 不能与强度选项一起使用。预览不会保存选择，提交时还会再次核对账号。要调整长期设置，请使用 [config](/zh/docs/cli/commands/config)。
