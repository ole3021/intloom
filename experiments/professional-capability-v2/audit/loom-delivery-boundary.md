# Loom专业产品与Kernel交付边界

核对时间：2026-12-10T19:12:47.434Z。正式9份与复用3份Loom结果逐项读取，零模型调用，无产物修改。

12/12安装manifest的output均为空对象，12/12最终Kernel outcome的files均为空数组，12/12 outputs.status均为none。value包含案例摘要、workspace和内部验收；C还包含内部评价序列。这些是结构化业务值，不是整棵产品目录的命名交付登记。

专业Harness把源代码、测试和文档写入选定workspace。实验控制器execution/run-suite.mjs:110随后将workspace复制到results/<trial>/artifact（排除node_modules及部分工作clone），12/12实验artifact目录实际存在。该归档属于实验控制器，不能归为Kernel自动归档或命名输出交付。

此前fs.save确定性探针验证文件保存/注册能力，证据应单列；不能据此写成这些专业任务已经用Kernel交付整个软件目录，也不能反向宣称Kernel完全不能注册文件。

| Trial | 包版本 | Kernel files | outputs.status | 实验artifact |
| --- | --- | --- | --- | --- |
| formal-A-loom-01 | 1.0.0 | 0 | none | 存在 |
| formal-A-loom-02 | 1.0.0 | 0 | none | 存在 |
| formal-A-loom-03 | 1.0.0 | 0 | none | 存在 |
| formal-B-loom-01 | 1.0.0 | 0 | none | 存在 |
| formal-B-loom-02 | 1.0.0 | 0 | none | 存在 |
| formal-B-loom-03 | 1.0.0 | 0 | none | 存在 |
| formal-C-loom-201 | 1.0.2 | 0 | none | 存在 |
| formal-C-loom-202 | 1.0.2 | 0 | none | 存在 |
| formal-C-loom-203 | 1.0.2 | 0 | none | 存在 |
| reuse-A-loom-01 | 1.0.0 | 0 | none | 存在 |
| reuse-B-loom-01 | 1.0.0 | 0 | none | 存在 |
| reuse-C-loom-201 | 1.0.2 | 0 | none | 存在 |

逐次Run ID、安装manifest路径、workspace、value字段和原始输出记录见[loom-delivery-boundary.json](loom-delivery-boundary.json)。此核验未判断任意目录交付方案、消费者长期保存或远程归档能力。
