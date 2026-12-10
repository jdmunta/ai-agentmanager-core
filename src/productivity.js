// Agents and you: one report of the work that merged, week by week, by the agents here and by you.
// Pull requests are split three ways:
//   agents       opened by an agent on this computer (its record has the pull request), or an
//                agent's task finished without one
//   with AI      yours, whose description says an AI tool made it (Claude Code's or Codex's
//                "Generated with" line, a Co-Authored-By of one): an assistant you drove yourself
//   by hand      the rest of yours
// and next to them, others' pull requests you reviewed, and how long each kind took from being
// opened to merging. Yours come from GitHub (gh, as you: the pull requests you opened that merged,
// and those you reviewed), so agents on another computer count as yours with AI or by hand. No
// model is called, and there are no money figures (Value has those).
import { ghRun } from './selfreview.js';
import { deliveredAt, mergedPrs, PERIODS } from './value.js';

const HOUR = 3_600_000;
const CACHE_MS = 15 * 60_000;
export const WEEKS = 8;
const AI_MADE = /Generated (with|by) \[?(Claude Code|Codex|Cursor|GitHub Copilot|Copilot|Aider|Devin|Gemini|Windsurf|Jules)|Co-Authored-By:\s*(Claude|Copilot|Codex|Cursor|Gemini|Devin)/i;

/** Did an AI tool make this pull request, by its description? */
export const aiMade = (body) => AI_MADE.test(String(body ?? ''));

const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10;
};

/** The last `weeks` weeks (Monday to Sunday), newest first: { key, label, start, end, current }. */
export function weeksTo(t = Date.now(), weeks = WEEKS) {
  const out = [];
  let s = PERIODS.week.start(t);
  for (let i = 0; i < weeks; i++) {
    out.push({ key: PERIODS.week.key(s), label: PERIODS.week.label(s), start: s, end: PERIODS.week.next(s), current: i === 0 });
    s = PERIODS.week.start(s - 3 * 86_400_000);
  }
  return out;
}

/**
 * The report from what is known: `agents` (records here), `mine` (your merged pull requests from
 * GitHub: { url, createdAt, closedAt, body }), `reviewed` (others' you reviewed: { url, closedAt }).
 */
export function productivity({ agents = [], mine = [], reviewed = [], weeks = weeksTo(), github = { ok: true, error: null } }) {
  const opened = new Map(mine.map((p) => [p.url, Date.parse(p.createdAt)]));
  const agentPrs = new Map();
  const finished = [];
  for (const a of agents) {
    const prs = mergedPrs(a).filter((p) => p.url && p.mergedAt);
    for (const p of prs) agentPrs.set(p.url, Date.parse(p.mergedAt));
    if (!prs.length) {
      const d = Date.parse(deliveredAt(a) ?? '');
      if (Number.isFinite(d)) finished.push(d);
    }
  }
  const rows = weeks.map((w) => ({ ...w, agents: 0, finished: 0, withAi: 0, byHand: 0, reviewed: 0, hours: { agents: [], withAi: [], byHand: [] } }));
  const rowAt = (t) => rows.find((r) => t >= r.start && t < r.end);
  for (const [url, at] of agentPrs) {
    const r = rowAt(at);
    if (!r) continue;
    r.agents++;
    if (Number.isFinite(opened.get(url))) r.hours.agents.push((at - opened.get(url)) / HOUR);
  }
  for (const at of finished) {
    const r = rowAt(at);
    if (r) r.finished++;
  }
  for (const p of mine) {
    if (agentPrs.has(p.url)) continue;
    const at = Date.parse(p.closedAt);
    const r = rowAt(at);
    if (!r) continue;
    const kind = aiMade(p.body) ? 'withAi' : 'byHand';
    r[kind]++;
    const from = Date.parse(p.createdAt);
    if (Number.isFinite(from)) r.hours[kind].push((at - from) / HOUR);
  }
  for (const p of reviewed) {
    const r = rowAt(Date.parse(p.closedAt));
    if (r) r.reviewed++;
  }
  const all = { agents: [], withAi: [], byHand: [] };
  const out = rows.map(({ hours, ...r }) => {
    for (const k of Object.keys(all)) all[k].push(...hours[k]);
    const merged = r.agents + r.withAi + r.byHand;
    return { ...r, merged, agentShare: merged ? Math.round((r.agents / merged) * 100) : null, hoursToMerge: { agents: median(hours.agents), withAi: median(hours.withAi), byHand: median(hours.byHand) } };
  });
  const sum = (k) => out.reduce((n, r) => n + r[k], 0);
  const merged = sum('merged');
  return {
    weeks: out,
    totals: { agents: sum('agents'), finished: sum('finished'), withAi: sum('withAi'), byHand: sum('byHand'), reviewed: sum('reviewed'), merged, agentShare: merged ? Math.round((sum('agents') / merged) * 100) : null, hoursToMerge: { agents: median(all.agents), withAi: median(all.withAi), byHand: median(all.byHand) } },
    github,
  };
}

const hrs = (h) => (h == null ? '—' : h < 48 ? `${h} h` : `${Math.round(h / 24)} d`);

/** As Markdown, for a doc or a review. */
export function productivityMarkdown(v) {
  const t = v.totals;
  const out = [
    `# Agents and you, the last ${v.weeks.length} weeks`,
    '',
    `${t.merged} pull request${t.merged === 1 ? '' : 's'} merged: ${t.agents} by agents here, ${t.withAi} by you with an AI assistant, ${t.byHand} by you by hand${t.agentShare == null ? '' : ` (${t.agentShare}% by agents)`}. Agents also finished ${t.finished} task${t.finished === 1 ? '' : 's'} with no pull request, and you reviewed ${t.reviewed} of others'.`,
    '',
    `Opened to merged (the middle one): agents ${hrs(t.hoursToMerge.agents)}, you with AI ${hrs(t.hoursToMerge.withAi)}, by hand ${hrs(t.hoursToMerge.byHand)}.`,
    '',
    '| Week | Agents | Finished, no PR | You with AI | You by hand | Agents\' share | You reviewed |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...v.weeks.map((r) => `| ${r.label}${r.current ? ' (so far)' : ''} | ${r.agents} | ${r.finished} | ${r.withAi} | ${r.byHand} | ${r.agentShare == null ? '—' : `${r.agentShare}%`} | ${r.reviewed} |`),
  ];
  if (!v.github.ok) out.push('', `_Your own pull requests aren't counted: ${v.github.error}_`);
  return out.join('\n');
}

export class Productivity {
  /** `search(args, host)` runs gh (selfreview.js's ghRun). */
  constructor({ store, search = ghRun, now = () => Date.now() }) {
    Object.assign(this, { store, search, now, cache: null });
  }

  /** From GitHub: your merged pull requests and those you reviewed, since `since`. */
  async fromGithub(since, hosts) {
    if (process.env.AGENTMGR_NO_GH) return { ok: false, error: 'GitHub is off here (AGENTMGR_NO_GH)', mine: [], reviewed: [] };
    const day = new Date(since).toISOString().slice(0, 10);
    const mine = new Map();
    const reviewed = new Map();
    const errors = [];
    for (const host of hosts) {
      const json = async (args) => {
        try {
          return JSON.parse((await this.search(args, host)) || '[]');
        } catch (e) {
          errors.push(`${host}: ${String(e.stderr || e.message).trim().split('\n')[0].slice(0, 200)}`);
          return [];
        }
      };
      for (const p of await json(['search', 'prs', '--author', '@me', '--merged-at', `>=${day}`, '--limit', '1000', '--json', 'url,createdAt,closedAt,body'])) mine.set(p.url, { url: p.url, createdAt: p.createdAt, closedAt: p.closedAt, body: String(p.body ?? '').slice(0, 20_000) });
      for (const p of await json(['search', 'prs', '--reviewed-by', '@me', '--merged-at', `>=${day}`, '--limit', '1000', '--json', 'url,closedAt'])) reviewed.set(p.url, { url: p.url, closedAt: p.closedAt });
    }
    return { ok: !errors.length || mine.size > 0, error: errors.join('; ') || null, mine: [...mine.values()], reviewed: [...reviewed.values()] };
  }

  /** The report, from GitHub at most every 15 minutes unless `refresh`. */
  async view({ weeks = WEEKS, refresh = false } = {}) {
    const ws = weeksTo(this.now(), Math.min(Math.max(Number(weeks) || WEEKS, 1), 26));
    const agents = this.store.list().filter((a) => a.kind === 'task');
    const since = ws.at(-1).start;
    if (refresh || !this.cache || this.now() - this.cache.at > CACHE_MS || this.cache.since > since) {
      const hosts = [...new Set(['github.com', ...agents.flatMap((a) => Object.values(a.prs ?? {}).map((p) => String(p.url ?? '').match(/^https:\/\/([^/]+)\/[^/]+\/[^/]+\/pull\//)?.[1]).filter(Boolean))])];
      this.cache = { at: this.now(), since, ...(await this.fromGithub(since, hosts)) };
    }
    const c = this.cache;
    const v = productivity({ agents, mine: c.mine, reviewed: c.reviewed, weeks: ws, github: { ok: c.ok, error: c.error } });
    return { ...v, at: new Date(c.at).toISOString(), markdown: productivityMarkdown(v) };
  }
}
