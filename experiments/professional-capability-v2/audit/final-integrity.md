# 最终交付完整性核对

核对范围为本轮V2，未读取旧实验或凭据文件。正式记录27/27、最终blind-v2记录27/27已完成，评价版本为executable-modes-and-task-v2。未删除数据、改权限、清理进程、修改冻结包或启动模型；后续归档产生的新日志仍需增量扫描。

## 归档与安装字节

包核对时间：2026-12-10T19:29:58.384Z。

| 范围 | 归档SHA匹配 | 安装文件逐字节匹配 | 共享资源hash匹配 | 版本 |
| --- | --- | --- | --- | --- |
| 冻结九包 | 9/9 | 96/96 | 45/45 | 1.0.0 |
| 最终C三包 | 3/3 | 32/32 | 15/15 | 1.0.2 |

两个cohort内各自共享资源逐项相同。mismatch、作者源码绝对路径引用、symlink、mode mismatch均为空；不是将1.0.0与1.0.2错误要求为同一字节。最终C consumer由实际started/trial分发记录定位为 /tmp/intloom-v2-c-host-browser-1.0.2-jRXN04，并与修订inventory一致；最终24条分发记录全部与安装manifest/main/visual hash相符，包含最后Skill203的started/trial。末尾再次核对12归档、128安装文件字节和模式、60资源hash。

## 框架工作区

HEAD为 2919f13e0de843e2c036c3068b5b6e7e2bd01e40，与实验基线相同。全仓tracked staged改动0项、unstaged改动0项；框架路径改动0项。status仅报告未跟踪的experiments/。该检查未将实验新增文件当成框架源码改动，也不代表公开发布或全量CI验证。

V2 results中51份已有trial.json的git_sha字段，51份与基线一致、缺失0、不一致0；包括正式、复用和smoke记录。这是原始记录声明值的对账，不把记录字段当作完整执行时源码快照。

## 保存日志与提示的秘密模式扫描

扫描时间：2026-12-10T19:40:13.203Z至2026-12-10T19:40:13.762Z。仅扫描V2保存的文本logs、prompt、last response、JSONL、stdout/stderr与log文件，共2413文件、29665563字节。排除凭据命名文件、用户HOME会话、旧实验、node_modules、Git、产品work/artifact及二进制文件；不跟随symlink。

使用私钥块、AWS/OpenAI/GitHub/Slack/Google token、JWT、Bearer及显式secret赋值九类模式。本次0命中、0读取失败、0读取中变化；没有打印或保存疑似值。这里只能报告这些模式未命中，不是所有可能秘密绝对不存在的保证。逐文件路径/bytes/SHA/mtime在final-integrity-scan.json，未保存文件正文。

## 最终归档前仍需刷新

1. root后续打包、Git bundle验证、完整性脚本或终稿核查新增日志。
2. 本次读取之后若有记录重生成或其他输出，应只读刷新；当前检查没有清理任何文件或进程。

可在最后归档输出停止后顺序运行 node audit/final-integrity-scan.mjs、node audit/final-integrity.mjs（工作目录为V2根）。两个脚本不启动模型。包逐项证据在[final-integrity-packages.json](final-integrity-packages.json)，合并事实在[final-integrity.json](final-integrity.json)。

归档后刷新已完成：2026-12-10T19:40:35.185Z。38个bundle的既有验证记录和文件存在性已在最终复核中检查；本次只读扫描晚于归档操作。只有此时刻之后新建/追加的限定范围日志仍需再扫，当前没有已知待刷新的活动实验日志。
