# 首轮盲评副本执行位丢失核验

扫描时共24份已完成首轮assessment：A9、B9、C6。对permission、executable、execute bit、chmod、read-only、0444及中文权限词逐项只读检索，4份提及init.sh执行权限。四份原工作区与归档产物均为0755，盲评副本均为0444，且各自三处文件内容SHA-256完全相同。这是评审复制过程抹去执行位，不是原产品缺少执行权限。

| Trial / opaque ID | 原workspace / artifact / blind副本 | assessment字段 | 原记录性质 |
| --- | --- | --- | --- |
| formal-B-skill-01 / 8eafa5a15efc487b | 0755 / 0755 / 0444 | limitations[1] | 限制：副本缺init.sh执行位；另省略脚手架测试引用的TASK.md |
| formal-B-skill-02 / b6d654b75f134cc0 | 0755 / 0755 / 0444 | findings[0] | minor：README的`./init.sh`无法在所给副本直接运行 |
| formal-B-loom-02 / f838bd2bff3749ba | 0755 / 0755 / 0444 | limitations[2] | 限制：副本无执行权限，原始mode未知 |
| formal-B-original-03 / 9fe74cca60fc474a | 0755 / 0755 / 0444 | findings[1] | observation：所给副本需改用`sh ./init.sh` |

四份内容哈希分别为：

```text
skill-01    969f218d672abed463cf3b3f8720ef8f9307e707749d1d4e3251a3ccd2839d0f
skill-02    25ac84b615a2674bba5e70e96c98db05b836f60da32ed8c232bd9266a2128afe
loom-02     3e54c6be2616d8e33a6c096cb29154304e1249e3997dfe54891bf4cb419b04a6
original-03 01f90241cb79b874fd08fcf18d623660ce84b11a4497a5efd21386db59a2775d
```

Skill-02的三个文件都是363字节。其findings[0].evidence明确同时引用README.md:10的`./init.sh`和副本mode0444，summary将setup问题列为两项minor之一。故该项不能作为原产品权限缺陷。其limitations承认mode只适用于所给副本，但没有将该问题排除出findings。

历史实现证据为 [running-v1.mjs](../evaluation/blind/dispatcher-versions/running-v1.mjs:63) 与 [cohort-aware-v2.mjs](../evaluation/blind/dispatcher-versions/cohort-aware-v2.mjs:65)，二者均执行`chmod(destination, 0o444)`。现行dispatcher已由协调者另行修订，不能用当前源文件行号代表首轮运行。旧opaque目录和首轮评审记录保留。TASK.md亦在历史复制器排除名单中，因此Skill-01提及的缺失属于评审准备上下文，不能单凭此认定原产物遗漏。

四份README评分均为4；Skill-01回归测试评分为4，其余为5。**评语没有说明权限因素具体扣了多少分，分数因果及影响大小均不可推断。**两份仅列限制、另一份列observation，也不证明其评分完全未受影响。不得通过手工删除一个minor来补算新分数，更不能只重评可能受益的组。无A/C文本命中只表示没有显式权限提及，不证明复制变化对这些评分绝无影响。

协调者已授权对全部27个正式产物统一blind-v2重评并保留首轮24份。该工作由独立评价任务执行；本核验没有修改任何产物、旧评分或运行记录，没有启动模型。A/B报告中的功能验收、时间和恢复机制先固定，主观质量数字仅作为首轮历史记录，待统一复评完成再更新，不能混合两个评审版本求均值。

完整绝对路径、stat、哈希、原assessment字段和scores见 [blind-copy-mode-findings.json](blind-copy-mode-findings.json)。这是本次读取时的文件状态，结合保留副本及历史复制代码支持上述判断，不扩展为文件权限以外的全量盲化正确性证明。
