// The bugs dashboard: your Jira bugs at a glance, and what the agents are doing about them. Read
// from Jira with the site and token in Settings → Jira (jira.js), nothing changed there:
//   - the open bugs by priority, status, assignee and component, and how old they are;
//   - bugs created against bugs resolved, week by week, over the last 8 weeks;
//   - each open bug with the agent already on it (and its pull request), or "Fix with an agent",
//     which puts it in the backlog or starts an agent (capture.js);
//   - Copy as Markdown, to share.
// And on your click, the same in Jira itself: a saved filter for the open bugs and a dashboard with
// gadgets on it, private to you until you share it there.
// Which bugs: "scope", a JQL clause such as `project = WEB` (all bugs you can see without one).
import { jiraWrite, loadJira, searchIssues } from './jira.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const DAY = 86_400_000;
const WEEKS = 8;
const CACHE_MS = 5 * 60_000;
export const AGE_BUCKETS = [
  ['under a week', 7],
  ['1–4 weeks', 30],
  ['1–3 months', 90],
  ['over 3 months', Infinity],
];
const PRIORITY_ORDER = ['Highest', 'Blocker', 'Critical', 'High', 'Major', 'Medium', 'Low', 'Minor', 'Lowest', 'Trivial'];

/** The JQL for each part, from the scope. */
export function bugQueries(scope = '') {
  const s = String(scope ?? '').trim().replace(/\s+ORDER\s+BY[\s\S]*$/i, '');
  if (/[;\n]/.test(s)) throw err(400, 'The scope is one JQL clause, like: project = WEB');
  const and = s ? ` AND (${s})` : '';
  return {
    open: `issuetype = Bug AND statusCategory != Done${and} ORDER BY priority DESC, created ASC`,
    created: `issuetype = Bug${and} AND created >= -${WEEKS}w ORDER BY created DESC`,
    resolved: `issuetype = Bug${and} AND resolved >= -${WEEKS}w ORDER BY resolved DESC`,
  };
}

const count = (list, key) => {
  const m = new Map();
  for (const x of list) {
    const k = key(x) || '(none)';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
};

/** The numbers for the open bugs: totals, by priority (in Jira's order), status, assignee, component, and age. */
export function bugStats(open, { now = Date.now() } = {}) {
  const age = (i) => (i.created ? Math.max(0, Math.floor((now - Date.parse(i.created)) / DAY)) : null);
  const rank = (p) => (PRIORITY_ORDER.indexOf(p) < 0 ? PRIORITY_ORDER.length : PRIORITY_ORDER.indexOf(p));
  const byAge = AGE_BUCKETS.map(([label, max], i) => [label, open.filter((x) => age(x) != null && age(x) < max && (i === 0 || age(x) >= AGE_BUCKETS[i - 1][1])).length]);
  return {
    open: open.length,
    unassigned: open.filter((i) => !i.assignee).length,
    byPriority: count(open, (i) => i.priority).sort((a, b) => rank(a[0]) - rank(b[0])),
    byStatus: count(open, (i) => i.status),
    byAssignee: count(open, (i) => i.assignee ?? 'Unassigned'),
    byComponent: count(open.flatMap((i) => (i.components.length ? i.components.map((c) => ({ c })) : [{ c: '(no component)' }])), (x) => x.c),
    byAge,
    oldest: [...open].filter((i) => age(i) != null).sort((a, b) => age(b) - age(a)).slice(0, 5).map((i) => ({ key: i.key, summary: i.summary, days: age(i) })),
  };
}

/** Created and resolved per week, oldest first: [{ week (its Monday, YYYY-MM-DD), created, resolved }]. */
export function bugTrend(created, resolved, { now = Date.now(), weeks = WEEKS } = {}) {
  const monday = (t) => {
    const d = new Date(t);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.getTime();
  };
  const start = monday(now) - (weeks - 1) * 7 * DAY;
  const rows = Array.from({ length: weeks }, (_, i) => ({ week: new Date(start + i * 7 * DAY).toISOString().slice(0, 10), created: 0, resolved: 0 }));
  const put = (when, k) => {
    const t = Date.parse(when ?? '');
    if (!Number.isFinite(t) || t < start) return;
    const i = Math.floor((monday(t) - start) / (7 * DAY));
    if (rows[i]) rows[i][k]++;
  };
  for (const i of created) put(i.created, 'created');
  for (const i of resolved) put(i.resolved, 'resolved');
  return rows;
}

/** The dashboard as Markdown, to paste in Slack, a doc or a ticket. */
export function bugMarkdown(v) {
  const rows = (pairs) => pairs.map(([k, n]) => `| ${k} | ${n} |`).join('\n');
  const created = v.trend.reduce((n, r) => n + r.created, 0);
  const resolved = v.trend.reduce((n, r) => n + r.resolved, 0);
  return [
    `# Bugs${v.scope ? `: ${v.scope}` : ''}`,
    '',
    `**${v.stats.open} open**, ${v.stats.unassigned} unassigned, ${v.withAgent} with an agent on them. Last ${WEEKS} weeks: ${created} created, ${resolved} resolved (${resolved >= created ? 'going down' : 'going up'}).`,
    '',
    '| Priority | Open |',
    '| --- | --- |',
    rows(v.stats.byPriority),
    '',
    '| Age | Open |',
    '| --- | --- |',
    rows(v.stats.byAge),
    '',
    '## Oldest',
    '',
    ...v.stats.oldest.map((o) => `- [${o.key}](${v.site}/browse/${o.key}) ${o.summary} (${o.days} days)`),
    '',
    '## Created and resolved by week',
    '',
    '| Week of | Created | Resolved |',
    '| --- | --- | --- |',
    ...v.trend.map((r) => `| ${r.week} | ${r.created} | ${r.resolved} |`),
    '',
    `<sub>From ${v.site}, ${new Date(v.at).toISOString().slice(0, 16).replace('T', ' ')} UTC. Query: \`${v.queries.open}\`</sub>`,
    '',
  ].join('\n');
}

export class BugBoard {
  /**
   * @param agents   () => the agents (to match each bug to the one on it)
   * @param capture  the Capture (capture.js), for "Fix with an agent"
   */
  constructor({ config, save = () => {}, agents = () => [], capture = null, search = searchIssues, write = jiraWrite, jira = loadJira, now = () => Date.now() }) {
    Object.assign(this, { config, save, agents, capture, search, write, jira, now });
    this.cache = null;
  }

  get settings() {
    const b = (this.config.bugBoard ??= {});
    return { scope: b.scope ?? '', project: b.project ?? null, jira: b.jira ?? null };
  }

  change({ scope, project } = {}) {
    const b = (this.config.bugBoard ??= {});
    if (scope !== undefined) {
      bugQueries(scope);
      b.scope = String(scope).trim();
    }
    if (project !== undefined) b.project = project || null;
    this.cache = null;
    this.save();
    return this.settings;
  }

  /** The agent on a bug: one named after it, or asked about it (its key in the request). */
  agentFor(key, list) {
    const re = new RegExp(`(^|[^A-Z0-9-])${key}([^0-9]|$)`);
    const a = list.find((x) => x.name === key || re.test(String(x.intent ?? '')));
    if (!a) return null;
    const pr = Object.values(a.prs ?? {}).find((p) => p.state === 'OPEN') ?? Object.values(a.prs ?? {}).find((p) => p.state === 'MERGED');
    return { id: a.id, name: a.name, status: a.status, pr: pr ? { url: pr.url, state: pr.state } : null };
  }

  async view({ fresh = false } = {}) {
    const s = this.settings;
    if (!fresh && this.cache && this.cache.scope === s.scope && this.now() - this.cache.t < CACHE_MS) return this.withAgents(this.cache.v);
    const jira = this.jira();
    if (!jira.site || !jira.token) throw err(400, 'Jira is not set up: add your site and API token in Settings → Jira');
    const q = bugQueries(s.scope);
    const [open, created, resolved] = await Promise.all([this.search(q.open, { max: 300 }), this.search(q.created, { max: 500 }), this.search(q.resolved, { max: 500 })]);
    const now = this.now();
    const v = {
      site: jira.site,
      scope: s.scope,
      project: s.project,
      queries: q,
      at: new Date(now).toISOString(),
      stats: bugStats(open, { now }),
      trend: bugTrend(created, resolved, { now }),
      bugs: open.map((i) => ({ key: i.key, url: i.url, summary: i.summary, priority: i.priority, status: i.status, assignee: i.assignee, components: i.components, days: i.created ? Math.floor((now - Date.parse(i.created)) / DAY) : null })),
      cut: open.length >= 300,
      inJira: s.jira,
    };
    this.cache = { scope: s.scope, t: now, v };
    return this.withAgents(v);
  }

  withAgents(v) {
    const list = this.agents();
    const bugs = v.bugs.map((b) => ({ ...b, agent: this.agentFor(b.key, list) }));
    return { ...v, bugs, withAgent: bugs.filter((b) => b.agent).length, inJira: this.settings.jira };
  }

  async markdown() {
    return bugMarkdown(await this.view());
  }

  /** "Fix with an agent": the bug to the backlog, or an agent on it now. */
  fix({ key, project, start = false } = {}) {
    if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(String(key ?? ''))) throw err(400, 'Name the bug by its key, like WEB-12');
    if (!this.capture) throw err(400, 'Not available here');
    const site = this.jira().site;
    const r = this.capture.take({ text: `${site}/browse/${key}`, project: project || this.settings.project || undefined, action: start ? 'start' : 'backlog' });
    return r;
  }

  /**
   * The same in Jira: a saved filter for the open bugs, and a dashboard with gadgets on it, private
   * to you. Made again, the filter's query is brought up to date and the dashboard kept.
   */
  async createInJira({ name } = {}) {
    const s = this.settings;
    const jira = this.jira();
    if (!jira.site || !jira.token) throw err(400, 'Jira is not set up: add your site and API token in Settings → Jira');
    const q = bugQueries(s.scope);
    const title = String(name || `Open bugs${s.scope ? ` (${s.scope})` : ''}`).slice(0, 120);
    const description = 'Made by AI Agent Manager: the open bugs, by priority and age.';
    const notes = [];
    let filter = s.jira?.filterId ? { id: s.jira.filterId } : null;
    if (filter) {
      try {
        await this.write('PUT', `/rest/api/3/filter/${filter.id}`, { name: title, jql: q.open, description });
      } catch {
        filter = null; // gone: a new one
      }
    }
    if (!filter) filter = (await this.write('POST', '/rest/api/3/filter', { name: title, jql: q.open, description })).body;
    let dash = s.jira?.dashboardId ? { id: s.jira.dashboardId } : null;
    if (dash) {
      try {
        await this.write('PUT', `/rest/api/3/dashboard/${dash.id}`, { name: title, description, sharePermissions: [], editPermissions: [] });
      } catch {
        dash = null;
      }
    }
    const made = !dash;
    if (!dash) dash = (await this.write('POST', '/rest/api/3/dashboard', { name: title, description, sharePermissions: [], editPermissions: [] })).body;
    // Gadgets on a new dashboard. Jira's gadget API takes the kind; each gadget is pointed at the
    // filter in Jira (its settings), so the dashboard says which filter to pick.
    const gadgets = [];
    if (made) {
      const want = [
        ['com.atlassian.jira.gadgets:filter-results-gadget', 'Open bugs', 0, 0],
        ['com.atlassian.jira.gadgets:pie-chart-gadget', 'By priority', 1, 0],
        ['com.atlassian.jira.gadgets:created-vs-resolved-issues-chart-gadget', 'Created vs resolved', 0, 1],
        ['com.atlassian.jira.gadgets:average-age-chart-gadget', 'Average age', 1, 1],
      ];
      for (const [moduleKey, gTitle, column, row] of want) {
        try {
          await this.write('POST', `/rest/api/3/dashboard/${dash.id}/gadget`, { moduleKey, title: gTitle, position: { column, row } });
          gadgets.push(gTitle);
        } catch (e) {
          notes.push(`${gTitle}: ${e.message}`);
        }
      }
    }
    const view = { filterId: String(filter.id), dashboardId: String(dash.id), filterUrl: `${jira.site}/issues/?filter=${filter.id}`, dashboardUrl: `${jira.site}/jira/dashboards/${dash.id}`, name: title, at: new Date(this.now()).toISOString() };
    (this.config.bugBoard ??= {}).jira = view;
    this.save();
    return { ...view, made, gadgets, notes, next: gadgets.length ? `In each gadget, choose the filter "${title}" (Jira asks once). The dashboard is private to you until you share it in Jira.` : `Add gadgets in Jira and choose the filter "${title}". The dashboard is private to you until you share it in Jira.` };
  }
}
