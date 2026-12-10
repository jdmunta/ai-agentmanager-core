// Bug hunts: an agent that looks for bugs in a project, or one folder of it, in the background:
// in what changed since its last run, or in the whole module, a part at a time. It doesn't change
// the code. Each bug it reports comes with evidence (a test that fails, or the path through the
// code that breaks), and a second, independent check (the AI judge) keeps only those that hold up,
// so the list stays worth reading. Bugs already reported, or that you said aren't bugs, aren't
// reported again. From the list: Fix (an agent starts on it, with the failing test), File it (a
// filled-in issue to submit), Not a bug, or Snooze.
//
// With "Fix automatically" on a hunt, the serious ones are fixed without you: an agent fixes each
// on its own branch (its test must go from failing to passing, and the whole suite must pass), the
// judge reviews the change against the finding, and what holds up is opened as a draft pull
// request for you to review. Nothing is merged. A fix that doesn't hold up stays in the list with
// the reason (and, when you asked for it, is filed as an issue so it isn't lost).
//
// A hunt can run as a team: several hunters at once on the same scope, each told its own lens
// (correctness, failure paths, security…), on an equal share of the cost limit. When all of them
// are done, their findings are put together: the same bug found by two hunters is one finding,
// marked with how many found it and ranked first. Then the judge checks each one once, as for a
// single hunter.
//
// A hunt can write tests instead (mode "tests"): an agent on its own branch finds what the tests
// leave out in the project or folder (code no test reaches, edge cases, error paths) and writes
// tests for it in the project's own style, measuring coverage before and after when the project
// can. Only test files may change. A new test that fails because the code is wrong is not fixed:
// it is taken out of the branch and reported as a bug, with the test as its evidence, and goes
// through the judge like any finding (and is filed as an issue when the hunt says so). What's
// left is checked (only tests changed, the suite passes, the judge finds the tests real) and
// opened as a draft pull request.
//
// Or steady flaky tests (mode "flaky"): before the agent starts, the app gathers which tests fail
// now and then: checks Landing saw pass on a re-run, and GitHub Actions runs that passed on a later
// attempt, with the tests their first attempt failed. The agent, on its own branch, makes each fail
// on purpose (many runs, several at once, a busy computer), finds why (a wait that passes on what
// was there before, a race with a process starting, a shared port or file, the order of tests,
// time zones, randomness) and fixes the test so it waits on the real thing. Longer timeouts,
// retries and skips are not fixes. A test that is flaky because the code has a race is reported
// as a bug. The fix goes out as a draft pull request only when only tests changed, the agent's
// runs fail before and pass after, the test command passes several times in a row here, and the
// judge finds the fix real. It can also keep a GitHub issue for each flaky test CI shows, opened,
// reopened and closed by itself (flakytrack.js), when the hunt says so.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { briefDir } from './brief.js';
import { held } from './hold.js';
import { isTest } from './logical.js';
import { FlakyTracker, QUIET_DAYS, trackedView } from './flakytrack.js';
import { pickSettings, templateFor, testsFor } from './testpick.js';

export const FINDINGS_FILE = 'FINDINGS.json';
export const findingsPath = (agentId) => path.join(briefDir(agentId), FINDINGS_FILE);
export const FIX_FILE = 'FIX.json';
export const fixPath = (agentId) => path.join(briefDir(agentId), FIX_FILE);

/** A hunt's agent: a PRD review's (prdreview.js) uses the same flag and is not one. */
const hunter = (a) => Boolean(a?.hunting) && a.hunting.mode !== 'prd';

export const MODES = { bugs: 'Find bugs', tests: 'Write tests for what the tests leave out', flaky: 'Steady the tests that fail now and then' };
// Name prefixes of the modes' hunts ("tests: shop/src").
const PREFIX = { tests: 'tests: ', flaky: 'flaky: ' };
// A flaky fix is run this many times in a row here before it goes out.
export const FLAKY_RERUNS = 3;
const MAX_FLAKES = 10;
export const FOCUS = { changes: 'What changed since the last run', module: 'The whole module, a part at a time' };
export const KINDS = {
  correctness: 'Wrong results and edge cases',
  concurrency: 'Races and deadlocks',
  errors: 'Error handling: swallowed, unchecked or wrong errors',
  resources: 'Leaks: files, connections, goroutines, memory',
  security: 'Security: injection, auth, secrets',
  data: 'Data loss or corruption',
  performance: 'Performance that breaks under load',
};
export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
// A team's lenses, in the order a team of a given size takes them.
export const LENSES = {
  correctness: { label: 'Correctness and edge cases', focus: 'wrong results and edge cases: empty, huge or unusual inputs, boundaries and off-by-one, inputs arriving together' },
  errors: { label: 'Error handling and failure paths', focus: 'what happens when things fail: I/O and network errors, timeouts, partial failure, retries, errors swallowed or reported wrongly, cleanup on the way out' },
  security: { label: 'Security and data', focus: 'untrusted input reaching queries, commands, paths or HTML; authentication and authorization; secrets in code or logs; data lost or corrupted' },
  concurrency: { label: 'Concurrency and state', focus: 'races, state changed from two places, ordering assumptions, deadlocks, state left inconsistent after a crash or restart' },
  contracts: { label: 'API contracts and compatibility', focus: 'callers and callees that disagree: changed signatures, return shapes, status codes, config or file formats, and old data or clients that still use the old shape' },
};
export const TEAM = { min: 2, max: 5, lenses: ['correctness', 'errors', 'security'] };
export const SCHEDULES = { manual: 'Only when you press Hunt now', nightly: 'Every night (1–5am), when no hunt is running' };
export const STATUSES = ['open', 'fixing', 'pr', 'done', 'filed', 'notbug', 'snoozed', 'dropped'];

const MAX_FINDINGS = 500;
const MAX_RUNS = 20;
const KEEP_AT = 0.6;
// Fix automatically: at most this many pull requests a run, and never for less than this each.
export const MAX_AUTO_PRS = 3;
const MIN_FIX_USD = 0.5;
// A team hunter's share of the cost limit is at least this.
const MIN_HUNTER_USD = 0.5;
const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (s, n) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const now = () => new Date().toISOString();

/** A folder in the repository: relative, no way out of it. Empty means the whole repository. */
export function cleanPath(p) {
  const v = String(p ?? '').trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (!v) return '';
  if (v.split('/').some((s) => s === '..') || path.isAbsolute(v)) throw err(400, 'The folder is a path inside the repository, like pkg/providers');
  return v.slice(0, 300);
}

/** The hunter's instructions: read-only, findings with evidence in `file` as JSON. */
export function hunterPrompt(file, h) {
  if (h.mode === 'tests') return testWriterPrompt(file, h);
  if (h.mode === 'flaky') return flakyPrompt(file, h);
  const where = h.path ? `the folder ${h.path} (and what it calls, as far as needed to judge a bug)` : 'the repository';
  const kinds = h.kinds?.length ? h.kinds.map((k) => KINDS[k] ?? k).join('; ') : 'any kind of bug';
  const scope =
    h.focus === 'changes'
      ? h.since
        ? `Look at what changed in ${where} since commit ${h.since}: "git log --oneline ${h.since}..HEAD -- ${h.path || '.'}" and "git diff ${h.since}..HEAD -- ${h.path || '.'}". Read enough of the code around each change to judge it.`
        : `Look at what changed in ${where} in the last 14 days: "git log --since=14.days --oneline -- ${h.path || '.'}" and the diffs of those commits. Read enough of the code around each change to judge it.`
      : `Go through ${where}, a part at a time. ${h.covered?.length ? `Earlier runs covered: ${h.covered.slice(-40).join(', ')}. Start with what they didn't, or what changed since.` : 'Start with the code that matters most: entry points, shared state, I/O and error paths.'} Note in "covered" what you went through.`;
  const lens = LENSES[h.lens];
  return [
    `You are hunting for bugs in this repository for the user, in the background. Scope: ${where}. Looking for: ${kinds}.`,
    lens
      ? `You are one of ${h.team ?? 'several'} hunters on this at once, each with a lens of its own; the others cover the rest, so go deep on yours. Your lens: ${lens.label}: ${lens.focus}. Report a bug outside it only when it is serious and you can prove it.`
      : null,
    scope,
    "Don't change the code: never commit, push, open pull requests or edit files in the repository. You may build, run the tests, and write new test files to prove a bug (outside the repository's own test folders if you can, or delete them afterwards). The user decides what to fix.",
    'Report only real bugs: behaviour that is wrong for some input, timing or state the code can actually get into. Not style, naming, missing comments, refactoring ideas or speculation. ' +
      'For each, prove it: best is a test that fails (say how you ran it and what it printed); else the exact path through the code, with file:line steps, from an input or event to the wrong result. ' +
      "If you can't show how it fails, leave it out. Fewer, solid findings are worth far more than many weak ones.",
    `Write your findings to ${file} as JSON, and keep it current while you work:\n` +
      '{\n' +
      '  "headSha": "<git rev-parse HEAD>",\n' +
      '  "covered": ["<folders or files you went through>"],\n' +
      '  "findings": [{\n' +
      '    "title": "<short: what goes wrong>",\n' +
      '    "file": "<path>", "line": <line or null>,\n' +
      `    "kind": "${Object.keys(KINDS).join('|')}",\n` +
      `    "severity": "${SEVERITIES.join('|')}",\n` +
      '    "why": "<how it fails: the input or timing, what happens, what should happen>",\n' +
      '    "evidence": { "type": "test" | "trace", "detail": "<the failing test\'s output, or the file:line steps>", "test": "<the test code, when you wrote one>" },\n' +
      '    "fix": "<what would fix it, in a sentence or two>",\n' +
      '    "confidence": <0 to 1>\n' +
      '  }],\n' +
      '  "notes": "<what you checked and found fine, in a few lines>"\n' +
      '}',
    'When you are done, set your status as done in the brief, with how many bugs you found in one line.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A test writer's instructions: tests only, on its own branch; bugs its tests show, reported, not fixed. */
export function testWriterPrompt(file, h) {
  const where = h.path ? `the folder ${h.path}` : 'the repository';
  const kinds = h.kinds?.length ? ` Pay most attention to: ${h.kinds.map((k) => KINDS[k] ?? k).join('; ')}.` : '';
  const scope =
    h.focus === 'changes'
      ? h.since
        ? `Start with what changed in ${where} since commit ${h.since} ("git diff ${h.since}..HEAD -- ${h.path || '.'}"), then what it calls.`
        : `Start with what changed in ${where} in the last 14 days ("git log --since=14.days --oneline -- ${h.path || '.'}"), then what it calls.`
      : `Go through ${where}, a part at a time. ${h.covered?.length ? `Earlier runs covered: ${h.covered.slice(-40).join(', ')}. Start with what they didn't, or what changed since.` : 'Start with the code that matters most and is tested least.'} Note in "covered" what you went through.`;
  return [
    `You are writing tests for this repository for the user, in the background, on a branch of your own. Scope: ${where}.${kinds} Nobody will answer questions: decide yourself.`,
    `${h.testCommand ? `The project's tests run with: ${h.testCommand}.` : "Find how the project's tests run (package.json, Makefile, pyproject, CI config)."} Run them first, as they are.`,
    "Measure coverage first if the project can without adding anything (its own coverage script or settings, node --test --experimental-test-coverage, c8 or nyc when installed, pytest --cov when pytest-cov is installed, go test -cover). Don't install packages or change the project's settings to do it; if it can't, say so and go by reading the code.",
    scope,
    'Find what the tests leave out: functions and branches no test reaches; edge cases (empty, missing, huge or unusual input, boundaries and off-by-one, unicode, time zones); error and failure paths (bad input, I/O and network errors, timeouts); and behaviour callers rely on that nothing pins down. ' +
      "Write tests for them in the project's own framework, style and folders, next to the tests there are. Each test checks a real result with real assertions: no tests that only run code, snapshot whatever comes out, or assert what the code happens to do when that is clearly wrong. Keep them fast and independent: no network, no sleeps, no order between them.",
    "Change only test files (and test fixtures). Don't change the product code, the project's settings, its dependencies or other tests' expectations. Don't commit, push or open a pull request: that's done for you once the tests are checked.",
    'When a new test fails because the code is wrong (not the test): that is a bug. Don\'t fix the code. Take that test out of your changes, and report the bug with the test as its evidence. Run the whole suite at the end: with your tests in, it must pass.',
    `Write what you did to ${file} as JSON, and keep it current while you work:\n` +
      '{\n' +
      '  "headSha": "<git rev-parse HEAD>",\n' +
      '  "covered": ["<folders or files you went through>"],\n' +
      '  "tests": {\n' +
      '    "added": [{ "file": "<test file>", "count": <tests in it you added>, "covers": "<what they cover, in a line>" }],\n' +
      '    "coverage": { "command": "<how you measured>", "before": <percent or null>, "after": <percent or null> },\n' +
      '    "suite": { "command": "<how you ran all the tests>", "passed": true|false, "output": "<the last lines it printed>" },\n' +
      '    "gaps": ["<what is still untested and why you left it>"]\n' +
      '  },\n' +
      '  "findings": [{ "title": "<short: what goes wrong>", "file": "<path>", "line": <line or null>,\n' +
      `    "kind": "${Object.keys(KINDS).join('|')}", "severity": "${SEVERITIES.join('|')}",\n` +
      '    "why": "<the input, what happens, what should happen>",\n' +
      '    "evidence": { "type": "test", "detail": "<the failing test\'s output>", "test": "<the test code>" },\n' +
      '    "fix": "<what would fix it>", "confidence": <0 to 1> }],\n' +
      '  "notes": "<what you found well tested already, in a few lines>"\n' +
      '}',
    'When you are done, set your status as done in the brief, with how many tests you added and how many bugs they showed, in one line.',
  ].join('\n\n');
}

const pct = (v) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 10) / 10 : null;
};

/** A test writer's "tests" section, cleaned up, or null. */
export function normalizeTests(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const added = (Array.isArray(raw.added) ? raw.added : [])
    .filter((a) => a?.file)
    .slice(0, 100)
    .map((a) => ({ file: clip(a.file, 300), count: Math.max(0, Math.min(10_000, Math.floor(Number(a.count) || 0))), covers: clip(a.covers, 300) }));
  const c = raw.coverage ?? {};
  return {
    added,
    coverage: { command: c.command ? clip(c.command, 300) : null, before: pct(c.before), after: pct(c.after) },
    suite: { command: raw.suite?.command ? clip(raw.suite.command, 300) : null, passed: raw.suite?.passed === true, output: clip(raw.suite?.output, 2000) },
    gaps: (Array.isArray(raw.gaps) ? raw.gaps : []).slice(0, 30).map((g) => clip(g, 300)).filter(Boolean),
  };
}

/** The files a diff changes (added, changed or removed), from its ---/+++ lines. */
export function changedPaths(diff) {
  const out = new Set();
  for (const m of String(diff ?? '').matchAll(/^(?:---|\+\+\+) (?:a|b)\/(.+?)\t?$/gm)) out.add(m[1]);
  return [...out];
}

/** What a failed test run says, in brief: its failing and error lines first, else its last lines. */
export function failedLines(output, max = 400) {
  const lines = String(output ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const bad = lines.filter((l) => /^(not ok|FAIL|✖|×)\b|\b(Error|FAILED|AssertionError)\b/.test(l) && !/^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b/.test(l));
  return clip((bad.length ? [...new Set(bad)].slice(0, 4) : lines.slice(-4)).join(' · '), max);
}

/** Why a test writer's work can't go out as a pull request, or null when it can. */
export function testsProblem(report, files) {
  if (!files.length) return 'It added no tests';
  const other = files.filter((f) => !isTest(f));
  if (other.length) return `It changed files that aren't tests: ${other.slice(0, 5).join(', ')}${other.length > 5 ? ` and ${other.length - 5} more` : ''}`;
  if (!report) return 'It wrote no report of the tests it added';
  if (!report.suite.passed) return 'The test suite fails with its tests (as it ran it)';
  return null;
}

/** The judge's question: are these tests real, and do they leave the code alone? */
export function testsCheckPrompt(h, diff) {
  return [
    `An agent wrote tests for ${h.path ? `the folder ${h.path} of ` : ''}a project without a person watching. Review them before they go to the user as a pull request: do they check real behaviour with real assertions, cover cases that weren't covered, and stay fast and independent? Reject tests that only run code without checking the result, assert behaviour that is plainly wrong, skip or loosen other tests, depend on the network, timing or order, or change anything that isn't a test.`,
    `The change:\n${String(diff ?? '').slice(0, 30_000)}`,
    'Reply with JSON only: { "ok": true|false, "confidence": <0 to 1>, "reason": "<one or two sentences>" }',
  ].join('\n\n');
}

/** The draft pull request's description: what the tests cover, how they were checked, the bugs they showed. */
export function testsPrBody(h, report, check, bugs = [], testCommand = null) {
  const c = report?.coverage;
  const n = (report?.added ?? []).reduce((t, a) => t + a.count, 0);
  return [
    `Tests for what the tests left out in ${h.path ? `\`${h.path}\`` : 'the repository'}, written by a test writing hunt.`,
    report?.added?.length ? `**Added** (${n || 'some'} test${n === 1 ? '' : 's'})\n\n${report.added.map((a) => `- \`${a.file}\`${a.count ? ` (${a.count})` : ''}${a.covers ? `: ${a.covers}` : ''}`).join('\n')}` : null,
    c && (c.before !== null || c.after !== null) ? `**Coverage**, as the agent measured it${c.command ? ` (\`${c.command}\`)` : ''}: ${c.before ?? '?'}% before, ${c.after ?? '?'}% after.` : null,
    '**How they were checked**',
    [
      '- Only test files changed.',
      `- The whole suite passes with them${report?.suite?.command ? ` (\`${report.suite.command}\`)` : ''}.`,
      testCommand ? `- Run again here before this pull request: \`${testCommand}\` passes.` : null,
      check ? `- The AI judge reviewed the tests: ${check.reason || 'they hold up'} (confidence ${Math.round(check.confidence * 100)}%).` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    bugs.length ? `**Bugs the new tests showed** (left out of this pull request, since they fail)\n\n${bugs.map((f) => `- ${f.title}${f.file ? ` (\`${f.file}${f.line ? `:${f.line}` : ''}\`)` : ''}${f.issueUrl ? `: ${f.issueUrl}` : ''}`).join('\n')}` : null,
    report?.gaps?.length ? `**Still untested**\n\n${report.gaps.map((g) => `- ${g}`).join('\n')}` : null,
    '_Opened as a draft by AI Agent Manager. Nothing was merged: look it over, then mark it ready._',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * The tests a CI log shows failing ("not ok 3 - name", "✖ name", "FAIL path", "--- FAIL: TestX",
 * "FAILED path::test"), each once, from `gh run view --log-failed` (job, step and time stamp first).
 */
export function failingTests(log, max = 8) {
  const out = new Set();
  for (const raw of String(log ?? '').split('\n')) {
    const l = raw.replace(/^[^\t]*\t[^\t]*\t/, '').replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '').trim();
    const m = /^not ok \d+ - (.+)$/.exec(l) ?? /^✖ (.+?)(?: \([\d.]+m?s\))?$/.exec(l) ?? /^--- FAIL: (\S+)/.exec(l) ?? /^FAILED (\S+::\S+)/.exec(l) ?? /^FAIL (\S+\.\w+)\b/.exec(l);
    if (m && !/^(tests?|failing tests:)$/i.test(m[1])) out.add(clip(m[1], 200));
    if (out.size >= max) break;
  }
  return [...out];
}

/** What was seen of flaky tests, cleaned up: [{ where, what, tests[], url, at }], newest first. */
export function normalizeFlakes(list) {
  return (Array.isArray(list) ? list : [])
    .filter((f) => f && (f.tests?.length || f.what))
    .map((f) => ({ where: clip(f.where, 80) || 'CI', what: clip(f.what, 200), tests: (Array.isArray(f.tests) ? f.tests : []).slice(0, 8).map((t) => clip(t, 200)), url: /^https:\/\//.test(f.url ?? '') ? clip(f.url, 300) : null, at: f.at ?? null }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, MAX_FLAKES);
}

/** A flaky test steadier's instructions: make it fail, find why, fix the test (not the timeout). */
export function flakyPrompt(file, h) {
  const where = h.path ? `the folder ${h.path}` : 'the repository';
  const seen = (h.flakes ?? []).map((f) => `- ${f.where}${f.what ? ` (${f.what})` : ''}${f.at ? `, ${String(f.at).slice(0, 10)}` : ''}: ${f.tests.length ? f.tests.join('; ') : 'the failing tests were not named'}${f.url ? ` ${f.url}` : ''}`);
  return [
    `You are steadying flaky tests in this repository for the user, in the background, on a branch of your own: tests in ${where} that fail now and then and pass when run again. Nobody will answer questions: decide yourself.`,
    seen.length || h.named
      ? `What was seen:\n${[...seen, h.named ? `- The user names: ${h.named}` : null].filter(Boolean).join('\n')}`
      : `Nothing was seen failing yet. Find the likely ones: tests that wait on timers or sleeps, start processes or servers, share ports, files or global state, or depend on order, time or randomness. ${h.testCommand ? '' : 'Look at the CI config too.'}`,
    `${h.testCommand ? `The project's tests run with: ${h.testCommand}.` : "Find how the project's tests run (package.json, Makefile, pyproject, CI config)."} Find how to run one test or one file on its own.`,
    'For each test: first make it fail on purpose, and count. Run it many times (20 or more when it is fast), several copies at once, and with the computer busy (a few processes spinning the CPU), as a crowded CI runner is. Note the runs and the failures, and what it printed when it failed. A test you can\'t make fail: read it for the cause anyway, and fix it only if you can show the cause in the code; else say so in "notReproduced".',
    'Then find why it fails, and fix the test so it waits on the real thing: wait for the state or event it needs, not for an amount of time; read what it needs fresh, not what an earlier step left; start what it needs before it acts (a process ready, a handler set); use its own port, folder and data; make clocks, time zones and random numbers fixed. ' +
      "Longer timeouts alone, retries, sleeps, skipping or loosening the assertion are not fixes: don't. Then run it again the same way and count: it must not fail.",
    "Change only tests and their helpers and fixtures. Don't commit, push or open a pull request: that's done for you once the fix is checked. If a test is flaky because the product code has a race (the test is right), don't fix the code: report it as a bug, with how you made it fail as its evidence.",
    'Run the whole suite at the end: it must pass.',
    `Write what you did to ${file} as JSON, and keep it current while you work:\n` +
      '{\n' +
      '  "headSha": "<git rev-parse HEAD>",\n' +
      '  "flaky": {\n' +
      '    "command": "<how you ran them many times, busy>",\n' +
      '    "tests": [{ "name": "<test>", "file": "<test file>", "cause": "<why it failed now and then>", "fix": "<what you changed>",\n' +
      '      "before": { "runs": <n>, "fails": <n> }, "after": { "runs": <n>, "fails": <n> } }],\n' +
      '    "notReproduced": ["<test: what you tried, and what you think>"],\n' +
      '    "suite": { "command": "<how you ran all the tests>", "passed": true|false, "output": "<the last lines it printed>" }\n' +
      '  },\n' +
      '  "findings": [{ "title": "<short: the race in the code>", "file": "<path>", "line": <line or null>,\n' +
      `    "kind": "${Object.keys(KINDS).join('|')}", "severity": "${SEVERITIES.join('|')}",\n` +
      '    "why": "<the timing, what happens, what should happen>",\n' +
      '    "evidence": { "type": "test", "detail": "<how you made it fail, and what it printed>", "test": "<the test>" },\n' +
      '    "fix": "<what would fix it>", "confidence": <0 to 1> }],\n' +
      '  "notes": "<anything else, in a few lines>"\n' +
      '}',
    'When you are done, set your status as done in the brief, with how many tests you steadied, in one line.',
  ].join('\n\n');
}

const count = (v) => Math.max(0, Math.min(1_000_000, Math.floor(Number(v) || 0)));

/** A steadier's "flaky" section, cleaned up, or null. */
export function normalizeFlaky(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tests = (Array.isArray(raw.tests) ? raw.tests : [])
    .filter((t) => t?.name)
    .slice(0, 30)
    .map((t) => ({ name: clip(t.name, 200), file: clip(t.file, 300), cause: clip(t.cause, 600), fix: clip(t.fix, 600), before: { runs: count(t.before?.runs), fails: count(t.before?.fails) }, after: { runs: count(t.after?.runs), fails: count(t.after?.fails) } }));
  return {
    command: raw.command ? clip(raw.command, 300) : null,
    tests,
    notReproduced: (Array.isArray(raw.notReproduced) ? raw.notReproduced : []).slice(0, 20).map((g) => clip(g, 400)).filter(Boolean),
    suite: { command: raw.suite?.command ? clip(raw.suite.command, 300) : null, passed: raw.suite?.passed === true, output: clip(raw.suite?.output, 2000) },
  };
}

/** Why a steadier's fix can't go out, or null when it can. */
export function flakyProblem(report, files) {
  if (!files.length) return report?.tests?.length ? 'It changed no tests' : 'It found no test it could make fail';
  const other = files.filter((f) => !isTest(f));
  if (other.length) return `It changed files that aren't tests: ${other.slice(0, 5).join(', ')}${other.length > 5 ? ` and ${other.length - 5} more` : ''}`;
  if (!report?.tests?.length) return 'It wrote no report of the tests it steadied';
  const still = report.tests.filter((t) => t.after.fails > 0 || !t.after.runs);
  if (still.length) return `${still.map((t) => t.name).slice(0, 3).join('; ')}: ${still[0].after.runs ? `still failed ${still[0].after.fails} of ${still[0].after.runs} after the fix` : 'not run again after the fix'}`;
  if (!report.suite.passed) return 'The test suite fails with its change (as it ran it)';
  return null;
}

/** The judge's question: is this a real fix of the cause, or a longer wait? */
export function flakyCheckPrompt(h, report, diff) {
  return [
    `An agent fixed tests that fail now and then${h.path ? ` in the folder ${h.path}` : ''}, without a person watching. Review the fix before it goes to the user as a pull request: does it remove the cause it names, so the test waits on the real state or event, uses its own resources, and fixes time and randomness? ` +
      'Reject a fix that only makes timeouts longer, adds retries or sleeps, skips or disables tests, loosens what they check, or changes anything that is not a test, its helpers or fixtures.',
    `What it says it found:\n${(report?.tests ?? []).map((t) => `- ${t.name}: ${t.cause} Fixed by: ${t.fix} (failed ${t.before.fails} of ${t.before.runs} before, ${t.after.fails} of ${t.after.runs} after)`).join('\n')}`,
    `The change:\n${String(diff ?? '').slice(0, 30_000)}`,
    'Reply with JSON only: { "ok": true|false, "confidence": <0 to 1>, "reason": "<one or two sentences>" }',
  ].join('\n\n');
}

/** The draft pull request's description: each test, why it failed, the fix, the counts. */
export function flakyPrBody(h, report, check, bugs = [], testCommand = null, reruns = FLAKY_RERUNS, only = null) {
  return [
    `Steadies tests that failed now and then${h.path ? ` in \`${h.path}\`` : ''}, from a flaky test hunt.`,
    (report?.tests ?? []).map((t) => `**${t.name}**${t.file ? ` (\`${t.file}\`)` : ''}\n\n- Why: ${t.cause || '—'}\n- Fix: ${t.fix || '—'}\n- Failed ${t.before.fails} of ${t.before.runs} runs before, ${t.after.fails} of ${t.after.runs} after${report.command ? `, run with \`${report.command}\`` : ''}.`).join('\n\n'),
    (h.flakes ?? []).length ? `**Seen failing**\n\n${h.flakes.map((f) => `- ${f.where}: ${f.tests.join('; ') || f.what}${f.url ? ` (${f.url})` : ''}`).join('\n')}` : null,
    '**How it was checked**',
    [
      '- Only tests, their helpers and fixtures changed.',
      `- The whole suite passes${report?.suite?.command ? ` (\`${report.suite.command}\`)` : ''}.`,
      testCommand && only ? `- Run again here before this pull request: \`${testCommand}\` passed once, then the tests it changed (\`${only}\`) passed ${reruns - 1} more times in a row.` : testCommand ? `- Run again here ${reruns} times in a row before this pull request: \`${testCommand}\` passed each time.` : null,
      check ? `- The AI judge reviewed the fix: ${check.reason || 'it holds up'} (confidence ${Math.round(check.confidence * 100)}%).` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    bugs.length ? `**Races in the code it found** (not fixed here)\n\n${bugs.map((f) => `- ${f.title}${f.file ? ` (\`${f.file}${f.line ? `:${f.line}` : ''}\`)` : ''}${f.issueUrl ? `: ${f.issueUrl}` : ''}`).join('\n')}` : null,
    report?.notReproduced?.length ? `**Couldn't make fail**\n\n${report.notReproduced.map((g) => `- ${g}`).join('\n')}` : null,
    '_Opened as a draft by AI Agent Manager. Nothing was merged: look it over, then mark it ready._',
  ]
    .filter(Boolean)
    .join('\n\n');
}

const lineOf = (v) => (Number.isInteger(v) && v > 0 ? v : null);

/** FINDINGS.json, cleaned up: unknown values dropped, lengths capped. */
export function normalizeFindings(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const findings = (Array.isArray(raw.findings) ? raw.findings : [])
    .slice(0, 50)
    .map((f) =>
      f?.title && f?.why
        ? {
            title: clip(f.title, 200),
            file: f.file ? clip(f.file, 300) : null,
            line: lineOf(f.line),
            kind: KINDS[f.kind] ? f.kind : 'correctness',
            severity: SEVERITIES.includes(f.severity) ? f.severity : 'medium',
            why: clip(f.why, 3000),
            evidence: { type: f.evidence?.type === 'test' ? 'test' : 'trace', detail: clip(f.evidence?.detail, 4000), test: f.evidence?.test ? clip(f.evidence.test, 6000) : null },
            fix: clip(f.fix, 1000),
            confidence: Math.max(0, Math.min(1, Number(f.confidence) || 0)),
          }
        : null,
    )
    .filter(Boolean);
  return {
    headSha: /^[0-9a-f]{7,40}$/i.test(raw.headSha ?? '') ? raw.headSha : null,
    covered: (Array.isArray(raw.covered) ? raw.covered : []).slice(0, 100).map((c) => clip(c, 200)).filter(Boolean),
    findings,
    notes: clip(raw.notes, 2000),
    tests: normalizeTests(raw.tests),
    flaky: normalizeFlaky(raw.flaky),
  };
}

/** The hunter's FINDINGS.json: { ...findings, updatedAt } or null (missing or not JSON yet). */
export function readFindings(agentId) {
  try {
    const file = findingsPath(agentId);
    const st = fs.statSync(file);
    const text = fs.readFileSync(file, 'utf8');
    const got = normalizeFindings(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)));
    return got ? { ...got, updatedAt: st.mtime.toISOString() } : null;
  } catch {
    return null;
  }
}

/** The same bug found again: same file and the same words in its title (line numbers move). */
export function fingerprint(huntKey, f) {
  const words = String(f.title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .sort()
    .join(' ');
  return crypto.createHash('sha1').update(`${huntKey}|${f.file ?? ''}|${words}`).digest('hex').slice(0, 12);
}

/** A team's lenses from what was asked: known ones, no repeats, 2 to 5; the default three otherwise. */
export function teamLenses(list) {
  const picked = [...new Set((Array.isArray(list) ? list : []).filter((k) => LENSES[k]))];
  if (!picked.length) return [...TEAM.lenses];
  if (picked.length < TEAM.min || picked.length > TEAM.max) throw err(400, `A team has ${TEAM.min} to ${TEAM.max} lenses, one hunter each`);
  return picked;
}

/** Each hunter's share of the run's cost limit, in whole cents. */
export function splitBudget(maxUsd, n) {
  return Math.floor((Number(maxUsd) / Math.max(1, n)) * 100) / 100;
}

const titleWords = (t) => new Set(String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));
const overlap = (a, b) => {
  const x = titleWords(a);
  const y = titleWords(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
};
const normFile = (f) => String(f ?? '').replace(/\\/g, '/').replace(/^\.?\/+/, '').toLowerCase();

/**
 * Two hunters' findings are the same bug: in the same file, on nearly the same line, or a few
 * lines apart and told in some of the same words, or told in much the same words; without a file,
 * told in much the same words. Line nearness alone isn't enough further apart: in a small file,
 * two bugs a few lines apart are often different bugs.
 */
export function sameBug(a, b) {
  const fa = normFile(a.file);
  const fb = normFile(b.file);
  const words = overlap(a.title, b.title);
  if (fa && fb) {
    if (fa !== fb) return false;
    const apart = a.line && b.line ? Math.abs(a.line - b.line) : null;
    if (apart !== null && apart <= 2) return true;
    if (apart !== null && apart <= 8 && words >= 0.2) return true;
    return words >= 0.4;
  }
  return words >= 0.6;
}

const SEV_RANK = (s) => (SEVERITIES.includes(s) ? SEVERITIES.indexOf(s) : SEVERITIES.length);

/**
 * A team's findings put together. `parts` are [{ agentId, lens, findings }]. The same bug found by
 * several hunters is one: told by the one with the best evidence (a failing test, then the surest),
 * at the worst severity any gave it, with the lenses and hunters that found it. Ranked: found by
 * more hunters first, then by severity, then by how sure.
 */
export function mergeTeam(parts) {
  const groups = [];
  for (const p of parts) {
    for (const f of p.findings ?? []) {
      // Against the first of each group, not any of it: near the near one is not always the same bug.
      const g = groups.find((x) => sameBug(x.members[0].f, f));
      const m = { f, lens: p.lens, agentId: p.agentId };
      if (g) g.members.push(m);
      else groups.push({ members: [m] });
    }
  }
  const better = (a, b) => (a.evidence.type === 'test') - (b.evidence.type === 'test') || a.confidence - b.confidence || SEV_RANK(b.severity) - SEV_RANK(a.severity);
  return groups
    .map(({ members }) => {
      const best = members.reduce((a, b) => (better(b.f, a.f) > 0 ? b : a));
      const severity = members.map((m) => m.f.severity).sort((a, b) => SEV_RANK(a) - SEV_RANK(b))[0];
      const hunters = [...new Set(members.map((m) => m.agentId))];
      return { ...best.f, severity, lenses: [...new Set(members.map((m) => m.lens).filter(Boolean))], hunters: hunters.length, hunterIds: hunters, foundBy: best.agentId, all: members.map((m) => m.f) };
    })
    .sort((a, b) => b.hunters - a.hunters || SEV_RANK(a.severity) - SEV_RANK(b.severity) || b.confidence - a.confidence);
}

/** The judge's question: does this finding hold up against the code? */
export function checkPrompt(f, snippet) {
  return [
    'A bug-hunting agent reported the bug below. Check it independently against the code: is it a real bug that can happen, and is the evidence sound? Agents over-report: reject speculation, style, things the code already handles, and anything the evidence does not show.',
    `Bug: ${f.title}\nWhere: ${f.file ?? '?'}${f.line ? `:${f.line}` : ''}\nKind: ${f.kind}, severity ${f.severity}\nHow it fails: ${f.why}\nEvidence (${f.evidence.type}): ${f.evidence.detail}${f.evidence.test ? `\nTest:\n${f.evidence.test}` : ''}`,
    snippet ? `The code around it:\n${snippet}` : 'The code around it could not be read.',
    'Reply with JSON only: { "real": true|false, "confidence": <0 to 1>, "severity": "critical|high|medium|low", "reason": "<one or two sentences>" }',
  ].join('\n\n');
}

/** Lines around `line` of `file` in `dir`, numbered; null when it can't be read. */
export function snippetOf(dir, file, line, around = 40) {
  if (!dir || !file) return null;
  try {
    const full = path.resolve(dir, file);
    if (!full.startsWith(path.resolve(dir) + path.sep)) return null;
    const lines = fs.readFileSync(full, 'utf8').split('\n');
    const at = line ? line - 1 : 0;
    const from = Math.max(0, at - around);
    return lines
      .slice(from, Math.min(lines.length, at + around))
      .map((l, i) => `${from + i + 1}: ${l}`)
      .join('\n')
      .slice(0, 12_000);
  } catch {
    return null;
  }
}

/** Whether a finding is kept: the judge's word when it gave one, else a failing test. */
export function keep(f, check) {
  if (check) return Boolean(check.real) && check.confidence >= KEEP_AT;
  return f.evidence.type === 'test' && f.confidence >= KEEP_AT;
}

/** What a Fix agent is asked to do. */
export function fixIntent(f) {
  return [
    `Fix this bug found by a bug hunt: ${f.title}`,
    `Where: ${f.file ?? '?'}${f.line ? `:${f.line}` : ''} (${f.kind}, ${f.severity})`,
    `How it fails: ${f.why}`,
    `Evidence (${f.evidence.type}): ${f.evidence.detail}`,
    f.evidence.test ? `A test that shows it:\n${f.evidence.test}` : null,
    f.fix ? `Suggested fix: ${f.fix}` : null,
    'First confirm it with a test that fails, then fix it so the test passes, without changing other behaviour. If it turns out not to be a bug, say why and stop.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** What an automatic fix agent is asked to do: the finding (its request). */
export function autoFixIntent(f) {
  return `Bug fix: ${f.title}\n\n${fixIntent(f)}`;
}

/** An automatic fix agent's instructions: proven, unattended, and a report in `file`. */
export function fixerPrompt(file, fixing = {}) {
  return [
    `This fix runs without the user: nobody will answer questions, so decide yourself, and keep the change as small as the fix needs. ${fixing.testCommand ? `The project's tests run with: ${fixing.testCommand}` : "Find how the project's tests run (package.json, Makefile, CI config)."}`,
    "1. Add a test for the bug to the project's tests and run it: it must fail before the fix. 2. Fix it. 3. Run that test again (it must pass) and then the whole test suite (it must pass). Don't commit, push or open a pull request: that's done for you once the fix is checked.",
    `Write what happened to ${file} as JSON:\n` +
      '{ "fixed": true|false, "why": "<one or two sentences: the fix, or why you could not fix it or it is not a bug>",\n' +
      '  "test": { "file": "<the test file>", "before": "fail|pass", "after": "fail|pass" },\n' +
      '  "suite": { "command": "<how you ran all the tests>", "passed": true|false, "output": "<the last lines it printed>" } }',
    'Then set your status as done in the brief.',
  ].join('\n\n');
}

/** FIX.json, cleaned up, or null. */
export function normalizeFix(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.fixed !== 'boolean') return null;
  const pf = (v) => (v === 'pass' || v === 'fail' ? v : null);
  return {
    fixed: raw.fixed,
    why: clip(raw.why, 1000),
    test: { file: raw.test?.file ? clip(raw.test.file, 300) : null, before: pf(raw.test?.before), after: pf(raw.test?.after) },
    suite: { command: raw.suite?.command ? clip(raw.suite.command, 300) : null, passed: raw.suite?.passed === true, output: clip(raw.suite?.output, 2000) },
  };
}

/** A fix agent's FIX.json, or null. */
export function readFix(agentId) {
  try {
    const text = fs.readFileSync(fixPath(agentId), 'utf8');
    return normalizeFix(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)));
  } catch {
    return null;
  }
}

/** Why a fix's own report doesn't hold up, or null when it does. */
export function fixProblem(report) {
  if (!report) return 'The fix agent wrote no report';
  if (!report.fixed) return `The fix agent didn't fix it${report.why ? `: ${report.why}` : ''}`;
  if (report.test.before !== 'fail') return "Its test didn't fail before the fix, so it doesn't show the bug";
  if (report.test.after !== 'pass') return "Its test still fails after the fix";
  if (!report.suite.passed) return 'The test suite fails with the fix';
  return null;
}

/** The judge's question: does this change fix the finding, and nothing else? */
export function fixCheckPrompt(f, diff) {
  return [
    'An agent fixed the bug below without a person watching. Review its change before it goes to the user as a pull request: does it fix the bug at its cause, with a test that shows the bug, without changing other behaviour or weakening other tests? Reject changes that only hide the symptom, skip or loosen tests, or do unrelated things.',
    `Bug: ${f.title}\nWhere: ${f.file ?? '?'}${f.line ? `:${f.line}` : ''}\nHow it fails: ${f.why}`,
    `The change:\n${String(diff ?? '').slice(0, 30_000)}`,
    'Reply with JSON only: { "ok": true|false, "confidence": <0 to 1>, "reason": "<one or two sentences>" }',
  ].join('\n\n');
}

/** The draft pull request's description: the finding, how the fix was checked. */
export function fixPrBody(f, report, check, testCommand = null) {
  return [
    `Fixes a bug found by a bug hunt.`,
    findingMarkdown(f).replace(/\n\n_Found by a bug hunt in AI Agent Manager\._$/, ''),
    '**How the fix was checked**',
    [
      `- The test${report.test.file ? ` (\`${report.test.file}\`)` : ''} failed before the fix and passes after it.`,
      `- The whole suite passes${report.suite.command ? ` (\`${report.suite.command}\`)` : ''}.`,
      testCommand ? `- Run again here before this pull request: \`${testCommand}\` passes.` : null,
      check ? `- The AI judge reviewed the change: ${check.reason || 'it holds up'} (confidence ${Math.round(check.confidence * 100)}%).` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    '_Opened as a draft by AI Agent Manager. Nothing was merged: look it over, then mark it ready._',
  ].join('\n\n');
}

/** The finding as an issue, in Markdown. */
export function findingMarkdown(f) {
  return [
    `**Where:** \`${f.file ?? '?'}${f.line ? `:${f.line}` : ''}\` · ${KINDS[f.kind] ?? f.kind} · severity ${f.severity}`,
    '',
    `**How it fails:** ${f.why}`,
    '',
    `**Evidence (${f.evidence.type === 'test' ? 'a failing test' : 'the path through the code'}):**`,
    '',
    '```',
    f.evidence.detail,
    '```',
    ...(f.evidence.test ? ['', '**Test:**', '', '```', f.evidence.test, '```'] : []),
    ...(f.fix ? ['', `**Suggested fix:** ${f.fix}`] : []),
    '',
    '_Found by a bug hunt in AI Agent Manager._',
  ].join('\n');
}

/** A GitHub new-issue link for the finding on `repo` (a GitHub URL), or null. */
export function issueLinkFor(repo, f) {
  const m = String(repo ?? '').match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (!m) return null;
  let body = findingMarkdown(f);
  if (body.length > 6000) body = `${body.slice(0, 5900)}\n\n_(cut short to fit the link)_`;
  return `https://github.com/${m[1]}/${m[2]}/issues/new?${new URLSearchParams({ title: f.title, labels: 'bug', body })}`;
}

export class BugHunts {
  /**
   * `judge` is the AI judge (ask(key, agent, prompt, validate)); `read` gives a hunter's findings
   * and `readFix` a fix agent's report (tests). `git` does what fixing automatically needs:
   * { diff(agentId), commit(agentId, message), pr(agentId, { title, body, draft }),
   *   test(agentId, command) → { passed, output }, fileIssue(project, { title, body }) → url }.
   */
  constructor({ manager, store, judge = null, log = () => {}, read = readFindings, readFix: rf = readFix, git = null }) {
    this.read = read;
    this.readFix = rf;
    this.git = git;
    this.tracker = new FlakyTracker({ git, log, save: () => store.save() });
    this.settling = new Set();
    this.manager = manager;
    this.store = store;
    this.judge = judge;
    this.log = log;
    this.checking = new Set();
    this.merging = new Set();
    this.onFinished = (agent) => {
      if (hunter(agent)) this.ingest(agent.id).catch((e) => this.log(`bughunt: ${e.message}`));
      else if (agent && !agent.hunting && this.autoFinding(agent.id)) this.settle(agent.id).catch((e) => this.log(`bughunt: ${e.message}`));
    };
    manager.on('finished', this.onFinished);
    this.timer = null;
  }

  close() {
    this.manager.off('finished', this.onFinished);
    clearInterval(this.timer);
  }

  get hunts() {
    return (this.store.data.bugHunts ??= []);
  }

  get findings() {
    return (this.store.data.bugFindings ??= []);
  }

  mustHunt(id) {
    const h = this.hunts.find((x) => x.id === id);
    if (!h) throw err(404, 'No such hunt');
    return h;
  }

  /** A hunt's settings, checked: { project, path, focus, kinds, schedule, maxUsd, name }. */
  settings(input = {}, prev = {}) {
    const project = String(input.project ?? prev.project ?? '').trim().replace(/^@/, '');
    if (!project) throw err(400, 'Pick a project to hunt in');
    const mode = input.mode ?? prev.mode ?? 'bugs';
    if (!MODES[mode]) throw err(400, `The mode is ${Object.keys(MODES).slice(0, -1).join(', ')} or ${Object.keys(MODES).at(-1)}`);
    if (!this.manager.resolveProject(project)) throw err(400, `No project @${project}; see agentmgr project ls`);
    const focus = input.focus ?? prev.focus ?? 'changes';
    if (!FOCUS[focus]) throw err(400, `The focus is ${Object.keys(FOCUS).join(' or ')}`);
    const kinds = (Array.isArray(input.kinds) ? input.kinds : prev.kinds ?? []).filter((k) => KINDS[k]);
    const schedule = input.schedule ?? prev.schedule ?? 'manual';
    if (!SCHEDULES[schedule]) throw err(400, `The schedule is ${Object.keys(SCHEDULES).join(' or ')}`);
    const raw = input.maxUsd === undefined ? prev.maxUsd ?? 5 : Number(input.maxUsd);
    if (!(Number.isFinite(raw) && raw > 0 && raw <= 500)) throw err(400, 'The cost limit per run is a number of dollars, up to 500');
    const p = cleanPath(input.path ?? prev.path ?? '');
    const fixAt = input.fixAt ?? prev.fixAt ?? 'high';
    if (!SEVERITIES.includes(fixAt)) throw err(400, `Fix automatically from ${SEVERITIES.join(', ')}`);
    const flag = (k) => Boolean(input[k] ?? prev[k] ?? false);
    const testCommand = clip(input.testCommand ?? prev.testCommand ?? '', 300) || null;
    // The tests you know are flaky, in your words (a steadier starts with them).
    const named = mode === 'flaky' ? clip(input.named ?? prev.named ?? '', 500) || null : null;
    // A test writer or steadier works alone, on its own branch.
    const team = mode === 'bugs' && flag('team');
    const lenses = team ? teamLenses(input.lenses ?? prev.lenses) : prev.lenses ?? null;
    // Flaky test issues on GitHub, kept by the app (flakytrack.js): only when asked, since it writes there.
    const track = mode === 'flaky' && flag('track');
    const quietDays = input.quietDays === undefined ? prev.quietDays ?? QUIET_DAYS : Number(input.quietDays);
    if (!(Number.isInteger(quietDays) && quietDays >= 1 && quietDays <= 90)) throw err(400, 'Quiet days, before a flaky test issue is closed, is a whole number from 1 to 90');
    if (team && splitBudget(raw, lenses.length) < MIN_HUNTER_USD) throw err(400, `A team of ${lenses.length} needs a cost limit of at least $${MIN_HUNTER_USD * lenses.length} (each hunter gets an equal share)`);
    return {
      project,
      mode,
      path: p,
      focus,
      kinds,
      schedule,
      maxUsd: Math.round(raw * 100) / 100,
      name: clip(input.name ?? prev.name ?? '', 80) || `${PREFIX[mode] ?? ''}${project}${p ? `/${p}` : ''}`,
      autoFix: flag('autoFix'),
      fixAt,
      fileIssues: flag('fileIssues'),
      testCommand,
      named,
      team,
      lenses,
      track,
      quietDays,
    };
  }

  add(input) {
    const h = { id: crypto.randomBytes(3).toString('hex'), ...this.settings(input), createdAt: now(), runs: [], covered: [], lastSha: null };
    this.hunts.push(h);
    this.store.save();
    return this.view(h);
  }

  update(id, input) {
    const h = this.mustHunt(id);
    Object.assign(h, this.settings(input, h));
    this.store.save();
    return this.view(h);
  }

  remove(id) {
    const i = this.hunts.findIndex((x) => x.id === id);
    if (i < 0) throw err(404, 'No such hunt');
    this.hunts.splice(i, 1);
    this.store.save();
    return { removed: id };
  }

  /**
   * Write tests now: the test writing hunt for this project and folder (made the first time,
   * its settings updated after), started at once.
   */
  writeTests(input = {}) {
    const want = this.settings({ focus: 'module', ...input, mode: 'tests' });
    const same = this.hunts.find((x) => x.mode === 'tests' && x.project === want.project && x.path === want.path);
    const h = same ? this.mustHunt(this.update(same.id, { ...input, mode: 'tests' }).id) : this.mustHunt(this.add({ focus: 'module', ...input, mode: 'tests' }).id);
    return this.run(h.id);
  }

  /**
   * Steady flaky tests now: the flaky test hunt for this project and folder (made the first time,
   * its settings updated after), started at once with what was seen failing.
   */
  async steadyTests(input = {}) {
    const want = this.settings({ focus: 'module', ...input, mode: 'flaky' });
    const busy = this.runningAgent();
    if (busy) throw err(409, `A hunt is running already (${busy.name}); one at a time`);
    const same = this.hunts.find((x) => x.mode === 'flaky' && x.project === want.project && x.path === want.path);
    const h = same ? this.mustHunt(this.update(same.id, { ...input, mode: 'flaky' }).id) : this.mustHunt(this.add({ focus: 'module', ...input, mode: 'flaky' }).id);
    return this.start(h.id);
  }

  /**
   * What was seen of the project's flaky tests: its agents' pull request checks that passed when
   * Landing ran them again, and GitHub Actions runs that passed on a later attempt (with the tests
   * their first attempt failed), kept on the hunt for its next run. Nothing seen is fine.
   */
  async gatherFlakes(h) {
    const seen = [];
    const runs = new Set();
    const ci = this.git?.flakes ? await this.git.flakes(h.project).catch((e) => (this.log(`bughunt: ${h.name}: couldn't read CI runs: ${e.message}`), [])) : [];
    for (const f of ci) {
      if (f.runId) runs.add(String(f.runId));
      seen.push(f);
    }
    for (const a of this.store.list()) {
      if (a.project !== h.project) continue;
      for (const [key, rec] of Object.entries(a.landing?.reruns ?? {})) {
        if (rec.result !== 'passed' || (rec.runs ?? []).some((id) => runs.has(String(id)))) continue;
        seen.push({ where: 'a pull request check', what: (rec.flaky ?? rec.checks ?? []).join(', '), tests: [], url: key.split('@')[0], at: rec.doneAt ?? rec.at });
      }
    }
    h.flakes = normalizeFlakes(seen);
    this.store.save();
    return h.flakes;
  }

  /** Run a hunt now; a flaky test hunt first looks again at what was seen failing. */
  async start(id, opts = {}) {
    const h = this.mustHunt(id);
    if (h.mode === 'flaky' && !this.runningAgent()) await this.gatherFlakes(h);
    return this.run(id, opts);
  }

  /** The hunt agent running now, if any (one at a time, so hunts never crowd out your own work). */
  runningAgent() {
    return this.store.list().find((a) => hunter(a) && a.desired === 'running' && !a.hunting.ingestedAt) ?? null;
  }

  /**
   * Start a run: a read-only agent on the hunt's project, capped at the hunt's cost limit. A team
   * hunt starts one per lens at once, each on an equal share of the limit.
   */
  run(id, { by = 'you' } = {}) {
    const h = this.mustHunt(id);
    const busy = this.runningAgent();
    if (busy) throw err(409, `A hunt is running already (${busy.name}); one at a time`);
    if (this.merging.size) throw err(409, "A team hunt's findings are being checked; one at a time");
    const base = { huntId: h.id, path: h.path, focus: h.focus, kinds: h.kinds, since: h.focus === 'changes' ? h.lastSha : null, covered: h.focus === 'module' ? h.covered : [], by };
    const what = h.focus === 'changes' ? 'recent changes' : 'whole module';
    const slug = (t) => t.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40);
    if (h.mode === 'tests' || h.mode === 'flaky') {
      // Its tests go out as a pull request: a branch of its own, and nothing asked of you on the way.
      const flaky = h.mode === 'flaky';
      const bare = h.name.replace(/^(tests|flaky): /, '');
      const agent = this.manager.create({
        project: h.project,
        intent: flaky ? `Steady flaky tests: ${bare}` : `Write tests: ${bare} (${what})`,
        name: slug(`${flaky ? 'flaky' : 'tests'}-${bare}`),
        hunting: { ...base, mode: h.mode, testCommand: h.testCommand ?? null, ...(flaky ? { flakes: h.flakes ?? [], named: h.named ?? null } : {}) },
        worktree: true,
        planReview: false,
        acceptance: false,
        designDoc: false,
        demoPage: false,
        benchmarks: false,
      });
      this.manager.patch(agent.id, { budgetUsd: h.maxUsd });
      h.runs.unshift({ agentId: agent.id, at: now(), by, status: 'running', mode: h.mode });
      h.runs.splice(MAX_RUNS);
      this.store.save();
      this.log(`bughunt: ${h.name}: started ${agent.name} ${flaky ? 'steadying flaky tests' : 'writing tests'}`);
      return { hunt: this.view(h), agent: { id: agent.id, name: agent.name } };
    }
    if (!h.team) {
      const agent = this.manager.create({ project: h.project, intent: `Bug hunt: ${h.name} (${what})`, name: slug(`hunt-${h.name}`), hunting: base });
      this.manager.patch(agent.id, { budgetUsd: h.maxUsd });
      h.runs.unshift({ agentId: agent.id, at: now(), by, status: 'running' });
      h.runs.splice(MAX_RUNS);
      this.store.save();
      this.log(`bughunt: ${h.name}: started ${agent.name}`);
      return { hunt: this.view(h), agent: { id: agent.id, name: agent.name } };
    }
    const lenses = teamLenses(h.lenses);
    const each = splitBudget(h.maxUsd, lenses.length);
    const runId = crypto.randomBytes(3).toString('hex');
    const team = [];
    for (const lens of lenses) {
      const agent = this.manager.create({
        project: h.project,
        intent: `Bug hunt: ${h.name} (${what}), ${LENSES[lens].label.toLowerCase()} lens`,
        name: slug(`hunt-${h.name}-${lens}`),
        hunting: { ...base, runId, lens, team: lenses.length },
      });
      this.manager.patch(agent.id, { budgetUsd: each });
      team.push({ agentId: agent.id, name: agent.name, lens, status: 'running' });
    }
    h.runs.unshift({ runId, agentId: team[0].agentId, team, at: now(), by, status: 'running', budgetUsd: each });
    h.runs.splice(MAX_RUNS);
    this.store.save();
    this.log(`bughunt: ${h.name}: a team of ${team.length} started (${lenses.join(', ')}), up to $${each} each`);
    return { hunt: this.view(h), agent: { id: team[0].agentId, name: team[0].name }, agents: team.map((t) => ({ id: t.agentId, name: t.name, lens: t.lens })) };
  }

  /**
   * Take in what a hunter found: each new finding is checked by the judge, kept or dropped, and
   * the hunter is stopped. Safe to call more than once.
   */
  async ingest(agentId) {
    const agent = this.store.get(agentId);
    if (!hunter(agent) || agent.hunting.ingestedAt || this.checking.has(agentId)) return null;
    if (agent.hunting.runId) return this.ingestMember(agent);
    this.checking.add(agentId);
    try {
      const h = this.hunts.find((x) => x.id === agent.hunting.huntId) ?? null;
      const got = this.read(agentId);
      const huntKey = h ? `${h.project}|${h.path}` : agent.hunting.huntId;
      let found = 0;
      let kept = 0;
      for (const f of got?.findings ?? []) {
        const id = fingerprint(huntKey, f);
        // Already on the list (in the same or other words), or you said it isn't a bug: not again.
        if (this.known(h?.project ?? agent.project, id, f)) continue;
        found += 1;
        const check = this.judge
          ? await this.judge.ask(`hunt:${id}`, agent, checkPrompt(f, snippetOf(agent.workdir, f.file, f.line)), (d) => typeof d.real === 'boolean').catch(() => null)
          : null;
        const ok = keep(f, check);
        if (ok) kept += 1;
        this.findings.unshift({
          id,
          huntId: agent.hunting.huntId,
          project: h?.project ?? agent.project ?? null,
          ...f,
          severity: check?.real && SEVERITIES.includes(check.severity) ? check.severity : f.severity,
          check: check ? { real: check.real, confidence: check.confidence, reason: clip(check.reason, 600) } : null,
          status: ok ? 'open' : 'dropped',
          foundBy: agent.id,
          at: now(),
        });
      }
      this.findings.splice(MAX_FINDINGS);
      if (h) {
        if (got?.headSha) h.lastSha = got.headSha;
        if (got?.covered?.length) h.covered = [...new Set([...h.covered, ...got.covered])].slice(-200);
        const r = h.runs.find((x) => x.agentId === agentId);
        if (r) Object.assign(r, { status: 'done', doneAt: now(), found, kept, dropped: found - kept, notes: got?.notes ?? null, wrote: Boolean(got) });
      }
      this.manager.patch(agentId, { hunting: { ...agent.hunting, ingestedAt: now() } });
      this.store.save();
      const fixing = h?.autoFix ? this.autoFix(h, agentId) : null;
      let tests = null;
      if ((agent.hunting.mode === 'tests' || agent.hunting.mode === 'flaky') && h) {
        // The bugs its tests showed and nobody is fixing: filed when the hunt says so.
        if (h.fileIssues) await this.fileFound(agentId, agent.hunting.mode);
        tests = await this.settleTests(h, agentId, (agent.hunting.mode === 'flaky' ? got?.flaky : got?.tests) ?? null);
      }
      // Its work is in the list now: the session needn't stay open.
      try {
        this.manager.stop(agentId);
      } catch {}
      this.log(`bughunt: ${agent.name}: ${kept} kept of ${found} new`);
      return { found, kept, ...(fixing ? { fixing } : {}), ...(tests ? { tests } : {}) };
    } finally {
      this.checking.delete(agentId);
    }
  }

  /**
   * A team hunter is done: what it found is kept with its run, and it is stopped. Once every hunter
   * of the run is done, the findings are put together and checked (mergeRun).
   */
  async ingestMember(agent) {
    const h = this.hunts.find((x) => x.id === agent.hunting.huntId) ?? null;
    const run = h?.runs.find((r) => r.runId === agent.hunting.runId) ?? null;
    const got = this.read(agent.id);
    const member = run?.team.find((m) => m.agentId === agent.id);
    if (member) Object.assign(member, { status: 'done', doneAt: now(), found: got?.findings.length ?? 0, wrote: Boolean(got), findings: got?.findings ?? [], notes: got?.notes ?? null, headSha: got?.headSha ?? null, covered: got?.covered ?? [] });
    this.manager.patch(agent.id, { hunting: { ...agent.hunting, ingestedAt: now() } });
    this.store.save();
    try {
      this.manager.stop(agent.id);
    } catch {}
    this.log(`bughunt: ${agent.name}: ${got?.findings.length ?? 0} found (${agent.hunting.lens} lens)`);
    if (h && run && run.team.every((m) => m.status === 'done')) return this.mergeRun(h, run);
    return { waiting: run ? run.team.filter((m) => m.status !== 'done').length : 0 };
  }

  /**
   * A team run's findings put together (mergeTeam), each new one checked by the judge once, and
   * listed with the lenses that found it. Then Fix automatically, as for a single hunter.
   */
  async mergeRun(h, run) {
    if (run.status !== 'running' || this.merging.has(run.runId)) return null;
    this.merging.add(run.runId);
    try {
      run.status = 'checking';
      const huntKey = `${h.project}|${h.path}`;
      const merged = mergeTeam(run.team.map((m) => ({ agentId: m.agentId, lens: m.lens, findings: m.findings ?? [] })));
      const judgeAs = this.store.get(run.team[0].agentId) ?? { id: run.team[0].agentId };
      let found = 0;
      let kept = 0;
      for (const m of merged) {
        // Already on the list (in any hunter's words), or you said it isn't a bug: not again.
        if (m.all.some((f) => this.known(h.project, fingerprint(huntKey, f), f))) continue;
        const { all, hunterIds, ...f } = m;
        const id = fingerprint(huntKey, f);
        found += 1;
        const by = this.store.get(f.foundBy) ?? judgeAs;
        const check = this.judge
          ? await this.judge.ask(`hunt:${id}`, by, checkPrompt(f, snippetOf(by.workdir, f.file, f.line)), (d) => typeof d.real === 'boolean').catch(() => null)
          : null;
        const ok = keep(f, check);
        if (ok) kept += 1;
        this.findings.unshift({
          id,
          huntId: h.id,
          project: h.project,
          ...f,
          severity: check?.real && SEVERITIES.includes(check.severity) ? check.severity : f.severity,
          check: check ? { real: check.real, confidence: check.confidence, reason: clip(check.reason, 600) } : null,
          status: ok ? 'open' : 'dropped',
          runId: run.runId,
          hunterIds,
          at: now(),
        });
      }
      this.findings.splice(MAX_FINDINGS);
      const sha = run.team.map((m) => m.headSha).find(Boolean);
      if (sha) h.lastSha = sha;
      const covered = run.team.flatMap((m) => m.covered ?? []);
      if (covered.length) h.covered = [...new Set([...h.covered, ...covered])].slice(-200);
      // The raw findings were only needed to put them together.
      for (const m of run.team) delete m.findings;
      const notes = run.team.filter((m) => m.notes).map((m) => `${LENSES[m.lens]?.label ?? m.lens}: ${m.notes}`).join('\n');
      Object.assign(run, { status: 'done', doneAt: now(), found, kept, dropped: found - kept, notes: notes || null, wrote: run.team.some((m) => m.wrote) });
      this.store.save();
      this.log(`bughunt: ${h.name}: the team's ${kept} kept of ${found} new`);
      return h.autoFix ? { found, kept, fixing: this.autoFix(h, run.team.map((m) => m.agentId)) } : { found, kept };
    } finally {
      this.merging.delete(run.runId);
    }
  }

  /**
   * Runs that ended without saying done (stopped, out of budget): their findings are taken in too.
   * Likewise automatic fixes: one that stopped is settled as it stands.
   */
  async sweep() {
    for (const a of this.store.list()) {
      const rt = this.manager.runtimes?.get(a.id);
      const ended = a.brief?.status === 'done' || (a.desired !== 'running' && !rt?.pty);
      if (a.hunting?.mode === 'prd') continue; // a PRD review's (prdreview.js)
      if (a.hunting && !a.hunting.ingestedAt) {
        if (ended) await this.ingest(a.id).catch(() => {});
      } else if (ended && this.autoFinding(a.id)) await this.settle(a.id).catch(() => {});
    }
    // A team run whose hunters are all done, or gone (deleted), or one cut short by a restart
    // while its findings were checked: put together and checked now. Findings listed already
    // aren't added twice.
    for (const h of this.hunts) {
      const run = h.runs[0];
      if (!run?.team || run.status === 'done' || this.merging.has(run.runId)) continue;
      for (const m of run.team) if (m.status !== 'done' && !this.store.get(m.agentId)) Object.assign(m, { status: 'done', doneAt: now(), found: 0, gone: true });
      if (run.team.every((m) => m.status === 'done')) {
        run.status = 'running';
        await this.mergeRun(h, run).catch((e) => this.log(`bughunt: ${e.message}`));
      }
    }
  }

  /**
   * A finding listed already: the same fingerprint, or the same bug told in other words in the
   * same project (sameBug), so a later run, or a test writer after a hunter, doesn't list or file
   * it twice. One the judge dropped only counts by its fingerprint.
   */
  known(project, id, f) {
    return this.findings.some((x) => x.id === id || (x.status !== 'dropped' && x.project === project && sameBug(x, f)));
  }

  /** The finding an automatic fix agent is working on, while it is. */
  autoFinding(agentId) {
    return this.findings.find((f) => f.auto?.agentId === agentId && f.auto.state === 'fixing') ?? null;
  }

  /**
   * Fix automatically: the run's new findings at or above the hunt's severity, worst first, up to
   * MAX_AUTO_PRS, each by its own agent on its own branch. What's left of the run's cost limit is
   * shared between them. Returns the ids of the findings being fixed.
   */
  autoFix(h, hunterId) {
    // A team run: its hunters, and what they spent between them.
    const hunters = Array.isArray(hunterId) ? hunterId : [hunterId];
    const rank = (s) => SEVERITIES.indexOf(s);
    const picked = this.findings
      .filter((f) => hunters.includes(f.foundBy) && f.status === 'open' && rank(f.severity) <= rank(h.fixAt ?? 'high'))
      .sort((a, b) => rank(a.severity) - rank(b.severity))
      .slice(0, MAX_AUTO_PRS);
    if (!picked.length) return [];
    const spent = hunters.reduce((n, id) => n + (Number(this.manager.get?.(id)?.costUsd) || 0), 0);
    const each = Math.floor(((h.maxUsd - spent) / picked.length) * 100) / 100;
    const started = [];
    for (const f of picked) {
      if (!this.git || each < MIN_FIX_USD) {
        f.auto = { state: 'failed', at: now(), reason: this.git ? `The run's cost limit ($${h.maxUsd}) was used up by the hunt` : "Pull requests can't be opened from here" };
        continue;
      }
      try {
        const agent = this.manager.create({
          project: f.project,
          intent: autoFixIntent(f),
          fixing: { findingId: f.id, testCommand: h.testCommand ?? null },
          name: `fix-${f.title}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40),
          worktree: true,
          planReview: false,
          acceptance: false,
          designDoc: false,
          demoPage: false,
          benchmarks: false,
        });
        this.manager.patch(agent.id, { budgetUsd: each });
        f.fixAgentId = agent.id;
        f.status = 'fixing';
        f.auto = { state: 'fixing', agentId: agent.id, at: now(), budgetUsd: each };
        started.push(f.id);
        this.log(`bughunt: fixing "${f.title}" automatically (${agent.name}, up to $${each})`);
      } catch (e) {
        f.auto = { state: 'failed', at: now(), reason: `Couldn't start a fix: ${e.message}` };
      }
    }
    this.store.save();
    return started;
  }

  /**
   * An automatic fix ended: its report, the tests (when the hunt has a test command) and the judge
   * decide. What holds up is committed and opened as a draft pull request; what doesn't stays in
   * the list with the reason, and is filed as an issue when the hunt says so. Safe to call twice.
   */
  async settle(agentId) {
    const f = this.autoFinding(agentId);
    if (!f || this.settling.has(agentId)) return null;
    this.settling.add(agentId);
    const h = this.hunts.find((x) => x.id === f.huntId) ?? null;
    const agent = this.store.get(agentId);
    try {
      const report = this.readFix(agentId);
      let problem = fixProblem(report);
      const diff = problem ? '' : await this.git.diff(agentId).catch(() => '');
      if (!problem && !diff.trim()) problem = 'The fix agent changed nothing';
      if (!problem && h?.testCommand) {
        const t = await this.git.test(agentId, h.testCommand).catch((e) => ({ passed: false, output: e.message }));
        if (!t.passed) problem = `The tests fail with the fix (${h.testCommand})${t.output ? `: ${clip(t.output.split('\n').slice(-6).join(' '), 300)}` : ''}`;
      }
      let check = null;
      // With the judge off (Settings), the tests decide alone.
      if (!problem && this.judge && this.judge.enabled !== false) {
        check = await this.judge.ask(`fix:${f.id}`, agent, fixCheckPrompt(f, diff), (d) => typeof d.ok === 'boolean').catch(() => null);
        if (!check) problem = "The judge couldn't review the change";
        else if (!(check.ok && check.confidence >= KEEP_AT)) problem = `The judge didn't accept the change: ${clip(check.reason, 400) || 'no reason given'}`;
      }
      if (!problem) {
        const title = `Fix: ${f.title}`.slice(0, 100);
        try {
          await this.git.commit(agentId, title).catch((e) => {
            if (!/nothing to commit/i.test(e.message)) throw e;
          });
          const pr = await this.git.pr(agentId, { title, body: fixPrBody(f, report, check, h?.testCommand ?? null), draft: true });
          f.status = 'pr';
          f.prUrl = pr.url ?? null;
          f.auto = { ...f.auto, state: 'pr', doneAt: now(), check: check ? { confidence: check.confidence, reason: clip(check.reason, 600) } : null };
          this.log(`bughunt: "${f.title}": draft pull request ${f.prUrl ?? '(no link)'}`);
        } catch (e) {
          problem = `Fixed, but the pull request couldn't be opened: ${e.message}`;
        }
      }
      if (problem) {
        f.status = 'open';
        f.auto = { ...f.auto, state: 'failed', doneAt: now(), reason: clip(problem, 600) };
        this.log(`bughunt: "${f.title}": automatic fix didn't hold up: ${problem}`);
        if (h?.fileIssues && !f.issueUrl) {
          try {
            f.issueUrl = await this.git.fileIssue(f.project, { title: f.title, body: `${findingMarkdown(f)}\n\n_An automatic fix was tried and didn't hold up: ${clip(problem, 400)}_` });
            if (f.issueUrl) f.status = 'filed';
          } catch (e) {
            f.auto.issueError = clip(e.message, 300);
          }
        }
      }
      this.store.save();
      try {
        this.manager.stop(agentId);
      } catch {}
      return { status: f.status, problem: problem ?? null, prUrl: f.prUrl ?? null };
    } finally {
      this.settling.delete(agentId);
    }
  }

  /** A run's kept findings that no fix is under way for, filed as issues (each once). */
  async fileFound(agentId, mode = 'tests') {
    const by = mode === 'flaky' ? '_Found by a flaky test hunt in AI Agent Manager: the test above fails now and then because of it._' : '_Found by a test writing hunt in AI Agent Manager: the test above fails._';
    for (const f of this.findings.filter((x) => x.foundBy === agentId && x.status === 'open' && !x.issueUrl)) {
      try {
        f.issueUrl = await this.git.fileIssue(f.project, { title: f.title, body: findingMarkdown(f).replace('_Found by a bug hunt in AI Agent Manager._', by) });
        if (f.issueUrl) f.status = 'filed';
      } catch (e) {
        f.issueError = clip(e.message, 300);
      }
    }
    this.store.save();
  }

  /** The command for only the tests among `files`, or null (testpick.js). */
  async onlyTests(agent, command, files) {
    const s = pickSettings(this.manager.config ?? {});
    if (!s.enabled || !files.length) return null;
    const r = await testsFor(agent.workdir, { changed: files, command, template: templateFor(s, this.manager.projectInfo?.(agent) ?? {}) }).catch(() => null);
    return r?.narrowed ? r.command : null;
  }

  /**
   * A test writer or steadier is done: only test files changed, the suite passes (run again here
   * when the hunt has a test command: once for new tests, a few times in a row for a flaky fix)
   * and the judge finds the tests, or the fix, real; then they are committed and opened as a draft
   * pull request. The result is kept with the run. Safe to call twice.
   */
  async settleTests(h, agentId, report) {
    const r = h.runs.find((x) => x.agentId === agentId);
    if (!r || r.tests?.state === 'pr' || this.settling.has(agentId)) return r?.tests ?? null;
    this.settling.add(agentId);
    const agent = this.store.get(agentId);
    try {
      let problem = this.git ? null : "Pull requests can't be opened from here";
      const diff = problem ? '' : await this.git.diff(agentId).catch(() => '');
      const files = changedPaths(diff);
      const flaky = h.mode === 'flaky';
      problem ??= flaky ? flakyProblem(report, files) : testsProblem(report, files);
      // A flaky fix that passes once proves little: a few times in a row. The whole suite once,
      // then only the tests it changed, when the command can be told which (testpick.js).
      const only = !problem && flaky && h.testCommand && agent?.workdir ? await this.onlyTests(agent, h.testCommand, files) : null;
      for (let i = 0; !problem && h.testCommand && i < (flaky ? FLAKY_RERUNS : 1); i++) {
        const command = i > 0 && only ? only : h.testCommand;
        const t = await this.git.test(agentId, command).catch((e) => ({ passed: false, output: e.message }));
        if (!t.passed) {
          const ran = report?.suite?.command && report.suite.command !== h.testCommand ? ` It ran them with \`${report.suite.command}\`, where they passed.` : '';
          problem = `The tests fail with ${command}${flaky ? ` (run ${i + 1} of ${FLAKY_RERUNS})` : ''}${t.output ? `: ${failedLines(t.output)}` : ''}.${ran}`;
        }
      }
      let check = null;
      if (!problem && this.judge && this.judge.enabled !== false) {
        check = await this.judge.ask(`${flaky ? 'flaky' : 'tests'}:${h.id}:${agentId}`, agent, flaky ? flakyCheckPrompt(h, report, diff) : testsCheckPrompt(h, diff), (d) => typeof d.ok === 'boolean').catch(() => null);
        if (!check) problem = `The judge couldn't review the ${flaky ? 'fix' : 'tests'}`;
        else if (!(check.ok && check.confidence >= KEEP_AT)) problem = `The judge didn't accept the ${flaky ? 'fix' : 'tests'}: ${clip(check.reason, 400) || 'no reason given'}`;
      }
      const bugs = this.findings.filter((f) => f.foundBy === agentId && f.status !== 'dropped');
      const counted = (report?.added ?? []).reduce((t, a) => t + a.count, 0);
      const base = flaky
        ? { files: files.length, steadied: report?.tests?.map((t) => ({ name: t.name, before: t.before, after: t.after })) ?? [], notReproduced: report?.notReproduced?.length ?? 0, bugs: bugs.length, doneAt: now() }
        : { files: files.length, added: counted, coverage: report?.coverage ?? null, gaps: report?.gaps ?? [], bugs: bugs.length, doneAt: now() };
      // Nothing to fix (no test failed, nothing changed): said as it is, not as a failure.
      if (flaky && !files.length && !report?.tests?.length && !bugs.length) {
        r.tests = { ...base, state: 'none', reason: clip(problem, 600) };
        this.store.save();
        return r.tests;
      }
      if (!problem) {
        const title = `${flaky ? 'Steady flaky tests' : 'Tests'}: ${h.name.replace(/^(tests|flaky): /, '')}`.slice(0, 100);
        try {
          await this.git.commit(agentId, title).catch((e) => {
            if (!/nothing to commit/i.test(e.message)) throw e;
          });
          const pr = await this.git.pr(agentId, { title, body: flaky ? flakyPrBody(h, report, check, bugs, h.testCommand ?? null, FLAKY_RERUNS, only) : testsPrBody(h, report, check, bugs, h.testCommand ?? null), draft: true });
          r.tests = { ...base, state: 'pr', prUrl: pr.url ?? null, check: check ? { confidence: check.confidence, reason: clip(check.reason, 600) } : null };
          this.log(`bughunt: ${h.name}: ${flaky ? 'the flaky fix' : 'tests'} as a draft pull request ${r.tests.prUrl ?? '(no link)'}`);
        } catch (e) {
          problem = `Checked, but the pull request couldn't be opened: ${e.message}`;
        }
      }
      if (problem) {
        r.tests = { ...base, state: 'failed', reason: clip(problem, 600) };
        this.log(`bughunt: ${h.name}: ${flaky ? 'the fix' : 'the tests'} didn't go out: ${problem}`);
      }
      this.store.save();
      return r.tests;
    } finally {
      this.settling.delete(agentId);
    }
  }

  /** Nightly hunts: between 1 and 5 in the morning, once a day, one at a time. Flaky test issues, hourly. */
  async tick(at = new Date()) {
    await this.sweep();
    await this.trackDue(at);
    const hour = at.getHours();
    if (hour < 1 || hour >= 5 || this.runningAgent() || held()) return null;
    const due = this.hunts.find((h) => h.schedule === 'nightly' && !(h.runs[0] && at.getTime() - Date.parse(h.runs[0].at) < 20 * 3_600_000));
    if (!due) return null;
    try {
      return await this.start(due.id, { by: 'schedule' });
    } catch (e) {
      this.log(`bughunt: ${due.name}: ${e.message}`);
      return null;
    }
  }

  /** The hunts keeping flaky test issues, each at most once an hour; none while on hold. */
  async trackDue(at = new Date()) {
    if (!this.git?.issue || held()) return [];
    const out = [];
    for (const h of this.hunts.filter((x) => x.mode === 'flaky' && x.track)) {
      if (h.trackedAt && at.getTime() - Date.parse(h.trackedAt) < 3_600_000) continue;
      out.push(...(await this.tracker.track(h, { now: at.getTime() }).catch((e) => (this.log(`flaky issues: ${h.name}: ${e.message}`), []))));
    }
    return out;
  }

  /**
   * Keep (or stop keeping) a GitHub issue for each flaky test: the project's flaky test hunt (made
   * the first time), with nothing started; on, it looks at CI at once. Issues already open stay.
   */
  async trackIssues(input = {}) {
    const want = this.settings({ focus: 'module', ...input, mode: 'flaky' });
    const same = this.hunts.find((x) => x.mode === 'flaky' && x.project === want.project && x.path === want.path);
    const h = same ? this.mustHunt(this.update(same.id, { ...input, mode: 'flaky' }).id) : this.mustHunt(this.add({ focus: 'module', ...input, mode: 'flaky' }).id);
    let done = [];
    if (h.track) {
      if (!this.git?.issue) throw err(400, 'Flaky test issues need GitHub');
      if (held()) throw err(409, 'On hold: nothing is written to GitHub by itself until you release it');
      done = await this.tracker.track(h);
    }
    return { hunt: this.view(h), done };
  }

  startTimer(ms = 10 * 60_000) {
    this.timer = setInterval(() => this.tick().catch(() => {}), ms);
    this.timer.unref?.();
  }

  /** Your decision on findings: open, notbug, snoozed (until a time), filed, done (its fix looked at). */
  set(ids = [], status, { until = null } = {}) {
    if (!['open', 'notbug', 'snoozed', 'filed', 'done', 'pr'].includes(status)) throw err(400, 'The decision is open, notbug, snoozed, filed or done');
    let snoozeUntil = null;
    if (status === 'snoozed') {
      const t = Date.parse(until ?? '');
      if (!Number.isFinite(t) || t <= Date.now()) throw err(400, 'Snooze until a time to come');
      snoozeUntil = new Date(t).toISOString();
    }
    const set = [];
    for (const id of new Set(ids)) {
      const f = this.findings.find((x) => x.id === id);
      // Back to its draft pull request (Undo) only when it has one.
      if (!f || (status === 'pr' && !f.prUrl)) continue;
      f.prev = f.status;
      f.status = status;
      f.snoozeUntil = snoozeUntil;
      f.decidedAt = now();
      set.push(id);
    }
    this.store.save();
    return { set };
  }

  /** Start an agent to fix a finding, in the hunt's project. */
  fix(id) {
    const f = this.findings.find((x) => x.id === id);
    if (!f) throw err(404, 'No such finding');
    const prev = f.fixAgentId ? this.store.get(f.fixAgentId) : null;
    if (prev) return { agent: { id: prev.id, name: prev.name }, existing: true };
    const [agent] = this.manager.createMany([fixIntent(f)], { project: f.project, name: `fix-${f.title}`.slice(0, 40) });
    f.fixAgentId = agent.id;
    f.status = 'fixing';
    f.decidedAt = now();
    this.store.save();
    return { agent: { id: agent.id, name: agent.name }, existing: false };
  }

  /** The finding as an issue: a GitHub link when the project is on GitHub, and the Markdown. */
  issue(id) {
    const f = this.findings.find((x) => x.id === id);
    if (!f) throw err(404, 'No such finding');
    const repo = f.project ? this.manager.resolveProject(f.project)?.repo : null;
    return { title: f.title, markdown: findingMarkdown(f), url: issueLinkFor(repo, f) };
  }

  view(h) {
    const last = h.runs[0] ?? null;
    const live = (id) => {
      const a = this.store.get(id);
      return Boolean(a?.hunting && !a.hunting.ingestedAt && a.desired === 'running');
    };
    const running = last?.team ? last.status !== 'done' && (last.status === 'checking' || last.team.some((m) => live(m.agentId))) : Boolean(last && live(last.agentId));
    const open = this.findings.filter((f) => f.huntId === h.id && f.status === 'open').length;
    return { ...h, covered: undefined, coveredCount: h.covered.length, tracked: h.mode === 'flaky' ? trackedView(h) : undefined, open, running, last };
  }

  /** Findings, snoozed ones back once their time comes; the hunts; what's running. */
  list() {
    const t = Date.now();
    for (const f of this.findings) {
      if (f.status === 'snoozed' && f.snoozeUntil && Date.parse(f.snoozeUntil) <= t) {
        f.status = 'open';
        f.snoozeUntil = null;
      }
      if (f.status === 'fixing' && f.fixAgentId && !this.store.get(f.fixAgentId)) f.status = 'open';
    }
    const agent = this.runningAgent();
    // A team: each hunter with its lens and whether it is done; then checking, once all are.
    const run = this.hunts.map((h) => h.runs[0]).find((r) => r?.team && r.status !== 'done' && (r.status === 'checking' || r.team.some((m) => m.agentId === agent?.id)));
    const running = run
      ? { id: run.team.find((m) => m.status !== 'done')?.agentId ?? run.team[0].agentId, name: `a team of ${run.team.length}`, huntId: this.hunts.find((h) => h.runs[0] === run)?.id, checking: run.status === 'checking', team: run.team.map((m) => ({ id: m.agentId, name: m.name, lens: m.lens, status: m.status, found: m.found ?? null })) }
      : agent
        ? { id: agent.id, name: agent.name, huntId: agent.hunting.huntId }
        : null;
    const rank = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));
    return {
      hunts: this.hunts.map((h) => this.view(h)),
      // Worst first; of the same severity, those more of a team's hunters found, then the newest.
      findings: [...this.findings].sort((a, b) => rank[a.severity] - rank[b.severity] || (b.hunters ?? 1) - (a.hunters ?? 1) || String(b.at).localeCompare(String(a.at))).map((f) => ({ ...f, hunt: this.hunts.find((h) => h.id === f.huntId)?.name ?? null })),
      running,
      focus: FOCUS,
      modes: MODES,
      flakyReruns: FLAKY_RERUNS,
      lenses: Object.fromEntries(Object.entries(LENSES).map(([k, l]) => [k, l.label])),
      team: TEAM,
      kinds: KINDS,
      schedules: SCHEDULES,
    };
  }
}
