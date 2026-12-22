#!/usr/bin/env node
'use strict';

// Repo-agnostic static test-suite audit scanner.
// Works on any git repository (JS/TS, Python, Go, Rust, C#, Shell, etc.) with zero dependencies.
//
// Usage:
//   node test-support/test-audit.js [--repo <dir>] [--json] [--top N]

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CODE_EXTS = new Set([
  '.js', '.cjs', '.mjs', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs',
  '.cs', '.rb', '.java', '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp',
  '.sh', '.bash', '.ps1', '.php',
]);

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'vendor', 'dist', 'build', 'target', '.next', '.nuxt',
  '.venv', 'venv', '__pycache__', 'coverage', 'test-results', 'playwright-report',
  'graphify-out', 'Library', 'Obj', 'Temp',
]);

function parseArgs(argv) {
  const opts = { repo: process.cwd(), json: false, top: 15 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo' && argv[i + 1]) opts.repo = path.resolve(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--top' && argv[i + 1]) opts.top = Math.max(1, Number(argv[++i]) || 15);
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node test-support/test-audit.js [--repo <dir>] [--json] [--top N]');
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return opts;
}

function listRepoFiles(repoRoot) {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\0').filter(Boolean);
  } catch {
    const out = [];
    const walk = (dir) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (IGNORED_DIRS.has(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.isFile()) out.push(path.relative(repoRoot, full).split(path.sep).join('/'));
      }
    };
    walk(repoRoot);
    return out;
  }
}

function isIgnoredPath(rel) {
  const parts = rel.split('/');
  for (const p of parts) {
    if (IGNORED_DIRS.has(p)) return true;
  }
  if (rel.includes('/vendor/') || rel.startsWith('vendor/')) return true;
  if (rel.endsWith('.min.js') || rel.endsWith('.bundle.js')) return true;
  return false;
}

function isTestFile(rel) {
  const base = path.basename(rel);
  const lower = rel.toLowerCase();
  if (/(?:^|\/)(?:fixtures?|mocks?|__mocks__|snapshots?|__snapshots__)\//.test(lower)) return false;
  if (/(?:^|\/)helpers?\//.test(lower)) return false;
  if (/\.(?:test|spec|e2e)\.[a-z0-9]+$/i.test(base)) return true;
  if (/^test_.*\.py$/i.test(base) || /_test\.(?:py|go|rs|rb|sh)$/i.test(base)) return true;
  if (/(?:Test|Tests|Spec)\.(?:cs|java|kt|swift)$/i.test(base)) return true;
  if (/(?:^|\/)(?:test|tests|__tests__|spec|specs|e2e)\//.test(lower)) {
    if (base === 'run.sh' || base.endsWith('-test.sh') || base.endsWith('_test.sh')) return true;
  }
  return false;
}

function isBrowserSpec(rel) {
  return /\.(?:spec|e2e)\.[jt]sx?$/i.test(rel);
}

function isPerRoundName(rel) {
  const base = path.basename(rel);
  return /(?:[-_](?:r\d+|round\d+|gaps?|corrections?|remediation|s\d+|missed|check))\.(?:test|spec)\./i.test(base)
    || /^char[-_]/i.test(base);
}

function countTests(content, ext) {
  let count = 0;
  if (['.js', '.cjs', '.mjs', '.jsx', '.ts', '.tsx'].includes(ext)) {
    const matches = content.match(/(?:^|\n)\s*(?:test|it)(?:\.(?:only|skip|fixme))?\s*\(/g);
    count = matches ? matches.length : 0;
  } else if (ext === '.py') {
    const matches = content.match(/(?:^|\n)\s*(?:async\s+)?def\s+test_/g);
    count = matches ? matches.length : 0;
  } else if (ext === '.go') {
    const matches = content.match(/(?:^|\n)\s*func\s+Test[A-Z0-9_]/g);
    count = matches ? matches.length : 0;
  } else if (ext === '.rs') {
    const matches = content.match(/#\[(?:tokio::)?test\]/g);
    count = matches ? matches.length : 0;
  }
  return count;
}

function scanTestFile(rel, content) {
  const ext = path.extname(rel).toLowerCase();
  const lines = content.split('\n');
  const loc = lines.length;
  const tests = countTests(content, ext);
  const findings = {
    sleeps: [],
    viewportLoops: [],
    tmpScreenshots: [],
    serialBlocks: [],
    pythonSlowPoll: [],
    unreusedSetup: null,
  };

  let setupCalls = 0;
  const hasReuse = /\b(?:before|beforeAll|sharedSetup|allowReset|setUpClass)\b/.test(content);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    // 1. Fixed sleeps (JS/TS, Python, Shell)
    const wft = /waitForTimeout\(\s*(\d+)\s*\)/.exec(line);
    if (wft && Number(wft[1]) >= 500) {
      findings.sleeps.push({ file: rel, line: lineNo, ms: Number(wft[1]), text: line.trim().slice(0, 100) });
    }
    const jsSleep = /(?:setTimeout\([^,]+,|delay\(|sleep\()\s*(\d{4,})\b/.exec(line);
    if (jsSleep && Number(jsSleep[1]) >= 1000 && !/timeout|deadline|abort|grace|ttl|expir/i.test(line)) {
      findings.sleeps.push({ file: rel, line: lineNo, ms: Number(jsSleep[1]), text: line.trim().slice(0, 100) });
    }
    if (ext === '.py') {
      const pySleep = /\bsleep\(\s*([0-9]+(?:\.[0-9]+)?)\s*\)/.exec(line);
      if (pySleep && Number(pySleep[1]) >= 0.5) {
        findings.sleeps.push({ file: rel, line: lineNo, ms: Math.round(Number(pySleep[1]) * 1000), text: line.trim().slice(0, 100) });
      }
      if (/\.serve_forever\(\s*\)/.test(line)) {
        findings.pythonSlowPoll.push({ file: rel, line: lineNo, text: line.trim().slice(0, 100) });
      }
    }
    if (ext === '.sh' || ext === '.bash') {
      const shSleep = /\bsleep\s+([1-9][0-9]*(?:\.[0-9]+)?)\b/.exec(line);
      if (shSleep) {
        findings.sleeps.push({ file: rel, line: lineNo, ms: Math.round(Number(shSleep[1]) * 1000), text: line.trim().slice(0, 100) });
      }
    }

    // 2. Viewport loops in browser specs
    if (isBrowserSpec(rel) && /\bfor\s*\(/.test(line) && /['"](?:phone|mobile)['"].*['"]desktop['"]|['"]desktop['"].*['"](?:phone|mobile)['"]/.test(line)) {
      findings.viewportLoops.push({ file: rel, line: lineNo, text: line.trim().slice(0, 100) });
    }

    // 3. Unconditional /tmp screenshot writes
    if (/\.screenshot\(\s*\{[^}]*\/tmp\//.test(line)) {
      findings.tmpScreenshots.push({ file: rel, line: lineNo, text: line.trim().slice(0, 100) });
    }

    // 4. Serial Playwright describe blocks
    if (isBrowserSpec(rel) && /describe\.configure\(\s*\{[^}]*mode\s*:\s*['"]serial['"]/.test(line)) {
      findings.serialBlocks.push({ file: rel, line: lineNo, text: line.trim().slice(0, 100) });
    }

    // 5. Repeated cold server/fixture setups without shared setup
    const setupHits = line.match(/\bawait\s+(?:setup|startServer|startWorld)\s*\(/g);
    if (setupHits) setupCalls += setupHits.length;
  }

  if (setupCalls >= 5 && !hasReuse) {
    findings.unreusedSetup = { file: rel, calls: setupCalls, loc };
  }

  return { file: rel, loc, tests, browser: isBrowserSpec(rel), perRound: isPerRoundName(rel), findings };
}

function checkRepoReadiness(repoRoot) {
  const readText = (rel) => {
    try { return fs.readFileSync(path.join(repoRoot, rel), 'utf8'); } catch { return null; }
  };
  const agents = readText('AGENTS.md');
  const contribCandidates = ['CONTRIBUTING.md', '.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md'];
  let contribFile = null;
  let contribText = null;
  for (const c of contribCandidates) {
    const txt = readText(c);
    if (txt !== null) { contribFile = c; contribText = txt; break; }
  }
  const hasTestConfig = fs.existsSync(path.join(repoRoot, 'wheelchair-tests.json'))
    || fs.existsSync(path.join(repoRoot, 'test-support/cached-run.js'));

  return {
    hasAgentsMd: agents !== null,
    hasTestPickerSection: Boolean(agents && /^##\s+Test picker and full run\b/m.test(agents)),
    contribFile,
    hasTestHygieneRules: Boolean(contribText && /test hygiene|lightest (?:test )?layer|fixed sleeps|allowReset/i.test(contribText)),
    hasCacheConfig: hasTestConfig,
  };
}

function auditRepo(repoRoot, top = 15) {
  const allFiles = listRepoFiles(repoRoot);
  let prodFiles = 0;
  let prodLoc = 0;
  let testLoc = 0;
  const testEntries = [];

  for (const rel of allFiles) {
    if (isIgnoredPath(rel)) continue;
    const ext = path.extname(rel).toLowerCase();
    if (!CODE_EXTS.has(ext)) continue;
    let content;
    try { content = fs.readFileSync(path.join(repoRoot, rel), 'utf8'); } catch { continue; }
    const loc = content.split('\n').length;
    if (isTestFile(rel)) {
      testLoc += loc;
      testEntries.push(scanTestFile(rel, content));
    } else {
      prodFiles++;
      prodLoc += loc;
    }
  }

  const monoliths = testEntries
    .filter((t) => t.loc >= 1000)
    .sort((a, b) => b.loc - a.loc)
    .map((t) => ({ file: t.file, loc: t.loc, tests: t.tests }));

  const largestTests = [...testEntries]
    .sort((a, b) => b.loc - a.loc)
    .slice(0, top)
    .map((t) => ({ file: t.file, loc: t.loc, tests: t.tests }));

  const perRoundFiles = testEntries
    .filter((t) => t.perRound)
    .map((t) => ({ file: t.file, loc: t.loc, tests: t.tests }));

  const tinySingleTestFiles = testEntries
    .filter((t) => t.tests === 1 && t.loc <= 120)
    .map((t) => ({ file: t.file, loc: t.loc }));

  const sleeps = [];
  const viewportLoops = [];
  const tmpScreenshots = [];
  const serialBlocks = [];
  const pythonSlowPoll = [];
  const unreusedSetups = [];

  for (const t of testEntries) {
    sleeps.push(...t.findings.sleeps);
    viewportLoops.push(...t.findings.viewportLoops);
    tmpScreenshots.push(...t.findings.tmpScreenshots);
    serialBlocks.push(...t.findings.serialBlocks);
    pythonSlowPoll.push(...t.findings.pythonSlowPoll);
    if (t.findings.unreusedSetup) unreusedSetups.push(t.findings.unreusedSetup);
  }

  sleeps.sort((a, b) => b.ms - a.ms);
  unreusedSetups.sort((a, b) => b.calls - a.calls);

  const ratio = prodLoc > 0 ? Number((testLoc / prodLoc).toFixed(2)) : null;

  return {
    repo: repoRoot,
    readiness: checkRepoReadiness(repoRoot),
    summary: {
      prodFiles,
      prodLoc,
      testFiles: testEntries.length,
      browserSpecFiles: testEntries.filter((t) => t.browser).length,
      testLoc,
      testToProdRatio: ratio,
      totalTestsApprox: testEntries.reduce((s, t) => s + t.tests, 0),
    },
    hotspots: {
      monoliths,
      largestTests,
      perRoundFiles,
      tinySingleTestFiles,
      sleeps,
      viewportLoops,
      tmpScreenshots,
      serialBlocks,
      pythonSlowPoll,
      unreusedSetups,
    },
  };
}

function formatText(report, top) {
  const { summary: s, readiness: r, hotspots: h } = report;
  const lines = [];
  lines.push(`# Test Suite Audit Inventory — ${path.basename(report.repo)}`);
  lines.push('');
  lines.push(`- Production code: ${s.prodFiles} files, ${s.prodLoc.toLocaleString()} LOC`);
  lines.push(`- Test code: ${s.testFiles} files (${s.browserSpecFiles} browser specs), ${s.testLoc.toLocaleString()} LOC (~${s.totalTestsApprox.toLocaleString()} tests)`);
  lines.push(`- Test-to-prod LOC ratio: ${s.testToProdRatio ?? 'n/a'}x`);
  lines.push('');
  lines.push('## Readiness');
  lines.push(`- AGENTS.md "Test picker and full run": ${r.hasTestPickerSection ? 'YES' : 'MISSING'}`);
  lines.push(`- Repo law (${r.contribFile || 'CONTRIBUTING.md'}) test-hygiene rules: ${r.hasTestHygieneRules ? 'YES' : 'MISSING'}`);
  lines.push(`- Cached runner config (wheelchair-tests.json or built-in): ${r.hasCacheConfig ? 'YES' : 'MISSING'}`);
  lines.push('');
  lines.push('## Anti-pattern counts');
  lines.push(`- Monolithic test files (>=1,000 LOC): ${h.monoliths.length}`);
  lines.push(`- Fixed multi-second sleeps: ${h.sleeps.length}`);
  lines.push(`- Cold repeated setups (>=5 without sharedSetup/before): ${h.unreusedSetups.length}`);
  lines.push(`- Browser phone/desktop viewport loops: ${h.viewportLoops.length}`);
  lines.push(`- Serial Playwright describe blocks: ${h.serialBlocks.length}`);
  lines.push(`- Per-round / characterization filenames: ${h.perRoundFiles.length}`);
  lines.push(`- Tiny 1-test files (<=120 LOC): ${h.tinySingleTestFiles.length}`);
  lines.push(`- Unconditional /tmp screenshots: ${h.tmpScreenshots.length}`);
  lines.push(`- Python serve_forever() without poll_interval: ${h.pythonSlowPoll.length}`);

  const section = (title, items, fmt) => {
    if (!items.length) return;
    lines.push('');
    lines.push(`## ${title} (showing ${Math.min(items.length, top)}/${items.length})`);
    for (const item of items.slice(0, top)) lines.push(`- ${fmt(item)}`);
  };

  section('Largest test files', h.largestTests, (x) => `${x.file} — ${x.loc} LOC (~${x.tests} tests)`);
  section('Fixed sleeps', h.sleeps, (x) => `${x.file}:${x.line} (${x.ms}ms) — ${x.text}`);
  section('Repeated cold setups', h.unreusedSetups, (x) => `${x.file} — ${x.calls} setup/startServer calls (${x.loc} LOC)`);
  section('Browser viewport loops', h.viewportLoops, (x) => `${x.file}:${x.line} — ${x.text}`);
  section('Serial Playwright suites', h.serialBlocks, (x) => `${x.file}:${x.line} — ${x.text}`);
  section('Per-round / characterization test files', h.perRoundFiles, (x) => `${x.file} (${x.loc} LOC, ~${x.tests} tests)`);
  section('Unconditional /tmp screenshots', h.tmpScreenshots, (x) => `${x.file}:${x.line} — ${x.text}`);
  section('Python serve_forever() without poll_interval', h.pythonSlowPoll, (x) => `${x.file}:${x.line} — ${x.text}`);

  return lines.join('\n');
}

if (require.main === module) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const report = auditRepo(opts.repo, opts.top);
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else console.log(formatText(report, opts.top));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = {
  isTestFile,
  isBrowserSpec,
  isPerRoundName,
  scanTestFile,
  checkRepoReadiness,
  auditRepo,
  formatText,
};
