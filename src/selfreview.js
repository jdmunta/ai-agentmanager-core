// Performance review: a draft of your own (self) performance review for a year, a half or a quarter, in the sections
// a review form asks for: accomplishments and contributions, roadblocks and solutions, the areas
// beyond the code a review weighs (architecture and design, communication, collaboration and
// mentoring, goals and impact, by default; yours to name), company values, strengths and
// development areas, and an overall rating.
//
// Your inputs, kept in config.json ("selfReview"): your company's values, its rating scale, the
// level you aim for next, the areas, what you did that the record can't see (initiatives, writing,
// talks, mentoring), the emails you commit with, extra folders to look in, and whether to ask GitHub. The facts
// come from what is on this computer, with no model call:
//   git history     your commits in every repository this computer knows (the agents' folders,
//                   the repo cache, and the folders you add), over the whole period, with what
//                   each touched beyond code: design records, docs, interfaces, new files
//   GitHub          the pull requests you merged (and how their descriptions read), the ones you
//                   reviewed, the issues you opened and others' you took part in (gh, when allowed)
//   the app         pull requests merged, tasks finished, bugs fixed, what got in the way and how it
//                   was solved, what held up after merging, outcomes measured after shipping, the
//                   decisions recorded (plans reviewed, design trade-offs), goals, dates, PRD reviews
//   other computers facts exported there ("Export this computer's facts") and added here; nothing
//                   goes through the hub or the network
// From these it writes the review with the evidence only, then, when asked, one tool-less call on
// your own engine words a first draft from the same facts. The rating is a suggestion with its
// reasons; you pick it. Under it, what stands between the record and the next level, each with what
// would close it; any of them can be a reminder on a date, which Today shows when it comes. Work that is kept private (private.js) is counted, not described. It is a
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
import { STAGES } from './milestones.js';
import { skillText, skillsAt } from './attach.js';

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
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** A reminder's day: "YYYY-MM-DD", today or later, within two years. */
function dueDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '').trim());
  const d = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!d || d.getMonth() !== Number(m[2]) - 1) throw err(400, 'The day to be reminded is a date like 2027-01-15');
  if (m[0] < localDay(new Date())) throw err(400, 'The day to be reminded is today or later');
  if (d.getTime() > Date.now() + 2 * 365 * DAY) throw err(400, 'The day to be reminded is within two years');
  return m[0];
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lines = (s) => String(s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const inRange = (iso, p) => {
  const t = Date.parse(iso);
  return t >= p.start && t < p.end;
};
// Not counted as lines written: lock files, vendored and built code.
// What a file is beyond code: a design record (ADR, RFC, design doc), other docs, an interface between parts.
const DESIGN_FILE = /((^|\/)(adrs?|rfcs?|designs?|architecture|decisions)\/[^/]*|(^|\/)(design|architecture)[^/]*|(^|\/)(adr|rfc)[-_ ]?\d[^/]*)\.(md|mdx|rst|adoc|txt)$/i;
const DOC_FILE = /\.(md|mdx|rst|adoc)$|(^|\/)docs?\//i;
const INTERFACE_FILE = /\.(proto|graphql|gql|thrift|avsc)$|(^|\/)(openapi|swagger)[^/]*\.(ya?ml|json)$|(^|\/)(migrations?|schemas?)\/|\.d\.ts$/i;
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

// The areas beyond the code a review weighs, until you name your form's own.
export const DEFAULT_AREAS = [
  'Architecture and design: how the systems were shaped; design records, decisions and their trade-offs, new components, the interfaces between parts',
  'Communication: design docs, pull request descriptions, documentation and release notes, issues raised, keeping people informed',
  "Collaboration and mentoring: reviews of others' work, discussions on their issues and pull requests, unblocking others",
  'Goals and impact: the goals and dates committed to and how they went, outcomes measured after shipping',
].join('\n');
export const SETTINGS_DEFAULTS = { values: '', scale: '', nextLevel: '', beyond: '', areas: null, skills: [], emails: [], githubUsers: [], folders: [], github: true };

/** Your inputs from config.json, tidied. */
export function settingsOf(config = {}) {
  const s = { ...SETTINGS_DEFAULTS, ...config.selfReview };
  const list = (v) => (Array.isArray(v) ? v : lines(v)).map((x) => String(x).trim()).filter(Boolean);
  return { values: String(s.values ?? ''), scale: String(s.scale ?? ''), nextLevel: String(s.nextLevel ?? ''), beyond: String(s.beyond ?? ''), areas: s.areas == null ? null : String(s.areas), skills: list(s.skills), emails: list(s.emails), githubUsers: list(s.githubUsers), folders: list(s.folders), github: s.github !== false };
}

/** What was sent, checked: { values, scale, emails, folders, github }. Throws with a status. */
export function cleanSettings(input = {}, prev = SETTINGS_DEFAULTS) {
  const out = { ...prev };
  const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\n,]/)).map((x) => String(x).trim()).filter(Boolean);
  if ('values' in input) out.values = String(input.values ?? '').trim();
  if ('scale' in input) out.scale = String(input.scale ?? '').trim();
  if ('nextLevel' in input) out.nextLevel = String(input.nextLevel ?? '').replace(/\s+/g, ' ').trim();
  if ('beyond' in input) out.beyond = String(input.beyond ?? '').trim();
  // The default areas as sent back stay the default (null), so a better default reaches you later; empty is none.
  if ('areas' in input) out.areas = input.areas == null || String(input.areas).trim() === DEFAULT_AREAS ? null : String(input.areas).trim();
  // Skills someone shared for writing reviews: a SKILL.md, a skill's folder or a folder of them (attach.js).
  if ('skills' in input) out.skills = [...new Set(String(input.skills ?? '').trim() === 'none' ? [] : (Array.isArray(input.skills) ? input.skills : String(input.skills ?? '').split('\n')).map((x) => String(x).trim()).filter(Boolean))];
  if ('emails' in input) out.emails = [...new Set(list(input.emails).map((e) => e.toLowerCase()))];
  if ('githubUsers' in input) out.githubUsers = [...new Set(list(input.githubUsers).map((u) => u.replace(/^@/, '')))];
  if ('folders' in input) out.folders = [...new Set(list(input.folders))];
  if ('github' in input) out.github = input.github === true || input.github === 'on';
  if (out.values.length > 6000) throw err(400, 'Company values: at most 6000 characters');
  if (out.scale.length > 2000) throw err(400, 'Rating scale: at most 2000 characters');
  if (out.nextLevel.length > 120) throw err(400, 'The level you aim for: at most 120 characters');
  if (out.beyond.length > 8000) throw err(400, 'Beyond the record: at most 8000 characters');
  if ((out.areas ?? '').length > 3000) throw err(400, 'Areas: at most 3000 characters');
  if ((out.skills ?? []).length > 10) throw err(400, 'At most 10 skills');
  for (const p of 'skills' in input ? out.skills : []) skillsAt(p); // there, and a skill: else a 400 that says why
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

/** The areas beyond the code, as values are: yours, or the default ones. */
export const areasOf = (s) => valuesOf(s.areas == null ? DEFAULT_AREAS : s.areas).slice(0, 8);

/** The rating scale, one level a line, best first: "Exceeds expectations", "5 - Outstanding". */
export const scaleOf = (text) => lines(text).map((l) => l.replace(/^[-*•]\s*/, '')).filter(Boolean).slice(0, 10);

/** The level the gaps are measured against: the one you aim for next, else the top of your scale. */
export const targetOf = (s) => (s.nextLevel ? `"${s.nextLevel}"` : scaleOf(s.scale)[0] ? `"${scaleOf(s.scale)[0]}"` : 'the top rating');

// What git, GitHub and the app can't see, that a review for the next level weighs. Yours to add under
// "Beyond the record", a kind first: "talk: Scaling CI at the platform meetup, 2026-05, https://…".
export const BEYOND_KINDS = [
  { id: 'initiative', label: 'Initiatives led', re: /^(initiatives?|led|lead|leading|programs?|programmes?|efforts?|launch(es)?|projects? led)$/i, gap: 'No initiative you led beyond your own work is recorded', action: 'Lead one initiative across the team or the company (a process, a tool, a migration), with a goal and a date' },
  { id: 'writing', label: 'Blogs, articles and white papers', re: /^(blogs?|blog posts?|articles?|posts?|white ?papers?|papers?|newsletters?|writing|publications?)$/i, gap: 'No blog posts, articles or white papers are recorded', action: 'Write up one problem you solved: a blog post, an article or a white paper, for the team, the company or outside' },
  { id: 'talk', label: 'Presentations and talks', re: /^(talks?|presentations?|presented|keynotes?|webinars?|demos?|conferences?|meetups?|workshops?|lectures?|tech talks?)$/i, gap: 'No presentations or talks are recorded', action: 'Present your main work: a team demo, a tech talk, a meetup or a conference' },
  { id: 'mentoring', label: 'Mentoring and hiring', re: /^(mentor(ing|ed)?|coach(ing|ed)?|onboard(ing|ed)?|interview(s|ing|ed)?|hiring|teach(ing)?|training)$/i, gap: 'No mentoring, onboarding or hiring is recorded', action: 'Mentor one person through a piece of work, onboard a new teammate, or interview, and note it' },
];
const BEYOND_OTHER = { id: 'other', label: 'Other recognition' };

/**
 * "Beyond the record", one a line, kind first: "blog: Why we moved to queues, 2026-03, https://…" →
 * { kind, title, date, link }. A line with no kind it knows is "other" (an award, a patent, open source).
 */
export function beyondOf(text) {
  return lines(text)
    .map((l) => l.replace(/^[-*•]\s*/, ''))
    .filter(Boolean)
    .slice(0, 100)
    .map((l) => {
      const m = /^([^:]{1,30}):\s*(.+)$/.exec(l);
      const kind = (m && BEYOND_KINDS.find((k) => k.re.test(m[1].trim()))) || BEYOND_OTHER;
      const rest = kind === BEYOND_OTHER ? l : m[2];
      const link = /https?:\/\/\S+/.exec(rest)?.[0] ?? null;
      const date = /\b(\d{4}-\d{2}(?:-\d{2})?)\b/.exec(rest)?.[1] ?? null;
      const title = rest.replace(link ?? '', '').replace(date ?? '', '').replace(/[\s,;·–—-]+$/, '').replace(/^[\s,;·–—-]+/, '').replace(/\s*,\s*,/g, ',').trim();
      return { kind: kind.id, title: title || rest, date, link };
    });
}

/** Those in the period: a dated one when its date falls in it; one with no date counts in every period. */
export const beyondIn = (s, p) => beyondOf(s.beyond).filter((b) => !b.date || inRange(`${b.date.length === 7 ? `${b.date}-01` : b.date}T12:00:00`, p));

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
    const c = { sha, date: new Date(date).toISOString(), email: String(email ?? '').toLowerCase(), subject: clip(subject, 200), files: 0, added: 0, removed: 0, tests: 0, areas: [], design: 0, docs: 0, interfaces: 0, newFiles: 0, spread: 0 };
    const areas = {};
    for (const l of rest) {
      if (!l.trim()) continue;
      // From --summary: " create mode 100644 <file>" is a new file (new code counted); renames and modes are not files.
      const sm = /^ (create|delete) mode \d+ (.+)$/.exec(l);
      if (sm) {
        if (sm[1] === 'create' && !NOT_WRITTEN.test(sm[2]) && !TEST_FILE.test(sm[2]) && !DOC_FILE.test(sm[2])) c.newFiles++;
        continue;
      }
      if (/^ (rename|copy|mode change) /.test(l)) continue;
      // "<added>\t<removed>\t<file>" from --numstat; a bare file name from --name-only (no line counts).
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(l);
      if (!m) c.added = c.removed = null;
      const raw = m ? m[3] : l.trim();
      const file = raw.includes(' => ') ? raw.replace(/\{([^}]*) => ([^}]*)\}/, '$2').replace(/^.* => /, '') : raw;
      c.files++;
      if (TEST_FILE.test(file)) c.tests++;
      // Lines of shipping code: not tests, docs, lock files or built code.
      if (m && c.added !== null && !NOT_WRITTEN.test(file) && !TEST_FILE.test(file) && !DOC_FILE.test(file)) {
        c.added += m[1] === '-' ? 0 : Number(m[1]);
        c.removed += m[2] === '-' ? 0 : Number(m[2]);
      }
      if (DESIGN_FILE.test(file)) c.design++;
      else if (DOC_FILE.test(file)) c.docs++;
      if (INTERFACE_FILE.test(file)) c.interfaces++;
      areas[areaOf(file)] = (areas[areaOf(file)] ?? 0) + 1;
    }
    c.spread = Object.keys(areas).length;
    c.areas = Object.entries(areas).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => a);
    out.push(c);
  }
  return out;
}

/** Your commits in one repository over the period, on any branch, without merges. */
export async function commitsIn(repo, emails, p) {
  if (!emails.length) return [];
  const args = ['log', '--branches', '--remotes', '--tags', '--no-merges', '--regexp-ignore-case', `--since=${new Date(p.start).toISOString()}`, `--until=${new Date(p.end).toISOString()}`, `--max-count=${MAX_COMMITS}`, ...(repo.partial ? ['--name-only'] : ['--numstat', '--summary']), '--format=%x1e%H%x1f%aI%x1f%ae%x1f%s'];
  for (const e of emails) args.push(`--author=${reEscape(e)}`);
  const text = await exec('git', args, { cwd: repo.dir }).catch(() => '');
  return parseLog(text).filter((c) => inRange(c.date, p) && !/^agentmgr checkpoint/.test(c.subject));
}

/**
 * The releases in one repository over the period: its tags made by you (the tagger) or on a commit
 * of yours, [{ tag, date }], oldest first.
 */
export async function releasesIn(repo, emails, p) {
  if (!emails.length) return [];
  const text = await exec('git', ['for-each-ref', 'refs/tags', '--sort=creatordate', '--format=%(refname:short)%1f%(creatordate:iso-strict)%1f%(taggeremail)%1f%(authoremail)%1f%(*authoremail)'], { cwd: repo.dir }).catch(() => '');
  const mine = new Set(emails.map((e) => `<${e.toLowerCase()}>`));
  return lines(text)
    .map((l) => l.split('\x1f'))
    .filter(([tag, date, ...who]) => tag && date && inRange(date, p) && who.some((w) => mine.has(String(w).toLowerCase())))
    .slice(-300)
    .map(([tag, date]) => ({ tag, date: new Date(date).toISOString() }));
}

// ---------------------------------------------------------------- GitHub

/** A remote's host and "owner/repo": https://host/o/r(.git) or git@host:o/r(.git); else null. */
export function repoRef(url) {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?git@)([^/:]+)[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(String(url ?? '').trim());
  return m ? { host: m[1].toLowerCase(), name: m[2] } : null;
}

const day = (t) => new Date(t).toISOString().slice(0, 10);
const ghCommit = (sha, date, email, message) => ({ sha, date: new Date(date).toISOString(), email: String(email ?? '').toLowerCase(), subject: clip(String(message ?? '').split('\n')[0], 200), files: 0, added: null, removed: null, tests: 0, areas: [], design: 0, docs: 0, interfaces: 0, newFiles: 0, spread: 0 });

/** How a pull request's description reads, without keeping it: its words and headings. */
export function described(body) {
  const b = String(body ?? '').replace(/<!--[\s\S]*?-->/g, '');
  return { words: (b.match(/[\p{L}\p{N}]\S*/gu) ?? []).length, sections: (b.match(/^#{1,6}\s+\S/gm) ?? []).length };
}

/** Run gh on a host (GH_HOST), answering its output. */
export const ghRun = (args, host, { bin = ghBin() } = {}) => exec(bin, args, { timeout: 120_000, env: host && host !== 'github.com' ? { GH_HOST: host } : {} });

/**
 * From GitHub, over the period, on github.com and the hosts of `repos`: the pull requests each of
 * your GitHub users merged and reviewed, and your commits. Searching commits by the thousand trips
 * GitHub's limits, so the repositories are found first (the agents' `repos`, those of your merged
 * pull requests, those you pushed to in the period, and one small search per user and email),
 * then each one's commits by each user and email are listed with the API, a few at a time, from its
 * default branch (so a stale copy on this computer does not cut the history short). And how you
 * worked with others: how your pull requests' descriptions read (their length and sections; the
 * text is not kept), the issues you opened, and others' issues and
 * pull requests you commented on. `users`: logins (none: the one gh is signed in as on each host). Errors are kept, not thrown.
 */
export async function githubFacts(p, { users = [], emails = [], repos = [], run = ghRun, pace = 2500, backoff = 60_000, maxRepos = 150, parallel = 4 } = {}) {
  const none = { asked: false, error: null, errors: [], users: {}, merged: [], reviewed: [], issues: [], discussed: [], repos: [] };
  if (process.env.AGENTMGR_NO_GH) return { ...none, error: 'GitHub is off here (AGENTMGR_NO_GH)' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hosts = [...new Set(['github.com', ...repos.map((r) => r.host)])];
  const errors = [];
  const merged = new Map();
  const reviewed = new Map();
  const issues = new Map();
  const discussed = new Map();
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
    const pr = (x) => ({ title: clip(x.title, 200), url: x.url, repo: x.repository?.nameWithOwner ?? '', date: x.closedAt, author: x.author?.login ?? '', ...(typeof x.body === 'string' ? described(x.body) : {}) });
    for (const login of logins) {
      for (const x of await json(['search', 'prs', '--author', login, '--merged-at', range, '--limit', '1000', '--json', 'title,url,repository,closedAt,author,body'])) {
        merged.set(x.url, pr(x));
        note(x.repository?.nameWithOwner);
      }
      for (const x of await json(['search', 'prs', '--reviewed-by', login, '--merged-at', range, '--limit', '1000', '--json', 'title,url,repository,closedAt,author'])) reviewed.set(x.url, pr(x));
      // Issues you raised, and others' issues and pull requests you took part in (updated in the period).
      for (const x of await json(['search', 'issues', '--author', login, '--created', range, '--limit', '300', '--json', 'title,url,repository,createdAt,commentsCount'])) issues.set(x.url, { title: clip(x.title, 200), url: x.url, repo: x.repository?.nameWithOwner ?? '', date: x.createdAt, comments: x.commentsCount ?? 0 });
      for (const x of await json(['search', 'issues', '--commenter', login, '--updated', range, '--include-prs', '--limit', '300', '--json', 'title,url,repository,updatedAt,author,isPullRequest'])) {
        if (!logins.includes(x.author?.login)) discussed.set(x.url, { title: clip(x.title, 200), url: x.url, repo: x.repository?.nameWithOwner ?? '', date: x.updatedAt, author: x.author?.login ?? '', pr: Boolean(x.isPullRequest) });
      }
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
    if (names.size > maxRepos) errors.push(`${host}: your commits were read in only the first ${maxRepos} of ${names.size} repositories`);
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
  for (const u of [...merged.keys(), ...reviewed.keys()]) discussed.delete(u);
  return { asked: true, error: errors[0] ?? null, errors, users: usersBy, merged: [...merged.values()], reviewed: [...reviewed.values()], issues: [...issues.values()], discussed: [...discussed.values()], repos: out.sort((x, y) => x.name.localeCompare(y.name)) };
}

// ---------------------------------------------------------------- the app's record

/**
 * What the app recorded over the period. `events`: the work record; `agents`: [{ agent, project }];
 * `quality`: its items; `decisions`: the decision log's entries; `goals`: the goals; `dates`: the
 * projects' dates ([{ project, label, date, reachedAt }]); `prdReviews`: the PRD reviews. Work kept
 * private is counted, not described.
 */
export function appFacts({ p, events = [], agents = [], quality = [], decisions = [], goals = [], dates = [], prdReviews = [] }) {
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
  // Beyond the code: what was decided and why, the goals and dates worked to, PRDs checked against the work.
  const decided = decisions
    .filter((d) => d && !d.superseded && inRange(d.at, p) && !hidden.has(d.agentId))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .slice(-300)
    .map((d) => ({ date: d.at, project: d.project?.name || 'Other', kind: d.kind, title: clip(d.title, 160), decision: clip(d.decision, 220), why: d.why ? clip(d.why, 220) : null }));
  const goalRows = goals
    .filter((g) => g && (inRange(g.doneAt, p) || inRange(g.createdAt, p)))
    .map((g) => ({ date: g.doneAt ?? g.createdAt, title: clip(g.title ?? g.text, 160), status: g.status, projects: g.projects ?? [], tasks: (g.items ?? []).length, done: (g.items ?? []).filter((it) => it.status === 'done').length }));
  const today = new Date().toISOString().slice(0, 10);
  const dateRows = dates
    .filter((d) => d?.date && inRange(`${d.date}T12:00:00Z`, p))
    .map((d) => ({ date: `${d.date}T12:00:00.000Z`, title: `${d.project}: ${d.label} (${d.date})`, met: d.reachedAt ? (d.reachedAt.slice(0, 10) <= d.date ? 'on time' : `late, met ${d.reachedAt.slice(0, 10)}`) : d.date < today ? 'not marked as met' : 'still ahead' }));
  const prds = [];
  for (const r of prdReviews ?? []) {
    const run = (r.runs ?? []).find((x) => x.status === 'done' && inRange(x.doneAt, p));
    if (!run) continue;
    const c = run.result?.counts ?? {};
    prds.push({ date: run.doneAt, title: clip(r.title, 160), project: r.project ?? '', counts: Object.entries(c).filter(([, n]) => n).map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(', ') });
  }
  return {
    merged,
    finished,
    decisions: decided,
    goals: goalRows,
    dates: dateRows,
    prdReviews: prds,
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
  const issues = new Map();
  const discussed = new Map();
  const app = { merged: [], finished: [], bugsFixed: [], filed: [], delivered: [], roadblocks: [], afterwards: [], outcomes: [], decisions: [], goals: [], dates: [], prdReviews: [], held: { checked: 0, problems: 0 }, keptPrivate: 0, privateCommits: 0 };
  const seen = new Set();
  const once = (k) => (seen.has(k) ? false : (seen.add(k), true));
  const machines = [];
  for (const f of list) {
    machines.push({ machine: f.machine, gathered: f.gathered, imported: Boolean(f.imported) });
    for (const r of [...(f.repos ?? []), ...(f.github?.repos ?? [])]) {
      const key = r.remote ? r.name.toLowerCase() : `${f.machine}:${r.name}`;
      const repo = repos.get(key) ?? { name: r.name, remote: r.remote || '', commits: [], releases: [] };
      for (const x of r.releases ?? []) if (inRange(x.date, p) && !repo.releases.some((y) => y.tag === x.tag)) repo.releases.push(x);
      for (const c of r.commits ?? []) {
        if (!inRange(c.date, p)) continue;
        const had = commits.get(c.sha);
        if (!had) commits.set(c.sha, (repo.commits.push(c), c));
        else if ((had.added === null && c.added !== null) || (!had.files && c.files)) Object.assign(had, { added: c.added, removed: c.removed, files: c.files, tests: c.tests, areas: c.areas, design: c.design, docs: c.docs, interfaces: c.interfaces, newFiles: c.newFiles, spread: c.spread });
      }
      repos.set(key, repo);
    }
    for (const x of f.github?.merged ?? []) if (inRange(x.date, p)) prs.set(x.url, x);
    for (const x of f.github?.reviewed ?? []) if (inRange(x.date, p)) reviewed.set(x.url, x);
    for (const x of f.github?.issues ?? []) if (inRange(x.date, p)) issues.set(x.url, x);
    for (const x of f.github?.discussed ?? []) if (inRange(x.date, p)) discussed.set(x.url, x);
    for (const k of ['merged', 'finished', 'bugsFixed', 'filed', 'delivered', 'roadblocks', 'afterwards', 'outcomes']) {
      for (const x of f.app?.[k] ?? []) if (inRange(x.date, p) && once(`${k}\n${x.link ?? ''}\n${x.title ?? x.text}`)) app[k].push(x);
    }
    // These repeat their titles ("Plan for …" each time), so told apart by their date too.
    for (const k of ['decisions', 'goals', 'dates', 'prdReviews']) {
      for (const x of f.app?.[k] ?? []) if (inRange(x.date, p) && once(`${k}\n${x.date}\n${x.title}`)) app[k].push(x);
    }
    app.held.checked += f.app?.held?.checked ?? 0;
    app.held.problems += f.app?.held?.problems ?? 0;
    app.keptPrivate += f.app?.keptPrivate ?? 0;
    app.privateCommits += f.privateCommits ?? 0;
  }
  for (const x of reviewed.keys()) if (prs.has(x)) reviewed.delete(x);
  for (const x of discussed.keys()) if (prs.has(x) || reviewed.has(x)) discussed.delete(x);
  for (const r of repos.values()) r.releases.sort((a, b) => a.date.localeCompare(b.date));
  return { period: p, machines, repos: [...repos.values()].filter((r) => r.commits.length), prs: [...prs.values()], reviewed: [...reviewed.values()], issues: [...issues.values()], discussed: [...discussed.values()], app, github: list.map((f) => f.github).filter(Boolean) };
}

/** What shipped, month by month: releases, pull requests merged, commits and lines of shipping code. */
export function progressOf(j) {
  const by = {};
  const at = (d) => (by[d.slice(0, 7)] ??= { month: d.slice(0, 7), releases: 0, prs: 0, commits: 0, added: 0 });
  for (const r of j.repos) {
    for (const c of r.commits) {
      const m = at(c.date);
      m.commits++;
      if (c.added !== null && c.added + c.removed <= BULK) m.added += c.added;
    }
    for (const x of r.releases ?? []) at(x.date).releases++;
  }
  for (const x of j.prs) at(x.date).prs++;
  return Object.values(by).sort((a, b) => a.month.localeCompare(b.month));
}

/** The numbers behind the review: per repository and overall. */
export function totalsOf(j) {
  const repos = j.repos
    .map((r) => {
      const areas = {};
      const months = new Set();
      let added = 0;
      let removed = 0;
      let counted = 0;
      const beyond = { design: 0, docs: 0, interfaces: 0, newFiles: 0, broad: 0 };
      for (const c of r.commits) {
        if (c.design) beyond.design++;
        if (c.docs) beyond.docs++;
        if (c.interfaces) beyond.interfaces++;
        beyond.newFiles += c.newFiles ?? 0;
        if ((c.spread ?? 0) >= 3) beyond.broad++;
        if (c.added !== null && c.added + c.removed <= BULK) {
          counted++;
          added += c.added;
          removed += c.removed;
        }
        months.add(c.date.slice(0, 7));
        for (const a of c.areas) areas[a] = (areas[a] ?? 0) + 1;
      }
      const dates = r.commits.map((c) => c.date).sort();
      return { name: r.name, remote: r.remote, commits: r.commits.length, added, removed, linesOf: counted, releases: (r.releases ?? []).length, firstRelease: r.releases?.[0] ?? null, lastRelease: r.releases?.at(-1) ?? null, ...beyond, months: months.size, first: dates[0], last: dates.at(-1), areas: Object.entries(areas).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([area, n]) => ({ area, n })) };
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
    releases: sum('releases'),
    progress: progressOf(j),
    designCommits: sum('design'),
    docsCommits: sum('docs'),
    interfaceCommits: sum('interfaces'),
    newFiles: sum('newFiles'),
    broadCommits: sum('broad'),
    activeMonths: months.size,
    prsMerged: j.prs.length,
    prRepos: Object.entries(prRepos).sort((a, b) => b[1] - a[1]).map(([repo, n]) => ({ repo, n })),
    reviewed: j.reviewed.length,
    prsDescribed: j.prs.filter((x) => x.words != null).length,
    prsWellDescribed: j.prs.filter((x) => x.words >= 50).length,
    issuesOpened: (j.issues ?? []).length,
    discussed: (j.discussed ?? []).length,
    decisions: j.app.decisions.length,
    plansReviewed: j.app.decisions.filter((d) => d.kind === 'plan').length,
    designDecisions: j.app.decisions.filter((d) => d.kind === 'design' || d.kind === 'tradeoff').length,
    goals: j.app.goals.length,
    goalsDone: j.app.goals.filter((g) => g.status === 'done').length,
    dates: j.app.dates.length,
    datesOnTime: j.app.dates.filter((d) => d.met === 'on time').length,
    prdReviews: j.app.prdReviews.length,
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
const KINDS = { plan: ['plan reviewed', 'plans reviewed'], acceptance: ['"what done means" agreed', '"what done means" agreed'], answer: ["agent's question answered", "agents' questions answered"], design: ['design decision', 'design decisions'], tradeoff: ['trade-off', 'trade-offs'], manual: ['decision recorded', 'decisions recorded'] };
const KIND = Object.fromEntries(Object.entries(KINDS).map(([k, [one]]) => [k, one]));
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

/** The commits that show a kind of work beyond code, newest last: "repo abc1234 subject". */
const commitsWith = (j, test, n) =>
  j.repos
    .flatMap((r) => r.commits.filter(test).map((c) => ({ ...c, repo: r.name })))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-n)
    .map((c) => `${c.date.slice(0, 10)} ${c.repo} ${short(c)} ${c.subject}`);

/** The evidence beyond the code: design and architecture, communication, collaboration, goals and dates. */
function beyondEvidence(j, t) {
  const out = [];
  const a = j.app;
  const design = [];
  const counts = [
    t.designCommits ? `${plural(t.designCommits, 'commit')} to design records (ADRs, RFCs, design docs)` : '',
    t.interfaceCommits ? `${plural(t.interfaceCommits, 'commit')} to interfaces between parts (API definitions, schemas, migrations, type declarations)` : '',
    t.newFiles ? `${plural(t.newFiles, 'new code file')}` : '',
    t.broadCommits ? `${plural(t.broadCommits, 'commit')} across three or more areas of a repository` : '',
  ].filter(Boolean);
  if (counts.length) design.push(`${counts.join('; ')}.`, '');
  for (const l of commitsWith(j, (c) => c.design, 10)) design.push(`- ${l}`);
  if (t.designCommits) design.push('');
  if (a.decisions.length) {
    const by = {};
    for (const d of a.decisions) by[d.kind] = (by[d.kind] ?? 0) + 1;
    design.push(`Decisions recorded (${a.decisions.length}): ${Object.entries(by).map(([k, n]) => (KINDS[k] ? `${n} ${KINDS[k][n === 1 ? 0 : 1]}` : `${n} ${k}`)).join(', ')}.`, '');
    const shown = [...a.decisions.filter((d) => d.kind !== 'answer'), ...a.decisions.filter((d) => d.kind === 'answer')].slice(0, 25);
    for (const d of shown) design.push(`- ${d.date.slice(0, 10)} ${d.title} (${d.project}, ${KIND[d.kind] ?? d.kind}): ${d.decision}${d.why ? `. Why: ${d.why}` : ''}`);
    design.push('');
  }
  if (a.prdReviews.length) design.push('PRDs checked against the work:', '', ...a.prdReviews.map((r) => `- ${r.date.slice(0, 10)} ${r.title} (${r.project}): ${r.counts || 'no items'}`), '');
  if (design.length) out.push('### Design and architecture', '', ...design);
  const talk = [];
  if (t.prsDescribed) talk.push(`Pull request descriptions: of ${plural(t.prsDescribed, 'merged pull request')} read, ${t.prsWellDescribed} have 50 words or more.`, '');
  if (t.docsCommits) talk.push(`${plural(t.docsCommits, 'commit')} to documentation (READMEs, docs, changelogs).`, '');
  if (j.issues?.length) {
    talk.push(`Issues you opened (${j.issues.length}):`, '');
    for (const x of [...j.issues].sort((a2, b) => a2.date.localeCompare(b.date)).slice(0, 30)) talk.push(`- ${x.date.slice(0, 10)} ${link(x.title, x.url)} (${x.repo}${x.comments ? `, ${plural(x.comments, 'comment')}` : ''})`);
    if (j.issues.length > 30) talk.push(`- … and ${j.issues.length - 30} more`);
    talk.push('');
  }
  if (talk.length) out.push('### Communication', '', ...talk);
  if (j.discussed?.length) {
    out.push('### Working with others', '', `You took part in ${plural(j.discussed.length, 'discussion')} on others' issues and pull requests, in ${[...new Set(j.discussed.map((x) => x.repo))].slice(0, 12).join(', ')}:`, '');
    for (const x of j.discussed.slice(0, 20)) out.push(`- ${link(x.title, x.url)} (${x.pr ? 'pull request' : 'issue'} by ${x.author || 'someone'}, ${x.repo})`);
    out.push('');
  }
  if (a.goals.length || a.dates.length) {
    out.push('### Goals and dates', '');
    for (const g of a.goals) out.push(`- Goal: ${g.title} (${g.status}${g.tasks ? `, ${g.done} of ${plural(g.tasks, 'task')} done` : ''})`);
    for (const d of a.dates) out.push(`- Date: ${d.title}, ${d.met}`);
    out.push('');
  }
  return out;
}

const releaseSpan = (r) => (r.releases === 1 ? `${r.firstRelease.tag} (${r.firstRelease.date.slice(0, 10)})` : `${r.firstRelease.tag} (${r.firstRelease.date.slice(0, 10)}) → ${r.lastRelease.tag} (${r.lastRelease.date.slice(0, 10)})`);

/** What shipped: the releases of each repository, and progress month by month. */
function shippedEvidence(j, t) {
  const out = ['### Shipped', ''];
  const released = t.repos.filter((r) => r.releases);
  if (released.length) for (const r of released) out.push(`- **${r.name}**: ${plural(r.releases, 'release')}, ${releaseSpan(r)}`);
  else out.push('- No releases tagged by you in the repositories looked at.');
  out.push('', '| Month | Releases | Pull requests merged | Commits | Shipping code added |', '| --- | --- | --- | --- | --- |');
  for (const m of t.progress) out.push(`| ${m.month} | ${m.releases} | ${m.prs} | ${m.commits} | +${m.added} |`);
  out.push('');
  return out;
}

/** The references, as Markdown: the draft's numbered ones, then the record every section draws on, to check it against. */
export function evidenceMarkdown(j, t = totalsOf(j), { references = [], beyond = [] } = {}) {
  const out = ['## References', ''];
  for (const r of references) out.push(`- **[${r.n}]** ${r.cites.map(citeMarkdown).join('; ')}`);
  if (references.length) out.push('', 'The record behind them:', '');
  out.push(`From ${j.machines.map((m) => `${m.machine}${m.imported ? ' (added from its export)' : ''}`).join(', ')}.`, '');
  if (t.repos.length) {
    out.push(...shippedEvidence(j, t));
    out.push('### Code', '', '| Repository | Commits | Shipping code added / removed | Releases | Active months | Main areas |', '| --- | --- | --- | --- | --- | --- |');
    for (const r of t.repos) out.push(`| ${link(r.name, webUrl(r.remote))} | ${r.commits} | ${r.linesOf ? `+${r.added} / −${r.removed}${r.linesOf < r.commits ? ` (${r.linesOf} commits)` : ''}` : 'not counted'} | ${r.releases} | ${r.months} | ${r.areas.map((a) => a.area).join(', ')} |`);
    out.push('', `${plural(t.commits, 'commit')} in ${plural(t.repos.length, 'repository', 'repositories')}, over ${plural(t.activeMonths, 'month')}. Not counted as shipping code: tests, docs, lock files, vendored and built files, single commits of more than ${BULK} lines (imports, generated code), and commits found only on GitHub or in the app's partial copy of a repository (add the folder you work in to count them).`, '');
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
  out.push(...beyondEvidence(j, t));
  if (beyond.length) {
    out.push('### Beyond the record', '', 'From Your inputs:', '');
    for (const k of [...BEYOND_KINDS, BEYOND_OTHER]) for (const b of beyond.filter((x) => x.kind === k.id)) out.push(`- ${k.label}: ${b.link ? link(b.title, b.link) : b.title}${b.date ? ` (${b.date})` : ''}`);
    out.push('');
  }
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

// Which of the record's kinds of evidence an area draws on, from its name.
const AREA_KINDS = [
  ['design', /architect|design|technical|system|craft|engineering/i],
  ['communication', /communicat|writ|document|clarity|present|inform/i],
  ['collaboration', /collaborat|mentor|team|leader|review|influence|help|together/i],
  ['goals', /goal|impact|deliver|result|outcome|execution|strateg|business|customer|ownership|plan/i],
];
const kindsIn = (text) => AREA_KINDS.filter(([, re]) => re.test(text)).map(([k]) => k);
// By its name; by what it covers when the name says nothing the record knows ("Craft: design and code").
const kindsOf = (area) => (kindsIn(area.name).length ? kindsIn(area.name) : kindsIn(area.about ?? ''));

/** The record's lines for one kind of evidence, for the review with the record only. */
function areaLines(kind, j, t) {
  const a = j.app;
  if (kind === 'design') {
    return [
      t.designCommits ? `Design written down in design records (References: Design and architecture)` : '',
      t.designDecisions ? `Design decisions and trade-offs recorded: ${t.designDecisions}, such as ${a.decisions.filter((d) => d.kind === 'design' || d.kind === 'tradeoff').slice(0, 2).map((d) => d.title).join('; ')}` : '',
      t.plansReviewed ? `${plural(t.plansReviewed, 'plan')} reviewed before the code was written` : '',
      t.interfaceCommits ? `${plural(t.interfaceCommits, 'commit')} to the interfaces between parts` : '',
      t.newFiles ? `${plural(t.newFiles, 'new code file')}, ${plural(t.broadCommits, 'change')} across three or more areas` : '',
      t.prdReviews ? `${plural(t.prdReviews, 'PRD')} checked against the work` : '',
    ].filter(Boolean);
  }
  if (kind === 'communication') {
    return [
      t.prsDescribed ? `${t.prsWellDescribed} of ${plural(t.prsDescribed, 'pull request')} described in 50 words or more` : '',
      t.docsCommits ? `${plural(t.docsCommits, 'commit')} to documentation` : '',
      t.issuesOpened ? `${plural(t.issuesOpened, 'issue')} opened, such as ${j.issues.slice(0, 2).map((x) => link(x.title, x.url)).join('; ')}` : '',
    ].filter(Boolean);
  }
  if (kind === 'collaboration') {
    return [
      t.reviewed ? `${plural(t.reviewed, 'pull request')} of others reviewed` : '',
      t.discussed ? `${plural(t.discussed, 'discussion')} on others' issues and pull requests` : '',
      a.decisions.some((d) => d.kind === 'answer') ? `${plural(a.decisions.filter((d) => d.kind === 'answer').length, 'question')} answered to unblock work` : '',
    ].filter(Boolean);
  }
  return [
    t.goals ? `${t.goalsDone} of ${plural(t.goals, 'goal')} done: ${a.goals.slice(0, 3).map((g) => g.title).join('; ')}` : '',
    t.dates ? `${t.datesOnTime} of ${plural(t.dates, 'date')} met on time` : '',
    t.outcomes ? `${t.achieved} of ${plural(t.outcomes, 'outcome')} measured after shipping achieved` : '',
  ].filter(Boolean);
}

/**
 * What stands between the record and the top rating, each with what would close it: what a top
 * performer's record has that this one does not show. From the facts only, for you, not the form.
 */
export function gapsOf(j, t = totalsOf(j), s = null) {
  const read = j.github.some((g) => g.asked);
  const out = [];
  if (s) out.push(...beyondGaps(s, j.period));
  if (t.commits && !t.releases) out.push({ key: 'releases', gap: 'No releases tagged in the period, so progress does not show as shipped', action: 'Tag each release, so what reached users and when is on the record' });
  if (!t.goals) out.push({ key: 'goals', gap: 'No goals recorded for the period', action: "Set the next period's goals with dates (Goals) and tie the work to them" });
  if (!t.outcomes) out.push({ key: 'outcomes', gap: 'No outcome measured after shipping: what the work changed for users or the business is not shown', action: 'Agree one outcome for the main product (usage, time saved, errors) and measure it after the next release (Outcome proof)' });
  if (!t.dates) out.push({ key: 'dates', gap: 'No committed dates', action: 'Commit to dates for the next release (Plan → Dates) and meet them' });
  else if (t.datesOnTime < t.dates) out.push({ key: 'late', gap: `${t.dates - t.datesOnTime} of ${plural(t.dates, 'committed date')} not met on time`, action: 'Name the risk early and move the date before it passes, or cut scope' });
  if (read && !t.reviewed) out.push({ key: 'reviews', gap: "No reviews of others' work", action: "Review teammates' pull requests each week: it shows leadership beyond your own delivery" });
  if (t.broadCommits >= 10 && t.designCommits + t.designDecisions < t.broadCommits / 10) out.push({ key: 'design', gap: `Few design records for ${plural(t.broadCommits, 'change')} across many parts`, action: 'A short design record for each change that spans several parts, shared before building' });
  if (t.prsDescribed >= 5 && t.prsWellDescribed < t.prsDescribed * 0.8) out.push({ key: 'descriptions', gap: `${t.prsDescribed - t.prsWellDescribed} of ${plural(t.prsDescribed, 'pull request')} described in under 50 words`, action: 'Describe each change by what it does for users, so others can follow the progress' });
  if (read && !t.issuesOpened && !t.discussed) out.push({ key: 'together', gap: "Little visible work with others on GitHub: no issues raised, no part in others' discussions", action: 'Raise the problems you see as issues and take part in the ones others raise' });
  // Those the record shows first; then influence beyond your own work.
  return withSteps([...out.filter((g) => !g.kind), ...out.filter((g) => g.kind)], j, t);
}

/**
 * Each gap with suggested steps to close it: concrete, from your own record where it has something
 * to start from (your main product, a roadblock you solved, a design decision), else the usual way.
 */
export function withSteps(gaps, j, t = totalsOf(j)) {
  const a = j.app ?? {};
  const product = t.repos[0]?.name ?? null;
  const release = t.repos.find((r) => r.lastRelease)?.lastRelease?.tag ?? null;
  const solved = (a.roadblocks ?? []).find((r) => r.solved)?.title ?? null;
  const decision = (a.decisions ?? []).find((d) => d.kind === 'design' || d.kind === 'tradeoff')?.title ?? null;
  const goal = (a.goals ?? []).find((g) => g.status !== 'done')?.title ?? null;
  const q = (x) => `"${clip(x, 80)}"`;
  const on = product ? ` on ${product}` : '';
  const STEPS = {
    releases: [`Tag the next release${on} (git tag v…, or a GitHub release) with a line on what it brings users`, 'Tag past releases from their merge commits, so the period shows what shipped and when'],
    goals: [`Write two or three goals for the next period${product ? `, one about ${product}` : ''}, each with a measure and a date (Goals)`, 'Agree them with your manager, so the review reads against them', 'Look at them once a month and note what moved'],
    outcomes: [`Pick one number ${product ? `${product} should move` : 'your main work should move'} (usage, time saved, errors) and write down where it is today`, 'Set a target and the date to read it again (Outcome proof)', 'After the release, read it and share the result in one paragraph'],
    dates: [`Commit to a date for the next release${on} (Plan → Dates)`, 'Share it with the people who depend on it', 'Check it weekly; if it slips, say so early and cut scope'],
    late: ['For each date at risk, name the risk this week and tell the people waiting on it', 'Move the date before it passes, or cut scope to keep it', 'In the next plan, leave room for review and testing'],
    reviews: ["Review two of your teammates' pull requests each week", 'Leave one comment that teaches something, not only approves', 'Ask to be added as a reviewer on the parts you know best'],
    design: [`Write a one-page design record before the next change that spans several parts${decision ? `, like the one for ${q(decision)}` : ''}`, 'Share it for comments before building', 'Keep it next to the code (docs/adr or docs/design)'],
    descriptions: ['Open each pull request with what it changes for users and why, in two or three sentences', 'Add how it was checked and what to look at first', 'Link the issue or goal it serves'],
    together: ['Raise the next problem you see as an issue, with what you found', 'Comment on one issue or pull request of someone else each week', 'Answer a question in your team channel with a link to the fix'],
    initiative: [`Pick one problem that slows the whole team${solved ? `, like the one you solved in ${q(solved)}` : ''}, and propose a fix in one page`, 'Get one other person to sponsor or join it, and set a goal and a date', 'Report progress monthly and record it under Beyond the record'],
    writing: [`Outline a post on ${solved ? `how you solved ${q(solved)}` : decision ? `the decision ${q(decision)}` : product ? `what you built in ${product} and why` : 'a problem you solved this period'}: the problem, what you tried, what worked`, 'Ask your manager where it fits: the team wiki, the company blog, or outside', 'Publish it, then add the link under Beyond the record'],
    talk: [`Offer a 15-minute demo of ${product ? `${product}${release ? ` ${release}` : ''}` : 'your main work'} at the next team or all-hands meeting`, 'Turn it into a tech talk for a wider audience (another team, a meetup)', 'Add it under Beyond the record, with the slides or recording'],
    mentoring: ['Offer to pair with a newer teammate on their next piece of work', `Write an onboarding note for ${product ?? 'the area you know best'} and walk someone through it`, 'Join the interview loop, then note it under Beyond the record'],
  };
  const fallback = ['Break it into one first step you can do this week, and put it on your calendar', 'Tell your manager you are working on it, so it counts', 'Note what you did and when, so the next review can show it'];
  return gaps.map((g) => ({ ...g, steps: g.steps?.length ? g.steps : (STEPS[g.kind ?? g.key] ?? fallback) }));
}

/** Influence beyond your own work that "Beyond the record" doesn't show for the period: initiatives, writing, talks, mentoring. */
export function beyondGaps(s, period) {
  const p = period?.start != null ? period : periodOf(period?.key ?? period);
  const have = new Set(beyondIn(s, p).map((b) => b.kind));
  return BEYOND_KINDS.filter((k) => !have.has(k.id)).map((k) => ({ gap: k.gap, action: k.action, kind: k.id }));
}

/** The review with the evidence only: each section from the facts, for you to write up. */
export function plainMarkdown(j, s, { who = '', reminders = [] } = {}) {
  const t = totalsOf(j);
  const values = valuesOf(s.values);
  const scale = scaleOf(s.scale);
  const out = [`# Self review: ${j.period.label}`, '', `${who ? `${who} · ` : ''}the record sorted into the sections, not written up yet; the data is in References.`, ''];
  out.push(`## ${SECTIONS[0]}`, '');
  const parts = [];
  if (t.releases) parts.push(`${plural(t.releases, 'release')} shipped`);
  if (t.commits) parts.push(`${plural(t.commits, 'commit')} across ${plural(t.repos.length, 'repository', 'repositories')}`);
  if (t.prsMerged) parts.push(`${plural(t.prsMerged, 'pull request')} merged`);
  if (t.reviewed) parts.push(`${plural(t.reviewed, 'pull request')} of others reviewed`);
  if (t.bugsFixed) parts.push(`${plural(t.bugsFixed, 'bug')} fixed`);
  if (t.outcomes) parts.push(`${t.achieved} of ${plural(t.outcomes, 'outcome')} measured after shipping achieved`);
  out.push(parts.length ? `${parts.join('; ')}.` : 'Nothing was found for this period.', '');
  for (const r of t.repos.slice(0, 8)) out.push(`- **${r.name}**: ${r.releases ? `shipped ${releaseSpan(r)}` : 'work in progress, no release tagged'} (References: Shipped, Code)`);
  if (t.progress.length > 1) out.push(`- Month by month: ${t.progress.map((m) => `${m.month} ${[m.releases ? plural(m.releases, 'release') : '', m.prs ? plural(m.prs, 'pull request') : '', `+${m.added} lines`].filter(Boolean).join(', ')}`).join('; ')}`);
  if (t.repos.length) out.push('');
  out.push(`## ${SECTIONS[1]}`, '');
  if (j.app.roadblocks.length) for (const r of j.app.roadblocks.slice(0, 10)) out.push(`- **${r.title}**: ${r.blockers[0]}${r.solved ? `. Solved${r.how ? `: ${r.how}` : ''}` : '. Still open'}`);
  else out.push('No roadblocks were recorded. Add the ones you remember.');
  for (const x of j.app.afterwards.slice(0, 6)) out.push(`- ${link(x.title, x.link)} ${x.what}`);
  for (const area of areasOf(s)) {
    const found = [...new Set(kindsOf(area).flatMap((k) => areaLines(k, j, t)))];
    out.push('', `## ${area.name}`, '', ...(found.length ? found.map((l) => `- ${l}`) : ['Nothing in the record shows this yet; add your own examples.']));
  }
  out.push('', `## ${SECTIONS[2]}`, '');
  if (!values.length) out.push('Add your company values in Your inputs to have examples matched to each.');
  for (const v of values) out.push(`- **${v.name}**: (an example from the work above)`);
  out.push('', `## ${SECTIONS[3]}`, '');
  const strong = [];
  if (t.repos[0]) strong.push(`Most work in ${t.repos[0].name}${t.repos[0].areas[0] ? ` (${t.repos[0].areas[0].area})` : ''}`);
  if (t.releases) strong.push(`Shipping steadily: ${plural(t.releases, 'release')} over ${plural(t.progress.filter((m) => m.releases).length, 'month')}`);
  if (t.reviewed) strong.push(`${plural(t.reviewed, 'review')} of others' work`);
  if (t.designCommits || t.designDecisions) strong.push('Design written down before and while building');
  out.push(strong.length ? `- ${strong.join('\n- ')}` : '- (to write)', '');
  out.push(`## ${SECTIONS[4]}`, '', scale.length ? `Your scale: ${scale.join(' · ')}. Your choice; the evidence is below.` : 'Add your rating scale in Your inputs; the evidence is below.', '');
  out.push(...gapsMarkdown(gapsOf(j, t, s), s, reminders));
  return `${out.join('\n')}\n${evidenceMarkdown(j, t, { beyond: beyondIn(s, periodOf(j.period.key)) })}\n`;
}

/** The facts for the model, compact: numbers, then the work itself. */
function factsForModel(j) {
  const t = totalsOf(j);
  const all = j.repos.reduce((n, r) => n + r.commits.length, 0) || 1;
  const repos = j.repos.map((r) => {
    const size = (c) => (c.added === null ? c.files * 20 : Math.min(c.added + c.removed, BULK));
    // Each repository's largest commits, in proportion to its share of the work.
    const n = Math.max(3, Math.min(60, Math.round((SAMPLES * r.commits.length) / all)));
    // And the ones that show design: design records, interfaces, new parts, changes across areas.
    const shaped = (c) => c.design || c.interfaces || c.newFiles >= 2 || c.spread >= 3;
    const big = [...new Set([...[...r.commits].sort((a, b) => size(b) - size(a)).slice(0, n), ...r.commits.filter(shaped).slice(-Math.ceil(n / 3))])];
    const tags = (c) => [c.added === null ? `${c.files} files` : `+${c.added}/−${c.removed}`, c.design ? 'design record' : '', c.docs ? 'docs' : '', c.interfaces ? 'interface' : '', c.newFiles ? `${plural(c.newFiles, 'new file')}` : '', c.spread >= 3 ? `across ${c.spread} areas` : ''].filter(Boolean).join(', ');
    return { repo: r.name, ...Object.fromEntries(Object.entries(t.repos.find((x) => x.name === r.name) ?? {}).filter(([k]) => !['name', 'remote'].includes(k))), commits_shown: `${big.length} of ${r.commits.length}`, commits_sample: big.map((c) => `${c.date.slice(0, 10)} ${short(c)} ${c.subject} (${tags(c)})`) };
  });
  const a = j.app;
  return {
    period: j.period.label,
    // So an empty list from a GitHub that was not read is not taken as nothing done.
    github: j.github.length ? j.github.map((g) => (g.asked ? (g.errors?.length ? `read, with gaps: ${g.errors.join('; ')}` : 'read') : `not read${g.error ? `: ${g.error}` : ''}`)) : ['not read'],
    totals: Object.fromEntries(Object.entries(t).filter(([k]) => !['repos', 'prRepos', 'progress'].includes(k))),
    shipped: {
      releases: j.repos.filter((r) => r.releases?.length).map((r) => ({ repo: r.name, releases: r.releases.length, list: r.releases.slice(-60).map((x) => `${x.date.slice(0, 10)} ${x.tag}`) })),
      by_month: t.progress,
    },
    repositories: repos,
    pull_requests_merged: j.prs.slice(0, 200).map((x) => `${x.date.slice(0, 10)} ${x.repo}: ${x.title} ${x.url}${x.words != null ? ` (description: ${x.words} words${x.sections ? `, ${plural(x.sections, 'section')}` : ''})` : ''}`),
    reviews_of_others: j.reviewed.slice(0, 80).map((x) => `${x.repo}: ${x.title} by ${x.author}`),
    design_and_architecture: {
      decisions: a.decisions.slice(-80).map((d) => `${d.date.slice(0, 10)} ${d.project} [${KIND[d.kind] ?? d.kind}] ${d.title}: ${d.decision}${d.why ? ` (why: ${d.why})` : ''}`),
      design_record_commits: commitsWith(j, (c) => c.design, 30),
      interface_commits: commitsWith(j, (c) => c.interfaces, 30),
      prd_reviews: a.prdReviews.map((r) => `${r.date.slice(0, 10)} ${r.project}: ${r.title} (${r.counts})`),
    },
    communication: {
      docs_commits: commitsWith(j, (c) => c.docs, 30),
      issues_opened: (j.issues ?? []).slice(0, 60).map((x) => `${x.date.slice(0, 10)} ${x.repo}: ${x.title} ${x.url}`),
    },
    collaboration: {
      discussions_on_others_work: (j.discussed ?? []).slice(0, 60).map((x) => `${x.repo}: ${x.title} (${x.pr ? 'pull request' : 'issue'} by ${x.author}) ${x.url}`),
    },
    goals: a.goals.map((g) => `${g.title} (${g.status}, ${g.done} of ${g.tasks} tasks done)`),
    dates: a.dates.map((d) => `${d.title}: ${d.met}`),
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
  const areas = areasOf(s);
  const guide = s.skills?.length ? skillText(s.skills) : '';
  const beyond = beyondIn(s, periodOf(j.period.key));
  const target = targetOf(s);
  return [
    `Write a first draft of a self review for ${who || 'the person'}, for ${j.period.label}, in the first person ("I"), from the facts below only.`,
    'Rules:',
    '- Written for executives: the products and capabilities I delivered, who they serve and what they make possible for the business, in plain words a non-engineer follows. No code specifics in the text: no commit ids, file, module or function names, line counts, languages or libraries (unless choosing one was the business decision). Name a product by its product name, not its repository path.',
    '- The data stays in the references: every claim carries a reference marker like [1] in the text, and "references" lists, for each marker, what backs it: pull request URLs, short commit ids, release tags and the numbers from the facts. Numbers in the text only where an executive needs them (releases shipped, months, goals met); the rest go in the references.',
    '- Every claim comes from the facts. Do not invent numbers, people, customers, users or impact; where the facts do not show the business effect, describe what the product does and leave the effect unsaid.',
    `- Aim for the top: make the case for ${scale[0] ? `"${scale[0]}"` : 'the top rating'}, leading with the strongest evidence, confident without inflating. Then in "gaps", what stands between this record and ${s.nextLevel ? `${target}, the level the person aims for next` : 'that level'}: each gap as what the facts show against what a top performer shows, with a concrete action that closes it (where possible one that can be done before the review). Honest: a gap the facts show is named, not hidden. Gaps in initiatives led, writing (blogs, articles, white papers), talks and mentoring are listed separately from <beyond_the_record>: leave those out of "gaps".`,
    beyond.length ? '- <beyond_the_record> is what the person did that the code record cannot show (initiatives led, writing, talks, mentoring, recognition), from their own notes: use it in the areas, values and strengths it fits, with the item itself as the reference.' : '',
    '- Plain, specific, confident without inflating. No money amounts. Group the work by product or business theme; lead with the most significant: the problem solved and what it made possible.',
    '- Show the progress on what shipped: the releases and the capabilities that reached users, and how each product moved over the period ("shipped" in the facts). Tests and testing are not a theme, a strength or a development area: leave them out.',
    '- Beyond delivery, cover what a leader weighs: the product and architecture direction set (decisions and their trade-offs, plans reviewed), how the work was communicated, how the person worked with others, and the goals and dates it served.',
    areas.length ? '- For each area under <review_areas>, two to five bullets of what the facts show in it, each with its reference markers; where they show little, say so plainly and name what would show it next time.' : '- No review areas were given: leave "areas" empty.',
    '- Where "github" in the facts says it was not read, or read with gaps, do not conclude that pull requests, reviews, issues or discussions are missing: say they could not be checked.',
    '- Work "done with agents" was directed and reviewed by the person: say "I delivered", not "an agent".',
    '- Strengths and development areas cover the areas beyond the code too. Development areas are honest and constructive, from gaps the facts show (for example large changes with no design record, short pull request descriptions, few reviews of others, work concentrated in one area); each with a concrete next step.',
    values.length ? '- For each company value, give one to three examples from the facts that show it; if the facts show none, say so plainly instead of stretching.' : '- No company values were given: leave "values" empty.',
    scale.length ? `- Suggest one rating from this scale, exactly as written: ${scale.map((x) => `"${x}"`).join(', ')}, with the reasons from the facts. If the facts are too thin to judge, say so in "why" and pick the level they support.` : '- No rating scale was given: leave "rating" null.',
    guide ? '- Follow the skills under <shared_skills>, shared for writing this kind of review: their structure, emphasis, wording and examples, wherever they do not conflict with the rules above on facts and references. The answer stays the JSON below; put what a skill asks for in the section it belongs to.' : '',
    'Answer with JSON only:',
    '{"accomplishments": "<Markdown: a ### heading per product or business theme, bullets on what it does for its users and the business, with [n] markers>", "roadblocks": "<Markdown bullets: the roadblock, then how I solved it, with [n]>", "areas": [{"area": "<name as given>", "text": "<Markdown bullets with [n]>"}], "values": [{"value": "<name as given>", "examples": "<Markdown with [n]>"}], "strengths": "<Markdown bullets>", "development": "<Markdown bullets>", "gaps": [{"gap": "<what the record lacks for the top level>", "action": "<what would close it>"}], "references": [{"n": 1, "cites": ["<a pull request URL, a short commit id, a release tag, or a number from the facts with what it counts>"]}], "rating": {"level": "<from the scale>", "why": "<Markdown>"}}  (rating: null when no scale was given)',
    areas.length ? `<review_areas>\n${areas.map((v) => `- ${v.name}${v.about ? `: ${v.about}` : ''}`).join('\n')}\n</review_areas>` : '',
    guide ? `<shared_skills>\n${guide}\n</shared_skills>` : '',
    beyond.length ? `<beyond_the_record>\n${beyond.map((b) => `- ${b.kind}: ${b.title}${b.date ? ` (${b.date})` : ''}${b.link ? ` ${b.link}` : ''}`).join('\n')}\n</beyond_the_record>` : '',
    values.length ? `<company_values>\n${values.map((v) => `- ${v.name}${v.about ? `: ${v.about}` : ''}`).join('\n')}\n</company_values>` : '',
    `<facts>\n${JSON.stringify(factsForModel(j))}\n</facts>`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * A draft's references, checked against the record when it is given: a link or commit id the
 * record does not have is dropped (a model's slip, not a source); numbers and words are kept.
 */
function referencesOf(list, j, more = []) {
  const urls = j ? new Set([...(JSON.stringify(j).match(/https?:\/\/[^\s"')\]]+/g) ?? []), ...more]) : null;
  const shas = j ? j.repos.flatMap((r) => r.commits.map((c) => c.sha)) : null;
  const known = (c) => {
    if (!j) return true;
    if (/^https?:\/\//.test(c)) return urls.has(c.replace(/[.,;]+$/, ''));
    if (/^[0-9a-f]{7,40}$/.test(c)) return shas.some((x) => x.startsWith(c));
    return true;
  };
  return (Array.isArray(list) ? list : [])
    .map((r) => ({ n: Number(r?.n), cites: (Array.isArray(r?.cites) ? r.cites : []).map((c) => clip(c, 300)).filter((c) => c && known(c)).slice(0, 12) }))
    .filter((r) => Number.isInteger(r.n) && r.n > 0 && r.n < 1000 && r.cites.length)
    .sort((a, b) => a.n - b.n);
}

/** The model's answer, checked: the sections; a rating only from the scale; references only the record has. */
export function parseDraft(text, s, j = null) {
  const r = parseJsonReply(text);
  if (!r || typeof r !== 'object' || typeof r.accomplishments !== 'string') throw new Error('The model gave no review');
  const scale = scaleOf(s.scale);
  const names = valuesOf(s.values).map((v) => v.name.toLowerCase());
  const areaNames = areasOf(s).map((v) => v.name.toLowerCase());
  const level = r.rating?.level && scale.find((x) => x.toLowerCase() === String(r.rating.level).trim().toLowerCase());
  return {
    accomplishments: String(r.accomplishments).trim(),
    roadblocks: String(r.roadblocks ?? '').trim(),
    areas: (Array.isArray(r.areas) ? r.areas : []).filter((v) => areaNames.includes(String(v?.area ?? '').trim().toLowerCase())).map((v) => ({ area: String(v.area).trim(), text: String(v.text ?? '').trim() })),
    values: (Array.isArray(r.values) ? r.values : []).filter((v) => names.includes(String(v?.value ?? '').trim().toLowerCase())).map((v) => ({ value: String(v.value).trim(), examples: String(v.examples ?? '').trim() })),
    strengths: String(r.strengths ?? '').trim(),
    development: String(r.development ?? '').trim(),
    rating: level ? { level, why: String(r.rating.why ?? '').trim() } : null,
    references: referencesOf(r.references, j, beyondOf(s.beyond).map((b) => b.link).filter(Boolean)),
    gaps: (Array.isArray(r.gaps) ? r.gaps : []).map((g) => ({ gap: clip(g?.gap, 300), action: clip(g?.action, 300) })).filter((g) => g.gap && g.action).slice(0, 10),
  };
}

/** The written draft as Markdown, with the evidence under it. */
export function draftMarkdown(j, s, d, { who = '', by = '', reminders = [] } = {}) {
  const values = valuesOf(s.values);
  const scale = scaleOf(s.scale);
  const out = [`# Self review: ${j.period.label}`, '', `${who ? `${who} · ` : ''}a first draft${by ? ` written by ${by}` : ''} from the record. Each [n] points to its reference at the end; check them before you submit it.`, ''];
  out.push(`## ${SECTIONS[0]}`, '', d.accomplishments || '(to write)', '');
  out.push(`## ${SECTIONS[1]}`, '', d.roadblocks || 'No roadblocks were recorded. Add the ones you remember.', '');
  for (const a of areasOf(s)) out.push(`## ${a.name}`, '', (d.areas ?? []).find((x) => x.area.toLowerCase() === a.name.toLowerCase())?.text || 'Nothing in the record shows this yet; add your own examples.', '');
  out.push(`## ${SECTIONS[2]}`, '');
  if (!values.length) out.push('Add your company values in Your inputs to have examples matched to each.', '');
  for (const v of values) out.push(`### ${v.name}`, '', d.values.find((x) => x.value.toLowerCase() === v.name.toLowerCase())?.examples || 'No example in the record; add one of your own.', '');
  out.push(`## ${SECTIONS[3]}`, '', '### Strengths', '', d.strengths || '(to write)', '', '### Development areas', '', d.development || '(to write)', '');
  out.push(`## ${SECTIONS[4]}`, '');
  if (d.rating) out.push(`Suggested: **${d.rating.level}**${scale.length ? ` (of ${scale.join(' · ')})` : ''}. The rating is yours to choose.`, '', d.rating.why, '');
  else out.push(scale.length ? `Your scale: ${scale.join(' · ')}. Your choice; no level was suggested.` : 'Add your rating scale in Your inputs for a suggested level.', '');
  out.push(...gapsMarkdown(draftGaps(j, s, d), s, reminders));
  return `${out.join('\n').trimEnd()}\n\n${evidenceMarkdown(j, totalsOf(j), { references: d.references ?? [], beyond: beyondIn(s, periodOf(j.period.key)) })}\n`;
}

/** A draft's gaps: the model's from the record, then those beyond it that "Beyond the record" doesn't show. */
export function draftGaps(j, s, d) {
  return d.gaps?.length ? withSteps([...d.gaps.filter((g) => !g.kind), ...beyondGaps(s, periodOf(j.period.key))], j) : gapsOf(j, totalsOf(j), s);
}

/** The gaps to the next level, as a section of its own, with your reminders (for you; not for the form). */
function gapsMarkdown(gaps, s, reminders = []) {
  const top = targetOf(s);
  const out = [`## To reach ${top}`, '', `What stands between this record and ${top}, and how to close it. For you, not the form.`, ''];
  const line = (g) => [`- **${g.gap}.** ${g.action}.`.replace(/\.\./g, '.'), ...(g.steps ?? []).map((x) => `  - ${x}`)].join('\n');
  const shown = gaps.filter((g) => !g.kind);
  const beyond = gaps.filter((g) => g.kind);
  if (!gaps.length) out.push('Nothing in the record falls short of it; check the draft against your own sense of the year.', '');
  for (const g of shown) out.push(line(g));
  if (shown.length) out.push('');
  if (beyond.length) {
    out.push('### Beyond your own work', '', 'Initiatives, writing, talks and mentoring weigh more at each level up; the app can\'t see them, so add what you did under Beyond the record in Your inputs.', '');
    for (const g of beyond) out.push(line(g));
    out.push('');
  }
  const open = reminders.filter((r) => !r.done).sort((a, b) => a.due.localeCompare(b.due));
  if (open.length) {
    out.push('### Reminders', '');
    for (const r of open) out.push(`- ${r.due}: ${r.action}${r.gap ? ` (${r.gap})` : ''}`, ...(r.steps ?? []).map((x) => `  - ${x}`));
    out.push('');
  }
  return out;
}

/** A reference's cite as Markdown: a pull request or issue link as "owner/repo#12", a commit id as code. */
function citeMarkdown(c) {
  const m = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/(?:pull|issues)\/(\d+)/.exec(c);
  if (m) return `[${m[1]}#${m[2]}](${c})`;
  if (/^https?:\/\//.test(c)) return `<${c}>`;
  return /^[0-9a-f]{7,40}$/.test(c) ? `\`${c}\`` : c;
}

/** What a draft was written from, to tell when the record has changed since. */
export const signatureOf = (j) => {
  const t = totalsOf(j);
  return ['v2', t.commits, t.prsMerged, t.reviewed, t.appMerged, t.finished, t.roadblocks, t.outcomes, t.decisions, t.goals, t.issuesOpened, t.discussed, j.machines.map((m) => m.machine).sort().join('+')].join('/');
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
      if (commits.length) withCommits.push({ name: r.name, remote: r.remote, commits, releases: await releasesIn(r, s.emails, p) });
    }
    const agents = this.store.list().map((agent) => ({ agent, project: this.manager.projectInfo?.(agent)?.name ?? null }));
    const d = this.store.data;
    const dates = [];
    for (const [key, rec] of Object.entries(d.milestones ?? {})) {
      let name = key;
      try {
        name = this.manager.resolveProject?.(key)?.name ?? key;
      } catch {}
      for (const [id, label] of STAGES) if (rec?.dates?.[id]) dates.push({ project: name, label, date: rec.dates[id], reachedAt: rec.reached?.[id] ?? null });
    }
    const app = appFacts({ p, events: this.worklog?.state?.events ?? [], agents, quality: this.quality ? Object.values(this.quality.state.items) : [], decisions: Object.values(d.decisions?.items ?? {}), goals: Object.values(d.goals ?? {}), dates, prdReviews: d.prdReviews ?? [] });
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
    const github = s.github ? await this.github(p, { users: s.githubUsers, emails: s.emails, repos: [...agentRepos.values()] }) : { asked: false, error: null, errors: [], users: {}, merged: [], reviewed: [], issues: [], discussed: [], repos: [] };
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
      defaultAreas: DEFAULT_AREAS,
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
    const reminders = this.reminders();
    return {
      period: { key: p.key, label: p.label },
      totals: totalsOf(j),
      looked: local.looked,
      emails: s.emails,
      github: j.github.map((g) => ({ asked: g.asked, error: g.error, errors: g.errors ?? [], users: g.users ?? {} })),
      markdown: drafted ? draftMarkdown(j, s, saved.sections, { who, by: saved.by, reminders }) : plainMarkdown(j, s, { who, reminders }),
      target: targetOf(s),
      gaps: drafted ? draftGaps(j, s, saved.sections) : gapsOf(j, totalsOf(j), s),
      reminders,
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
      const sections = parseDraft(text, s, j);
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

  // ------------------------------------------------------------ reminders for the next level

  /** Your reminders, soonest first: { id, gap, action, due: "YYYY-MM-DD", at, done }. */
  reminders() {
    return [...(this.store.data.selfReview?.reminders ?? [])].sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)) || a.due.localeCompare(b.due));
  }

  /** A reminder to close a gap (or anything toward the next level), on a date; Today shows it from three days before. */
  remind({ gap = '', action, due, steps = [] } = {}) {
    const text = clip(action, 300);
    if (!text) throw err(400, 'Say what to be reminded of');
    const day = dueDay(due);
    const st = (this.store.data.selfReview ??= {});
    const list = (st.reminders ??= []);
    if (list.filter((r) => !r.done).length >= 50) throw err(400, 'At most 50 open reminders');
    const todo = (Array.isArray(steps) ? steps : []).map((x) => clip(x, 300)).filter(Boolean).slice(0, 6);
    const same = list.find((r) => !r.done && r.action === text);
    if (same) Object.assign(same, { due: day, gap: clip(gap, 300) || same.gap, steps: todo.length ? todo : (same.steps ?? []) });
    else list.push({ id: Math.random().toString(16).slice(2, 10), gap: clip(gap, 300), action: text, steps: todo, due: day, at: new Date().toISOString(), done: null });
    this.store.save();
    return this.reminders();
  }

  /** Done (or not after all), or moved to another day. */
  setReminder(id, { done, due } = {}) {
    const r = (this.store.data.selfReview?.reminders ?? []).find((x) => x.id === id);
    if (!r) throw err(404, 'No such reminder');
    if (due !== undefined) r.due = dueDay(due);
    if (done !== undefined) r.done = done ? new Date().toISOString() : null;
    this.store.save();
    return this.reminders();
  }

  removeReminder(id) {
    const st = this.store.data.selfReview;
    const i = (st?.reminders ?? []).findIndex((x) => x.id === id);
    if (i < 0) throw err(404, 'No such reminder');
    st.reminders.splice(i, 1);
    this.store.save();
    return this.reminders();
  }

  /** Today's items: the reminders due within three days, or past due, not done. */
  todayItems(now = new Date()) {
    const today = localDay(now);
    const soon = localDay(new Date(now.getTime() + 3 * DAY));
    return this.reminders()
      .filter((r) => !r.done && r.due <= soon)
      .map((r) => {
        const late = r.due < today;
        return { id: `growth:${r.id}`, kind: 'growth', label: 'Next level', title: r.action, why: [late ? `was due ${r.due}` : r.due === today ? 'due today' : `due ${r.due}`, r.gap].filter(Boolean).join(' · '), score: late ? 33 : 43, at: r.at, due: `${r.due}T09:00:00`, reminderId: r.id, steps: r.steps ?? [] };
      });
  }

  /** Write the review to its file (again: replaced). Nothing is sent. */
  async save(key) {
    const r = await this.report(key);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(r.file, r.markdown);
    return { ...r, saved: true };
  }
}
