# C 创建任务异常：独立浏览器诊断

2026-12-11（Asia/Shanghai）。本次只做独立诊断，新增文件全部在本目录；未修改正式产物、冻结 Harness、能力包或验收规则，未向正式生成 Agent 反馈，模型调用数为 0。

## 结论

已确认冻结 `harness/visual.mjs` 的创建检查存在异步完成等待缺口。它在 `click()` 返回后立即读取卡片数/容量，再立即 reload。两份当前产品都通过 `await navigator.locks.request(...)` 串行执行 localStorage 写入，再渲染 UI。在此 Brave 环境中，点击返回时这个操作尚未完成；立即 reload 会中断尚未落盘的保存。

这个问题能在独立最小页面复现，不依赖两份产品代码。两份隔离产品副本在等待同一预期 UI 状态后均创建成功、容量为 30h，并在刷新后保留。观察到的 0 cards/0 load/reload 0 **不能单独证明产品无法创建任务**；它证明此截图检查在异步保存边界过早取样并干预了操作。

未证明产品全部功能正确，也未作任何专业完成率或视觉质量判断。诊断对象是运行中的中间快照，不能当成最终交付物。

## 环境与隔离

- Brave 内核版本：157.0.8103.79；可执行文件为 `/Applications/Brave Browser.app/Contents/MacOS/Brave Browser`。
- Playwright Core：1.65.2，取自 `evaluation/node_modules/playwright-core`；Node.js v26.13.0。
- 所有浏览器均用 Playwright 新临时 profile/新 context，未读取或修改用户日常浏览器 profile、设置或凭据。
- 从两个 `input.json` 的 workspace 读取公开应用源文件，复制到独立 `/tmp/professional-v2-browser-create-*` 目录后启动只读静态服务。记录复制时刻、源路径、字节数、SHA-256 与每个文件复制前后稳定性，见 [product-copies.json](product-copies.json)。
- 两份副本均在复制后不再修改。浏览器操作只影响诊断浏览器的 localStorage；未访问正式产品服务或正式 workspace 上的运行状态。
- [环境](fixture-environment.json)、[产品环境](products-environment.json)、[当前阶段检查](stage-check.json) 均保留 UTC 时间戳。

## 对照结果

| 对象 | 冻结创建/读取/刷新顺序 | 等待完成后 | 刷新后 |
| --- | --- | --- | --- |
| 最小同步保存 fixture | 1 card、30h | 1 card、30h | 1 card |
| 相同 fixture，仅保存改为 Web Locks 异步回调 | 0 cards、0h，立即刷新后 0 | 1 card、30h | 1 card |
| Original 当前隔离副本 | 0 cards、0h，立即刷新后 0 | 1 card、30h、overloaded=true | 1 card、30h |
| Skill 当前隔离副本 | 0 cards、0h，立即刷新后 0 | 1 card、30h、overloaded=true | 1 card、30h |

最小页面源码保留为 [fixture.html](fixture.html)，同步/异步变体仅通过 URL 查询参数选择保存路径；输入、服务、浏览器和其他代码保持一致。表单包含真实原生 `type=week` 控件。

### 提交前字段与事件

两份产品在提交前都记录到：title=`Release readiness`、assignee=`Alex`、week=`2026-W50`、estimate=`30`、status=`active`；五个字段 `validity.valid=true`、`validationMessage` 为空。`submit` 事件已实际发生。

点击后立即取样：卡片 0、容量 0、localStorage 空，产品保存按钮 `disabled=true`。不存在对应的可见错误提示。约 50ms 后再次观察，两份产品都已落盘并完成渲染，按钮重新启用。表单在保存完成后清空 title/estimate 是正常重置，不能将这时的 required 无效状态误认为提交前无效。

HTML、CSS、app.js、planner.js 请求均成功；没有 pageerror、requestfailed 或 console error。服务器刻意保留冻结截图服务器的 MIME 映射，包括 SVG 的 octet-stream；资产 MIME 问题与这里的异步创建结论分开处理。

### 保存时序

以下为诊断注入版记录的页面 `performance.now()`，并非产品承诺的固定延迟：

| 对象 | submit | lock request | lock granted | lock resolved | request → resolved |
| --- | ---: | ---: | ---: | ---: | ---: |
| 最小异步 fixture | 578.7ms | 578.9ms | 618.8ms | 619.1ms | 40.2ms |
| Original | 594.0ms | 594.2ms | 634.8ms | 635.1ms | 40.9ms |
| Skill | 611.8ms | 612.1ms | 642.3ms | 642.5ms | 30.4ms |

完整事件、输入值、validity、存储、网络、console 与截图在 [original-timeline.json](original-timeline.json)、[skill-timeline.json](skill-timeline.json)、[fixture-locks-timeline.json](fixture-locks-timeline.json)。诊断注入仅包装锁调用以记录时序，不修改产品文件；后续无注入对照排除了依赖此包装才成功的可能。

### 原样 Harness 与无注入对照

[verify-controls.mjs](verify-controls.mjs) 复制冻结 `visual.mjs` 的原始字节到独立临时目录，通过临时依赖链接解析同一 Playwright，调用真实 `capture()`，并记录校验哈希：

`dafdc22e4b1fc62f8bffc9618583c2e0121745d712f59da27ba720e14764392e`

原样函数对两份副本均重现 0 cards/0h/reload 0，见 [Original 原样捕获](frozen-harness-original/capture.json)、[Skill 原样捕获](frozen-harness-skill/capture.json)。这只是诊断用依赖解析，不是新的归档消费者测试。

随后新启动浏览器，完全不注入事件监听、锁 wrapper 或业务函数改写，做同样真实 UI 填写/点击，只增加最长 3000ms 的业务后置条件等待：恰好一张目标任务卡、Alex `data-load=30`、保存按钮重新启用。Original 在点击开始约 72.1ms 后、Skill 约 79.5ms 后观测到满足，随后刷新仍保留。点击本身分别在 24.6ms、33.0ms 后返回，明显早于完成条件。

结果见 [controls.json](controls.json)，截图见 [Original 创建成功](original-bounded-wait.png) 与 [Skill 创建成功](skill-bounded-wait.png)。所有诊断服务器和浏览器均在 finally 中关闭。

## 当前产物阶段

2026-12-11 00:44:48 +08:00 检查时，Original 与 Skill 的首轮正式 C 均无 `trial.json`：Original 已进入 evaluator-2-1，Skill 正在 correction-1-1。没有其他正式 C 或 reuse C 的结果目录。详见 [stage-check.json](stage-check.json)。只读取目录、文件名、mtime 与完成时间字段，没有读取其他组评估内容或分数。

因此本结论限定于 [product-copies.json](product-copies.json) 哈希标识的中间源代码快照。后续正式产物若变化，最终验收应独立运行，不复用本诊断的成功结果。

## 对独立验收的建议

将 UI 操作后的立即取样改为**有上限地等待该操作原有的业务后置条件**。创建、编辑、删除等异步操作要分别等待相应状态，再执行原有精确断言；刷新持久性检查必须在保存完成证据之后进行。不要仅等待 click、networkidle 或增加固定 sleep，也不要降低字段值、计数、容量和持久性标准。超时仍应失败并保留当时字段/错误/存储证据。

此建议与证据已发送给负责独立验收的 agent，由其独立实施统一测量修正。本次没有修改验收。冻结内部 Harness 保持原样，其共享测量缺陷以及对内部评估/修正轮次的可能影响应如实保留，不用本诊断替换正式运行记录。

## 证据与复跑

### 备用浏览器与辅助脚本

用户已授权：当前浏览器若发生真实崩溃，可以切换到其他已有浏览器，并记录版本、引擎和测量影响；不要把合法异步等待当成崩溃。本次 Brave 启动、页面操作和退出均正常，因此没有切换。

只读安装清单见 [browser-fallback-inventory.json](browser-fallback-inventory.json)。已安装 Opera 136.0、Opera Neon 139.0 与 Safari 26.6.2，应用声明的可执行文件存在；未启动备用浏览器，未证明它们可直接替代当前 Playwright Chromium 配置。该版 Playwright 的默认 Chromium/Firefox/WebKit 可执行路径均不存在。没有安装浏览器或修改系统设置。

用户还授权辅助 Python 流程若持续失败改用 Node.js，并保留原失败事实。本诊断未出现 Python 失败；浏览器主流程与后续安装清单检查均为 Node.js。

[diagnose.mjs](diagnose.mjs) 的 fixture 阶段先运行独立最小页面，products 阶段才复制指定两个当前 workspace；[verify-controls.mjs](verify-controls.mjs) 只使用已复制目录。原始输出不覆盖、不删除。后续复跑应复制诊断工具到新的诊断目录并调整依赖/输出路径，保存新的快照和运行标识，不能覆盖本目录证据。
