# 最终统一盲评有效分数与缺陷计数

快照：2026-12-10T19:29:41.369Z；完成 27/27，运行 0，评审失败 0。只纳入 blind-v2；旧24与过渡6不池化。

| Case | 组 | 维度 | 均值 [最小–最大]; 有效 n |
| --- | --- | --- | --- |
| A | original | api_diagnostics | 4.00 [4–4]; n=3 |
| A | original | module_cohesion | 5.00 [5–5]; n=3 |
| A | original | readme_usability | 5.00 [5–5]; n=3 |
| A | original | regression_tests | 5.00 [5–5]; n=3 |
| A | skill | api_diagnostics | 4.00 [4–4]; n=3 |
| A | skill | module_cohesion | 5.00 [5–5]; n=3 |
| A | skill | readme_usability | 5.00 [5–5]; n=3 |
| A | skill | regression_tests | 4.67 [4–5]; n=3 |
| A | loom | api_diagnostics | 4.00 [4–4]; n=3 |
| A | loom | module_cohesion | 5.00 [5–5]; n=3 |
| A | loom | readme_usability | 4.67 [4–5]; n=3 |
| A | loom | regression_tests | 5.00 [5–5]; n=3 |
| B | original | issue_dependency_semantics | 5.00 [5–5]; n=3 |
| B | original | persistent_progress | 5.00 [5–5]; n=3 |
| B | original | readme_usability | 4.00 [4–4]; n=3 |
| B | original | regression_tests | 5.00 [5–5]; n=3 |
| B | skill | issue_dependency_semantics | 5.00 [5–5]; n=3 |
| B | skill | persistent_progress | 5.00 [5–5]; n=3 |
| B | skill | readme_usability | 4.33 [4–5]; n=3 |
| B | skill | regression_tests | 4.33 [4–5]; n=3 |
| B | loom | issue_dependency_semantics | 5.00 [5–5]; n=3 |
| B | loom | persistent_progress | 5.00 [5–5]; n=3 |
| B | loom | readme_usability | 4.00 [4–4]; n=3 |
| B | loom | regression_tests | 5.00 [5–5]; n=3 |
| C | original | professional | 4.00 [4–4]; n=3 |
| C | original | visual | 4.33 [4–5]; n=3 |
| C | original | usability | 4.00 [4–4]; n=3 |
| C | skill | professional | 4.00 [4–4]; n=3 |
| C | skill | visual | 4.33 [4–5]; n=3 |
| C | skill | usability | 4.00 [4–4]; n=3 |
| C | loom | professional | 4.00 [4–4]; n=3 |
| C | loom | visual | 4.00 [4–4]; n=3 |
| C | loom | usability | 4.00 [4–4]; n=3 |


| Case | 组 | 完成/可评 | critical_defects条目 | findings critical | major | minor | observation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | original | 3/3 | 0 | 0 | 0 | 3 | 1 |
| A | skill | 3/3 | 0 | 0 | 0 | 6 | 0 |
| A | loom | 3/3 | 0 | 0 | 0 | 7 | 0 |
| B | original | 3/3 | 0 | 0 | 0 | 3 | 0 |
| B | skill | 3/3 | 0 | 0 | 0 | 6 | 0 |
| B | loom | 3/3 | 0 | 0 | 0 | 4 | 0 |
| C | original | 3/3 | 0 | 0 | 0 | 9 | 0 |
| C | skill | 3/3 | 0 | 0 | 0 | 8 | 0 |
| C | loom | 3/3 | 0 | 0 | 0 | 9 | 0 |


findings 总数：{"critical":0,"major":0,"minor":55,"observation":1}；critical_defects 独立列表 0 条。二者可能描述同一问题，不相加。真实缺陷原文、证据和限制保留在 JSON assessments 与原 assessment.json 中。

评分均为真实独立评审结果；没有补填缺分，也没有因客观检查通过而覆盖主观缺陷。
