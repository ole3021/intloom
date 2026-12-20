import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const usageFields = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
const toolTypes = new Set(['command_execution', 'mcp_tool_call', 'web_search', 'file_change']);
export const meanFinite = values => {
  const finite = values.filter(Number.isFinite);
  return finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : null;
};
export const rangeFinite = values => {
  const finite = values.filter(Number.isFinite);
  return finite.length ? [Math.min(...finite), Math.max(...finite)] : null;
};

export function summarizeSessions(sessions) {
  const started = sessions.filter(s => s.started).length;
  const completed = sessions.filter(s => s.completedTurns > 0);
  const fields = [...new Set([...usageFields, ...sessions.flatMap(s => Object.keys(s.usage ?? {}))])];
  const usage = {}, coverage = {};
  for (const field of fields) {
    const observed = sessions.filter(s => Number.isFinite(s.usage?.[field]));
    if (observed.length) usage[field] = observed.reduce((sum, s) => sum + s.usage[field], 0);
    const fullyReported = sessions.filter(s => s.completedTurns > 0 && s.reportingComplete === true && s.usageCompleteFields?.includes(field));
    coverage[field] = { reported_sessions: observed.length, fully_reported_sessions: fullyReported.length, started_sessions: started, unknown_sessions: Math.max(0, started - fullyReported.length), complete: started > 0 && fullyReported.length === started && sessions.length === started };
  }
  const coreComplete = coverage.input_tokens.complete && coverage.output_tokens.complete;
  const spans = completed.filter(s => Number.isFinite(s.startedAt) && Number.isFinite(s.durationMs)).map(s => [s.startedAt, s.startedAt + s.durationMs]).sort((a, b) => a[0] - b[0]);
  let union = 0, start = null, end = null;
  for (const [a, b] of spans) {
    if (start === null) { start = a; end = b; }
    else if (a <= end) end = Math.max(end, b);
    else { union += end - start; start = a; end = b; }
  }
  if (start !== null) union += end - start;
  const toolValues = sessions.map(s => s.toolCalls).filter(Number.isFinite);
  return {
    started_agent_sessions: started,
    terminal_agent_metadata_records: sessions.filter(s => s.hasMeta).length,
    completed_agent_sessions: completed.length,
    completed_agent_turns: completed.reduce((sum, s) => sum + s.completedTurns, 0),
    zero_turn_terminal_sessions: sessions.filter(s => s.hasMeta && s.completedTurns === 0).length,
    actual_model_request_count: null,
    token_usage: Object.keys(usage).length ? usage : null,
    token_usage_completeness: coreComplete ? 'complete_cli_reported_sessions' : 'partial_or_unavailable_cli_reported_usage',
    token_usage_field_coverage: coverage,
    token_usage_note: 'Observed reported sums; missing session/field usage stays unknown. Cached input is included in input. See per-field coverage before comparing total costs.',
    tool_calls: toolValues.length ? toolValues.reduce((a, b) => a + b, 0) : null,
    tool_calls_completeness: started > 0 && sessions.length === started && completed.length === started && toolValues.length === started ? 'complete_observed_cli_events' : 'partial_or_unavailable_observed_cli_events',
    observed_codex_session_union_ms: spans.length ? union : null,
    all_session_spans_complete: started > 0 && sessions.length === started && completed.length === started && spans.length === started,
  };
}

export async function readSessionMetrics(logs) {
  const files = await readdir(logs);
  const stems = [...new Set(files.filter(n => /\.(started|meta)\.json$/.test(n)).map(n => n.replace(/\.(started|meta)\.json$/, '')))];
  const sessions = [], issues = [];
  for (const stem of stems) {
    const read = async suffix => {
      if (!files.includes(stem + suffix)) return null;
      try { return JSON.parse(await readFile(path.join(logs, stem + suffix), 'utf8')); }
      catch (error) { issues.push({ file: stem + suffix, error: String(error) }); return null; }
    };
    const started = await read('.started.json'), meta = await read('.meta.json');
    let events = null;
    if (files.includes(stem + '.jsonl')) {
      events = [];
      const lines = (await readFile(path.join(logs, stem + '.jsonl'), 'utf8')).split('\n').filter(Boolean);
      for (let i = 0; i < lines.length; i++) {
        try { events.push(JSON.parse(lines[i])); }
        catch { issues.push({ file: stem + '.jsonl', line: i + 1, error: 'Invalid JSONL line; may be interrupted tail' }); }
      }
    }
    const turns = events?.filter(e => e.type === 'turn.completed');
    const completedTurns = events ? turns.length : Number.isFinite(meta?.completed_turns) ? meta.completed_turns : null;
    const usage = {};
    const contributors = events ? turns.map(t => t.usage) : [meta?.usage];
    for (const u of contributors) for (const [k, v] of Object.entries(u ?? {})) if (Number.isFinite(v)) usage[k] = (usage[k] ?? 0) + v;
    const completeFields = Object.keys(usage).filter(k => contributors.length > 0 && contributors.every(u => Number.isFinite(u?.[k])));
    sessions.push({ stem, started: Boolean(started), hasMeta: Boolean(meta), reportingComplete: Boolean(meta) && meta.exit_code === 0 && completedTurns > 0 && !events?.some(e => e.type === 'turn.failed'), completedTurns, usage: Object.keys(usage).length ? usage : null, usageCompleteFields: completeFields, startedAt: Date.parse(meta?.started_at ?? started?.startedAt), durationMs: Number.isFinite(meta?.duration_ms) ? meta.duration_ms : null, toolCalls: events ? events.filter(e => e.type === 'item.completed' && toolTypes.has(e.item?.type)).length : Number.isFinite(meta?.tool_calls) ? meta.tool_calls : null });
  }
  return { ...summarizeSessions(sessions), session_metric_issues: issues };
}

export function summarizeTokenRows(rows) {
  const fields = [...new Set([...usageFields, ...rows.flatMap(r => Object.keys(r.token_usage ?? {}))])];
  const completeMeans = {}, observedMeans = {}, coverage = {};
  for (const field of fields) {
    const reported = rows.filter(r => Number.isFinite(r.token_usage?.[field]));
    const complete = reported.filter(r => r.token_usage_field_coverage?.[field]?.complete === true);
    completeMeans[field] = meanFinite(complete.map(r => r.token_usage[field]));
    observedMeans[field] = meanFinite(reported.map(r => r.token_usage[field]));
    coverage[field] = { total_runs: rows.length, reported_runs: reported.length, complete_runs: complete.length, partial_or_missing_runs: rows.length - complete.length };
  }
  return { mean_reported_tokens: completeMeans, mean_reported_tokens_basis: 'Per-field means use only runs with every started session reporting that field; null when no fully observed run.', mean_observed_reported_token_lower_bounds: observedMeans, token_mean_coverage: coverage };
}
