// Ops: keeping the product up, as someone running it would. Checks that run by themselves and
// say what is wrong, without a model:
//   health    your deployed app's URLs, every few minutes: the status it should answer and how fast.
//             Down twice in a row is an incident; it is closed when it answers again
//   ci        the default branch's GitHub Actions: a workflow whose latest run failed
//   security  open Dependabot alerts on the repository (critical and high one by one, the rest
//             together)
//   deps      npm dependencies behind their latest version (in a folder with node_modules)
//   stale     pull requests open with no activity for two weeks
//   jira      new issues assigned to you (told as they arrive), and yours that haven't moved in two weeks
//   reviews   review requests waiting on you for over a day, new ones told as they arrive, and your
//             pull requests waiting on others for over two days
// What is found is a finding: open while the check still sees it, resolved when it no longer does.
// A new one is told through your alerts (Slack, the phone, your devices: "ops" in Alerts), the
// serious ones are in Today, and Fix puts it in the project's backlog for an agent (by itself
// with "autoTask"). Only reads: nothing is changed in GitHub, Jira or your app. Nothing runs while
// on hold. Config: "ops": { "enabled", "autoTask", "projects": { <key>: { "urls": [...] } } }.
import fs from 'node:fs';
import path from 'node:path';
import { run } from './git.js';
import { ghBin } from './tracker.js';
import { held } from './hold.js';

export const MONITORS = [
  ['health', 'App health', 5],
  ['ci', 'CI on the default branch', 10],
  ['security', 'Security alerts', 360],
  ['deps', 'Dependencies', 1440],
  ['stale', 'Stale pull requests', 1440],
  ['jira', 'Jira', 15],
  ['reviews', 'Reviews', 15],
];
export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
export const OPS_DEFAULTS = { enabled: true, autoTask: false, staleDays: 14, jiraStaleDays: 14, reviewWaitHours: 24, ownWaitHours: 48, maxMs: 3000 };
const DOWN_AFTER = 2;
const MAX_URLS = 10;
const MAX_RESOLVED = 200;
const DAY = 86_400_000;

const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ago = (ms) => (ms >= DAY ? plural(Math.round(ms / DAY), 'day') : ms >= 3_600_000 ? plural(Math.round(ms / 3_600_000), 'hour') : plural(Math.max(1, Math.round(ms / 60_000)), 'minute'));

/** "git@github.com:o/r.git", "https://github.com/o/r" → "o/r", or null. */
export function githubSlug(url) {
  const m = /github\.com[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(url ?? '').trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** A URL to check: `{ url, expect, maxMs }` from a string or an object, or an error. */
export function cleanUrl(v) {
  const o = typeof v === 'string' ? { url: v } : { ...v };
  let u;
  try {
    u = new URL(String(o.url ?? '').trim());
  } catch {
    throw err(400, `Not a URL: ${clip(o.url, 80)}`);
  }
  if (!/^https?:$/.test(u.protocol)) throw err(400, 'Only http and https URLs');
  const expect = o.expect === undefined || o.expect === null || o.expect === '' ? 200 : Number(o.expect);
  if (!Number.isInteger(expect) || expect < 100 || expect > 599) throw err(400, 'The status to expect: 100 to 599');
  const maxMs = o.maxMs === undefined || o.maxMs === null || o.maxMs === '' ? null : Number(o.maxMs);
  if (maxMs !== null && (!Number.isInteger(maxMs) || maxMs < 100 || maxMs > 60_000)) throw err(400, 'The time it may take: 100 to 60000 ms');
  return { url: u.toString(), expect, ...(maxMs ? { maxMs } : {}) };
}

/** One check of a URL → { ok, status, ms, why }. */
export async function probe({ url, expect = 200, maxMs = OPS_DEFAULTS.maxMs }, fetchImpl = fetch, clock = Date.now) {
  const t0 = clock();
  try {
    const res = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(maxMs * 3, 10_000)), headers: { 'user-agent': 'agentmgr-ops' } });
    const ms = clock() - t0;
    if (res.status !== expect) return { ok: false, status: res.status, ms, why: `answered ${res.status}, not ${expect}` };
    if (ms > maxMs) return { ok: false, status: res.status, ms, why: `took ${ms} ms, more than ${maxMs}` };
    return { ok: true, status: res.status, ms, why: '' };
  } catch (e) {
    return { ok: false, status: null, ms: clock() - t0, why: e.name === 'TimeoutError' ? 'no answer in time' : clip(e.cause?.code ?? e.message, 120) };
  }
}

/**
 * The default branch's latest completed run of each workflow that failed → findings. `jobs`: a
 * failed run's jobs by run id, when read: one whose only trouble is jobs GitHub never started (no
 * runner to take them, so no steps) says the run didn't finish, which isn't the code failing.
 */
export function ciFindings(runs = [], { project, base, jobs = {} }) {
  const latest = new Map();
  for (const r of runs) {
    if (r.status !== 'completed' || r.conclusion === 'cancelled' || r.conclusion === 'skipped') continue;
    const cur = latest.get(r.workflowName);
    if (!cur || Date.parse(r.createdAt) > Date.parse(cur.createdAt)) latest.set(r.workflowName, r);
  }
  return [...latest.values()]
    .filter((r) => ['failure', 'timed_out', 'startup_failure'].includes(r.conclusion))
    .map((r) => {
      const js = jobs[r.databaseId];
      const failed = js?.filter((j) => ['failure', 'timed_out'].includes(j.conclusion)) ?? [];
      const unrun = js?.filter((j) => j.conclusion === 'cancelled' && !(j.steps ?? []).length) ?? [];
      if (js && !failed.length && unrun.length) return { key: `ci:${project}:${r.workflowName}`, project, kind: 'ci', severity: 'medium', title: `CI on ${base} didn't finish: ${r.workflowName}`, detail: `GitHub never started ${unrun.map((j) => j.name).join(', ')} (no runner took ${unrun.length === 1 ? 'it' : 'them'}), so the run isn't a code failure. Run ${unrun.length === 1 ? 'it' : 'them'} again.`, url: r.url ?? null };
      return { key: `ci:${project}:${r.workflowName}`, project, kind: 'ci', severity: 'high', title: `CI failing on ${base}: ${r.workflowName}`, detail: `Its latest run on ${base} ended in ${r.conclusion.replace('_', ' ')}${failed.length ? `: ${failed.map((j) => j.name).join(', ')}` : ''}.`, url: r.url ?? null };
    });
}

/** Open Dependabot alerts → a finding for each critical or high, one for the rest. */
export function securityFindings(alerts = [], { project }) {
  const out = [];
  const rest = [];
  for (const a of alerts) {
    const sev = String(a.security_advisory?.severity ?? a.security_vulnerability?.severity ?? 'medium').toLowerCase();
    const pkg = a.dependency?.package?.name ?? a.security_vulnerability?.package?.name ?? 'a dependency';
    const fixed = a.security_vulnerability?.first_patched_version?.identifier;
    if (sev === 'critical' || sev === 'high') out.push({ key: `security:${project}:${a.number}`, project, kind: 'security', severity: sev, title: `${sev === 'critical' ? 'Critical' : 'High'} vulnerability in ${pkg}`, detail: `${clip(a.security_advisory?.summary, 200)}${fixed ? ` Fixed in ${fixed}.` : ''}`, url: a.html_url ?? null });
    else rest.push(`${pkg} (${sev})`);
  }
  if (rest.length) out.push({ key: `security:${project}:rest`, project, kind: 'security', severity: 'medium', title: `${plural(rest.length, 'other vulnerability alert', 'other vulnerability alerts')}`, detail: rest.slice(0, 12).join(', ') + (rest.length > 12 ? ', …' : ''), url: null });
  return out;
}

/** `npm outdated --json` → one finding, or none. A major version behind counts more. */
export function depsFindings(outdated = {}, { project }) {
  const all = Object.entries(outdated ?? {}).filter(([, v]) => v && v.current && v.latest && v.current !== v.latest);
  if (!all.length) return [];
  const major = all.filter(([, v]) => String(v.current).split('.')[0] !== String(v.latest).split('.')[0]);
  return [{ key: `deps:${project}:all`, project, kind: 'deps', severity: major.length ? 'medium' : 'low', title: `${plural(all.length, 'dependency', 'dependencies')} behind${major.length ? `, ${major.length} a major version` : ''}`, detail: all.slice(0, 15).map(([n, v]) => `${n} ${v.current} → ${v.latest}`).join(', ') + (all.length > 15 ? ', …' : ''), url: null }];
}

/** Open pull requests without activity for `days` → one finding, or none. Drafts are left out. */
export function staleFindings(prs = [], { project, days = OPS_DEFAULTS.staleDays, now = Date.now() }) {
  const old = prs.filter((p) => !p.isDraft && now - Date.parse(p.updatedAt) > days * DAY);
  if (!old.length) return [];
  return [{ key: `stale:${project}:all`, project, kind: 'stale', severity: 'low', title: `${plural(old.length, 'pull request')} with no activity for ${days} days`, detail: old.slice(0, 10).map((p) => `#${p.number} ${clip(p.title, 70)} (${ago(now - Date.parse(p.updatedAt))})`).join('; '), url: old[0].url ?? null, links: old.slice(0, 10).map((p) => p.url) }];
}

export function opsSettings(config = {}) {
  const c = config.ops ?? {};
  const num = (v, lo, hi, or) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Number(v))) : or);
  return {
    enabled: c.enabled !== false,
    autoTask: c.autoTask === true,
    staleDays: num(c.staleDays, 1, 365, OPS_DEFAULTS.staleDays),
    jiraStaleDays: num(c.jiraStaleDays, 1, 365, OPS_DEFAULTS.jiraStaleDays),
    reviewWaitHours: num(c.reviewWaitHours, 1, 720, OPS_DEFAULTS.reviewWaitHours),
    ownWaitHours: num(c.ownWaitHours, 1, 720, OPS_DEFAULTS.ownWaitHours),
    off: Array.isArray(c.off) ? c.off.filter((m) => MONITORS.some(([k]) => k === m)) : [],
    projects: c.projects && typeof c.projects === 'object' ? c.projects : {},
  };
}

export class Ops {
  /**
   * `projects()`: the known projects; `dirOf(p)`: its repository here; `exec`: gh, git and npm;
   * `fetchImpl`: for health; `jira()`: your open assigned issues or null; `reviews()`: review
   * requests waiting on you; `notify(text, plain)`: your alerts; `queue(project, title)`: a backlog task.
   */
  constructor({ store, config, projects = () => [], dirOf = () => null, exec = run, fetchImpl = fetch, jira = async () => null, reviews = async () => [], notify = async () => {}, queue = null, onChange = () => {}, log = (m) => console.log(`[agentmgr] ${m}`), now = () => Date.now() }) {
    Object.assign(this, { store, config, projects, dirOf, exec, fetchImpl, jira, reviews, notify, queue, onChange, log, now, running: false });
  }

  get state() {
    const s = (this.store.data.ops ??= {});
    s.findings ??= {};
    s.health ??= {};
    s.last ??= {};
    s.status ??= {};
    s.seen ??= {};
    return s;
  }

  get settings() {
    return opsSettings(this.config);
  }

  urlsOf(key) {
    return (this.settings.projects[key]?.urls ?? []).map((u) => (typeof u === 'string' ? { url: u, expect: 200 } : u));
  }

  /** Your changes: on or off, a monitor off, auto tasks, a project's URLs. */
  change(b = {}) {
    const next = { ...this.config.ops };
    if ('enabled' in b) next.enabled = b.enabled === true || b.enabled === 'on';
    if ('autoTask' in b) next.autoTask = b.autoTask === true || b.autoTask === 'on';
    if ('off' in b) {
      if (!Array.isArray(b.off) || b.off.some((m) => !MONITORS.some(([k]) => k === m))) throw err(400, `Monitors: ${MONITORS.map(([k]) => k).join(', ')}`);
      next.off = b.off;
    }
    for (const k of ['staleDays', 'jiraStaleDays', 'reviewWaitHours', 'ownWaitHours']) {
      if (!(k in b)) continue;
      const n = Number(b[k]);
      if (!Number.isInteger(n) || n < 1 || n > 720) throw err(400, `${k}: a whole number from 1 to 720`);
      next[k] = n;
    }
    if ('project' in b) {
      const p = this.projects().find((x) => x.key === b.project || x.shortcut === b.project);
      if (!p) throw err(404, `No project "${b.project}"`);
      const urls = (Array.isArray(b.urls) ? b.urls : String(b.urls ?? '').split(/[\s,]+/)).filter((u) => (typeof u === 'string' ? u.trim() : u?.url)).map(cleanUrl);
      if (urls.length > MAX_URLS) throw err(400, `At most ${MAX_URLS} URLs a project`);
      next.projects = { ...next.projects, [p.key]: { ...next.projects?.[p.key], urls } };
      // URLs no longer checked: what they found is over.
      const keep = new Set(urls.map((u) => `health:${p.key}:${u.url}`));
      for (const f of Object.values(this.state.findings)) if (f.kind === 'health' && f.project === p.key && !keep.has(f.key) && f.status === 'open') Object.assign(f, { status: 'resolved', resolvedAt: new Date(this.now()).toISOString(), note: 'No longer checked' });
    }
    this.config.ops = next;
    this.onChange();
    return this.view();
  }

  /** What each monitor saw last, and the findings, open first. */
  view() {
    const s = this.settings;
    const st = this.state;
    const rank = (f) => (f.status === 'open' ? 0 : f.status === 'dismissed' ? 1 : 2);
    const findings = Object.values(st.findings).sort((a, b) => rank(a) - rank(b) || SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || Date.parse(b.lastAt) - Date.parse(a.lastAt));
    return {
      ...s,
      monitors: MONITORS.map(([k, label, every]) => ({ key: k, label, every, on: s.enabled && !s.off.includes(k), status: st.status[k] ?? null })),
      projects: this.projects().map((p) => ({ key: p.key, name: p.name ?? p.key, shortcut: p.shortcut ?? null, urls: this.urlsOf(p.key).map((u) => ({ ...u, ...(st.health[`${p.key} ${u.url}`] ?? {}) })) })),
      findings,
      open: findings.filter((f) => f.status === 'open').length,
    };
  }

  due(name, scope = '') {
    const every = MONITORS.find(([k]) => k === name)[2] * 60_000;
    const at = this.state.last[`${name}:${scope}`];
    return !at || this.now() - at >= every - 5_000;
  }

  done(name, scope = '') {
    this.state.last[`${name}:${scope}`] = this.now();
  }

  status(name, text, ok = true) {
    this.state.status[name] = { at: new Date(this.now()).toISOString(), text: clip(text, 200), ok };
  }

  /**
   * The findings a check sees now in its `scope` (a key prefix such as "ci:shop:"): new ones are
   * opened and told, ones it no longer sees are resolved, dismissed ones stay quiet while seen.
   */
  async reconcile(scope, seen, { tellResolved = false } = {}) {
    const st = this.state;
    const at = new Date(this.now()).toISOString();
    const keys = new Set(seen.map((f) => f.key));
    const fresh = [];
    for (const f of seen) {
      const cur = st.findings[f.key];
      if (cur && cur.status !== 'resolved') Object.assign(cur, { title: f.title, detail: f.detail, url: f.url, links: f.links, severity: f.severity, lastAt: at });
      else {
        st.findings[f.key] = { ...f, status: 'open', firstAt: at, lastAt: at, resolvedAt: null, task: null };
        fresh.push(st.findings[f.key]);
      }
    }
    const gone = [];
    for (const f of Object.values(st.findings)) {
      if (!f.key.startsWith(scope) || keys.has(f.key) || f.status === 'resolved') continue;
      Object.assign(f, { status: 'resolved', resolvedAt: at });
      gone.push(f);
    }
    for (const f of fresh) {
      const where = this.projects().find((p) => p.key === f.project)?.name ?? f.project;
      await this.notify(`:rotating_light: *${where ? `${where}: ` : ''}${f.title}*${f.detail ? `\n${f.detail}` : ''}${f.url ? `\n<${f.url}|Open>` : ''}`, `${where ? `${where}: ` : ''}${f.title}${f.detail ? `\n${f.detail}` : ''}${f.url ? `\n${f.url}` : ''}`).catch(() => {});
      if (this.settings.autoTask && f.project && ['health', 'ci', 'security'].includes(f.kind)) await this.fix(f.key).catch((e) => this.log(`ops: task for ${f.key}: ${e.message}`));
    }
    if (tellResolved) for (const f of gone) await this.notify(`:white_check_mark: *Resolved: ${f.title}*`, `Resolved: ${f.title}`).catch(() => {});
    return { fresh, gone };
  }

  /** Every minute: each monitor that is due runs. */
  async tick() {
    const s = this.settings;
    if (!s.enabled || held() || this.running) return;
    this.running = true;
    try {
      const on = (k) => !s.off.includes(k);
      for (const p of this.projects()) {
        if (on('health') && this.urlsOf(p.key).length && this.due('health', p.key)) await this.guard('health', () => this.checkHealth(p), p.key);
        const repo = await this.repoOf(p);
        if (!repo) continue;
        for (const [k, fn] of [['ci', 'checkCi'], ['security', 'checkSecurity'], ['deps', 'checkDeps'], ['stale', 'checkStale']]) if (on(k) && this.due(k, p.key)) await this.guard(k, () => this[fn](p, repo), p.key);
      }
      if (on('jira') && this.due('jira')) await this.guard('jira', () => this.checkJira());
      if (on('reviews') && this.due('reviews')) await this.guard('reviews', () => this.checkReviews());
      const st = this.state;
      // Resolved ones are kept for a while, then dropped.
      const resolved = Object.values(st.findings).filter((f) => f.status === 'resolved').sort((a, b) => Date.parse(b.resolvedAt) - Date.parse(a.resolvedAt));
      for (const f of resolved.slice(MAX_RESOLVED)) delete st.findings[f.key];
      this.store.save();
    } finally {
      this.running = false;
      this.onChange();
    }
  }

  async guard(name, fn, scope = '') {
    try {
      await fn();
    } catch (e) {
      this.status(name, e.message, false);
      this.log(`ops: ${name}${scope ? ` (${scope})` : ''}: ${e.message}`);
    }
    this.done(name, scope);
  }

  /** The project's GitHub repository and default branch, or null when it has none here. */
  async repoOf(p) {
    const dir = this.dirOf(p);
    if (!dir || !fs.existsSync(dir)) return null;
    const url = await this.exec('git', ['remote', 'get-url', 'origin'], { cwd: dir, timeout: 10_000 }).catch(() => '');
    const slug = githubSlug(url);
    if (!slug) return null;
    const head = await this.exec('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: dir, timeout: 10_000 }).catch(() => '');
    return { dir, slug, base: p.base || head.replace(/^origin\//, '') || 'main' };
  }

  async gh(args) {
    if (process.env.AGENTMGR_NO_GH) throw new Error('gh is turned off here');
    return this.exec(ghBin(), args, { timeout: 60_000 });
  }

  async checkHealth(p) {
    const st = this.state;
    const seen = [];
    for (const u of this.urlsOf(p.key)) {
      const id = `${p.key} ${u.url}`;
      const r = await probe({ maxMs: OPS_DEFAULTS.maxMs, ...u }, this.fetchImpl, this.now);
      const h = (st.health[id] = { ...st.health[id], at: new Date(this.now()).toISOString(), status: r.status, ms: r.ms, ok: r.ok, why: r.why });
      h.fails = r.ok ? 0 : (h.fails ?? 0) + 1;
      if (r.ok) h.lastOk = h.at;
      const open = st.findings[`health:${p.key}:${u.url}`]?.status === 'open';
      // Down twice in a row opens it; while open, one failure keeps it open.
      if (h.fails >= DOWN_AFTER || (open && !r.ok)) seen.push({ key: `health:${p.key}:${u.url}`, project: p.key, kind: 'health', severity: 'critical', title: `${new URL(u.url).host} is down`, detail: `${u.url} ${r.why}${h.lastOk ? `; last answered as it should ${ago(this.now() - Date.parse(h.lastOk))} ago` : ''}.`, url: u.url });
    }
    await this.reconcile(`health:${p.key}:`, seen, { tellResolved: true });
    const bad = seen.length;
    this.status('health', bad ? `${plural(bad, 'URL')} down` : 'All answering', !bad);
  }

  async checkCi(p, repo) {
    const runs = JSON.parse((await this.gh(['run', 'list', '--repo', repo.slug, '--branch', repo.base, '--limit', '30', '--json', 'databaseId,conclusion,status,workflowName,url,createdAt,event'])) || '[]');
    const mine = runs.filter((r) => r.event !== 'pull_request');
    // A failed run's jobs say whether the code failed or GitHub never ran them.
    const jobs = {};
    for (const f of ciFindings(mine, { project: p.key, base: repo.base })) {
      const r = mine.find((x) => x.url === f.url);
      if (r?.databaseId) jobs[r.databaseId] = JSON.parse((await this.gh(['run', 'view', String(r.databaseId), '--repo', repo.slug, '--json', 'jobs']).catch(() => '{}')) || '{}').jobs;
    }
    const found = ciFindings(mine, { project: p.key, base: repo.base, jobs });
    await this.reconcile(`ci:${p.key}:`, found, { tellResolved: true });
    const bad = found.filter((f) => f.severity === 'high').length;
    this.status('ci', bad ? `${plural(bad, 'workflow')} failing` : found.length ? "A run didn't finish: no runner" : 'Passing', !bad);
  }

  async checkSecurity(p, repo) {
    let alerts;
    try {
      alerts = JSON.parse((await this.gh(['api', `repos/${repo.slug}/dependabot/alerts?state=open&per_page=100`])) || '[]');
    } catch (e) {
      // Not turned on for the repository, or no access: say so, and leave its findings as they are.
      if (/HTTP 40[34]|not enabled|disabled/i.test(e.message)) return this.status('security', `Dependabot alerts are not available for ${repo.slug}`, true);
      throw e;
    }
    const found = securityFindings(Array.isArray(alerts) ? alerts : [], { project: p.key });
    await this.reconcile(`security:${p.key}:`, found);
    this.status('security', found.length ? `${plural(found.length, 'alert')} open` : 'No open alerts', !found.some((f) => f.severity !== 'medium'));
  }

  async checkDeps(p, repo) {
    if (!fs.existsSync(path.join(repo.dir, 'package.json')) || !fs.existsSync(path.join(repo.dir, 'node_modules'))) return;
    // npm outdated exits 1 when something is behind.
    const out = await this.exec('/bin/sh', ['-c', 'npm outdated --json 2>/dev/null || true'], { cwd: repo.dir, timeout: 120_000 });
    let outdated = {};
    try {
      outdated = JSON.parse(out || '{}');
    } catch {}
    const found = depsFindings(outdated, { project: p.key });
    await this.reconcile(`deps:${p.key}:`, found);
    this.status('deps', found.length ? found[0].title : 'Up to date', true);
  }

  async checkStale(p, repo) {
    const prs = JSON.parse((await this.gh(['pr', 'list', '--repo', repo.slug, '--state', 'open', '--limit', '100', '--json', 'number,title,url,updatedAt,isDraft'])) || '[]');
    const found = staleFindings(prs, { project: p.key, days: this.settings.staleDays, now: this.now() });
    await this.reconcile(`stale:${p.key}:`, found);
    this.status('stale', found.length ? found[0].title : 'None stale', true);
  }

  async checkJira() {
    const mine = await this.jira();
    if (mine === null) return this.status('jira', 'Jira is not connected', true);
    const st = this.state;
    const first = !st.seen.jira;
    const seen = new Set(st.seen.jira ?? []);
    const s = this.settings;
    // New to you: told as they arrive (not the ones there when it first looked).
    for (const i of mine) if (!first && !seen.has(i.key)) await this.notify(`:inbox_tray: *New in Jira for you: ${i.key}* ${clip(i.summary, 160)}${i.url ? `\n<${i.url}|Open>` : ''}`, `New in Jira for you: ${i.key} ${clip(i.summary, 160)}`).catch(() => {});
    st.seen.jira = mine.map((i) => i.key).slice(0, 500);
    const still = mine.filter((i) => i.updated && this.now() - Date.parse(i.updated) > s.jiraStaleDays * DAY);
    const found = still.length ? [{ key: 'jira:stale', project: null, kind: 'jira', severity: 'low', title: `${plural(still.length, 'Jira issue')} of yours not moved in ${s.jiraStaleDays} days`, detail: still.slice(0, 10).map((i) => `${i.key} ${clip(i.summary, 60)} (${i.status ?? '?'})`).join('; '), url: still[0].url ?? null }] : [];
    await this.reconcile('jira:', found);
    this.status('jira', `${plural(mine.length, 'issue')} assigned to you${still.length ? `, ${still.length} not moving` : ''}`, true);
  }

  async checkReviews() {
    const s = this.settings;
    const st = this.state;
    const asked = await this.reviews();
    const first = !st.seen.reviews;
    const known = new Set(st.seen.reviews ?? []);
    for (const r of asked) if (!first && !known.has(r.url)) await this.notify(`:eyes: *Review asked of you:* ${clip(r.title, 120)}${r.author ? ` by ${r.author}` : ''}\n<${r.url}|Open>`, `Review asked of you: ${clip(r.title, 120)}\n${r.url}`).catch(() => {});
    // Kept across reads: a failed read (no requests) must not make every one new again.
    st.seen.reviews = [...new Set([...asked.map((r) => r.url), ...known])].slice(0, 500);
    const found = [];
    const waiting = asked.filter((r) => this.now() - Date.parse(r.updatedAt) > s.reviewWaitHours * 3_600_000);
    if (waiting.length) found.push({ key: 'reviews:waiting', project: null, kind: 'reviews', severity: 'medium', title: `${plural(waiting.length, 'review')} waiting on you for over ${ago(s.reviewWaitHours * 3_600_000)}`, detail: waiting.slice(0, 10).map((r) => `${r.repo ?? ''}#${r.number} ${clip(r.title, 60)}`).join('; '), url: waiting[0].url, links: waiting.slice(0, 10).map((r) => r.url) });
    // Yours, waiting on others.
    const mine = process.env.AGENTMGR_NO_GH ? [] : JSON.parse((await this.gh(['search', 'prs', '--author=@me', '--state=open', '--review=required', '--draft=false', '--limit', '50', '--json', 'url,title,createdAt,number,repository']).catch(() => '[]')) || '[]');
    const slow = mine.filter((p) => this.now() - Date.parse(p.createdAt) > s.ownWaitHours * 3_600_000);
    if (slow.length) found.push({ key: 'reviews:mine', project: null, kind: 'reviews', severity: 'low', title: `${plural(slow.length, 'pull request')} of yours waiting for a review for over ${ago(s.ownWaitHours * 3_600_000)}`, detail: slow.slice(0, 10).map((p) => `${p.repository?.nameWithOwner ?? ''}#${p.number} ${clip(p.title, 60)}`).join('; '), url: slow[0].url, links: slow.slice(0, 10).map((p) => p.url) });
    await this.reconcile('reviews:', found);
    this.status('reviews', `${plural(asked.length, 'request')} waiting on you`, !waiting.length);
  }

  /** Into the project's backlog, for an agent: what was found, where, and what done means. */
  async fix(key) {
    const f = this.state.findings[key];
    if (!f) throw err(404, 'No such finding');
    if (!f.project) throw err(400, 'This one is yours, not a project task');
    if (f.task) throw err(409, 'It is in the backlog already');
    if (!this.queue) throw err(400, 'There is no backlog here');
    const what = {
      health: `Investigate why ${f.url} is down (${f.detail}). Find the cause from the code, recent merges and anything the repository says about deploying it. Fix it if the cause is in the code; otherwise write down what has to be done and by whom.`,
      ci: `CI is failing on the default branch: ${f.title}. Read the failing run (${f.url}), find the cause, fix it and make the workflow pass again.`,
      security: `${f.title}. ${f.detail} Update the dependency to a fixed version (or the smallest change that removes the vulnerability), run the tests, and say what changed.`,
      deps: `Update dependencies that are behind: ${f.detail}. One at a time, smallest steps first, running the tests after each; leave a major version update out if it needs more than small changes, and say why.`,
      stale: `Pull requests with no activity: ${f.detail}. For each, say whether it should be finished, rebased or closed, and why.`,
    }[f.kind] ?? f.title;
    const p = this.projects().find((x) => x.key === f.project);
    const item = await this.queue(p, what);
    f.task = { id: item?.id ?? null, at: new Date(this.now()).toISOString() };
    this.store.save();
    this.onChange();
    return this.view();
  }

  dismiss(key) {
    const f = this.state.findings[key];
    if (!f) throw err(404, 'No such finding');
    f.status = 'dismissed';
    this.store.save();
    this.onChange();
    return this.view();
  }

  /** Run every monitor now. */
  async runNow() {
    for (const k of Object.keys(this.state.last)) delete this.state.last[k];
    await this.tick();
    return this.view();
  }

  /** Today: open findings that are critical, high or medium. */
  todayItems() {
    return Object.values(this.state.findings)
      .filter((f) => f.status === 'open' && f.severity !== 'low')
      .map((f) => ({ id: `ops:${f.key}`, kind: 'ops', label: 'Ops', title: f.title, why: f.detail, url: f.url, score: f.severity === 'critical' ? 5 : f.severity === 'high' ? 20 : 45, at: f.firstAt, findingKey: f.key, project: f.project, task: Boolean(f.task) }));
  }
}
