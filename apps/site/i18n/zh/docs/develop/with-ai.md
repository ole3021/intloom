# 使用 AI 辅助开发 Loom {#with-ai}

`loom-develop` 是 Intloom 提供给编程 Agent 的官方技能，指导它选择入口、编写软件包、构建并核对实际运行结果。你可以直接发链接给它，也可以把技能安装到编程工具中。

## 直接发链接 {#online}

如果编程 Agent 能读取网址，可以直接发送这段话：

> 阅读 https://intloom.ai/SKILL.md 并开发一个按姓名问好的 Loom。姓名留空时使用“world”。请在本地构建并验证这两种情况，无需调用模型。

[英文入口](https://intloom.ai/SKILL.md)链接到各份参考资料。编程 Agent 应先阅读[实现状态](/zh/skills/loom-develop/references/status)，再按需读取相关页面。这样无需安装技能，运行示例需要[准备开发工具](/zh/docs/develop/setup)。

## 安装 loom-develop {#install}

在工作目录中选择一个来源即可。要从官网指定安装这份技能，运行：

```sh
npx skills add intloom.ai --skill loom-develop
```

也可以从 GitHub 安装同一份目录：

```sh
npx skills add ole3021/intloom --skill loom-develop
```

按提示选择编程工具和安装范围。也可以运行 `npx skills add ole3021/intloom`，如有提示就选 `loom-develop`。手动安装时，<a href="/skills/loom-develop.tar.gz" download="loom-develop.tar.gz">下载压缩包</a>，在工具的技能目录中新建 `loom-develop` 目录，将内容解压到其中。保持 `SKILL.md` 和 `references/` 同级。

工具加载技能后，可以直接说：

> 使用 loom-develop 开发一个按姓名问好的 Loom，分别用“Ada”和空姓名测试。

这份[开发技能](/zh/skills/loom-develop/SKILL)供编程 Agent 使用。运行 Loom 时提供给模型的指令另见 [Agent Skills](/zh/docs/develop/skills)。

## 把专业判断说清楚 {#request}

以会议纪要为例，可以这样交代任务：

> 使用 loom-develop 开发一个把会议原文整理成纪要的 Loom。输入可以是粘贴的文字，也可以是一个 UTF-8 文件。把已决定的事项、负责人和期限写清楚。讨论中的日期只能写为建议。先做一次独立复核，最多修订一次，仍有问题就列出原因，暂不保存正式文件。
>
> 请先检查本机工具版本。列出输入、判断标准和交付内容，再用本机 Intloom 支持的接口实现。测试只用虚构材料和模拟回复。不要连接真实模型、发布或修改账号。

再提供一段有争议的原文和你期望的判断。比如「陈周三前回复，收到回复再定交稿时间」，不应写成「周三交稿」。这种具体要求能直接变成测试。

## 怎样检查助手交回的项目？ {#verify}

1. 查看 `README.md`，确认它说清楚了使用者需要准备什么、何时能拿到文件。
2. 核对 `loom.yaml`、依赖和第三方代码。检查和构建也会执行模块顶层代码。
3. 要求助手列明实际执行的命令、输入、结果和未验证的项目。检查通过、模拟运行、实际模型效果和独立安装分别核对。
4. 对照[测试方法](/zh/docs/develop/testing)，特别检查空材料、复核未通过、文件重名和取消后的行为。

如果当前版本缺少某个接口，先调整设计或明确保留的限制。不要让助手用跳过类型检查、复制框架内部代码或运行旧构建的方式掩盖问题。
