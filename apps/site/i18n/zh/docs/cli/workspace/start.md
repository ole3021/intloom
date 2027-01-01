# 打开交互式工作台 {#workspace}

在终端里输入 `intloom`，就会进入工作台。默认打开的是「运行列表」，可以从这里开始新任务，也可以回到之前的任务。

## 第一次打开时看哪里？ {#layout}

中间的列表显示任务名称和状态。上下移动时，预览会随之变化，显示问题、当前步骤或结果摘要。终端较宽时预览在右边，较窄时在列表下方。底部列出当前能用的快捷键。

列表为空时，按 `Enter` [选择 Loom](/zh/docs/cli/workspace/looms)。在列表中也可以随时按 `n` 浏览 Loom。已经有任务时，用 `↑`、`↓` 选中一条，按 `Enter` 看详情。

## 直接打开指定内容 {#target}

下面每一行都是一种独立的打开方式。示例中的 Loom 需要已经安装，路径和 `RUN_ID` 请替换成自己的。

```sh
intloom
intloom @intloom/hello-loom
intloom ./my-greeting/dist
intloom ./my-project
intloom RUN_ID
intloom --data-dir ./local-data
```

依次打开运行列表、已安装的 Loom、本地构建、已有项目、某次任务的详情，或使用另一个数据目录。打开 Loom 本身不会安装或启动它。

如果当前目录里有与包名相同的路径，工作台会优先打开该路径。要打开已安装的版本，可以在运行列表按 `n`，从[「浏览 Loom」中选择](/zh/docs/cli/workspace/looms#find)。

也可以写成 `intloom open TARGET`。例如，`intloom runs` 会列出最近的任务，`intloom open ./runs` 则会打开 `runs` 文件夹里的项目。用 `intloom open --help` 查看支持的写法。

## 界面语言与退出 {#language}

默认根据电脑时区选择语言。上海或乌鲁木齐时区使用简体中文，其他时区使用英文。以下命令可以为这一次打开的工作台指定语言：

```sh
INTLOOM_CLI_LANG=zh-CN intloom
INTLOOM_CLI_LANG=en intloom
```

这只影响界面文字。Loom 返回的内容可能使用另一种语言。按 `Ctrl+C` 关闭工作台，已经提交的任务继续由本地服务管理。本次会话中未提交的草稿会丢失。

如果只看到帮助，请在可直接输入和显示文字的终端里重新打开。下一篇介绍[导航与切换](/zh/docs/cli/workspace/navigation)。
