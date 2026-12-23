# 按用途设置模型：config {#config}

`config model` 为一种用途保存连接和模型。`config show` 查看保存的设置，加 `--effective` 可以核对某个 Loom 最终会用哪项设置。

## 给 Meeting Notes 选模型 {#model}

先用 [provider](/zh/docs/cli/commands/provider) 建立连接，确认模型已启用。修改设置前，先核对选中的是哪一份 Meeting Notes：

```sh
intloom config show --effective --loom @intloom/meeting-notes --json
```

为独立 Loom 设置模型时，`--loom TARGET` 会优先选择当前目录下的同名路径。核对 `result.loom.source`：`managed` 表示由 Intloom 安装，`npm-global` 表示全局安装，`local-build` 表示本地目录。由 Intloom 管理的各版本共用设置。导入全局安装后仍沿用原设置。

下面假设 `work` 账号可以使用 `gpt-5.4`。请按自己的账号替换：

```sh
intloom config model default openai_api_key work gpt-5.4 --loom @intloom/meeting-notes
intloom config model reasoning openai_api_key work gpt-5.4 --loom @intloom/meeting-notes
intloom config show --effective --loom @intloom/meeting-notes --json
```

四个位置参数依次是模型用途、模板类型、连接 ID 和模型 ID。`default` 负责一般任务，`reasoning` 用于分析推理，`coding` 用于编程。Meeting Notes 使用前两项。核对 `requiredPurposes`、`missingPurposes` 和 `effortPlan`，再启动任务。

## 选择影响范围 {#scope}

| 选项 | 设置保存在哪里 | 对谁生效 |
| --- | --- | --- |
| 不指定范围 | 数据目录的 `settings.json` | 尚无单独选择的用途 |
| `--loom TARGET` | 数据目录下对应 Loom 的 `settings.json` | 该独立安装或本地构建来源 |
| `--project DIR` | 项目根目录的 `intloom.json` | 该项目内的 Loom |

先在所选根目录执行 `intloom project init`。在 `intloom.json` 中配置[项目连接和密钥变量名](/zh/docs/reference/intloom-json#providers)。`provider` 命令管理全局连接。使用 `--project DIR` 时，`config model` 也可以选择项目连接。

独立 Loom 即使把某个项目目录用作工作目录，也不会采用该项目的设置。只有查询项目已启用的 Loom 时，才可以用 `show --effective --project DIR --loom NAME` 同时指定两个范围。这里的 `NAME` 始终按包名处理。

```sh
intloom config inherit reasoning --loom @intloom/meeting-notes
intloom config show --effective --loom @intloom/meeting-notes
```

第一行移除局部选择，恢复继承。如果全局也没有设置，就需要重新选择。全局使用 `inherit` 会清除该用途。

## 保存推理强度 {#effort}

为 `config model` 添加 `--effort high` 等受支持的档位可以固定强度。省略该选项或写 `@author` 会保存自动选择；`@service` 让服务决定。要临时调整，请用 [run 的强度选项](/zh/docs/cli/commands/run#effort)。

## 整体替换设置 {#replace}

`config set` 会替换所选范围内的全部设置。先用 `config show --loom TARGET --json` 读取原设置，只取 `result` 对象。它直接包含各用途和可选的 `workDir`。修改后再提交：

```sh
intloom config set --loom @intloom/meeting-notes --input-file settings-copy.json
```

`--input-file -` 从标准输入读取。不要传入外层回执、`--effective` 报告或磁盘上的整份配置文件。`{}` 会清空这个范围。只想临时换工作目录时，用 `run --work-dir DIR` 就够了。
