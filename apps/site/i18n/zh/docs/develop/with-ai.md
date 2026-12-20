# 使用 AI 辅助开发 Loom {#with-ai}

可以请编程助手根据你的工作方法编写 Loom。先告诉它什么结果才算合格，再提供和当前版本相符的作者资料，帮助它选择接口、编写代码和验证结果。

## 选一种资料交给助手 {#downloads}

两种资料都用英文编写，来自同一套[作者规范](/zh/docs/loom-authoring/README)和[实现状态](/zh/docs/loom-authoring/references/status)。选一种即可。

- <a href="/loom-authoring.md" download="loom-authoring.md">下载单文件 loom-authoring.md</a>。适合可以上传文件或读取项目资料的助手。附上文件，要求它先阅读实现状态，再查与任务有关的章节。
- <a href="/loom-authoring.tar.gz" download="loom-authoring.tar.gz">下载 Loom Authoring Skill</a>。适合支持 Agent Skills 的编程工具。解压后保留整个 `loom-authoring/` 目录，包括 `SKILL.md` 和同级的 `references/`，按工具说明放入其技能目录。

这份 Skill 用来指导开发工作。运行 Loom 时提供给模型的业务知识另见 [Agent Skills](/zh/docs/develop/skills)。

## 把专业判断说清楚 {#request}

以会议纪要为例，可以这样交代任务：

> 我需要把一份会议原文整理成纪要。输入可以是粘贴的文字，也可以是一个 UTF-8 文件。把已决定的事项、负责人和期限写清楚。讨论中的日期只能写为建议。先做一次独立复核，最多修订一次，仍有问题就列出原因，暂不保存正式文件。
>
> 请先阅读 Loom Authoring 资料，检查本机工具版本。列出输入、判断标准和交付内容，再用本机 Intloom 支持的接口实现。测试只用虚构材料和模拟回复。不要连接真实模型、发布或修改账号。

再提供一段有争议的原文和你期望的判断。比如「陈周三前回复，收到回复再定交稿时间」，不应写成「周三交稿」。这种具体要求能直接变成测试。

## 怎样检查助手交回的项目？ {#verify}

1. 查看 `README.md`，确认它说清楚了使用者需要准备什么、何时能拿到文件。
2. 核对 `loom.yaml`、依赖和第三方代码。检查和构建也会执行模块顶层代码。
3. 要求助手列明实际执行的命令、输入、结果和未验证的项目。检查通过、模拟运行、实际模型效果和独立安装分别核对。
4. 对照[测试方法](/zh/docs/develop/testing)，特别检查空材料、复核未通过、文件重名和取消后的行为。

如果当前版本缺少某个接口，先调整设计或明确保留的限制。不要让助手用跳过类型检查、复制框架内部代码或运行旧构建的方式掩盖问题。
