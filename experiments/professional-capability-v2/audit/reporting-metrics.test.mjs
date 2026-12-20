import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readSessionMetrics, summarizeTokenRows, meanFinite } from '../execution/reporting-metrics.mjs';

test('failed initialization metadata is terminal, not a completed session or known zero usage', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'v2-reporting-failed-meta-'));
  try {
    await writeFile(path.join(dir, 'smoke-1.started.json'), JSON.stringify({ startedAt: '2026-12-10T00:00:00Z' }));
    await writeFile(path.join(dir, 'smoke-1.meta.json'), JSON.stringify({ completed_turns: 0, exit_code: 1, usage: null, tool_calls: 0, started_at: '2026-12-10T00:00:00Z', duration_ms: 100 }));
    await writeFile(path.join(dir, 'smoke-1.jsonl'), JSON.stringify({ type: 'error', message: 'fixture initialization failure' }) + '\n');
    const result = await readSessionMetrics(dir);
    assert.equal(result.started_agent_sessions, 1);
    assert.equal(result.terminal_agent_metadata_records, 1);
    assert.equal(result.completed_agent_sessions, 0);
    assert.equal(result.completed_agent_turns, 0);
    assert.equal(result.token_usage, null);
    assert.equal(result.actual_model_request_count, null);
    assert.equal(result.token_usage_completeness, 'partial_or_unavailable_cli_reported_usage');
    assert.equal(result.observed_codex_session_union_ms, null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('successful zero token fields remain zero and interrupted usage stays incomplete', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'v2-reporting-interruption-'));
  try {
    const usage = { input_tokens: 100, cached_input_tokens: 0, output_tokens: 10 };
    await writeFile(path.join(dir, 'first.started.json'), JSON.stringify({ startedAt: '2026-12-10T00:00:00Z' }));
    await writeFile(path.join(dir, 'first.meta.json'), JSON.stringify({ completed_turns: 1, exit_code: 0, usage, tool_calls: 1, started_at: '2026-12-10T00:00:00Z', duration_ms: 100 }));
    await writeFile(path.join(dir, 'first.jsonl'), [JSON.stringify({ type: 'turn.completed', usage }), JSON.stringify({ type: 'item.completed', item: { type: 'command_execution' } })].join('\n') + '\n');
    await writeFile(path.join(dir, 'second.started.json'), JSON.stringify({ startedAt: '2026-12-10T00:00:01Z' }));
    await writeFile(path.join(dir, 'second.jsonl'), JSON.stringify({ type: 'turn.started' }) + '\n' + JSON.stringify({ type: 'item.completed', item: { type: 'command_execution' } }) + '\n');
    const result = await readSessionMetrics(dir);
    assert.equal(result.completed_agent_sessions, 1);
    assert.equal(result.started_agent_sessions, 2);
    assert.equal(result.token_usage.input_tokens, 100);
    assert.equal(result.token_usage.cached_input_tokens, 0);
    assert.equal(result.token_usage_field_coverage.input_tokens.complete, false);
    assert.equal(result.token_usage_field_coverage.output_tokens.unknown_sessions, 1);
    assert.equal(result.tool_calls, 2);
    assert.equal(result.tool_calls_completeness, 'partial_or_unavailable_observed_cli_events');
    const summary = summarizeTokenRows([result]);
    assert.equal(summary.mean_reported_tokens.input_tokens, null);
    assert.equal(summary.mean_observed_reported_token_lower_bounds.input_tokens, 100);
    assert.equal(summary.mean_reported_tokens.reasoning_output_tokens, null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('field means exclude missing values and reveal their denominator', () => {
  const complete = { token_usage: { input_tokens: 100, cached_input_tokens: 0 }, token_usage_field_coverage: { input_tokens: { complete: true }, cached_input_tokens: { complete: true } } };
  const missing = { token_usage: { input_tokens: 300 }, token_usage_field_coverage: { input_tokens: { complete: true } } };
  const result = summarizeTokenRows([complete, missing]);
  assert.equal(result.mean_reported_tokens.input_tokens, 200);
  assert.equal(result.mean_reported_tokens.cached_input_tokens, 0);
  assert.equal(result.token_mean_coverage.cached_input_tokens.complete_runs, 1);
  assert.equal(result.token_mean_coverage.cached_input_tokens.partial_or_missing_runs, 1);
  assert.equal(result.mean_reported_tokens.output_tokens, null);
  assert.equal(meanFinite([null, undefined]), null);
  assert.equal(meanFinite([null, 2]), 2);
});
