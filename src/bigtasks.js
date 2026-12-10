// Big tasks: one large piece of work, in one repository or across a few, taken on by many agents at
// once and brought together on one shared branch in each. Each big task is
//   planned    - a model breaks the request into a graph of tasks: the repository each changes, what
//                each one owns (files and folders), the interface it provides to the others, and which
//                tasks it needs first. A task marked large is planned again into smaller ones. The
//                graph is checked: no cycles, and two tasks that own the same files never run at once.
//   run        - every task whose dependencies are in starts its own agent, up to the big task's
//                limit, on a branch from its repository's shared branch: the contracts it builds on are
//                already there, with what the upstream agents said they delivered. With other machines
//                allowed, a ready task this computer has no room for runs on a hub machine or as a
//                cloud run instead, from the shared branch pushed to the repository's remote.
//   landed     - a finished task's branch is brought up to date with the shared branch in its own
//                worktree (one made for the purpose when the work came back from elsewhere), its check
//                runs there, and the shared branch moves to it. A conflict or a failed check goes back
//                to the same agent (a cloud run's work goes on here); a task that fails a few times,
//                or whose agent fails, is split into smaller tasks in the same graph.
//   integrated - when every task is in, an integrator agent per repository runs the full checks on
//                the whole, fixes what doesn't fit and says what is still missing; a model checks the
//                result against the request and adds tasks for what is missing, a couple of rounds.
// Nothing leaves this computer until you open its pull requests (one per repository, or a stack of
// small ones made from the order the parts landed in), unless you allowed other machines.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as git from './git.js';
import { expandHome } from './config.js';
import { parseBrief, parseJsonReply } from './brief.js';
import { projectOf, repoCacheDir, slugify } from './manager.js';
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
const MAX_REPOS = 5;
const DEFAULT_HERE = 2; // with other machines allowed: tasks run here at once before the rest go elsewhere
const HUB_WAIT_MS = 3 * 60_000; // a hub item no machine took by then goes back to waiting
const AWAY_MS = 10 * 60_000; // a place that failed to start a task is skipped this long
const STACK_MAX = 5;
const STACK_EVERY_MS = 5 * 60_000;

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
export function tasksFrom(reply, { prefix = '', known = [], max = MAX_TASKS, repos = [] } = {}) {
  // Several repositories: each task names the one it changes (the first when it names none it has).
  const repoNamed = (v) => (repos.length > 1 ? (repos.find((r) => r.toLowerCase() === String(v ?? '').trim().toLowerCase()) ?? repos[0]) : null);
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
      ...(repos.length > 1 ? { repo: repoNamed(t?.repo) } : {}),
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
      if ((a.repo ?? null) !== (b.repo ?? null) || !overlaps(a.owns, b.owns)) continue;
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

/** A big task's repositories, the one it was made in first (a big task from before has one). */
export const reposOf = (bt) => (bt.repos?.length ? bt.repos : [{ project: bt.project, source: bt.source, branch: bt.branch, base: bt.base, check: bt.check }]);
/** The repository a task changes. */
export const repoOf = (bt, t) => reposOf(bt).find((r) => r.project === t?.repo) ?? reposOf(bt)[0];

/** Other machines a big task may use: "cloud", "hub", both (a list, "cloud,hub", or { cloud, hub }), or null. */
export function placesOf(v) {
  const has = (k) => (Array.isArray(v) ? v.includes(k) : typeof v === 'string' ? v.split(',').map((x) => x.trim()).includes(k) : Boolean(v?.[k]));
  const p = { hub: has('hub'), cloud: has('cloud') };
  return p.hub || p.cloud ? p : null;
}

/** More repositories: "web", "web=npm test", or { project, check }. */
export function alsoOf(v) {
  const list = Array.isArray(v) ? v : v ? String(v).split(/[\n;]/) : [];
  return list
    .map((x) => (typeof x === 'object' && x ? { project: String(x.project ?? '').trim(), check: String(x.check ?? '').trim() } : (([p, ...c]) => ({ project: p.trim(), check: c.join('=').trim() }))(String(x).split('='))))
    .filter((x) => x.project);
}

/** Each task's wave: 0 when it waits for nothing, else one more than the latest it waits for. */
function wavesBy(tasks) {
  const by = new Map(tasks.map((t) => [t.id, t]));
  const memo = new Map();
  const wave = (t, seen = new Set()) => {
    if (memo.has(t.id)) return memo.get(t.id);
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    const w = Math.max(-1, ...(t.dependsOn ?? []).map((d) => by.get(d)).filter(Boolean).map((d) => wave(d, seen))) + 1;
    memo.set(t.id, w);
    return w;
  };
  return (t) => (t.kind === 'integrate' ? Infinity : wave(t));
}

/**
 * The parts of a stack, from the tasks merged on one shared branch in the order they landed: a
 * new part where the wave goes up (contracts, then what builds on them, then the integrator), and
 * the closest neighbours joined until there are at most `max`. → [[task, ...], ...]
 */
export function stackParts(landed, all = landed, max = STACK_MAX) {
  const waveOf = wavesBy(all);
  const parts = [];
  for (const t of landed) {
    const last = parts.at(-1);
    if (last && waveOf(last.at(-1)) >= waveOf(t)) last.push(t);
    else parts.push([t]);
  }
  while (parts.length > max) {
    let best = 0;
    for (let i = 1; i < parts.length - 1; i++) if (parts[i].length + parts[i + 1].length < parts[best].length + parts[best + 1].length) best = i;
    parts.splice(best, 2, [...parts[best], ...parts[best + 1]]);
  }
  return parts;
}

// ------------------------------------------------------------ prompts

export function planPrompt({ text, project, files = [], parent = null, done = [], round = 0, repos = [] }) {
  // Several repositories: each one's files, and a "repo" on every task.
  const multi = repos.length > 1;
  const tree = multi ? repos.flatMap((r) => [`<files repo="${r.project}">`, ...r.files, '</files>']) : files.length ? ['<files>', ...files, '</files>'] : [];
  const repoField = multi ? '"repo", ' : '';
  const spans = multi
    ? [
        `- The work spans ${repos.length} repositories: ${repos.map((r) => r.project).join(', ')}. Give every task the one "repo" it changes; its "owns" paths are relative to that`,
        '  repository. A task that needs a change in another repository depends on the task that makes it.',
      ]
    : [];
  if (round) {
    return [
      'You check a big task that AI coding agents did together on one shared branch. Decide from what each task delivered and from',
      "the integrator's report whether the request is met. If not, list only the tasks still needed, in the same form as before",
      '(at most 6; ids new; dependsOn only among them). Do not repeat work already delivered.',
      ...spans,
      `Reply with JSON only: {"met": true | false, "reason": "<one line>", "tasks": [{"id", ${repoField}"title", "owns", "provides", "dependsOn"}]}`,
      '',
      `<request project="${multi ? repos.map((r) => r.project).join(', ') : project}">`,
      text,
      '</request>',
      ...tree,
      '<done>',
      ...done.map((d) => `- ${multi && d.repo ? `[${d.repo}] ` : ''}${d.title.split('\n')[0]}\n  outcome: ${d.outcome ?? 'unknown'}${d.delivered.length ? `\n  delivered: ${d.delivered.join('; ')}` : ''}`),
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
    ...(parent ? [] : spans),
    `Reply with JSON only: {"tasks": [{"id": "<short id>", ${multi && !parent ? '"repo": "<repository>", ' : ''}"title": "<the request>", "owns": ["<path>"], "provides": "<interface, or empty>", "dependsOn": ["<id>"], "large": false}], "note": "<one line, or empty>"}`,
    '',
    `<request project="${multi ? repos.map((r) => r.project).join(', ') : project}">`,
    text,
    '</request>',
    ...(parent
      ? [
          '<task-to-split>',
          parent.title,
          multi && parent.repo ? `repository: ${parent.repo} (every smaller task stays in it)` : '',
          parent.owns?.length ? `owns: ${parent.owns.join(', ')}` : '',
          parent.provides ? `provides: ${parent.provides}` : '',
          parent.why ? `why it is split: ${parent.why}` : '',
          '</task-to-split>',
        ].filter(Boolean)
      : []),
    ...tree,
  ].join('\n');
}

/**
 * What the agent on one task is asked to do. `cloud`: it runs on GitHub Actions, where the work is
 * committed and brought back for it.
 */
export function taskPrompt(bt, t, upstream = [], { cloud = false } = {}) {
  const short = bt.title.length > 60 ? `${bt.title.slice(0, 57)}…` : bt.title;
  const head = `[Big task: ${short}] ${t.title.split('\n')[0]}`.slice(0, 200);
  const all = reposOf(bt);
  const r = repoOf(bt, t);
  const others = all.filter((x) => x !== r);
  // Several repositories: where this part is, and where to read the parts in the others.
  const repos = others.length
    ? [
        `This part is in the ${r.project} repository. The big task also changes ${others.map((o) => `${o.project} (shared branch ${o.branch}${cloud ? '' : `, in ${o.source}`})`).join(', ')}.`,
        cloud ? 'Change only this repository.' : `Read what was merged there with \`git -C <folder> show <branch>:<path>\`, and change only this repository.`,
      ]
    : [];
  const at = (u) => (others.length && u.repo ? `[${u.repo}] ` : '');
  const commit = cloud
    ? 'Leave your work in the repository when it is done and verified: it is committed and merged into the shared branch for you.'
    : 'Commit your work on your branch when it is done and verified. Do not push or open a pull request: it is merged into the shared branch for you.';
  if (t.kind === 'integrate') {
    const check = r.check ?? bt.check;
    return [
      `[Big task: ${short}] Integrate and verify the whole${others.length ? ` in ${r.project}` : ''}`,
      '',
      `Many agents each did a part of the request below, and their work is merged on the shared branch \`${r.branch}\`, where your branch starts.`,
      ...repos,
      'Your job is the whole, not a part:',
      `1. Run the full build and test suite${check ? ` (at least: \`${check}\`)` : ''}, and fix whatever fails, including where the parts don't fit together.`,
      `2. Check the result against the request, item by item${others.length ? ', for what belongs in this repository' : ''}. Fix small gaps yourself.`,
      '3. In your brief, list what you fixed under delivered, and anything still missing that is too big for you as an open item.',
      'Commit your work on your branch. Do not push or open a pull request: it is merged into the shared branch for you.',
      '',
      '<request>',
      bt.text,
      '</request>',
      upstream.length ? '<parts-delivered>' : '',
      ...upstream.map((u) => `- ${at(u)}${u.title.split('\n')[0]}${u.delivered.length ? `: ${u.delivered.join('; ')}` : ''}`),
      upstream.length ? '</parts-delivered>' : '',
    ].filter((l) => l !== '').join('\n');
  }
  return [
    head,
    '',
    t.title,
    '',
    `This is one part of a larger request that several agents are doing at once; each part is merged into the shared branch \`${r.branch}\`, where your branch starts.`,
    ...repos,
    t.owns.length ? `You own: ${t.owns.join(', ')}. Change other files only when you must, and say which in your brief: other agents own them.` : '',
    t.provides ? `Others build on what you provide, so keep to it exactly: ${t.provides}` : '',
    upstream.length ? 'Already merged on the shared branch, from the parts you build on:' : '',
    ...upstream.map((u) => `- ${at(u)}${u.title.split('\n')[0]}${u.provides ? `\n  provides: ${u.provides}` : ''}${u.delivered.length ? `\n  delivered: ${u.delivered.join('; ')}` : ''}`),
    commit,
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
  /**
   * cloud: cloud runs (cloud.js); hub(method, route, body): the hub's API as its admin; machine():
   * this machine's id on the hub. Without them, a big task can't use that place.
   */
  constructor({ manager, store, backlog, review, config = {}, cloud = null, hub = null, machine = () => null, gh = null, log = (m) => console.log(`[agentmgr] ${m}`) }) {
    super();
    Object.assign(this, { manager, store, backlog, review, config, cloud, hub, machine, log });
    this.gh = gh ?? ((args, opts) => git.run(ghBin(), args, opts));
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

  /**
   * New big task: makes its shared branch (in each repository), then plans it (and starts it,
   * unless `review`). `also`: more repositories ("web" or "web=npm test" each); `elsewhere`: other
   * machines it may use ("cloud", "hub"), with at most `here` of its tasks on this computer at once.
   */
  async create({ text, project, parallel = DEFAULT_PARALLEL, check = '', review = false, priority = 2, skills, mcp, also, elsewhere, here } = {}) {
    text = String(text ?? '').trim();
    if (!text) throw err(400, 'Say what the big task is');
    const entry = this.manager.resolveProject(project);
    if (!entry) throw err(400, project ? `Unknown project: ${project}` : 'Pick a project');
    const n = Number(parallel);
    if (!(Number.isInteger(n) && n >= 1 && n <= MAX_PARALLEL)) throw err(400, `parallel must be 1-${MAX_PARALLEL}`);
    const extra = alsoOf(also).map((x) => {
      const e = this.manager.resolveProject(x.project);
      if (!e) throw err(400, `Unknown project: ${x.project}`);
      return { entry: e, check: x.check.slice(0, 500) || null };
    });
    const entries = [{ entry, check: String(check ?? '').trim().slice(0, 500) || null }, ...extra];
    if (entries.length > MAX_REPOS) throw err(400, `At most ${MAX_REPOS} repositories in one big task`);
    if (new Set(entries.map((x) => x.entry.shortcut)).size < entries.length) throw err(400, 'The same project is named twice');
    const places = placesOf(elsewhere);
    const h = here == null || here === '' ? Math.min(DEFAULT_HERE, n) : Number(here);
    if (places && !(Number.isInteger(h) && h >= 0 && h <= n)) throw err(400, `here must be 0-${n}`);
    if (places?.cloud && !this.cloud) throw err(400, 'Cloud runs are not available here');
    if (places?.hub && !this.hub) throw err(400, 'No hub to send parts to');
    // Skills and MCP servers every task's agent gets (attach.js): checked now.
    if (skills || mcp) readAttach({ skills, mcp }, this.config.engine ?? 'claude');
    const repos = [];
    for (const x of entries) {
      const source = await this.sourceOf(x.entry);
      if (repos.some((r) => r.source === source)) throw err(400, `${x.entry.shortcut} is the same repository as another project named`);
      // Other machines start from the shared branch on the repository's remote.
      if (places && !(await git.hasRemote(source))) throw err(400, `Other machines need ${x.entry.shortcut}'s "origin" remote to start from the shared branch`);
      repos.push({ project: x.entry.shortcut, source, check: x.check, base: await git.resolveBase(source, x.entry.base ?? undefined) });
    }
    const id = crypto.randomBytes(3).toString('hex');
    const title = text.split('\n')[0].slice(0, 120);
    const branch = `big/${slugify(title, 30) || 'task'}-${id}`;
    const made = [];
    try {
      for (const r of repos) {
        await git.run('git', ['branch', branch, r.base.sha], { cwd: r.source });
        made.push(r);
      }
    } catch (e) {
      for (const r of made) await git.run('git', ['branch', '-D', branch], { cwd: r.source }).catch(() => {});
      throw e;
    }
    const first = repos[0];
    const bt = {
      id,
      text,
      title,
      project: first.project,
      source: first.source,
      branch,
      base: { ref: first.base.ref, sha: first.base.sha },
      repos: repos.map((r) => ({ project: r.project, source: r.source, branch, base: { ref: r.base.ref, sha: r.base.sha }, check: r.check })),
      parallel: n,
      check: first.check,
      elsewhere: places,
      here: places ? h : null,
      away: {},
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
      prs: [],
      createdAt: now(),
      doneAt: null,
      error: null,
    };
    this.data[id] = bt;
    this.changed();
    this.plan(bt).catch(() => {});
    return this.view(bt);
  }

  /** A repository's files at its shared branch, folded to folders past the first few hundred. */
  async filesOf(bt, r = reposOf(bt)[0]) {
    const all = (await git.run('git', ['ls-tree', '-r', '--name-only', r.branch], { cwd: r.source, timeout: 30_000 }).catch(() => '')).split('\n').filter(Boolean);
    const cap = reposOf(bt).length > 1 ? 150 : 300;
    if (all.length <= cap) return all;
    const dirs = new Map();
    for (const f of all) {
      const d = f.split('/').slice(0, 2).join('/');
      dirs.set(d, (dirs.get(d) ?? 0) + 1);
    }
    return [...dirs].slice(0, cap).map(([d, c]) => (c > 1 ? `${d}/ (${c} files)` : d));
  }

  /** What the planner reads: one repository's files, or each one's. */
  async treeOf(bt) {
    const all = reposOf(bt);
    if (all.length < 2) return { files: await this.filesOf(bt), repos: [] };
    return { files: [], repos: await Promise.all(all.map(async (r) => ({ project: r.project, files: await this.filesOf(bt, r) }))) };
  }

  async ask(prompt) {
    return parseJsonReply(await this.manager.oneShot(null, prompt, this.manager.writerFor({})));
  }

  /** Round 0: the graph, with large tasks planned again; later rounds: what is still missing. */
  async plan(bt, done = []) {
    this.busy.add(bt.id);
    const names = reposOf(bt).map((r) => r.project);
    try {
      const tree = await this.treeOf(bt);
      if (bt.round) {
        const reply = await this.ask(planPrompt({ text: bt.text, project: bt.project, ...tree, done, round: bt.round }));
        const tasks = reply?.met ? [] : tasksFrom(reply, { prefix: `r${bt.round}-`, known: bt.tasks.map((t) => t.id), max: 6, repos: names });
        bt.checks.push({ at: now(), round: bt.round, met: Boolean(reply?.met) || !tasks.length, reason: String(reply?.reason ?? '').slice(0, 300), tasks: tasks.length });
        if (!tasks.length) return this.finish(bt);
        this.add(bt, tasks);
        bt.status = 'running';
        return this.changed();
      }
      const reply = await this.ask(planPrompt({ text: bt.text, project: bt.project, ...tree }));
      const tasks = tasksFrom(reply, { repos: names });
      if (!tasks.length) throw new Error(`no tasks${reply?.note ? `: ${reply.note}` : ''}`);
      bt.tasks = [];
      this.add(bt, tasks);
      // Hierarchy: a large task is planned again into smaller ones, one level down.
      for (const t of bt.tasks.filter((x) => x.large && x.status === 'waiting')) {
        const subs = await this.splitPlan(bt, t, tree).catch((e) => (this.log(`big task "${bt.title}": couldn't split "${t.id}": ${e.message}`), []));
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

  /** A task planned again as smaller ones, in its own repository. */
  async splitPlan(bt, t, tree) {
    const reply = await this.ask(planPrompt({ text: bt.text, project: bt.project, ...(tree ?? (await this.treeOf(bt))), parent: t }));
    return tasksFrom(reply, { prefix: `${t.id}.`, known: bt.tasks.map((x) => x.id), max: MAX_SUB }).map((s) => ({ ...s, large: false, ...(t.repo ? { repo: t.repo } : {}) }));
  }

  fresh(tasks) {
    return tasks.map((t) => ({ kind: 'task', parent: null, depth: 0, ...t, status: 'waiting', itemId: null, place: null, attempts: 0, landed: null, note: '', startedAt: null }));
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

  /** Stop: no new agents; those working go on as ordinary backlog items (or where they run). */
  stop(id) {
    const bt = this.get(id);
    for (const t of bt.tasks) if (t.status === 'waiting') t.status = 'cancelled';
    bt.status = 'stopped';
    this.changed();
    return this.view(bt);
  }

  async remove(id) {
    const bt = this.get(id);
    if (!['done', 'stopped', 'error', 'review'].includes(bt.status)) throw err(409, 'Stop the big task first');
    // What parts done elsewhere left here: their fetched work and the branches an agent here went on from.
    for (const r of reposOf(bt)) {
      const refs = String(await git.run('git', ['for-each-ref', '--format=%(refname)', `refs/agentmgr/big/${bt.id}`, `refs/heads/big-part/${bt.id}-*`], { cwd: r.source }).catch(() => ''));
      for (const ref of refs.split('\n').filter(Boolean)) await git.run('git', ['update-ref', '-d', ref], { cwd: r.source }).catch(() => {});
    }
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
    if (t.place?.kind === 'hub') await this.hub('POST', `/backlog/${encodeURIComponent(t.place.itemId)}/cancel`, {}).catch(() => {});
    replaceTask(bt.tasks, t.id, this.fresh(subs));
    t.note = `Split: ${why}`;
    serialize(bt.tasks.filter((x) => x.status === 'waiting'));
    this.changed();
    this.schedule();
    return this.view(bt);
  }

  /** Try a failed task again with the same agent (here), or afresh. */
  retry(id, taskId) {
    const bt = this.get(id);
    const t = bt.tasks.find((x) => x.id === taskId);
    if (!t || t.status !== 'failed') throw err(409, 'Only a failed task can be tried again');
    const it = t.itemId && this.backlog.data.items[t.itemId];
    t.attempts = 0;
    t.note = '';
    if (!t.place && it && ['review', 'blocked'].includes(it.status)) {
      if (it.status === 'blocked') this.backlog.start(it.id);
      t.status = 'running';
    } else {
      t.status = 'waiting';
      t.itemId = null;
      t.place = null;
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
      if (this.busy.has(bt.id)) continue;
      const stacked = (bt.prs ?? []).some((p) => p.parts?.some((x) => !x.moved && !x.merged && !x.closed)) && Date.now() - Date.parse(bt.stackAt ?? 0) > STACK_EVERY_MS;
      if (bt.status !== 'running' && !stacked) continue;
      this.busy.add(bt.id);
      steps.push(
        (bt.status === 'running' ? this.step(bt) : Promise.resolve())
          .then(() => (stacked ? this.followStacks(bt) : null))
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
    await this.launchReady(bt);
    this.fleet = null; // the hub's view, read at most once a step
    for (const t of bt.tasks.filter((x) => x.status === 'running')) {
      if (t.place) {
        await this.followElsewhere(bt, t);
        continue;
      }
      const it = this.backlog.data.items[t.itemId];
      if (!it || it.status === 'cancelled') {
        t.status = 'cancelled';
        t.note = 'Its backlog item was cancelled';
      } else if (it.status === 'blocked') await this.stuck(bt, t, 'its agent could not start or failed');
      else if (it.status === 'review') await this.land(bt, t, it);
      else if (it.status === 'done' && !t.landed) await this.land(bt, t, it);
    }
    await this.launchReady(bt);
    const open = bt.tasks.some((t) => ['waiting', 'running'].includes(t.status));
    const failed = bt.tasks.filter((t) => t.status === 'failed');
    if (!open && !failed.length) await this.integrate(bt);
    this.changed();
  }

  /** What an upstream task delivered, from its agent's brief (or its cloud run's). */
  facts(t) {
    const it = t.itemId && this.backlog.data.items[t.itemId];
    const agent = it?.agentId && this.store.get(it.agentId);
    const r = agent?.brief?.results ?? t.brief ?? null;
    return { title: t.title, repo: t.repo ?? null, provides: t.provides, outcome: r?.outcome ?? (agent?.brief?.status === 'done' ? 'done' : null), delivered: (r?.delivered ?? []).slice(0, 8).map(String), open: (r?.open ?? r?.missing ?? []).slice(0, 8).map(String) };
  }

  upstreamOf(bt, t) {
    return [...needs(bt.tasks, t.id)].map((id) => bt.tasks.find((x) => x.id === id)).filter((x) => x?.status === 'merged').map((x) => this.facts(x));
  }

  /**
   * Start ready tasks up to the big task's limit. With other machines allowed, at most `here` of
   * them run on this computer at once; the rest go to a hub machine or a cloud run, and wait for
   * room here when neither can take them.
   */
  async launchReady(bt) {
    if (held() || bt.status !== 'running') return;
    const running = bt.tasks.filter((x) => x.status === 'running').length;
    const ready = readyTasks(bt.tasks).slice(0, Math.max(0, bt.parallel - running));
    let started = 0;
    for (const t of ready) {
      const hereNow = bt.tasks.filter((x) => x.status === 'running' && !x.place).length;
      if (!bt.elsewhere || hereNow < (bt.here ?? bt.parallel)) this.launch(bt, t);
      else if (!(await this.launchElsewhere(bt, t))) break;
      started++;
    }
    if (started) this.changed();
  }

  /** One task's agent here, from its repository's shared branch (or `base`), told `extra` too. */
  launch(bt, t, { base, extra = '' } = {}) {
    const r = repoOf(bt, t);
    const prompt = taskPrompt(bt, t, t.kind === 'integrate' ? bt.tasks.filter((x) => x.kind === 'task' && x.status === 'merged').map((x) => this.facts(x)) : this.upstreamOf(bt, t));
    const [it] = this.backlog.add([extra ? `${prompt}\n\n${extra}` : prompt], { project: r.project, base: base ?? r.branch, priority: bt.priority, owner: `${OWNER}:${bt.id}`, skills: bt.skills ?? undefined, mcp: bt.mcp ?? undefined, name: `${slugify(bt.title, 16)}-${t.id}`.slice(0, 40) });
    t.itemId = it.id;
    t.place = null;
    t.status = 'running';
    t.startedAt = now();
    // A note on why it came back here stays as where it came from.
    t.note = /it waits for room here$/.test(t.note ?? '') ? t.note.replace(/it waits for room here$/, 'it went on here') : '';
    try {
      this.backlog.start(it.id);
    } catch (e) {
      t.status = 'failed';
      t.note = `Couldn't start its agent: ${e.message}`;
      this.backlog.cancel(it.id);
    }
  }

  // ------------------------------------------------------------ other machines

  /** The shared branch on the repository's remote, where other machines start from. */
  async pushShared(r) {
    await git.run('git', ['push', '-q', 'origin', `refs/heads/${r.branch}:refs/heads/${r.branch}`], { cwd: r.source, timeout: 180_000 });
  }

  /** The branch a part done elsewhere comes back on. */
  partBranch(bt, t, run = null) {
    return run ? `agentmgr/cloud-${run}` : `agentmgr/big-${bt.id}-${slugify(t.id, 30)}`;
  }

  /** A hub machine first (your own, no minutes used), then a cloud run; false when neither took it. */
  async launchElsewhere(bt, t) {
    const r = repoOf(bt, t);
    bt.away ??= {};
    for (const kind of ['hub', 'cloud']) {
      if (!bt.elsewhere?.[kind] || (bt.away[kind]?.until ?? 0) > Date.now()) continue;
      try {
        await this.pushShared(r);
        if (kind === 'hub') await this.startOnHub(bt, t, r);
        else await this.startInCloud(bt, t, r);
        t.status = 'running';
        t.startedAt = now();
        t.itemId = null;
        t.note = '';
        delete bt.away[kind];
        this.log(`big task "${bt.title}": ${t.id} started ${kind === 'hub' ? 'on the hub' : 'in the cloud'}`);
        return true;
      } catch (e) {
        bt.away[kind] = { until: Date.now() + AWAY_MS, why: String(e.message).split('\n')[0].slice(0, 200) };
        this.log(`big task "${bt.title}": couldn't start ${t.id} ${kind === 'hub' ? 'on the hub' : 'in the cloud'}: ${bt.away[kind].why}`);
      }
    }
    return false;
  }

  async startInCloud(bt, t, r) {
    const entry = this.manager.resolveProject(r.project);
    const prompt = taskPrompt(bt, t, this.upstreamOf(bt, t), { cloud: true });
    const run = await this.cloud.start(null, prompt.slice(0, 19_500), { base: r.branch, entry, pr: false });
    t.place = { kind: 'cloud', runId: run.id, at: now() };
  }

  async startOnHub(bt, t, r) {
    // The project as the hub knows it: by its repository, or (a folder added by name) by its name, as the hub matches them.
    const url = await git.run('git', ['remote', 'get-url', 'origin'], { cwd: r.source });
    const key = projectOf({ repo: url }).key;
    const name = String(this.manager.resolveProject(r.project)?.name ?? '').toLowerCase();
    const known = (await this.hub('GET', '/fleet')).backlog?.projects ?? [];
    const ref = (known.find((p) => p.ref === key) ?? known.find((p) => name && p.name?.toLowerCase() === name))?.ref ?? key;
    const me = this.machine();
    const [item] = await this.hub('POST', '/backlog', { items: [taskPrompt(bt, t, this.upstreamOf(bt, t))], project: ref, priority: bt.priority, base: r.branch, avoid: me ? [me] : [], part: true });
    if (!item?.id) throw new Error('the hub did not queue it');
    t.place = { kind: 'hub', itemId: item.id, at: now(), machine: null };
  }

  /** A task that couldn't go on where it was: back to waiting, that place skipped for a while. */
  backHere(bt, t, why) {
    bt.away ??= {};
    if (t.place?.kind) bt.away[t.place.kind] = { until: Date.now() + AWAY_MS, why };
    t.place = null;
    t.itemId = null;
    t.status = 'waiting';
    t.note = `${why}; it waits for room here`;
  }

  /** A task running on another machine: follow it, and land it when its work is back. */
  async followElsewhere(bt, t) {
    const p = t.place;
    if (p.kind === 'cloud') {
      const run = this.cloud?.data.runs.find((x) => x.id === p.runId);
      if (!run) return this.backHere(bt, t, 'its cloud run is gone');
      if (!['completed', 'failed', 'cancelled'].includes(run.status)) return;
      t.brief = run.brief ? (parseBrief(run.brief).results ?? null) : null;
      if (run.status !== 'completed') return this.backHere(bt, t, `its cloud run ${run.status}`);
      if (/^No changes/.test(run.result ?? '')) return this.landed(bt, t, null, { note: 'no changes' });
      return this.landFrom(bt, t, this.partBranch(bt, t, run.id), {
        back: (note) => this.continueHere(bt, t, note, 'A cloud agent on GitHub Actions did this part; its work is already on your branch.'),
        done: () => this.dropBranch(repoOf(bt, t), this.partBranch(bt, t, run.id)),
      });
    }
    if (p.kind === 'hub') {
      this.fleet ??= await this.hub('GET', '/fleet').catch((e) => ({ error: e.message }));
      if (this.fleet.error) return; // the hub is out of reach: try again next step
      const it = (this.fleet.backlog?.items ?? []).find((x) => x.id === p.itemId);
      if (!it) return this.backHere(bt, t, 'its hub item is gone');
      p.machine = it.runnerName ?? p.machine;
      if (it.status === 'queued') {
        if (Date.now() - Date.parse(p.at) < HUB_WAIT_MS) return;
        await this.hub('POST', `/backlog/${encodeURIComponent(it.id)}/cancel`, {}).catch(() => {});
        return this.backHere(bt, t, `no hub machine took it${it.waiting ? ` (${it.waiting})` : ''}`);
      }
      if (it.status === 'cancelled' || it.status === 'blocked' || it.stalled) {
        if (it.status !== 'cancelled') await this.hub('POST', `/backlog/${encodeURIComponent(it.id)}/cancel`, {}).catch(() => {});
        return this.backHere(bt, t, `its agent on ${it.runnerName ?? 'the hub'} ${it.stalled ? 'went offline' : it.status === 'blocked' ? 'failed' : 'was cancelled'}`);
      }
      if (it.status !== 'review' && it.status !== 'done') return;
      const branch = this.partBranch(bt, t);
      try {
        await this.hub('POST', `/runners/${encodeURIComponent(it.runnerId)}/actions`, { action: 'push', args: { agent: it.agentId, branch, message: t.title.split('\n')[0].slice(0, 72) } });
      } catch (e) {
        // Not left open there while it goes on here.
        await this.hub('POST', `/backlog/${encodeURIComponent(it.id)}/cancel`, {}).catch(() => {});
        return this.backHere(bt, t, `its work couldn't be pushed from ${it.runnerName}: ${e.message.split('\n')[0]}`);
      }
      return this.landFrom(bt, t, branch, {
        back: async (note, why) => {
          t.attempts = (t.attempts ?? 0) + 1;
          t.note = why;
          if (t.attempts >= ATTEMPTS) return this.stuck(bt, t, `${why} (${t.attempts} times)`);
          await this.hub('POST', `/backlog/${encodeURIComponent(it.id)}/reopen`, { note });
        },
        done: async () => {
          await this.hub('POST', `/backlog/${encodeURIComponent(it.id)}/accept`, {}).catch(() => {});
          await this.dropBranch(repoOf(bt, t), branch);
        },
      });
    }
  }

  async dropBranch(r, branch) {
    await git.run('git', ['push', '-q', 'origin', '--delete', branch], { cwd: r.source, timeout: 60_000 }).catch(() => {});
  }

  /** Land the work on `branch` of the repository's remote, in a worktree made for it. */
  async landFrom(bt, t, branch, { back, done }) {
    const r = repoOf(bt, t);
    const ref = `refs/agentmgr/big/${bt.id}/${slugify(t.id, 30)}`;
    try {
      await git.run('git', ['fetch', '-q', 'origin', `+refs/heads/${branch}:${ref}`], { cwd: r.source, timeout: 180_000 });
    } catch (e) {
      return this.backHere(bt, t, `its work couldn't be fetched (${branch}): ${e.message.split('\n')[0]}`);
    }
    const wd = fs.mkdtempSync(path.join(os.tmpdir(), `agentmgr-big-${bt.id}-`));
    fs.rmSync(wd, { recursive: true, force: true });
    try {
      await git.run('git', ['worktree', 'add', '-q', '--detach', wd, ref], { cwd: r.source, timeout: 120_000 });
      t.landing = { ref };
      const res = await this.mergeIn(bt, t, wd);
      if (res.landed) {
        this.landed(bt, t, res);
        await done?.();
      } else if (res.note) await back(res.note, res.why);
      else t.note = res.why;
    } finally {
      await git.run('git', ['worktree', 'remove', '--force', wd], { cwd: r.source }).catch(() => fs.rmSync(wd, { recursive: true, force: true }));
    }
  }

  /** A part from elsewhere that needs more work: an agent here goes on from its work, told why. */
  async continueHere(bt, t, note, what) {
    const r = repoOf(bt, t);
    t.attempts = (t.attempts ?? 0) + 1;
    if (t.attempts >= ATTEMPTS) return this.stuck(bt, t, `${note.split('\n')[0].slice(0, 120)} (${t.attempts} times)`);
    const branch = `big-part/${bt.id}-${slugify(t.id, 30)}`;
    await git.run('git', ['branch', '-f', branch, t.landing.ref], { cwd: r.source });
    this.launch(bt, t, { base: branch, extra: `${what}\n\n${note}` });
    t.note = 'goes on here after its work from elsewhere needed more';
  }

  // ------------------------------------------------------------ landing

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
   * The shared branch merged into the work in `wd`, the check run there, and the shared branch
   * moved to it (only if nothing landed meanwhile). → { landed, sha, commits } | { note, why }
   * (back to the agent) | { why } (try again shortly).
   */
  async mergeIn(bt, t, wd) {
    const r = repoOf(bt, t);
    const check = r.check ?? (r === reposOf(bt)[0] ? bt.check : null);
    const opts = { cwd: wd, timeout: 120_000 };
    // A merge commit needs a name; the agent's own when it has one.
    const who = (await git.run('git', ['config', 'user.email'], opts).catch(() => '')) ? [] : ['-c', 'user.name=Agent Manager', '-c', 'user.email=agentmgr@localhost'];
    const here = (await git.run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], opts).catch(() => 'HEAD')) || 'HEAD';
    for (let tries = 0; tries < 3; tries++) {
      const tip = await git.run('git', ['rev-parse', r.branch], { cwd: r.source });
      try {
        await git.run('git', [...who, 'merge', '--no-edit', '-m', `Merge ${r.branch} into ${here === 'HEAD' ? `the work on ${t.id}` : here}`, tip], opts);
      } catch {
        const files = (await git.run('git', ['diff', '--name-only', '--diff-filter=U'], opts).catch(() => '')).split('\n').filter(Boolean);
        await git.run('git', ['merge', '--abort'], opts).catch(() => {});
        return { note: landNote.conflict(r.branch, files), why: `conflicts with the shared branch${files.length ? `: ${files.slice(0, 5).join(', ')}` : ''}` };
      }
      if (check) {
        t.note = `running ${check}`;
        this.changed();
        const res = await runCheck(check, wd);
        if (!res.ok) return { note: landNote.check(check, res.out.split('\n').slice(-60).join('\n')), why: `\`${check}\` failed` };
      }
      const head = await git.run('git', ['rev-parse', 'HEAD'], opts);
      if (!(await git.run('git', ['merge-base', '--is-ancestor', tip, head], { cwd: r.source }).then(() => true, () => false))) continue;
      try {
        // Compare-and-swap: only if the shared branch is still where it was merged from.
        await git.run('git', ['update-ref', '-m', `big task: ${t.id}`, `refs/heads/${r.branch}`, head, tip], { cwd: r.source });
      } catch {
        continue; // something else landed: merge again
      }
      const commits = Number(await git.run('git', ['rev-list', '--count', `${tip}..${head}`], { cwd: r.source }).catch(() => 0));
      return { landed: true, sha: head, commits };
    }
    return { why: 'the shared branch kept moving; trying again shortly' };
  }

  landed(bt, t, res, { note } = {}) {
    t.status = 'merged';
    t.landed = { sha: res?.sha ?? null, at: now(), commits: res?.commits ?? 0 };
    t.note = note ?? (res?.commits ? '' : 'no changes');
    this.log(`big task "${bt.title}": landed ${t.id} on ${repoOf(bt, t).branch}${t.place ? ` (from ${t.place.kind === 'hub' ? t.place.machine ?? 'the hub' : 'the cloud'})` : ''}`);
  }

  /** Land a finished task done here: its work committed, then merged in its own worktree. */
  async land(bt, t, it) {
    const agent = it.agentId && this.store.get(it.agentId);
    const wd = agent?.workdir;
    if (!wd || !fs.existsSync(wd)) return this.stuck(bt, t, 'its worktree is gone');
    if ((await git.run('git', ['status', '--porcelain'], { cwd: wd, timeout: 120_000 })).trim()) {
      await this.review.commit(agent.id, { message: t.title.split('\n')[0].slice(0, 72) }).catch((e) => {
        if (e.status !== 409) throw e;
      });
    }
    const res = await this.mergeIn(bt, t, wd);
    if (res.landed) {
      this.landed(bt, t, res);
      if (it.status !== 'done') this.backlog.accept(it.id);
      // Its work is in: its session closes so it doesn't hold a slot (its worktree and branch stay).
      if (this.config.bigTasks?.closeLanded !== false) Promise.resolve(this.manager.stop?.(agent.id)).catch(() => {});
      return;
    }
    if (!res.note) {
      t.note = res.why;
      return;
    }
    t.attempts = (t.attempts ?? 0) + 1;
    t.note = res.why;
    if (t.attempts >= ATTEMPTS) return this.stuck(bt, t, `${res.why} (${t.attempts} times)`);
    this.backlog.reopen(it.id, { note: res.note });
  }

  /** Everything in: an integrator per repository with work in it, then the check against the request. */
  async integrate(bt) {
    const last = bt.tasks.filter((t) => t.kind === 'integrate').at(-1);
    const lastIndex = last ? bt.tasks.indexOf(last) : -1;
    const sinceLast = bt.tasks.slice(lastIndex + 1).filter((t) => t.kind === 'task' && t.status === 'merged');
    if (!last || sinceLast.length) {
      const merged = bt.tasks.filter((t) => t.kind === 'task' && t.status === 'merged');
      if (!merged.length) {
        bt.status = 'stopped';
        bt.error = 'No task was merged';
        return;
      }
      const multi = reposOf(bt).length > 1;
      const touched = reposOf(bt).filter((r) => merged.some((t) => repoOf(bt, t) === r));
      for (const r of touched) {
        const [t] = this.fresh([{ id: multi ? `integrate-${bt.round + 1}-${slugify(r.project, 16)}` : `integrate-${bt.round + 1}`, title: `Integrate and verify the whole${multi ? ` in ${r.project}` : ''}`, owns: [], provides: '', dependsOn: [], ...(multi ? { repo: r.project } : {}) }]);
        t.kind = 'integrate';
        bt.tasks.push(t);
        this.launch(bt, t);
      }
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

  // ------------------------------------------------------------ pull requests

  /**
   * Push each repository's shared branch and open its pull request (you asked for it); with
   * `stack`, as a stack of small ones from the order the parts landed in, each on the one below.
   * Pull requests in several repositories link to each other.
   */
  async openPr(id, { draft = false, stack = false } = {}) {
    const bt = this.get(id);
    bt.prs ??= bt.pr ? [{ project: bt.project, ...bt.pr }] : [];
    const merged = bt.tasks.filter((t) => t.status === 'merged');
    if (!merged.length) throw err(409, 'Nothing has been merged on the shared branch yet');
    const todo = reposOf(bt).filter((r) => merged.some((t) => repoOf(bt, t) === r) && !bt.prs.some((p) => p.project === r.project));
    if (!todo.length) return bt.prs.length > 1 ? { url: bt.prs[0].url, prs: bt.prs } : bt.pr;
    for (const r of todo) if (!(await git.hasRemote(r.source))) throw err(409, `${reposOf(bt).length > 1 ? `${r.project}: the` : 'The'} repository has no "origin" remote to push to`);
    for (const r of todo) {
      const opened = stack ? await this.openStack(bt, r, { draft }) : null;
      if (opened) bt.prs.push(opened);
      else {
        const opts = { cwd: r.source, timeout: 180_000 };
        await git.run('git', ['push', 'origin', `refs/heads/${r.branch}:refs/heads/${r.branch}`], opts);
        const url = (await this.gh(['pr', 'create', '--head', r.branch, '--base', String(r.base.ref).replace(/^origin\//, ''), '--title', bt.title, '--body', bigMarkdown(this.view(bt), { repo: r.project }), ...(draft ? ['--draft'] : [])], opts)).split('\n').filter((l) => /^https?:\/\//.test(l)).at(-1);
        bt.prs.push({ project: r.project, url: url ?? null, at: now() });
      }
      bt.pr = bt.prs[0];
      this.changed();
    }
    // Several repositories: each description lists the others' pull requests.
    if (bt.prs.length > 1) {
      for (const p of bt.prs) {
        for (const u of p.parts?.length ? p.parts.map((x) => x.url) : [p.url]) {
          if (!u) continue;
          const r = reposOf(bt).find((x) => x.project === p.project);
          const body = p.parts?.length ? null : bigMarkdown(this.view(bt), { repo: p.project });
          if (body) await this.gh(['pr', 'edit', u, '--body', body], { cwd: r.source }).catch(() => {});
          else await this.gh(['pr', 'comment', u, '--body', `Goes with: ${bt.prs.filter((x) => x !== p).map((x) => `${x.project} ${x.url}`).join(', ')}`], { cwd: r.source }).catch(() => {});
        }
      }
    }
    return bt.prs.length > 1 ? { url: bt.prs[0].url, prs: bt.prs } : bt.pr;
  }

  /**
   * One repository's shared branch as a stack: a part per wave of landings (at most 5), each a
   * branch at the commit where its last task landed, opened on the part below. Null when the
   * landings don't make at least two parts (one pull request then).
   */
  async openStack(bt, r, { draft = false } = {}) {
    const opts = { cwd: r.source, timeout: 180_000 };
    const landed = bt.tasks.filter((t) => t.status === 'merged' && t.landed?.sha && repoOf(bt, t) === r).sort((a, b) => a.landed.at.localeCompare(b.landed.at));
    const tip = await git.run('git', ['rev-parse', r.branch], opts);
    // Each landing sits on the one before; the last is the branch's tip.
    const chain = [];
    for (const t of landed) {
      const prev = chain.at(-1)?.landed.sha ?? r.base.sha;
      if (await git.run('git', ['merge-base', '--is-ancestor', prev, t.landed.sha], opts).then(() => true, () => false)) chain.push(t);
    }
    const groups = stackParts(chain, bt.tasks).filter((g) => g.length);
    if (groups.length < 2) return null;
    const target = String(r.base.ref).replace(/^origin\//, '');
    const parts = groups.map((g, i) => ({
      n: i + 1,
      title: `${bt.title.slice(0, 60)} (${i + 1}/${groups.length}): ${g.map((t) => (t.kind === 'integrate' ? 'integration' : t.title.split('\n')[0])).join('; ')}`.slice(0, 120),
      branch: `${r.branch}-${i + 1}`,
      sha: i === groups.length - 1 ? tip : g.at(-1).landed.sha,
      tasks: g.map((t) => t.id),
      url: null,
    }));
    await git.run('git', ['push', '--atomic', 'origin', ...parts.map((p) => `${p.sha}:refs/heads/${p.branch}`)], opts);
    for (const [i, p] of parts.entries()) {
      const out = await this.gh(['pr', 'create', '--head', p.branch, '--base', i ? parts[i - 1].branch : target, '--title', p.title, '--body', stackBody(bt, parts, i, r), ...(draft ? ['--draft'] : [])], opts);
      p.url = out.split('\n').filter((l) => /^https?:\/\//.test(l)).at(-1) ?? null;
    }
    // Now that every part has its link, each one lists the whole stack.
    for (const [i, p] of parts.entries()) if (p.url) await this.gh(['pr', 'edit', p.url, '--body', stackBody(bt, parts, i, r)], opts).catch(() => {});
    this.log(`big task "${bt.title}": ${r.project} opened as a stack of ${parts.length}`);
    return { project: r.project, url: parts[0].url, at: now(), target, parts };
  }

  /** Once a part has merged, the next one moves onto the target branch and is brought up to date with it. */
  async followStacks(bt) {
    bt.stackAt = now();
    for (const p of bt.prs ?? []) {
      if (!p.parts?.length) continue;
      const r = reposOf(bt).find((x) => x.project === p.project) ?? reposOf(bt)[0];
      const opts = { cwd: r.source, timeout: 60_000 };
      const state = async (u) => JSON.parse(await this.gh(['pr', 'view', u, '--json', 'state'], opts).catch(() => '{}') || '{}').state ?? null;
      for (const [i, part] of p.parts.entries()) {
        if (part.merged || part.closed || !part.url) continue;
        const st = await state(part.url);
        if (st === 'MERGED' || st === 'CLOSED') {
          part[st === 'MERGED' ? 'merged' : 'closed'] = now();
          continue;
        }
        if (!i || part.moved || st !== 'OPEN' || !p.parts[i - 1].merged) continue;
        try {
          await this.gh(['pr', 'edit', part.url, '--base', p.target], opts);
          // A squash-merged part below would still show in this one's diff: bring it up to date (a merge, never a force-push).
          const m = /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(part.url);
          if (m) await this.gh(['api', ...(m[1] === 'github.com' ? [] : ['--hostname', m[1]]), '-X', 'PUT', `repos/${m[2]}/pulls/${m[3]}/update-branch`], opts).catch(() => {});
          part.moved = now();
          this.log(`big task "${bt.title}": part ${part.n} moved onto ${p.target}`);
        } catch (e) {
          this.log(`big task "${bt.title}": couldn't move part ${part.n} onto ${p.target}: ${e.message}`);
        }
      }
    }
    this.changed();
  }

  view(bt) {
    const counts = {};
    for (const t of bt.tasks) counts[t.status] = (counts[t.status] ?? 0) + 1;
    const leaves = bt.tasks.filter((t) => t.status !== 'split' && t.status !== 'cancelled');
    const tasks = bt.tasks.map((t) => {
      const it = t.itemId && this.backlog.data.items[t.itemId];
      const agent = it?.agentId && this.store.get(it.agentId);
      const run = t.place?.kind === 'cloud' ? this.cloud?.data.runs.find((x) => x.id === t.place.runId) : null;
      const where = t.place ? (t.place.kind === 'cloud' ? { kind: 'cloud', label: `cloud run ${t.place.runId}`, url: run?.url ?? null } : { kind: 'hub', label: t.place.machine ? `on ${t.place.machine}` : 'queued on the hub', url: null }) : null;
      return { ...t, where, agentId: agent?.id ?? null, agentName: agent?.name ?? null, itemStatus: it?.status ?? null, cost: agent ? (agent.sessions ?? []).reduce((n, s) => n + (s.cost?.usd ?? 0), 0) || null : null, minutes: t.startedAt ? Math.round(((Date.parse(t.landed?.at ?? '') || Date.now()) - Date.parse(t.startedAt)) / 60_000) : null };
    });
    const away = Object.entries(bt.away ?? {}).filter(([, v]) => v.until > Date.now()).map(([k, v]) => ({ kind: k, why: v.why, until: new Date(v.until).toISOString() }));
    return { ...bt, repos: reposOf(bt), prs: bt.prs ?? (bt.pr ? [{ project: bt.project, ...bt.pr }] : []), away, tasks, counts, progress: { merged: leaves.filter((t) => t.status === 'merged').length, total: leaves.length } };
  }

  list() {
    return Object.values(this.data)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((bt) => this.view(bt));
  }
}

/** A part's description: where it sits in the stack, its tasks, and the whole request. */
function stackBody(bt, parts, i, r) {
  const p = parts[i];
  const byId = new Map(bt.tasks.map((t) => [t.id, t]));
  return [
    `**Part ${i + 1} of ${parts.length}** of the big task *${bt.title}*, opened as a stack so each part is read on its own. ${i ? `It goes on top of part ${i}; merge that first.` : 'Merge this one first.'}`,
    '',
    '**The stack**',
    '',
    ...parts.map((x, j) => `${j === i ? '👉 ' : ''}${j + 1}. ${x.url ? `${x.title} (${x.url})` : x.title}`),
    '',
    '**In this part**',
    '',
    ...p.tasks.map((id) => byId.get(id)).filter(Boolean).map((t) => `- **${t.id}** ${t.kind === 'integrate' ? 'Integration: the whole built and tested, and where the parts did not fit fixed' : t.title.split('\n')[0]}${t.provides ? `\n  provides: ${t.provides.slice(0, 300)}` : ''}`),
    '',
    `<details><summary>The whole request${reposOf(bt).length > 1 ? ` (this is ${r.project})` : ''}</summary>\n\n${bt.text}\n\n</details>`,
  ].join('\n');
}

/**
 * A big task as Markdown: the request, the graph's tasks and where each stands. With several
 * repositories, each task says its repository, and `repo` (a pull request's description) names
 * the one it is for and links the others' pull requests.
 */
export function bigMarkdown(v, { repo = null } = {}) {
  const repos = v.repos ?? [];
  const multi = repos.length > 1;
  const line = (t) => `- ${t.status === 'merged' ? '[x]' : '[ ]'} ${multi && t.repo ? `[${t.repo}] ` : ''}**${t.id}** ${t.title.split('\n')[0]}${t.status !== 'merged' ? ` (${t.status})` : ''}${t.dependsOn?.length ? ` · after ${t.dependsOn.join(', ')}` : ''}${t.landed?.sha ? ` · \`${t.landed.sha.slice(0, 7)}\`` : ''}${t.where && t.status === 'merged' ? ` · ${t.where.kind === 'cloud' ? 'done in the cloud' : `done ${t.where.label}`}` : ''}`;
  const others = (v.prs ?? []).filter((p) => p.url && p.project !== repo);
  return [
    `# ${v.title}`,
    '',
    `${v.progress.merged} of ${v.progress.total} tasks merged on \`${v.branch}\`${multi ? ` in ${repos.map((r) => r.project).join(', ')}` : ''} · ${v.status}`,
    ...(multi && repo ? ['', `This pull request is the ${repo} part.${others.length ? ` It goes with: ${others.map((p) => `${p.project} ${p.url}`).join(', ')}.` : ''}`] : []),
    '',
    '## Request',
    v.text,
    '',
    '## Tasks',
    ...v.tasks.filter((t) => t.status !== 'split').map(line),
    ...(v.checks.length ? ['', '## Checks against the request', ...v.checks.map((c) => `- Round ${c.round}: ${c.met ? 'met' : c.met === false ? `${c.tasks} more task${c.tasks === 1 ? '' : 's'}` : 'stopped'}${c.reason ? `: ${c.reason}` : ''}`)] : []),
  ].join('\n');
}
