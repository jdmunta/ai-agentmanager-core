// Production readiness: a project checked against your organization's list of what a service needs
// before it goes to production, each item verified rather than assumed.
//
//   The list   One Markdown file, ~/.agentmanager/readiness.md: a "## Area" heading, then one item a
//              line. It starts from DEFAULT_TEMPLATE; you edit it for your organization (in the page,
//              the CLI or by hand). A project can add items of its own and skip ones that don't apply,
//              with the reason (kept here, not in the file).
//   Who checks An item's marks say how it is verified:
//                [app:ci] ...    the app, from what it already knows (APP_CHECKS): CI on the default
//                                branch, security alerts, dependencies, the health URLs in Ops, critical
//                                bugs, failing pull requests, a runbook, a file in the repository
//                [person] ...    someone signs it off, with a note or a link (an on-call owner named)
//                no mark         an agent: one read-only Claude Code call in the repository (Read, Grep,
//                                Glob, nothing else) answers each item with evidence: a file, a line,
//                                and that line quoted. The app opens the file and looks for the quote;
//                                "met" without evidence that is really there counts as not verified.
//                [should] ...    worth having, not blocking (with any of the above)
//   The result Ready (every item passed), Ready with exceptions (only [should] items open) or Not ready,
//              with what each item rests on. A gap can be handed to an agent as a backlog task. The
//              GA date's checklist (milestones.js) counts what is still open.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';
import { parseJsonReply } from './brief.js';
import { norm, quoteIn } from './docreview.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const str = (v, n) => clip(String(v ?? '').trim(), n);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const MAX_ITEMS = 80;
export const MAX_ITEM_CHARS = 300;
const MAX_RUNS = 8;
const MAX_FILE_BYTES = 2_000_000;

export const readinessFile = () => path.join(paths.home, 'readiness.md');

export const DEFAULT_TEMPLATE = `# Production readiness

<!-- Your organization's list: a "## Area" heading, then one item a line. How each is checked:
       [app:<check>]  the app checks it itself: ci, security, deps, health, bugs, prs, runbook, file:<path>
       [person]       someone signs it off, with a note or a link
       no mark        an agent reads the repository and shows the file and line it rests on
       [should]       worth having, not blocking; marks combine: [person, should] -->

## Observability
- Errors and requests are logged with enough context to debug, and secrets and personal data are kept out of the logs
- The service exposes metrics for its traffic, errors and latency
- Alerts are defined for the service being down and for its error rate, and they go to the on-call
- [should] A dashboard shows the service's health at a glance

## Reliability
- [app:health] The deployed service answers its health checks
- The service has a health or readiness endpoint
- Calls to other services and databases have timeouts, and retries are bounded
- The service shuts down gracefully: in-flight work finishes or is safely abandoned
- [person] There is a rollback plan, and it has been tried
- [person, should] Backups are taken and a restore has been tested
- [person, should] It has been load-tested at the expected peak

## Security
- [app:security] No open critical or high security alerts
- Secrets are read from the environment or a secret store, never committed to the repository
- Every endpoint that needs it checks authentication and authorization
- Input from users and other systems is validated before it is used
- [app:deps, should] Dependencies are up to date

## Quality
- [app:ci] CI passes on the default branch
- [app:bugs] No critical or high bugs are open
- [app:prs] No open pull request has failing checks
- Automated tests cover the main paths, and CI runs them

## Operations
- [person] An owner and an on-call rotation are named
- [app:runbook] A support runbook is written for it
- [person] Escalation contacts are listed

## Release
- Database migrations are backward compatible, so the previous version still runs against them
- [should] Risky changes are behind feature flags that can be turned off without a deploy
- [app:file:CHANGELOG.md, should] A changelog says what changed
- [should] The README says how to run, configure and deploy it
`;

/** What the app can check for itself: key -> label. `file:<path>` is checked as well. */
export const APP_CHECKS = {
  ci: 'CI on the default branch (Ops)',
  security: 'Security alerts (Ops)',
  deps: 'Dependencies (Ops)',
  health: 'Health URLs (Ops)',
  bugs: 'Critical and high bugs (Bugs)',
  prs: 'Failing pull requests',
  runbook: 'A runbook (Runbooks)',
};
export const OUTCOMES = { pass: 'Passed', fail: 'Not met', unverified: 'Not verified', waiting: 'Waiting for sign-off', na: 'May not apply', skipped: 'Skipped' };
export const VERDICTS = { ready: 'Ready', exceptions: 'Ready with exceptions', 'not-ready': 'Not ready' };

/** A stable key from an item's words. */
export const keyOf = (text) =>
  norm(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/, '') || 'item';

/** One mark: "app:ci", "person", "should"... -> what it sets, or null when it isn't one. */
function markOf(m) {
  const s = m.trim().toLowerCase();
  if (s === 'person' || s === 'manual' || s === 'sign-off' || s === 'signoff') return { how: 'person' };
  if (s === 'agent') return { how: 'agent' };
  if (s === 'should' || s === 'optional') return { level: 'should' };
  if (s === 'must' || s === 'required') return { level: 'must' };
  const app = m.trim().match(/^app\s*:\s*(.+)$/i);
  if (!app) return null;
  const check = app[1].trim();
  const file = check.match(/^file\s*:\s*(.+)$/i);
  if (file) {
    const p = file[1].trim();
    if (!p || path.isAbsolute(p) || p.split(/[\\/]/).includes('..')) return null;
    return { how: 'app', check: `file:${p}` };
  }
  return APP_CHECKS[check.toLowerCase()] ? { how: 'app', check: check.toLowerCase() } : null;
}

/**
 * A list's text -> { areas: [{ name, items: [{ key, text, how, check, level, area }] }], problems }.
 * Comments and the title are left out; an item before any heading goes under "General".
 */
export function parseTemplate(text) {
  const areas = [];
  const problems = [];
  const seen = new Set();
  let area = null;
  const body = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '');
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line || /^#\s/.test(line)) continue;
    const h = line.match(/^#{2,}\s+(.+)$/);
    if (h) {
      area = { name: str(h[1], 60), items: [] };
      areas.push(area);
      continue;
    }
    let t = line.replace(/^(?:[-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '');
    const marks = {};
    let m;
    while ((m = t.match(/^\[([^\]]*)\]\s*/))) {
      for (const part of m[1].split(',')) {
        const got = markOf(part);
        if (got) Object.assign(marks, got);
        else if (part.trim()) problems.push(`"${part.trim()}" is not a mark (${['person', 'should', ...Object.keys(APP_CHECKS).map((k) => `app:${k}`), 'app:file:<path>'].join(', ')})`);
      }
      t = t.slice(m[0].length);
    }
    t = t.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (t.length > MAX_ITEM_CHARS) problems.push(`An item is one line (${MAX_ITEM_CHARS} characters at most): "${t.slice(0, 50)}…"`);
    if (!area) {
      area = { name: 'General', items: [] };
      areas.push(area);
    }
    let key = keyOf(t);
    for (let i = 2; seen.has(key); i++) key = `${keyOf(t)}-${i}`;
    seen.add(key);
    area.items.push({ key, text: clip(t, MAX_ITEM_CHARS), how: marks.how ?? 'agent', check: marks.check ?? null, level: marks.level ?? 'must', area: area.name });
  }
  const n = areas.reduce((s, a) => s + a.items.length, 0);
  if (n > MAX_ITEMS) problems.push(`At most ${MAX_ITEMS} items: keep the ones that matter`);
  return { areas: areas.filter((a) => a.items.length), problems };
}

/** The checks the app runs itself, from the facts the server gathers for a project. */
export function appCheck(check, f = {}) {
  const list = (a) => a.slice(0, 5).join('; ') + (a.length > 5 ? '; …' : '');
  if (check.startsWith('file:')) {
    const rel = check.slice(5);
    if (!f.dir) return { outcome: 'unverified', detail: 'No copy of the repository on this computer to look in' };
    return f.exists?.(rel) ? { outcome: 'pass', detail: `${rel} is in the repository` } : { outcome: 'fail', detail: `No ${rel} in the repository` };
  }
  const watched = (k, what) => {
    const s = f.ops?.[k];
    if (!s?.on) return { outcome: 'unverified', detail: `Ops doesn't check ${what} (turn it on in Ops)` };
    if (!s.checkedAt) return { outcome: 'unverified', detail: `Ops hasn't checked ${what} yet` };
    return null;
  };
  switch (check) {
    case 'ci':
    case 'security':
    case 'deps': {
      const what = { ci: 'CI', security: 'security alerts', deps: 'dependencies' }[check];
      const off = watched(check, what);
      if (off) return off;
      const open = f.ops[check].open ?? [];
      if (check === 'security') {
        const bad = open.filter((x) => ['critical', 'high'].includes(x.severity));
        return bad.length ? { outcome: 'fail', detail: list(bad.map((x) => x.title)) } : { outcome: 'pass', detail: open.length ? `No critical or high alerts (${plural(open.length, 'other')})` : 'No open alerts' };
      }
      if (open.length) return { outcome: 'fail', detail: list(open.map((x) => x.title)) };
      return { outcome: 'pass', detail: check === 'ci' ? 'The latest runs on the default branch passed' : 'Up to date' };
    }
    case 'health': {
      const urls = f.health ?? [];
      if (!urls.length) return { outcome: 'unverified', detail: 'No health URL set for it in Ops' };
      const down = urls.filter((u) => u.ok === false);
      const unseen = urls.filter((u) => u.ok == null);
      if (down.length) return { outcome: 'fail', detail: `Not answering as it should: ${list(down.map((u) => u.url))}` };
      if (unseen.length) return { outcome: 'unverified', detail: `Not checked yet: ${list(unseen.map((u) => u.url))}` };
      return { outcome: 'pass', detail: `${plural(urls.length, 'URL')} answering as they should` };
    }
    case 'bugs': {
      const b = f.bugs ?? [];
      return b.length ? { outcome: 'fail', detail: `${plural(b.length, 'bug')} open: ${list(b)}` } : { outcome: 'pass', detail: 'None open' };
    }
    case 'prs': {
      const p = f.failingPrs ?? [];
      return p.length ? { outcome: 'fail', detail: list(p) } : { outcome: 'pass', detail: 'None failing' };
    }
    case 'runbook': {
      const n = f.runbooks ?? 0;
      return n ? { outcome: 'pass', detail: plural(n, 'runbook') } : { outcome: 'fail', detail: 'No runbook written for it (Plan → Runbooks)' };
    }
    default:
      return { outcome: 'unverified', detail: `No check named ${check}` };
  }
}

/** The instructions for the one read-only call that checks the agent items in the repository. */
export function readinessPrompt({ project, items }) {
  return [
    `You are checking whether ${project} is ready for production, item by item. You are in its repository.`,
    'Look with Read, Grep and Glob only (you can\'t change anything). Read the code, config, CI workflows,',
    'infrastructure files and docs that bear on each item; don\'t decide from file names alone.',
    '',
    'For each item answer:',
    '- "met": the repository shows it is done. Give the evidence: the file (its path from the repository root),',
    '  the line number, and that line quoted word for word. Evidence is checked: a quote not in that file counts as no evidence.',
    '- "not_met": it is not done, or done wrongly. Say what is missing, and give evidence where something wrong is shown.',
    '- "unclear": the repository can\'t show it either way (it lives elsewhere: a cloud console, a wiki). Say where it would be.',
    '- "na": it doesn\'t apply to this kind of project (say why). A person decides whether to skip it.',
    'For an item not met, "fix" says concretely what to change, as a task an engineer could start on.',
    '',
    'Items:',
    ...items.map((i) => `- ${i.key}: ${i.text}`),
    '',
    'Reply with only this JSON, no prose and no code fence:',
    '{"summary": "2-3 sentences: what this project is and the most important gaps",',
    ' "items": [{"key": "the item key", "status": "met|not_met|unclear|na", "note": "one or two sentences",',
    '   "evidence": [{"file": "path/from/root", "line": 12, "quote": "the line, word for word"}], "fix": "for not_met"}]}',
  ].join('\n');
}

/** Whether a quote is in a file of the repository (inside it: no way out through ".." or links). */
export function evidenceIn(dir, e) {
  const file = String(e?.file ?? '').trim().replace(/^\.\//, '');
  const quote = String(e?.quote ?? '').trim();
  if (!dir || !file || !quote || path.isAbsolute(file)) return false;
  try {
    const root = fs.realpathSync(dir);
    const full = fs.realpathSync(path.join(root, file));
    if (!full.startsWith(root + path.sep)) return false;
    const st = fs.statSync(full);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return false;
    return quoteIn(fs.readFileSync(full, 'utf8'), quote);
  } catch {
    return false;
  }
}

/** The agent's reply, checked: its evidence looked for in the repository. */
export function agentOutcomes(reply, items, dir) {
  const byKey = new Map((Array.isArray(reply?.items) ? reply.items : []).map((x) => [String(x?.key ?? ''), x]));
  const out = {};
  for (const it of items) {
    const a = byKey.get(it.key);
    if (!a) {
      out[it.key] = { outcome: 'unverified', detail: 'The agent did not answer this one' };
      continue;
    }
    const evidence = (Array.isArray(a.evidence) ? a.evidence : []).slice(0, 4).map((e) => ({ file: str(e?.file, 300), line: Number.isInteger(e?.line) ? e.line : null, quote: str(e?.quote, 400) })).filter((e) => e.file);
    for (const e of evidence) e.found = evidenceIn(dir, e);
    const note = str(a.note, 600);
    const fix = str(a.fix, 600) || null;
    const st = String(a.status ?? '');
    let outcome;
    let detail = note;
    if (st === 'met') {
      outcome = evidence.some((e) => e.found) ? 'pass' : 'unverified';
      if (outcome === 'unverified') detail = `${note ? `${note} ` : ''}(said met, but its evidence isn't in the repository as quoted)`;
    } else if (st === 'not_met') outcome = 'fail';
    else if (st === 'na') outcome = 'na';
    else outcome = 'unverified';
    out[it.key] = { outcome, detail, evidence, fix };
  }
  return out;
}

/** The verdict from the items' outcomes: by the app, never the model. */
export function verdictOf(items) {
  const open = (i) => !['pass', 'skipped'].includes(i.outcome);
  const must = items.filter((i) => i.level === 'must' && open(i)).length;
  const should = items.filter((i) => i.level === 'should' && open(i)).length;
  const counts = Object.fromEntries(Object.keys(OUTCOMES).map((k) => [k, items.filter((i) => i.outcome === k).length]));
  return { verdict: must ? 'not-ready' : should ? 'exceptions' : 'ready', must, should, counts, total: items.length };
}

/** How items moved since the run before. */
export function sinceOf(prev, cur) {
  if (!prev) return null;
  const was = new Map(prev.items.map((i) => [i.key, i.outcome]));
  const ok = (o) => o === 'pass' || o === 'skipped';
  return {
    passed: cur.items.filter((i) => ok(i.outcome) && was.has(i.key) && !ok(was.get(i.key))).map((i) => i.text),
    broke: cur.items.filter((i) => !ok(i.outcome) && ok(was.get(i.key))).map((i) => i.text),
  };
}

const bq = (q) => `> ${String(q).replace(/\n+/g, '\n> ')}`;
const mark = { pass: '✅', fail: '❌', unverified: '❔', waiting: '✍️', na: '➖', skipped: '⏭️' };

/** A run as Markdown, for Copy, Download and the CLI. */
export function readinessMarkdown(r) {
  const run = r.runs.find((x) => x.result);
  const out = [`# Production readiness: ${r.name}`, ''];
  if (!run) return [...out, r.running ? 'Checking now.' : r.runs[0]?.error ?? 'Not checked yet.'].join('\n') + '\n';
  const res = run.result;
  out.push(`**${VERDICTS[res.verdict]}** · ${res.total} items · ${res.counts.pass} passed${res.must ? ` · ${plural(res.must, 'required item')} open` : ''}${res.should ? ` · ${plural(res.should, 'exception')}` : ''} · checked ${run.doneAt?.slice(0, 16).replace('T', ' ') ?? ''}`, '');
  if (res.summary) out.push(res.summary, '');
  if (run.error) out.push(`_${run.error}_`, '');
  for (const area of [...new Set(res.items.map((i) => i.area))]) {
    out.push(`## ${area}`, '');
    for (const i of res.items.filter((x) => x.area === area)) {
      out.push(`- ${mark[i.outcome]} **${i.text}**${i.level === 'should' ? ' _(should)_' : ''} — ${OUTCOMES[i.outcome]}${i.detail ? `: ${i.detail}` : ''}`);
      for (const e of i.evidence ?? []) out.push(`  - \`${e.file}${e.line ? `:${e.line}` : ''}\`${e.found ? '' : ' *(not found as quoted)*'}`, ...(e.quote ? [`    ${bq(e.quote).replace(/\n/g, '\n    ')}`] : []));
      if (i.fix && i.outcome !== 'pass') out.push(`  - **To do:** ${i.fix}`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd() + '\n';
}

export class Readiness {
  /**
   * `projects()`: the known projects; `dirOf(p)`: its repository here; `facts(p)`: what the app knows
   * (ops, health, bugs, failing PRs, runbooks); `check(prompt, dir)`: the read-only agent call;
   * `queue(p, title)`: a backlog task.
   */
  constructor({ store, file = readinessFile(), projects = () => [], dirOf = () => null, facts = async () => ({}), check, queue = null, onChange = () => {}, log = () => {} }) {
    Object.assign(this, { store, file, projects, dirOf, facts, check, queue, onChange, log });
    this.running = new Set();
    for (const r of Object.values(this.state.reviews)) for (const run of r.runs) if (!run.doneAt) Object.assign(run, { doneAt: now(), error: 'Stopped when the app restarted: check again' });
  }

  get state() {
    const s = (this.store.data.readiness ??= {});
    s.projects ??= {};
    s.reviews ??= {};
    return s;
  }

  // ------------------------------------------------------------ the list

  /** Your organization's list: the file, or the default when there is none. */
  template() {
    try {
      return { text: fs.readFileSync(this.file, 'utf8'), custom: true };
    } catch {
      return { text: DEFAULT_TEMPLATE, custom: false };
    }
  }

  templateView() {
    const t = this.template();
    const { areas, problems } = parseTemplate(t.text);
    return { ...t, file: this.file, areas, problems, checks: APP_CHECKS, max: MAX_ITEMS };
  }

  /** Replace the list (or `reset`: back to the default). Problems in it are refused. */
  setTemplate({ text, reset } = {}) {
    if (reset) {
      fs.rmSync(this.file, { force: true });
      this.onChange();
      return this.templateView();
    }
    const t = String(text ?? '');
    const { areas, problems } = parseTemplate(t);
    if (problems.length) throw err(400, problems.slice(0, 3).join('; '));
    if (!areas.length) throw err(400, 'The list has no items: one a line, under a "## Area" heading');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, t.endsWith('\n') ? t : `${t}\n`);
    this.onChange();
    return this.templateView();
  }

  project(ref) {
    const p = this.projects().find((x) => x.key === ref || x.shortcut === ref || x.name === ref);
    if (!p) throw err(404, `No project "${ref}"`);
    return p;
  }

  own(p) {
    return (this.state.projects[p.key] ??= { extra: '', skip: {}, signoffs: {} });
  }

  /** A project's items: the organization's, then its own, with what it skips and what was signed off. */
  items(p) {
    const own = this.own(p);
    const org = parseTemplate(this.template().text).areas.flatMap((a) => a.items);
    const keys = new Set(org.map((i) => i.key));
    const extra = parseTemplate(own.extra).areas.flatMap((a) => a.items).map((i) => ({ ...i, own: true, key: keys.has(i.key) ? `own-${i.key}` : i.key }));
    return [...org, ...extra].slice(0, MAX_ITEMS);
  }

  /** An item by its key, or by words of it that name only one ("on-call"). */
  find(p, ref, prefer = null) {
    const items = this.items(p);
    const r = String(ref ?? '').trim();
    const exact = items.find((i) => i.key === r);
    if (exact) return exact;
    const n = norm(r);
    const hits = n ? items.filter((i) => i.key.startsWith(keyOf(r)) || norm(i.text).includes(n)) : [];
    if (hits.length === 1) return hits[0];
    // Words that name several, only one of the kind wanted ("on-call" to sign off: the [person] one).
    const kind = prefer ? hits.filter(prefer) : [];
    if (kind.length === 1) return kind[0];
    if (!hits.length) throw err(404, `No item "${r}" in its list`);
    throw err(400, `"${r}" names ${hits.length} items: ${hits.slice(0, 4).map((i) => `"${clip(i.text, 50)}"`).join(', ')}. Say more of it`);
  }

  /** A project's own changes: `extra` items (the list's syntax), `skip` { key: reason | null }, a sign-off. */
  change(ref, b = {}) {
    const p = this.project(ref);
    const own = this.own(p);
    if ('extra' in b) {
      const { problems } = parseTemplate(b.extra);
      if (problems.length) throw err(400, problems.slice(0, 3).join('; '));
      own.extra = String(b.extra ?? '');
    }
    if (b.skip && typeof b.skip === 'object') {
      for (const [ref, why] of Object.entries(b.skip)) {
        const k = this.find(p, ref).key;
        if (why == null || why === false) delete own.skip[k];
        else {
          const reason = str(why, 300);
          if (!reason) throw err(400, 'Say why it is skipped: it shows in the report');
          own.skip[k] = { reason, at: now() };
        }
      }
    }
    if (b.signoff) {
      const { note, link, by, remove } = b.signoff;
      const it = this.find(p, b.signoff.key, (i) => i.how === 'person');
      const key = it.key;
      if (it.how !== 'person') throw err(400, 'Only [person] items are signed off; the others are checked');
      if (remove) delete own.signoffs[key];
      else {
        const l = str(link, 500);
        if (l && !/^https?:\/\//.test(l)) throw err(400, 'A link is an http(s) link');
        if (!str(note, 600) && !l) throw err(400, 'Say what it rests on: a note or a link');
        own.signoffs[key] = { note: str(note, 600) || null, link: l || null, by: str(by, 80) || 'you', at: now() };
      }
    }
    this.restate(p);
    this.store.save();
    this.onChange(p.key);
    return this.view(p.key);
  }

  // ------------------------------------------------------------ checking

  /** Outcome of an item that isn't the agent's: skipped, signed off, or the app's own check. */
  fixed(p, it, facts) {
    const own = this.own(p);
    if (own.skip[it.key]) return { outcome: 'skipped', detail: own.skip[it.key].reason };
    if (it.how === 'person') {
      const s = own.signoffs[it.key];
      return s ? { outcome: 'pass', detail: `Signed off by ${s.by} on ${s.at.slice(0, 10)}${s.note ? `: ${s.note}` : ''}`, link: s.link } : { outcome: 'waiting', detail: 'Nobody has signed it off yet' };
    }
    if (it.how === 'app') return appCheck(it.check, facts);
    return null;
  }

  /** The latest result again after a sign-off or a skip (no new agent call). */
  restate(p) {
    const r = this.state.reviews[p.key];
    const run = r?.runs.find((x) => x.result);
    if (!run) return;
    const had = new Map(run.result.items.map((i) => [i.key, i]));
    const skip = this.own(p).skip;
    run.result.items = this.items(p).map((it) => {
      const prev = had.get(it.key);
      if (skip[it.key]) return { ...prev, ...it, outcome: 'skipped', detail: skip[it.key].reason };
      if (it.how === 'person') return { ...it, ...this.fixed(p, it, {}) };
      // The app's checks and the agent's answers stand as they were checked; a new item waits for the next check.
      const was = it.how === 'agent' ? prev?.agentOutcome && { outcome: prev.agentOutcome, detail: prev.agentDetail } : prev?.appOutcome && { outcome: prev.appOutcome, detail: prev.appDetail };
      return was ? { ...prev, ...it, ...was } : { ...it, outcome: 'unverified', detail: 'Not checked yet: check again' };
    });
    Object.assign(run.result, verdictOf(run.result.items));
  }

  /** Check a project now. Runs on; the result comes through onChange. */
  start(ref) {
    const p = this.project(ref);
    if (this.running.has(p.key)) throw err(409, 'It is being checked now');
    const r = (this.state.reviews[p.key] ??= { key: p.key, runs: [] });
    r.name = p.name ?? p.shortcut ?? p.key;
    const run = { id: crypto.randomBytes(4).toString('hex'), at: now(), doneAt: null, error: null, result: null };
    r.runs.unshift(run);
    r.runs.splice(MAX_RUNS);
    this.running.add(p.key);
    this.store.save();
    this.done = this.run(p, r, run);
    return this.view(p.key);
  }

  async run(p, r, run) {
    const prev = r.runs.find((x) => x !== run && x.result)?.result ?? null;
    try {
      const items = this.items(p);
      const dir = this.dirOf(p);
      const facts = { ...(await this.facts(p)), dir, exists: (rel) => Boolean(dir) && fs.existsSync(path.join(dir, rel)) };
      const out = items.map((it) => {
        const f = this.fixed(p, it, facts);
        // What the app found is kept apart, so a later skip or sign-off can be undone without checking again.
        if (it.how === 'app') {
          const app = appCheck(it.check, facts);
          return { ...it, ...(f ?? {}), appOutcome: app.outcome, appDetail: app.detail };
        }
        return { ...it, ...(f ?? {}) };
      });
      const ask = out.filter((i) => i.how === 'agent' && i.outcome !== 'skipped');
      let summary = '';
      if (ask.length) {
        let answers = null;
        if (!dir) run.error = 'No copy of the repository on this computer, so the agent could not check its items';
        else if (!this.check) run.error = 'No agent to check the repository with';
        else {
          try {
            const reply = parseJsonReply(await this.check(readinessPrompt({ project: r.name, items: ask }), dir));
            summary = str(reply.summary, 1200);
            answers = agentOutcomes(reply, ask, dir);
          } catch (e) {
            run.error = `The agent's check failed: ${e.message}`;
          }
        }
        for (const i of ask) {
          Object.assign(i, answers?.[i.key] ?? { outcome: 'unverified', detail: run.error ?? 'Not checked' });
          i.agentOutcome = i.outcome;
          i.agentDetail = i.detail;
        }
      }
      run.result = { summary, items: out, ...verdictOf(out) };
      run.result.since = sinceOf(prev, run.result);
    } catch (e) {
      run.error = e.message;
      this.log(`readiness ${p.key}: ${e.message}`);
    } finally {
      run.doneAt = now();
      this.running.delete(p.key);
      this.store.save();
      this.onChange(p.key);
    }
  }

  /** Hand an open item to an agent as a backlog task. */
  async fix(ref, key) {
    const p = this.project(ref);
    if (!this.queue) throw err(400, 'No backlog to hand it to');
    const want = this.find(p, key, (i) => i.how !== 'person').key;
    const item = this.state.reviews[p.key]?.runs.find((x) => x.result)?.result.items.find((i) => i.key === want);
    if (!item) throw err(404, 'Check the project first: no such item in its latest result');
    if (item.how === 'person') throw err(400, 'A person signs this one off; it isn\'t a code change');
    if (['pass', 'skipped'].includes(item.outcome)) throw err(400, 'It already passed');
    const title = clip(`Production readiness (${item.area}): ${item.fix || item.text}${item.fix ? '' : item.detail ? `. Now: ${item.detail}` : ''}`, 480);
    const task = await this.queue(p, title);
    return { ok: true, task: task?.id ?? null, title };
  }

  // ------------------------------------------------------------ views

  /** Where a project stands, for the GA date: null when never checked. */
  status(key) {
    const res = this.state.reviews[key]?.runs.find((x) => x.result)?.result;
    return res ? { verdict: res.verdict, open: res.must, should: res.should } : null;
  }

  view(key) {
    const p = this.projects().find((x) => x.key === key);
    const r = this.state.reviews[key] ?? { key, name: p?.name ?? key, runs: [] };
    const own = this.state.projects[key] ?? { extra: '', skip: {}, signoffs: {} };
    return { ...r, name: p?.name ?? r.name, running: this.running.has(key), extra: own.extra, skip: own.skip, signoffs: own.signoffs, items: p ? this.items(p).length : 0, hasRepo: p ? Boolean(this.dirOf(p)) : false };
  }

  list() {
    return {
      projects: this.projects().map((p) => {
        const v = this.view(p.key);
        const res = v.runs.find((x) => x.result)?.result;
        return { key: p.key, shortcut: p.shortcut ?? null, name: v.name, running: v.running, at: v.runs[0]?.doneAt ?? v.runs[0]?.at ?? null, verdict: res?.verdict ?? null, open: res?.must ?? null, should: res?.should ?? null };
      }),
      custom: this.template().custom,
      verdicts: VERDICTS,
      outcomes: OUTCOMES,
    };
  }

  markdown(key) {
    return readinessMarkdown(this.view(this.project(key).key));
  }
}
