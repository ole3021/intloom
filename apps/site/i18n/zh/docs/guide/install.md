# 安装和更新 Intloom {#install}

在 macOS 或 Linux 上安装 Intloom CLI 后，你可以在终端里使用交互式工作台，也可以直接输入命令。

## 准备 Node.js {#node}

Intloom CLI 需要 Node.js 26.4.0 或更高版本。打开终端，依次检查 Node.js 和随它提供的安装工具 npm：

```sh
node --version
npm --version
```

如果尚未安装，请从 [Node.js 官网](https://nodejs.org/en/download)选择适合你电脑的安装方式和符合要求的版本。安装完成后重新打开终端，再检查一次。

## 安装并检查版本 {#cli}

如果你刚用 `npx intloom run @intloom/hello-loom` 试过 Hello Loom，请保留提交回执里的 Run ID。在本机安装一次 CLI，后续就可以直接使用 `intloom`：

```sh
npm install -g intloom
intloom --version
```

使用 Bun 时，把第一条换成 `bun add -g intloom` 即可。请保留 Node.js 和 npm：CLI 在 Node.js 上运行，本地服务用 npm 管理 Loom。检查 `intloom --version` 是否显示已安装的版本。

如果保留了试跑的任务编号，用它替换 `intloom state RUN_ID` 或 `intloom result RUN_ID` 中的 `RUN_ID`，就能查看原任务的进度或结果。如果试跑时指定了 `--data-dir`，后续命令要沿用同一目录。

全局只需安装一个 CLI。项目脚本使用的 `@intloom/cli` 也提供 `intloom` 命令。如果 npm 报 `EEXIST`，先用 `command -v intloom` 和 `npm ls -g --depth=0` 确认命令来源。若之前单独全局安装了 `@intloom/cli`，等活动任务结束，执行 `intloom kernel stop`，然后在原安装前缀下执行 `npm uninstall -g @intloom/cli`，再安装 `intloom`。保留项目内的开发依赖。

如果 npm 提示权限不足，请使用当前账号可写的目录。首次安装 CLI 时，可先在当前终端执行 `export npm_config_prefix="$HOME/.local"` 和 `export PATH="$npm_config_prefix/bin:$PATH"`，再安装。如果服务已在运行，请先[核对服务使用的目录](/zh/docs/cli/commands/kernel#modules)。

安装 Intloom 后，还需要[选择并安装 Loom](/zh/docs/guide/find-looms)。如果已按[快速开始](/zh/docs/guide/quick-start)安装过，就可以直接输入 `intloom`。

## 从旧版本更新 {#update}

更新前，先查看目标版本的说明，确认你常用的 Loom 可以继续使用。使用旧版本的 Intloom 检查还有哪些任务在运行：

```sh
intloom runs --active
```

如需备份，请等活动任务结束，退出工作台，执行 `intloom kernel stop`，再复制[本地数据目录](/zh/docs/guide/security#where)和另行保存的文件。按上方安装命令更新 CLI。用新版 CLI 查看计划，等待安全切换：

```sh
intloom kernel upgrade --plan
intloom kernel upgrade --wait
```

空闲的 Kernel 可以自动切换。若正在运行的服务是 `0.6.x`，用旧 CLI 先处理待答问题。确认终止会取消全部活动任务。新版服务可以暂停 Workflow，之后重试未完成的步骤。确认前请[查看具体影响](/zh/docs/cli/commands/kernel#upgrade)。

更新 Intloom 和更新某个 Loom 是两件事。如果出现版本不兼容的提示，先查看[常见问题](/zh/docs/guide/faq#version)。
