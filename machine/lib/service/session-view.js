'use strict';
const { PRIVATE_TERMINAL_FIELDS } = require('../lead-terminal');

function publicSession(record) {
  const copy = { ...record };
  delete copy.follow_update_recovery_stop;
  if (copy.native_initial_pending && copy.status === 'ready') copy.status = 'starting';
  delete copy.native_initial_pending;
  delete copy.replaced_checkout_from;
  for (const key of ['kimi_session_id', 'source_transcript', 'transcript_source', 'kimi_log_id', 'kimi_offset', 'kimi_last_turn', 'kimi_missing_since', 'internal_agent_files', 'managed_turn', 'accepted_submits', 'legacy_submit_attempts', 'protected_submit', 'protected_submits', 'follow_updates', 'source_effort', 'previous_pane', 'pane_baseline', 'pane_started_ms', 'structured_stops', 'structured_completions', 'startup_role_marker', 'lead_input', 'comparison_build', 'comparison_report', 'comparison_launch', 'comparison_instance', 'comparison_omission', 'comparison_capture_grant', 'comparison_capture_sources', 'comparison_source_exit_ms', 'verifier_replacement', 'recovery_replaces', 'comparison_recovery_stop', 'started_by_instance', 'dispatch_attempt_id', ...PRIVATE_TERMINAL_FIELDS]) delete copy[key];
  if (record.comparison_launch) { delete copy.token; delete copy.attempt_id; }
  return copy;
}
function paneSnapshot(record, cli, defaultAcct) {
  return {
    generation: record.pane_generation || 1,
    account: record.account || defaultAcct,
    account_dir: record.account_dir ?? null,
    codex_thread_id: record.codex_thread_id || null,
    source_transcript: record.source_transcript || null,
    usage_offset: record.usage_offset || 0,
    pane_baseline: record.pane_baseline ?? null,
    model: record.model ?? null,
    ...(record.model ? {} : { command: record.command }),
    effort: record.effort ?? null,
    source_effort: record.source_effort ?? null,
    hook_transport: record.hook_transport ?? null,
    startup_role_marker: record.startup_role_marker ?? null,
    cli,
  };
}
module.exports = { publicSession, paneSnapshot };
