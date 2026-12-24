// Releases: a project's next version, from what merged since its last release to it being on the
// registry, with the person approving once. Plan reads the merged pull requests and commits since
// the last version tag, and a model drafts the notes and says how big a step it is (major, minor or
// patch); you can change the version and the notes. Start is your approval for the rest, done by
// the app with git and gh, never by an agent:
//   1. A release pull request: the version in the project's files (package.json and its lock,
//      Cargo.toml, pyproject.toml) and an entry at the top of CHANGELOG.md, committed on a branch
//      of its own in a worktree here (your folders and branches are never touched), with the labels
//      you set (e.g. one that turns on the full CI).
//   2. Its checks: waited for. One cancelled or failed is run again (twice at most per run), since
//      a run cancelled by a newer one or a flaky job says nothing about the release. Only the latest
//      run of each check counts. Still failing: it waits for you.
//   3. Merged, with the merge method you set, and the branch deleted.
//   4. Tagged on the merge commit, the tag pushed, and a GitHub release made with the notes.
//   5. Published with your command (e.g. "npm publish"), at the tag. Not set: nothing is published.
//   6. For an npm package, the registry is read until the new version is the latest: a publish
//      waiting for your two-factor approval shows as that.
// Nothing goes on by itself while on hold. A step that fails waits for you: Retry runs it again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from './git.js';
import { ghBin } from './tracker.js';
import { parseJsonReply } from './brief.js';
import { paths } from './config.js';
import { held } from './hold.js';

export const BUMPS = ['major', 'minor', 'patch'];
export const MERGE_METHODS = ['merge', 'squash', 'rebase'];
export const RELEASE_DEFAULTS = { publish: '', labels: [], mergeMethod: 'merge', tagPrefix: 'v', changelog: 'CHANGELOG.md', maxReruns: 2 };
export const STEPS = [
  ['opening', 'Release pull request'],
  ['checks', 'Checks'],
  ['merging', 'Merged'],
  ['tagging', 'Tagged and released on GitHub'],
  ['publishing', 'Published'],
  ['verifying', 'On the registry'],
];
const ACTIVE = new Set(STEPS.map(([k]) => k));
// No check seen by then: the repository has no CI for it.
const NO_CHECKS_MS = 5 * 60_000;
// A run started again: its old result is not read as the new one before then.
const RERUN_WAIT_MS = 3 * 60_000;
// A publish not seen on the registry by then is taken as done, with a note.
const REGISTRY_WAIT_MS = 48 * 3_600_000;
const MAX_PRS = 60;
// Network errors a step gets past by trying again.
const MAX_TRIES = 3;
export const transient = (msg) => /TLS handshake timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|socket hang up|i\/o timeout|Could not resolve host|Connection (reset|timed out)|HTTP 50[234]|502 Bad Gateway|503 Service|504 Gateway|secondary rate limit/i.test(String(msg ?? ''));
const MAX_LOG = 60;

const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (s, n) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "v1.2.3", "1.2.3" → [1, 2, 3]; anything else (a pre-release too) → null. */
export function semverOf(s) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(s ?? '').trim());
  return m ? m.slice(1).map(Number) : null;
}

/** The version after `prev` for a bump; 0.x counts a major step as minor, as npm's caret does. */
export function nextVersion(prev, bump) {
  const v = semverOf(prev) ?? [0, 0, 0];
  if (bump === 'major') return v[0] === 0 && semverOf(prev) ? `0.${v[1] + 1}.0` : `${v[0] + 1}.0.0`;
  if (bump === 'minor') return `${v[0]}.${v[1] + 1}.0`;
  return `${v[0]}.${v[1]}.${v[2] + 1}`;
}

const newer = (a, b) => {
  const [x, y] = [semverOf(a), semverOf(b)];
  if (!x || !y) return Boolean(x);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

/** How big a step, when no model says: breaking → major, a feature → minor, else patch. */
export function guessBump(titles = []) {
  const t = titles.map(String);
  if (t.some((s) => /BREAKING|^\w+(\(.+\))?!:/.test(s))) return 'major';
  if (t.some((s) => /^(feat|feature)(\(.+\))?:|^(add|new|introduce|support)\b/i.test(s))) return 'minor';
  return 'patch';
}

/** Pull request numbers from merge and squash commit subjects. */
export function prNumbers(subjects = []) {
  const out = new Set();
  for (const s of subjects) {
    const m = /^Merge pull request #(\d+)\b/.exec(s) ?? /\(#(\d+)\)\s*$/.exec(s);
    if (m) out.add(Number(m[1]));
  }
  return [...out];
}

/** The changelog with the new entry on top: before the first "## ", or after the title. */
export function changelogWith(text, version, day, notes) {
  const entry = `## ${version} (${day})\n\n${String(notes).trim()}\n`;
  const t = String(text ?? '');
  if (!t.trim()) return `# Changelog\n\n${entry}`;
  const i = t.search(/^## /m);
  if (i >= 0) return `${t.slice(0, i)}${entry}\n${t.slice(i)}`;
  const title = /^# .*\n/.exec(t);
  return title ? `${title[0]}\n${entry}\n${t.slice(title[0].length).replace(/^\n+/, '')}` : `${entry}\n${t}`;
}

/**
 * The version in a project file set to `version`, or null when it has none to set. package.json and
 * its lock as JSON (keeping their indentation); Cargo.toml and pyproject.toml in their [package],
 * [project] or [tool.poetry] table only.
 */
export function withVersion(file, text, version) {
  const base = path.basename(file);
  if (base === 'package.json' || base === 'package-lock.json') {
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof j.version !== 'string') return null;
    j.version = version;
    if (base === 'package-lock.json' && j.packages?.['']) j.packages[''].version = version;
    const indent = /^\{\n([ \t]+)"/.exec(text)?.[1] ?? '  ';
    return `${JSON.stringify(j, null, indent)}${text.endsWith('\n') ? '\n' : ''}`;
  }
  if (base === 'Cargo.toml' || base === 'pyproject.toml') {
    const tables = base === 'Cargo.toml' ? ['package'] : ['project', 'tool.poetry'];
    const lines = String(text).split('\n');
    let table = null;
    for (let i = 0; i < lines.length; i++) {
      const h = /^\s*\[([^\]]+)\]\s*$/.exec(lines[i]);
      if (h) table = h[1].trim();
      else if (tables.includes(table) && /^\s*version\s*=\s*"[^"]*"/.test(lines[i])) {
        lines[i] = lines[i].replace(/"[^"]*"/, `"${version}"`);
        return lines.join('\n');
      }
    }
  }
  return null;
}

const BAD = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

/** gh or GitHub refusing a merge because of the branch's rules. */
export const refusedByRules = (msg) => /base branch policy prohibits|required status check|repository rule violations/i.test(String(msg ?? ''));

export const VERSION_FILES = ['package.json', 'package-lock.json', 'Cargo.toml', 'pyproject.toml'];

/**
 * gh's statusCheckRollup → { state: passed|failed|running|none, failed: [{ name, run }], running,
 * total }. Only the latest run of each check counts: one cancelled when a newer run started (a label
 * added, a push) is not a failure of the release. `leftover` has the runs of those cancelled ones:
 * GitHub's branch rules sometimes count them all the same (see step_merging). `unfinished` counts
 * every check still going, the superseded ones too.
 */
export function checksOf(rollup) {
  const latest = new Map();
  const list = Array.isArray(rollup) ? rollup : [];
  for (const c of list) {
    const key = `${c.workflowName ?? ''}/${c.name ?? c.context ?? 'check'}`;
    const at = Date.parse(c.startedAt ?? c.completedAt ?? '') || 0;
    // Queued: no start yet (gh gives none, or the year 1), so it is the newest there is.
    const when = c.status && c.status !== 'COMPLETED' && at <= 0 ? Infinity : at;
    if (!latest.has(key) || when >= latest.get(key).when) latest.set(key, { c, when });
  }
  const resultOf = (c) => c.conclusion || (c.status && c.status !== 'COMPLETED' ? 'PENDING' : null) || c.state || 'PENDING';
  const runOf = (c) => /\/actions\/runs\/(\d+)/.exec(c.detailsUrl ?? '')?.[1] ?? null;
  const pending = (result) => !BAD.has(result) && !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(result);
  const failed = [];
  let running = 0;
  for (const { c } of latest.values()) {
    const result = resultOf(c);
    if (BAD.has(result)) failed.push({ name: c.name || c.context || 'check', result, run: runOf(c) });
    else if (pending(result)) running += 1;
  }
  const newest = new Set([...latest.values()].map((x) => x.c));
  const leftover = [...new Set(list.filter((c) => !newest.has(c) && resultOf(c) === 'CANCELLED').map(runOf).filter(Boolean))];
  const total = latest.size;
  return { state: !total ? 'none' : running ? 'running' : failed.length ? 'failed' : 'passed', failed, running, total, leftover, unfinished: list.filter((c) => pending(resultOf(c))).length };
}

/** The model's prompt for the notes and the size of the step. */
export function notesPrompt({ project, prev, prs = [], commits = [] }) {
  return [
    `Write the release notes for the next version of ${project}${prev ? `, after ${prev}` : ''}, from what was merged since.`,
    'Rules:',
    '- One bullet per change a user of it would notice, most important first: "- **<Short name.>** <What it does for them, in plain words, one to three sentences.>"',
    '- Leave out what users never see (CI, tests, refactoring, version bumps) unless it is all there is; then one bullet for it.',
    '- A fix or follow-up to something that is new in this same release is part of that bullet, not a bullet of its own: users never saw the version before the fix.',
    '- Use only what the pull requests and commits say. No marketing words.',
    '- bump: "major" when something users rely on stops working as before, "minor" when there is anything new, else "patch".',
    'Reply with JSON only: {"bump": "major|minor|patch", "notes": ["- **…** …"], "title": "<a few words for the release, or empty>"}',
    '',
    '<pull_requests>',
    ...prs.map((p) => `#${p.number} ${p.title}${p.labels?.length ? ` [${p.labels.join(', ')}]` : ''}\n${clip(p.body, 1500)}`),
    '</pull_requests>',
    '<other_commits>',
    ...commits.slice(0, 80),
    '</other_commits>',
  ].join('\n');
}

/** The model's reply made safe: a known bump and bullets, or null. */
export function parseNotes(reply) {
  if (!reply || typeof reply !== 'object') return null;
  const notes = (Array.isArray(reply.notes) ? reply.notes : [])
    .map((n) => clip(n, 1200))
    .filter(Boolean)
    .map((n) => (n.startsWith('- ') ? n : `- ${n}`))
    .slice(0, 30);
  if (!notes.length) return null;
  return { bump: BUMPS.includes(reply.bump) ? reply.bump : null, notes: notes.join('\n'), title: clip(reply.title, 80) };
}

export function releaseSettings(config = {}, key) {
  const c = config.releases?.[key] ?? {};
  return {
    publish: typeof c.publish === 'string' ? c.publish : RELEASE_DEFAULTS.publish,
    labels: Array.isArray(c.labels) ? c.labels.map(String).filter(Boolean) : RELEASE_DEFAULTS.labels,
    mergeMethod: MERGE_METHODS.includes(c.mergeMethod) ? c.mergeMethod : RELEASE_DEFAULTS.mergeMethod,
    tagPrefix: typeof c.tagPrefix === 'string' ? c.tagPrefix : RELEASE_DEFAULTS.tagPrefix,
    changelog: typeof c.changelog === 'string' ? c.changelog : RELEASE_DEFAULTS.changelog,
    maxReruns: Number.isInteger(c.maxReruns) ? Math.max(0, Math.min(5, c.maxReruns)) : RELEASE_DEFAULTS.maxReruns,
  };
}

export class Releases {
  /**
   * `projects()`: the known projects; `dirOf(project)`: its repository here; `write(prompt)`: a
   * model's reply; `exec(cmd, args, opts)`: git, gh and the publish command (tests pass their own);
   * `registry(name)`: an npm package's dist-tags, or null.
   */
  constructor({ store, config, projects = () => [], dirOf = () => null, write = null, exec = run, registry = npmTags, onChange = () => {}, log = (m) => console.log(`[agentmgr] ${m}`), now = () => Date.now(), dir = path.join(paths.home, 'releases') }) {
    Object.assign(this, { store, config, projects, dirOf, write, exec, registry, onChange, log, now, dir, busy: new Set() });
  }

  get all() {
    return (this.store.data.releases ??= {});
  }

  project(ref) {
    const r = String(ref ?? '').trim().toLowerCase();
    const p = this.projects().find((x) => x.key === ref || x.shortcut === r || String(x.name ?? '').toLowerCase() === r);
    if (!p) throw err(404, `No project "${ref}"`);
    return p;
  }

  settings(key) {
    return releaseSettings(this.config, key);
  }

  save(key, rel) {
    if (rel) this.all[key] = rel;
    else delete this.all[key];
    this.store.save();
    this.onChange(key);
    return this.view(key);
  }

  note(rel, text) {
    rel.log = [...(rel.log ?? []), { at: new Date(this.now()).toISOString(), text: clip(text, 400) }].slice(-MAX_LOG);
  }

  view(key) {
    const p = this.projects().find((x) => x.key === key);
    return { project: key, name: p?.name ?? key, shortcut: p?.shortcut ?? null, settings: this.settings(key), release: this.all[key] ?? null, last: this.store.data.releasesDone?.[key] ?? null };
  }

  list() {
    return { steps: STEPS, projects: this.projects().map((p) => this.view(p.key)) };
  }

  /** Settings from you: publish command, labels, merge method, tag prefix, changelog file. */
  change(ref, b = {}) {
    const p = this.project(ref);
    const next = { ...this.config.releases?.[p.key] };
    if ('publish' in b) {
      const cmd = String(b.publish ?? '').trim();
      if (cmd.length > 300 || /\n/.test(cmd)) throw err(400, 'The publish command: one line, at most 300 characters');
      next.publish = cmd;
    }
    if ('labels' in b) next.labels = (Array.isArray(b.labels) ? b.labels : String(b.labels ?? '').split(',')).map((l) => String(l).trim()).filter(Boolean).slice(0, 10);
    if ('mergeMethod' in b) {
      if (!MERGE_METHODS.includes(b.mergeMethod)) throw err(400, `Merge method: ${MERGE_METHODS.join(', ')}`);
      next.mergeMethod = b.mergeMethod;
    }
    if ('tagPrefix' in b) {
      if (!/^[\w.-]{0,10}$/.test(String(b.tagPrefix ?? ''))) throw err(400, 'Tag prefix: up to 10 letters, digits, ".", "-" or "_"');
      next.tagPrefix = String(b.tagPrefix ?? '');
    }
    if ('changelog' in b) {
      const f = String(b.changelog ?? '').trim();
      if (f && (path.isAbsolute(f) || f.split(/[\\/]/).includes('..'))) throw err(400, 'The changelog: a file in the repository, like CHANGELOG.md, or empty for none');
      next.changelog = f;
    }
    this.config.releases = { ...this.config.releases, [p.key]: next };
    this.store.save();
    this.onChange(p.key);
    return this.view(p.key);
  }

  /** The version the project's files say on a branch, not in your folder. */
  async fileVersionAt(dir, ref) {
    for (const f of VERSION_FILES) {
      const t = await this.git(dir, 'show', `${ref}:${f}`).catch(() => null);
      if (t === null) continue;
      try {
        const v = f.endsWith('.json') ? JSON.parse(t).version : /^\s*version\s*=\s*"([^"]+)"/m.exec(t)?.[1];
        if (semverOf(v)) return v;
      } catch {}
    }
    return null;
  }

  repoDir(p) {
    const dir = this.dirOf(p);
    if (!dir || !fs.existsSync(dir)) throw err(400, 'That project has no git repository on this computer yet (start an agent in it once, or give the project a folder)');
    return dir;
  }

  async git(cwd, ...args) {
    return this.exec('git', args, { cwd, timeout: 120_000 });
  }

  async gh(cwd, ...args) {
    if (process.env.AGENTMGR_NO_GH) throw new Error('gh is turned off here (AGENTMGR_NO_GH)');
    try {
      return await this.exec(ghBin(), args, { cwd, timeout: 120_000 });
    } catch (e) {
      // What gh said, not the whole command line (it carries the notes).
      throw Object.assign(new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${String(e.message).split(' failed: ').pop().trim()}`), { cause: e });
    }
  }

  async baseOf(dir, p) {
    if (p.base) return p.base;
    const head = await this.git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').catch(() => '');
    return head.replace(/^origin\//, '') || 'main';
  }

  /** What merged since the last release, and a draft of the notes and the version. */
  async plan(ref, { bump = null, version = null } = {}) {
    const p = this.project(ref);
    const cur = this.all[p.key];
    if (cur && !['planned', 'done'].includes(cur.state)) throw err(409, `Release ${cur.version} is under way: cancel it first`);
    const s = this.settings(p.key);
    const dir = this.repoDir(p);
    await this.git(dir, 'fetch', 'origin', '--tags', '--prune');
    const base = await this.baseOf(dir, p);
    const head = `origin/${base}`;
    const tag = await this.git(dir, 'describe', '--tags', '--abbrev=0', '--match', `${s.tagPrefix}[0-9]*`, head).catch(() => '');
    const log = await this.git(dir, 'log', '--format=%s%x1f%b%x1e', '-n', '300', tag ? `${tag}..${head}` : head);
    const entries = log.split('\x1e').map((e) => e.trim()).filter(Boolean).map((e) => {
      const [subject, body = ''] = e.split('\x1f');
      return { subject: subject.trim(), body: body.trim() };
    });
    const subjects = entries.map((e) => e.subject);
    if (!subjects.length) throw err(409, `Nothing was merged into ${base} since ${tag}`);
    const numbers = prNumbers(subjects);
    // Without GitHub, a merge commit's body holds its pull request's title.
    let prs = entries
      .map((e) => [/^Merge pull request #(\d+)\b/.exec(e.subject)?.[1], e.body.split('\n')[0]])
      .filter(([n, title]) => n && title)
      .map(([n, title]) => ({ number: Number(n), title: clip(title, 200), url: null, body: '', labels: [] }));
    if (numbers.length && !process.env.AGENTMGR_NO_GH) {
      const since = tag ? (await this.git(dir, 'log', '-1', '--format=%cI', tag)).slice(0, 10) : null;
      const found = JSON.parse((await this.gh(dir, 'pr', 'list', '--state', 'merged', '--base', base, '--limit', '200', ...(since ? ['--search', `merged:>=${since}`] : []), '--json', 'number,title,body,url,labels').catch(() => '[]')) || '[]');
      if (found.length) prs = found.filter((x) => numbers.includes(x.number)).slice(0, MAX_PRS).map((x) => ({ number: x.number, title: clip(x.title, 200), url: x.url, body: clip(x.body, 1500), labels: (x.labels ?? []).map((l) => l.name).filter(Boolean) }));
    }
    const known = new Set(prs.map((x) => x.number));
    const commits = subjects.filter((x) => !/^Merge (pull request|branch)\b/.test(x) && !known.has(Number(/\(#(\d+)\)\s*$/.exec(x)?.[1])));
    const prev = [tag && tag.slice(s.tagPrefix.length), await this.fileVersionAt(dir, head)].filter(semverOf).reduce((a, b) => (newer(b, a) ? b : a), null);
    let drafted = null;
    let by = null;
    if (this.write) {
      try {
        const reply = await this.write(notesPrompt({ project: p.name, prev: tag || null, prs, commits }));
        drafted = parseNotes(parseJsonReply(reply.text ?? reply));
        by = reply.by ?? null;
      } catch (e) {
        this.log(`release notes for ${p.name}: ${e.message}`);
      }
    }
    const notes = drafted?.notes ?? (prs.length ? prs.map((x) => `- ${x.title} (#${x.number})`) : commits.slice(0, 30).map((x) => `- ${x}`)).join('\n');
    const step = BUMPS.includes(bump) ? bump : drafted?.bump ?? guessBump([...prs.map((x) => x.title), ...commits]);
    const v = version ? String(version).trim() : nextVersion(prev, step);
    if (!semverOf(v)) throw err(400, 'The version: like 1.4.0');
    if (prev && !newer(v, prev)) throw err(400, `The version has to be after ${prev}`);
    const rel = { state: 'planned', version: v, prev, prevTag: tag || null, bump: step, notes, title: drafted?.title ?? '', base, prs: prs.map(({ body, ...x }) => x), commits: commits.length, by, plannedAt: new Date(this.now()).toISOString(), log: [] };
    this.note(rel, `Planned ${v}: ${plural(prs.length, 'pull request')}${commits.length ? `, ${plural(commits.length, 'commit')}` : ''} since ${tag || 'the start'}${by ? `; notes by ${by}` : ''}`);
    return this.save(p.key, rel);
  }

  /** Your changes to a planned release: the version, the notes. */
  edit(ref, { version, notes } = {}) {
    const p = this.project(ref);
    const rel = this.all[p.key];
    if (!rel || rel.state !== 'planned') throw err(409, 'Plan a release first');
    if (version !== undefined) {
      const v = String(version).trim();
      if (!semverOf(v)) throw err(400, 'The version: like 1.4.0');
      if (rel.prev && !newer(v, rel.prev)) throw err(400, `The version has to be after ${rel.prev}`);
      rel.version = v;
    }
    if (notes !== undefined) {
      const n = String(notes).trim();
      if (!n) throw err(400, 'The notes are empty');
      if (n.length > 20_000) throw err(400, 'The notes: at most 20000 characters');
      rel.notes = n;
    }
    return this.save(p.key, rel);
  }

  /** Your approval: the pull request, its checks, merge, tag, GitHub release and publish follow. */
  start(ref) {
    const p = this.project(ref);
    const rel = this.all[p.key];
    if (!rel || rel.state !== 'planned') throw err(409, 'Plan a release first');
    if (process.env.AGENTMGR_NO_GH) throw err(400, 'A release needs gh, which is turned off here (AGENTMGR_NO_GH)');
    const s = this.settings(p.key);
    Object.assign(rel, { state: 'opening', startedAt: new Date(this.now()).toISOString(), approved: { publish: s.publish, labels: s.labels, mergeMethod: s.mergeMethod }, reruns: {}, error: null });
    this.note(rel, `Started by you${s.publish ? `; publish with "${s.publish}"` : '; nothing to publish'}`);
    this.save(p.key, rel);
    this.advance(p.key);
    return this.view(p.key);
  }

  /** A step that failed, or checks that failed: once more from there. */
  retry(ref) {
    const p = this.project(ref);
    const rel = this.all[p.key];
    if (!rel || !['failed', 'waiting'].includes(rel.state)) throw err(409, 'There is nothing to retry');
    rel.state = rel.step ?? 'opening';
    if (rel.state === 'checks') Object.assign(rel, { reruns: {}, rerunAt: null });
    Object.assign(rel, { error: null, leftovers: [] });
    this.note(rel, 'Retried by you');
    this.save(p.key, rel);
    this.advance(p.key);
    return this.view(p.key);
  }

  /** Stop. Before the merge its pull request is closed; after it, nothing is undone. */
  async cancel(ref) {
    const p = this.project(ref);
    const rel = this.all[p.key];
    if (!rel) throw err(404, 'No release to cancel');
    if (rel.pr?.url && !rel.mergedAt) await this.gh(this.repoDir(p), 'pr', 'close', rel.pr.url, '--delete-branch').catch((e) => this.log(`release: closing ${rel.pr.url}: ${e.message}`));
    await this.cleanup(p, rel);
    return this.save(p.key, null);
  }

  /** Every minute: each release under way takes its next step. */
  async tick() {
    if (held()) return;
    for (const key of Object.keys(this.all)) if (ACTIVE.has(this.all[key].state)) await this.advance(key);
  }

  async advance(key) {
    if (this.busy.has(key) || held()) return;
    this.busy.add(key);
    try {
      // Steps that finish at once run on; one that waits (checks, the registry) returns.
      for (let i = 0; i < STEPS.length + 1; i++) {
        const rel = this.all[key];
        if (!rel || !ACTIVE.has(rel.state)) return;
        const was = rel.state;
        try {
          await this[`step_${was}`](this.projects().find((x) => x.key === key), rel);
        } catch (e) {
          // A network blip is tried again on the next tick, a few times; publishing is not, since it
          // may have gone through.
          const tries = (rel.tries ??= {});
          if (was !== 'publishing' && transient(e.message) && (tries[was] ?? 0) < MAX_TRIES) {
            tries[was] = (tries[was] ?? 0) + 1;
            this.note(rel, `${STEPS.find(([k]) => k === was)[1]}: ${clip(e.message, 200)}; trying again in a minute (${tries[was]} of ${MAX_TRIES})`);
            this.save(key, rel);
            return;
          }
          Object.assign(rel, { step: was, state: 'failed', error: clip(e.message, 600) });
          this.note(rel, `${STEPS.find(([k]) => k === was)[1]}: failed: ${clip(e.message, 300)}`);
          this.log(`release ${rel.version}: ${was}: ${e.message}`);
        }
        if (this.all[key] && this.all[key].state !== was) this.all[key].tries = {};
        this.save(key, this.all[key]);
        if (this.all[key]?.state === was) return;
      }
    } finally {
      this.busy.delete(key);
    }
  }

  workdir(p, rel) {
    return path.join(this.dir, `${String(p.shortcut || p.key).replace(/[^\w.-]+/g, '_').slice(-40)}-${rel.version}`);
  }

  async step_opening(p, rel) {
    const dir = this.repoDir(p);
    const s = this.settings(p.key);
    const wt = this.workdir(p, rel);
    const branch = `release-${rel.version}`;
    await this.git(dir, 'fetch', 'origin', '--tags', '--prune');
    if (fs.existsSync(wt)) await this.git(dir, 'worktree', 'remove', '--force', wt).catch(() => fs.rmSync(wt, { recursive: true, force: true }));
    fs.mkdirSync(this.dir, { recursive: true });
    await this.git(dir, 'worktree', 'add', '--force', '-B', branch, wt, `origin/${rel.base}`);
    rel.worktree = wt;
    const changed = [];
    for (const f of VERSION_FILES) {
      const file = path.join(wt, f);
      if (!fs.existsSync(file)) continue;
      const next = withVersion(f, fs.readFileSync(file, 'utf8'), rel.version);
      if (next !== null) {
        fs.writeFileSync(file, next);
        changed.push(f);
      }
    }
    if (s.changelog) {
      const file = path.join(wt, s.changelog);
      if (fs.existsSync(file) || !changed.length) {
        fs.writeFileSync(file, changelogWith(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', rel.version, localDay(new Date(this.now())), rel.notes));
        changed.push(s.changelog);
      }
    }
    await this.git(wt, 'add', '--', ...changed);
    await this.git(wt, 'commit', '-m', `Release ${rel.version}`);
    await this.git(wt, 'push', '--force-with-lease', '-u', 'origin', branch);
    rel.files = changed;
    const body = [`Release ${rel.version}.`, '', rel.notes, '', `_Opened by AI Agent Manager on your approval; it merges, tags and ${rel.approved?.publish ? 'publishes' : 'releases'} when the checks pass._`].join('\n');
    const labels = (rel.approved?.labels ?? []).flatMap((l) => ['--label', l]);
    // Retried after it was opened: the same pull request.
    const open = JSON.parse((await this.gh(wt, 'pr', 'list', '--head', branch, '--state', 'open', '--json', 'url').catch(() => '[]')) || '[]')[0]?.url;
    const url = open ?? (await this.gh(wt, 'pr', 'create', '--base', rel.base, '--head', branch, '--title', `Release ${rel.version}`, '--body', body, ...labels)).split('\n').find((l) => /\/pull\/\d+/.test(l))?.trim();
    if (!url) throw new Error('gh did not say where the pull request is');
    rel.pr = { url, number: Number(/\/pull\/(\d+)/.exec(url)[1]), openedAt: new Date(this.now()).toISOString() };
    this.note(rel, `Opened ${url}${rel.approved?.labels?.length ? ` (${rel.approved.labels.join(', ')})` : ''}: ${changed.join(', ')}`);
    rel.state = 'checks';
  }

  async step_checks(p, rel) {
    const s = this.settings(p.key);
    const pr = JSON.parse(await this.gh(this.repoDir(p), 'pr', 'view', rel.pr.url, '--json', 'state,mergeable,statusCheckRollup'));
    if (pr.state === 'MERGED') return Object.assign(rel, { state: 'merging' });
    if (pr.state === 'CLOSED') throw new Error('The release pull request was closed');
    const c = checksOf(pr.statusCheckRollup);
    rel.checks = { ...c, at: new Date(this.now()).toISOString() };
    if (pr.mergeable === 'CONFLICTING') {
      Object.assign(rel, { state: 'waiting', step: 'checks', error: `${rel.base} changed and the release pull request conflicts with it: resolve it, then Retry` });
      return this.note(rel, 'Waiting for you: a conflict');
    }
    if (c.state === 'running') return;
    if (c.state === 'none') {
      if (this.now() - Date.parse(rel.pr.openedAt) < NO_CHECKS_MS) return;
      this.note(rel, 'No checks ran: merging');
      return Object.assign(rel, { state: 'merging' });
    }
    if (c.state === 'passed') {
      // A cancelled duplicate was started again (clearLeftover): wait until it is through.
      if (rel.leftoverAt) {
        const begun = !c.leftover.some((r) => rel.leftovers?.includes(r));
        if (c.unfinished || (!begun && this.now() - Date.parse(rel.leftoverAt) < RERUN_WAIT_MS)) return;
        rel.leftoverAt = null;
      }
      this.note(rel, `All ${plural(c.total, 'check')} passed`);
      return Object.assign(rel, { state: 'merging' });
    }
    // Failed or cancelled: run again, twice at most per run, before it is anyone's problem. A run
    // just started again still shows its old result for a while: give it time to begin.
    if (rel.rerunAt && this.now() - Date.parse(rel.rerunAt) < RERUN_WAIT_MS) return;
    const again = [...new Set(c.failed.map((f) => f.run).filter(Boolean))].filter((r) => (rel.reruns[r] ?? 0) < s.maxReruns);
    if (again.length) {
      for (const r of again) {
        await this.gh(this.repoDir(p), 'run', 'rerun', r, '--failed');
        rel.reruns[r] = (rel.reruns[r] ?? 0) + 1;
      }
      rel.rerunAt = new Date(this.now()).toISOString();
      return this.note(rel, `Ran again: ${c.failed.map((f) => `${f.name} (${f.result.toLowerCase()})`).join(', ')}`);
    }
    Object.assign(rel, { state: 'waiting', step: 'checks', error: `Still failing after ${s.maxReruns === 1 ? '1 retry' : `${s.maxReruns} retries`}: ${c.failed.map((f) => f.name).join(', ')}` });
    this.note(rel, `Waiting for you: ${rel.error}`);
  }

  async step_merging(p, rel) {
    const dir = this.repoDir(p);
    const pr = JSON.parse(await this.gh(dir, 'pr', 'view', rel.pr.url, '--json', 'state,mergeCommit'));
    if (pr.state !== 'MERGED') {
      // Not gh's --delete-branch: it deletes the local branch too, and with it the worktree it is
      // checked out in, which publishing still needs. The branch on GitHub is deleted below.
      try {
        await this.gh(dir, 'pr', 'merge', rel.pr.url, `--${rel.approved?.mergeMethod ?? 'merge'}`);
      } catch (e) {
        if (refusedByRules(e.message) && (await this.clearLeftover(p, rel, e))) return;
        throw e;
      }
      Object.assign(pr, JSON.parse(await this.gh(dir, 'pr', 'view', rel.pr.url, '--json', 'state,mergeCommit')));
      await this.git(dir, 'push', 'origin', '--delete', `release-${rel.version}`).catch((e) => this.log(`release ${rel.version}: deleting its branch: ${e.message}`));
    }
    if (pr.state !== 'MERGED' || !pr.mergeCommit?.oid) throw new Error('GitHub has not merged it');
    Object.assign(rel, { mergedAt: new Date(this.now()).toISOString(), mergeCommit: pr.mergeCommit.oid, state: 'tagging' });
    this.note(rel, `Merged into ${rel.base} (${pr.mergeCommit.oid.slice(0, 7)})`);
  }

  /**
   * GitHub refused the merge though the latest run of every check passed. Opening a pull request
   * with a label starts two runs of a workflow; when one cancels the other, the branch's rules may
   * count the cancelled one. Run it again, once, and go back to waiting for the checks: the rule is
   * met, never overridden. One run at a time, and only when nothing is running, since two runs of
   * one pull request may cancel each other. False when that isn't the reason.
   */
  async clearLeftover(p, rel, refusal) {
    const dir = this.repoDir(p);
    const pr = JSON.parse(await this.gh(dir, 'pr', 'view', rel.pr.url, '--json', 'state,reviewDecision,statusCheckRollup'));
    if (pr.state !== 'OPEN' || ['REVIEW_REQUIRED', 'CHANGES_REQUESTED'].includes(pr.reviewDecision)) return false;
    const c = checksOf(pr.statusCheckRollup);
    const run = c.leftover.find((r) => !rel.leftovers?.includes(r));
    if (c.state !== 'passed' || c.unfinished || !run) return false;
    try {
      await this.gh(dir, 'run', 'rerun', run, '--failed');
    } catch (e) {
      if (transient(e.message)) throw e;
      throw new Error(`${clip(refusal.message, 300)} It still counts a cancelled run (${run}), which could not be run again: ${clip(e.message, 200)}`);
    }
    (rel.leftovers ??= []).push(run);
    Object.assign(rel, { state: 'checks', leftoverAt: new Date(this.now()).toISOString() });
    this.note(rel, 'GitHub refused the merge: it still counts a duplicate run that was cancelled. Running that one again, then merging');
    return true;
  }

  async step_tagging(p, rel) {
    const s = this.settings(p.key);
    const wt = rel.worktree && fs.existsSync(rel.worktree) ? rel.worktree : this.repoDir(p);
    const tag = `${s.tagPrefix}${rel.version}`;
    await this.git(wt, 'fetch', 'origin', '--tags');
    const there = await this.git(wt, 'rev-parse', '-q', '--verify', `refs/tags/${tag}^{commit}`).catch(() => '');
    if (there && there !== rel.mergeCommit) throw new Error(`The tag ${tag} is already on another commit (${there.slice(0, 7)})`);
    if (!there) {
      await this.git(wt, 'tag', tag, rel.mergeCommit);
      await this.git(wt, 'push', 'origin', `refs/tags/${tag}`);
    }
    rel.tag = tag;
    const notesFile = path.join(os.tmpdir(), `agentmgr-release-${process.pid}-${rel.version}.md`);
    fs.writeFileSync(notesFile, rel.notes);
    try {
      const out = await this.gh(wt, 'release', 'view', tag, '--json', 'url').catch(() => '');
      rel.releaseUrl = out ? JSON.parse(out).url : (await this.gh(wt, 'release', 'create', tag, '--title', rel.version, '--notes-file', notesFile, '--verify-tag')).split('\n').find((l) => /^https?:/.test(l))?.trim() ?? null;
    } finally {
      fs.rmSync(notesFile, { force: true });
    }
    this.note(rel, `Tagged ${tag}${rel.releaseUrl ? ` and released: ${rel.releaseUrl}` : ''}`);
    rel.state = 'publishing';
  }

  async step_publishing(p, rel) {
    const cmd = rel.approved?.publish;
    if (!cmd) {
      this.note(rel, 'Nothing to publish (no publish command)');
      return this.finish(p, rel);
    }
    // At the tag, in the release worktree (made again if it went missing).
    let wt = rel.worktree;
    if (!wt || !fs.existsSync(wt)) {
      wt = this.workdir(p, rel);
      const dir = this.repoDir(p);
      await this.git(dir, 'worktree', 'prune');
      fs.rmSync(wt, { recursive: true, force: true });
      await this.git(dir, 'fetch', 'origin', '--tags');
      await this.git(dir, 'worktree', 'add', '--force', '--detach', wt, rel.tag);
      rel.worktree = wt;
    }
    await this.git(wt, 'checkout', '--detach', rel.tag);
    try {
      const out = await this.exec('/bin/sh', ['-c', cmd], { cwd: wt, timeout: 15 * 60_000 });
      rel.published = { at: new Date(this.now()).toISOString(), tail: clip(String(out).split('\n').slice(-6).join('\n'), 800) };
    } catch (e) {
      throw new Error(`"${cmd}" failed: ${clip(e.message, 500)}`);
    }
    this.note(rel, `Ran "${cmd}"`);
    const pkg = this.npmName(wt);
    if (!pkg) return this.finish(p, rel);
    Object.assign(rel, { state: 'verifying', npm: { name: pkg, since: new Date(this.now()).toISOString() } });
  }

  npmName(wt) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(wt, 'package.json'), 'utf8'));
      return !j.private && typeof j.name === 'string' ? j.name : null;
    } catch {
      return null;
    }
  }

  async step_verifying(p, rel) {
    const tags = await this.registry(rel.npm.name).catch(() => null);
    rel.npm.latest = tags?.latest ?? rel.npm.latest ?? null;
    rel.npm.checkedAt = new Date(this.now()).toISOString();
    if (tags?.latest === rel.version) {
      this.note(rel, `${rel.npm.name}@${rel.version} is the latest on npm`);
      return this.finish(p, rel);
    }
    if (this.now() - Date.parse(rel.npm.since) > REGISTRY_WAIT_MS) {
      this.note(rel, `Not seen as the latest on npm after 48 hours (latest: ${rel.npm.latest ?? 'unknown'})`);
      return this.finish(p, rel);
    }
  }

  async finish(p, rel) {
    rel.state = 'done';
    rel.doneAt = new Date(this.now()).toISOString();
    await this.cleanup(p, rel);
    const done = (this.store.data.releasesDone ??= {});
    done[p.key] = { version: rel.version, tag: rel.tag, pr: rel.pr?.url ?? null, releaseUrl: rel.releaseUrl ?? null, npm: rel.npm ?? null, doneAt: rel.doneAt };
  }

  async cleanup(p, rel) {
    if (!rel.worktree) return;
    const dir = this.dirOf(p);
    if (dir && fs.existsSync(dir)) await this.git(dir, 'worktree', 'remove', '--force', rel.worktree).catch(() => {});
    fs.rmSync(rel.worktree, { recursive: true, force: true });
    rel.worktree = null;
  }

  /** Today: a release waiting for you (failing checks, a failed step, or npm waiting for your approval). */
  todayItems() {
    const out = [];
    for (const [key, rel] of Object.entries(this.all)) {
      const name = this.projects().find((x) => x.key === key)?.name ?? key;
      if (['failed', 'waiting'].includes(rel.state)) out.push({ id: `release:${key}`, kind: 'release', label: 'Release', title: `${name} ${rel.version}: ${rel.error ?? 'waiting for you'}`, why: 'A release you started is waiting for you', score: 30, project: key });
      else if (rel.state === 'verifying' && this.now() - Date.parse(rel.npm?.since ?? 0) > 2 * 60_000) out.push({ id: `release:${key}`, kind: 'release', label: 'Release', title: `${name} ${rel.version}: published; approve it on npm if it asks for your second factor`, why: `npm's latest is still ${rel.npm?.latest ?? 'the old version'}`, score: 40, project: key });
    }
    return out;
  }
}

/** An npm package's dist-tags from the public registry, or null. */
export async function npmTags(name) {
  const res = await fetch(`https://registry.npmjs.org/-/package/${name.replace('/', '%2f')}/dist-tags`, { signal: AbortSignal.timeout(15_000) });
  return res.ok ? res.json() : null;
}
