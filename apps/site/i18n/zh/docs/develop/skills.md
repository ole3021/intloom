# 用 Skill 整理专业知识 {#skills}

当几个 Agent 需要遵循同一套判断标准时，可以把标准整理成一份 Skill。每个 Agent 保留自己的工作指令，共同引用这份材料。这样，起草和复核对「什么算作决定」就有了同一个依据。

## 写下判断方法 {#write}

Meeting Notes 的分析、写作和复核 Agent 都引用 `./skills/meeting-minutes`。如果正在设计一个更精简的版本，可以先在这个目录下创建 `SKILL.md`：

```md
---
name: meeting-minutes
description: Distinguish decisions, proposals and assigned actions in meeting notes.
---

# Meeting minutes

Keep proposals separate from confirmed decisions.
Record an owner or deadline only when the source supports it.
If Chen will confirm the date by Wednesday, Wednesday is the reply
deadline. The delivery date remains open.
```

最后这条写明了容易出错的地方。可以用同一段原文测试写作和复核：前者是否保留待定事项，后者是否能发现把答复期限写成交付日期的错误。

## 让需要的 Agent 选用它 {#select}

在 [Agent 定义](/zh/docs/develop/agent#reviewer) 中加入 `skills: ["./skills/meeting-minutes"]`。路径从包根目录算起，目录名与 `name` 一致。运行 `intloom loom build` 后检查 `dist/skills/meeting-minutes/SKILL.md`。

只有被选中定义引用的 Skill 才会按这套规则收录。Kernel 会提供正文。把资料放进 `references/` 不会让模型自动读到每个文件。

## 资料太长怎么办？ {#references}

把每次都要遵守的判断标准留在正文。偶尔才需要的细则可以放到参考文件里，由有明确用途的 [Code 工具](/zh/docs/reference/tools) 按需读取。例如，仓库中的 [Trip Planner](/zh/examples/trip-planner/README) 会根据行程节奏读取相应的建议。这是供开发者阅读的私有示例包。

Skill 不会自动执行脚本，也不能授予工具权限。字段要求和打包规则见 [Skills 参考](/zh/docs/reference/skills)。
