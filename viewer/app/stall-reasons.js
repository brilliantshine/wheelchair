'use strict';

// Reasons of app cards that stall handling replaced. No new card may use one; old ones are
// resolved by the ladder in quiet.js and never reach a notice or a project follow.
const RETIRED_CARD_REASONS = new Set([
  'message_start_failed',
  'queue_stalled',
  'prompt_stuck',
  'startup_stuck',
  'quiet_agent',
  'sessions_ended',
  'takeover_ended',
  'lead_turn_failure',
  'lead_empty_turn',
  'initialization_recovery',
  'lead_recovery_failed',
]);

module.exports = { RETIRED_CARD_REASONS };
