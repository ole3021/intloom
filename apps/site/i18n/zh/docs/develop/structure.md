# 组织 Loom 源码工程 {#structure}

一个 Loom 可以从 `main.ts` 开始。先把入口、说明和依赖放在包根目录。等某段逻辑需要独立测试、在多个步骤中复用，或由另一位作者维护时，再把它拆出来。

## 先找到入口 {#entry}

打开 [Meeting Notes 源码](https://github.com/ole3021/intloom/tree/main/examples/meeting-notes)，查看 `loom.yaml` 里的 `entry: ./main.ts`。从 `main.ts` 沿着导入关系读下去，就知道每一步在哪里实现。下面列出它的主要文件：

```text
meeting-notes/
├── package.json
├── loom.yaml
├── README.md
├── main.ts
├── schemas/input.ts
├── agents/minutes.ts
├── codes/prepare.ts
├── codes/save-minutes.ts
├── skills/meeting-minutes/SKILL.md
├── src/minutes.ts
├── samples/
└── test/
```

`samples/` 里有几种可以拿来试用的材料。例如，`action.txt` 记录了具体分工，`agenda.txt` 只有议程。对照两份材料，看看 `agents/minutes.ts` 怎样要求模型判断是否有足够的内容可以整理。

目录名方便人查找文件。实际参与运行的组件由入口和它引用的定义决定。把一个文件放进 `agents/` 并不会让它自动参与工作。

## 按修改原因安排文件 {#changes}

| 需求变化 | 先看哪里 | 同时核对什么 |
| --- | --- | --- |
| 允许一种新的输入 | `schemas/input.ts` | 工作台提示、`prepare` 和使用说明 |
| 复核时增加检查项 | `skills/meeting-minutes/SKILL.md` | `agents/minutes.ts` 中的复核指令和问题结构 |
| 修订后还需要另一种处理 | `main.ts` | 哪些输入能到达每一步、各种结束方式 |
| 修改标题或文件名规则 | `src/minutes.ts` | `codes/save-minutes.ts` 的重名处理和文件测试 |

`README.md` 面向使用者，写明适用材料、隐私要求和交付物。开发命令、测试记录和内部取舍可以留给维护者单独查阅。

## 让源码和交付内容对应 {#package}

本地实现使用 `.ts` 或 `.mts`。代码通过相对导入连接。要在运行时读取的普通模板需显式列在 [loom.yaml](/zh/docs/reference/loom-yaml#resources) 中。被 Agent 选中的 [Skill](/zh/docs/reference/skills) 会随包收录。

构建后从 `dist/` 核对交付文件。不要从源码引用这里的旧文件。有关运行依赖和类型声明见 [package.json](/zh/docs/reference/package)。
