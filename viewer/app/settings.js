'use strict';

// Spec "Settings store", "Behavior templates", and "Writing style".
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appError, normalizeProjectPath } = require('./state.js');
const { PROVIDERS } = require('./providers.js');
const { LIST_KEYS } = require('./names.js');

const execFileAsync = promisify(execFile);
const ROLES = new Set(['lead', 'sub-lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher']);
const ROLE_CARD_FILES = {
  lead: ['cards.md', 'cards-lead.md'],
  'sub-lead': ['cards.md'],
  worker: ['cards.md'],
  mapper: ['cards.md'],
  designer: ['cards.md'],
  reviewer: [],
  verifier: [],
  researcher: [],
};
const ROLE_REALISM = new Set(['lead', 'sub-lead', 'reviewer', 'verifier']);
const ROLE_REPO_LAW = new Set(['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']);
const STALE_DAYS = 90, HISTORY_MAX = 20, REMOVED_MAX = 50;
const MODEL_MAX = 64;
const LEAD_FAMILY_ROLES = ['lead', 'sub-lead', 'assistant', 'project-lead'];
const { antigravitySelection } = connectors;
const { PHYSICAL_PROVIDER, poolForModel, selectionKeyForPool } = antigravitySelection;
const THIRD_PARTY_KEY = selectionKeyForPool('third-party');
const AGY_KEYS = [THIRD_PARTY_KEY, PHYSICAL_PROVIDER];
const isSelection = (value) => Object.hasOwn(PROVIDERS, value) || value === THIRD_PARTY_KEY;
const validProviderOrder = (value, { allowAny = false } = {}) => value === 'lead' || value === 'worker' || (Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every((v, i) => isSelection(v) || (allowAny && v === 'any' && i === value.length - 1)));
const WORK_TIERS = ['light', 'standard', 'heavy', 'critical'];
const TIER_ALIASES = { luna: 'light', terra: 'standard', sol: 'heavy', astra: 'critical' };
const ESCALATION_VALUES = { first: ['effort', 'model'], max_effort: ['high', 'xhigh', 'max'], max_tier: ['standard', 'heavy', 'critical'], ask_before: ['never', 'critical', 'any'] };
const SAMPLE = "It's worth noting that the idempotency guarantee here is load-bearing: because the hook fires on every turn, any non-idempotent side effect in the notify path would compound across retries, so I've restructured the handler accordingly.";

const DEFAULT_STYLE = Object.freeze({
  length: 'short', lists: 'when-helpful', terms: 'build-up',
  never_say: ["It's worth noting", 'load-bearing'],
  text: "Be concise. Cut anything that makes it longer without changing the meaning.",
});

const table = field => Object.fromEntries(connectors.list().filter(m => Object.keys(m.settings[field] || {}).length).map(m => [m.provider, m.settings[field]]));
const PLANS = table('weights');
const REPORTED_PLANS = table('reportedPlans');
const OLD_PLAN_WEIGHTS = table('oldPlanWeights');
// The plan and weight an account should take from what its CLI reported, or null when it should stay as is:
// an unrecognised report, nothing to change, or a weight the user typed in themselves.
function reportedPlan(account, planType) {
  const reported = String(planType || '').trim().toLowerCase(), table = REPORTED_PLANS[account.provider];
  const plan = table && Object.hasOwn(table, reported) ? table[reported] : null;
  if (!plan) return null;
  const defaults = [PLANS[account.provider]?.[account.plan], ...(OLD_PLAN_WEIGHTS[account.provider]?.[account.plan] || [])];
  if (!defaults.includes(account.weight)) return null;
  const weight = PLANS[account.provider]?.[plan];
  return plan === account.plan && weight === account.weight ? null : { plan, weight };
}
const BALANCING = ['lead_order', 'worker_order', 'within', 'leave', 'notify_below', 'save_for_leads', 'margin', 'held_back'];
const PR_CI_WAIT_MODES = ['auto', 'wait', 'no-wait'];
function projectPrCiWaitFor(settings, project) {
  const key = normalizeProjectPath(project), values = settings?.project_pr_ci_wait || {};
  return Object.hasOwn(values, key) && (values[key] === 'wait' || values[key] === 'no-wait') ? values[key] : 'auto';
}
function projectCiSeenFor(settings, repoPath) {
  const key = normalizeProjectPath(repoPath), values = settings?.project_ci_seen || {};
  return Object.hasOwn(values, key) && values[key] === true;
}

function normalizeRepoLawPath(raw) {
  if (raw == null) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'repo law path must be a string' };
  let s = raw.trim();
  if (!s) return { ok: true, value: null };
  s = s.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  if (!s || s.length > 260 || /[\x00-\x1f\x7f]/.test(s) || s.startsWith('/') || s.startsWith('~') || /^[A-Za-z]:/.test(s) || s.endsWith('/') || s.includes('//') || s.split('/').some(part => part === '.' || part === '..')) return { ok: false, error: 'invalid repo law path: must be a relative file path inside the repository' };
  return { ok: true, value: s };
}
function projectBaseBranchFor(settings, repoPath) {
  if (typeof repoPath !== 'string' || !repoPath) return null;
  const key = normalizeProjectPath(repoPath);
  if (!key || key.startsWith('multi:')) return null;
  return Object.hasOwn(settings?.project_base_branch || {}, key) ? settings.project_base_branch[key] : null;
}

function projectRepoLawFor(settings, repoPath) {
  if (typeof repoPath !== 'string' || !repoPath) return null;
  const key = normalizeProjectPath(repoPath);
  if (!key || key.startsWith('multi:')) return null;
  return Object.hasOwn(settings?.project_repo_law || {}, key) ? settings.project_repo_law[key] : null;
}

const VERIFICATION_LEVELS = ['full', 'quick', 'skip'];
function projectVerificationFor(settings, project) {
  const value = settings?.project_verification?.[normalizeProjectPath(project)];
  return value === 'quick' || value === 'skip' ? value : 'full';
}
function effectiveVerification(thread, settings) {
  return VERIFICATION_LEVELS.includes(thread?.verification) ? thread.verification : projectVerificationFor(settings, thread?.project);
}

// Which providers can be compacted, with their bounds, comes from the connector manifests.
const compactionConnectors = () => connectors.list().filter(m => m.settings?.compaction);
// null (the tool's own default) or an integer within the connector's bounds.
const validCompactionLimit = ({ settings: { compaction } }, value) => value === null || (Number.isInteger(value) && value >= compaction.min && value <= compaction.max);
const compactionLimits = (saved) => Object.fromEntries(compactionConnectors().map(m => [m.provider, validCompactionLimit(m, saved?.[m.provider]) ? saved[m.provider] : m.settings.compaction.defaultLimit]));

const COMMAND_EXPIRY_OPTIONS = [15, 30, 60, 240, 1440, 0];

function defaults() {
  return { command_expiry_minutes: 60, auto_update: { enabled: false, channel: 'release' }, agent_updates: { enabled: true }, compaction_limits: compactionLimits(), project_verification: {}, project_repo_law: {}, project_base_branch: {}, project_pr_ci_wait: {}, project_ci_seen: {}, theme: { mode: 'dark', preset: 'default', accent: null, custom: [], revision: 0 }, background: { image_id: null, media_type: null, opacity: 35, revision: 0 }, harnesses: Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, true])), onboarding_done: false, agy_order_split: true, lead_name_list: 'greek', lead_names: [], retired_accounts: [], accounts: Object.keys(PROVIDERS).map((provider) => ({ id: `default-${provider}`, provider, name: 'default', plan: 'unknown', weight: PLANS[provider].unknown, paused: false })), lead_order: [...connectors.list().filter(m => m.placement.leadDefault).flatMap(m => m.provider === PHYSICAL_PROVIDER ? AGY_KEYS : [m.provider]), 'any'], worker_order: connectors.list().filter(m => m.placement.workerRank !== null).sort((a, b) => a.placement.workerRank - b.placement.workerRank).flatMap(m => m.provider === PHYSICAL_PROVIDER ? AGY_KEYS : [m.provider]), worker_order_seen: Object.keys(PROVIDERS), within: 'soonest', leave: 10, notify_below: 25, save_for_leads: true, margin: 5, held_back: { worker: true, reviewer: true, verifier: true, mapper: true, designer: true, researcher: true }, permission_mode: 'bypass', codex_mode: 'unrestricted', shared_tools_repo: null, aside_access: 'full', assistant: 'off', project_leads: 'off', auto_merge: 'off', auto_merge_delete_branch: 'off', tool_steps: 'hide', review_families: 'both', lead_tier_notice_dismissed: false, provider_orders: { lead: 'lead', 'sub-lead': 'lead', assistant: 'lead', 'project-lead': 'lead', reviewer: 'worker', verifier: 'worker', mapper: 'worker', designer: 'worker', researcher: 'worker' }, other_agents: { lead: 'heavy', 'sub-lead': 'heavy', assistant: 'heavy', 'project-lead': 'heavy', reviewer: 'heavy', verifier: 'heavy', mapper: 'standard', designer: 'standard', researcher: 'light', scout: 'light', 'scout-heavy': 'standard' }, escalation: { first: 'effort', max_effort: 'xhigh', max_tier: 'critical', ask_before: 'critical' }, templates: [], lesson_history: {}, lesson_waiting: [], lessons: Object.fromEntries([...ROLES].map((role) => [role, []])), style: structuredClone(DEFAULT_STYLE), style_version: 0, default_project_folder: '', user_name: '', saved_dirs: [], disconnected_projects: [], multi_repo_projects: [] };
}

function fail(message) { throw appError(400, message); }
function object(value, name) { if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${name} must be an object`); return value; }
function text(value, name, maximum) { if (typeof value !== 'string') fail(`${name} must be text`); if (value.length > maximum) fail(`${name} is too long (maximum ${maximum} characters)`); return value; }

function tier(value, name = 'tier', allowTop = false) {
  const normalized = TIER_ALIASES[value] || value;
  if ((allowTop && normalized === 'top') || WORK_TIERS.includes(normalized)) return normalized;
  fail(`${name} must be one of ${[...WORK_TIERS, ...(allowTop ? ['top'] : [])].join(', ')}`);
}

function validateStyle(value) {
  const style = object(value, 'style');
  const result = {
    length: style.length, lists: style.lists, terms: style.terms,
    never_say: style.never_say, text: style.text,
  };
  if (!['short', 'balanced', 'thorough'].includes(result.length)) fail('style.length is invalid');
  if (!['prose', 'when-helpful', 'always'].includes(result.lists)) fail('style.lists is invalid');
  if (!['build-up', 'freely', 'avoid'].includes(result.terms)) fail('style.terms is invalid');
  if (!Array.isArray(result.never_say) || result.never_say.some((item) => typeof item !== 'string' || !item.trim())) fail('style.never_say must be a list of phrases');
  text(result.text, 'style.text', 2000);
  return result;
}

function validateSwitches(value, role) {
  if (value === undefined) return {};
  const switches = object(value, 'switches');
  const result = {};
  for (const key of ['save_every_step', 'full_tests_before_done']) {
    if (switches[key] !== undefined) {
      if (typeof switches[key] !== 'boolean') fail(`switches.${key} must be true or false`);
      result[key] = switches[key];
    }
  }
  if (switches.packages !== undefined) {
    if (!['ask', 'go', 'never'].includes(switches.packages)) fail('switches.packages is invalid');
    result.packages = switches.packages;
  }
  if (switches.unsettled !== undefined) {
    if (role !== 'worker') fail('switches.unsettled is only available to workers');
    if (!['ask', 'decide'].includes(switches.unsettled)) fail('switches.unsettled is invalid');
    result.unsettled = switches.unsettled;
  }
  if (switches.file_limit !== undefined) {
    if (!Number.isInteger(switches.file_limit) || switches.file_limit < 1) fail('switches.file_limit must be a positive integer');
    result.file_limit = switches.file_limit;
  }
  return result;
}

function validateTemplate(value, { updating = false } = {}) {
  const input = object(value, 'template');
  const role = input.role;
  if (!ROLES.has(role)) fail('template.role is invalid');
  const rawScope = input.scope;
  if (rawScope !== 'all' && (typeof rawScope !== 'string' || !rawScope.trim())) fail('template.scope must be all or a project path');
  const scope = rawScope === 'all' ? 'all' : normalizeProjectPath(rawScope);
  const result = {
    name: text(input.name, 'template.name', 200), role, scope,
    switches: validateSwitches(input.switches, role), text: text(input.text, 'template.text', 4000),
  };
  if (updating && input.in_use !== undefined) {
    if (typeof input.in_use !== 'boolean') fail('template.in_use must be true or false');
    result.in_use = input.in_use;
  }
  return result;
}

function switchSentences(switches) {
  const sentences = [];
  if (switches.save_every_step === true) sentences.push('Save your work after every step.');
  if (switches.save_every_step === false) sentences.push('Do not make an extra save after every step.');
  if (switches.full_tests_before_done === true) sentences.push('Run the whole test suite before reporting done.');
  if (switches.full_tests_before_done === false) sentences.push('Run the tests that fit the change before reporting done.');
  if (switches.packages === 'ask') sentences.push('Before installing a new package, ask whoever started you.');
  if (switches.packages === 'go') sentences.push('You may install a new package when the work needs it.');
  if (switches.packages === 'never') sentences.push('Do not install new packages.');
  if (switches.unsettled === 'ask') sentences.push('When the brief leaves something unsettled, ask the lead.');
  if (switches.unsettled === 'decide') sentences.push('When the brief leaves something unsettled, choose the best option, record the question, options, and pick in Choices as decided under the template, not asked, then keep going.');
  if (switches.file_limit) sentences.push(`Stop and ask before changing more than ${switches.file_limit} files.`);
  return sentences;
}

function renderStyle(style) {
  const length = { short: 'Be concise and cut anything that does not change the meaning.', balanced: 'Use enough detail to make the result easy to follow.', thorough: 'Explain the important reasoning and detail completely.' }[style.length];
  const lists = { prose: 'Prefer prose over lists and headings.', 'when-helpful': 'Use lists and headings when they help scanning.', always: 'Use lists and headings to organize the response.' }[style.lists];
  const terms = { 'build-up': "Use plain words when they work. Use a technical term only when it's truly needed, and then build up to it and ground it first. Don't add a term's name to something already said plainly.", freely: 'Use technical terms freely.', avoid: 'Avoid technical terms where plain language works.' }[style.terms];
  const never = style.never_say.length ? `Never say: ${style.never_say.map((phrase) => `“${phrase}”`).join(', ')}.` : '';
  return [length, lists, terms, never, style.text].filter(Boolean).join('\n');
}

function templateFor(settings, role, project) {
  const target = normalizeProjectPath(project);
  const candidates = settings.templates.filter((template) => template.role === role && template.in_use);
  return candidates.find((template) => template.scope !== 'all' && normalizeProjectPath(template.scope) === target) || candidates.find((template) => template.scope === 'all') || null;
}

function escalationSentences(escalation) {
  const effort = escalation.max_effort === 'max' ? 'max (GPT stops at xhigh, which is its highest)' : escalation.max_effort;
  const tier = escalation.max_tier[0].toUpperCase() + escalation.max_tier.slice(1);
  const sentences = [
    'A worker that came back wrong gets a rewritten brief and a fresh session; each step up comes after one failed try.',
    escalation.first === 'effort'
      ? `Raise effort first, one level at a time from the tier's own effort ("CLI default" counts as high), up to ${effort}, then move to the next tier and repeat, up to ${tier}. A tier's own effort setting is used as is, and a tier already at ${escalation.max_effort} or above takes no effort step.`
      : `Move up one tier at a time, up to ${tier}, at each tier's own effort; then raise effort at the top tier, one level at a time from its own effort ("CLI default" counts as high), up to ${effort}. A tier already at ${escalation.max_effort} or above takes no effort step.`,
  ];
  if (escalation.ask_before === 'critical' && escalation.max_tier === 'critical') sentences.push('Before moving a task to Critical, ask the lead, who asks the user.');
  if (escalation.ask_before === 'any') sentences.push('Before any step up, ask the lead, who asks the user.');
  if (escalation.ask_before === 'never') sentences.push('Do not stop to ask; at the limits, report the task as blocked.');
  sentences.push('A task still failing at the limits is reported as blocked.');
  return sentences;
}

// Spec "Your name": one optional line, at most 80 characters, no line breaks. Blank means
// agents keep saying "the user".
function validUserName(value) {
  if (typeof value !== 'string') fail('user_name must be text');
  const name = value.trim();
  if (name.length > 80) fail('user_name must be at most 80 characters');
  if (/[\u0000-\u001f\u007f]/.test(name)) fail('user_name must be one line');
  return name;
}

const validLessonText = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 300 && !/[\n\r\v\f\u0085\u2028\u2029]/.test(value);
function lessonLine(item) {
  return `- [${item.id}] ${item.text}${item.provider ? ` (only on ${PROVIDERS[item.provider].label})` : ''}${item.project ? ` (only in ${path.basename(item.project)})` : ''}${item.saved_by === 'user' ? ' (edited by the user)' : ''}`;
}
function lessonBlocks(settings, role, project, provider, preview = false) {
  const lessons = settings.lessons || {};
  const target = project === undefined ? undefined : normalizeProjectPath(project);
  const own = (lessons[role] || []).filter((item) => (preview || !item.provider || item.provider === provider) && ((preview && target === undefined) || !item.project || normalizeProjectPath(item.project) === target));
  const lines = [];
  if (own.length) lines.push('', `Lessons learned by earlier ${role}s, saved by agents. Follow them unless the rules above or the user's template below say otherwise. To change one, see "Lessons" in your rules.`, ...own.map(lessonLine));
  const keeps = role === 'lead' ? ['reviewer', 'verifier', 'mapper', 'designer', 'researcher'] : role === 'sub-lead' ? ['worker', 'researcher'] : [];
  for (const target of keeps) if (lessons[target]?.length) lines.push('', `Lessons you keep for ${target}s:`, ...lessons[target].map(lessonLine));
  return lines;
}

async function applyLesson(hub, card, saver, project, thread) {
  const allowed = { lead: ['lead', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'], 'sub-lead': ['sub-lead', 'worker', 'researcher'], worker: ['worker'], mapper: ['mapper'] };
  if (!allowed[saver]?.includes(card.for)) throw appError(422, `a ${saver} may not save lessons for ${card.for}s`);
  let result;
  await update(hub, (value) => {
    const list = value.lessons[card.for];
    const existing = list.find((item) => item.id === card.lesson);
    const elsewhere = [...ROLES].some((role) => role !== card.for && value.lessons[role].some((item) => item.id === card.lesson));
    if (card.action !== 'add' && !existing) {
      if (card.action === 'replace' || elsewhere) throw appError(422, `no lesson ${card.lesson} for ${card.for}s`);
      result = { id: card.lesson, changed: false }; return;
    }
    if (existing?.saved_by === 'user') throw appError(422, 'the user edited this lesson; agents leave it as it is');
    if (card.action === 'remove') { recordHistory(value, card.for, existing, 'agent', true); list.splice(list.indexOf(existing), 1); result = { id: existing.id, changed: true, snapshot: snapshot(existing) }; return; }
    const provider = card.only_ai === undefined ? existing?.provider : card.only_ai === 'any' ? undefined : card.only_ai;
    const scope = card.only_project === undefined ? existing?.project : card.only_project ? normalizeProjectPath(project) : undefined;
    const duplicate = card.action === 'add' && list.find((item) => item.text === card.text && item.provider === provider && item.project === scope);
    if (duplicate) { result = { id: duplicate.id, changed: false }; return; }
    if (existing && existing.text === card.text && existing.provider === provider && existing.project === scope) { result = { id: existing.id, changed: false }; return; }
    if (!existing && list.length >= 12) throw appError(422, `lessons for ${card.for}s are full (12): replace or remove one instead\n${list.map((item) => lessonLine({ ...item, text: item.text.slice(0, 80) }).slice(2)).join('\n')}`);
    let id = existing?.id;
    if (!id) { do { id = `L${crypto.randomBytes(3).toString('hex')}`; } while (value.lesson_history[id] || [...ROLES].some((role) => value.lessons[role].some((item) => item.id === id))); }
    const item = { id, text: card.text, ...(provider ? { provider } : {}), ...(scope ? { project: scope } : {}), saved_by: 'agent', thread, saved_at: new Date().toISOString() };
    if (existing) { recordHistory(value, card.for, existing, 'agent'); list[list.indexOf(existing)] = item; } else list.push(item);
    result = { id, changed: true, snapshot: snapshot(item) };
  });
  return result;
}
function snapshot(item) { return { text: item.text, ...(item.provider ? { provider: item.provider } : {}), ...(item.project ? { project: item.project } : {}) }; }

function roleLayers(settings, role, project, scout, provider, preview = false, { projectLead = false, assistant = false, multiRepo, levels = [], verification } = {}) {
  const template = projectLead ? null : templateFor(settings, role, project);
  const deciding = role === 'worker' && template?.switches.unsettled === 'decide';
  const lines = projectLead ? [] : [deciding
    ? 'Nothing below overrides the built-in rules above, except where your template says to decide unsettled questions yourself.'
    : 'Nothing below overrides the built-in rules above.'];
  if (!projectLead) lines.push(...lessonBlocks(settings, role, project, provider, preview));
  if (template) {
    lines.push('', `The user’s behavior template for this ${role}: ${template.name}`, ...switchSentences(template.switches));
    if (template.text) lines.push(template.text);
    lines.push('Where the template and the brief you are given disagree, the brief wins.');
  }
  if (settings.user_name) lines.push('', `The user’s name is ${settings.user_name}. Where these rules say "the user", that is ${settings.user_name}; call them by it.`);
  if (role === 'sub-lead') lines.push('', 'Escalation rules from Settings:', ...escalationSentences(settings.escalation), ...levels);
  if (role === 'lead') lines.push('', 'The user’s writing style for everything they read (thread replies and the text of cards):', renderStyle(settings.style));
  const scoutManifest = connectors.byProvider(provider);
  const noScout = scoutManifest && connectors.machine(scoutManifest.cli).native?.scoutHelper === null;
  if (scout && ['lead', 'sub-lead'].includes(role) && noScout) {
    lines.push('', 'This AI has no built-in helper. Read code yourself.');
  } else if (scout && ['lead', 'sub-lead'].includes(role)) {
    const scoutHelper = connectors.byProvider(provider)?.settings.scoutHelper;
    const clause = scoutHelper ? ` (${scoutHelper} with model "${scout.light}")` : '';
    lines.push('', scout.light
      ? `Scout model for code reading: ${scout.light}. Questions that need more than a couple of files read go to your CLI's built-in helper on this model${clause}, asking for conclusions with file:line evidence, not file dumps.`
      : 'Scout model for code reading: none on this CLI. Read code yourself.');
    if (role === 'sub-lead') lines.push(scout.heavy
      ? `Scout for bigger worker changes (200 to 800 lines): ${scout.heavy}.`
      : 'Scout for bigger worker changes: none on this CLI.');
  }
  if (['lead', 'sub-lead'].includes(role) && ['quick', 'skip'].includes(verification)) lines.push('', `Verification level for this thread: ${verification}. Follow the ${verification === 'quick' ? 'Quick' : 'Skip'} verification rules in your role instructions.`);
  if (ROLE_REPO_LAW.has(role) && !projectLead && !assistant && typeof project === 'string' && project && project !== 'all') {
    if (project.startsWith('multi:') || multiRepo) {
      const repos = multiRepo?.repos ?? settings.multi_repo_projects?.find(group => `multi:${group.id}` === project)?.repos ?? [];
      const configured = repos.map(repo => ({ alias: repo.alias, law: projectRepoLawFor(settings, repo.path) })).filter(repo => repo.law !== null);
      if (configured.length) lines.push('', 'Configured repo law files for this multi-repo workspace (use only the configured file for each listed repository, no fallback to CONTRIBUTING.md; unlisted repositories use the default CONTRIBUTING.md lookup):', ...configured.map(repo => `- ${repo.alias}: ${repo.law}`));
    } else {
      const law = projectRepoLawFor(settings, project);
      if (law !== null) lines.push('', `Configured repo law file for this repository: ${law} (use only this file, no fallback to CONTRIBUTING.md).`);
    }
  }
  return { text: lines.join('\n').trimStart(), template };
}

function fullPrompt(hub, settings, role, project) {
  if (!ROLES.has(role)) fail('role is invalid');
  const header = ROLE_CARD_FILES[role].length
    ? 'Your role rules and card rules are below, already loaded: do not read these files again unless this text is no longer in your context.'
    : 'Your role rules are below, already loaded: do not read these files again unless this text is no longer in your context.';
  const files = [`[full text of protocol/app/${role}.md]`, ...(ROLE_REALISM.has(role) ? ['[full text of protocol/app/realism.md]'] : []), ...(ROLE_REPO_LAW.has(role) ? ['[full text of protocol/app/repo-law.md]'] : []), ...ROLE_CARD_FILES[role].map((file) => `[full text of protocol/app/${file}]`)];
  return `Role: ${role}\n${header} \`<root>\` is \`${hub.root}\`.\n\n${files.join('\n')}\n\n${roleLayers(settings, role, project, undefined, undefined, true).text}`;
}

function assertFits(settings) {
  const projects = new Set([undefined, ...Object.keys(settings.project_repo_law || {}), ...(settings.multi_repo_projects || []).map(g => `multi:${g.id}`)]);
  for (const template of settings.templates) if (template.scope !== 'all') projects.add(template.scope);
  for (const role of ROLES) for (const project of projects) {
    if (roleLayers({ ...settings, lessons: {} }, role, project, { light: 'x'.repeat(MODEL_MAX), heavy: 'x'.repeat(MODEL_MAX) }, connectors.list().find(m => m.settings.scoutHelper)?.provider).text.length > 12000) fail('the composed role instructions exceed 12000 characters');
  }
}

function normalizeProjectMap(raw, accept, preferNormalized = false) {
  const out = {};
  if (!raw || typeof raw !== 'object' || (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (!key || !accept(key, value)) continue;
    const normalized = normalizeProjectPath(key);
    if (!preferNormalized || !Object.hasOwn(out, normalized) || key === normalized) Object.defineProperty(out, normalized, { value, writable: true, enumerable: true, configurable: true });
  }
  return out;
}

function normalize(saved) {
  if (!saved) return defaults();
  const base = defaults();
  const accounts = [];
  const seen = new Set();
  for (const item of Array.isArray(saved.accounts) ? saved.accounts : []) {
    if (!item || !Object.hasOwn(PROVIDERS, item.provider) || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(item.id || '') || seen.has(item.id) || (item.id.startsWith('default-') && item.id !== `default-${item.provider}`) || typeof item.name !== 'string' || !item.name.trim() || !Object.hasOwn(PLANS[item.provider] || {}, item.plan) || (item.weight !== undefined && (typeof item.weight !== 'number' || !Number.isFinite(item.weight) || item.weight <= 0)) || (item.paused !== undefined && typeof item.paused !== 'boolean')) continue;
    seen.add(item.id);
    accounts.push({ id: item.id, provider: item.provider, name: item.name, plan: item.plan, weight: item.weight ?? PLANS[item.provider][item.plan], paused: item.paused ?? false });
  }
  const retired = Array.isArray(saved.retired_accounts) ? saved.retired_accounts.filter((id) => typeof id === 'string') : [];
  for (const account of base.accounts) if (!seen.has(account.id) && !retired.includes(account.id)) accounts.push(account);
  const balancing = {};
  for (const key of BALANCING) balancing[key] = validBalancing(key, saved[key]) ? saved[key] : base[key];
  if (saved.held_back && typeof saved.held_back === 'object') {
    const migrated = { ...saved.held_back };
    for (const role of ['designer', 'researcher']) if (!Object.hasOwn(migrated, role)) migrated[role] = base.held_back[role];
    if (validBalancing('held_back', migrated)) balancing.held_back = migrated;
  }
  const orderSeen = Array.isArray(saved.worker_order_seen) ? saved.worker_order_seen.filter((provider) => Object.hasOwn(PROVIDERS, provider)) : connectors.list().filter(m => m.placement.seenByDefault).map(m => m.provider);
  balancing.worker_order = [...balancing.worker_order, ...Object.keys(PROVIDERS).filter((provider) => !balancing.worker_order.includes(provider) && !orderSeen.includes(provider) && connectors.byProvider(provider).placement.addOnMigration)];
  if (!validBalancing('save_for_leads', saved.save_for_leads) && typeof saved.save_claude_for_leads === 'boolean') balancing.save_for_leads = saved.save_claude_for_leads;
  const lessons = Object.fromEntries([...ROLES].map((role) => [role, []]));
  const ids = new Set();
  for (const role of ROLES) for (const item of Array.isArray(saved.lessons?.[role]) ? saved.lessons[role] : []) {
    if (!item || typeof item.id !== 'string' || !/^L[0-9a-f]{6}$/.test(item.id) || ids.has(item.id) || !validLessonText(item.text) || !['agent', 'user'].includes(item.saved_by) || typeof item.saved_at !== 'string' || !Number.isFinite(Date.parse(item.saved_at)) || (item.provider !== undefined && (typeof item.provider !== 'string' || !Object.hasOwn(PROVIDERS, item.provider))) || (item.project !== undefined && (typeof item.project !== 'string' || !item.project)) || (item.thread !== undefined && (typeof item.thread !== 'string' || !item.thread))) continue;
    if (lessons[role].length >= 12) break;
    ids.add(item.id);
    lessons[role].push({ id: item.id, text: item.text, ...(item.provider !== undefined ? { provider: item.provider } : {}), ...(item.project !== undefined ? { project: normalizeProjectPath(item.project) } : {}), saved_by: item.saved_by, ...(item.thread !== undefined ? { thread: item.thread } : {}), saved_at: item.saved_at, ...(validTime(item.kept_at) ? { kept_at: item.kept_at } : {}) });
  }
  const lesson_history = {};
  for (const [id, entry] of Object.entries(saved.lesson_history || {})) {
    if (!/^L[0-9a-f]{6}$/.test(id) || !entry || !ROLES.has(entry.role) || !Array.isArray(entry.versions)) continue;
    const current = lessons[entry.role].some((item) => item.id === id);
    const removed = entry.removed && validTime(entry.removed.at) && ['agent', 'user'].includes(entry.removed.by) && !current ? { at: entry.removed.at, by: entry.removed.by } : undefined;
    if (!current && !removed) continue;
    const vids = new Set();
    const versions = entry.versions.filter((v) => validFields(v) && typeof v.vid === 'string' && v.vid && !vids.has(v.vid) && validTime(v.changed_at) && ['agent', 'user'].includes(v.changed_by) && vids.add(v.vid)).slice(-HISTORY_MAX).map((v) => ({ ...fields(v), vid: v.vid, changed_at: v.changed_at, changed_by: v.changed_by }));
    if (versions.length) lesson_history[id] = { role: entry.role, versions, ...(removed ? { removed } : {}) };
  }
  trimRemoved(lesson_history);
  const lesson_waiting = [];
  const waitingKeys = new Set(), wids = new Set();
  for (const item of Array.isArray(saved.lesson_waiting) ? saved.lesson_waiting : []) {
    if (!item || !ROLES.has(item.role) || !validFields(item) || !['file', 'handoff'].includes(item.source) || !validTime(item.received_at) || typeof item.wid !== 'string' || !item.wid || wids.has(item.wid) || waitingKeys.has(matchKey(item.role, item))) continue;
    wids.add(item.wid); waitingKeys.add(matchKey(item.role, item));
    lesson_waiting.push({ role: item.role, ...fields(item), source: item.source, received_at: item.received_at, wid: item.wid });
  }
  return {
    command_expiry_minutes: COMMAND_EXPIRY_OPTIONS.includes(saved.command_expiry_minutes) ? saved.command_expiry_minutes : 60,
    agent_updates: { enabled: typeof saved.agent_updates?.enabled === 'boolean' ? saved.agent_updates.enabled : true },
    auto_update: { enabled: typeof saved.auto_update?.enabled === 'boolean' ? saved.auto_update.enabled : false, channel: ['main', 'release'].includes(saved.auto_update?.channel) ? saved.auto_update.channel : 'release' },
    background: require('./background.js').normalizeMetadata(saved.background),
    theme: require('./theme.js').normalizeTheme(saved?.theme),
    harnesses: Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, typeof saved.harnesses?.[p] === 'boolean' ? saved.harnesses[p] : true])),
    onboarding_done: typeof saved.onboarding_done === 'boolean' ? saved.onboarding_done : true,
    lessons, lesson_history, lesson_waiting,
    lead_names: Array.isArray(saved.lead_names) ? saved.lead_names : [],
    lead_name_list: LIST_KEYS.includes(saved.lead_name_list) ? saved.lead_name_list : (Array.isArray(saved.lead_names) && saved.lead_names.length ? 'custom' : 'greek'),
    worker_order_seen: Object.keys(PROVIDERS),
    agy_order_split: saved.agy_order_split === true,
    accounts, retired_accounts: retired, ...balancing,
    permission_mode: 'bypass',
    compaction_limits: compactionLimits(saved.compaction_limits),
    shared_tools_repo: typeof saved.shared_tools_repo === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(saved.shared_tools_repo) ? saved.shared_tools_repo : null,
    codex_mode: 'unrestricted',
    aside_access: 'full',
    assistant: saved.assistant === 'on' ? 'on' : 'off',
    project_leads: saved.project_leads === 'on' ? 'on' : 'off',
    auto_merge: saved.auto_merge === 'on' ? 'on' : 'off',
    auto_merge_delete_branch: saved.auto_merge_delete_branch === 'on' ? 'on' : 'off',
    tool_steps: saved.tool_steps === 'show' ? 'show' : 'hide',
    project_verification: (() => {
      const raw = saved.project_verification && typeof saved.project_verification === 'object' && !Array.isArray(saved.project_verification) ? saved.project_verification : {};
      const out = {};
      for (const [key, value] of Object.entries(raw)) {
        if (!key || (value !== 'quick' && value !== 'skip')) continue;
        const normalized = normalizeProjectPath(key);
        if (!Object.hasOwn(out, normalized) || key === normalized) out[normalized] = value;
      }
      return out;
    })(),
    project_repo_law: (() => {
      const out = {};
      const raw = saved.project_repo_law;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
      for (const [key, value] of Object.entries(raw)) {
        const normalized = normalizeProjectPath(key), parsed = normalizeRepoLawPath(value);
        if (!key || key.startsWith('multi:') || !normalized || normalized.startsWith('multi:') || !parsed.ok || parsed.value === null) continue;
        if (!Object.hasOwn(out, normalized) || key === normalized) Object.defineProperty(out, normalized, { value: parsed.value, writable: true, enumerable: true, configurable: true });
      }
      return out;
    })(),
    project_base_branch: normalizeProjectMap(saved.project_base_branch, (key, value) => !key.startsWith('multi:') && typeof value === 'string' && !!value),
    project_pr_ci_wait: normalizeProjectMap(saved.project_pr_ci_wait, (key, value) => value === 'wait' || value === 'no-wait', true),
    project_ci_seen: normalizeProjectMap(saved.project_ci_seen, (key, value) => !key.startsWith('multi:') && value === true),
    review_families: ['both', ...connectors.list().filter(m => m.settings.reviewFamily).map(m => m.provider)].includes(saved.review_families) ? saved.review_families : 'both',
    other_agents: Object.fromEntries(Object.keys(base.other_agents).map(k => [k, WORK_TIERS.includes(saved.other_agents?.[k]) ? saved.other_agents[k] : base.other_agents[k]])),
    provider_orders: Object.fromEntries(Object.keys(base.provider_orders).map(k => [k, validProviderOrder(saved.provider_orders?.[k], { allowAny: LEAD_FAMILY_ROLES.includes(k) }) ? saved.provider_orders[k] : base.provider_orders[k]])),
    lead_tier_notice_dismissed: Boolean(saved.lead_tier_notice_dismissed),
    escalation: Object.fromEntries(Object.entries(ESCALATION_VALUES).map(([key, allowed]) => [key, allowed.includes(saved.escalation?.[key]) ? saved.escalation[key] : base.escalation[key]])),
    templates: Array.isArray(saved.templates)
      ? saved.templates.map((template) => (template && typeof template === 'object' && typeof template.scope === 'string' && template.scope !== 'all' ? { ...template, scope: normalizeProjectPath(template.scope) } : template))
      : [],
    style: saved.style ? validateStyle(saved.style) : base.style,
    style_version: Number.isInteger(saved.style_version) && saved.style_version >= 0 ? saved.style_version : 0,
    default_project_folder: typeof saved.default_project_folder === 'string' ? saved.default_project_folder : '',
    user_name: (() => { try { return validUserName(saved.user_name ?? ''); } catch { return ''; } })(),
    disconnected_projects: (() => {
      const seen = new Set();
      return (Array.isArray(saved.disconnected_projects) ? saved.disconnected_projects : []).flatMap((entry) => {
        if (!entry || typeof entry.machine !== 'string' || !entry.machine.trim() || typeof entry.path !== 'string' || !entry.path.trim()) return [];
        const item = { machine: entry.machine.trim(), path: normalizeProjectPath(entry.path.trim()) };
        const key = projectKey(item.machine, item.path); if (seen.has(key)) return []; seen.add(key); return [item];
      });
    })(),
    project_lead_generations: Array.isArray(saved.project_lead_generations) ? saved.project_lead_generations.filter(e => e && typeof e.machine === 'string' && typeof e.path === 'string' && Number.isSafeInteger(e.generation) && e.generation > 0 && validTime(e.started_at)).map(e => ({ machine: e.machine, path: normalizeProjectPath(e.path), generation: e.generation, started_at: e.started_at })) : [],
    multi_repo_projects: Array.isArray(saved.multi_repo_projects) ? saved.multi_repo_projects : [],
    saved_dirs: Array.isArray(saved.saved_dirs)
      ? saved.saved_dirs.map((entry) => (entry && typeof entry === 'object' && typeof entry.path === 'string' ? { ...entry, path: normalizeProjectPath(entry.path) } : entry))
      : [],
  };
}


function isLessonStale(item, now = Date.now()) { return now - Math.max(Date.parse(item.saved_at), validTime(item.kept_at) ? Date.parse(item.kept_at) : -Infinity) >= STALE_DAYS * 86400000; }
const validTime = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
function validFields(v) {
  return v && validLessonText(v.text) && ['agent', 'user'].includes(v.saved_by) && validTime(v.saved_at) && (v.provider === undefined || typeof v.provider === 'string' && Object.hasOwn(PROVIDERS, v.provider)) && (v.project === undefined || typeof v.project === 'string' && !!v.project) && (v.thread === undefined || typeof v.thread === 'string' && !!v.thread);
}
function fields(v) { return { text: v.text, ...(v.provider !== undefined ? { provider: v.provider } : {}), ...(v.project !== undefined ? { project: normalizeProjectPath(v.project) } : {}), saved_by: v.saved_by, ...(v.thread !== undefined ? { thread: v.thread } : {}), saved_at: v.saved_at, ...(validTime(v.kept_at) ? { kept_at: v.kept_at } : {}) }; }
function randomId() { return crypto.randomBytes(16).toString('hex'); }
function newLessonId(value) { let id; do { id = `L${crypto.randomBytes(3).toString('hex')}`; } while (value.lesson_history[id] || [...ROLES].some((r) => value.lessons[r].some((l) => l.id === id))); return id; }
function trimRemoved(history) { const removed = Object.entries(history).filter(([, e]) => e.removed).sort((a, b) => Date.parse(a[1].removed.at) - Date.parse(b[1].removed.at)); while (removed.length > REMOVED_MAX) delete history[removed.shift()[0]]; }
function recordHistory(value, role, item, by, remove = false) {
  const entry = value.lesson_history[item.id] ||= { role, versions: [] };
  let vid; do { vid = randomId(); } while (entry.versions.some((v) => v.vid === vid));
  const now = new Date().toISOString(); entry.versions.push({ ...fields(item), vid, changed_at: now, changed_by: by });
  entry.versions = entry.versions.slice(-HISTORY_MAX);
  if (remove) { entry.removed = { at: now, by }; trimRemoved(value.lesson_history); }
}
function matchKey(role, item) { return JSON.stringify([role, item.text.trim(), item.provider || null, item.project ? normalizeProjectPath(item.project) : null]); }
function matchesCurrent(value, role, item) { const key = matchKey(role, item); return value.lessons[role].some((l) => matchKey(role, l) === key); }
function addIncoming(value, role, item) { const { thread, ...rest } = fields(item); value.lessons[role].push({ id: newLessonId(value), ...rest, ...(thread ? { thread } : {}), kept_at: new Date().toISOString() }); }
function mergeLessons(value, incoming, opts) {
  const counts = { added: 0, skipped: 0, invalid: 0, unknown_project: 0, waiting: 0 };
  for (const raw of incoming) {
    if (!raw || !ROLES.has(raw.role) || (opts.source === 'handoff' && raw.project !== undefined && raw.project !== true)) { counts.invalid++; continue; }
    const item = { ...raw, ...(raw.project === true && opts.source === 'handoff' ? { project: normalizeProjectPath(opts.targetProject) } : typeof raw.project === 'string' ? { project: normalizeProjectPath(raw.project) } : {}) };
    if (!validFields(item) || (raw.project === true && !opts.targetProject)) { counts.invalid++; continue; }
    if (opts.source === 'file' && item.project && !(opts.known || []).includes(item.project)) { counts.unknown_project++; continue; }
    if (opts.source === 'file') delete item.thread;
    const key = matchKey(item.role, item);
    if (matchesCurrent(value, item.role, item) || Object.values(value.lesson_history).some((e) => e.role === item.role && e.versions.some((v) => matchKey(item.role, v) === key)) || value.lesson_waiting.some((v) => matchKey(v.role, v) === key)) { counts.skipped++; continue; }
    if (value.lessons[item.role].length < 12) { addIncoming(value, item.role, item); counts.added++; }
    else { let wid; do { wid = randomId(); } while (value.lesson_waiting.some((v) => v.wid === wid)); value.lesson_waiting.push({ role: item.role, ...fields(item), source: opts.source, received_at: new Date().toISOString(), wid }); counts.waiting++; }
  }
  return counts;
}
async function mergeIncoming(hub, incoming, opts) { const projects = opts.source === 'file' && !opts.known ? await hub.projects() : null; let result; await update(hub, (value) => { result = mergeLessons(value, incoming, { ...opts, known: opts.known || (projects && knownProjects(projects, value)) }); }); return result; }
function exportLessons(value) { return { format: 'wheelchair-lessons', version: 1, exported_at: new Date().toISOString(), lessons: Object.fromEntries([...ROLES].map((role) => [role, value.lessons[role].map((item) => { const { thread, ...rest } = fields(item); return rest; })])) }; }
async function restoreLesson(hub, role, id, vid) {
  return update(hub, (value) => {
    const entry = value.lesson_history[id], list = value.lessons[role], current = list?.find((l) => l.id === id);
    const version = entry?.role === role ? (vid === undefined && entry.removed ? entry.versions.at(-1) : entry.versions.find((v) => v.vid === vid)) : null;
    if (!version || (!current && !entry.removed)) throw appError(409, 'This lesson changed; reload to see its history');
    if (!current && list.length >= 12) throw appError(422, `${role[0].toUpperCase() + role.slice(1)} lessons are full (12): remove one before restoring`);
    if (current && current.saved_by === 'user' && ['text', 'provider', 'project', 'thread'].every((k) => current[k] === version[k])) return;
    if (current) recordHistory(value, role, current, 'user');
    const item = { id, text: version.text, ...(version.provider ? { provider: version.provider } : {}), ...(version.project ? { project: version.project } : {}), ...(version.thread ? { thread: version.thread } : {}), saved_by: 'user', saved_at: new Date().toISOString() };
    if (current) list[list.indexOf(current)] = item; else list.push(item);
    delete entry.removed;
  });
}
async function keepLesson(hub, role, id) { return update(hub, (value) => { const item = value.lessons[role]?.find((l) => l.id === id); if (!item) throw appError(409, 'This lesson changed; reload to see its history'); item.kept_at = new Date().toISOString(); }); }
async function waitingAction(hub, role, wid, action) { let result; const value = await update(hub, (s) => { const index = s.lesson_waiting.findIndex((v) => v.role === role && v.wid === wid); if (index < 0) throw appError(409, 'This lesson changed; reload to see its history'); const item = s.lesson_waiting[index]; if (action === 'discard') result = 'discarded'; else if (action !== 'add') throw appError(400, 'invalid waiting action'); else if (matchesCurrent(s, role, item)) result = 'already'; else { if (s.lessons[role].length >= 12) throw appError(422, 'Remove one first'); addIncoming(s, role, item); result = 'added'; } s.lesson_waiting.splice(index, 1); }); return { value, result }; }

function validBalancing(key, value) {
  if (key === 'lead_order' || key === 'worker_order') return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every((v, i) => isSelection(v) || (key === 'lead_order' && v === 'any' && i === value.length - 1));
  if (key === 'held_back') {
    const roles = ['worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'];
    return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Reflect.ownKeys(value).length === roles.length && roles.every((role) => Object.hasOwn(value, role) && typeof value[role] === 'boolean');
  }
  if (key === 'within') return ['soonest', 'spread', 'one'].includes(value);
  if (key === 'save_for_leads') return typeof value === 'boolean';
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

// Spec "Hub", State: the project folders a template scope may name are the repos threads have
// used (projects.json) plus every saved directory's path.
function knownProjects(projects, settings) {
  return [...new Set([...projects.filter(p => typeof p === 'string' && !p.startsWith('multi:')), ...settings.saved_dirs.map((entry) => entry.path).filter(p => typeof p === 'string' && !p.startsWith('multi:')), ...(settings.multi_repo_projects || []).map(p => `multi:${p.id}`)])];
}

async function canonicalMachine(hub, machine, machines) {
  const name = String(machine || 'hub').trim() || 'hub';
  if (machines === undefined) machines = typeof hub?.state?.machines === 'function' ? await hub.state.machines() : null;
  if (!machines || typeof hub?.state?.resolveMachine !== 'function') return name;
  const entry = await hub.state.resolveMachine(machines, name);
  const local = await hub.state.resolveMachine(machines, 'hub');
  if (name === 'hub' || (entry && entry === local)) return 'hub';
  return entry ? entry.name || Object.keys(machines).find((key) => machines[key] === entry) || name : name;
}
function projectKey(machine, project) { return JSON.stringify([machine, normalizeProjectPath(project || '')]); }
function isDisconnected(value, machine, project) { return (value?.disconnected_projects || []).some((item) => projectKey(item.machine, item.path) === projectKey(machine, project)); }
async function projectAdmission(hub, machine, project) {
  if (!project) return;
  const canonical = await canonicalMachine(hub, machine);
  if (hub?.removingProjects?.has(projectKey(canonical, project))) throw appError(409, 'This project is being removed');
  const value = typeof hub?.state?.settings === 'function' ? await load(hub) : {};
  if (isDisconnected(value, canonical, project)) throw appError(409, 'This project is disconnected; add its folder again to reconnect it');
}
async function withProject(hub, machine, project, fn) {
  const canonical = await canonicalMachine(hub, machine);
  const key = projectKey(canonical, project);
  return typeof hub?.withProject === 'function' ? hub.withProject(key, fn) : fn();
}
async function withProjectDispatch(hub, machine, project, fn) {
  const canonical = await canonicalMachine(hub, machine);
  const key = projectKey(canonical, project);
  return typeof hub?.withProjectDispatch === 'function' ? hub.withProjectDispatch(key, fn) : fn();
}

async function upgradeAgyOrder(hub, saved, value) {
  if (!saved || saved.agy_order_split === true) { value.agy_order_split = true; return; }
  let pins;
  try { pins = await modelsCached(hub); } catch { return; }
  if (pins?.malformed) return;
  const moved = Object.values(pins?.[THIRD_PARTY_KEY] || {}).some(cell => cell?.model && !cell.unresolved);
  if (moved) {
    const insert = order => {
      if (!Array.isArray(order) || !order.includes(PHYSICAL_PROVIDER) || order.includes(THIRD_PARTY_KEY)) return order;
      const next = order.slice();
      next.splice(next.indexOf(PHYSICAL_PROVIDER), 0, THIRD_PARTY_KEY);
      return next;
    };
    value.lead_order = insert(value.lead_order);
    value.worker_order = insert(value.worker_order);
    for (const role of Object.keys(value.provider_orders)) value.provider_orders[role] = insert(value.provider_orders[role]);
  }
  value.agy_order_split = true;
}

async function load(hub) {
  const saved = await hub.state.settings(null);
  if (!saved || saved.agy_order_split === true || typeof hub?.state?.updateSettings !== 'function') return normalize(saved);
  return hub.state.updateSettings(async (current) => {
    const value = normalize(current);
    await upgradeAgyOrder(hub, current, value);
    return value;
  });
}

async function save(hub, settings) { assertFits(settings); await hub.state.saveSettings(settings); return settings; }

// Keep normalization, validation, and the write in State's one read-modify-write queue.
// A rejected change never reaches atomicWrite, so the prior settings file remains intact.
async function update(hub, change) {
  const result = await hub.state.updateSettings(async (saved) => {
    const value = normalize(saved);
    await upgradeAgyOrder(hub, saved, value);
    await change(value);
    assertFits(value);
    return value;
  });
  hub.bumpSettingsRevision?.('settings');
  return result;
}

async function recordProjectCiSeen(hub, repoPaths) {
  const paths = [...new Set(repoPaths.filter(p => typeof p === 'string' && p).map(normalizeProjectPath).filter(p => !p.startsWith('multi:')))];
  const current = await load(hub);
  if (paths.every(p => projectCiSeenFor(current, p))) return;
  await update(hub, value => {
    for (const p of paths) if (!projectCiSeenFor(value, p)) Object.defineProperty(value.project_ci_seen, p, { value: true, writable: true, enumerable: true, configurable: true });
  });
}

async function listMultiRepoProjects(hub) { return (await load(hub)).multi_repo_projects; }
async function getMultiRepoProject(hub, id) { return (await listMultiRepoProjects(hub)).find(p => p.id === id) || null; }
async function createMultiRepoProject(hub, project) { await update(hub, value => { if (value.multi_repo_projects.some(p => p.machine === project.machine && p.name.toLowerCase() === project.name.toLowerCase())) throw appError(400, 'name already exists on this machine'); value.multi_repo_projects.push(project); }); return project; }
async function updateMultiRepoProject(hub, id, project) { await update(hub, value => { const i = value.multi_repo_projects.findIndex(p => p.id === id); if (i < 0) throw appError(404, 'project not found'); if (value.multi_repo_projects.some(p => p.id !== id && p.machine === project.machine && p.name.toLowerCase() === project.name.toLowerCase())) throw appError(400, 'name already exists on this machine'); value.multi_repo_projects[i] = project; }); return project; }
async function deleteMultiRepoProject(hub, id) { let removed; await update(hub, value => { const i = value.multi_repo_projects.findIndex(p => p.id === id); if (i < 0) throw appError(404, 'project not found'); [removed] = value.multi_repo_projects.splice(i, 1); }); return removed; }

const MODEL_MUTATING = new Set(['set', 'skip', 'init', 'reset']);
const MODEL_DYNAMIC = new Set(['agy-refresh', 'agy-catalog', 'agy-launch']);
const MODEL_CACHE_MAX = 512;
const modelCache = new Map();
let modelCacheEpoch = 0;

function fileStatSig(filePath) {
  try {
    const st = fs.statSync(filePath, { bigint: true });
    return `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
  } catch {
    return '-';
  }
}

function modelCacheKey(hub, args) {
  if (!Array.isArray(args) || !args.length) return null;
  if (MODEL_MUTATING.has(args[0]) || MODEL_DYNAMIC.has(args[0])) return null;
  const agyEnv = process.env.WHEELCHAIR_AGY;
  const agyDisabled = agyEnv === '';
  const isShowUncached = args.length === 2 && args[0] === 'show' && args[1] === '--json';
  if (isShowUncached && !agyDisabled) return null;

  const modelsPath = process.env.WHEELCHAIR_MODELS || path.join(os.homedir(), '.wheelchair', 'models');
  const modelsV2Path = `${modelsPath}.v2`;
  const cachePath = process.env.WHEELCHAIR_MODELS_CACHE
    || path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'models_cache.json');
  const registryPath = process.env.WHEELCHAIR_REGISTRY || path.join(hub.root, 'connectors', 'registry.json');
  const agyModelsPath = path.join(path.dirname(path.resolve(modelsPath)), 'agy-models.json');
  const agyFailedPath = `${agyModelsPath}.failed`;
  const kimiConfigPath = process.env.WHEELCHAIR_KIMI_CONFIG || path.join(os.homedir(), '.kimi-code', 'config.toml');

  const modelsV2Sig = fileStatSig(modelsV2Path);
  const agyModelsSig = fileStatSig(agyModelsPath);
  if (!agyDisabled && agyModelsSig === '-') return null;

  return JSON.stringify([
    hub.root, fileStatSig(path.join(hub.root, 'codex', 'model.sh')),
    agyEnv ?? null,
    modelsPath, fileStatSig(modelsPath),
    modelsV2Sig,
    cachePath, fileStatSig(cachePath),
    registryPath, fileStatSig(registryPath),
    agyModelsSig, fileStatSig(agyFailedPath),
    kimiConfigPath, fileStatSig(kimiConfigPath),
    args,
  ]);
}

async function modelCommand(hub, args) {
  const script = path.join(hub.root, 'codex', 'model.sh');
  if (Array.isArray(args) && args.length === 1 && args[0] === 'agy-refresh' && process.env.WHEELCHAIR_AGY === '') {
    return { stdout: '', stderr: '' };
  }
  if (Array.isArray(args) && MODEL_MUTATING.has(args[0])) {
    modelCacheEpoch++;
    modelCache.clear();
    try {
      return await execFileAsync(script, args, { encoding: 'utf8' });
    } finally {
      modelCacheEpoch++;
      modelCache.clear();
    }
  }
  const key = modelCacheKey(hub, args);
  if (key !== null) {
    const cached = modelCache.get(key);
    if (cached) {
      if (cached.ok) return { stdout: cached.stdout, stderr: cached.stderr };
      const err = new Error(cached.message);
      err.code = cached.code;
      err.stdout = cached.stdout;
      err.stderr = cached.stderr;
      throw err;
    }
  }
  const epoch = modelCacheEpoch;
  try {
    const result = await execFileAsync(script, args, { encoding: 'utf8' });
    if (key !== null && epoch === modelCacheEpoch) {
      if (modelCache.size >= MODEL_CACHE_MAX) modelCache.clear();
      modelCache.set(key, { ok: true, stdout: result.stdout, stderr: result.stderr });
    }
    return result;
  } catch (error) {
    if (key !== null && epoch === modelCacheEpoch && (error.code === 3 || error.code === 4)) {
      if (modelCache.size >= MODEL_CACHE_MAX) modelCache.clear();
      modelCache.set(key, { ok: false, code: error.code, message: error.message, stdout: error.stdout || '', stderr: error.stderr || '' });
    }
    throw error;
  }
}

async function models(hub) { return JSON.parse((await modelCommand(hub, ['show', '--json'])).stdout); }
async function modelsCached(hub) { return JSON.parse((await modelCommand(hub, ['show', '--json', '--cached-agy'])).stdout); }
async function headsUp(hub) { return JSON.parse((await modelCommand(hub, ['check', '--json'])).stdout); }

// The provider whose models list their own levels (the one `model.sh levels` answers for).
function levelTool() { return connectors.list().find((m) => m.settings.modelOptions?.listedKey === 'agy_visible'); }

// A model's levels from the saved list: [] when it has none, null when they are unknown.
async function modelLevels(hub, provider, model) {
  try { return (await modelCommand(hub, ['levels', provider, model])).stdout.split('\n').filter(Boolean); }
  catch (error) { if (error.code === 4) return null; throw error; }
}

// `<base>-<level>` of a level group (two or more levels) is the base at that level; an
// effort given with it wins.
async function normalizeLevelModel(hub, provider, model, effort) {
  const suffixed = /^(.+)-(low|medium|high|xhigh|max)$/.exec(model);
  if (suffixed && (await modelLevels(hub, provider, suffixed[1]))?.length >= 2) return { model: suffixed[1], effort: effort || suffixed[2] };
  return { model, effort };
}

// The sub-lead's per-tier level lines, empty when this provider cannot take workers or has
// no tier cell set.
async function levelLines(hub, settings) {
  const tool = levelTool();
  if (!tool || !settings.harnesses[tool.provider] || !settings.worker_order.includes(tool.provider)) return [];
  const read = async (args) => {
    try { return (await modelCommand(hub, args)).stdout.trim(); }
    catch (error) { if (error.code === 3) return null; throw error; }
  };
  const cells = async () => {
    const found = [];
    for (const slot of WORK_TIERS) {
      const model = await read([tool.provider, slot]);
      if (model) found.push({ slot, model });
    }
    return found;
  };
  try { await modelCommand(hub, ['agy-refresh']); } catch {}
  const lines = [];
  for (const { slot, model } of await cells()) {
    const levels = await modelLevels(hub, tool.provider, model);
    const has = levels === null ? 'levels unknown' : levels.length ? `levels ${levels.join(', ')}` : 'takes no effort';
    const effort = await read(['effort', tool.provider, slot]);
    lines.push(`${tool.label} ${slot[0].toUpperCase()}${slot.slice(1)}: ${model}, ${has}, set to ${effort || 'CLI default'}`);
  }
  if (!lines.length) return [];
  lines.push(`On ${tool.label}, a tier's highest listed level is its highest effort: once a worker ran there, or the model takes no effort, the next step moves tier if a higher tier is allowed; otherwise report the task blocked.`);
  return lines;
}

function agyFamily(value) {
  return typeof value === 'string' ? value.trim().match(/^(gemini|claude|gpt)(?:[-\s]|$)/i)?.[1].toLowerCase() || null : null;
}

function agyCatalogMap(localRows = [], remoteRows = []) {
  const byId = new Map();
  for (const row of [...(Array.isArray(localRows) ? localRows : []), ...(Array.isArray(remoteRows) ? remoteRows : [])]) {
    if (!row || typeof row.value !== 'string' || !row.value) continue;
    if (row.label !== undefined && typeof row.label !== 'string') continue;
    const pool = poolForModel(row.value, row);
    const rowFamily = agyFamily(row.value) || agyFamily(row.label);
    const rowEfforts = Array.isArray(row.efforts) ? row.efforts : null;
    const prior = byId.get(row.value);
    if (!prior) {
      byId.set(row.value, {
        value: row.value,
        label: row.label || row.value,
        pool,
        family: rowFamily,
        conflict: !pool,
        efforts: rowEfforts ? [...new Set(rowEfforts)] : null,
      });
    } else if (!pool || prior.pool !== pool || prior.family !== rowFamily) {
      prior.conflict = true;
    } else {
      if (rowEfforts) prior.efforts = [...new Set([...(prior.efforts || []), ...rowEfforts])];
      if (prior.label === prior.value && row.label) prior.label = row.label;
    }
  }
  return byId;
}

function options(models, remote = []) {
  const result = {};
  const agy = levelTool();
  for (const manifest of connectors.list()) {
    const spec = manifest.settings.modelOptions;
    if (!spec) continue;
    if (spec.fixed) { result[manifest.provider] = spec.fixed.map(([value, label]) => ({ value, label })); continue; }
    if (agy && manifest.provider === agy.provider) {
      const catalog = agyCatalogMap(models[spec.listedKey], remote);
      for (const key of [PHYSICAL_PROVIDER, THIRD_PARTY_KEY]) {
        const list = [];
        const seenValues = new Set();
        for (const entry of catalog.values()) {
          if (entry.conflict || selectionKeyForPool(entry.pool) !== key) continue;
          seenValues.add(entry.value);
          list.push({ value: entry.value, label: entry.label, ...(entry.efforts !== null ? { efforts: entry.efforts } : {}) });
        }
        for (const cell of Object.values(models[key] || {})) {
          if (cell?.model && !seenValues.has(cell.model)) {
            seenValues.add(cell.model);
            list.push({ value: cell.model, label: cell.model });
          }
        }
        result[key] = list;
      }
      continue;
    }
    const listed = Array.isArray(models[spec.listedKey]) ? models[spec.listedKey] : [];
    const current = spec.includePins ? Object.values(models[manifest.provider] || {}).map(cell => cell?.model).filter(Boolean) : [];
    if (spec.listedShape === 'strings') result[manifest.provider] = [...new Set([...listed, ...current])].map(value => ({ value, label: value }));
    else {
      const valid = listed.filter(o => o && typeof o.value === 'string' && typeof o.label === 'string');
      result[manifest.provider] = [...valid.map(({ value, label, efforts }) => ({ value, label, ...(Array.isArray(efforts) ? { efforts } : {}) })), ...[...new Set(current.filter(value => !valid.some(o => o.value === value)))].map(value => ({ value, label: value }))];
    }
  }
  return result;
}

function legacyLeadDiffs(value, modelValues) {
  if (value.lead_tier_notice_dismissed) return [];
  const diffs = [];
  const equal = (a, b) => (a?.model ?? null) === (b?.model ?? null) && (a?.effort ?? null) === (b?.effort ?? null);
  for (const provider of [...Object.keys(PROVIDERS), THIRD_PARTY_KEY]) {
    const physical = provider === THIRD_PARTY_KEY ? PHYSICAL_PROVIDER : provider;
    if (!value.harnesses[physical]) continue;
    const label = provider === THIRD_PARTY_KEY ? `${PROVIDERS[PHYSICAL_PROVIDER].label} (third party)` : provider === PHYSICAL_PROVIDER ? `${PROVIDERS[PHYSICAL_PROVIDER].label} (Gemini)` : PROVIDERS[provider].label;
    const cells = modelValues[provider] || {};
    for (const role of ['lead', 'sub-lead']) {
      const tier = value.other_agents[role], legacy = cells[role], target = cells[tier];
      if (role === 'sub-lead' && tier === value.other_agents.lead && equal(legacy, cells.lead)) continue;
      if (!equal(legacy, target)) diffs.push({ provider, label, role, legacy_model: legacy?.model ?? null, legacy_effort: legacy?.effort ?? null, tier, tier_model: target?.model ?? null, tier_effort: target?.effort ?? null });
    }
  }
  return diffs;
}
function accountDisplayName(accounts, account) {
  if (!account) return '';
  const name = String(account.name || '');
  const duplicate = Array.isArray(accounts) && accounts.some((a) => a && a.provider === account.provider && a.name === account.name && a.id !== account.id);
  return duplicate && account.id ? `${name} (${account.id})` : name;
}
async function describe(hub) {
  const settings = await load(hub);
  const [modelValues, heads, projects, threads] = await Promise.all([models(hub), headsUp(hub), hub.projects(), require('./thread-work.js').snapshotsFor(hub, 'has_live_session')]);
  const active = new Set(threads.flatMap((thread) => thread.sessions.filter((session) => session.live).map((session) => session.template_id)).filter(Boolean));
  const templateCounts = new Map();
  for (const thread of threads) for (const session of thread.sessions) if (session.live && session.template_id) templateCounts.set(session.template_id, (templateCounts.get(session.template_id) || 0) + 1);
  const known = knownProjects(projects, settings);
  const projectSet = new Set(known);
  const templates = settings.templates.map((template) => ({ ...template, live_sessions: templateCounts.get(template.id) || 0, scope_missing: template.scope !== 'all' && !projectSet.has(template.scope) }));
  return { harness_updates: await require('./harness-update.js').describe(hub), command_expiry_minutes: settings.command_expiry_minutes, auto_update: settings.auto_update, agent_updates: settings.agent_updates, multi_repo_projects: settings.multi_repo_projects, project_verification: settings.project_verification, project_repo_law: settings.project_repo_law, project_base_branch: settings.project_base_branch, project_pr_ci_wait: settings.project_pr_ci_wait, project_ci_seen: settings.project_ci_seen, harnesses: settings.harnesses, lead_name_list: settings.lead_name_list, lead_names: settings.lead_names, accounts: settings.accounts.map((account) => ({ ...account, display_name: accountDisplayName(settings.accounts, account) })), ...Object.fromEntries(BALANCING.map((key) => [key, settings[key]])), models: modelValues, model_options: options(modelValues), heads_up: heads, permission_mode: settings.permission_mode, codex_mode: settings.codex_mode, shared_tools_repo: settings.shared_tools_repo, aside_access: settings.aside_access, assistant: settings.assistant, project_leads: settings.project_leads, auto_merge: settings.auto_merge, auto_merge_delete_branch: settings.auto_merge_delete_branch, tool_steps: settings.tool_steps, compaction_limits: settings.compaction_limits, review_families: settings.review_families, other_agents: settings.other_agents, provider_orders: settings.provider_orders, lead_tier_notice_dismissed: settings.lead_tier_notice_dismissed, legacy_lead_diffs: legacyLeadDiffs(settings, modelValues), escalation: settings.escalation, escalation_text: escalationSentences(settings.escalation).join('\n'), templates, lessons: settings.lessons, lesson_history: settings.lesson_history, lesson_waiting: settings.lesson_waiting, in_use: templates.filter((template) => template.in_use).map((template) => template.id), style: settings.style, style_version: settings.style_version, projects: known, default_project_folder: settings.default_project_folder, user_name: settings.user_name, saved_dirs: settings.saved_dirs, disconnected_projects: settings.disconnected_projects };
}

async function preview(hub, style) {
  const valid = validateStyle(style);
  const rendered = renderStyle(valid);
  let model = 'claude-haiku-5-5';
  try { model = (await modelCommand(hub, [connectors.list().find(m => m.stylePreview).provider, 'light'])).stdout.trim() || model; } catch { /* none uses the fixed fallback */ }
  const prompt = `Rewrite the following message under these writing instructions. Output only the rewritten message.\n\n${rendered}\n\nMessage:\n${SAMPLE}`;
  try {
    const result = await hub.call('hub', '/v1/preview', 'POST', { prompt, model }, 75000);
    return { before: SAMPLE, after: result.text };
  } catch (error) { throw appError(502, `Preview failed: ${error.message}`); }
}

module.exports = { accountDisplayName, agyCatalogMap, normalizeRepoLawPath, projectRepoLawFor, projectBaseBranchFor, COMMAND_EXPIRY_OPTIONS, PR_CI_WAIT_MODES, projectPrCiWaitFor, projectCiSeenFor, recordProjectCiSeen, compactionConnectors, validCompactionLimit, listMultiRepoProjects, getMultiRepoProject, createMultiRepoProject, updateMultiRepoProject, deleteMultiRepoProject, canonicalMachine, projectKey, isDisconnected, projectAdmission, withProject, withProjectDispatch, VERIFICATION_LEVELS, projectVerificationFor, effectiveVerification, LEAD_FAMILY_ROLES, validProviderOrder, legacyLeadDiffs, isLessonStale, STALE_DAYS, HISTORY_MAX, REMOVED_MAX, recordHistory, mergeLessons, mergeIncoming, exportLessons, restoreLesson, keepLesson, waitingAction, applyLesson, validLessonText, MODEL_MAX, ESCALATION_VALUES, escalationSentences, PLANS, reportedPlan, BALANCING, validBalancing, DEFAULT_STYLE, ROLES, SAMPLE, TIER_ALIASES, WORK_TIERS, assertFits, defaults, describe, fullPrompt, headsUp, knownProjects, levelLines, levelTool, load, modelCommand, modelLevels, models, modelsCached, normalizeLevelModel, normalize, options, preview, renderStyle, roleLayers, save, switchSentences, templateFor, tier, update, validateStyle, validateTemplate, validUserName };
