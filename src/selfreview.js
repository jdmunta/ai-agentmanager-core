// Performance review: a draft of your own (self) performance review for a year, a half or a quarter, in the sections
// a review form asks for: accomplishments and contributions, roadblocks and solutions, company
// values, strengths and development areas, and an overall rating.
//
// Your inputs, kept in config.json ("selfReview"): your company's values, its rating scale, the
// emails you commit with, extra folders to look in, and whether to ask GitHub. The facts come from
// what is on this computer, with no model call:
//   git history     your commits in every repository this computer knows (the agents' folders,
//                   the repo cache, and the folders you add), over the whole period
//   GitHub          the pull requests you merged, and the ones you reviewed (gh, when allowed)
//   the app         pull requests merged, tasks finished, bugs fixed, what got in the way and how it
//                   was solved, what held up after merging, outcomes measured after shipping
//   other computers facts exported there ("Export this computer's facts") and added here; nothing
//                   goes through the hub or the network
// From these it writes the review with the evidence only, then, when asked, one tool-less call on
// your own engine words a first draft from the same facts. The rating is a suggestion with its
// reasons; you pick it. Work that is kept private (private.js) is counted, not described. It is a
// draft for you: nothing is sent to anyone.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths, saveConfig } from './config.js';
import { parseJsonReply } from './brief.js';
import { keptPrivate } from './private.js';
import { ghBin } from './tracker.js';
import { TEST_FILE } from './traceability.js';
import { areaOf } from './weekly.js';

const DAY = 86_400_000;
const PRIVATE = '(kept private)';
const MAX_COMMITS = 4000; // per repository and period
const BULK = 5000; // lines in one commit past which it is an import or generated code, not lines written
const SAMPLES = 700; // commit subjects given to the model, over all repositories
const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (s, n = 160) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lines = (s) => String(s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const inRange = (iso, p) => {
  const t = Date.parse(iso);
  return t >= p.start && t < p.end;
};
// Not counted as lines written: lock files, vendored and built code.
const NOT_WRITTEN = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum|composer\.lock|Gemfile\.lock)$|(^|\/)(node_modules|vendor|dist|build|\.next)\/|\.min\.(js|css)$|\.map$/;

// ---------------------------------------------------------------- the period

/**
 * A period from its key: "2026" (the calendar year), "2026-H1" or "2026-H2", "2026-Q1" to "2026-Q4".
 * { key, kind, start, end, label }.
 */
export function periodOf(key) {
  const m = /^(\d{4})(?:-(H[12]|Q[1-4]))?$/.exec(String(key ?? '').trim().toUpperCase());
  if (!m) throw err(400, 'The period is a year ("2026"), a half ("2026-H2") or a quarter ("2026-Q4")');
  const y = Number(m[1]);
  const part = m[2] ?? '';
  const [from, months, kind, label] = !part ? [0, 12, 'year', String(y)] : part[0] === 'H' ? [(Number(part[1]) - 1) * 6, 6, 'half', `${part[1] === '1' ? 'First' : 'Second'} half of ${y}`] : [(Number(part[1]) - 1) * 3, 3, 'quarter', `Q${part[1]} ${y}`];
  return { key: part ? `${y}-${part}` : String(y), kind, start: new Date(y, from, 1).getTime(), end: new Date(y, from + months, 1).getTime(), label };
}

/** The periods to choose from, newest first: this year and the two before; none that has not started. */
export function periodChoices(t = Date.now()) {
  const y = new Date(t).getFullYear();
  const out = [];
  for (const year of [y, y - 1, y - 2]) {
    for (const k of [String(year), `${year}-H2`, `${year}-H1`, `${year}-Q4`, `${year}-Q3`, `${year}-Q2`, `${year}-Q1`]) {
      const p = periodOf(k);
      if (p.start <= t) out.push({ key: p.key, label: p.label, kind: p.kind, current: t < p.end });
    }
  }
  return out;
}

/** The default: the last year that ended, unless this year is nearly over (November on). */
export function defaultPeriod(t = Date.now()) {
  const d = new Date(t);
  return String(d.getMonth() >= 10 ? d.getFullYear() : d.getFullYear() - 1);
}

// ---------------------------------------------------------------- your inputs

export const SETTINGS_DEFAULTS = { values: '', scale: '', emails: [], githubUsers: [], folders: [], github: true };

/** Your inputs from config.json, tidied. */
export function settingsOf(config = {}) {
  const s = { ...SETTINGS_DEFAULTS, ...config.selfReview };
  const list = (v) => (Array.isArray(v) ? v : lines(v)).map((x) => String(x).trim()).filter(Boolean);
  return { values: String(s.values ?? ''), scale: String(s.scale ?? ''), emails: list(s.emails), githubUsers: list(s.githubUsers), folders: list(s.folders), github: s.github !== false };
}

/** What was sent, checked: { values, scale, emails, folders, github }. Throws with a status. */
export function cleanSettings(input = {}, prev = SETTINGS_DEFAULTS) {
  const out = { ...prev };
  const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\n,]/)).map((x) => String(x).trim()).filter(Boolean);
  if ('values' in input) out.values = String(input.values ?? '').trim();
  if ('scale' in input) out.scale = String(input.scale ?? '').trim();
  if ('emails' in input) out.emails = [...new Set(list(input.emails).map((e) => e.toLowerCase()))];
  if ('githubUsers' in input) out.githubUsers = [...new Set(list(input.githubUsers).map((u) => u.replace(/^@/, '')))];
  if ('folders' in input) out.folders = [...new Set(list(input.folders))];
  if ('github' in input) out.github = input.github === true || input.github === 'on';
  if (out.values.length > 6000) throw err(400, 'Company values: at most 6000 characters');
  if (out.scale.length > 2000) throw err(400, 'Rating scale: at most 2000 characters');
  if (out.emails.length > 20) throw err(400, 'At most 20 commit emails');
  if (out.emails.some((e) => e.length > 200 || /\s/.test(e))) throw err(400, 'A commit email has no spaces');
  if (out.githubUsers.length > 10) throw err(400, 'At most 10 GitHub users');
  if (out.githubUsers.some((u) => !/^[A-Za-z0-9](?:[A-Za-z0-9-_]{0,38})$/.test(u))) throw err(400, 'A GitHub user is a login, like octocat');
  if (out.folders.length > 50) throw err(400, 'At most 50 folders');
  return out;
}

/** Company values, one a line: "Customer first: we start from the customer" → { name, about }. */
export function valuesOf(text) {
  return lines(text)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, ''))
    .filter(Boolean)
    .slice(0, 20)
    .map((l) => {
      const m = /^([^:–—]{1,80}?)\s*[:–—]\s*(.+)$/.exec(l);
      return m ? { name: m[1].trim(), about: m[2].trim() } : { name: l, about: '' };
    });
}

/** The rating scale, one level a line, best first: "Exceeds expectations", "5 - Outstanding". */
export const scaleOf = (text) => lines(text).map((l) => l.replace(/^[-*•]\s*/, '')).filter(Boolean).slice(0, 10);

// ---------------------------------------------------------------- git

const exec = (cmd, args, { cwd, timeout = 120_000, env = {} } = {}) =>
  new Promise((resolve, reject) => execFile(cmd, args, { cwd, timeout, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GIT_NO_LAZY_FETCH: '1', ...env } }, (e, stdout, stderr) => (e ? reject(Object.assign(e, { stderr })) : resolve(String(stdout)))));
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The repository a folder is in, once: its shared .git folder, its top folder and its name. */
async function repoAt(dir) {
  try {
    const out = await exec('git', ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'], { cwd: dir, timeout: 15_000 });
    const [common, top] = out.trim().split('\n');
    const remote = await exec('git', ['remote', 'get-url', 'origin'], { cwd: dir, timeout: 15_000 }).then((s) => s.trim(), () => '');
    const name = remote ? remote.replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/') : path.basename(common.endsWith('/.git') ? path.dirname(common) : common.replace(/\.git$/, ''));
    // A partial clone (the app's repo cache) has no file contents to count lines from without fetching them.
    const partial = (await exec('git', ['config', '--get', 'remote.origin.promisor'], { cwd: dir, timeout: 15_000 }).catch(() => '')).trim() === 'true';
    return { id: fs.realpathSync(common), dir: top, remote: remote.replace(/^https:\/\/[^@/]+@/, 'https://'), name, partial };
  } catch {
    return null;
  }
}

/** The folders to look in: each given folder, or the repositories one level inside it. */
export async function findRepos(dirs) {
  const seen = new Map();
  const add = async (d) => {
    const r = await repoAt(d);
    if (r && !seen.has(r.id)) seen.set(r.id, r);
    return Boolean(r);
  };
  for (const d of dirs) {
    if (!d || !fs.existsSync(d)) continue;
    if (await add(d)) continue;
    let kids = [];
    try {
      kids = fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules');
    } catch {
      continue;
    }
    for (const k of kids.slice(0, 200)) await add(path.join(d, k.name));
  }
  return [...seen.values()];
}

/**
 * Parse `git log --numstat` with a "\x1e<sha>\x1f<date>\x1f<email>\x1f<subject>" header per commit:
 * [{ sha, date, email, subject, files, added, removed, tests, areas }].
 */
export function parseLog(text) {
  const out = [];
  for (const chunk of String(text).split('\x1e').slice(1)) {
    const [head, ...rest] = chunk.split('\n');
    const [sha, date, email, subject] = head.split('\x1f');
    const c = { sha, date: new Date(date).toISOString(), email: String(email ?? '').toLowerCase(), subject: clip(subject, 200), files: 0, added: 0, removed: 0, tests: 0, areas: [] };
    const areas = {};
    for (const l of rest) {
      if (!l.trim()) continue;
      // "<added>\t<removed>\t<file>" from --numstat; a bare file name from --name-only (no line counts).
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(l);
      if (!m) c.added = c.removed = null;
      const raw = m ? m[3] : l.trim();
      const file = raw.includes(' => ') ? raw.replace(/\{([^}]*) => ([^}]*)\}/, '$2').replace(/^.* => /, '') : raw;
      c.files++;
      if (TEST_FILE.test(file)) c.tests++;
      if (m && c.added !== null && !NOT_WRITTEN.test(file)) {
        c.added += m[1] === '-' ? 0 : Number(m[1]);
        c.removed += m[2] === '-' ? 0 : Number(m[2]);
      }
      areas[areaOf(file)] = (areas[areaOf(file)] ?? 0) + 1;
    }
    c.areas = Object.entries(areas).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => a);
    out.push(c);
  }
  return out;
}

/** Your commits in one repository over the period, on any branch, without merges. */
export async function commitsIn(repo, emails, p) {
  if (!emails.length) return [];
  const args = ['log', '--branches', '--remotes', '--tags', '--no-merges', '--regexp-ignore-case', `--since=${new Date(p.start).toISOString()}`, `--until=${new Date(p.end).toISOString()}`, `--max-count=${MAX_COMMITS}`, repo.partial ? '--name-only' : '--numstat', '--format=%x1e%H%x1f%aI%x1f%ae%x1f%s'];
  for (const e of emails) args.push(`--author=${reEscape(e)}`);
  const text = await exec('git', args, { cwd: repo.dir }).catch(() => '');
  return parseLog(text).filter((c) => inRange(c.date, p) && !/^agentmgr checkpoint/.test(c.subject));
}

// ---------------------------------------------------------------- GitHub

/** A remote's host and "owner/repo": https://host/o/r(.git) or git@host:o/r(.git); else null. */
export function repoRef(url) {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?git@)([^/:]+)[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(String(url ?? '').trim());
  return m ? { host: m[1].toLowerCase(), name: m[2] } : null;
}

const day = (t) => new Date(t).toISOString().slice(0, 10);
const ghCommit = (sha, date, email, message) => ({ sha, date: new Date(date).toISOString(), email: String(email ?? '').toLowerCase(), subject: clip(String(message ?? '').split('\n')[0], 200), files: 0, added: null, removed: null, tests: 0, areas: [] });

/** Run gh on a host (GH_HOST), answering its output. */
export const ghRun = (args, host, { bin = ghBin() } = {}) => exec(bin, args, { timeout: 120_000, env: host && host !== 'github.com' ? { GH_HOST: host } : {} });

/**
 * From GitHub, over the period, on github.com and the hosts of `repos`: the pull requests each of
 * your GitHub users merged and reviewed, and your commits. Searching commits by the thousand trips
 * GitHub's limits, so the repositories are found first (the agents' `repos`, those of your merged
 * pull requests, those you pushed to in the period, and one small search per user and email),
 * then each one's commits by each user and email are listed with the API, a few at a time, from its
 * default branch (so a stale copy on this computer does not cut the history short).
 * `users`: logins (none: the one gh is signed in as on each host). Errors are kept, not thrown.
 */
export async function githubFacts(p, { users = [], emails = [], repos = [], run = ghRun, pace = 2500, backoff = 60_000, maxRepos = 150, parallel = 4 } = {}) {
  const none = { asked: false, error: null, errors: [], users: {}, merged: [], reviewed: [], repos: [] };
  if (process.env.AGENTMGR_NO_GH) return { ...none, error: 'GitHub is off here (AGENTMGR_NO_GH)' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hosts = [...new Set(['github.com', ...repos.map((r) => r.host)])];
  const errors = [];
  const merged = new Map();
  const reviewed = new Map();
  const out = [];
  const usersBy = {};
  const since = new Date(p.start).toISOString();
  const until = new Date(p.end).toISOString();
  for (const host of hosts) {
    // Searches are paced (GitHub allows few a minute); told to slow down, wait and try again, twice.
    let last = 0;
    const call = async (args) => {
      for (let tries = 0; ; tries++) {
        if (args[0] === 'search') {
          await sleep(Math.max(0, last + pace - Date.now()));
          last = Date.now();
        }
        try {
          return await run(args, host);
        } catch (e) {
          const why = clip(String(e.stderr || e.message).trim().split('\n')[0], 200);
          if (/rate limit/i.test(why) && tries < 2) {
            await sleep(backoff);
            continue;
          }
          if (!errors.includes(`${host}: ${why}`)) errors.push(`${host}: ${why}`);
          return null;
        }
      }
    };
    const json = async (args) => {
      const o = await call(args);
      return o ? JSON.parse(o) : [];
    };
    let logins = users;
    let me = null;
    me = (await call(['api', 'user', '--jq', '.login']))?.trim() || null;
    if (!logins.length) logins = me ? [me] : [];
    usersBy[host] = logins;
    const names = new Map(); // lower → owner/repo
    const note = (name) => name && !names.has(name.toLowerCase()) && names.set(name.toLowerCase(), name);
    for (const r of repos.filter((x) => x.host === host)) note(r.name);
    // Pull requests: merged by you, and others' you reviewed.
    const range = `${day(p.start)}..${day(p.end - DAY)}`;
    const pr = (x) => ({ title: clip(x.title, 200), url: x.url, repo: x.repository?.nameWithOwner ?? '', date: x.closedAt, author: x.author?.login ?? '' });
    for (const login of logins) {
      for (const x of await json(['search', 'prs', '--author', login, '--merged-at', range, '--limit', '1000', '--json', 'title,url,repository,closedAt,author'])) {
        merged.set(x.url, pr(x));
        note(x.repository?.nameWithOwner);
      }
      for (const x of await json(['search', 'prs', '--reviewed-by', login, '--merged-at', range, '--limit', '1000', '--json', 'title,url,repository,closedAt,author'])) reviewed.set(x.url, pr(x));
    }
    // Repositories pushed to in the period: yours and your organizations' (the signed-in user), others' public ones.
    for (const login of logins) {
      const list = login === me ? ['api', 'user/repos', '-X', 'GET', '-f', 'affiliation=owner,collaborator,organization_member', '-f', 'sort=pushed', '-f', 'per_page=100', '--paginate', '--jq', '.[] | [.full_name, .pushed_at] | @tsv'] : ['api', `users/${login}/repos`, '-X', 'GET', '-f', 'sort=pushed', '-f', 'per_page=100', '--paginate', '--jq', '.[] | [.full_name, .pushed_at] | @tsv'];
      for (const l of lines(await call(list))) {
        const [name, pushed] = l.split('\t');
        if (Date.parse(pushed) >= p.start) note(name);
      }
    }
    // One small search per user and email, for repositories none of the above names.
    for (const who of [...logins.map((l) => ['--author', l]), ...emails.map((e) => ['--author-email', e])]) {
      for (const x of await json(['search', 'commits', ...who, '--author-date', range, '--limit', '100', '--json', 'repository'])) note(x.repository?.fullName);
    }
    // Each repository's commits by each of you, a few repositories at a time.
    const queue = [...names.values()].slice(0, maxRepos);
    if (names.size > maxRepos) errors.push(`${host}: only the first ${maxRepos} of ${names.size} repositories were read`);
    const worker = async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        const commits = new Map();
        for (const who of [...logins, ...emails]) {
          const o = await call(['api', '-X', 'GET', `repos/${name}/commits`, '-f', `author=${who}`, '-f', `since=${since}`, '-f', `until=${until}`, '-f', 'per_page=100', '--paginate', '--jq', '.[] | select((.parents | length) <= 1) | [.sha, .commit.author.date, (.commit.author.email // ""), (.commit.message | split("\n")[0])] | @tsv']);
          for (const l of lines(o)) {
            const [sha, date, email, subject] = l.split('\t');
            const c = sha && date ? ghCommit(sha, date, email, subject) : null;
            if (c && inRange(c.date, p) && !/^agentmgr checkpoint/.test(c.subject)) commits.set(sha, c);
          }
        }
        if (commits.size) out.push({ name, remote: `https://${host}/${name}`, commits: [...commits.values()] });
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
  }
  for (const u of merged.keys()) reviewed.delete(u);
  return { asked: true, error: errors[0] ?? null, errors, users: usersBy, merged: [...merged.values()], reviewed: [...reviewed.values()], repos: out.sort((x, y) => x.name.localeCompare(y.name)) };
}

// ---------------------------------------------------------------- the app's record

/**
 * What the app recorded over the period. `events`: the work record; `agents`: [{ agent, project }];
 * `quality`: its items. Work kept private is counted, not described.
 */
export function appFacts({ p, events = [], agents = [], quality = [] }) {
  const hidden = new Set(agents.filter((x) => keptPrivate(x.agent)).map((x) => x.agent.id));
  const byId = new Map(agents.map((x) => [x.agent.id, x]));
  const row = (e) => (hidden.has(e.agent_id) ? null : { date: e.date, project: e.project || 'Other', title: clip(e.title, 200), link: e.link || null, bugs: e.bugs || '' });
  const mine = events.filter((e) => inRange(e.date, p));
  const of = (kind) => mine.filter((e) => e.event === kind).map(row).filter(Boolean);
  const merged = of('pr_merged');
  const mergedBy = new Set(mine.filter((e) => e.event === 'pr_merged').map((e) => e.agent_id));
  const finished = mine.filter((e) => e.event === 'agent_finished' && !mergedBy.has(e.agent_id)).map(row).filter(Boolean);
  const delivered = [];
  const told = new Set();
  for (const e of mine.filter((x) => (x.event === 'pr_merged' || x.event === 'agent_finished') && !hidden.has(x.agent_id))) {
    if (told.has(e.agent_id)) continue;
    told.add(e.agent_id);
    const a = byId.get(e.agent_id)?.agent;
    for (const d of a?.brief?.results?.delivered ?? []) delivered.push({ date: e.date, project: e.project || 'Other', text: clip(d, 220) });
  }
  // What got in the way: the blockers an agent's brief named, and whether the work got done after.
  const roadblocks = agents
    .filter(({ agent: a }) => !hidden.has(a.id) && (a.brief?.results?.blockers ?? []).length && inRange(a.brief?.updatedAt ?? a.createdAt, p))
    .map(({ agent: a, project }) => ({ date: a.brief.updatedAt ?? a.createdAt, project: project || 'Other', title: clip(String(a.intent ?? a.name).split('\n')[0], 160), blockers: a.brief.results.blockers.slice(0, 4).map((b) => clip(b, 220)), solved: a.brief?.status === 'done' || a.brief?.results?.outcome === 'done', how: clip(a.brief?.solution, 260) }));
  const q = quality.filter((it) => inRange(it.mergedAt, p));
  const afterwards = q
    .filter((it) => !hidden.has(it.agentId) && (it.incidents?.length || it.after?.reverted || it.after?.fixes?.length))
    .map((it) => ({ date: it.mergedAt, title: clip(it.title, 160), link: it.url, what: it.incidents?.length ? `caused ${plural(it.incidents.length, 'incident')}` : it.after?.reverted ? 'was reverted' : 'needed a fix afterwards' }));
  const outcomes = agents
    .filter(({ agent: a }) => a.outcome?.status === 'agreed' && a.outcome.verdict && a.outcome.after?.at && inRange(a.outcome.after.at, p) && !hidden.has(a.id))
    .map(({ agent: a }) => ({ date: a.outcome.after.at, title: clip(String(a.intent ?? a.name).split('\n')[0], 160), what: a.outcome.what, before: a.outcome.baseline?.value ?? null, after: a.outcome.after.value, target: `${a.outcome.op} ${a.outcome.target}`, verdict: a.outcome.verdict }));
  return {
    merged,
    finished,
    bugsFixed: of('bug_fixed'),
    filed: of('issue_filed'),
    delivered: delivered.slice(0, 300),
    roadblocks,
    afterwards,
    outcomes,
    held: { checked: q.length, problems: afterwards.length },
    keptPrivate: new Set(mine.filter((e) => hidden.has(e.agent_id)).map((e) => e.agent_id)).size,
  };
}

// ---------------------------------------------------------------- facts, joined

/** Join this computer's facts with others' (each { machine, repos, github, app }), counting each commit and pull request once. */
export function joinFacts(list, p) {
  const commits = new Map();
  const repos = new Map();
  const prs = new Map();
  const reviewed = new Map();
  const app = { merged: [], finished: [], bugsFixed: [], filed: [], delivered: [], roadblocks: [], afterwards: [], outcomes: [], held: { checked: 0, problems: 0 }, keptPrivate: 0, privateCommits: 0 };
  const seen = new Set();
  const once = (k) => (seen.has(k) ? false : (seen.add(k), true));
  const machines = [];
  for (const f of list) {
    machines.push({ machine: f.machine, gathered: f.gathered, imported: Boolean(f.imported) });
    for (const r of [...(f.repos ?? []), ...(f.github?.repos ?? [])]) {
      const key = r.remote ? r.name.toLowerCase() : `${f.machine}:${r.name}`;
      const repo = repos.get(key) ?? { name: r.name, remote: r.remote || '', commits: [] };
      for (const c of r.commits ?? []) {
        if (!inRange(c.date, p)) continue;
        const had = commits.get(c.sha);
        if (!had) commits.set(c.sha, (repo.commits.push(c), c));
        else if ((had.added === null && c.added !== null) || (!had.files && c.files)) Object.assign(had, { added: c.added, removed: c.removed, files: c.files, tests: c.tests, areas: c.areas });
      }
      repos.set(key, repo);
    }
    for (const x of f.github?.merged ?? []) if (inRange(x.date, p)) prs.set(x.url, x);
    for (const x of f.github?.reviewed ?? []) if (inRange(x.date, p)) reviewed.set(x.url, x);
    for (const k of ['merged', 'finished', 'bugsFixed', 'filed', 'delivered', 'roadblocks', 'afterwards', 'outcomes']) {
      for (const x of f.app?.[k] ?? []) if (inRange(x.date, p) && once(`${k}\n${x.link ?? ''}\n${x.title ?? x.text}`)) app[k].push(x);
    }
    app.held.checked += f.app?.held?.checked ?? 0;
    app.held.problems += f.app?.held?.problems ?? 0;
    app.keptPrivate += f.app?.keptPrivate ?? 0;
    app.privateCommits += f.privateCommits ?? 0;
  }
  for (const x of reviewed.keys()) if (prs.has(x)) reviewed.delete(x);
  return { period: p, machines, repos: [...repos.values()].filter((r) => r.commits.length), prs: [...prs.values()], reviewed: [...reviewed.values()], app, github: list.map((f) => f.github).filter(Boolean) };
}

/** The numbers behind the review: per repository and overall. */
export function totalsOf(j) {
  const repos = j.repos
    .map((r) => {
      const areas = {};
      const months = new Set();
      let added = 0;
      let removed = 0;
      let tests = 0;
      let counted = 0;
      for (const c of r.commits) {
        if (c.added !== null && c.added + c.removed <= BULK) {
          counted++;
          added += c.added;
          removed += c.removed;
        }
        if (c.tests) tests++;
        months.add(c.date.slice(0, 7));
        for (const a of c.areas) areas[a] = (areas[a] ?? 0) + 1;
      }
      const dates = r.commits.map((c) => c.date).sort();
      return { name: r.name, remote: r.remote, commits: r.commits.length, added, removed, linesOf: counted, withTests: tests, months: months.size, first: dates[0], last: dates.at(-1), areas: Object.entries(areas).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([area, n]) => ({ area, n })) };
    })
    .sort((a, b) => b.commits - a.commits);
  const sum = (k) => repos.reduce((n, r) => n + r[k], 0);
  const months = new Set(j.repos.flatMap((r) => r.commits.map((c) => c.date.slice(0, 7))));
  const prRepos = {};
  for (const x of j.prs) prRepos[x.repo] = (prRepos[x.repo] ?? 0) + 1;
  return {
    repos,
    commits: sum('commits'),
    added: sum('added'),
    removed: sum('removed'),
    withTests: sum('withTests'),
    activeMonths: months.size,
    prsMerged: j.prs.length,
    prRepos: Object.entries(prRepos).sort((a, b) => b[1] - a[1]).map(([repo, n]) => ({ repo, n })),
    reviewed: j.reviewed.length,
    appMerged: j.app.merged.length,
    finished: j.app.finished.length,
    bugsFixed: j.app.bugsFixed.length,
    roadblocks: j.app.roadblocks.length,
    solved: j.app.roadblocks.filter((r) => r.solved).length,
    outcomes: j.app.outcomes.length,
    achieved: j.app.outcomes.filter((o) => o.verdict === 'achieved').length,
  };
}

// ---------------------------------------------------------------- the review

const SECTIONS = ['Accomplishments and contributions', 'Roadblocks and solutions', 'Company values', 'Strengths and development areas', 'Overall performance rating'];
const link = (title, url) => (url ? `[${title}](${url})` : title);
/** A remote's web page: https as it is, "git@host:owner/repo.git" as https://host/owner/repo; else null. */
export function webUrl(remote) {
  const r = String(remote ?? '').replace(/\.git$/, '');
  if (/^https?:\/\//.test(r)) return r;
  const m = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+)$/.exec(r);
  return m ? `https://${m[1]}/${m[2]}` : null;
}
const short = (c) => c.sha.slice(0, 7);
const VERDICT = { achieved: 'Achieved', not_achieved: 'Not achieved', unclear: 'Unclear' };

/** The evidence, as Markdown: what every section draws on, to check a draft against. */
export function evidenceMarkdown(j, t = totalsOf(j)) {
  const out = ['## Evidence', ''];
  out.push(`From ${j.machines.map((m) => `${m.machine}${m.imported ? ' (added from its export)' : ''}`).join(', ')}.`, '');
  if (t.repos.length) {
    out.push('### Code', '', '| Repository | Commits | Lines added / removed | With tests | Active months | Main areas |', '| --- | --- | --- | --- | --- | --- |');
    for (const r of t.repos) out.push(`| ${link(r.name, webUrl(r.remote))} | ${r.commits} | ${r.linesOf ? `+${r.added} / −${r.removed}${r.linesOf < r.commits ? ` (${r.linesOf} commits)` : ''}` : 'not counted'} | ${r.withTests} | ${r.months} | ${r.areas.map((a) => a.area).join(', ')} |`);
    out.push('', `${plural(t.commits, 'commit')} in ${plural(t.repos.length, 'repository', 'repositories')}, over ${plural(t.activeMonths, 'month')}. Not counted as lines written: lock files, vendored and built files, single commits of more than ${BULK} lines (imports, generated code), and commits found only on GitHub or in the app's partial copy of a repository (add the folder you work in to count them).`, '');
  } else out.push('### Code', '', 'No commits found with your commit emails in the repositories looked at.', '');
  for (const g of j.github) {
    const who = Object.entries(g.users ?? {}).filter(([, u]) => u.length).map(([host, u]) => `${u.join(', ')}${host === 'github.com' ? '' : ` on ${host}`}`);
    if (g.asked && who.length) out.push(`Read from GitHub as ${who.join('; ')}${g.errors?.length ? `; not everything was read: ${g.errors.join('; ')}` : ''}.`, '');
    else if (g.error) out.push(`GitHub was not read: ${g.error}.`, '');
  }
  if (j.prs.length) {
    out.push(`### Pull requests merged (${j.prs.length})`, '');
    for (const x of [...j.prs].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 150)) out.push(`- ${x.date.slice(0, 10)} ${link(x.title, x.url)} (${x.repo})`);
    if (j.prs.length > 150) out.push(`- … and ${j.prs.length - 150} more`);
    out.push('');
  }
  if (j.reviewed.length) out.push(`### Reviews`, '', `You reviewed ${plural(j.reviewed.length, 'pull request')} by others that merged in the period, in ${[...new Set(j.reviewed.map((x) => x.repo))].join(', ')}.`, '');
  const a = j.app;
  if (a.merged.length || a.finished.length) {
    out.push('### Work done with agents', '');
    for (const x of [...a.merged, ...a.finished].slice(0, 120)) out.push(`- ${x.date.slice(0, 10)} ${link(x.title, x.link)} (${x.project})${x.bugs ? ` ${x.bugs}` : ''}`);
    out.push('');
  }
  if (a.roadblocks.length) {
    out.push('### Roadblocks recorded', '');
    for (const r of a.roadblocks.slice(0, 40)) out.push(`- ${r.title} (${r.project}): ${r.blockers.join('; ')}${r.solved ? ' (solved: the work finished)' : ' (still open)'}`);
    out.push('');
  }
  if (a.afterwards.length) out.push('### After merging', '', ...a.afterwards.map((x) => `- ${link(x.title, x.link)} ${x.what}`), '');
  if (a.outcomes.length) out.push('### Outcomes measured after shipping', '', ...a.outcomes.map((o) => `- ${VERDICT[o.verdict]}: ${o.title}. ${o.what}: ${o.before ?? '?'} → ${o.after ?? '?'} (target ${o.target})`), '');
  if (a.keptPrivate || a.privateCommits) out.push(`Kept private, so not described here: ${[a.keptPrivate ? plural(a.keptPrivate, 'piece') + ' of work' : '', a.privateCommits ? plural(a.privateCommits, 'commit') : ''].filter(Boolean).join(' and ')}.`, '');
  return out.join('\n').trimEnd();
}

/** The review with the evidence only: each section from the facts, for you to write up. */
export function plainMarkdown(j, s, { who = '' } = {}) {
  const t = totalsOf(j);
  const values = valuesOf(s.values);
  const scale = scaleOf(s.scale);
  const out = [`# Self review: ${j.period.label}`, '', `${who ? `${who} · ` : ''}drafted from the record; not written up yet.`, ''];
  out.push(`## ${SECTIONS[0]}`, '');
  const parts = [];
  if (t.commits) parts.push(`${plural(t.commits, 'commit')} across ${plural(t.repos.length, 'repository', 'repositories')}`);
  if (t.prsMerged) parts.push(`${plural(t.prsMerged, 'pull request')} merged`);
  if (t.reviewed) parts.push(`${plural(t.reviewed, 'pull request')} of others reviewed`);
  if (t.bugsFixed) parts.push(`${plural(t.bugsFixed, 'bug')} fixed`);
  if (t.outcomes) parts.push(`${t.achieved} of ${plural(t.outcomes, 'outcome')} measured after shipping achieved`);
  out.push(parts.length ? `${parts.join('; ')}.` : 'Nothing was found for this period.', '');
  for (const r of t.repos.slice(0, 8)) out.push(`- **${r.name}**: ${plural(r.commits, 'commit')}, mostly in ${r.areas.slice(0, 3).map((x) => x.area).join(', ') || 'the top level'}`);
  if (t.repos.length) out.push('');
  out.push(`## ${SECTIONS[1]}`, '');
  if (j.app.roadblocks.length) for (const r of j.app.roadblocks.slice(0, 10)) out.push(`- **${r.title}**: ${r.blockers[0]}${r.solved ? `. Solved${r.how ? `: ${r.how}` : ''}` : '. Still open'}`);
  else out.push('No roadblocks were recorded. Add the ones you remember.');
  for (const x of j.app.afterwards.slice(0, 6)) out.push(`- ${link(x.title, x.link)} ${x.what}`);
  out.push('', `## ${SECTIONS[2]}`, '');
  if (!values.length) out.push('Add your company values in Your inputs to have examples matched to each.');
  for (const v of values) out.push(`- **${v.name}**: (an example from the work above)`);
  out.push('', `## ${SECTIONS[3]}`, '');
  const strong = [];
  if (t.repos[0]) strong.push(`Most work in ${t.repos[0].name}${t.repos[0].areas[0] ? ` (${t.repos[0].areas[0].area})` : ''}`);
  if (t.commits) strong.push(`${Math.round((t.withTests / t.commits) * 100)}% of commits change tests`);
  if (t.reviewed) strong.push(`${plural(t.reviewed, 'review')} of others' work`);
  out.push(strong.length ? `- ${strong.join('\n- ')}` : '- (to write)', '');
  out.push(`## ${SECTIONS[4]}`, '', scale.length ? `Your scale: ${scale.join(' · ')}. Your choice; the evidence is below.` : 'Add your rating scale in Your inputs; the evidence is below.', '');
  return `${out.join('\n')}\n${evidenceMarkdown(j, t)}\n`;
}

/** The facts for the model, compact: numbers, then the work itself. */
function factsForModel(j) {
  const t = totalsOf(j);
  const all = j.repos.reduce((n, r) => n + r.commits.length, 0) || 1;
  const repos = j.repos.map((r) => {
    const size = (c) => (c.added === null ? c.files * 20 : Math.min(c.added + c.removed, BULK));
    // Each repository's largest commits, in proportion to its share of the work.
    const n = Math.max(3, Math.min(60, Math.round((SAMPLES * r.commits.length) / all)));
    const big = [...r.commits].sort((a, b) => size(b) - size(a)).slice(0, n);
    return { repo: r.name, ...Object.fromEntries(Object.entries(t.repos.find((x) => x.name === r.name) ?? {}).filter(([k]) => !['name', 'remote'].includes(k))), commits_shown: `${big.length} of ${r.commits.length}`, commits_sample: big.map((c) => `${c.date.slice(0, 10)} ${short(c)} ${c.subject} (${c.added === null ? `${c.files} files` : `+${c.added}/−${c.removed}`}${c.tests ? ', tests' : ''})`) };
  });
  const a = j.app;
  return {
    period: j.period.label,
    totals: Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'repos' && k !== 'prRepos')),
    repositories: repos,
    pull_requests_merged: j.prs.slice(0, 200).map((x) => `${x.date.slice(0, 10)} ${x.repo}: ${x.title} ${x.url}`),
    reviews_of_others: j.reviewed.slice(0, 80).map((x) => `${x.repo}: ${x.title} by ${x.author}`),
    agent_work: [...a.merged, ...a.finished].slice(0, 120).map((x) => `${x.date.slice(0, 10)} ${x.project}: ${x.title}${x.link ? ` ${x.link}` : ''}`),
    delivered: a.delivered.slice(0, 120).map((x) => `${x.project}: ${x.text}`),
    bugs_fixed: a.bugsFixed.slice(0, 60).map((x) => `${x.bugs || ''} ${x.title}`.trim()),
    roadblocks: a.roadblocks.slice(0, 30),
    after_merging: a.afterwards,
    outcomes: a.outcomes,
  };
}

/** The prompt for the draft: the facts, your values and scale; answers JSON. */
export function draftPrompt(j, s, { who = '' } = {}) {
  const values = valuesOf(s.values);
  const scale = scaleOf(s.scale);
  return [
    `Write a first draft of a self review for ${who || 'the person'}, for ${j.period.label}, in the first person ("I"), from the facts below only.`,
    'Rules:',
    '- Every claim comes from the facts. Name the repository, and link the pull request (its URL) or give the short commit id, so each claim can be checked. Do not invent numbers, people, customers or impact.',
    '- Plain, specific, confident without inflating. No money amounts. Group related work into themes; lead with the most significant.',
    '- Work "done with agents" was directed and reviewed by the person: say "I delivered", not "an agent".',
    '- Development areas are honest and constructive, from gaps the facts show (for example little test work, a long time to merge, work concentrated in one area); each with a concrete next step.',
    values.length ? '- For each company value, give one to three examples from the facts that show it; if the facts show none, say so plainly instead of stretching.' : '- No company values were given: leave "values" empty.',
    scale.length ? `- Suggest one rating from this scale, exactly as written: ${scale.map((x) => `"${x}"`).join(', ')}, with the reasons from the facts. If the facts are too thin to judge, say so in "why" and pick the level they support.` : '- No rating scale was given: leave "rating" null.',
    'Answer with JSON only:',
    '{"accomplishments": "<Markdown: themes as ### headings, bullets with links>", "roadblocks": "<Markdown bullets: the roadblock, then how I solved it>", "values": [{"value": "<name as given>", "examples": "<Markdown>"}], "strengths": "<Markdown bullets>", "development": "<Markdown bullets>", "rating": {"level": "<from the scale>", "why": "<Markdown>"} or null}',
    values.length ? `<company_values>\n${values.map((v) => `- ${v.name}${v.about ? `: ${v.about}` : ''}`).join('\n')}\n</company_values>` : '',
    `<facts>\n${JSON.stringify(factsForModel(j))}\n</facts>`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** The model's answer, checked: the five sections; a rating only from the scale. */
export function parseDraft(text, s) {
  const r = parseJsonReply(text);
  if (!r || typeof r !== 'object' || typeof r.accomplishments !== 'string') throw new Error('The model gave no review');
  const scale = scaleOf(s.scale);
  const names = valuesOf(s.values).map((v) => v.name.toLowerCase());
  const level = r.rating?.level && scale.find((x) => x.toLowerCase() === String(r.rating.level).trim().toLowerCase());
  return {
    accomplishments: String(r.accomplishments).trim(),
    roadblocks: String(r.roadblocks ?? '').trim(),
    values: (Array.isArray(r.values) ? r.values : []).filter((v) => names.includes(String(v?.value ?? '').trim().toLowerCase())).map((v) => ({ value: String(v.value).trim(), examples: String(v.examples ?? '').trim() })),
    strengths: String(r.strengths ?? '').trim(),
    development: String(r.development ?? '').trim(),
    rating: level ? { level, why: String(r.rating.why ?? '').trim() } : null,
  };
}

/** The written draft as Markdown, with the evidence under it. */
export function draftMarkdown(j, s, d, { who = '', by = '' } = {}) {
  const values = valuesOf(s.values);
  const scale = scaleOf(s.scale);
  const out = [`# Self review: ${j.period.label}`, '', `${who ? `${who} · ` : ''}a first draft${by ? ` written by ${by}` : ''} from the record below. Check each line against the evidence before you submit it.`, ''];
  out.push(`## ${SECTIONS[0]}`, '', d.accomplishments || '(to write)', '');
  out.push(`## ${SECTIONS[1]}`, '', d.roadblocks || 'No roadblocks were recorded. Add the ones you remember.', '');
  out.push(`## ${SECTIONS[2]}`, '');
  if (!values.length) out.push('Add your company values in Your inputs to have examples matched to each.', '');
  for (const v of values) out.push(`### ${v.name}`, '', d.values.find((x) => x.value.toLowerCase() === v.name.toLowerCase())?.examples || 'No example in the record; add one of your own.', '');
  out.push(`## ${SECTIONS[3]}`, '', '### Strengths', '', d.strengths || '(to write)', '', '### Development areas', '', d.development || '(to write)', '');
  out.push(`## ${SECTIONS[4]}`, '');
  if (d.rating) out.push(`Suggested: **${d.rating.level}**${scale.length ? ` (of ${scale.join(' · ')})` : ''}. The rating is yours to choose.`, '', d.rating.why, '');
  else out.push(scale.length ? `Your scale: ${scale.join(' · ')}. Your choice; no level was suggested.` : 'Add your rating scale in Your inputs for a suggested level.', '');
  return `${out.join('\n').trimEnd()}\n\n${evidenceMarkdown(j)}\n`;
}

/** What a draft was written from, to tell when the record has changed since. */
export const signatureOf = (j) => {
  const t = totalsOf(j);
  return [t.commits, t.prsMerged, t.reviewed, t.appMerged, t.finished, t.roadblocks, t.outcomes, j.machines.map((m) => m.machine).sort().join('+')].join('/');
};

// ---------------------------------------------------------------- the daemon's side

export class SelfReview {
  /**
   * `manager`, `store`, `worklog`, `quality`: the daemon's own; `config`: its config, changed in
   * place when the inputs are saved; `who`: a promise of your name; `gitEmail`: a promise of
   * git's user.email.
   */
  constructor({ manager, store, worklog, quality = null, config, who = null, gitEmail = null, dir = path.join(paths.home, 'self-review'), github = githubFacts, log = () => {} }) {
    Object.assign(this, { manager, store, worklog, quality, config, who, gitEmail, dir, github, log });
    this.writing = new Map();
    this.cache = new Map(); // period → { at, facts }: reading every repository takes a while
  }

  get importsDir() {
    return path.join(this.dir, 'from-other-computers');
  }

  async settings() {
    const s = settingsOf(this.config);
    if (!s.emails.length) {
      const e = await this.gitEmail;
      if (e) s.emails = [String(e).toLowerCase()];
      s.emailsFromGit = Boolean(e);
    }
    return s;
  }

  /** Save your inputs. */
  async change(input) {
    const next = cleanSettings(input, settingsOf(this.config));
    this.config.selfReview = next;
    saveConfig({ selfReview: next });
    this.cache.clear();
    return this.view();
  }

  /** The folders this computer knows: the agents' repositories, the repo cache, and yours. */
  /** The folders the agents worked in. */
  agentFolders() {
    const dirs = new Set();
    for (const a of this.store.list()) for (const d of [a.sourceDir, a.workdir]) if (d && !d.startsWith(paths.workspaces) && fs.existsSync(d)) dirs.add(d);
    return [...dirs];
  }

  knownFolders(s) {
    const dirs = new Set(this.agentFolders());
    try {
      for (const e of fs.readdirSync(paths.repos, { withFileTypes: true })) if (e.isDirectory()) dirs.add(path.join(paths.repos, e.name));
    } catch {
      // No repo cache yet.
    }
    for (const f of s.folders) dirs.add(f.replace(/^~(?=$|\/)/, os.homedir()));
    return [...dirs];
  }

  /** Commits on the branches of work kept private: counted, not described. */
  async privateShas() {
    const out = new Set();
    for (const a of this.store.list().filter((x) => keptPrivate(x))) {
      if (!a.branch || !a.workdir || !fs.existsSync(a.workdir)) continue;
      const base = a.baseRef || 'HEAD~0';
      const shas = await exec('git', ['rev-list', `${base}..${a.branch}`], { cwd: a.workdir, timeout: 30_000 }).catch(() => '');
      for (const sha of lines(shas)) out.add(sha);
    }
    return out;
  }

  /** This computer's facts for a period. */
  /** This computer's facts for a period, read again after five minutes or when the inputs change. */
  localFacts(key) {
    const p = periodOf(key);
    const hit = this.cache.get(p.key);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.facts;
    const facts = this.readFacts(p.key);
    this.cache.set(p.key, { at: Date.now(), facts });
    facts.catch(() => this.cache.delete(p.key));
    return facts;
  }

  async readFacts(key) {
    const p = periodOf(key);
    const s = await this.settings();
    const repos = await findRepos(this.knownFolders(s));
    const hidden = await this.privateShas();
    let hiddenCommits = 0;
    const withCommits = [];
    for (const r of repos) {
      const commits = (await commitsIn(r, s.emails, p)).filter((c) => !(hidden.has(c.sha) && ++hiddenCommits));
      if (commits.length) withCommits.push({ name: r.name, remote: r.remote, commits });
    }
    const agents = this.store.list().map((agent) => ({ agent, project: this.manager.projectInfo?.(agent)?.name ?? null }));
    const app = appFacts({ p, events: this.worklog?.state?.events ?? [], agents, quality: this.quality ? Object.values(this.quality.state.items) : [] });
    // GitHub: your users' and emails' commits and pull requests, and every repository the agents worked on.
    const agentRepos = new Map();
    for (const a of this.store.list()) {
      const ref = repoRef(a.repo) ?? null;
      if (ref) agentRepos.set(`${ref.host} ${ref.name.toLowerCase()}`, ref);
    }
    for (const r of await findRepos(this.agentFolders())) {
      const ref = repoRef(r.remote);
      if (ref) agentRepos.set(`${ref.host} ${ref.name.toLowerCase()}`, ref);
    }
    const github = s.github ? await this.github(p, { users: s.githubUsers, emails: s.emails, repos: [...agentRepos.values()] }) : { asked: false, error: null, errors: [], users: {}, merged: [], reviewed: [], repos: [] };
    // Work kept private: its commits and its pull requests are counted, not described.
    const privatePrs = new Set(this.store.list().filter((a) => keptPrivate(a)).flatMap((a) => Object.keys(a.prs ?? {})));
    for (const r of github.repos) r.commits = r.commits.filter((c) => !(hidden.has(c.sha) && ++hiddenCommits));
    github.merged = github.merged.filter((x) => !privatePrs.has(x.url));
    return { version: 1, machine: os.hostname().replace(/\.local$/, ''), gathered: new Date().toISOString(), period: { key: p.key, label: p.label }, emails: s.emails, looked: repos.length, privateCommits: hiddenCommits, repos: withCommits, github, app };
  }

  /** Facts added from other computers. */
  imports() {
    try {
      return fs
        .readdirSync(this.importsDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
          try {
            return { ...JSON.parse(fs.readFileSync(path.join(this.importsDir, f), 'utf8')), imported: true, file: f };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  /** Add another computer's exported facts; the same computer's earlier ones are replaced. */
  addImport(facts) {
    if (!facts || facts.version !== 1 || !Array.isArray(facts.repos) || !facts.machine) throw err(400, "That is not a file from Export this computer's facts");
    const machine = String(facts.machine).replace(/[^\w.-]+/g, '-').slice(0, 80);
    if (machine === os.hostname().replace(/\.local$/, '')) throw err(400, "That file is this computer's own facts");
    fs.mkdirSync(this.importsDir, { recursive: true });
    fs.writeFileSync(path.join(this.importsDir, `${machine}.json`), JSON.stringify(facts));
    this.log(`self review: added facts from ${machine} (${facts.period?.label ?? 'a period'})`);
    return this.view();
  }

  removeImport(machine) {
    const f = path.join(this.importsDir, `${String(machine).replace(/[^\w.-]+/g, '-')}.json`);
    if (!fs.existsSync(f)) throw err(404, 'No facts from that computer');
    fs.rmSync(f);
    return this.view();
  }

  async view() {
    const s = await this.settings();
    return {
      settings: s,
      periods: periodChoices(),
      defaultPeriod: defaultPeriod(),
      others: this.imports().map((f) => ({ machine: f.machine, period: f.period?.label ?? null, gathered: f.gathered, repos: f.repos.length })),
      engine: this.manager.writerFor?.({ engine: 'claude' })?.engine?.label ?? null,
    };
  }

  draftFile(key) {
    return path.join(this.dir, `self-review-${periodOf(key).key}.md`);
  }

  /** The review for a period: the written draft when there is one, else the evidence-only version. */
  async report(key) {
    const p = periodOf(key);
    const s = await this.settings();
    const local = await this.localFacts(p.key);
    const j = joinFacts([local, ...this.imports()], p);
    const who = (await this.who) ?? '';
    const saved = this.store.data.selfReview?.drafts?.[p.key] ?? null;
    const w = this.writing.get(p.key);
    // The draft's words, with the evidence as it is now.
    const drafted = saved?.sections ? { at: saved.at, by: saved.by, stale: saved.sig !== signatureOf(j) } : null;
    return {
      period: { key: p.key, label: p.label },
      totals: totalsOf(j),
      looked: local.looked,
      emails: s.emails,
      github: j.github.map((g) => ({ asked: g.asked, error: g.error, errors: g.errors ?? [], users: g.users ?? {} })),
      markdown: drafted ? draftMarkdown(j, s, saved.sections, { who, by: saved.by }) : plainMarkdown(j, s, { who }),
      drafted,
      writing: Boolean(w),
      error: this.store.data.selfReview?.errors?.[p.key] ?? null,
      file: this.draftFile(p.key),
      saved: fs.existsSync(this.draftFile(p.key)),
    };
  }

  /** Word a first draft with the model, in the background; the report shows it when done. */
  async write(key) {
    const p = periodOf(key);
    if (this.writing.has(p.key)) return this.report(p.key);
    const run = (async () => {
      const s = await this.settings();
      const j = joinFacts([await this.localFacts(p.key), ...this.imports()], p);
      if (!j.repos.length && !j.prs.length && !j.app.merged.length && !j.app.finished.length) throw new Error('Nothing was found for this period to write about');
      const who = (await this.who) ?? '';
      const writer = this.manager.writerFor({ engine: 'claude' });
      const text = await this.manager.oneShot({ id: 'self-review' }, draftPrompt(j, s, { who }), { ...writer, timeoutMs: 600_000 });
      const by = [writer.engine.label, writer.model].filter(Boolean).join(' · ');
      const sections = parseDraft(text, s);
      const st = (this.store.data.selfReview ??= {});
      (st.drafts ??= {})[p.key] = { sections, at: new Date().toISOString(), by, sig: signatureOf(j) };
      if (st.errors) delete st.errors[p.key];
      this.store.save();
      this.log(`self review: drafted ${p.label}`);
    })()
      .catch((e) => {
        const st = (this.store.data.selfReview ??= {});
        (st.errors ??= {})[p.key] = clip(e.message, 300);
        this.store.save();
        this.log(`self review: ${p.label} not drafted: ${e.message}`);
      })
      .finally(() => this.writing.delete(p.key));
    this.writing.set(p.key, run);
    return this.report(p.key);
  }

  /** Drop the written draft, back to the evidence-only version. */
  forget(key) {
    const p = periodOf(key);
    delete this.store.data.selfReview?.drafts?.[p.key];
    this.store.save();
    return this.report(p.key);
  }

  /** Write the review to its file (again: replaced). Nothing is sent. */
  async save(key) {
    const r = await this.report(key);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(r.file, r.markdown);
    return { ...r, saved: true };
  }
}
