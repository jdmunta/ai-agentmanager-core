// Big tasks: one large piece of work in one project, taken on by many agents at once and brought
// together on one shared branch. Each big task is
//   planned    - a model breaks the request into a graph of tasks: what each one owns (files and
//                folders), the interface it provides to the others, and which tasks it needs first.
//                A task marked large is planned again into smaller ones. The graph is checked: no
//                cycles, and two tasks that own the same files never run at once (the later waits).
//   run        - every task whose dependencies are in starts its own agent, up to the big task's
//                limit, on a branch from the shared branch: the contracts it builds on are already
//                there, with what the upstream agents said they delivered.
//   landed     - a finished task's branch is brought up to date with the shared branch in its own
//                worktree, its check runs there, and the shared branch moves to it. A conflict or a
//                failed check goes back to the same agent; a task that fails a few times, or whose
//                agent fails, is split into smaller tasks in the same graph.
//   integrated - when every task is in, an integrator agent runs the full checks on the whole,
//                fixes what doesn't fit and says what is still missing; a model checks the result
//                against the request and adds tasks for what is missing, a couple of rounds at most.
// The shared branch stays on this computer until you open its pull request.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as git from './git.js';
import { expandHome } from './config.js';
import { parseJsonReply } from './brief.js';
import { repoCacheDir, slugify } from './manager.js';
import { ghBin } from './tracker.js';
import { held } from './hold.js';
import { readAttach } from './attach.js';

export const OWNER = 'big';
const MAX_TASKS = 16;
const MAX_SUB = 5; // tasks a large or stuck task is split into
const MAX_DEPTH = 2; // splits of splits
const ATTEMPTS = 3; // landings that go back to the agent before the task is split
const CHECK_ROUNDS = 2;
const CHECK_TIMEOUT = 20 * 60_000;
const DEFAULT_PARALLEL = 4;
const MAX_PARALLEL = 12;

const now = () => new Date().toISOString();
const err = (status, message) => Object.assign(new Error(message), { status });

// ------------------------------------------------------------ the graph (no I/O)

/** A path or folder someone owns, as a prefix: "src/api/**" and "src/api/" are "src/api/". */
const scopeOf = (p) => {
  const s = String(p ?? '').trim().replace(/^\.\//, '').replace(/\\/g, '/');
  const star = s.search(/[*?[{]/);
  return star < 0 ? s : s.slice(0, star);
};

/** Two lists of owned paths touch: one is, or is inside, the other (an empty scope owns everything). */
export function overlaps(a = [], b = []) {
  const x = a.map(scopeOf);
  const y = b.map(scopeOf);
  if (!x.length || !y.length) return false;
  const inside = (p, q) => p === q || p.startsWith(q.endsWith('/') || !q ? q : `${q}/`) || !q;
  return x.some((p) => y.some((q) => inside(p, q) || inside(q, p)));
}

/** Every task `id` needs before it, directly or not. */
export function needs(tasks, id, seen = new Set()) {
  const t = tasks.find((x) => x.id === id);
  for (const d of t?.dependsOn ?? []) {
    if (seen.has(d)) continue;
    seen.add(d);
    needs(tasks, d, seen);
  }
  return seen;
}

/** A cycle of dependencies as a list of ids, or null. */
export function findCycle(tasks) {
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 1);
    stack.push(id);
    for (const d of tasks.find((x) => x.id === id)?.dependsOn ?? []) {
      const c = visit(d);
      if (c) return c;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const t of tasks) {
    const c = visit(t.id);
    if (c) return c;
  }
  return null;
}

/**
 * Tasks from a planner's reply: ids kept unique (prefixed for a split), dependencies only on tasks
 * that exist, and no cycles. `known` are ids outside this reply it may depend on.
 */
export function tasksFrom(reply, { prefix = '', known = [], max = MAX_TASKS } = {}) {
  const raw = (Array.isArray(reply?.tasks) ? reply.tasks : []).slice(0, max);
  const ids = new Map();
  raw.forEach((t, i) => ids.set(String(t?.id ?? i + 1).trim() || String(i + 1), `${prefix}${slugify(String(t?.id ?? i + 1), 20) || i + 1}`));
  const out = [];
  const seen = new Set(known);
  raw.forEach((t, i) => {
    const title = String(t?.title ?? '').trim().slice(0, 2000);
    let id = ids.get(String(t?.id ?? i + 1).trim() || String(i + 1));
    if (!title) return;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    out.push({
      id,
      title,
      owns: (Array.isArray(t?.owns) ? t.owns : []).map((p) => String(p).trim()).filter((p) => p && !p.startsWith('/') && !p.includes('..')).slice(0, 20),
      provides: String(t?.provides ?? '').trim().slice(0, 1500),
      dependsOn: (Array.isArray(t?.dependsOn) ? t.dependsOn : []).map((d) => ids.get(String(d).trim()) ?? (known.includes(String(d)) ? String(d) : null)).filter(Boolean),
      large: Boolean(t?.large),
    });
  });
  for (const t of out) t.dependsOn = [...new Set(t.dependsOn.filter((d) => d !== t.id && (seen.has(d))))];
  const cycle = findCycle(out);
  if (cycle) throw new Error(`the plan's tasks depend on each other in a circle (${cycle.join(' → ')})`);
  return out;
}

/**
 * Two tasks that own the same files and could run at once: the later one in the list waits for
 * the earlier. Returns the edges added, as [later, earlier].
 */
export function serialize(tasks) {
  const added = [];
  for (let i = 0; i < tasks.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = tasks[j];
      const b = tasks[i];
      if (!overlaps(a.owns, b.owns)) continue;
      if (needs(tasks, b.id).has(a.id) || needs(tasks, a.id).has(b.id)) continue;
      b.dependsOn.push(a.id);
      added.push([b.id, a.id]);
    }
  }
  return added;
}

/** Replace task `id` by `subs`: they take its dependencies, and whatever needed it needs all of them. */
export function replaceTask(tasks, id, subs) {
  const t = tasks.find((x) => x.id === id);
  const inner = new Set(subs.map((s) => s.id));
  for (const s of subs) {
    if (!s.dependsOn.some((d) => inner.has(d))) s.dependsOn = [...new Set([...t.dependsOn, ...s.dependsOn])];
    s.parent = id;
    s.depth = (t.depth ?? 0) + 1;
  }
  for (const x of tasks) {
    if (x.dependsOn.includes(id)) x.dependsOn = [...new Set([...x.dependsOn.filter((d) => d !== id), ...subs.map((s) => s.id)])];
  }
  t.status = 'split';
  t.dependsOn = t.dependsOn.filter(Boolean);
  tasks.push(...subs);
}

/** Tasks waiting whose dependencies are all in (merged, or split with nothing of it left open). */
export function readyTasks(tasks) {
  const done = (id) => {
    const t = tasks.find((x) => x.id === id);
    return !t || t.status === 'merged' || t.status === 'cancelled' || (t.status === 'split' && tasks.filter((x) => x.parent === id).every((x) => done(x.id)));
  };
  return tasks.filter((t) => t.status === 'waiting' && t.dependsOn.every(done));
}

// ------------------------------------------------------------ prompts

export function planPrompt({ text, project, files = [], parent = null, done = [], round = 0 }) {
  const tree = files.length ? ['<files>', ...files, '</files>'] : [];
  if (round) {
    return [
      'You check a big task that AI coding agents did together on one shared branch. Decide from what each task delivered and from',
      "the integrator's report whether the request is met. If not, list only the tasks still needed, in the same form as before",
      '(at most 6; ids new; dependsOn only among them). Do not repeat work already delivered.',
      'Reply with JSON only: {"met": true | false, "reason": "<one line>", "tasks": [{"id", "title", "owns", "provides", "dependsOn"}]}',
      '',
      `<request project="${project}">`,
      text,
      '</request>',
      ...tree,
      '<done>',
      ...done.map((d) => `- ${d.title.split('\n')[0]}\n  outcome: ${d.outcome ?? 'unknown'}${d.delivered.length ? `\n  delivered: ${d.delivered.join('; ')}` : ''}`),
      '</done>',
    ].join('\n');
  }
  return [
    parent
      ? 'You split one task of a big piece of work into smaller tasks for AI coding agents, because it is too big for one agent or its agent could not finish it.'
      : 'You plan a big piece of work for many AI coding agents working at the same time in one repository.',
    'Each task becomes one agent on its own branch from a shared branch; finished tasks are merged into the shared branch, and a',
    'task starts only when the tasks it depends on are merged, so it builds on their work. Plan for as much parallel work as the',
    'request allows:',
    '- First the contracts: tasks that define the interfaces, types, schemas or APIs the others build on, each small, so the rest can',
    '  start early. Say in "provides" exactly what each one gives the others (names, signatures, routes, formats).',
    '- Give every task the files and folders it owns ("owns", paths relative to the repository root). Tasks that may run at once',
    '  should own different files; when two must change the same file, make one depend on the other.',
    '- "dependsOn" lists the ids of tasks whose work this one needs. Leave it empty when a task can start at once.',
    `- Mark a task "large": true when it is clearly more than one agent can finish in a session; it will be planned again${parent ? ' (not at this level: split it here instead)' : ''}.`,
    '- Write each title as a self-contained request: what to change and where, and how to verify it (the tests to add or run).',
    `- At most ${parent ? MAX_SUB : MAX_TASKS} tasks. Leave out a separate task for the final integration and the full test run: that is done after.`,
    'Reply with JSON only: {"tasks": [{"id": "<short id>", "title": "<the request>", "owns": ["<path>"], "provides": "<interface, or empty>", "dependsOn": ["<id>"], "large": false}], "note": "<one line, or empty>"}',
    '',
    `<request project="${project}">`,
    text,
    '</request>',
    ...(parent
      ? [
          '<task-to-split>',
          parent.title,
          parent.owns?.length ? `owns: ${parent.owns.join(', ')}` : '',
          parent.provides ? `provides: ${parent.provides}` : '',
          parent.why ? `why it is split: ${parent.why}` : '',
          '</task-to-split>',
        ].filter(Boolean)
      : []),
    ...tree,
  ].join('\n');
}

/** What the agent on one task is asked to do. */
export function taskPrompt(bt, t, upstream = []) {
  const short = bt.title.length > 60 ? `${bt.title.slice(0, 57)}…` : bt.title;
  const head = `[Big task: ${short}] ${t.title.split('\n')[0]}`.slice(0, 200);
  if (t.kind === 'integrate') {
    return [
      `[Big task: ${bt.title.length > 60 ? `${bt.title.slice(0, 57)}…` : bt.title}] Integrate and verify the whole`,
      '',
      `Many agents each did a part of the request below, and their work is merged on the shared branch \`${bt.branch}\`, where your branch starts.`,
      'Your job is the whole, not a part:',
      `1. Run the full build and test suite${bt.check ? ` (at least: \`${bt.check}\`)` : ''}, and fix whatever fails, including where the parts don't fit together.`,
      '2. Check the result against the request, item by item. Fix small gaps yourself.',
      '3. In your brief, list what you fixed under delivered, and anything still missing that is too big for you as an open item.',
      'Commit your work on your branch. Do not push or open a pull request: it is merged into the shared branch for you.',
      '',
      '<request>',
      bt.text,
      '</request>',
      upstream.length ? '<parts-delivered>' : '',
      ...upstream.map((u) => `- ${u.title.split('\n')[0]}${u.delivered.length ? `: ${u.delivered.join('; ')}` : ''}`),
      upstream.length ? '</parts-delivered>' : '',
    ].filter((l) => l !== '').join('\n');
  }
  return [
    head,
    '',
    t.title,
    '',
    `This is one part of a larger request that several agents are doing at once; each part is merged into the shared branch \`${bt.branch}\`, where your branch starts.`,
    t.owns.length ? `You own: ${t.owns.join(', ')}. Change other files only when you must, and say which in your brief: other agents own them.` : '',
    t.provides ? `Others build on what you provide, so keep to it exactly: ${t.provides}` : '',
    upstream.length ? 'Already merged on the shared branch, from the parts you build on:' : '',
    ...upstream.map((u) => `- ${u.title.split('\n')[0]}${u.provides ? `\n  provides: ${u.provides}` : ''}${u.delivered.length ? `\n  delivered: ${u.delivered.join('; ')}` : ''}`),
    'Commit your work on your branch when it is done and verified. Do not push or open a pull request: it is merged into the shared branch for you.',
    '',
    '<whole-request>',
    bt.text,
    '</whole-request>',
  ].filter((l) => l !== '').join('\n');
}

const landNote = {
  conflict: (branch, files) =>
    `Your branch conflicts with the shared branch ${branch}, where other parts were merged meanwhile${files.length ? ` (${files.slice(0, 10).join(', ')})` : ''}. Merge it into yours (git merge ${branch}), resolve the conflicts keeping both sides' intent, run the tests, and commit.`,
  check: (cmd, tail) => `With the shared branch merged into yours, the check \`${cmd}\` fails:\n\n${tail}\n\nFix the cause, run it again, and commit.`,
};

/** Run a shell command; resolves { ok, out } (the last of its output). */
export function runCheck(cmd, cwd, timeout = CHECK_TIMEOUT) {
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', cmd], { cwd, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const add = (d) => (out = (out + d).slice(-20_000));
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('error', (e) => (clearTimeout(timer), resolve({ ok: false, out: e.message })));
    child.on('close', (code, sig) => (clearTimeout(timer), resolve({ ok: code === 0, out: sig ? `${out}\n(stopped after ${timeout / 60_000} minutes)` : out })));
  });
}

// ------------------------------------------------------------ big tasks

export class BigTasks extends EventEmitter {
  constructor({ manager, store, backlog, review, config = {}, log = (m) => console.log(`[agentmgr] ${m}`) }) {
    super();
    Object.assign(this, { manager, store, backlog, review, config, log });
    store.data.bigTasks ??= {};
    this.data = store.data.bigTasks;
    this.busy = new Set(); // big task ids with a step in progress (planning, landing, checking)
    this.again = new Set(); // ...and something changed meanwhile: another step when it ends
    this.kick = () => {
      for (const id of this.busy) this.again.add(id);
      this.schedule();
    };
    backlog.on('change', this.kick);
    this.timer = setInterval(this.kick, 30_000);
    this.timer.unref?.();
  }

  close() {
    clearInterval(this.timer);
    clearTimeout(this.queued);
    this.backlog.off('change', this.kick);
  }

  changed() {
    this.store.save();
    this.emit('change', this.list());
  }

  get(id) {
    const bt = this.data[id];
    if (!bt) throw err(404, `No big task "${id}"`);
    return bt;
  }

  /** The repository agents branch from (a project's folder, or its shared clone), made ready. */
  async sourceOf(entry) {
    const remote = entry.repo && git.isRemoteUrl(entry.repo) ? entry.repo : null;
    if (remote) {
      const dir = repoCacheDir(remote);
      await this.manager.withLock(dir, async () => {
        if (fs.existsSync(dir) && !(await git.isValidClone(dir))) fs.rmSync(dir, { recursive: true, force: true });
        if (!fs.existsSync(dir)) await git.clone(remote, dir, { noCheckout: true });
        else await git.fetch(dir).catch(() => {});
      });
      return dir;
    }
    const folder = entry.dir ?? entry.repo;
    if (!folder) throw err(400, `Project ${entry.shortcut} has no repository or folder`);
    const dir = path.resolve(expandHome(folder));
    if (!(await git.isGitRepo(dir))) throw err(400, `${dir} is not a git repository`);
    const top = await git.run('git', ['rev-parse', '--show-toplevel'], { cwd: dir });
    if (await git.hasRemote(top)) await git.fetch(top).catch(() => {});
    return top;
  }

  /** New big task: makes its shared branch, then plans it (and starts it, unless `review`). */
  async create({ text, project, parallel = DEFAULT_PARALLEL, check = '', review = false, priority = 2, skills, mcp } = {}) {
    text = String(text ?? '').trim();
    if (!text) throw err(400, 'Say what the big task is');
    const entry = this.manager.resolveProject(project);
    if (!entry) throw err(400, project ? `Unknown project: ${project}` : 'Pick a project');
    const n = Number(parallel);
    if (!(Number.isInteger(n) && n >= 1 && n <= MAX_PARALLEL)) throw err(400, `parallel must be 1-${MAX_PARALLEL}`);
    // Skills and MCP servers every task's agent gets (attach.js): checked now.
    if (skills || mcp) readAttach({ skills, mcp }, this.config.engine ?? 'claude');
    const source = await this.sourceOf(entry);
    const start = await git.resolveBase(source, entry.base ?? undefined);
    const id = crypto.randomBytes(3).toString('hex');
    const title = text.split('\n')[0].slice(0, 120);
    const branch = `big/${slugify(title, 30) || 'task'}-${id}`;
    await git.run('git', ['branch', branch, start.sha], { cwd: source });
    const bt = {
      id,
      text,
      title,
      project: entry.shortcut,
      source,
      branch,
      base: { ref: start.ref, sha: start.sha },
      parallel: n,
      check: String(check ?? '').trim().slice(0, 500) || null,
      review: Boolean(review),
      skills: skills || null,
      mcp: mcp || null,
      priority: Number(priority) >= 0 && Number(priority) <= 3 ? Number(priority) : 2,
      status: 'planning',
      round: 0,
      tasks: [],
      note: '',
      checks: [],
      pr: null,
      createdAt: now(),
      doneAt: null,
      error: null,
    };
    this.data[id] = bt;
    this.changed();
    this.plan(bt).catch(() => {});
    return this.view(bt);
  }

  /** The repository's files at the shared branch, folded to folders past the first few hundred. */
  async filesOf(bt) {
    const all = (await git.run('git', ['ls-tree', '-r', '--name-only', bt.branch], { cwd: bt.source, timeout: 30_000 }).catch(() => '')).split('\n').filter(Boolean);
    if (all.length <= 300) return all;
    const dirs = new Map();
    for (const f of all) {
      const d = f.split('/').slice(0, 2).join('/');
      dirs.set(d, (dirs.get(d) ?? 0) + 1);
    }
    return [...dirs].slice(0, 300).map(([d, c]) => (c > 1 ? `${d}/ (${c} files)` : d));
  }

  async ask(prompt) {
    return parseJsonReply(await this.manager.oneShot(null, prompt, this.manager.writerFor({})));
  }

  /** Round 0: the graph, with large tasks planned again; later rounds: what is still missing. */
  async plan(bt, done = []) {
    this.busy.add(bt.id);
    try {
      const files = await this.filesOf(bt);
      if (bt.round) {
        const reply = await this.ask(planPrompt({ text: bt.text, project: bt.project, files, done, round: bt.round }));
        const tasks = reply?.met ? [] : tasksFrom(reply, { prefix: `r${bt.round}-`, known: bt.tasks.map((t) => t.id), max: 6 }).map((t) => ({ ...t, dependsOn: t.dependsOn }));
        bt.checks.push({ at: now(), round: bt.round, met: Boolean(reply?.met) || !tasks.length, reason: String(reply?.reason ?? '').slice(0, 300), tasks: tasks.length });
        if (!tasks.length) return this.finish(bt);
        this.add(bt, tasks);
        bt.status = 'running';
        return this.changed();
      }
      const reply = await this.ask(planPrompt({ text: bt.text, project: bt.project, files }));
      const tasks = tasksFrom(reply);
      if (!tasks.length) throw new Error(`no tasks${reply?.note ? `: ${reply.note}` : ''}`);
      bt.tasks = [];
      this.add(bt, tasks);
      // Hierarchy: a large task is planned again into smaller ones, one level down.
      for (const t of bt.tasks.filter((x) => x.large && x.status === 'waiting')) {
        const subs = await this.splitPlan(bt, t, files).catch((e) => (this.log(`big task "${bt.title}": couldn't split "${t.id}": ${e.message}`), []));
        if (subs.length > 1) replaceTask(bt.tasks, t.id, this.fresh(subs));
      }
      serialize(bt.tasks.filter((t) => t.status === 'waiting'));
      bt.note = String(reply?.note ?? '').slice(0, 300);
      bt.error = null;
      bt.status = bt.review ? 'review' : 'running';
      this.changed();
    } catch (e) {
      bt.status = bt.round ? 'running' : 'error';
      bt.error = `Couldn't plan it: ${e.message}`;
      this.log(`big task "${bt.title}": ${bt.error}`);
      this.changed();
    } finally {
      this.busy.delete(bt.id);
      this.schedule();
    }
  }

  async splitPlan(bt, t, files) {
    const reply = await this.ask(planPrompt({ text: bt.text, project: bt.project, files: files ?? (await this.filesOf(bt)), parent: t }));
    return tasksFrom(reply, { prefix: `${t.id}.`, known: bt.tasks.map((x) => x.id), max: MAX_SUB }).map((s) => ({ ...s, large: false }));
  }

  fresh(tasks) {
    return tasks.map((t) => ({ kind: 'task', parent: null, depth: 0, ...t, status: 'waiting', itemId: null, attempts: 0, landed: null, note: '', startedAt: null }));
  }

  add(bt, tasks) {
    bt.tasks.push(...this.fresh(tasks));
    serialize(bt.tasks.filter((t) => t.status === 'waiting'));
  }

  finish(bt) {
    bt.status = 'done';
    bt.doneAt = now();
    this.log(`big task done: "${bt.title}" on ${bt.branch}`);
    this.changed();
  }

  /** Review: start the plan, leaving out the tasks you unticked (`skip`: ids). */
  approve(id, { skip = [] } = {}) {
    const bt = this.get(id);
    if (bt.status !== 'review') throw err(409, `The big task is ${bt.status}`);
    for (const t of bt.tasks) if (skip.includes(t.id) && t.status === 'waiting') t.status = 'cancelled';
    if (!bt.tasks.some((t) => t.status === 'waiting')) throw err(400, 'No tasks to start');
    bt.status = 'running';
    this.changed();
    this.schedule();
    return this.view(bt);
  }

  replan(id) {
    const bt = this.get(id);
    if (!['error', 'review'].includes(bt.status)) throw err(409, `The big task is ${bt.status}`);
    bt.status = 'planning';
    bt.error = null;
    this.changed();
    this.plan(bt).catch(() => {});
    return this.view(bt);
  }

  /** Stop: no new agents; those working go on as ordinary backlog items. */
  stop(id) {
    const bt = this.get(id);
    for (const t of bt.tasks) if (t.status === 'waiting') t.status = 'cancelled';
    bt.status = 'stopped';
    this.changed();
    return this.view(bt);
  }

  remove(id) {
    const bt = this.get(id);
    if (!['done', 'stopped', 'error', 'review'].includes(bt.status)) throw err(409, 'Stop the big task first');
    delete this.data[id];
    this.changed();
    return { id };
  }

  /** Split one task now (it is stuck, or you see it is too big): its agent's item is cancelled. */
  async split(id, taskId, why = 'asked to split it') {
    const bt = this.get(id);
    const t = bt.tasks.find((x) => x.id === taskId);
    if (!t || t.kind === 'integrate') throw err(404, `No task "${taskId}"`);
    if (!['waiting', 'running', 'failed'].includes(t.status)) throw err(409, `The task is ${t.status}`);
    if ((t.depth ?? 0) >= MAX_DEPTH) throw err(409, 'This task was split twice already');
    const subs = await this.splitPlan(bt, { ...t, why });
    if (subs.length < 2) throw err(502, "The planner didn't split it");
    const it = t.itemId && this.backlog.data.items[t.itemId];
    if (it && ['queued', 'active', 'review', 'blocked'].includes(it.status)) this.backlog.cancel(it.id);
    replaceTask(bt.tasks, t.id, this.fresh(subs));
    t.note = `Split: ${why}`;
    serialize(bt.tasks.filter((x) => x.status === 'waiting'));
    this.changed();
    this.schedule();
    return this.view(bt);
  }

  /** Try a failed task again with the same agent. */
  retry(id, taskId) {
    const bt = this.get(id);
    const t = bt.tasks.find((x) => x.id === taskId);
    if (!t || t.status !== 'failed') throw err(409, 'Only a failed task can be tried again');
    const it = t.itemId && this.backlog.data.items[t.itemId];
    t.attempts = 0;
    t.note = '';
    if (it && ['review', 'blocked'].includes(it.status)) {
      if (it.status === 'blocked') this.backlog.start(it.id);
      t.status = 'running';
    } else {
      t.status = 'waiting';
      t.itemId = null;
    }
    if (bt.status === 'done' || bt.status === 'stopped') bt.status = 'running';
    this.changed();
    this.schedule();
    return this.view(bt);
  }

  schedule() {
    if (this.queued) return;
    this.queued = setTimeout(() => {
      this.queued = null;
      this.tick().catch((e) => this.log(`big tasks: ${e.message}`));
    }, 500);
    this.queued.unref?.();
  }

  /** Each running big task takes its step on its own: one's long check never holds up another. */
  async tick() {
    const steps = [];
    for (const bt of Object.values(this.data)) {
      if (bt.status !== 'running' || this.busy.has(bt.id)) continue;
      this.busy.add(bt.id);
      steps.push(
        this.step(bt)
          .catch((e) => this.log(`big task "${bt.title}": ${e.message}`))
          .finally(() => {
            this.busy.delete(bt.id);
            if (this.again.delete(bt.id)) this.schedule();
          }),
      );
    }
    await Promise.all(steps);
  }

  /** Start what is ready, land what finished (one at a time), start what that made ready, then integrate. */
  async step(bt) {
    this.launchReady(bt);
    for (const t of bt.tasks.filter((x) => x.status === 'running')) {
      const it = this.backlog.data.items[t.itemId];
      if (!it || it.status === 'cancelled') {
        t.status = 'cancelled';
        t.note = 'Its backlog item was cancelled';
      } else if (it.status === 'blocked') await this.stuck(bt, t, 'its agent could not start or failed');
      else if (it.status === 'review') await this.land(bt, t, it);
      else if (it.status === 'done' && !t.landed) await this.land(bt, t, it);
    }
    this.launchReady(bt);
    const open = bt.tasks.some((t) => ['waiting', 'running'].includes(t.status));
    const failed = bt.tasks.filter((t) => t.status === 'failed');
    if (!open && !failed.length) await this.integrate(bt);
    this.changed();
  }

  /** What an upstream task delivered, from its agent's brief. */
  facts(t) {
    const it = t.itemId && this.backlog.data.items[t.itemId];
    const agent = it?.agentId && this.store.get(it.agentId);
    const r = agent?.brief?.results;
    return { title: t.title, provides: t.provides, outcome: r?.outcome ?? (agent?.brief?.status === 'done' ? 'done' : null), delivered: (r?.delivered ?? []).slice(0, 8).map(String), open: (r?.open ?? r?.missing ?? []).slice(0, 8).map(String) };
  }

  launchReady(bt) {
    if (held() || bt.status !== 'running') return;
    const running = bt.tasks.filter((x) => x.status === 'running').length;
    const ready = readyTasks(bt.tasks).slice(0, Math.max(0, bt.parallel - running));
    for (const t of ready) this.launch(bt, t);
    if (ready.length) this.changed();
  }

  launch(bt, t) {
    const upstream = [...needs(bt.tasks, t.id)].map((id) => bt.tasks.find((x) => x.id === id)).filter((x) => x?.status === 'merged').map((x) => this.facts(x));
    const [it] = this.backlog.add([taskPrompt(bt, t, upstream)], { project: bt.project, base: bt.branch, priority: bt.priority, owner: `${OWNER}:${bt.id}`, skills: bt.skills ?? undefined, mcp: bt.mcp ?? undefined, name: `${slugify(bt.title, 16)}-${t.id}`.slice(0, 40) });
    t.itemId = it.id;
    t.status = 'running';
    t.startedAt = now();
    try {
      this.backlog.start(it.id);
    } catch (e) {
      t.status = 'failed';
      t.note = `Couldn't start its agent: ${e.message}`;
      this.backlog.cancel(it.id);
    }
  }

  /** A task that keeps failing: split it (one level more), or wait for you. */
  async stuck(bt, t, why) {
    if (t.kind !== 'integrate' && (t.depth ?? 0) < MAX_DEPTH && this.config.bigTasks?.autoSplit !== false) {
      try {
        await this.split(bt.id, t.id, why);
        return;
      } catch (e) {
        why = `${why}; splitting it failed: ${e.message}`;
      }
    }
    t.status = 'failed';
    t.note = why;
  }

  /**
   * Land a finished task: its work committed, the shared branch merged into its branch, its check
   * run there, and the shared branch moved to it (only if nothing landed meanwhile).
   */
  async land(bt, t, it) {
    const agent = it.agentId && this.store.get(it.agentId);
    const wd = agent?.workdir;
    if (!wd || !fs.existsSync(wd)) return this.stuck(bt, t, 'its worktree is gone');
    const opts = { cwd: wd, timeout: 120_000 };
    if ((await git.run('git', ['status', '--porcelain'], opts)).trim()) {
      await this.review.commit(agent.id, { message: t.title.split('\n')[0].slice(0, 72) }).catch((e) => {
        if (e.status !== 409) throw e;
      });
    }
    const back = async (note, why) => {
      t.attempts = (t.attempts ?? 0) + 1;
      t.note = why;
      if (t.attempts >= ATTEMPTS) return this.stuck(bt, t, `${why} (${t.attempts} times)`);
      this.backlog.reopen(it.id, { note });
    };
    // A merge commit needs a name; the agent's own when it has one.
    const who = (await git.run('git', ['config', 'user.email'], opts).catch(() => '')) ? [] : ['-c', 'user.name=Agent Manager', '-c', 'user.email=agentmgr@localhost'];
    for (let tries = 0; tries < 3; tries++) {
      const tip = await git.run('git', ['rev-parse', bt.branch], { cwd: bt.source });
      try {
        await git.run('git', [...who, 'merge', '--no-edit', '-m', `Merge ${bt.branch} into ${agent.branch ?? 'the task'}`, tip], opts);
      } catch {
        const files = (await git.run('git', ['diff', '--name-only', '--diff-filter=U'], opts).catch(() => '')).split('\n').filter(Boolean);
        await git.run('git', ['merge', '--abort'], opts).catch(() => {});
        return back(landNote.conflict(bt.branch, files), `conflicts with the shared branch${files.length ? `: ${files.slice(0, 5).join(', ')}` : ''}`);
      }
      if (bt.check) {
        t.note = `running ${bt.check}`;
        this.changed();
        const r = await runCheck(bt.check, wd);
        if (!r.ok) return back(landNote.check(bt.check, r.out.split('\n').slice(-60).join('\n')), `\`${bt.check}\` failed`);
      }
      const head = await git.run('git', ['rev-parse', 'HEAD'], opts);
      if (!(await git.run('git', ['merge-base', '--is-ancestor', tip, head], { cwd: bt.source }).then(() => true, () => false))) continue;
      try {
        // Compare-and-swap: only if the shared branch is still where it was merged from.
        await git.run('git', ['update-ref', '-m', `big task: ${t.id}`, `refs/heads/${bt.branch}`, head, tip], { cwd: bt.source });
      } catch {
        continue; // something else landed: merge again
      }
      const ahead = Number(await git.run('git', ['rev-list', '--count', `${tip}..${head}`], { cwd: bt.source }).catch(() => 0));
      t.status = 'merged';
      t.landed = { sha: head, at: now(), commits: ahead };
      t.note = ahead ? '' : 'no changes';
      if (it.status !== 'done') this.backlog.accept(it.id);
      // Its work is in: its session closes so it doesn't hold a slot (its worktree and branch stay).
      if (this.config.bigTasks?.closeLanded !== false) Promise.resolve(this.manager.stop?.(agent.id)).catch(() => {});
      this.log(`big task "${bt.title}": landed ${t.id} on ${bt.branch}`);
      return;
    }
    t.note = 'the shared branch kept moving; trying again shortly';
  }

  /** Everything in: the integrator, then the check against the request. */
  async integrate(bt) {
    const last = bt.tasks.filter((t) => t.kind === 'integrate').at(-1);
    const lastIndex = last ? bt.tasks.indexOf(last) : -1;
    const sinceLast = bt.tasks.slice(lastIndex + 1).filter((t) => t.kind === 'task' && t.status === 'merged');
    if (!last || sinceLast.length) {
      if (!bt.tasks.some((t) => t.status === 'merged')) {
        bt.status = 'stopped';
        bt.error = 'No task was merged';
        return;
      }
      const t = this.fresh([{ id: `integrate-${bt.round + 1}`, title: 'Integrate and verify the whole', owns: [], provides: '', dependsOn: [] }])[0];
      t.kind = 'integrate';
      bt.tasks.push(t);
      const upstream = bt.tasks.filter((x) => x.kind === 'task' && x.status === 'merged').map((x) => this.facts(x));
      const [it] = this.backlog.add([taskPrompt(bt, t, upstream)], { project: bt.project, base: bt.branch, priority: bt.priority, owner: `${OWNER}:${bt.id}`, skills: bt.skills ?? undefined, mcp: bt.mcp ?? undefined, name: `${slugify(bt.title, 16)}-${t.id}`.slice(0, 40) });
      t.itemId = it.id;
      t.status = 'running';
      t.startedAt = now();
      this.backlog.start(it.id);
      return;
    }
    if (bt.round >= CHECK_ROUNDS) {
      bt.checks.push({ at: now(), round: bt.round + 1, met: null, reason: `Stopped checking after ${CHECK_ROUNDS} extra rounds`, tasks: 0 });
      return this.finish(bt);
    }
    bt.round += 1;
    bt.status = 'checking';
    this.changed();
    const done = bt.tasks.filter((t) => t.status === 'merged').map((t) => {
      const f = this.facts(t);
      return { ...f, delivered: [...f.delivered, ...f.open.map((o) => `still open: ${o}`)] };
    });
    this.busy.delete(bt.id);
    await this.plan(bt, done);
  }

  /** Push the shared branch and open its pull request (you asked for it). */
  async openPr(id, { draft = false } = {}) {
    const bt = this.get(id);
    if (bt.pr) return bt.pr;
    if (!bt.tasks.some((t) => t.status === 'merged')) throw err(409, 'Nothing has been merged on the shared branch yet');
    if (!(await git.hasRemote(bt.source))) throw err(409, 'The repository has no "origin" remote to push to');
    const opts = { cwd: bt.source, timeout: 180_000 };
    await git.run('git', ['push', 'origin', `refs/heads/${bt.branch}:refs/heads/${bt.branch}`], opts);
    const target = String(bt.base.ref).replace(/^origin\//, '');
    const body = bigMarkdown(this.view(bt));
    const url = (await git.run(ghBin(), ['pr', 'create', '--head', bt.branch, '--base', target, '--title', bt.title, '--body', body, ...(draft ? ['--draft'] : [])], opts)).split('\n').filter((l) => /^https?:\/\//.test(l)).at(-1);
    bt.pr = { url: url ?? null, at: now() };
    this.changed();
    return bt.pr;
  }

  view(bt) {
    const counts = {};
    for (const t of bt.tasks) counts[t.status] = (counts[t.status] ?? 0) + 1;
    const leaves = bt.tasks.filter((t) => t.status !== 'split' && t.status !== 'cancelled');
    const tasks = bt.tasks.map((t) => {
      const it = t.itemId && this.backlog.data.items[t.itemId];
      const agent = it?.agentId && this.store.get(it.agentId);
      return { ...t, agentId: agent?.id ?? null, agentName: agent?.name ?? null, itemStatus: it?.status ?? null, cost: agent ? (agent.sessions ?? []).reduce((n, s) => n + (s.cost?.usd ?? 0), 0) || null : null, minutes: t.startedAt ? Math.round(((Date.parse(t.landed?.at ?? '') || Date.now()) - Date.parse(t.startedAt)) / 60_000) : null };
    });
    return { ...bt, tasks, counts, progress: { merged: leaves.filter((t) => t.status === 'merged').length, total: leaves.length } };
  }

  list() {
    return Object.values(this.data)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((bt) => this.view(bt));
  }
}

/** A big task as Markdown: the request, the graph's tasks and where each stands. */
export function bigMarkdown(v) {
  const line = (t) => `- ${t.status === 'merged' ? '[x]' : '[ ]'} **${t.id}** ${t.title.split('\n')[0]}${t.status !== 'merged' ? ` (${t.status})` : ''}${t.dependsOn?.length ? ` · after ${t.dependsOn.join(', ')}` : ''}${t.landed?.sha ? ` · \`${t.landed.sha.slice(0, 7)}\`` : ''}`;
  return [
    `# ${v.title}`,
    '',
    `${v.progress.merged} of ${v.progress.total} tasks merged on \`${v.branch}\` · ${v.status}`,
    '',
    '## Request',
    v.text,
    '',
    '## Tasks',
    ...v.tasks.filter((t) => t.status !== 'split').map(line),
    ...(v.checks.length ? ['', '## Checks against the request', ...v.checks.map((c) => `- Round ${c.round}: ${c.met ? 'met' : c.met === false ? `${c.tasks} more task${c.tasks === 1 ? '' : 's'}` : 'stopped'}${c.reason ? `: ${c.reason}` : ''}`)] : []),
  ].join('\n');
}
