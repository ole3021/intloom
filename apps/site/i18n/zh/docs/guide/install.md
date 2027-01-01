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

安装前，用 `type -a int intloom` 检查已有的程序或 Shell 别名。如果其中一个名称已被其他工具占用，请保留原命令，另选安装目录或使用 `npx intloom`。

```sh
npm install -g intloom
intloom --version
int --version
```

使用 Bun 时，把第一条换成 `bun add -g intloom` 即可。请保留 Node.js 和 npm：CLI 在 Node.js 上运行，本地服务用 npm 管理 Loom。

`intloom` 包同时安装标准命令 `intloom` 和快捷命令 `int`。两者应显示相同版本。打开工作台或执行命令时可以互换使用，例如 `int runs` 和 `intloom runs` 共用同一个内核、配置、运行历史和数据目录。脚本中使用 `intloom`，临时调用使用 `npx intloom`。npm 上名为 `int` 的包属于其他项目。

如果安装时报 `EEXIST`，请再次执行 `type -a int intloom`。在已存在 `int` 文件或符号链接的测试中，npm 11.20 保持两个名称的原状；Bun 1.4.4 保留了 `int`，但报错前已经创建了 `intloom` 链接。重试前请核对两个命令的来源，避免强制覆盖。

用 `npx intloom run @intloom/hello-loom` 试用时，问候语会直接显示在终端中。以后可以用 `intloom runs` 找回这次任务。如果指定了 `--data-dir`，请继续使用同一目录。

全局只需安装一个 CLI。项目脚本使用的 `@intloom/cli` 也提供 `intloom` 命令。如果 npm 报 `EEXIST`，先用 `command -v intloom` 和 `npm ls -g --depth=0` 确认命令来源。若之前单独全局安装了 `@intloom/cli`，等活动任务结束，执行 `intloom kernel stop`，然后在原安装前缀下执行 `npm uninstall -g @intloom/cli`，再安装 `intloom`。保留项目内的开发依赖。

如果 npm 提示权限不足，请使用当前账号可写的目录。首次安装 CLI 时，可先在当前终端执行 `export npm_config_prefix="$HOME/.local"` 和 `export PATH="$npm_config_prefix/bin:$PATH"`，再安装。如果服务已在运行，请先[核对服务使用的目录](/zh/docs/cli/commands/kernel#modules)。

安装 Intloom 后，还需要[选择并安装 Loom](/zh/docs/guide/find-looms)。如果已按[快速开始](/zh/docs/guide/quick-start)安装过，就可以直接输入 `intloom`。

## 从旧版本更新 {#update}

更新前，先查看目标版本的说明，确认你常用的 Loom 可以继续使用。使用旧版本的 Intloom 检查还有哪些任务在运行：

```sh
intloom runs --active
```

从 CLI 0.8.4、0.9.0 或 0.9.1 升到 0.9.2 时，可以沿用数据目录和模型设置。如果还在用为 0.8 编写的脚本，请先核对[脚本变化](/zh/docs/cli/commands/scripts)。

**从 0.8 以前的 Kernel 升级时**，用原版 CLI 完成旧任务，退出工作台，执行 `intloom kernel stop`，备份完整的[本地数据目录](/zh/docs/guide/security#where)和另行保存的文件。保留旧目录，以便用对应版本访问原有数据。安装新版 CLI 后，每条命令都指定新的 `--data-dir DIR`，重新配置所需模型，使用按 `0.8` 协议构建的 Loom。Kernel 拒绝不兼容的服务和数据库，不会自动导入旧任务、设置或 Store。

在兼容版本之间更新时，先备份数据，再按上方命令安装新版 CLI，查看计划并等待安全切换：

```sh
intloom kernel upgrade --plan
intloom kernel upgrade --wait
```

更新 Intloom 和更新某个 Loom 是两件事。如果出现版本不兼容的提示，先查看[常见问题](/zh/docs/guide/faq#version)。
