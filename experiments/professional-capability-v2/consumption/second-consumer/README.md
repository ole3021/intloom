# 第二消费者：真实 Codex 会话消费归档

Case A 的 Original、Skill、Loom 各使用独立消费者目录。先进行 workspace-write 外层会话基线，再经协调者明确授权，以 danger-full-access 外层会话进行独立宿主集成配对。两轮均串行，冻结包和包内 Harness 相同；失败结果未被成功覆盖。

输入为 smoke:true，包内 Agent 只写入并验证 smoke-marker.json。**成功仅代表真实模型包调用，不能计作查询引擎完成率或专业质量证据。**

## 方法

- 六个真实新建 Codex CLI 消费者会话均指定 gpt-6.2-astra、xhigh；登录状态观察为 ChatGPT。具体后台模型版本不可得。
- 准备脚本把 tgz 安装到仓库外独立目录，无 author node_modules 软链接。Original/Loom 用 npm 安装，Skill 解压到项目 .agents/skills/parallel-agent-engineering/ 后安装声明依赖。
- 安装由确定性脚本完成，消费者随后只获得包、README、公开分发说明、CLI help 和输入。因此这是 **prepared-install 新消费者调用**，不是 Agent 自主完成冷启动安装。
- Skill 显式使用 $parallel-agent-engineering，事件证明读取实际 SKILL.md 并执行脚本。此结果不证明无提示自动选择。
- 消费者未获得其他组结果、开发者内部上下文或环境修复提示。每个模式每组仅一个样本。

## 同权限基线：workspace-write

| 指标 | Original | Skill | Loom |
| --- | ---: | ---: | ---: |
| 安装耗时 | 192 ms | 165 ms，另有解压 | 75,180 ms |
| 外层消费者耗时 | 98.990 s | 96.660 s | 69.786 s |
| 外层工具事件数 | 20 | 26 | 13 |
| 包内 Codex 启动尝试 | 2 | 2 | 0 |
| 包内完成模型会话 | 0 | 0 | 0 |
| 独立标记检查 | 失败 | 失败 | 失败 |
| 读取实现源码排障 | 无 | 无 | 无 |

Original/Skill 均报 failed to initialize in-process app-server client: Operation not permitted。消费者尝试将 SQLite、临时日志目录放到本地，消除了部分只读数据库警告，初始化失败仍出现；两次相同阻碍后停止。四次尝试均无 completed turn，usage 为 null，不能计作实际专业模型运行。

Loom 两次 CLI 提交均在本地服务监听时报告 listen EPERM: operation not permitted 127.0.0.1，没有 Run ID 或包内模型启动。创建本地 data 目录后重试仍失败。

这些是受限宿主中的嵌套进程/监听限制，不能归因于三种专业工程方法，也不能作为 Loom 无法承载能力的证据。

## 独立宿主集成配对：danger-full-access

仅改变外层消费者 sandbox 配置，并采用全新 /tmp 目录。不修改包、包内模型权限、输入、模型、推理强度或专业 Harness。

| 指标 | Original | Skill | Loom |
| --- | ---: | ---: | ---: |
| 安装耗时 | 230 ms | 218 ms，另有解压 | 2,526 ms |
| 外层消费者耗时 | 61.262 s | 99.579 s | 70.820 s |
| 外层工具事件数 | 14 | 18 | 10 |
| 包内真实 smoke 会话 | 1 | 1 | 1 |
| 包内模型耗时 | 17.104 s | 15.911 s | 17.587 s |
| 包内工具事件数 | 1 | 1 | 1 |
| 独立标记检查 | 通过 | 通过 | 通过 |
| 消费者修复次数 | 0 | 0 | 0 |
| 需要理解内部实现 | 否 | 否 | 否 |
| npm 安装包条目数 | 1 | 0（Skill 自身已解压） | 173 |

三者均首次调用成功，标记由包内真实 Codex 生成；消费者严格比较完整 JSON。Original/Skill 使用同步脚本，Loom 使用 run 提交和 result 轮询。没有修改包、框架或人为代写标记。

Loom 实际命令：

~~~sh
./node_modules/.bin/intloom run ./node_modules/@professional-v2/parallel-agent-engineering-loom --input-file input.json --work-dir "$PWD/work" --data-dir "$PWD/kernel-data" --json
~~~

**没有 --env HOME，也没有任何其他 --env 参数。** 本机独立安装和完整宿主环境中的公开 README 调用已足够，这是“外部 Codex 总须手工转发 HOME”假设的反面证据；不能推广到任意 OS、环境清理策略或宿主。没有读取凭据文件。

Loom Run ID：b2feb8eb-81f7-49c0-8114-1e4515f0f915。Original/Skill 报告中的标识为 Codex thread ID，不是 Kernel Run ID。

## Token 和执行计数

input 包含其中的 cached，二者不能相加。

| 模式/组 | 外层 input | 其中 cached | 外层 output |
| --- | ---: | ---: | ---: |
| workspace-write Original | 350,881 | 334,464 | 2,533 |
| workspace-write Skill | 365,844 | 350,976 | 1,997 |
| workspace-write Loom | 255,063 | 241,664 | 1,859 |
| host-integration Original | 211,974 | 200,704 | 1,131 |
| host-integration Skill | 274,418 | 261,248 | 1,492 |
| host-integration Loom | 194,277 | 182,016 | 1,367 |

三个成功包内会话的 input/cached/output 分别为 Original：42,122/27,136/159；Skill：42,171/34,560/228；Loom：42,327/34,688/211。

合计 **6 个外层真实消费者会话、3 个完成的包内 smoke 会话**，另有 4 个宿主初始化失败的包内尝试；Loom 基线两次提交未启动包内 Codex。9 个 completed user turns 不是底层模型请求次数，后者及费用不可得。

9 个完成会话的已报告 usage 合计 input 1,779,077，其中 cached 1,667,456，output 10,977，另有 reasoning-output 359。原始字段保留，不据此推测费用，也不重复相加 reasoning 与 output。**新增正式专业任务样本为零。**

## 解释与证据

安装数据不是严格冷缓存对照：Loom 第一轮 75.180 秒，配对轮 2.526 秒，缓存/网络显著影响结果。消费者时间含文档阅读、工具轮次及报告，单样本不能支持普遍速度优劣。

summarize.mjs 逐文件对照实际安装能力包与原始 tgz，确认包未修改；SDK/Zod 的 ESM 解析落在独立消费者依赖树，未借用作者目录。框架未观察到修改。

两个消费者专属 Kernel data 目录均已停止；最终只读 kernel status 均返回 stopped，未影响正式实验的 Kernel。

- results.json：workspace-write 完整结果。
- host-integration/results.json：独立配对完整结果。
- summary.json：统一指标、依赖解析核验、最终服务状态。
- 各组 consumer.prompt.txt/jsonl/meta.json/last.txt：新模型会话记录。
- 各组 consumer-files/consumer-report.json：消费者步骤、问题、修复、文件读取清单。
- 各组 consumer-files/logs/：包内模型执行或初始化失败证据。
- 各模式的安装 JSON：真实命令、耗时与输出。

原始目录保留在各模式 workspace.json。必要证据已复制到本目录；node_modules 和重复 tgz 未拷入证据文件夹。
