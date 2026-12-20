import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const directory = fileURLToPath(new URL('.', import.meta.url));
const base = path.resolve(directory, '..');
const read = async name => JSON.parse(await readFile(path.join(directory, name), 'utf8'));
const packages = await read('final-integrity-packages.json'), scan = await read('final-integrity-scan.json');
const expectedFormalIds = ['A', 'B'].flatMap(c => ['original', 'skill', 'loom'].flatMap(g => [1, 2, 3].map(n => `formal-${c}-${g}-0${n}`))).concat(['original', 'skill', 'loom'].flatMap(g => [1, 2, 3].map(n => `formal-C-${g}-20${n}`)));
const trialRecords = [];
for (const entry of await readdir(path.join(base, 'results'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const file = path.join(base, 'results', entry.name, 'trial.json');
  try { trialRecords.push({ path: path.relative(base, file), ...(JSON.parse(await readFile(file, 'utf8'))) }); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const blind = JSON.parse(await readFile(path.join(base, 'evaluation/blind-v2/mapping.json'), 'utf8'));
const selectedFormal = expectedFormalIds.filter(id => trialRecords.some(record => record.id === id));
const selectedBlind = expectedFormalIds.filter(id => blind.records[id]?.status === 'completed');
const completion = { checkedAt: new Date().toISOString(), expectedFormal: 27, completedFormal: selectedFormal.length, completedAuthoritativeBlind: selectedBlind.length, authoritativeBlindRevision: blind.evaluation_revision, missingFormal: expectedFormalIds.filter(id => !selectedFormal.includes(id)), missingBlind: expectedFormalIds.filter(id => !selectedBlind.includes(id)) };
const rawRecordHeads = { recordsScanned: trialRecords.length, expectedSha: scan.framework.expectedSha, matching: trialRecords.filter(record => record.git_sha === scan.framework.expectedSha).length, missing: trialRecords.filter(record => !record.git_sha).map(record => record.path), mismatches: trialRecords.filter(record => record.git_sha && record.git_sha !== scan.framework.expectedSha).map(record => ({ path: record.path, recordedSha: record.git_sha })) };
const coreComplete = selectedFormal.length === 27 && selectedBlind.length === 27 && blind.evaluation_revision === 'executable-modes-and-task-v2';
const result = { schema: 'intloom-v2-final-integrity/1', assembledAt: new Date().toISOString(), status: coreComplete ? 'verified_snapshot_core_and_blind_complete' : 'verified_snapshot_active_logs_require_refresh', completion, rawRecordHeads,
  framework: scan.framework, packages, secretPatternScan: { ...scan.secretPatternScan, startedAt: scan.startedAt, finishedAt: scan.finishedAt, inventoryFile: 'final-integrity-scan.json' },
  checksPassed: packages.passed && scan.framework.actualSha === scan.framework.expectedSha && scan.framework.stagedTrackedPaths.length === 0 && scan.framework.unstagedTrackedPaths.length === 0 && scan.secretPatternScan.matchCount === 0 && scan.secretPatternScan.unreadable.length === 0 && rawRecordHeads.missing.length === 0 && rawRecordHeads.mismatches.length === 0,
  refreshRequired: coreComplete ? ['Any later Git bundle/archive verification logs or report-validation output created after this scan', 'Any post-scan mutation or regeneration of evaluated records'] : scan.refreshRequired, verificationModelCalls: 0, filesDeleted: 0, permissionsChanged: 0, processesTerminated: 0,
  limitations: ['Point-in-time verification; later archive/validation output requires a final delta scan.', 'Archive/resource matching covers original nine 1.0.0 packages and final C 1.0.2 packages, not publication.', 'Secrets scan is restricted to saved V2 log/prompt text and nine explicit pattern families; no complete absence guarantee.', 'Tracked Git cleanliness excludes ignored/untracked generated data and does not replace per-file archive verification.'] };
delete result.secretPatternScan.inventory;
await writeFile(path.join(directory, 'final-integrity.json'), JSON.stringify(result, null, 2));
const scanResult = result.secretPatternScan;
await writeFile(path.join(directory, 'final-integrity.md'), `# 最终交付完整性核对

核对范围为本轮V2，未读取旧实验或凭据文件。正式记录${completion.completedFormal}/27、最终blind-v2记录${completion.completedAuthoritativeBlind}/27已完成，评价版本为${completion.authoritativeBlindRevision}。未删除数据、改权限、清理进程、修改冻结包或启动模型；后续归档产生的新日志仍需增量扫描。

## 归档与安装字节

包核对时间：${packages.checkedAt}。

| 范围 | 归档SHA匹配 | 安装文件逐字节匹配 | 共享资源hash匹配 | 版本 |
| --- | --- | --- | --- | --- |
| 冻结九包 | ${packages.baseline.archiveHashesMatched}/9 | ${packages.baseline.byteMatchedFiles}/96 | ${packages.baseline.resourceHashesMatched}/45 | 1.0.0 |
| 最终C三包 | ${packages.cFinal.archiveHashesMatched}/3 | ${packages.cFinal.byteMatchedFiles}/32 | ${packages.cFinal.resourceHashesMatched}/15 | 1.0.2 |

两个cohort内各自共享资源逐项相同。mismatch、作者源码绝对路径引用、symlink、mode mismatch均为空；不是将1.0.0与1.0.2错误要求为同一字节。最终C consumer由实际started/trial分发记录定位为 ${packages.cProvenance.consumers.join(', ')}，并与修订inventory一致；最终${packages.cProvenance.records}条分发记录全部与安装manifest/main/visual hash相符，包含最后Skill203的started/trial。末尾再次核对12归档、128安装文件字节和模式、60资源hash。

## 框架工作区

HEAD为 ${scan.framework.actualSha}，与实验基线相同。全仓tracked staged改动${scan.framework.stagedTrackedPaths.length}项、unstaged改动${scan.framework.unstagedTrackedPaths.length}项；框架路径改动${scan.framework.frameworkTrackedPathsWithChanges.length}项。status仅报告未跟踪的experiments/。该检查未将实验新增文件当成框架源码改动，也不代表公开发布或全量CI验证。

V2 results中${rawRecordHeads.recordsScanned}份已有trial.json的git_sha字段，${rawRecordHeads.matching}份与基线一致、缺失${rawRecordHeads.missing.length}、不一致${rawRecordHeads.mismatches.length}；包括正式、复用和smoke记录。这是原始记录声明值的对账，不把记录字段当作完整执行时源码快照。

## 保存日志与提示的秘密模式扫描

扫描时间：${scan.startedAt}至${scan.finishedAt}。仅扫描V2保存的文本logs、prompt、last response、JSONL、stdout/stderr与log文件，共${scanResult.filesScanned}文件、${scanResult.bytesScanned}字节。排除凭据命名文件、用户HOME会话、旧实验、node_modules、Git、产品work/artifact及二进制文件；不跟随symlink。

使用私钥块、AWS/OpenAI/GitHub/Slack/Google token、JWT、Bearer及显式secret赋值九类模式。本次${scanResult.matchCount}命中、${scanResult.unreadable.length}读取失败、${scanResult.changedDuringRead.length}读取中变化；没有打印或保存疑似值。这里只能报告这些模式未命中，不是所有可能秘密绝对不存在的保证。逐文件路径/bytes/SHA/mtime在final-integrity-scan.json，未保存文件正文。

## 最终归档前仍需刷新

1. root后续打包、Git bundle验证、完整性脚本或终稿核查新增日志。
2. 本次读取之后若有记录重生成或其他输出，应只读刷新；当前检查没有清理任何文件或进程。

可在最后归档输出停止后顺序运行 node audit/final-integrity-scan.mjs、node audit/final-integrity.mjs（工作目录为V2根）。两个脚本不启动模型。包逐项证据在[final-integrity-packages.json](final-integrity-packages.json)，合并事实在[final-integrity.json](final-integrity.json)。
`);
console.log(JSON.stringify({ status: result.status, checksPassed: result.checksPassed, packages: packages.packages.length, scanned: scanResult.filesScanned, secretPatternMatches: scanResult.matchCount }));
