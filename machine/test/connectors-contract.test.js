'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const connectors = require('../../connectors');
const contract = require('../../connectors/contract');
const manifests = connectors.list();
test('Kimi and Pi run keyed tools through the machine', () => {
  for (const cli of ['kimi', 'pi']) {
    const half = connectors.machine(cli);
    assert.equal(typeof half.keyedToolsByMachine, 'function');
    assert.equal(half.keyedToolsByMachine(), true);
    assert.equal('keyedToolsReason' in half, false);
  }
  assert.ok(contract.OPTIONAL.machine.includes('keyedToolsByMachine'));
});
test('registry, manifests and connector halves satisfy the contract', () => {
  const folders = fs.readdirSync(path.join(__dirname, '../../connectors'), { withFileTypes: true }).filter(e => e.isDirectory() && fs.existsSync(path.join(__dirname, '../../connectors', e.name, 'manifest.js'))).map(e => e.name).sort();
  assert.deepEqual(folders, manifests.map(m => m.cli).sort());
  for (const field of ['cli', 'provider']) assert.equal(new Set(manifests.map(m => m[field])).size, manifests.length);
  contract.validateRegistry(manifests);
  for (const m of manifests) { assert.deepEqual(JSON.parse(JSON.stringify(m)), m); assert.ok(Object.isFrozen(m)); for (const half of ['machine', 'hub']) contract.validate(m, half, connectors[half](m.cli)); }
  const result = spawnSync(process.execPath, ['connectors/export.js', '--check'], { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr);
});
test('connector files do not require another connector folder', () => {
  for (const m of manifests) for (const file of fs.readdirSync(path.join(__dirname, '../../connectors', m.cli)).filter(f => f.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(__dirname, '../../connectors', m.cli, file), 'utf8');
    for (const match of source.matchAll(/require\s*\(\s*['"]\.\.\/(?!\.\.\/)([^/'"\n]+)\//g)) assert.equal(match[1], m.cli, `${m.cli}/${file}: ${match[0]}`);
  }
});
test('contract rejects missing and inconsistent members and fields', () => {
  const m = structuredClone(manifests[0]); const mod = { ...connectors.machine(m.cli) };
  assert.throws(() => contract.validate(m, 'machine', { ...mod, leadInputEnterEvidenceOnly: 'true' }), /leadInputEnterEvidenceOnly/);
  assert.doesNotThrow(() => contract.validate(m, 'machine', { ...mod, leadInputEnterEvidenceOnly: false }));
  mod.provider = m.provider; assert.throws(() => contract.validate(m, 'machine', mod), /provider/); delete mod.provider;
  delete mod.command; assert.throws(() => contract.validate(m, 'machine', mod), /command/);
  mod.command = connectors.machine(m.cli).command; delete mod.usageProbe; assert.throws(() => contract.validate(m, 'machine', mod), /usageProbe/);
  mod.usageProbe = () => {}; m.capabilities.usageProbe = false; assert.throws(() => contract.validate(m, 'machine', mod), /usageProbe/);
  const stepsManifest = structuredClone(manifests.find(x => x.capabilities.steps)); const stepsMod = { ...connectors.machine(stepsManifest.cli) }; delete stepsMod.stepsReady; assert.throws(() => contract.validate(stepsManifest, 'machine', stepsMod), /stepsReady/); stepsMod.stepsReady = () => true; stepsManifest.capabilities.steps = false; delete stepsMod.readSteps; assert.throws(() => contract.validate(stepsManifest, 'machine', stepsMod), /stepsReady/);
  const turnMod = { ...connectors.machine(manifests[0].cli) }; delete turnMod.hookEvent; assert.throws(() => contract.validate(manifests[0], 'machine', turnMod), /hookEvent\/turnPoller/); turnMod.hookEvent = () => {}; turnMod.turnPoller = () => {}; assert.throws(() => contract.validate(manifests[0], 'machine', turnMod), /hookEvent\/turnPoller/);
  for (const member of ['asideArgv', 'asideResult', 'asideModel']) { const aside = structuredClone(manifests[0]); const half = { ...connectors.machine(aside.cli) }; delete half[member]; assert.throws(() => contract.validate(aside, 'machine', half), new RegExp(member)); half[member] = member === 'asideModel' ? () => {} : /invalid/; assert.throws(() => contract.validate(aside, 'machine', half), new RegExp(member)); aside.capabilities.aside = false; for (const key of ['asideArgv', 'asideResult', 'asideModel']) delete half[key]; half[member] = member === 'asideModel' ? /x/ : () => {}; assert.throws(() => contract.validate(aside, 'machine', half), new RegExp(member)); }
  const noHook = structuredClone(manifests[0]); delete noHook.hook; assert.throws(() => contract.validate(noHook, 'machine', connectors.machine(noHook.cli)), /hook.payload/); noHook.hook = { payload: 'bad' }; assert.throws(() => contract.validate(noHook, 'machine', connectors.machine(noHook.cli)), /hook.payload/);
  const polled = structuredClone(manifests.find(x => x.cli === 'kimi')); polled.hook = { payload: 'stdin' }; assert.throws(() => contract.validate(polled, 'machine', connectors.machine(polled.cli)), /hook/);
  for (const member of ['bindTranscript', 'spoolWaiting', 'validTranscript']) { const pollManifest = manifests.find(x => x.cli === 'kimi'); const pollHalf = { ...connectors.machine(pollManifest.cli) }; delete pollHalf[member]; assert.throws(() => contract.validate(pollManifest, 'machine', pollHalf), new RegExp(member)); const hookHalf = { ...connectors.machine(manifests[0].cli), [member]: () => {} }; assert.throws(() => contract.validate(manifests[0], 'machine', hookHalf), new RegExp(member)); }
  const missing = structuredClone(manifests[0]); delete missing.models.format; assert.throws(() => contract.validateManifest(missing), /models.format/);
  const badPinSyntax = structuredClone(manifests[0]); badPinSyntax.models.pins.worker = { model: 'Model-V2' }; assert.throws(() => contract.validateManifest(badPinSyntax), /models\.pins\.worker/);
  const badPinFormat = structuredClone(manifests[0]); badPinFormat.models.pins.worker = { model: 'a'.repeat(65) }; assert.throws(() => contract.validateManifest(badPinFormat), /models\.pins\.worker/);
  missing.models.format = 42; assert.throws(() => contract.validateManifest(missing), /models.format/);
  missing.models.format = '^pattern$'; missing.settings.modelHeadsUp = 'yes'; assert.throws(() => contract.validateManifest(missing), /settings.modelHeadsUp/);
  for (const slot of ['light', 'standard', 'heavy', 'critical', 'lead']) { const bad = structuredClone(manifests[0]); delete bad.models.pins[slot]; assert.throws(() => contract.validateManifest(bad), new RegExp(`models\\.pins\\.${slot}`)); }
  const badEffort = structuredClone(manifests[0]); badEffort.models.pins.light.effort = 'unlisted'; assert.throws(() => contract.validateManifest(badEffort), /models\.efforts/);
  const badEffortWord = structuredClone(manifests[0]); badEffortWord.models.efforts.push('very-high'); assert.throws(() => contract.validateManifest(badEffortWord), /models\.efforts/);
  const minimalEffort = structuredClone(manifests[0]); minimalEffort.models.efforts = ['low', 'minimal']; assert.throws(() => contract.validateManifest(minimalEffort), /models\.efforts/);
  const unorderedEfforts = structuredClone(manifests[0]); unorderedEfforts.models.efforts = ['high', 'low']; assert.throws(() => contract.validateManifest(unorderedEfforts), /models\.efforts/);
  const subLeadPin = structuredClone(manifests[0]); subLeadPin.models.pins['sub-lead'] = { model: 'model' }; assert.throws(() => contract.validateManifest(subLeadPin), /models\.pins\.sub-lead/);
  for (const [group, key] of [['models', 'format'], ['models', 'hubPattern'], ['settings', 'modelPattern']]) for (const value of ['unanchored$', '^unanchored']) { const bad = structuredClone(manifests[0]); bad[group][key] = value; assert.throws(() => contract.validateManifest(bad), new RegExp(`${group}\\.${key}`)); }
  const noModelError = structuredClone(manifests[0]); delete noModelError.settings.modelError; assert.throws(() => contract.validateManifest(noModelError), /settings.modelError/);
  noModelError.settings.modelError = ''; assert.throws(() => contract.validateManifest(noModelError), /settings.modelError/);
  const noPermissionName = structuredClone(manifests.find(m => m.settings.permissionMode)); delete noPermissionName.settings.permissionName; assert.throws(() => contract.validateManifest(noPermissionName), /settings.permissionName/);
  noPermissionName.settings.permissionName = ''; assert.throws(() => contract.validateManifest(noPermissionName), /settings.permissionName/);
  noPermissionName.settings.permissionName = 'Tool'; noPermissionName.settings.permissionMode = null; assert.throws(() => contract.validateManifest(noPermissionName), /settings.permissionName/);
  const noAsideField = structuredClone(manifests[0]); delete noAsideField.asideParentField; assert.throws(() => contract.validateManifest(noAsideField), /asideParentField/); noAsideField.asideParentField = 1; assert.throws(() => contract.validateManifest(noAsideField), /asideParentField/); noAsideField.capabilities.aside = false; noAsideField.asideParentField = 'id'; assert.throws(() => contract.validateManifest(noAsideField), /asideParentField/);
  for (const field of ['asideRequiresFullAccess', 'asideSeedContext']) {
    for (const value of [true, false]) { const m = structuredClone(manifests[0]); m[field] = value; assert.doesNotThrow(() => contract.validateManifest(m)); }
    for (const value of ['true', 1, null]) { const m = structuredClone(manifests[0]); m[field] = value; assert.throws(() => contract.validateManifest(m), new RegExp(field)); }
    const m = structuredClone(manifests[0]); m.capabilities.aside = false; delete m.asideParentField; m[field] = false; assert.throws(() => contract.validateManifest(m), new RegExp(field));
  }
  const noWeights = structuredClone(manifests[0]); delete noWeights.settings.weights; assert.throws(() => contract.validateManifest(noWeights), /settings.weights/); noWeights.settings.weights = {}; assert.throws(() => contract.validateManifest(noWeights), /settings.weights.unknown/);
  const noPlans = structuredClone(manifests[0]); delete noPlans.settings.plans; assert.throws(() => contract.validateManifest(noPlans), /settings.plans/);
  const noUnknownPlan = structuredClone(manifests[0]); noUnknownPlan.settings.plans = noUnknownPlan.settings.plans.filter(([key]) => key !== 'unknown'); assert.throws(() => contract.validateManifest(noUnknownPlan), /settings.plans/);
  const unmatchedPlan = structuredClone(manifests[0]); unmatchedPlan.settings.plans.push(['missing', 'Missing']); assert.throws(() => contract.validateManifest(unmatchedPlan), /settings.plans/);
  const badOptions = structuredClone(manifests[0]); badOptions.settings.modelOptions = { fixed: [['a']] }; assert.throws(() => contract.validateManifest(badOptions), /settings.modelOptions/);
  const noRank = structuredClone(manifests.find(x => x.capabilities.recover)); delete noRank.recoverRank; assert.throws(() => contract.validateManifest(noRank), /recoverRank/); noRank.recoverRank = '1'; assert.throws(() => contract.validateManifest(noRank), /recoverRank/); noRank.recoverRank = null; assert.throws(() => contract.validateManifest(noRank), /recoverRank/); noRank.capabilities.recover = false; assert.doesNotThrow(() => contract.validateManifest(noRank));
  const noLabel = structuredClone(manifests[0]); delete noLabel.install.label; assert.throws(() => contract.validateManifest(noLabel), /install.label/); noLabel.install.label = 42; assert.throws(() => contract.validateManifest(noLabel), /install.label/);
  const badFamily = structuredClone(manifests[0]); badFamily.models.familyCommand = 'yes'; assert.throws(() => contract.validateManifest(badFamily), /models.familyCommand/);
  const badBare = structuredClone(manifests[0]); badBare.models.bareTierSet = 'yes'; assert.throws(() => contract.validateManifest(badBare), /models.bareTierSet/);
  const badScout = structuredClone(manifests[0]); badScout.settings.scoutHelper = 42; assert.throws(() => contract.validateManifest(badScout), /settings.scoutHelper/);
  const badWarning = structuredClone(manifests[0]); badWarning.usage = { showWarning: 'yes' }; assert.throws(() => contract.validateManifest(badWarning), /usage.showWarning/);
  for (const field of ['probeWhileLive', 'tryEveryMachine', 'defaultProblem']) { const bad = structuredClone(manifests[0]); bad.usage = { [field]: 'yes' }; assert.throws(() => contract.validateManifest(bad), new RegExp(`usage.${field}`)); }
  const badRoleName = structuredClone(manifests[0]); badRoleName.settings.roleInstructionsName = 1; assert.throws(() => contract.validateManifest(badRoleName), /settings.roleInstructionsName/);
  const badPage = structuredClone(manifests[0]); badPage.settings.monoModelNames = 'yes'; assert.throws(() => contract.validateManifest(badPage), /settings.monoModelNames/); delete badPage.settings.monoModelNames; badPage.settings.keyPrompt = 1; assert.throws(() => contract.validateManifest(badPage), /settings.keyPrompt/);
  const keySignIn = structuredClone(manifests.find(m => m.settings.signInKind === 'key')); delete keySignIn.settings.keyPrompt; assert.throws(() => contract.validateManifest(keySignIn), /settings.keyPrompt/); keySignIn.settings.keyPrompt = ''; assert.throws(() => contract.validateManifest(keySignIn), /settings.keyPrompt/);
  const badFlag = structuredClone(manifests[0]); badFlag.joinPaneLines = 'yes'; assert.throws(() => contract.validateManifest(badFlag), /joinPaneLines/);
  const previewManifest = structuredClone(manifests.find(m => m.stylePreview)); const previewMod = { ...connectors.machine(previewManifest.cli) }; delete previewMod.stylePreviewArgv; assert.throws(() => contract.validate(previewManifest, 'machine', previewMod), /stylePreviewArgv/); previewMod.stylePreviewArgv = () => []; previewManifest.stylePreview = false; assert.throws(() => contract.validate(previewManifest, 'machine', previewMod), /stylePreviewArgv/);
  const badPreview = structuredClone(manifests[0]); badPreview.stylePreview = 'yes'; assert.throws(() => contract.validateManifest(badPreview), /stylePreview/);
  const previews = manifests.map(m => ({ ...m, stylePreview: true })); assert.throws(() => contract.validateRegistry(previews), /stylePreview/);
  const badLogin = structuredClone(manifests[0]); badLogin.login = { killTarget: 'invalid' }; assert.throws(() => contract.validateManifest(badLogin), /login.killTarget/);
  const badLookup = structuredClone(manifests[0]); badLookup.install.lookup = 42; assert.throws(() => contract.validateManifest(badLookup), /install.lookup/);
  badLookup.install.lookup = 'unknown'; assert.throws(() => contract.validateManifest(badLookup), /install.lookup/);
  for (const selfUpdate of ['x update', { prefix: '~/x' }, { prefix: '', command: 'x update' }]) { const m = structuredClone(manifests[0]); m.install.selfUpdate = selfUpdate; assert.throws(() => contract.validateManifest(m), /install.selfUpdate/); }
  const fallback = structuredClone(manifests[0]); fallback.install.lookup = 'fallback'; delete fallback.install.fallbackPath; assert.throws(() => contract.validateManifest(fallback), /install.fallbackPath/); fallback.install.fallbackPath = ''; assert.throws(() => contract.validateManifest(fallback), /install.fallbackPath/); fallback.install.fallbackPath = '~/bin/tool'; assert.doesNotThrow(() => contract.validateManifest(fallback));
  const duplicated = manifests.map(m => structuredClone(m)); duplicated[0].capabilities.preflight = true; assert.throws(() => contract.validateRegistry(duplicated), /preflight/);
  duplicated[0].capabilities.preflight = false; duplicated[0].capabilities.spend = true; assert.throws(() => contract.validateRegistry(duplicated), /capabilities.spend/); duplicated[0].capabilities.spend = false;
  duplicated[0].capabilities.preflight = false; duplicated[2].install.sensitivity = true; assert.throws(() => contract.validateRegistry(duplicated), /sensitivity/);
});
test('submit hooks are paired and idle turn state is a function', () => {
  const manifest = structuredClone(manifests.find(m => m.cli === 'agy'));
  manifest.capabilities.runtimeCompact = false;
  const base = { ...connectors.machine(manifest.cli) };
  delete base.submitBaseline; delete base.submitCheck; delete base.idleTurnState;
  for (const member of contract.CAPABILITIES.runtimeCompact.machine) delete base[member];
  for (const member of ['submitBaseline', 'submitCheck']) {
    assert.throws(() => contract.validate(manifest, 'machine', { ...base, [member]: () => {} }), /submitBaseline\/submitCheck/);
    assert.throws(() => contract.validate(manifest, 'machine', { ...base, submitBaseline: () => {}, submitCheck: () => {}, [member]: null }), /submitBaseline\/submitCheck/);
    assert.ok(contract.OPTIONAL.machine.includes(member));
  }
  assert.doesNotThrow(() => contract.validate(manifest, 'machine', { ...base, submitBaseline: () => {}, submitCheck: () => {} }));
  assert.throws(() => contract.validate(manifest, 'machine', { ...base, idleTurnState: null }), /idleTurnState/);
  assert.doesNotThrow(() => contract.validate(manifest, 'machine', { ...base, idleTurnState: () => {} }));
  assert.ok(contract.OPTIONAL.machine.includes('idleTurnState'));
});
test('provider snapshot remains unchanged', () => {
  const snapshot = Object.freeze({"PROVIDERS":{"claude":{"cli":"claude","label":"Claude","effort":true,"preflight":false,"typesRoleMessage":false,"asideFork":true,"singleAccount":false},"gpt":{"cli":"codex","label":"GPT","effort":true,"preflight":true,"typesRoleMessage":true,"asideFork":true,"singleAccount":false},"gemini":{"cli":"agy","label":"Antigravity","effort":true,"preflight":false,"typesRoleMessage":true,"asideFork":true,"singleAccount":true},"kimi":{"cli":"kimi","label":"Kimi Code","effort":false,"preflight":false,"typesRoleMessage":true,"asideFork":false,"singleAccount":false},"openrouter":{"cli":"pi","label":"OpenRouter","effort":true,"preflight":false,"typesRoleMessage":false,"asideFork":true,"singleAccount":false}},"DISPLAY_NAMES":{"claude":"Claude Code","gpt":"Codex","gemini":"Antigravity","kimi":"Kimi Code","openrouter":"Pi (OpenRouter)"}});
  const actual = require('../../viewer/app/providers'); assert.deepEqual({ PROVIDERS: actual.PROVIDERS, DISPLAY_NAMES: actual.DISPLAY_NAMES }, snapshot);
});

test('runtime compaction contract and settings are validated', () => {
  const manifest = structuredClone(manifests.find(m => m.cli === 'agy'));
  const base = connectors.machine('agy');
  for (const member of ['submitBaseline', ...contract.CAPABILITIES.runtimeCompact.machine]) {
    const half = { ...base }; delete half[member];
    assert.throws(() => contract.validate(manifest, 'machine', half), new RegExp(member));
  }
  for (const [key, value] of [['mode', 'bad'], ['min', 0], ['min', 1000001], ['max', 0], ['max', 1.5], ['defaultLimit', 1], ['defaultLimit', 1000001], ['placeholder', ''], ['note', '']]) {
    const bad = structuredClone(manifest); bad.settings.compaction[key] = value;
    assert.throws(() => contract.validateManifest(bad), /settings.compaction/);
  }
  for (const value of [null, [], 'bad']) { const bad = structuredClone(manifest); bad.settings.compaction = value; assert.throws(() => contract.validateManifest(bad), /settings.compaction/); }
  const missing = structuredClone(manifest); delete missing.settings.compaction; assert.throws(() => contract.validateManifest(missing), /settings.compaction/);
  const launch = structuredClone(manifests.find(m => m.cli === 'claude')); launch.settings.compaction.mode = 'runtime'; assert.throws(() => contract.validateManifest(launch), /settings.compaction/);
  assert.doesNotThrow(() => contract.validateManifest(manifest));
});

test('login.isolatedNamedCredentials is validated and exposed only for isolated connectors', () => {
  for (const m of manifests) {
    assert.equal(Boolean(m.login?.isolatedNamedCredentials), ['codex', 'kimi', 'pi'].includes(m.cli));
  }
  const badType = structuredClone(manifests[0]);
  badType.login = { isolatedNamedCredentials: 'yes' };
  assert.throws(() => contract.validateManifest(badType), /login\.isolatedNamedCredentials/);
  const single = structuredClone(manifests.find(m => m.singleAccount));
  single.login = { isolatedNamedCredentials: true };
  assert.throws(() => contract.validateManifest(single), /login\.isolatedNamedCredentials/);
});

test('leadInput group and observeTerminalState are optional and validated consistently', () => {
  const leadMembers = ['leadInputComposer', 'leadInputBoundary', 'leadInputEvidence', 'leadInputTurn', 'leadInputCompletion'];
  for (const m of leadMembers) assert.ok(contract.OPTIONAL.machine.includes(m));
  assert.ok(contract.OPTIONAL.machine.includes('observeTerminalState'));

  const piManifest = structuredClone(manifests.find(m => m.cli === 'pi'));
  const piHalf = { ...connectors.machine('pi') };
  assert.doesNotThrow(() => contract.validate(piManifest, 'machine', piHalf));
  for (const m of leadMembers) assert.equal(m in piHalf, false);

  assert.throws(() => contract.validate(piManifest, 'machine', { ...piHalf, leadInputComposer: () => ({}) }), /leadInput/);
  assert.throws(() => contract.validate(piManifest, 'machine', { ...piHalf, observeTerminalState: 'not-a-fn' }), /observeTerminalState/);

  const allLead = Object.fromEntries(leadMembers.map(m => [m, () => {}]));
  assert.doesNotThrow(() => contract.validate(piManifest, 'machine', { ...piHalf, ...allLead, observeTerminalState: () => ({}) }));
});

test('split usage capability requires a probe and pool names', () => {
  const contract = require('../../connectors/contract');
  const agy = require('../../connectors/agy/manifest');
  assert.equal(agy.usage.splitQuotas, true);
  assert.deepEqual(agy.usage.pools, ['gemini', 'third-party']);
  assert.throws(() => contract.validateManifest({ ...agy, usage: { splitQuotas: true } }), /usage.splitQuotas/);
  const adapter = connectors.machine('agy');
  assert.deepEqual(adapter.splitQuotas, { defaultPool: 'gemini', pools: ['gemini', 'third-party'] });
  assert.equal(adapter.poolForModel('gemini-test'), 'gemini');
  assert.equal(adapter.poolForModel('claude-test'), 'third-party');
  assert.equal(adapter.poolForModel('custom', { label: 'GPT model' }), 'third-party');
  assert.equal(adapter.poolForModel('gemini-test', { label: 'Claude model' }), null);
  assert.throws(() => contract.validate(agy, 'machine', { ...adapter, poolForModel: undefined }), /splitQuotas\/poolForModel/);
});

test('all four non-Pi connectors export messageStartRecoverDraftMismatch === true', () => {
  for (const cli of ['claude', 'codex', 'agy', 'kimi']) {
    assert.equal(connectors.machine(cli).messageStartRecoverDraftMismatch, true, cli);
  }
});

test('steeredTurns is an optional boolean', () => {
  const m = structuredClone(manifests[0]);
  delete m.steeredTurns; assert.doesNotThrow(() => contract.validateManifest(m));
  m.steeredTurns = true; assert.doesNotThrow(() => contract.validateManifest(m));
  m.steeredTurns = 'true'; assert.throws(() => contract.validateManifest(m), /steeredTurns/);
});

test('terminal access and native own tools are optional functions', () => {
  const m = manifests.find(x => x.cli === 'pi');
  const base = connectors.machine(m.cli);
  assert.equal(base.terminalAccess('reviewer'), 'read');
  assert.equal(base.terminalAccess('worker'), undefined);
  assert.throws(() => contract.validate(m, 'machine', { ...base, terminalAccess: 'read' }), /terminalAccess/);
  const native = Object.assign(() => {}, { ownTools: 'read' });
  assert.throws(() => contract.validate(m, 'machine', { ...base, native }), /ownTools/);
  native.ownTools = () => ['read'];
  assert.doesNotThrow(() => contract.validate(m, 'machine', { ...base, native }));
  delete native.ownTools;
  assert.doesNotThrow(() => contract.validate(m, 'machine', { ...base, native }));
});

test('native server contract validates adapters, environment prefixes and versions', () => {
  const manifest = structuredClone(connectors.manifest('claude'));
  const adapter = { ...connectors.machine('claude') };
  delete adapter.nativeServers;
  assert.throws(() => contract.validate(manifest, 'machine', adapter), /nativeServers/);
  adapter.nativeServers = () => ({});
  adapter.signInEnv = [''];
  assert.throws(() => contract.validate(manifest, 'machine', adapter), /signInEnv/);
  manifest.serverMinVersion = '2.1';
  assert.throws(() => contract.validateManifest(manifest), /serverMinVersion/);
});

test('native program versions distinguish definite problems from unreadable observations', () => {
  const { nativeProgram } = require('../../connectors/common');
  for (const manifest of require('../../connectors').list()) {
    const missing = structuredClone(manifest);
    delete missing.nativeMinVersion;
    assert.throws(() => contract.validate(missing, 'machine', connectors.machine(manifest.cli)), /nativeMinVersion/);
    const minimum = manifest.nativeMinVersion;
    const [major, minor, patch] = minimum.split('.').map(Number);
    const below = patch ? `${major}.${minor}.${patch - 1}` : `${major}.${minor - 1}.999`;
    assert.deepStrictEqual(nativeProgram(manifest, below), { version: below, minimum, problem: 'too_old' });
    assert.deepStrictEqual(nativeProgram(manifest, minimum), { version: minimum, minimum, problem: null });
    const above = `${major + 1}.0.0`;
    assert.deepStrictEqual(nativeProgram(manifest, above), { version: above, minimum, problem: 'unsupported' });
    assert.equal(nativeProgram(manifest, minimum + '-rc.1').problem, 'unsupported');
    assert.deepStrictEqual(nativeProgram(manifest, 'unreadable'), { version: null, minimum, problem: null });
    const factory = connectors.machine(manifest.cli).native;
    const config = { cli: manifest.cli, model: 'fixture', provider: 'fixture', sessionDir: '/fixture', cwd: '/fixture', sandbox: 'read-only' };
    for (const versionString of [below, above, minimum + '-rc.1', 'unreadable'])
      assert.throws(() => factory({ ...config, versionString }), `${manifest.cli}: ${versionString}`);
    assert.doesNotThrow(() => factory({ ...config, versionString: minimum }), manifest.cli);
    assert.equal(nativeProgram(manifest, minimum + '+build-test').problem, null);
  }
  const kimi = connectors.manifest('kimi'), minimum = kimi.nativeMinVersion;
  assert.deepStrictEqual(nativeProgram(kimi, 'kimi, version v' + minimum), { version: minimum, minimum, problem: null });
  assert.deepStrictEqual(nativeProgram(kimi, 'kimi, version v2.6.4'), { version: '2.6.4', minimum, problem: 'too_old' });
  assert.equal(nativeProgram(kimi, `kimi, version v${minimum}-rc.1`).problem, 'unsupported');
  assert.deepStrictEqual(nativeProgram(kimi, 'dev' + minimum), { version: null, minimum, problem: null });
});
