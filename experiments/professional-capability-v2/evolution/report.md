# 受控版本升级与模型配置切换验证

2026-12-10（Asia/Shanghai）。三个 A 代表包均由冻结的 1.0.0 源包复制为 1.0.1，在新 consumer 中先安装 1.0.0，再以相同 package identity 实际升级为 1.0.1。升级后 Original、Skill、Loom 的真实模型 smoke 均通过，匹配的 Codex 会话元数据均确认 `gpt-6.2-sol` / `xhigh`。

这证明此次版本安装和模型配置切换可运行。没有验证新增专业规则的效果，也没有比较模型专业质量或测量维护收益。

## 变更与接口

唯一专业逻辑变更是在 integrator prompt 既有任务后增加：`Include explicit minimal public API examples and document null handling.`。这是既有 query-engine 合同内的质量细化。三包共享 Harness 的修改前后 hash 一致对应；每包专业代码仅替换 1 行。其余变更为 package version 替换 1 行、README +5/-1 行；每包总计 3 个文件 +7/-3 行。未修改冻结源包、冻结归档、正式 consumer、主 Harness 或框架。

三包 identity 保持不变；Original 和 Skill 的 Node 入口 hash、help 文本保持不变。Loom 的 `src/main.js`、`src/adapter.js` hash、输入字段及默认行为保持不变；5 个输入校验样例及 3 个输出校验样例在升级前后结果一致，author 源 schema 文件未变。Original/Skill 没有 Loom 式的公开 typed schema，因此它们的接口证据是入口字节和 help 保持，不应声称它们通过了不存在的 schema 审查。详细 before/after 见 [build-upgrade-results.json](build-upgrade-results.json)。

## 真实安装与构建

新 consumer 位于 `evolution/consumer`，使用复制的基线归档以及 4 个框架归档，通过 `npm install --ignore-scripts --no-audit --no-fund` 安装。首次安装 158 packages 实测 4,886 ms；随后升级同名 3 个包实测 224 ms。两项都是三包及其共同依赖树的合计时间，不能拆成每组独立安装时间，也不是冷缓存或陌生消费者完成时间。

Loom 通过该 consumer 安装的 CLI 执行 check（1,306 ms）、build（623 ms），再打包 `dist`。Original/Skill 直接 npm pack。该开发源目录为构建而链接新 consumer 的 node_modules；发布归档以及安装出的能力包无 symlink。安装出的 32 个文件逐一等于新归档字节，全部 realpath 留在本包内，未发现绝对作者 checkout 路径。框架 staged/unstaged diff 均为空；原 3 个冻结基线归档 SHA 未变。[归档与安装验证](upgraded-archive-verification.json)。

新 consumer 有自己的完整 npm 依赖树，但目录仍在同一作者 checkout 下，且使用同一主机 Codex 可执行文件和已登录 subscription；此处的独立性是安装与包源码隔离，不能当作跨机器、容器隔离或陌生用户验证。

| 包 | 归档 bytes / 文件数 | pack ms | 真实 smoke ms | input / cached input / output tokens | 结果 |
|---|---:|---:|---:|---:|---|
| Original | 15,292 / 8 | 277 | 16,458 | 47,613 / 37,120 / 242 | 通过 |
| Skill | 16,296 / 10 | 140 | 13,266 | 47,596 / 37,120 / 230 | 通过 |
| Loom | 18,447 / 14 | 159 | 19,181 | 71,992 / 61,312 / 333 | 通过 |

所有时间都是本机单次测量。没有单独记录人工或 Agent 开发用时，不能以构建/打包时间代替开发或维护成本。

SHA-256：

- `original`：`ccfa8515f4481c7903a4db2b8ed6c97f1c2e37c1cecce81bdf9b27e49aa36591`；[归档](archives/professional-v2-parallel-agent-engineering-original-1.0.1.tgz)。
- `skill`：`b5e92229a5a930ac37ed4f597fc84451bf9a7e248b6bf0251b92d3dfda52410b`；[归档](archives/professional-v2-parallel-agent-engineering-skill-1.0.1.tgz)。
- `loom`：`a527b7ece7ae50d9c9087ad7578c8c5a9a88ce367547221aac90cb7c6b7be3bc`；[归档](archives/professional-v2-parallel-agent-engineering-loom-1.0.1.tgz)。

## 模型切换与执行证据

先运行一个独立可用性 probe，随后串行运行 3 个升级包 smoke，避免抢占正式 suite。全部使用既有 `codex exec` / ChatGPT subscription 路径，没有新增付费 API 集成或读取凭据。入口输入显式指定 `model=gpt-6.2-sol`、`effort=xhigh`；包内公开默认值仍为 `gpt-6.2-astra`，未为了切换而修改接口。

观察值来自准确匹配 threadId 的 Codex session `turn_context` 字段，仅提取 model/effort/approval/sandbox 元数据，不读取账户文件。4 个会话均观测 sol/xhigh。确切 provider snapshot revision 不可见，记为 null。真实模型产生 marker 后，外部脚本再用 Node strict deep equality 验证 `{"ready":true}`，没有以模型自报成功代替验证。

- 可用性 probe：1 个完成 session、14,578 ms，输入 47,595、缓存输入 37,120、输出 225 tokens。
- 升级包 smokes：3 个完成 session、3 个完成 turn；输入合计 167,201、缓存输入 135,552、输出 805 tokens。
- 包含可用性 probe：4 个完成 session、4 个完成 turn；输入合计 214,796、缓存输入 172,672、输出 1,030 tokens。
- 所有日志报告 cache-write 与 reasoning-output tokens 均为 0。底层模型 request 数及 billed cost 不可见，均为 null。缓存 tokens 已包含在 input 口径中，不能再加一次；这些 smoke token 不代表完整工程成本。

Loom 使用新 consumer 中 Kernel 的 public dist，经既有实验 driver 启动。Run `c47783f1-c68a-4368-a062-ed1923aa8cf9` 技术状态 completed，1 个 Code EXE，所有进程已结束。driver 显式转发 HOME 是本次配置选择；另一个消费者已证实本机 README CLI 不带任何 --env 也能成功，不能将 HOME 转发宣称为必要条件。

## 已保留的失败与证据边界

第一次 build-upgrade 测量脚本在成功安装 1.0.0 后，内联 schema reader 多写了一个右括号，导致采样失败；当时尚未发起模型调用。修复仅发生在 evolution helper，随后用已保留的首次 install 日志继续，没有用重跑时间覆盖首次安装。两次 stdout/stderr 均保留。

smoke 分支只运行 marker 任务，不调用 integrator；因此新增规则已打包的事实成立，规则质量效果仍未验证。没有执行完整 A 任务，也没有执行 B/C 升级任务。结果不支持“更换模型质量更好”“Loom 比 Skill 更易维护”或“专业能力升级成本普遍更低”。三种形式这次都能在公共调用方式保持不变时更新内部规则并切换模型配置。

机器证据入口：[summary.json](summary.json)、[model-smoke-results.json](model-smoke-results.json)、[model-probe/observed-configuration.json](model-probe/observed-configuration.json)。构建与运行脚本分别为 [build-upgrade.mjs](build-upgrade.mjs)、[run-model-smokes.mjs](run-model-smokes.mjs)，后者会触发真实模型，不应为查看证据而重跑。
