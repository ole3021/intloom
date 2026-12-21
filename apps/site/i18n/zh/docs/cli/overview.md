# 认识 Intloom CLI {#cli}

Intloom CLI 是在终端中使用 Intloom 的工具。你可以打开工作台，通过键盘选择各项功能，也可以直接输入命令。两种方式共用同一台电脑、同一数据目录下的任务、模型设置和记录。

## 从交互式工作台开始 {#workspace}

如果还没有安装，请先阅读[快速开始](/zh/docs/guide/quick-start)。安装后，打开终端，输入：

```sh
intloom
```

工作台首先显示运行列表。按 `n` 浏览 Loom，按空格键查找功能，按 `Esc` 返回。查看[工作台概览](/zh/docs/cli/workspace/start)和[导航与切换](/zh/docs/cli/workspace/navigation)，了解怎样在列表、表单和详情之间移动。

## 什么时候直接用命令？ {#commands}

想快速查看最近的任务，可以在终端输入：

```sh
intloom runs
```

你也可以用命令启动任务，再到工作台里查看结果。要在脚本中使用 Intloom，请先阅读[命令的基本用法](/zh/docs/cli/commands/basics)和[脚本与 JSON 输出](/zh/docs/cli/commands/scripts)。

## 按任务查找 {#tasks}

| 想做什么 | 从哪里开始 |
| --- | --- |
| 第一次运行 Loom | [填写启动表单](/zh/docs/cli/workspace/setup) |
| 在已有目录中使用 Loom | [初始化项目并添加 Loom](/zh/docs/reference/intloom-json#init) |
| 更换模型或账号 | [配置模型](/zh/docs/cli/workspace/models)或[管理连接](/zh/docs/cli/workspace/providers) |
| 找到刚才的任务，查看进度 | [用 `runs` 查编号](/zh/docs/cli/commands/state#runs)，再[用 `state` 看进度](/zh/docs/cli/commands/state#snapshot) |
| 提交时断线，确认任务是否已受理 | [用 `receipt` 按请求编号查回执](/zh/docs/cli/commands/receipt) |
| 任务已完成，想知道为什么没有文件 | [用 `result` 看说明和文件回执](/zh/docs/cli/commands/result#ready) |
| 从失败的步骤继续 | [检查能否用 `resume` 续跑](/zh/docs/cli/commands/cancel-resume#resume) |

## 开发自己的 Loom {#development}

用 `intloom dev` [创建源码包](/zh/docs/cli/dev/init)、[检查](/zh/docs/cli/dev/check)和[构建](/zh/docs/cli/dev/build)，然后[运行本地构建](/zh/docs/cli/dev/run)。具体的开发方法见 [Loom 开发指南](/zh/docs/develop/setup)。
