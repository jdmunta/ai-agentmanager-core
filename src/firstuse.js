// First use: once an agent's product is built, another agent tries it the way someone who has never
// seen it would. It gets a clean copy of the files (no brief, no spec, no memory of the project, none
// of the instructions written for agents), starts from the README, installs it, runs it and does the
// main thing it is for. It reports whether that worked, what it did, where it got stuck and what
// shows the result. Tests and reviews read the code; this says whether a person can use what came out.
//
// The tester is an ordinary session you can open and watch: its permission prompts come to you, it has
// a cost limit, and it is closed when it has reported. Nothing is tried unless you press Try it, or
// turned it on for the agent ("firstUse"): then it is tried when the agent says it is done, at most
// MAX_AUTO times. The app does not merge by itself what a new user could not use; you still can.
//
// On the agent: firstUse { auto, autos, briefAt, running: { testerId, at, by, task, print }, last }.
// On the tester: trying { of, name, at, nudged, endedAt }. The top is pure; class FirstUse keeps the state.
import fs from 'node:fs';
import path from 'node:path';
import { eligible, levelOf } from './autonomy.js';
import { briefDir } from './brief.js';
import { paths } from './config.js';
import * as git from './git.js';
import { held } from './hold.js';
import { prototypeHold } from './memo.js';
import { ACTIVE } from './prereview.js';
import { exportCommit } from './rattle.js';
import { redact } from './redact.js';

export const REPORT_FILE = 'FIRSTUSE.json';
export const reportPath = (id) => path.join(briefDir(id), REPORT_FILE);
export const MAX_AUTO = 3;
export const MAX_USD = 5;
const QUIET_MS = 60_000; // a tester that went quiet without a report is told once
const GIVE_UP_MS = 180_000; // and given up on after this much more quiet
const DOWN_MS = 300_000; // its session is not running, and nobody closed it
const NO_CHANGE = 'adc83b19e793491b'; // changePrint of nothing
const SEVERITIES = ['stuck', 'slow', 'confusing'];
const RESULTS = ['ok', 'hard', 'stuck'];

const fail = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const clip = (v, n) => redact(String(v ?? '').replace(/\r/g, '').trim()).slice(0, n);
const line = (v, n) => clip(v, n * 2).replace(/\s+/g, ' ').slice(0, n);

// ------------------------------------------------------------------ the report

/**
 * What the tester wrote, checked and cut to size. The verdict is ours, from what it says happened:
 *   works - it did the main task     hard  - it did, but only after something in the way
 *   stuck - it could not             needs - it could not without something only you have (a key, a device)
 *   none  - there is nothing here for a person to use
 */
export function cleanReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail(400, 'It is not a JSON object');
  const done = String(raw.done ?? '').toLowerCase();
  if (!['yes', 'hard', 'no', 'nothing'].includes(done)) throw fail(400, '"done" must be yes, hard, no or nothing');
  const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const problems = list(raw.problems, 12)
    .map((p) => ({
      title: line(p?.title, 200),
      severity: SEVERITIES.includes(p?.severity) ? p.severity : 'confusing',
      where: line(p?.where, 200) || null,
      tried: clip(p?.tried, 600) || null,
      got: clip(p?.got, 800) || null,
      expected: clip(p?.expected, 400) || null,
      fix: clip(p?.fix, 600) || null,
    }))
    .filter((p) => p.title)
    .sort((x, y) => SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity));
  const steps = list(raw.steps, 30)
    .map((s) => ({ did: line(s?.did, 300), result: RESULTS.includes(s?.result) ? s.result : 'ok', note: line(s?.note, 400) || null }))
    .filter((s) => s.did);
  const needs = list(raw.needs, 8).map((n) => line(n, 200)).filter(Boolean);
  const evidence = clip(raw.evidence, 1500) || null;
  if (done !== 'nothing' && !steps.length) throw fail(400, '"steps" is empty: say what you did');
  if (['yes', 'hard'].includes(done) && !evidence) throw fail(400, '"evidence" is empty: show what came out when the main task worked');
  if (done === 'no' && !problems.length && !needs.length) throw fail(400, 'It did not work, but "problems" and "needs" are empty: say what stopped you');
  const blocked = problems.some((p) => p.severity === 'stuck');
  const verdict =
    done === 'nothing' ? 'none'
    : done === 'no' ? (needs.length && !blocked ? 'needs' : 'stuck')
    : done === 'hard' || problems.some((p) => p.severity !== 'confusing') ? 'hard'
    : 'works';
  return { verdict, summary: clip(raw.summary, 800), task: line(raw.task, 300) || null, steps, problems, needs, evidence };
}

/** Is there something in it for the person to look at? Small remarks on one that works stay on its page. */
export const toLookAt = (last) => Boolean(last && !last.seen && !['works', 'none'].includes(last.verdict));

/** Why the app doesn't merge it by itself, or null. `stale`: its code changed since it was tried. */
export function firstUseHold(fu, stale = Boolean(fu?.last?.stale)) {
  if (!fu) return null;
  const { last } = fu;
  if (fu.running) return 'Someone new to it is trying it now';
  if (!last) return fu.auto ? 'It has not been tried as a new user yet' : null;
  if (stale && fu.auto) return 'Its code changed since it was tried as a new user';
  if (last.accepted) return null;
  if (last.verdict === 'stuck') return `A new user could not do its main task${stale ? ', and it has not been tried since it changed' : ''}`;
  if (last.verdict === 'needs') return `A new user could not try it without ${last.needs.join(', ')}`;
  return last.verdict === 'failed' && fu.auto ? `It could not be tried as a new user: ${last.summary}` : null;
}

// ------------------------------------------------------------------ what the agents are told

const SHAPE = {
  done: 'yes | hard | no | nothing',
  summary: 'two or three sentences: could you use it, and what was it like',
  task: 'the main thing you set out to do',
  steps: [{ did: 'npm install, as the README says', result: 'ok | hard | stuck', note: 'what happened, if not as expected' }],
  problems: [
    {
      title: 'The README does not say a port is needed',
      severity: 'stuck | slow | confusing',
      where: 'README.md, "Run it"',
      tried: 'npm start',
      got: 'Error: PORT is not set',
      expected: 'the app starts',
      fix: 'Default to 3000, or say it in the README',
    },
  ],
  needs: ['an API key for the weather service'],
  evidence: 'the command you ran and what it printed, or what the page showed, when the main task worked',
};

/** The tester's first message: what a new user would know about it. */
export const testerIntent = ({ name, about, task }) =>
  [
    `Try "${name}" as someone who has never seen it.`,
    `This is what you were told about it:\n${about || '(nothing: find out from its README)'}`,
    task ? `What you want to get done with it: ${task}` : 'What you want to get done with it: the main thing it is for, taken from the above and its README.',
  ].join('\n\n');

export const testerPrompt = (file, { tools, lane = null }) =>
  [
    'You are trying a product as a new user: someone able to use a computer, who has never seen this product or its code and has nobody to ask. Your folder is what they get when they download it. You do not work on it: you find out whether a person can use it.',
    'How to go about it:\n' +
      '- Start from the README (or whatever a visitor would see first) and follow it word for word: install it, start it, then do the main thing it is for, with input of your own, the way a real person would. If it is an update to something bigger, get that running and then use the part you were told about.\n' +
      '- When a step fails, look only where a user would: its error message, its --help, its documentation. Do not read the source code to find out how to get past something. If you must, to see whether the rest works, that is a "stuck" problem: write it down, then go on.\n' +
      '- Never change its files to make it work. Files that the README tells a user to create or fill in are fine.\n' +
      '- Then try two or three things a new user would easily do wrong (no input, a wrong value, the steps in another order) and see whether it tells them what to do.\n' +
      '- "Clone the repository" and "cd into it" are done: that is your folder.',
    'Keep this computer as it was:\n' +
      `- Install only what the README asks for, inside your folder. What it installs for the whole computer goes in ${tools} instead: npm install -g becomes npm install -g --prefix "${tools}" (its commands are then in ${tools}/bin, which is on your PATH). Never use sudo, a system package manager or an installer that changes the system; if there is no other way, that is something under "needs".\n` +
      '- Do not publish, deploy, send anything to anyone, sign up anywhere or use accounts or keys that you find on this computer. When it cannot go on without an account, a key or a device you were not given, list it under "needs" and try everything that works without it.\n' +
      `- Start it on the port it uses by default, at the address it tells its users: whether that is right is part of what you find out. Only when something else on this computer already has that port, leave that running and use ${lane ? `a port from ${lane.first} to ${lane.last}` : 'another one'}; that is not a problem of the product.\n` +
      '- Stop everything you started (servers, containers) before you report.',
    'For a web page, `agentmgr look <url>` opens it in a real browser: --step "click:<selector>", --step "type:<selector>=<text>" and --step "wait-for:<selector>" act on it, and it prints the path of a screenshot. Open that image and look at it. Only addresses on this computer.',
    `When you are finished, write your report to ${file}, once, as JSON of this shape:\n${JSON.stringify(SHAPE, null, 1)}\n` +
      '- done: "yes" when you did the main task by following what it tells a user; "hard" when you did it only after guessing, searching or reading code; "no" when you could not; "nothing" only when there is nothing here for a person to use (say why in summary).\n' +
      '- severity: "stuck" = you could not go on without something it does not tell you, "slow" = you got past it by yourself but it cost you, "confusing" = small.\n' +
      '- problems: only what really happened to you, with what you ran and the exact message. No code review, no wishes. An empty list is fine when it went well.\n' +
      '- Leave passwords and keys out of it. Your session is closed when the report is there.',
  ].join('\n\n');

const NUDGE = (file) => `Your report is not there yet. If you are finished, or cannot go on, write it to ${file} as you were told. If you are still trying it, carry on.`;
const problemMessage = (problem, file) => `Your report in ${file} can't be used. ${problem}. Write it again; the shape is in your instructions.`;

/** What stood in the way, for the agent that built it. */
export function fixMessage(last, note) {
  const out = [
    'Someone who had never seen your product tried it, in a clean copy of your folder, with only what it tells a user.',
    last.verdict === 'stuck' ? 'They could not do its main task.' : last.verdict === 'needs' ? `They could not finish without: ${last.needs.join('; ')}.` : 'They did its main task, with some trouble.',
  ];
  if (last.task) out.push(`What they set out to do: ${last.task}`);
  if (last.summary) out.push(`In their words: ${last.summary}`);
  last.problems.forEach((p, i) => {
    out.push('', `${i + 1}. [${p.severity}] ${p.title}${p.where ? ` (${p.where})` : ''}`);
    if (p.tried) out.push(`   Tried: ${p.tried}`);
    if (p.got) out.push(`   Got: ${p.got}`);
    if (p.expected) out.push(`   Expected: ${p.expected}`);
    if (p.fix) out.push(`   Their idea: ${p.fix}`);
  });
  if (note) out.push('', `From the user:\n${note}`);
  out.push(
    '',
    'Fix the cause so that the next new user does not meet it: better to make the product work without the extra step or say what to do in its own error message than to add a line to the README. Check each from a clean copy, not from your own folder, where things are already set up. ' +
      'Files that git ignores or that you never added are not in what they get. If you disagree with one, say why in your brief. Update your brief when you are done; it may then be tried again by someone else.',
  );
  return out.join('\n');
}

// ------------------------------------------------------------------ on paper

export const VERDICTS = {
  works: 'A new user could use it',
  hard: 'A new user got there, with trouble',
  stuck: 'A new user got stuck',
  needs: 'It needs something only you have',
  none: 'Nothing here for a person to use',
  failed: 'It could not be tried',
};

export function firstUseMarkdown(v) {
  const out = [`# First use: ${v.name}`, ''];
  if (v.running) out.push(`Being tried now, by ${v.running.name}.`, '');
  const l = v.last;
  if (!l) {
    if (!v.running) out.push(v.auto ? 'Not tried yet. It is tried when the agent says it is done.' : 'Not tried yet.');
    return `${out.join('\n').trim()}\n`;
  }
  out.push(`**${VERDICTS[l.verdict]}.** Tried ${l.at}${l.stale ? ', on code that has changed since' : ''}${l.accepted ? '; you said it is fine as it is' : ''}.`);
  if (l.task) out.push('', `Set out to: ${l.task}`);
  if (l.summary) out.push('', l.summary);
  if (l.needs?.length) out.push('', '## Needs', ...l.needs.map((n) => `- ${n}`));
  if (l.problems?.length) {
    out.push('', '## Where it went wrong');
    l.problems.forEach((p, i) => {
      out.push(`${i + 1}. **${p.title}** (${p.severity}${p.where ? `, ${p.where}` : ''})`);
      for (const [k, t] of [['tried', 'Tried'], ['got', 'Got'], ['expected', 'Expected'], ['fix', 'Idea']]) if (p[k]) out.push(`   - ${t}: ${p[k].replace(/\n/g, '\n     ')}`);
    });
  }
  if (l.steps?.length) out.push('', '## What they did', ...l.steps.map((s) => `- ${s.result === 'ok' ? '✓' : s.result === 'hard' ? '~' : '✗'} ${s.did}${s.note ? `: ${s.note}` : ''}`));
  if (l.evidence) out.push('', '## What came out', '```', l.evidence.replace(/```/g, "'''"), '```');
  if (v.hold) out.push('', `Not merged by the app itself: ${v.hold}.`);
  return `${out.join('\n')}\n`;
}

// ------------------------------------------------------------------ the copy

const FOR_AGENTS = new Set(['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'GEMINI.md', '.claude', '.mcp.json']);

/** Take out what is written for agents, not users: it would tell the tester what a person isn't told. */
export function withoutAgentFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (FOR_AGENTS.has(e.name)) fs.rmSync(p, { recursive: true, force: true });
    else if (e.isDirectory() && e.name !== 'node_modules') withoutAgentFiles(p);
  }
}

/** The copy as a fresh clone: some installers want a git repository. Without one it is tried all the same. */
async function asClone(dir) {
  const own = ['-c', 'user.name=Agent Manager', '-c', 'user.email=agentmgr@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null'];
  try {
    await git.run('git', ['init', '-q'], { cwd: dir });
    await git.run('git', ['add', '-A'], { cwd: dir, timeout: 300_000 });
    await git.run('git', [...own, 'commit', '-q', '--allow-empty', '-m', 'The product'], { cwd: dir, timeout: 120_000 });
  } catch {}
}

/** What the person asked for, as a new user would hear it: not the files or snippets added to it. */
const aboutOf = (agent) => clip(String(agent.synopsis?.text ? `${agent.synopsis.text}\n${agent.intent}` : agent.intent).split(/\n\s*\nAttached files/)[0], 1200);

// ------------------------------------------------------------------ the state

export class FirstUse {
  /** `print(agent, head)` → what its change is, as a hash (behavior.js changePrint), or null. */
  constructor({ manager, config, print = async () => null, dir = paths.workspaces, log = () => {} }) {
    Object.assign(this, { manager, config, print, dir, log, starting: new Set(), settling: new Set(), told: new Map(), down: new Map(), ticks: 0 });
    manager.on('removed', (id) => this.removed(id));
    // Marked as being tried by someone who is not there (the app ended at the wrong moment).
    for (const a of manager.store.list()) {
      const id = a.firstUse?.running?.testerId;
      if (id && !manager.store.get(id)) manager.store.patch(a.id, { firstUse: { ...a.firstUse, running: null } });
    }
  }

  get(id) {
    return this.manager.store.get(id);
  }

  can(agent) {
    return Boolean(eligible(agent) && agent.workdir);
  }

  put(id, fields) {
    const a = this.get(id);
    return a && this.manager.patch(id, { firstUse: { auto: false, autos: 0, running: null, last: null, ...a.firstUse, ...fields } });
  }

  folders(testerId) {
    const root = path.join(this.dir, `try-${testerId}`);
    return { root, product: path.join(root, 'product'), tools: path.join(root, 'tools') };
  }

  /** The tester's environment: what it installs "globally" stays in its own folder. */
  env(agent) {
    if (!agent?.trying) return {};
    const { tools } = this.folders(agent.id);
    return {
      PATH: `${path.join(tools, 'bin')}${path.delimiter}${process.env.PATH ?? ''}`,
      CARGO_INSTALL_ROOT: tools,
      GOBIN: path.join(tools, 'bin'),
      PYTHONUSERBASE: tools,
      PIPX_HOME: path.join(tools, 'pipx'),
      PIPX_BIN_DIR: path.join(tools, 'bin'),
    };
  }

  /** What the tester's session is told (its own ports are for when the product's is taken), and the one folder it may write in besides its own. */
  instructions(agent) {
    fs.mkdirSync(briefDir(agent.id), { recursive: true });
    const dir = fs.realpathSync(briefDir(agent.id));
    return { dir, text: testerPrompt(path.join(dir, REPORT_FILE), { tools: this.folders(agent.id).tools, lane: this.manager.laneFor(agent) }) };
  }

  /** Have it tried now. `task`: what to get done with it, in your words. */
  async start(ref, { task, by = 'you' } = {}) {
    const a = this.manager.mustGet(ref);
    if (!eligible(a)) throw fail(409, 'Only a product an agent built by itself can be tried');
    if (a.isolation === 'container') throw fail(409, 'It is built in a container, and trying it would run it on this computer: not done');
    if (!a.workdir || !fs.existsSync(a.workdir)) throw fail(409, 'The agent has no folder yet');
    if (a.firstUse?.running || this.starting.has(a.id)) throw fail(409, 'It is being tried already');
    if (held()) throw fail(409, 'Everything is on hold');
    task = line(task, 500) || null;
    this.starting.add(a.id);
    try {
      const snap = (await git.isGitRepo(a.workdir)) ? await git.snapshot(a.workdir, 'agentmgr first use') : null;
      if (!snap) throw fail(409, 'Its folder is not a git repository with a commit yet, so there is no telling what a user would get');
      const print = await this.print(a).catch(() => null);
      const before = a.firstUse?.last?.testerId;
      const mode = a.permissionMode === 'plan' ? undefined : a.permissionMode;
      const tester = this.manager.create({
        kind: 'general',
        name: `try-${a.slug}`.slice(0, 48),
        intent: testerIntent({ name: a.name, about: aboutOf(a), task }),
        engine: a.engine,
        model: a.model ?? undefined,
        permissionMode: mode,
        trying: { of: a.id, name: a.name, at: now() },
        workspace: async (t) => {
          const { product, tools } = this.folders(t.id);
          fs.mkdirSync(path.join(tools, 'bin'), { recursive: true });
          await exportCommit(a.workdir, snap.sha, product);
          withoutAgentFiles(product);
          await asClone(product);
          return { workdir: fs.realpathSync(product) };
        },
      });
      this.manager.patch(tester.id, { budgetUsd: MAX_USD });
      this.put(a.id, { running: { testerId: tester.id, name: tester.name, at: now(), by, task, print }, ...(by === 'app' ? { autos: (a.firstUse?.autos ?? 0) + 1 } : {}) });
      // One tester is kept per agent, to look back at.
      if (before && this.get(before)?.trying) await this.manager.remove(before).catch((e) => this.log(`first use: ${e.message}`));
      this.log(`first use: ${a.name} is tried by ${tester.name}`);
      return this.manager.view(this.get(a.id));
    } finally {
      this.starting.delete(a.id);
    }
  }

  /** The person stops it: nothing is said about the product. */
  async stop(ref) {
    const a = this.manager.mustGet(ref);
    const id = a.firstUse?.running?.testerId;
    if (!id) throw fail(409, 'Nobody is trying it');
    this.put(a.id, { running: null });
    if (this.get(id)) await this.end(id);
    return this.manager.view(this.get(a.id));
  }

  async end(testerId) {
    const t = this.get(testerId);
    this.told.delete(testerId);
    this.down.delete(testerId);
    if (!t) return;
    this.manager.patch(testerId, { trying: { ...t.trying, endedAt: now() } });
    await this.manager.stop(testerId).catch((e) => this.log(`first use: ${e.message}`));
  }

  /** The tester reported, or could not: kept on the agent, and its session closed. */
  async finish(testerId, report) {
    const t = this.get(testerId);
    if (!t || t.trying.endedAt || this.settling.has(testerId)) return;
    this.settling.add(testerId);
    try {
      const a = this.get(t.trying.of);
      const run = a?.firstUse?.running;
      if (run?.testerId === testerId) {
        const is = await this.print(a).catch(() => null);
        const cur = this.get(a.id);
        if (cur?.firstUse?.running?.testerId === testerId) {
          const last = { ...report, at: now(), by: run.by, asked: run.task, print: run.print, stale: Boolean(run.print && is && is !== run.print), testerId };
          this.put(a.id, { running: null, last });
          this.log(`first use: ${a.name}: ${VERDICTS[last.verdict]}`);
          // Running without you: what stood in the way goes to it at once, while it may be tried again.
          const fu = this.get(a.id).firstUse;
          if (fu.auto && levelOf(cur) !== 'ask' && ['stuck', 'hard'].includes(last.verdict) && last.problems.some((p) => p.severity !== 'confusing') && fu.autos < MAX_AUTO) {
            try {
              this.send(a.id, null, { by: 'app' });
            } catch (e) {
              this.log(`first use: ${e.message}`); // a rule of yours refused the message: it waits for you
            }
          }
        }
      }
      await this.end(testerId);
    } finally {
      this.settling.delete(testerId);
    }
  }

  failed(testerId, why) {
    return this.finish(testerId, { verdict: 'failed', summary: why, task: null, steps: [], problems: [], needs: [], evidence: null }).catch((e) => this.log(`first use: ${e.message}`));
  }

  /** To the agent that built it. */
  send(ref, note, { by = 'you' } = {}) {
    const a = this.manager.mustGet(ref);
    const last = a.firstUse?.last;
    if (!last) throw fail(409, 'It has not been tried yet');
    note = String(note ?? '').trim().slice(0, 4000);
    if (!last.problems.length && !last.needs.length && !note) throw fail(409, 'Nothing stood in the way');
    // What you send may be tried again by itself, however often it was before.
    this.put(a.id, { last: { ...last, seen: true, sentAt: now() }, ...(by === 'you' ? { autos: 0 } : {}) });
    return this.manager.tell(a.id, fixMessage(last, note), by === 'app' ? { source: 'app' } : {});
  }

  /** Off the inbox. `accept`: it is fine as it is, and nothing is held by it. */
  seen(ref, { accept = false } = {}) {
    const a = this.manager.mustGet(ref);
    const last = a.firstUse?.last;
    if (!last) throw fail(409, 'It has not been tried yet');
    this.put(a.id, { last: { ...last, seen: true, ...(accept ? { accepted: now() } : {}) } });
    return this.manager.view(this.get(a.id));
  }

  /** Tried by itself when the agent says it is done, or only when you ask. */
  setAuto(ref, on) {
    const a = this.manager.mustGet(ref);
    if (!eligible(a)) throw fail(409, 'Only a product an agent built by itself can be tried');
    this.put(a.id, { auto: Boolean(on), autos: 0, briefAt: null });
    return this.manager.view(this.get(a.id));
  }

  async view(ref) {
    const a = this.manager.mustGet(ref);
    await this.checkStale(a.id).catch((e) => this.log(`first use: ${e.message}`));
    const fu = this.get(a.id).firstUse ?? {};
    return {
      id: a.id,
      name: a.name,
      can: this.can(a) && a.isolation !== 'container',
      auto: Boolean(fu.auto),
      autos: fu.autos ?? 0,
      maxAuto: MAX_AUTO,
      maxUsd: MAX_USD,
      running: fu.running ?? null,
      last: fu.last ?? null,
      tester: fu.last && this.get(fu.last.testerId) ? fu.last.testerId : null,
      hold: firstUseHold(fu),
    };
  }

  async checkStale(id) {
    const a = this.get(id);
    const last = a?.firstUse?.last;
    if (!last?.print || a.firstUse.running) return;
    const is = await this.print(a);
    const cur = this.get(id)?.firstUse;
    if (is && cur?.last?.at === last.at && Boolean(cur.last.stale) !== (is !== last.print)) this.put(id, { last: { ...cur.last, stale: is !== last.print } });
  }

  // ---------------------------------------------------------------- by itself

  /** Is its turn to be tried coming up, or under way? What merges by itself waits for that. */
  pending(agent) {
    const fu = agent?.firstUse;
    return Boolean(fu && (fu.running || this.starting.has(agent.id) || this.due(agent)));
  }

  /** The agent says it is done (or done again), and nothing else is still going on with its work. */
  due(a) {
    const fu = a.firstUse;
    if (!fu?.auto || fu.running || (fu.autos ?? 0) >= MAX_AUTO || !this.can(a) || a.isolation === 'container') return false;
    return Boolean(a.brief?.status === 'done' && a.brief.updatedAt !== fu.briefAt && !ACTIVE.has(a.preReview?.status) && !prototypeHold(a));
  }

  /** Every second, from the manager. */
  tick(t = Date.now()) {
    const agents = this.manager.store.list();
    for (const a of agents) if (a.trying && !a.trying.endedAt) this.watch(a, t);
    if (++this.ticks % 5 || held()) return;
    for (const a of agents) {
      if (!a.firstUse?.auto || this.starting.has(a.id) || !this.due(a) || this.manager.runtimes.get(a.id)?.busy) continue;
      this.tryDone(a.id).catch((e) => this.log(`first use: ${e.message}`));
    }
  }

  async tryDone(id) {
    const a = this.get(id);
    const briefAt = a.brief.updatedAt;
    // Off to the side while it is read, so the next tick doesn't start it too.
    this.starting.add(id);
    const is = await this.print(a).catch(() => null).finally(() => this.starting.delete(id));
    const last = a.firstUse.last;
    // Nothing to try, or nothing new since the last time (where that can't be told: unless it was sent something to fix).
    if (is === NO_CHANGE || (last && last.verdict !== 'failed' && (is ? last.print === is : !last.sentAt))) return void this.put(id, { briefAt });
    try {
      await this.start(id, { by: 'app' });
      this.put(id, { briefAt });
    } catch (e) {
      const autos = (this.get(id)?.firstUse?.autos ?? 0) + 1;
      this.put(id, { briefAt, autos, last: { verdict: 'failed', summary: e.message, task: null, steps: [], problems: [], needs: [], evidence: null, at: now(), by: 'app', print: is, stale: false, testerId: null } });
    }
  }

  /** A tester at work: its report, or why there won't be one. */
  watch(t, at) {
    if (this.settling.has(t.id)) return;
    const rt = this.manager.runtimes.get(t.id);
    const of = this.get(t.trying.of);
    if (!of || of.firstUse?.running?.testerId !== t.id) {
      // Just created: the agent's record names it a moment later.
      if (of && this.starting.has(of.id)) return;
      this.settling.add(t.id);
      return void this.end(t.id).finally(() => this.settling.delete(t.id));
    }
    const file = reportPath(t.id);
    const mtime = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    if (mtime && this.told.get(t.id)?.at !== mtime) {
      try {
        return void this.finish(t.id, cleanReport(JSON.parse(fs.readFileSync(file, 'utf8')))).catch((e) => this.log(`first use: ${e.message}`));
      } catch (e) {
        // Half written: read again when it changes. Told once per problem.
        const problem = e.status ? e.message : `It is not valid JSON (${e.message.slice(0, 120)})`;
        const before = this.told.get(t.id)?.problem;
        this.told.set(t.id, { at: mtime, problem });
        if (rt?.pty && before !== problem) this.manager.tell(t.id, problemMessage(problem, file), { source: 'app' });
        return;
      }
    }
    if (t.status === 'error') return void this.failed(t.id, t.error || 'Its session could not start');
    if (!rt?.pty) {
      if (t.status === 'preparing') return;
      if (t.budgetHit) return void this.failed(t.id, `It reached its $${t.budgetUsd ?? MAX_USD} limit before it reported`);
      if (t.desired === 'stopped') return void this.failed(t.id, 'Its session was closed before it reported');
      const since = this.down.get(t.id) ?? this.down.set(t.id, at).get(t.id);
      if (at - since > DOWN_MS) this.failed(t.id, 'Its session ended before it reported');
      return;
    }
    this.down.delete(t.id);
    // Quiet, with nothing asked of you and no report: told once, then given up on.
    if (!rt.turnEndedAt || rt.busy || rt.attention || rt.waiting || rt.limited || this.manager.outbox.get(t.id)?.length || held()) return;
    const quiet = at - Math.max(rt.lastOutputAt ?? 0, rt.toldAt ?? 0, Date.parse(t.trying.nudged ?? 0) || 0);
    if (!t.trying.nudged) {
      if (quiet < QUIET_MS) return;
      this.manager.patch(t.id, { trying: { ...t.trying, nudged: now() } });
      this.manager.tell(t.id, NUDGE(file), { source: 'app' });
    } else if (quiet > GIVE_UP_MS) this.failed(t.id, 'It stopped without a report');
  }

  /** An agent is gone: with a tester its copy goes, and with a product its tester. */
  removed(id) {
    const { root } = this.folders(id);
    if (fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true });
    this.told.delete(id);
    this.down.delete(id);
    for (const a of this.manager.store.list()) {
      if (a.trying?.of === id) this.manager.remove(a.id).catch((e) => this.log(`first use: ${e.message}`));
      else if (a.firstUse?.running?.testerId === id) this.put(a.id, { running: null });
    }
  }

  /** Before the app merges by itself (landing.js): throws 409 while a new user could not use what would be merged. */
  async mayMerge(agent, head) {
    const fu = agent.firstUse;
    if (!fu) return;
    let stale = false;
    if (fu.last?.print) {
      const is = (head && (await this.print(agent, head).catch(() => null))) || (await this.print(agent).catch(() => null));
      stale = Boolean(is && is !== fu.last.print);
    }
    const why = firstUseHold(fu, stale);
    if (why) throw fail(409, `${why}. Merging it is yours`);
  }
}
