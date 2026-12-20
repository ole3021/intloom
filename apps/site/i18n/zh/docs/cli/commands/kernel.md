# 管理本地服务：kernel {#kernel}

`kernel` 管理当前数据目录对应的本地服务。工作台和多数任务命令会按需连接或启动它。只想确认服务有没有运行，可以用 `status`。

## 检查和启动 {#start}

```sh
intloom kernel status --json
intloom kernel start --json
```

`status` 只探测服务，`result.status` 为 `ready` 或 `stopped`。`start` 会启动或复用服务。核对 `instanceId`、`kernelVersion` 和 `dataDir`，尤其是开了多个终端时。所有子命令都可以用 `--data-dir DIR` 选择目录。

## 停止和重启 {#stop}

先检查正在处理的任务，再根据目的选择停止或重启：

```sh
intloom runs --active
intloom kernel stop
intloom kernel restart
```

有活动任务或正在提交的请求时，停止或重启会返回 `confirmation-required`，退出码为 `1`。通常应等待任务结束。`--force` 表示同意取消这个实例上的**全部活动任务**，尚未受理的请求也可能被拒绝。要取消一项任务，请用 [cancel](/zh/docs/cli/commands/cancel-resume#cancel)。

备份数据时只需停止服务。确认已停止后再复制整个数据目录。重启不会自动重试失败的步骤。

## 更换全局模块目录 {#modules}

服务启动时通常通过 `npm root -g` 查找全局安装的包。如果找不到已安装的 Loom，请先核对服务使用的目录：

```sh
npm root -g
intloom kernel status --json
```

当 `result.status` 为 `ready` 时，对照 `result.globalModulesDir` 和第一条命令显示的目录。若没有这个字段，说明服务还没有设置全局目录。服务状态为 `stopped` 时也不会显示目录。

重启运行中的服务默认沿用原目录。要切换到 npm 显示的目录，请先确认所需的包就装在这里，等活动任务结束，再执行：

```sh
intloom kernel restart --global-modules-dir "$(npm root -g)"
```

服务尚未启动时，`restart` 和 `start` 使用相同的目录选择规则。

安装时报 `EACCES`、`EPERM` 或 `EROFS`，先检查服务目录和 npm 缓存的读写权限。确需切换前缀时，先用 `intloom runs --active` 检查任务，等待全部结束，再执行 `intloom kernel stop`。确认停服成功后，在当前终端执行：

```sh
export npm_config_prefix="$HOME/.local"
npm root -g
intloom kernel start
```

此设置只在当前终端生效。新目录有独立的 Loom 安装、独立 Loom 的设置和存储，可能需要重新安装 Loom。如需沿用原设置，请优先恢复原目录的访问权限。

## 连接问题 {#errors}

CLI 和 Kernel 都使用本地协议 `0.13` 时，软件包版本可以不同。遇到协议版本不匹配的提示，请按[版本切换说明](/zh/docs/guide/faq#version)处理。[loom upgrade](/zh/docs/cli/commands/loom#upgrade) 等命令还需要正在运行的服务支持相应操作。

出现 `SQLITE_BUSY` 时，查看 JSON 中的 `error.details.stage`：`discovery` 是查找服务，`startup` 是启动，`operation` 和 `store` 分别涉及运行操作和数据存储。先核对原任务，再决定是否重试。

服务只在本机监听，没有额外的登录验证。请在可信环境中使用，见[本地数据与安全](/zh/docs/guide/security)。
