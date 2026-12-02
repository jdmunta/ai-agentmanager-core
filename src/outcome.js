// Outcome proof: did the work do what it was for, once it shipped? Acceptance, proof and the
// scorecard check the change before it merges. An outcome is one number the work was meant to move
// ("checkout errors a day", "the dashboard's load time"), with the command that reads it and the
// target, agreed with the person. The number is read before the work merges (the baseline) and
// again some days after it merged, by the same command, and the result is plain arithmetic:
// achieved or not against the target, unclear when no number came out. No model decides it.
//
// The command is the person's to agree on; one that changes things is never run (proof.js). It
// runs in a checkout of the repository's main branch of its own, so the agent's folder and the
// person's working copy are left alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as git from './git.js';
import { changesThings } from './proof.js';

export const OPS = ['<', '<=', '>', '>=', '='];
export const DEFAULT_DAYS = 7;
const MAX_DAYS = 90;
const DEPS = ['node_modules', '.venv', 'venv', 'vendor'];
const fail = (status, message) => Object.assign(new Error(message), { status });
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** "< 5", "<=2.5s", ">= 99.9 %": { op, value }, or null. */
export function parseTarget(s) {
  const m = /^\s*(<=|>=|<|>|=|==)\s*(-?\d[\d,]*(?:\.\d+)?)/.exec(String(s ?? ''));
  if (!m) return null;
  return { op: m[1] === '==' ? '=' : m[1], value: Number(m[2].replace(/,/g, '')) };
}

/** The number a command printed: the last one in its output ("Errors today: 12" → 12), or null. */
export function numberIn(output) {
  const all = String(output ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').match(/-?\d[\d,]*(?:\.\d+)?/g);
  if (!all) return null;
  const n = Number(all.at(-1).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function meets(value, { op, value: target }) {
  if (value === null || value === undefined) return null;
  return op === '<' ? value < target : op === '<=' ? value <= target : op === '>' ? value > target : op === '>=' ? value >= target : value === target;
}

/**
 * The outcome as the agent proposed it, under "## Outcome" in its spec:
 *   - Measure: checkout errors a day
 *   - Command: `./scripts/errors-today.sh`
 *   - Target: < 5
 *   - After: 7 days
 * Returns { what, command, op, target, days } or null when it is missing or incomplete.
 */
export function parseOutcome(spec) {
  const block = /^##\s*Outcome\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(String(spec ?? ''))?.[1] ?? '';
  const field = (name) => new RegExp(`^\\s*(?:[-*+]\\s+)?\\**${name}\\**\\s*:\\s*(.+)$`, 'im').exec(block)?.[1]?.trim() ?? '';
  const what = tidy(field('Measure'));
  const command = field('Command').replace(/^`+|`+$/g, '').trim();
  const target = parseTarget(field('Target'));
  const days = Number(/\d+/.exec(field('After'))?.[0]) || DEFAULT_DAYS;
  if (!what || !command || !target) return null;
  return { what: what.slice(0, 200), command: command.slice(0, 500), op: target.op, target: target.value, days: Math.min(MAX_DAYS, Math.max(1, days)) };
}

/** What the person sent, checked: { what, command, op, target, days }. Throws with a status. */
export function cleanOutcome(input = {}) {
  const what = tidy(input.what);
  const command = String(input.command ?? '').trim();
  const t = input.op !== undefined ? { op: String(input.op), value: Number(input.target) } : parseTarget(input.target);
  const days = input.days === undefined || input.days === '' ? DEFAULT_DAYS : Number(input.days);
  if (!what) throw fail(400, 'Say what is measured (for example "checkout errors a day")');
  if (what.length > 200) throw fail(400, 'What is measured: at most 200 characters');
  if (!command) throw fail(400, 'Give the command that prints the number');
  if (command.length > 500) throw fail(400, 'The command: at most 500 characters');
  const why = changesThings(command);
  if (why) throw fail(400, `That command is not run: ${why}. Give one that only reads`);
  if (!t || !OPS.includes(t.op) || !Number.isFinite(t.value)) throw fail(400, 'The target is a comparison and a number, like "< 5" or ">= 99.5"');
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw fail(400, `Measure again 1 to ${MAX_DAYS} days after it merges`);
  return { what, command, op: t.op, target: t.value, days };
}

/** The verdict of a reading against the target: achieved, not_achieved or unclear. */
export function verdictOf(o, reading) {
  if (!reading || reading.value === null || reading.value === undefined) return 'unclear';
  return meets(reading.value, { op: o.op, value: o.target }) ? 'achieved' : 'not_achieved';
}

export const VERDICT_LABEL = { achieved: 'Achieved', not_achieved: 'Not achieved', unclear: 'Unclear' };

/** When the reading after it shipped is due: `days` after it merged. */
export const dueAt = (o) => (o.mergedAt ? new Date(Date.parse(o.mergedAt) + o.days * 86_400_000).toISOString() : null);

/** "12 → 3 (−75%)". */
export function changeLine(before, after) {
  const b = before?.value;
  const a = after?.value;
  if (a === null || a === undefined) return '';
  if (b === null || b === undefined) return String(a);
  const pct = b !== 0 ? Math.round(((a - b) / Math.abs(b)) * 100) : null;
  return `${b} → ${a}${pct === null ? '' : ` (${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%)`}`;
}

/** The agent's instructions when the person asked for an outcome to be measured. */
export const outcomePrompt = (specFile) =>
  'The user wants to measure, after this work ships, whether it did what it is for. In ' + specFile + ', add a section ' +
  '"## Outcome" with four lines: "- Measure: <the one number this work should move, in words>", "- Command: `<a read-only ' +
  'shell command that prints that number now, run from the repository root: a script, a query of logs or metrics, a curl of a ' +
  'stats endpoint>`", "- Target: <a comparison and a number, like < 5 or >= 99.5>" and "- After: <days after merging to measure ' +
  'again, 7 unless there is a reason>". The command must not change anything; check that it runs and prints a number. If there is ' +
  'no honest number for this task, write "- Measure: none" and say why in one line.';

/** The outcome of an agent as Markdown (the CLI prints it). */
export function outcomeMarkdown(v, name) {
  const out = [`# Outcome: ${name}`, ''];
  if (v.status === 'none') return [...out, 'No outcome is measured for this work.', ''].join('\n');
  if (v.status === 'asked') return [...out, 'Asked for: the agent proposes one in its spec while it works.', ''].join('\n');
  if (v.status === 'proposed') out.push('Proposed by the agent, not agreed yet:', '');
  out.push(`- Measure: ${v.what}`, `- Command: \`${v.command}\``, `- Target: ${v.op} ${v.target}`, `- After: ${v.days} day${v.days === 1 ? '' : 's'} from the merge`, '');
  const r = (label, x) => out.push(`${label}: ${x ? `${x.value ?? 'no number'} (${x.at})` : 'not read yet'}`);
  r('Before', v.baseline);
  r('After', v.after);
  if (v.verdict) out.push('', `**${VERDICT_LABEL[v.verdict]}**${v.after?.value !== null && v.after?.value !== undefined ? `: ${changeLine(v.baseline, v.after)} against ${v.op} ${v.target}` : ''}`);
  else if (v.dueAt) out.push('', `Read again on ${v.dueAt.slice(0, 10)}.`);
  else if (v.status === 'agreed') out.push('', 'Read again once it merges.');
  return [...out, ''].join('\n');
}

/** The daemon's side: readings before and after, on a timer and when asked. */
export class Outcomes {
  /** `run(command, { cwd, timeoutMs })` resolves { ok, code, tail } (standards.js runCheck). */
  constructor({ manager, store, run, readSpec = () => '', mergedAt = () => null, held = () => false, log = () => {} }) {
    Object.assign(this, { manager, store, run, readSpec, mergedAt, held, log });
    this.running = new Map();
  }

  /** The outcome of an agent: agreed, proposed in its spec, or none. */
  view(ref) {
    const agent = this.manager.mustGet(ref);
    const o = agent.outcome;
    if (o?.status === 'agreed') {
      const { history, ...rest } = o;
      return { id: agent.id, name: agent.name, ...rest, dueAt: dueAt(o), measuring: this.running.has(agent.id), history: history ?? [] };
    }
    const proposed = o?.status === 'asked' || o === undefined || o === null ? parseOutcome(this.readSpec(agent)) : null;
    if (proposed) return { id: agent.id, name: agent.name, status: 'proposed', from: 'agent', ...proposed, measuring: false, history: [] };
    return { id: agent.id, name: agent.name, status: o?.status === 'asked' ? 'asked' : 'none', measuring: false, history: [] };
  }

  /** The person agrees on an outcome (theirs, or the agent's as proposed): the baseline is read now. */
  agree(ref, input) {
    const agent = this.manager.mustGet(ref);
    const c = cleanOutcome(input);
    const prev = agent.outcome?.status === 'agreed' ? agent.outcome : null;
    const same = prev && prev.command === c.command;
    const proposed = parseOutcome(this.readSpec(agent));
    const from = proposed && proposed.command === c.command && proposed.what === c.what ? 'agent' : 'you';
    this.manager.patch(agent.id, {
      outcome: { status: 'agreed', ...c, from, agreedAt: new Date().toISOString(), baseline: same ? prev.baseline : null, after: null, verdict: null, mergedAt: prev?.mergedAt ?? null, history: prev?.history ?? [] },
    });
    if (!same || !prev.baseline) this.measure(agent.id, 'baseline').catch((e) => this.log(`outcome ${agent.id}: ${e.message}`));
    return this.view(agent.id);
  }

  remove(ref) {
    const agent = this.manager.mustGet(ref);
    this.manager.patch(agent.id, { outcome: null });
    return this.view(agent.id);
  }

  /**
   * Read the number now: the baseline until the work has merged, the reading after it shipped
   * from then on (`which` forces one).
   */
  async measure(ref, which = null) {
    const agent = this.manager.mustGet(ref);
    const o = agent.outcome;
    if (o?.status !== 'agreed') throw fail(409, 'No outcome is agreed for this agent');
    if (this.running.has(agent.id)) return this.running.get(agent.id);
    const kind = which ?? (o.mergedAt || o.after ? 'after' : 'baseline');
    const p = (async () => {
      const reading = await this.read(agent, o.command);
      const cur = this.manager.mustGet(agent.id).outcome;
      if (cur?.status !== 'agreed' || cur.command !== o.command) return this.view(agent.id);
      const history = [...(cur.history ?? []), { kind, ...reading }].slice(-20);
      const next = { ...cur, history, [kind]: reading };
      if (kind === 'after') next.verdict = verdictOf(cur, reading);
      this.manager.patch(agent.id, { outcome: next });
      this.log(`outcome ${agent.id}: ${kind} ${reading.value ?? 'no number'}${kind === 'after' ? ` → ${next.verdict}` : ''}`);
      return this.view(agent.id);
    })().finally(() => this.running.delete(agent.id));
    this.running.set(agent.id, p);
    return p;
  }

  /** One run of the command, in a checkout of main of its own: { value, at, code, tail }. */
  async read(agent, command) {
    const at = new Date().toISOString();
    const why = changesThings(command);
    if (why) return { value: null, at, code: null, tail: `Not run: ${why}` };
    // The repository it works on: the source of its worktree, or its own folder when that is the repository.
    const repoDir = (agent.sourceDir && (await git.isGitRepo(agent.sourceDir)) && agent.sourceDir) || (agent.workdir && fs.existsSync(agent.workdir) && (await git.isGitRepo(agent.workdir)) && agent.workdir) || null;
    if (!repoDir) {
      // No repository here (a task without one): the agent's own folder, or this computer's home.
      const r = await this.run(command, { cwd: agent.workdir && fs.existsSync(agent.workdir) ? agent.workdir : os.homedir(), timeoutMs: 180_000 });
      return { value: r.code === 0 ? numberIn(r.tail) : null, at, code: r.code, tail: String(r.tail ?? '').slice(-600) };
    }
    await git.fetch(repoDir).catch(() => {});
    const base = agent.base || 'main';
    // Main as it is: on the remote, else the local branch, else (no such branch) what is checked out.
    const rev = (r) => git.run('git', ['rev-parse', '--verify', '--quiet', `${r}^{commit}`], { cwd: repoDir });
    const ref = await rev(`origin/${base}`).catch(() => rev(base)).catch(() => rev('HEAD'));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-outcome-'));
    try {
      await git.run('git', ['worktree', 'add', '--detach', '--force', dest, ref.trim()], { cwd: repoDir, timeout: 5 * 60_000 });
      for (const d of DEPS) {
        const from = path.join(repoDir, d);
        if (fs.existsSync(from) && !fs.existsSync(path.join(dest, d))) fs.symlinkSync(from, path.join(dest, d));
      }
      const r = await this.run(command, { cwd: dest, timeoutMs: 180_000 });
      return { value: r.code === 0 ? numberIn(r.tail) : null, at, code: r.code, tail: String(r.tail ?? '').slice(-600), sha: ref.trim().slice(0, 9) };
    } finally {
      await git.run('git', ['worktree', 'remove', '--force', dest], { cwd: repoDir }).catch(async () => {
        fs.rmSync(dest, { recursive: true, force: true });
        await git.run('git', ['worktree', 'prune'], { cwd: repoDir }).catch(() => {});
      });
    }
  }

  /** Called on a timer: notes merges, and reads the number again where it is due. One at a time. */
  async tick(t = Date.now()) {
    if (this.held() || this.ticking) return;
    this.ticking = true;
    try {
      for (const agent of this.store.list()) {
        const o = agent.outcome;
        if (o?.status !== 'agreed') continue;
        if (!o.mergedAt) {
          const at = this.mergedAt(agent);
          if (at) this.manager.patch(agent.id, { outcome: { ...o, mergedAt: at } });
          continue;
        }
        if (!o.after && Date.parse(dueAt(o)) <= t) await this.measure(agent.id, 'after').catch((e) => this.log(`outcome ${agent.id}: ${e.message}`));
      }
    } finally {
      this.ticking = false;
    }
  }

  /** For Glance: outcomes read after shipping, and those waiting for their reading. */
  summary() {
    const out = { achieved: [], notAchieved: [], unclear: [], waiting: [] };
    for (const a of this.store.list()) {
      const o = a.outcome;
      if (o?.status !== 'agreed') continue;
      const item = { id: a.id, name: a.name, what: o.what, target: `${o.op} ${o.target}`, change: changeLine(o.baseline, o.after), at: o.after?.at ?? null, dueAt: dueAt(o) };
      if (o.verdict === 'achieved') out.achieved.push(item);
      else if (o.verdict === 'not_achieved') out.notAchieved.push(item);
      else if (o.verdict === 'unclear') out.unclear.push(item);
      else out.waiting.push(item);
    }
    return out;
  }
}
