# 管理本地服务：kernel {#kernel}

`kernel` 管理当前数据目录对应的本地服务。工作台和多数任务命令会按需连接或启动它。只想确认服务有没有运行，可以用 `status`。

## 检查和启动 {#start}

```sh
intloom kernel status --json
intloom kernel start --json
```

`status` 只探测服务，`result.status` 为 `ready`、`stopping` 或 `stopped`。`start` 会启动或复用服务。核对 `instanceId`、`kernelVersion`、`runtimeId` 和 `dataDir`，尤其是开了多个终端时。所有子命令都可以用 `--data-dir DIR` 选择目录。同一个目录只能有一个服务调度任务。

## 升级运行中的服务 {#upgrade}

切换前，用新版 CLI 查看当前 Kernel 的升级计划：

```sh
intloom kernel upgrade --plan --json
```

`result.status` 为 `stopped`、`current` 或 `upgrade-available`。有可用升级时，查看 `result.plan.runs` 和 `result.plan.busy`。查看计划不会改变服务。服务空闲时，需要新版 Kernel 的命令可以自动完成切换。

- `intloom kernel upgrade --wait` 等待任务结束，期间服务仍可使用。用兼容的客户端处理待答问题。
- `intloom kernel upgrade --confirm` 同意执行计划中列出的操作。`pause` 暂停 Workflow 的当前尝试，`terminate` 取消独立的 Code 和 Agent 任务，`wait` 等待正在收尾的工作结束。`0.6.x` 的 Kernel 无法暂停，确认后会终止**所有活动任务**，包括 Workflow。

重试未提交的步骤可能再次写入文件、修改 Store、产生模型费用或发送外部请求。不能安全重复执行时，建议等待。若影响范围变化或服务正忙，请重新查看计划。需要决定时，未提供确认的脚本会收到 `kernel-upgrade-required`。

新服务只尝试自动恢复本次升级暂停的 Workflow。有升级报告时，核对 `result.upgrade.resumed` 和 `result.upgrade.paused`。缺少环境变量时用 `intloom resume RUN_ID --env NAME` 补齐。用户主动暂停的任务和独立提问步骤中尚未回答的问题会保留。

## 停止和重启 {#stop}

先检查正在处理的任务，再根据目的选择停止或重启：

```sh
intloom runs --active
intloom kernel stop
intloom kernel restart
```

有活动任务或正在提交的请求时，普通停止或重启会返回 `confirmation-required`，退出码为 `1`。`--force` 表示同意取消这个实例上**全部正在执行的任务**，尚未受理的请求也可能被拒绝。已暂停的 Workflow 和等待独立问题回答的 Workflow 可以保留到下次启动。要取消一项任务，请用 [cancel](/zh/docs/cli/commands/cancel-resume#cancel)。

备份数据时只需停止服务。确认已停止后再复制整个数据目录。重启不会自动重试失败的步骤。

## 更换全局模块目录 {#modules}

Intloom 在数据目录中管理独立版本。为了导入已有安装或补充项目依赖，服务启动时通常通过 `npm root -g` 查找全局包。可以这样核对位置：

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

安装时报 `EACCES`、`EPERM` 或 `EROFS`，先检查提示中 `packages/` 目录和 npm 缓存的写入权限：

```sh
npm config get cache
```

更换 npm 全局目录可能改变可供导入的包。使用相同的 Intloom 数据目录时，受管版本和已导入的数据仍然可用。

## 连接问题 {#errors}

任务操作使用协议 `0.16`。独立的控制协议 `1` 负责升级。旧客户端无法自动降级新版 Kernel。遇到协议版本不匹配的提示，请按[版本切换说明](/zh/docs/guide/faq#version)处理。要更新单个 Loom，使用 [loom upgrade](/zh/docs/cli/commands/loom#upgrade)。

出现 `SQLITE_BUSY` 时，查看 JSON 中的 `error.details.stage`：`discovery` 是查找服务，`startup` 是启动，`operation` 和 `store` 分别涉及运行操作和数据存储。先核对原任务，再决定是否重试。

服务只在本机监听，没有额外的登录验证。请在可信环境中使用，见[本地数据与安全](/zh/docs/guide/security)。
