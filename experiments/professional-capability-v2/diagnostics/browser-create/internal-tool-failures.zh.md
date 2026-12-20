# 内部浏览器工具失败与父层截图：独立分类

2026-12-11。此报告只读检查指定 Original/Skill 首轮 C 的 Evaluator/Correction 命令事件、stderr 和当前执行器。未运行新模型、复现原生崩溃、改动用户浏览器配置或降低沙箱。

此前的异步保存定因仅适用于**父层 Brave 截图检查**。它不能解释这里的 Python、JXA、WebKit 与内部 Brave 崩溃。

## 已核实的事实

| 证据 | 直接支持的结论 | 不能据此断言 |
| --- | --- | --- |
| Original 指定日志中 11 个 completed commands 返回 134，其中 Python ctypes 7 个、JXA 4 个 | 确有原生进程 abort，并发生了重复尝试 | 不能一律归因于产品或 Codex 沙箱 |
| Skill evaluator-0-1 中 JXA 返回 134；Node 启动 Brave 的子进程输出 `Exit: null SIGABRT`，外层命令反而返回 0 | 既有 WebKit 桥接崩溃，也有内部 Brave 实际 abort；外层退出码不能代表浏览器成功 | “Brave 在整个实验都没有崩溃”不成立；仅父层受管 Brave 已证明可用 |
| JXA 异常包含 `-[NSNull length]` 和自定义 NSURLProtocol 的 `canInitWithRequest:` 抽象方法异常 | 至少部分临时桥接代码存在参数/方法实现问题 | 这些明确异常不能被统一改写成沙箱拒绝 |
| Python faulthandler 指向 ctypes 原生 `call`/`msg`、创建 NSApplication 或 WebView，输出 `Fatal Python error: Aborted` | 重复失败发生在原生桥接初始化/调用阶段 | 当前日志不足以区分 ABI/桥接错误、AppKit 初始化要求或具体沙箱限制 |
| WKWebView 报 launchservices sandbox extension 创建失败、XPC connection invalid、content process terminated | 当前嵌套宿主与原生 GUI/多进程机制存在环境兼容性迹象 | 相同日志也出现在部分可返回结果的尝试中，不是每次 134 的直接因果证明 |
| Codex stderr 有 Seatbelt filesystem deny，路径为 unknown | workspace-write 隔离确实产生了拒绝记录 | 无对应具体路径/系统调用，不能把每个 abort 与它精确绑定 |
| 一个 Original evaluator 的 codex_apps MCP 启动超时 | 至少该会话存在工具服务启动缺口 | 不能推断所有会话均无任何 MCP 或浏览器工具 |

上述计数限定于 [internal-tool-failures-v2.json](internal-tool-failures-v2.json) 收集时刻与所列文件，不是全部角色、全部工具失败的最终统计。原始第一版抽取 [internal-tool-failures.json](internal-tool-failures.json) 也保留；第二版补入了外层 exit 0 但子浏览器 SIGABRT 的情况。[internal-environment-evidence.json](internal-environment-evidence.json) 保存对应 stderr 行号。

关键定位：Original evaluator-1-1.jsonl 的 50/52/54 行为 Python 134，56 行为 NSURLProtocol JXA 异常；evaluator-2-1.jsonl 的 44/48/51/54 行为 Python 134。Skill evaluator-0-1.jsonl 的 57 行发现 Brave 路径，63 行尝试 Node 启动 Brave 并得到 SIGABRT，69 行为 JXA NSNull 异常。这些是诊断，不是产品分数。

## 工具发现与执行边界

`harness/agent.mjs` 实际启动参数固定为 `codex exec --ignore-user-config --sandbox workspace-write -c approval_policy="never"`。当前 CLI 帮助确认 ignore-user-config 不加载用户 config.toml；这不等于关闭所有平台默认工具。已读会话事件没有观察到 mcp_tool_call，但“没有调用”也不能证明“绝对不可用”。

父包确实声明 playwright-core 1.65.2，而产品 workspace 是另一个隔离项目。Skill 的模块探针实际输出 playwright-core unavailable；包依赖不会自动成为产品目录可解析依赖。Original 起初只探测 Chrome/Chromium/Firefox/Safari 等路径，遗漏 Brave；Skill 后续已经找到并尝试 Brave，因此不能仅靠补充浏览器路径解释全部失败。

父层 `main.mjs` 早已在生成/修正后调用 Node+Playwright+Brave capture，并把截图与观测传给 Evaluator；当前角色提示没有清楚说明这是受支持的浏览器路径，也没有给嵌套会话提供一个受管交互入口。模型因而自行拼装 Python/JXA/Objective-C 浏览器。单纯把语言从 Python 换成 Node 不足以解决：Skill 已有 Node+Brave 子进程 abort 的反例。

官方文档将 shell sandbox 与浏览器/MCP 能力列为不同控制面，默认 workspace-write 的命令网络关闭。它支持边界区分，不证明本次具体 abort 原因。见 [Agent approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security)。本诊断没有建议改变这些设置。

## 已授权的最小修订

本轮采用父协调者明确选定的更小变更：继续使用**已经存在的父层受管 capture**，不用任意代码 browser RPC，不给内部 shell 提权，不加 bypass 参数，不关闭防护，也不开放用户 profile。

三个 C 封装均从各自冻结 tgz 生成独立 1.0.1：

1. 在共同 invoke 路径追加完全相同环境说明：父 Node+Brave 提供截图；内部用 Node 做本地软件测试；不再在嵌套沙箱反复启动 Python ctypes/JXA/WebKit/额外浏览器；如实报告未验证交互。
2. 父 capture 副本修正 MIME 和异步保存后的 5s 有界业务等待。这个测量缺陷与本报告的原生崩溃分别记录。
3. 原角色、原任务、原评分标准、专业核心逻辑与 agent sandbox 参数不变。使用新归档、新消费者、新批次保留因果边界。

见 [修订清单](../../execution/amendments/browser-host-2026-12-11/package-revision/README.md)。1.0.1 安装版 capture 的三组确定性检查已完成，模型调用为 0。它验证父层可用路径，不宣称修复了任意内部 WebKit/Brave 启动，也不追溯替换被中止的初始样本。

如果未来需要真正的模型主导交互，再单独设计声明式浏览器请求边界：只允许指定 workspace 静态页面、公开选择器、有限动作和结果文件，由父层固定实现执行；不允许任意 shell/Node 源码、外部 URL 或任意文件路径。这是未实施的后续方案，不属于本次最小修订。

辅助 CLI 探针中，当前版本的 `codex sandbox` 没有旧式 `macos` 子命令，尝试读取该旧入口帮助返回 execvp 不存在（退出 71）。未反复重试，也没有修改配置；该诊断命令错误不计入正式模型或产品失败。
