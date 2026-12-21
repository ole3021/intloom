# 常见问题 {#questions}

遇到问题时，先看看有没有任务编号。如果已经有了 Run ID，请先查原来的任务，避免同一件事做两遍。

## 输入 intloom 后，为什么没打开工作台？ {#terminal}

在 macOS 或 Linux 的终端里分别运行 `node --version` 和 `intloom --version`。找不到命令时，重新打开终端，检查[安装步骤](/zh/docs/guide/install)。如果只看到帮助，试试直接在终端里输入 `intloom`，不要把输出转到文件。

## 为什么官网上能看到，工作台里却没有？ {#catalog}

官网展示收录的 Loom，工作台显示当前范围内已经安装的 Loom。请先[安装对应的版本](/zh/docs/guide/find-looms)，再用 `intloom loom list` 检查。通过文件夹打开的 Loom 可以再次用原来的位置打开。

## 为什么保存不了登录信息或 API Key？ {#credentials}

如果 Intloom 提示「请恢复系统凭据库访问后重试」，在 macOS 上请解锁登录钥匙串。在 Linux 上，请确认当前会话中的 Secret Service 正在运行，密钥环也已解锁。然后回到工作台，选择「重新检查连接」。

如果安装 CLI 时跳过了可选依赖，请启用这些依赖后[重新安装](/zh/docs/guide/install#update)。若仍提示需要登录，请[为原来的连接重新授权](/zh/docs/cli/workspace/providers#connect)。不要把 API Key 写进配置文件或命令参数。

## 为什么已经登录，还提示缺少模型？ {#model}

登录让 Intloom 能使用这个账号。你还需要为每个用途选择模型。以 Meeting Notes 为例，在启动表单按 `m`，检查「默认」和「推理」两项。参阅[模型选择](/zh/docs/guide/models#choose)。

## 关了终端，怎样知道任务有没有提交？ {#submission}

重新打开工作台，在运行列表里核对名称和时间。有任务编号就直接打开详情。如果只拿到了请求编号，可以[查提交回执](/zh/docs/cli/commands/receipt)。刚提交就断线时，暂时查不到回执仍可能是请求在处理中。

## 显示已完成，为什么没有文件？ {#files}

按 `o` 先看 Loom 的说明。Hello Loom 只返回文字。Meeting Notes 可能因为原文不合适或复核未通过而给出解释。若已有文件记录却打不开，参阅[查找文件](/zh/docs/guide/results#missing)。

## 更新后提示版本不兼容怎么办？ {#version}

用新版 CLI 执行 `intloom kernel status` 和 `intloom kernel upgrade --plan`，核对服务和升级计划。用 `intloom kernel upgrade --wait` 等待活动任务结束。若客户端比服务旧，请更新客户端。不要让旧版本打开已经升级的数据目录。

如果提示使用 `intloom loom upgrade`，请先核对包名和来源，再执行提示中的命令。例如，`intloom loom upgrade @intloom/hello-loom` 可以更新已识别的旧安装，不会启动任务。升级后用 `intloom loom info @intloom/hello-loom` 检查。其他错误请先核对作者的兼容性说明，必要时把删去敏感信息后的提示发给作者。

## 可以用桌面应用吗？ {#desktop}

[Intloom Studio](/zh/docs/intloom/tools#studio) 仍在开发中。现在可以从[交互式工作台](/zh/docs/cli/workspace/start)开始，通过键盘使用各项功能。
