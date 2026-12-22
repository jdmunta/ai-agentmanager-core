// Stacked pull requests: a big change from an agent opened as a few small pull requests, each on top
// of the one before, so each is read on its own and sooner. A model proposes the parts from the
// committed diff (foundations first, then what uses them, tests with what they test); you can move
// files between parts. The app then checks the plan and builds it, with no model: every changed file
// is in exactly one part; each part is a commit made with git's plumbing on a scratch index (the
// agent's folder and branch are never touched); and the top of the stack must have exactly the tree
// of the agent's branch, so nothing is lost or added on the way. Optionally your test command runs
// on each part with only the parts below it, in a checkout of its own. Then each part is pushed to
// a branch of its own and opened as a pull request whose base is the part below (the first on the
// branch the work came from). A part is never merged before the one below it, by Land, the train,
// autopilot or Eval; once the part below has merged, the next is moved onto the base branch.
import { mustBeDecided } from './memo.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as git from './git.js';
import { parseJsonReply } from './brief.js';
import { prBase } from './review.js';
import { ghBin } from './tracker.js';

export const MIN_PARTS = 2;
export const MAX_PARTS = 5;
const DIFF_CHARS = 40_000;
// Folders a checkout needs to run its tests that git doesn't keep: linked from the agent's folder.
const DEPS = ['node_modules', '.venv', 'venv', 'vendor'];

const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const now = () => new Date().toISOString();

/** `git diff --numstat --no-renames` and `--name-status` → [{ path, status, added, removed }]. */
export function changedFiles(numstat, nameStatus) {
  const kind = new Map(
    String(nameStatus ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [s, ...p] = l.split('\t');
        return [p.join('\t'), s[0] === 'A' ? 'added' : s[0] === 'D' ? 'deleted' : 'modified'];
      }),
  );
  return String(numstat ?? '')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [a, r, ...p] = l.split('\t');
      const file = p.join('\t');
      return { path: file, status: kind.get(file) ?? 'modified', added: a === '-' ? 0 : Number(a), removed: r === '-' ? 0 : Number(r) };
    });
}

export function stackPrompt({ intent, files, diff, failed = [], usecases = [] }) {
  return [
    'Split one change to a code repository into a stack of 2 to 5 small pull requests, each on top of the one before, so a reviewer can read each on its own.',
    'Rules:',
    '- Every changed file goes in exactly one part, by its path as listed. Do not split a file.',
    '- Earlier parts are what later ones build on: types, schema and migrations, helpers, then the code that uses them, then the screens or commands on top.',
    '- Each part must make sense, build and pass its tests with only the parts before it. Tests go in the part with the code they test.',
    '- Keep parts of a size a reviewer reads in one sitting; fewer parts are better than parts that don\'t stand on their own.',
    '- If the change does not split well (it is one idea, or everything depends on everything), say so with one part.',
    'Reply with JSON only:',
    '{"parts": [{"title": "<pull request title, imperative, at most 70 characters>", "why": "<one sentence: what this part does and why it comes here>", "files": ["<path>", "..."]}], "note": "<one sentence on how you split it, or why it does not split>"}',
    '',
    ...(usecases.length > 1
      ? ['', 'The review before the pull request found these separate use cases in this change. Split by them: shared groundwork first, then a part for each use case with its own tests, so each can be reviewed and reverted on its own.', '<usecases>', ...usecases.map((u, i) => `${i + 1}. ${u.title}${u.files?.length ? `: ${u.files.join(', ')}` : ''}`), '</usecases>']
      : []),
    ...(failed.length
      ? ['', 'An earlier split failed: these parts did not pass the tests with only the parts before them. Put what they need below them, or merge parts.', '<failed>', ...failed.map((f) => `Part ${f.part} (${f.files.join(', ')}):\n${f.tail}`), '</failed>']
      : []),
    '',
    `<request>${clip(intent, 2000)}</request>`,
    '<files>',
    ...files.map((f) => `${f.path} (${f.status}, +${f.added} -${f.removed})`),
    '</files>',
    '<diff>',
    diff,
    '</diff>',
  ].join('\n');
}

/**
 * Parts as the model or you gave them, checked against the changed files: each file once, in the
 * first part that names it; files no part names go to the last part (and are listed); unknown paths
 * are dropped; empty parts go. → { parts: [{ title, why, files }], unplaced, unknown }
 */
export function checkParts(raw, files) {
  const known = new Set(files.map((f) => f.path));
  const placed = new Set();
  const unknown = [];
  const parts = [];
  for (const p of Array.isArray(raw) ? raw.slice(0, MAX_PARTS) : []) {
    const mine = [];
    for (const f of Array.isArray(p?.files) ? p.files : []) {
      const file = String(f ?? '').trim();
      if (!known.has(file)) {
        if (file && !unknown.includes(file)) unknown.push(file);
        continue;
      }
      if (placed.has(file)) continue;
      placed.add(file);
      mine.push(file);
    }
    if (mine.length) parts.push({ title: clip(p?.title, 100) || `Part ${parts.length + 1}`, why: clip(p?.why, 400), files: mine });
  }
  const unplaced = files.map((f) => f.path).filter((f) => !placed.has(f));
  if (unplaced.length) {
    if (!parts.length) parts.push({ title: 'The change', why: '', files: [] });
    parts.at(-1).files.push(...unplaced);
  }
  return { parts, unplaced, unknown };
}

/** The branch of each part: the agent's branch with -1, -2, … */
export const partBranch = (branch, i) => `${branch}-${i + 1}`;

/** The list of the stack for each part's description, this one marked. */
export function stackList(parts, here) {
  return parts.map((p, i) => `${i === here ? '👉 ' : ''}${i + 1}. ${p.url ? `${p.title} (${p.url})` : p.title}`).join('\n');
}

export function partBody({ parts, i, agentName, rest = '' }) {
  const p = parts[i];
  return [
    `**Part ${i + 1} of ${parts.length}** of ${agentName ? `${agentName}${/s$/i.test(agentName) ? "'" : "'s"}` : 'a'} change, opened as a stack so each part can be read on its own. ${i ? `It goes on top of part ${i}; merge that first.` : 'Merge this one first.'}`,
    p.why,
    `**The stack**\n\n${stackList(parts, i)}`,
    rest,
    '<sub>Split by AI Agent Manager.</sub>',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export class Stacks {
  constructor({ manager, review, run = null, log = () => {}, gh = null }) {
    Object.assign(this, { manager, review, log });
    this.runCheck = run; // (command, { cwd }) → { ok, tail, ms }
    this.gh = gh ?? ((args, opts = {}) => git.run(ghBin(), args, { timeout: 120_000, ...opts }));
    this.busy = new Set();
  }

  /** The committed change of an agent: { agent, dir, base, branch, target, head, files }. */
  async change(ref) {
    const agent = this.review.agentWithRepo(ref);
    const dir = agent.workdir;
    const opts = { cwd: dir, timeout: 60_000 };
    const branch = await git.run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], opts);
    if (!branch || branch === 'HEAD') throw err(409, 'The worktree is not on a branch');
    if ((await git.run('git', ['status', '--porcelain'], opts)).trim()) throw err(409, 'There are uncommitted changes: commit them first');
    const base = await this.review.base(agent);
    if (!base) throw err(409, 'No base to split against: the branch the work came from is not known');
    const target = prBase(base.ref);
    if (target && branch === target) throw err(409, `The worktree is on ${branch} itself`);
    const head = await git.run('git', ['rev-parse', 'HEAD'], opts);
    const files = changedFiles(
      await git.run('git', ['diff', '--numstat', '--no-renames', base.sha, head], opts),
      await git.run('git', ['diff', '--name-status', '--no-renames', base.sha, head], opts),
    );
    if (files.length < MIN_PARTS) throw err(409, `${files.length === 1 ? 'One file changed' : 'Nothing changed'}: nothing to split`);
    return { agent, dir, base, branch, target, head, files };
  }

  view(agent) {
    return agent?.stack ?? null;
  }

  save(agent, stack) {
    this.manager.patch(agent.id, { stack });
    return this.manager.view(this.manager.mustGet(agent.id));
  }

  /** Its open pull request of the whole change (not a part of its stack), or null. */
  whole(agent) {
    return Object.values(agent.prs ?? {}).find((p) => p.url && p.source !== 'mentioned' && p.state === 'OPEN' && !agent.stack?.parts?.some((x) => x.url === p.url)) ?? null;
  }

  /** A model's proposal for the parts. */
  async plan(ref) {
    const c = await this.change(ref);
    if (c.agent.stack?.state === 'opened') throw err(409, 'Its stack is open already');
    const diff = (await git.fullDiff(c.dir, c.base.sha)).slice(0, DIFF_CHARS);
    const writer = this.manager.writerFor(c.agent);
    // Planned again after parts failed their tests: the model is told which, and why.
    const prev = c.agent.stack;
    const failed = (prev?.checks?.results ?? []).filter((r) => !r.ok).map((r) => ({ part: r.part, files: prev.parts[r.part - 1]?.files ?? [], tail: clip(r.tail, 800) }));
    const reply = parseJsonReply(await this.manager.oneShot(c.agent, stackPrompt({ intent: c.agent.intent, files: c.files, diff, failed, usecases: c.agent.preReview?.scope?.usecases ?? [] }), { ...writer, timeoutMs: 180_000 }));
    const { parts, unplaced, unknown } = checkParts(reply?.parts, c.files);
    const stack = { state: parts.length >= MIN_PARTS ? 'planned' : 'whole', head: c.head, base: c.base.sha, baseRef: c.base.ref, branch: c.branch, parts, files: c.files, note: clip(reply?.note, 400), unplaced, unknown, checks: null, at: now(), by: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}` };
    return this.save(c.agent, stack);
  }

  /** Your parts: moved files, new titles, or the order changed. */
  async edit(ref, parts) {
    const c = await this.change(ref);
    const s = c.agent.stack;
    if (!s || s.state === 'opened') throw err(409, s ? 'Its stack is open already' : 'Plan the stack first');
    if (s.head !== c.head) throw err(409, 'The agent committed since the plan: plan it again');
    const checked = checkParts(parts, c.files);
    if (checked.unknown.length) throw err(400, `Not changed by this agent: ${checked.unknown.slice(0, 3).join(', ')}`);
    if (checked.parts.length < MIN_PARTS) throw err(400, `A stack needs at least ${MIN_PARTS} parts with files`);
    return this.save(c.agent, { ...s, state: 'planned', parts: checked.parts, unplaced: [], unknown: [], checks: null, edited: now() });
  }

  /**
   * Each part as a commit on top of the one before, made on a scratch index: [{ sha, tree }]. The
   * top must have the tree of the agent's branch.
   */
  async build({ dir, base, head, parts }) {
    const index = path.join(os.tmpdir(), `agentmgr-stack-${crypto.randomBytes(6).toString('hex')}`);
    const env = { GIT_INDEX_FILE: index };
    const opts = { cwd: dir, timeout: 60_000, env };
    const out = [];
    try {
      let parent = base;
      await git.run('git', ['read-tree', base], opts);
      for (const [i, p] of parts.entries()) {
        for (const file of p.files) {
          const entry = await git.run('git', ['ls-tree', head, '--', file], opts);
          const m = /^(\d+) \w+ ([0-9a-f]+)\t/.exec(entry);
          if (m) await git.run('git', ['update-index', '--add', '--cacheinfo', `${m[1]},${m[2]},${file}`], opts);
          else await git.run('git', ['update-index', '--force-remove', '--', file], opts);
        }
        const tree = await git.run('git', ['write-tree'], opts);
        const sha = await git.run('git', ['commit-tree', tree, '-p', parent, '-m', `${p.title}\n\nPart ${i + 1} of ${parts.length}.`], opts);
        out.push({ sha, tree });
        parent = sha;
      }
    } finally {
      fs.rmSync(index, { force: true });
    }
    const want = await git.run('git', ['rev-parse', `${head}^{tree}`], { cwd: dir });
    if (out.at(-1)?.tree !== want) throw err(500, "The stack doesn't add up to the agent's change: nothing was pushed");
    return out;
  }

  /**
   * Run `command` on each part with only the parts below it, in a checkout of its own (the agent's
   * dependency folders linked in). Your click: commands run with your rights.
   */
  async check(ref, command) {
    if (!this.runCheck) throw err(501, 'Checks are not available here');
    const cmd = String(command ?? '').trim();
    if (!cmd) throw err(400, 'Which command? Your test command, like npm test');
    const c = await this.change(ref);
    const s = c.agent.stack;
    if (s?.state !== 'planned') throw err(409, 'Plan the stack first');
    if (s.head !== c.head) throw err(409, 'The agent committed since the plan: plan it again');
    if (this.busy.has(c.agent.id)) throw err(409, 'Already checking or opening this stack');
    this.busy.add(c.agent.id);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-stack-'));
    const results = [];
    try {
      const built = await this.build({ dir: c.dir, base: c.base.sha, head: c.head, parts: s.parts });
      await git.run('git', ['worktree', 'add', '--detach', tmp, built[0].sha], { cwd: c.dir, timeout: 120_000 });
      for (const d of DEPS) if (fs.existsSync(path.join(c.dir, d)) && !fs.existsSync(path.join(tmp, d))) fs.symlinkSync(path.join(c.dir, d), path.join(tmp, d));
      for (const [i, b] of built.entries()) {
        await git.run('git', ['checkout', '-q', '--detach', b.sha], { cwd: tmp, timeout: 120_000 });
        const r = await this.runCheck(cmd, { cwd: tmp });
        results.push({ part: i + 1, ok: r.ok, ms: r.ms, tail: String(r.tail ?? '').slice(-1200), ...(r.sandbox ? { sandbox: r.sandbox } : {}) });
      }
    } finally {
      this.busy.delete(c.agent.id);
      await git.run('git', ['worktree', 'remove', '--force', tmp], { cwd: c.dir }).catch(() => fs.rmSync(tmp, { recursive: true, force: true }));
    }
    const cur = this.manager.mustGet(c.agent.id);
    return this.save(cur, { ...cur.stack, checks: { command: cmd, head: c.head, results, at: now() } });
  }

  /** Push each part to its branch and open its pull request on the one below. */
  async openStack(ref, { replace = false, anyway = false } = {}) {
    const c = await this.change(ref);
    const s = c.agent.stack;
    if (s?.state !== 'planned') throw err(409, s?.state === 'opened' ? 'Its stack is open already' : 'Plan the stack first');
    if (s.head !== c.head) throw err(409, 'The agent committed since the plan: plan it again');
    // The pull request of the whole change, when review rounds or you opened one: closed once the stack is open, on your word.
    const bad = s.checks?.head === c.head ? s.checks.results.filter((r) => !r.ok) : [];
    if (bad.length && !anyway) throw err(409, `Part${bad.length === 1 ? '' : 's'} ${bad.map((r) => r.part).join(', ')} failed ${s.checks.command} with only the parts below: plan again, move files, or open anyway`);
    const whole = this.whole(c.agent);
    if (whole && !replace) throw err(409, `It has a pull request open for the whole change (${whole.url}): tick Replace it to close that one, with links to the stack`);
    if (!(await git.hasRemote(c.dir))) throw err(409, 'The repository has no "origin" remote to push to');
    if (this.busy.has(c.agent.id)) throw err(409, 'Already checking or opening this stack');
    mustBeDecided(c.agent); // a prototype, until you decide on it (memo.js)
    this.manager.plugins?.check?.('agent.pr', { agent: this.manager.auditView(c.agent), title: s.parts[0].title, draft: false });
    this.busy.add(c.agent.id);
    try {
      const built = await this.build({ dir: c.dir, base: c.base.sha, head: c.head, parts: s.parts });
      const parts = s.parts.map((p, i) => ({ ...p, sha: built[i].sha, branch: partBranch(c.branch, i), url: null }));
      const opts = { cwd: c.dir, timeout: 120_000 };
      await git.run('git', ['push', '--atomic', 'origin', ...parts.map((p) => `${p.sha}:refs/heads/${p.branch}`)], opts);
      for (const [i, p] of parts.entries()) {
        const base = i ? parts[i - 1].branch : c.target;
        const args = ['pr', 'create', '--head', p.branch, ...(base ? ['--base', base] : []), '--title', p.title, '--body', partBody({ parts, i, agentName: c.agent.name })];
        let out;
        try {
          out = await this.gh(args, opts);
        } catch (e) {
          const m = /https:\/\/\S+\/pull\/\d+/.exec(e.message);
          if (!(m && /already exists/i.test(e.message))) {
            this.save(this.manager.mustGet(c.agent.id), { ...s, parts: parts.map((x, j) => (j < i ? x : { ...x, url: null })), error: `Part ${i + 1} didn't open: ${clip(e.message, 300)}` });
            throw err(502, `Pushed, but opening part ${i + 1} failed: ${clip(e.message, 300)}`);
          }
          out = m[0];
        }
        p.url = /https:\/\/\S+\/pull\/\d+/.exec(out)?.[0] ?? null;
        if (p.url) this.manager.addLink(c.agent.id, { type: 'pr', value: p.url });
      }
      // Each description lists the whole stack with its links, now that they are known.
      for (const [i, p] of parts.entries()) if (p.url) await this.gh(['pr', 'edit', p.url, '--body', partBody({ parts, i, agentName: c.agent.name })], opts).catch(() => {});
      let replaced = null;
      if (whole) {
        await this.gh(['pr', 'close', whole.url, '--comment', `Split into a stack of ${parts.length} pull requests, to be read and merged in order:\n\n${stackList(parts, -1)}`], opts)
          .then(() => (replaced = whole.url))
          .catch((e) => this.log(`stack: couldn't close ${whole.url}: ${e.message}`));
      }
      this.log(`stack: ${c.agent.name} opened as ${parts.length} pull requests`);
      this.manager.plugins?.emit?.('agent.pr', { agent: this.manager.auditView(c.agent), url: parts[0].url });
      if (replaced) this.manager.refresh?.(c.agent.id, { withPrs: true }).catch(() => {});
      return this.save(this.manager.mustGet(c.agent.id), { ...s, state: 'opened', target: c.target, parts, opened: now(), replaced, error: null });
    } finally {
      this.busy.delete(c.agent.id);
    }
  }

  /**
   * The agent committed since the stack opened (fixes from review): each part not merged gets a
   * commit on its own branch with the new state of its files. Parts own different files, so no
   * part is rebuilt and nothing is force-pushed. A file new to the change goes to the top part; a
   * file of a part already merged goes to the lowest part still open.
   */
  async update(ref) {
    const c = await this.change(ref);
    const s = c.agent.stack;
    if (s?.state !== 'opened') throw err(409, 'Its change is not open as a stack');
    if (s.head === c.head) return { updated: [], agent: this.manager.view(c.agent) };
    if (this.busy.has(c.agent.id)) throw err(409, 'Already updating this stack');
    const state = (url) => Object.values(c.agent.prs ?? {}).find((p) => p.url === url)?.state;
    const parts = s.parts.map((p) => ({ ...p, files: [...p.files], merged: state(p.url) === 'MERGED' }));
    const open = parts.filter((p) => !p.merged && state(p.url) !== 'CLOSED');
    if (!open.length) throw err(409, 'Every part has merged or closed: open a new pull request for what is left');
    const owned = new Set(parts.flatMap((p) => p.files));
    for (const f of c.files) if (!owned.has(f.path)) open.at(-1).files.push(f.path);
    for (const p of parts) if (p.merged) open[0].files.push(...p.files.splice(0));
    this.busy.add(c.agent.id);
    const updated = [];
    const index = path.join(os.tmpdir(), `agentmgr-stack-${crypto.randomBytes(6).toString('hex')}`);
    const env = { GIT_INDEX_FILE: index };
    const opts = { cwd: c.dir, timeout: 120_000 };
    try {
      for (const p of open) {
        await git.run('git', ['read-tree', p.sha], { ...opts, env });
        for (const file of p.files) {
          const entry = await git.run('git', ['ls-tree', c.head, '--', file], opts);
          const m = /^(\d+) \w+ ([0-9a-f]+)\t/.exec(entry);
          if (m) await git.run('git', ['update-index', '--add', '--cacheinfo', `${m[1]},${m[2]},${file}`], { ...opts, env });
          else await git.run('git', ['update-index', '--force-remove', '--', file], { ...opts, env });
        }
        const tree = await git.run('git', ['write-tree'], { ...opts, env });
        if (tree === (await git.run('git', ['rev-parse', `${p.sha}^{tree}`], opts))) continue;
        const subject = (await git.run('git', ['log', '-1', '--format=%s', c.head], opts)) || 'Changes from review';
        const sha = await git.run('git', ['commit-tree', tree, '-p', p.sha, '-m', subject], { ...opts, env });
        // Not forced: a part someone else pushed to is left for you.
        await git.run('git', ['push', 'origin', `${sha}:refs/heads/${p.branch}`], opts);
        p.sha = sha;
        updated.push(p.url);
      }
    } finally {
      fs.rmSync(index, { force: true });
      this.busy.delete(c.agent.id);
    }
    const next = { ...s, head: c.head, parts: parts.map(({ merged, ...p }) => p), updated: now(), error: null };
    this.log(`stack: ${c.agent.name}: ${updated.length} part${updated.length === 1 ? '' : 's'} updated`);
    return { updated, agent: this.save(this.manager.mustGet(c.agent.id), next) };
  }

  discard(ref) {
    const agent = this.manager.mustGet(ref);
    if (agent.stack?.state === 'opened') throw err(409, 'Its pull requests are open: close them on GitHub');
    return this.save(agent, null);
  }

  /** The part of an opened stack a pull request is (or the lowest one open, with no link given), or null. */
  partOf(agent, url = null) {
    const s = agent?.stack;
    if (s?.state !== 'opened') return null;
    const state = (u) => Object.values(agent.prs ?? {}).find((p) => p.url === u)?.state;
    return url ? (s.parts.find((p) => p.url === url) ?? null) : (s.parts.find((p) => p.url && state(p.url) === 'OPEN') ?? null);
  }

  /** Bring a part up to date with the branch it targets, on GitHub (its update-branch call: a merge, never a force-push). */
  async bringUp(agent, part) {
    const m = /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(String(part.url ?? ''));
    if (!m) throw err(400, 'Not a GitHub pull request');
    const host = m[1] === 'github.com' ? [] : ['--hostname', m[1]];
    try {
      await this.gh(['api', ...host, '-X', 'PUT', `repos/${m[2]}/pulls/${m[3]}/update-branch`], { cwd: os.tmpdir() });
    } catch (e) {
      throw err(409, `GitHub couldn't bring ${part.title} up to date (a conflict with its base?): ${clip(e.message, 200)}`);
    }
    this.manager.refresh?.(agent.id, { withPrs: true }).catch(() => {});
    return { merged: true, part: part.url, onGitHub: true };
  }

  /** Whether a pull request of an agent may merge now: a part above one not merged yet may not. */
  mayMerge(agent, url) {
    const parts = agent?.stack?.state === 'opened' ? agent.stack.parts : null;
    const i = parts?.findIndex((p) => p.url === url) ?? -1;
    if (i <= 0) return { ok: true };
    const below = parts[i - 1];
    const merged = Object.values(agent.prs ?? {}).some((p) => p.url === below.url && p.state === 'MERGED');
    return merged ? { ok: true } : { ok: false, why: `Part ${i + 1} of a stack: merge part ${i} (${below.url}) first` };
  }

  /** Once a part has merged, the next one moves onto the base branch (GitHub does it too when the branch is deleted). */
  async tick() {
    for (const { id } of this.manager.store.list()) {
      let agent = this.manager.get(id);
      if (agent?.stack?.state !== 'opened') continue;
      // What the agent committed since (its fixes), pushed to the parts, once it is idle with nothing uncommitted.
      if (!this.manager.runtimes?.get(id)?.busy && agent.workdir) {
        const head = await git.run('git', ['rev-parse', 'HEAD'], { cwd: agent.workdir }).catch(() => null);
        if (head && head !== agent.stack.head) await this.update(id).catch((e) => e.status === 409 || this.log(`stack: couldn't update ${agent.name}: ${e.message}`));
        agent = this.manager.get(id);
      }
      const s = agent.stack;
      if (!s.target) continue;
      const state = (url) => Object.values(agent.prs ?? {}).find((p) => p.url === url)?.state;
      for (const [i, p] of s.parts.entries()) {
        if (!i || p.moved || !p.url || state(p.url) !== 'OPEN' || state(s.parts[i - 1].url) !== 'MERGED') continue;
        try {
          await this.gh(['pr', 'edit', p.url, '--base', s.target], { cwd: os.tmpdir() });
          const cur = this.manager.get(id).stack;
          this.manager.patch(id, { stack: { ...cur, parts: cur.parts.map((x, j) => (j === i ? { ...x, moved: now() } : x)) } });
          this.log(`stack: part ${i + 1} of ${agent.name} moved onto ${s.target}`);
        } catch (e) {
          this.log(`stack: couldn't move part ${i + 1} of ${agent.name} onto ${s.target}: ${e.message}`);
        }
      }
    }
  }
}
