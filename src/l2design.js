// Your l2 on an intent file, before the agent builds it (github.com/jdmunta/software-design-plane-l2).
// Off by default. When on, the intent file attached to a new agent is run through `l2 run`: it
// searches architectures for the intent, rejects the ones that break a hard constraint and picks
// one. New agents shows its decision before you start; if l2 cannot run on the file, the agent is
// not started. The agent that builds gets the design it picked as where to start (intentspec.js),
// and its full record next to its brief. It changes neither the ids the work is judged on nor the
// language.
//
// l2 runs as a program, never through a shell, with a time limit; each file's result is kept by
// its content, so checking it in New agents and then starting it runs l2 once.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const L2_REPORT = 'L2-DESIGN.md';
const TIMEOUT_MS = 120_000;
const DECISION = { promote: 'Promote', promote_with_approval: 'Promote, with your approval', hold: 'Hold', reject_all: 'Reject all' };
const short = (id) => String(id ?? '').split('-').at(-1);
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** The setting: { on, command }. `command`: the l2 program, else "l2" on the PATH. */
export function l2Settings(config = {}) {
  const c = config.intentDesign ?? {};
  return { on: c.on === true, command: typeof c.command === 'string' && c.command.trim() ? c.command.trim() : null };
}

/** A change from the person: { on?, command? } → the new setting. Throws 400 on a bad value. */
export function changeL2(config, body = {}) {
  const next = { ...l2Settings(config) };
  if ('on' in body) {
    if (typeof body.on !== 'boolean') throw Object.assign(new Error('on: true or false'), { status: 400 });
    next.on = body.on;
  }
  if ('command' in body) {
    const c = body.command == null ? '' : String(body.command).trim();
    if (c && (c.length > 500 || /[\n\r\0]/.test(c))) throw Object.assign(new Error('command: the path to l2, on one line'), { status: 400 });
    next.command = c || null;
  }
  return next;
}

/** l2's summary.json and its designs as what an agent keeps: small, without the scores. */
export function readRun(summary, designs = {}) {
  const d = summary?.decision;
  if (!d?.decision) throw new Error('l2 wrote no decision');
  const named = (id) => ({ id: short(id), name: tidy(designs[id]?.name) || short(id), thesis: tidy(designs[id]?.thesis).slice(0, 300) });
  return {
    ok: true,
    intentId: d.intent_id ?? summary.intent_id ?? null,
    decision: d.decision,
    selected: d.selected_design_id ? named(d.selected_design_id) : null,
    frontier: (d.frontier ?? []).map((id) => ({ ...named(id), owns: d.frontier_strengths?.[id] ?? [] })),
    rejected: Object.entries(d.disqualified ?? {}).map(([id, ids]) => ({ ...named(id), breaks: ids })),
    unproven: d.unproven_claims ?? [],
    approval: d.requires_human_approval ? tidy(d.approval_reason) || 'it asks for a person' : null,
    rationale: tidy(d.rationale).slice(0, 600),
    evaluated: Object.keys(designs).length || null,
  };
}

/** "Promote, with your approval: d1 Latency-optimised request path; 3 on the frontier, 2 rejected". */
export function l2Line(r) {
  if (!r) return '';
  if (!r.ok) return `l2 could not run: ${r.error}`;
  const pick = r.selected ? `: ${r.selected.id} ${r.selected.name}` : '';
  return `${DECISION[r.decision] ?? r.decision}${pick}; ${r.frontier.length} on the frontier${r.rejected.length ? `, ${r.rejected.length} rejected` : ''}`;
}

/** What the agent that builds is told. `file`: the full record next to its brief. */
export function l2Prompt(r, file) {
  if (!r?.ok) return '';
  const owns = (f) => (f.owns.length ? ` (best on ${f.owns.join(', ')})` : '');
  const lines = [
    `Before you started, the user's l2 searched architectures for this intent file. Its decision: ${DECISION[r.decision] ?? r.decision}.`,
    r.selected ? `It picked ${r.selected.id}, "${r.selected.name}"${r.selected.thesis ? `: ${r.selected.thesis}` : ''}` : 'It picked none of them.',
    r.frontier.length > 1 ? `The others it kept: ${r.frontier.filter((f) => f.id !== r.selected?.id).map((f) => `${f.id} "${f.name}"${owns(f)}`).join('; ')}.` : '',
    r.rejected.length ? `Rejected for breaking a hard constraint: ${r.rejected.map((f) => `${f.id} (${f.breaks.join(', ')})`).join('; ')}.` : '',
    `Its full record, with each design's request path and simulated numbers, is in ${file}.`,
    "Start from the design it picked where it fits this work. Its mechanisms come from l2's catalog and may name other technology: the language above still holds, so take the structure, not the product names. " +
      'Where you depart from it, say why in a section "## l2 design" of your evidence file. Its numbers are simulated: they show nothing for the ids, only a run of yours does.',
  ];
  return lines.filter(Boolean).join('\n');
}

const run = (cmd, args, opts) =>
  new Promise((resolve) => {
    execFile(cmd, args, { ...opts, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
  });

/** Its last lines, where Python puts the reason. */
const lastLines = (text, n = 4) => tidy(String(text).trim().split('\n').filter((l) => l.trim() && !/^\s*\^+\s*$/.test(l) && !/^\s*For further information/.test(l)).slice(-n).join(' | ')).slice(0, 600);

export class L2Designer {
  /** `dir`: where each file's record is kept. `exec(cmd, args, opts)`: for tests. */
  constructor({ config, dir, exec = run, timeoutMs = TIMEOUT_MS } = {}) {
    this.config = config;
    this.dir = dir;
    this.exec = exec;
    this.timeoutMs = timeoutMs;
    this.results = new Map(); // key → result; only runs that finished, so a missing l2 is tried again
    this.going = new Map(); // key → promise
  }

  settings() {
    return l2Settings(this.config);
  }

  /** A file's text, with the program that runs on it: another l2 runs again. */
  key(text) {
    return crypto.createHash('sha256').update(`${this.settings().command ?? 'l2'}\0${text}`).digest('hex').slice(0, 24);
  }

  /** The result for this file's text, when l2 has run on it. */
  cached(text) {
    return this.results.get(this.key(text)) ?? null;
  }

  /** Its full record (Markdown), or null. */
  reportPath(r) {
    return r?.ok && r.key ? path.join(this.dir, `${r.key}.md`) : null;
  }

  /** Run l2 on an intent file's text (once per content). → { ok, … } or { ok: false, error }. */
  design(text, file = 'intent.yaml') {
    const key = this.key(text);
    if (this.results.has(key)) return Promise.resolve(this.results.get(key));
    if (!this.going.has(key)) {
      const p = this.runOnce(key, String(text), file).finally(() => this.going.delete(key));
      this.going.set(key, p);
    }
    return this.going.get(key);
  }

  async runOnce(key, text, file) {
    const command = this.settings().command ?? 'l2';
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-l2-'));
    try {
      const intent = path.join(work, path.basename(file).replace(/[^\w.-]/g, '_') || 'intent.yaml');
      fs.writeFileSync(intent, text);
      const md = path.join(work, 'report.md');
      const { error, stdout, stderr } = await this.exec(command, ['--root', path.join(work, 'runs'), 'run', '--intent', intent, '--run-id', 'r', '--markdown', md], { cwd: work, timeout: this.timeoutMs, env: process.env });
      if (error) {
        // Not there: tried again next time, after you install it or set where it is.
        if (error.code === 'ENOENT' || error.code === 'EACCES') return { ok: false, error: `${command} was not found or cannot run. Set where l2 is: agentmgr intent l2 on --command /path/to/l2` };
        const why = error.killed ? `it took longer than ${Math.round(this.timeoutMs / 1000)} s and was stopped` : lastLines(stderr || stdout) || `it exited with ${error.code}`;
        return this.keep(key, { ok: false, error: why });
      }
      const runDir = path.join(work, 'runs', 'r');
      const summary = JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8'));
      const designs = {};
      try {
        for (const f of fs.readdirSync(path.join(runDir, 'designs'))) {
          if (!f.endsWith('.json')) continue;
          const d = JSON.parse(fs.readFileSync(path.join(runDir, 'designs', f), 'utf8'));
          if (d?.id) designs[d.id] = { name: d.name, thesis: d.thesis };
        }
      } catch {}
      const r = { ...readRun(summary, designs), key, at: new Date().toISOString() };
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(path.join(this.dir, `${key}.md`), fs.existsSync(md) ? fs.readFileSync(md) : `# l2 design\n\n${l2Line(r)}\n`);
      return this.keep(key, r);
    } catch (e) {
      return this.keep(key, { ok: false, error: `l2 ran, but its output could not be read: ${tidy(e.message).slice(0, 200)}` });
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  keep(key, r) {
    this.results.set(key, r);
    if (this.results.size > 200) this.results.delete(this.results.keys().next().value);
    return r;
  }
}
