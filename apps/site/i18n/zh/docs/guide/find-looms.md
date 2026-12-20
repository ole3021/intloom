# 查找和安装 Loom {#find-looms}

在 [Loom 目录](/zh/looms)中可以了解官网收录的 Loom。要查看你电脑上已经安装的 Loom，请打开 Intloom 工作台，按 `n`。

## 选择适合的 Loom {#choose}

打开目录中的介绍，先对照三件事：手上的材料能不能用，是否需要 AI 模型，最终成果是否满足你的要求。

例如，[Meeting Notes](/zh/examples/meeting-notes/README) 接受会议文字记录，通过复核后提供会议要点和纪要文件。如果你手上只有一段录音，需要先把它转成文字。

同名的 Loom 可能来自不同的人。请核对作者提供的完整名称、版本和使用说明。只有在信任来源，也清楚它可能访问的资料和服务时，再安装和运行。

## 安装 Meeting Notes {#install}

确认已[安装 Intloom](/zh/docs/guide/install) 后，在终端运行：

```sh
npm install -g @intloom/meeting-notes
intloom loom list
```

找到 `@intloom/meeting-notes`，确认它可以使用。若列表中没有这个包，请在本地服务运行时执行 `intloom kernel status --json`，对照 `result.globalModulesDir` 和 `npm root -g` 显示的目录。如果没看到这项设置，或两处路径不同，请[检查服务在哪个目录查找 Loom](/zh/docs/cli/commands/kernel#modules)。

打开工作台，按 `n`，输入 `Meeting Notes` 搜索。按 `↓` 进入列表，选中 Meeting Notes，按 `Tab` 查看详情。准备使用时，按 `Enter` 打开启动表单，再[配置模型](/zh/docs/guide/models)。

## 使用别人发来的 Loom {#shared}

收到安装说明时，先核对名称和版本。如果收到的是可以直接运行的文件夹，请向对方确认还需要安装哪些内容。例如，文件夹就在当前位置，名字是 `meeting-notes`：

```sh
intloom ./meeting-notes
```

打开只会显示这个 Loom 的信息。一个本地文件夹不会因此出现在已安装列表中。若收到的是开发中的源文件，请对方提供可用的版本或[构建说明](/zh/docs/develop/distribution)。

## 什么时候会更换版本？ {#updates}

工作台会使用你已安装的版本。如果 `intloom help loom` 列出了 `upgrade`，可以用下面的命令更新全局安装的 Meeting Notes 并检查使用要求，无需启动任务：

```sh
intloom loom upgrade @intloom/meeting-notes
intloom loom info @intloom/meeting-notes
```

[升级命令](/zh/docs/cli/commands/loom#upgrade)只在 npm 的 `latest` 指向更高版本时安装。再次运行前，请检查更新后的使用要求。如果帮助中只列出 `list` 和 `info`，请[更新 CLI](/zh/docs/guide/install#update) 或按作者的安装说明更新。

用 [run](/zh/docs/cli/commands/run#target) 指定确切版本也可能更换已安装的版本，包括换回旧版。
