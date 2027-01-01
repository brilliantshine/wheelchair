'use strict';

const laneNames = ['active', 'up_next', 'backlog', 'someday'];
const normalize = name => name.trim().toLowerCase();

// Choose the first state by position for each default lane in one team.
function defaultLanes(states) {
  const first = type => [...states].filter(state => state.type === type)
    .sort((a, b) => a.position - b.position)[0]?.id || null;
  return { active: first('started'), up_next: first('unstarted'), backlog: first('backlog'), someday: null };
}

// Find the lane for a state, giving explicitly chosen states precedence over type.
function laneForState(state, lanes) {
  if (!state) return 'backlog';
  const chosen = laneNames.find(lane => lanes[lane] != null && lanes[lane] === state.id);
  if (chosen) return chosen;
  if (state.type === 'started') return 'active';
  if (state.type === 'unstarted') return 'up_next';
  return 'backlog';
}

// Find the state selected for a lane, or null when it is unmatched.
function stateForLane(lane, lanes) {
  return laneNames.includes(lane) ? lanes[lane] || null : null;
}

// Classify an issue using its archive and trash flags and its state type.
function issueStatus(record, state) {
  if (record.trashed) return 'deleted';
  if (state?.type === 'canceled' || state?.type === 'duplicate') return 'cancelled';
  if (record.archived_at || state?.type === 'completed') return 'done';
  return 'open';
}

// Check whether an issue belongs to the followed team or project.
function isInScope(record, follow) {
  return Boolean(follow && (follow.kind === 'team' ? record.team_id === follow.id :
    follow.kind === 'project' && record.project_id === follow.id));
}

// Check whether an open issue in scope is assigned to or created by me.
function isFollowed(record, state, { me, follow }) {
  return Boolean(me && isInScope(record, follow) && issueStatus(record, state) === 'open' &&
    (record.assignee_id === me || record.creator_id === me));
}

function usableLabel(label, name, team_id) {
  return !label.is_group && (label.team_id == null || label.team_id === team_id) &&
    normalize(label.name) === normalize(name);
}

// Select a category's team label, or its workspace label when no team label exists.
function labelForCategory(name, labels, team_id) {
  const usable = labels.filter(label => usableLabel(label, name, team_id));
  return usable.find(label => label.team_id === team_id && team_id != null) ||
    usable.find(label => label.team_id == null) || null;
}

// List every usable category-label pair in board order as { group_id, label_id }.
function matchingLabels(groups, labels, team_id) {
  return groups.flatMap(group => labels.filter(label => usableLabel(label, group.name, team_id))
    .map(label => ({ group_id: group.id, label_id: label.id })));
}

// Return the issue's matching label ids in stable matching order.
function seenLabelIds(record, matching) {
  const present = new Set(record.label_ids);
  return [...new Set(matching.map(row => row.label_id).filter(id => present.has(id)))];
}

function sameIds(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every(id => right.has(id));
}

// Place a changed label set while preserving a still-matching or local-only category.
function groupFromLabels({ current, before, now, matching }) {
  const ids = new Set(matching.map(row => row.label_id));
  if (sameIds(before.filter(id => ids.has(id)), now.filter(id => ids.has(id)))) return current;
  const present = new Set(now);
  if (matching.some(row => row.group_id === current && present.has(row.label_id))) return current;
  const first = matching.find(row => present.has(row.label_id));
  if (first) return first.group_id;
  const previous = new Set(before);
  return matching.some(row => row.group_id === current && previous.has(row.label_id)) ? null : current;
}

// Place a new card at the first matching category in board order.
function groupForNewCard({ now, matching }) {
  const present = new Set(now);
  return matching.find(row => present.has(row.label_id))?.group_id || null;
}

// Return a destination state only when an open issue needs a lane change.
function laneMove({ lane, lanes, heading_state, status }) {
  const target = stateForLane(lane, lanes);
  return status === 'open' && target && laneForState(heading_state, lanes) !== lane ? target : null;
}

// Return target, added and removed matching label ids for an open category move.
function labelMove({ group_id, matching, labels, groups, team_id, heading_label_ids, status }) {
  if (status !== 'open') return null;
  const group = groups.find(item => item.id === group_id);
  const label = group ? labelForCategory(group.name, labels, team_id) : null;
  const target = label ? [label.id] : [];
  const among = new Set(matching.map(row => row.label_id));
  const heading = [...new Set(heading_label_ids.filter(id => among.has(id)))];
  if (sameIds(target, heading)) return null;
  return {
    target_label_ids: target,
    add_label_ids: target.filter(id => !heading.includes(id)),
    remove_label_ids: heading.filter(id => !target.includes(id))
  };
}

// Return the assignee and, when needed, the thread lane's state for taking on.
function takeOn({ record, state, lane, lanes, me }) {
  if (issueStatus(record, state) !== 'open') return null;
  const current = laneForState(state, lanes);
  const target = stateForLane(lane, lanes);
  const result = { assignee_id: me };
  if (target && current !== lane && current !== 'active') result.state_id = target;
  return result;
}

// Choose the state for an automatic finish or reopen.
function finishState(states, lanes, type) {
  const choices = states.filter(state => state.type === type).sort((a, b) => a.position - b.position);
  return (type === 'started' && choices.find(state => state.id === lanes.active) || choices[0])?.id || null;
}

// Return each group's missing team names and whether every team lacks a label.
function missingLabels(groups, labels, teams) {
  return groups.map(group => {
    const missing_label_in = teams.filter(team => !labelForCategory(group.name, labels, team.id))
      .map(team => team.name);
    return { group_id: group.id, missing_label_in, missing_everywhere: teams.length > 0 && missing_label_in.length === teams.length };
  });
}

module.exports = { defaultLanes, laneForState, stateForLane, issueStatus, isFollowed, isInScope,
  labelForCategory, matchingLabels, seenLabelIds, groupFromLabels, groupForNewCard, laneMove,
  labelMove, takeOn, finishState, missingLabels };
