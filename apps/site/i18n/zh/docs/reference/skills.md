# Skills：目录格式与加载规则 {#skills}

Agent 通过 `skills` 选择一个或多个包内目录。每个目录采用 [Agent Skills 格式](https://agentskills.io/specification)，必须包含名为 `SKILL.md` 的普通文件，文件名大小写要完全一致。

```ts
import { agent } from "@intloom/loom-sdk";

export default agent({
  instructions: "Extract decisions and actions from the meeting.",
  skills: ["./skills/meeting-minutes"],
});
```

使用这个入口时，请按[开发指南](/zh/docs/develop/skills#write)创建 `skills/meeting-minutes/SKILL.md`。即使 Agent 模块放在子目录中，路径仍从 Loom 根目录算起。

## SKILL.md 元数据 {#metadata}

文件第一行写 `---`，接着写 YAML，再以单独一行 `---` 结束。之后是指令正文。元数据接受以下字段：

| 字段 | 约束 |
| --- | --- |
| `name` | 必填，1–64 个字符，与目录名一致。使用小写字母和数字，中间可以用单个连字符分隔 |
| `description` | 必填，去掉首尾空白后为 1–1024 个字符 |
| `license?` | 字符串 |
| `compatibility?` | 1–500 个字符的字符串 |
| `metadata?` | 键和值都是字符串的映射 |
| `allowed-tools?` | 字符串，不能据此获得执行权限 |

未知元数据字段、同一 Agent 中的重复名称、符号链接和包外路径都会被拒绝。不同 Agent 可以引用同一目录。

## 构建与运行 {#loading}

Compiler 收录选中的目录和符合要求的内容，包括 `references/`、`assets/` 等。普通[资源限制](/zh/docs/reference/loom-yaml#resources)同样适用。Kernel 按声明顺序读取各份正文，去掉元数据，追加到 Agent 指令之后。

其他文件不会自动发送给模型，Skill 中的脚本也不会自动执行。可以用 [Code 工具](/zh/docs/reference/tools)按需选择和读取打包的资料。供编程助手使用的 [Loom Authoring Skill](/zh/docs/develop/with-ai#downloads) 用在开发阶段，无需随 Loom 分发。
