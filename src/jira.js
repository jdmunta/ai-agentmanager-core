// The summary of the Jira issue a request starts with, so an agent created from a link shows what
// the issue is about instead of the link. Fetched from Jira Cloud's REST API in the background;
// when it can't be fetched, the words after the link stand in for it.
//
// Only Atlassian Cloud sites (*.atlassian.net) and the site set here are contacted, and the email
// and API token go only to that site: requests can come from outside (GitHub issues, the
// assistant), and a link in one must not receive your token or reach internal addresses.
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';
import { leadingJiraKey } from './tracker.js';

const file = () => path.join(paths.home, 'jira.json');

/** Saved settings ({ site, email, token }), with JIRA_SITE / JIRA_EMAIL / JIRA_API_TOKEN as fallbacks. */
export function loadJira(env = process.env) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {}
  return {
    site: normSite(saved.site || env.JIRA_SITE || ''),
    email: saved.email || env.JIRA_EMAIL || '',
    token: saved.token || env.JIRA_API_TOKEN || '',
  };
}

/** What the page shows: never the token itself. */
export const jiraView = (j = loadJira()) => ({ site: j.site, email: j.email, hasToken: Boolean(j.token) });

/** Save settings; an empty token keeps the saved one unless `clearToken`. */
export function saveJira({ site, email, token, clearToken = false } = {}) {
  const cur = (() => {
    try {
      return JSON.parse(fs.readFileSync(file(), 'utf8'));
    } catch {
      return {};
    }
  })();
  const next = {
    site: site === undefined ? cur.site ?? '' : normSite(site),
    email: email === undefined ? cur.email ?? '' : String(email).trim(),
    token: clearToken ? '' : token ? String(token).trim() : cur.token ?? '',
  };
  if (next.site && !/^https:\/\/[\w.-]+(:\d+)?(\/[\w.~-]+)*$/.test(next.site)) throw Object.assign(new Error('The Jira site is an https address, like https://yourcompany.atlassian.net (or https://jira.yourcompany.com:8443/jira)'), { status: 400 });
  fs.mkdirSync(paths.home, { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  return jiraView(loadJira());
}

function normSite(s) {
  const v = String(s ?? '').trim().replace(/\/+$/, '');
  if (!v) return '';
  return /^https?:\/\//.test(v) ? v : `https://${v}`;
}

/** The issue a request starts with: { key, site } from its leading link, or null. */
export function leadingIssue(text) {
  const key = leadingJiraKey(text);
  if (!key) return null;
  const url = String(text).trimStart().match(/^<?(https?:\/\/\S+)/)[1];
  try {
    return { key, site: new URL(url).origin };
  } catch {
    return null;
  }
}

/** The person's own words after the leading link ("…/browse/ABC-1 fix the timeout" → "fix the timeout"). */
export function wordsAfterLink(text) {
  const rest = String(text ?? '').trimStart().replace(/^<?https?:\/\/\S+>?/, '').trim();
  return rest.replace(/^[-:–—,\s]+/, '').split('\n')[0].trim().slice(0, 200) || null;
}

// Statuses that mean the work is over, whatever category a workflow puts them in.
const FINISHED = /^(closed|done|resolved|integrated|cancell?ed|won'?t (do|fix)|duplicate|rejected)$/i;

// Why the last call to your Jira site failed ({ at, reason }), or null when it worked: shown in
// the Jira list and Today, since an empty list alone doesn't say whether Jira was reached.
let problem = null;

/** Why your Jira site couldn't be used last time, or null. */
export const jiraProblem = () => problem;

/** Basic with the email and API token (Jira Cloud); a bearer token without an email (Server, Data Center). */
const authOf = (jira) => (jira.email ? `Basic ${Buffer.from(`${jira.email}:${jira.token}`).toString('base64')}` : `Bearer ${jira.token}`);

/** The reason in words for an answer that isn't ok, or a fetch that threw. */
function reasonOf(site, res, e) {
  if (res) {
    if (res.status >= 300 && res.status < 400) return `${site} sent the request on to ${res.movedTo ?? 'another address'} (a sign-in page?): put your Atlassian address (https://yourcompany.atlassian.net) in Settings → Jira`;
    const why = {
      401: 'the email or API token is not accepted (Settings → Jira)',
      403: 'no permission; if you mistyped the token a few times, Jira may want you to sign in once in the browser',
      404: 'no Jira API at that address (is the site right?)',
      issue404: 'no such issue, or the account in Settings can\'t see it (is the email the one you sign in to Jira with?)',
      429: 'too many requests; trying again later',
    }[res.forIssue && res.status === 404 ? 'issue404' : res.status];
    return `${site} answered ${res.status}${res.forIssue ? ` for ${res.forIssue}` : ''}${why ? `: ${why}` : ''}`;
  }
  const m = String(e?.cause?.message ?? e?.message ?? e ?? '');
  if (e?.name === 'TimeoutError' || /abort|timeout/i.test(m)) return `${site} did not answer in time (VPN off?)`;
  if (/redirect/i.test(m)) return `${site} sent a sign-in page instead of an answer (the site address may be wrong, or it needs single sign-on)`;
  return `couldn't reach ${site}: ${m || 'network error'}`;
}

/**
 * Jira Cloud's API (v3), then the older one (v2) that Jira Server and Data Center have when v3
 * isn't there. Returns the response, or throws.
 */
async function jiraGet(fetchImpl, site, v3, v2, init) {
  const res = await follow(fetchImpl, `${site}${v3.path}`, { ...init, ...v3.init });
  if (res.status !== 404 || !v2) return res;
  return follow(fetchImpl, `${site}${v2.path}`, { ...init, ...v2.init });
}

/**
 * A site on its own domain (jira.company.com) may send API calls on to its Atlassian Cloud
 * address: followed once, to the same host or an *.atlassian.net one only, so the token never goes
 * anywhere else. Any other redirect (a sign-in page) comes back as it is.
 */
async function follow(fetchImpl, url, init) {
  const res = await fetchImpl(url, { ...init, redirect: 'manual' });
  if (!(res.status >= 300 && res.status < 400)) return res;
  const where = res.headers?.get?.('location');
  const to = (() => {
    try {
      return where ? new URL(where, url) : null;
    } catch {
      return null;
    }
  })();
  if (!to || to.protocol !== 'https:' || !(to.host === new URL(url).host || /\.atlassian\.net$/.test(to.host))) return Object.assign(res, { movedTo: to?.host ?? null });
  return fetchImpl(to.href, { ...init, redirect: 'manual' });
}

/**
 * Open issues assigned to you on your Jira site (epics too): [{ key, url, summary, status,
 * category, type, synopsis, updated }]. Needs the site and API token from Settings → Jira (and the
 * email, for Jira Cloud); null without them or when Jira can't be reached (jiraProblem() says why).
 * Closed and integrated ones are left out.
 */
export async function assignedIssues({ jira = loadJira(), fetchImpl = fetch, timeoutMs = 10_000, max = 100 } = {}) {
  if (!jira.site || !jira.token) return null;
  const headers = { accept: 'application/json', 'content-type': 'application/json', authorization: authOf(jira) };
  const jql = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
  const fields = ['summary', 'status', 'issuetype', 'description', 'updated'];
  const q = new URLSearchParams({ jql, fields: fields.join(','), maxResults: String(max) });
  try {
    const res = await jiraGet(
      fetchImpl,
      jira.site,
      { path: '/rest/api/3/search/jql', init: { method: 'POST', body: JSON.stringify({ jql, fields, maxResults: max }) } },
      { path: `/rest/api/2/search?${q}`, init: { method: 'GET' } },
      { headers, signal: AbortSignal.timeout(timeoutMs) },
    );
    if (!res.ok) {
      problem = { at: new Date().toISOString(), reason: reasonOf(jira.site, res) };
      return null;
    }
    const out = [];
    for (const i of (await res.json())?.issues ?? []) {
      const f = i?.fields ?? {};
      const status = typeof f.status?.name === 'string' ? f.status.name.slice(0, 60) : null;
      if (typeof i.key !== 'string' || !/^[A-Z][A-Z0-9_]+-\d+$/.test(i.key) || (status && FINISHED.test(status))) continue;
      const synopsis = synopsisOf(f.description);
      out.push({
        key: i.key,
        url: `${jira.site}/browse/${i.key}`,
        summary: typeof f.summary === 'string' ? f.summary.trim().slice(0, 300) : null,
        status,
        category: typeof f.status?.statusCategory?.key === 'string' ? f.status.statusCategory.key : null,
        type: typeof f.issuetype?.name === 'string' ? f.issuetype.name.slice(0, 40) : null,
        ...(synopsis ? { synopsis } : {}),
        updated: typeof f.updated === 'string' ? f.updated : null,
      });
    }
    problem = null;
    return out;
  } catch (e) {
    problem = { at: new Date().toISOString(), reason: reasonOf(jira.site, null, e) };
    return null;
  }
}

/** The text of a Jira description: Atlassian document format (API v3), or plain text. */
export function descriptionText(d) {
  if (typeof d === 'string') return d;
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'text' && typeof n.text === 'string') out.push(n.text);
    else if (n.type === 'hardBreak') out.push(' ');
    // Code is how, not what: left out of the synopsis.
    if (n.type === 'codeBlock') return;
    for (const c of Array.isArray(n.content) ? n.content : []) walk(c);
    if (/^(paragraph|heading|listItem|blockquote|tableCell)$/.test(n.type)) out.push('\n');
  };
  walk(d);
  return out.join('');
}

/** What an issue is about in a sentence or two, from its description; null when it has none. */
export function synopsisOf(description, max = 280) {
  const text = descriptionText(description)
    .split('\n')
    .map((l) => l.trim())
    // Jira's wiki markup and template headings carry no meaning on their own.
    .filter((l) => l && !/^(h\d\.|\{code|\*?(description|summary|acceptance criteria|steps to reproduce)\*?:?$)/i.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return end > max / 3 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max).trim()}…`;
}

/**
 * The issue's summary, or null when it can't be had (not a site we contact, no access, offline).
 * `fetchImpl` and `allow` are for tests.
 */
export async function issueSummary(issue, opts = {}) {
  return (await issueFields(issue, opts))?.summary ?? null;
}

/**
 * The issue's summary and workflow status ({ summary, status, category, components, labels }:
 * category is Jira's "new", "indeterminate" or "done"), or null when it can't be had.
 */
export async function issueFields({ key, site }, { jira = loadJira(), fetchImpl = fetch, timeoutMs = 6000, allow = null } = {}) {
  const host = (() => {
    try {
      return new URL(site).host;
    } catch {
      return '';
    }
  })();
  // With your site saved, the issue is asked of it, whatever address the link has: links often use
  // the site's own domain (jira.company.com) while the API is on its Atlassian address, or the
  // other way round. Without one, only public Atlassian Cloud issues are asked for, signed out.
  const configured = Boolean(jira.site && jira.token);
  const allowed = configured || /\.atlassian\.net$/.test(host) || allow?.(site);
  if (!allowed) return null;
  const headers = { accept: 'application/json' };
  if (configured) headers.authorization = authOf(jira);
  const q = `${encodeURIComponent(key)}?fields=summary,status,description,components,labels`;
  try {
    // Your site as saved: it may have a path (https://host/jira) that the link's origin leaves out.
    const res = await jiraGet(fetchImpl, configured ? jira.site : site, { path: `/rest/api/3/issue/${q}` }, configured ? { path: `/rest/api/2/issue/${q}` } : null, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      if (configured) problem = { at: new Date().toISOString(), reason: reasonOf(jira.site, Object.assign(res, { forIssue: key })) };
      return null;
    }
    const f = (await res.json())?.fields ?? {};
    const summary = typeof f.summary === 'string' && f.summary.trim() ? f.summary.trim().slice(0, 300) : null;
    const status = typeof f.status?.name === 'string' ? f.status.name.slice(0, 60) : null;
    if (!summary && !status) return null;
    const synopsis = synopsisOf(f.description);
    // What part of the product it's in: the issue's components and labels.
    const components = (Array.isArray(f.components) ? f.components : []).map((c) => c?.name).filter((n) => typeof n === 'string').map((n) => n.slice(0, 80));
    const labels = (Array.isArray(f.labels) ? f.labels : []).filter((n) => typeof n === 'string').map((n) => n.slice(0, 80));
    return { summary, status, category: typeof f.status?.statusCategory?.key === 'string' ? f.status.statusCategory.key : null, ...(synopsis ? { synopsis } : {}), ...(components.length ? { components } : {}), ...(labels.length ? { labels } : {}) };
  } catch (e) {
    if (configured) problem = { at: new Date().toISOString(), reason: reasonOf(jira.site, null, e) };
    return null;
  }
}

/** One issue as a runbook needs it: what it is, what it says, and what it is tied to. */
function detailOf(i, site) {
  const f = i?.fields ?? {};
  const names = (list) => (Array.isArray(list) ? list : []).map((x) => (typeof x === 'string' ? x : x?.name)).filter((n) => typeof n === 'string').map((n) => n.slice(0, 80));
  const links = (Array.isArray(f.issuelinks) ? f.issuelinks : [])
    .map((l) => {
      const other = l?.outwardIssue ?? l?.inwardIssue;
      return other?.key ? { key: other.key, how: String((l.outwardIssue ? l.type?.outward : l.type?.inward) ?? l.type?.name ?? 'relates to').slice(0, 40), summary: typeof other.fields?.summary === 'string' ? other.fields.summary.slice(0, 200) : null } : null;
    })
    .filter(Boolean);
  const comments = (Array.isArray(f.comment?.comments) ? f.comment.comments : []).slice(-3).map((c) => descriptionText(c?.body).replace(/\s+/g, ' ').trim().slice(0, 500)).filter(Boolean);
  return {
    key: i.key,
    url: `${site}/browse/${i.key}`,
    summary: typeof f.summary === 'string' ? f.summary.trim().slice(0, 300) : '',
    type: typeof f.issuetype?.name === 'string' ? f.issuetype.name.slice(0, 40) : null,
    status: typeof f.status?.name === 'string' ? f.status.name.slice(0, 60) : null,
    priority: typeof f.priority?.name === 'string' ? f.priority.name.slice(0, 30) : null,
    resolution: typeof f.resolution?.name === 'string' ? f.resolution.name.slice(0, 40) : null,
    labels: names(f.labels),
    components: names(f.components),
    fixVersions: names(f.fixVersions),
    parent: typeof f.parent?.key === 'string' ? f.parent.key : null,
    subtasks: (Array.isArray(f.subtasks) ? f.subtasks : []).map((s) => s?.key).filter((k) => typeof k === 'string'),
    links,
    description: descriptionText(f.description).trim().slice(0, 3000),
    comments,
    // For the bugs dashboard (bugboard.js): who has it, when it came and went, and where it stands.
    assignee: typeof f.assignee?.displayName === 'string' ? f.assignee.displayName.slice(0, 80) : null,
    category: typeof f.status?.statusCategory?.key === 'string' ? f.status.statusCategory.key : null,
    created: typeof f.created === 'string' ? f.created : null,
    updated: typeof f.updated === 'string' ? f.updated : null,
    resolved: typeof f.resolutiondate === 'string' ? f.resolutiondate : null,
  };
}

const DETAIL_FIELDS = ['summary', 'status', 'issuetype', 'priority', 'resolution', 'labels', 'components', 'fixVersions', 'parent', 'subtasks', 'issuelinks', 'description', 'comment', 'assignee', 'created', 'updated', 'resolutiondate'];

/**
 * A change on your Jira site (Cloud's v3 API): { status, body }. Used to make a saved filter and a
 * dashboard (bugboard.js), on the person's click. The token goes only to the site in Settings.
 */
export async function jiraWrite(method, apiPath, body, { jira = loadJira(), fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  if (!jira.site || !jira.token) throw Object.assign(new Error('Jira is not set up: add your site and API token in Settings → Jira'), { status: 400 });
  if (!/^\/rest\/api\/3\/[\w/.-]+$/.test(apiPath)) throw Object.assign(new Error(`Not a Jira API path: ${apiPath}`), { status: 400 });
  let res;
  try {
    res = await follow(fetchImpl, `${jira.site}${apiPath}`, { method, headers: { accept: 'application/json', 'content-type': 'application/json', authorization: authOf(jira) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw Object.assign(new Error(reasonOf(jira.site, null, e)), { status: 502 });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const said = [...(data?.errorMessages ?? []), ...Object.values(data?.errors ?? {})].join(' ').slice(0, 300);
    throw Object.assign(new Error(said ? `Jira said: ${said}` : reasonOf(jira.site, res)), { status: res.status >= 500 ? 502 : res.status === 401 || res.status === 403 ? 403 : 400 });
  }
  return { status: res.status, body: data };
}

/**
 * The issues a JQL query finds, in full (see detailOf), up to `max`. Needs the site and token from
 * Settings → Jira. Throws with the reason in words when Jira can't be asked or refuses the query.
 */
export async function searchIssues(jql, { jira = loadJira(), fetchImpl = fetch, timeoutMs = 20_000, max = 100 } = {}) {
  if (!jira.site || !jira.token) throw Object.assign(new Error('Jira is not set up: add your site and API token in Settings → Jira'), { status: 400 });
  const headers = { accept: 'application/json', 'content-type': 'application/json', authorization: authOf(jira) };
  const out = [];
  let next = null;
  let startAt = 0;
  // Jira Cloud pages with a token, Server and Data Center with startAt.
  for (let page = 0; page < 5 && out.length < max; page++) {
    const n = Math.min(100, max - out.length);
    const q = new URLSearchParams({ jql, fields: DETAIL_FIELDS.join(','), maxResults: String(n), startAt: String(startAt) });
    let res;
    try {
      res = await jiraGet(
        fetchImpl,
        jira.site,
        { path: '/rest/api/3/search/jql', init: { method: 'POST', body: JSON.stringify({ jql, fields: DETAIL_FIELDS, maxResults: n, ...(next ? { nextPageToken: next } : {}) }) } },
        { path: `/rest/api/2/search?${q}`, init: { method: 'GET' } },
        { headers, signal: AbortSignal.timeout(timeoutMs) },
      );
    } catch (e) {
      throw Object.assign(new Error(reasonOf(jira.site, null, e)), { status: 502 });
    }
    if (!res.ok) {
      let said = '';
      try {
        said = ((await res.json())?.errorMessages ?? []).join(' ').slice(0, 300);
      } catch {}
      throw Object.assign(new Error(res.status === 400 && said ? `Jira did not accept the query: ${said}` : reasonOf(jira.site, res)), { status: res.status === 400 ? 400 : 502, jql: res.status === 400 });
    }
    const body = await res.json();
    const issues = (body?.issues ?? []).filter((i) => typeof i?.key === 'string' && /^[A-Z][A-Z0-9_]+-\d+$/.test(i.key));
    out.push(...issues.map((i) => detailOf(i, jira.site)));
    next = typeof body?.nextPageToken === 'string' ? body.nextPageToken : null;
    startAt += issues.length;
    if (!issues.length || (!next && (body?.isLast === true || body?.total === undefined || startAt >= body.total))) break;
  }
  return out;
}

/** A Jira description (Atlassian document format) as Markdown: headings, bullets and table rows kept. */
export function adfMarkdown(d) {
  if (typeof d === 'string') return d;
  const out = [];
  const inline = (n) => (n?.type === 'text' ? n.text ?? '' : n?.type === 'hardBreak' ? ' ' : (n?.content ?? []).map(inline).join(''));
  const block = (n, depth = 0) => {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'heading') out.push(`${'#'.repeat(Math.min(6, n.attrs?.level ?? 2))} ${inline(n)}`);
    else if (n.type === 'paragraph') out.push(inline(n));
    else if (n.type === 'listItem') {
      const [first, ...rest] = n.content ?? [];
      out.push(`${'  '.repeat(depth)}- ${inline(first)}`);
      for (const c of rest) block(c, depth + 1);
    } else if (n.type === 'tableRow') out.push(`| ${(n.content ?? []).map((c) => inline(c).trim()).join(' | ')} |`);
    else if (n.type === 'codeBlock') out.push('```', inline(n), '```');
    else for (const c of n.content ?? []) block(c, depth);
  };
  block(d);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const CONFLUENCE_PAGE = /\/wiki\/(?:spaces\/[^/]+\/pages\/(\d+)|.*[?&]pageId=(\d+))/;

/**
 * A PRD from a link, read from your Atlassian site with the token in Settings → Jira (only that
 * site is contacted): a Confluence page's body (HTML), or a Jira issue (its link or key): the
 * Confluence page in its PRD field when it has one on the site, else its description (Markdown).
 * Returns { title, text, html, from }; throws with what to do instead.
 */
export async function prdFromLink(link, { jira = loadJira(), fetchImpl = fetch, timeoutMs = 15_000 } = {}) {
  const fail = (m) => Object.assign(new Error(m), { status: 400 });
  if (!jira.site || !jira.token) throw fail('Reading a PRD from Jira or Confluence needs your Atlassian site and API token in Settings → Jira');
  const site = new URL(jira.site);
  const raw = String(link ?? '').trim();
  const key = /^[A-Z][A-Z0-9]+-\d+$/.test(raw) ? raw : null;
  let url = null;
  if (!key) {
    try {
      url = new URL(raw);
    } catch {
      throw fail('A Jira issue (ABC-123, or its link) or a Confluence page link');
    }
    // Your token goes to your site only: a link elsewhere is not followed.
    if (url.protocol !== 'https:' || url.host !== site.host) throw fail(`Only your Atlassian site (${site.host}) is read: the link is on ${url.host}`);
  }
  const headers = { accept: 'application/json', authorization: authOf(jira) };
  const get = async (p) => {
    let res;
    try {
      res = await follow(fetchImpl, `${site.origin}${p}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw fail(reasonOf(site.host, null, e));
    }
    if (!res.ok) throw fail(reasonOf(site.host, res));
    return res.json();
  };
  const page = async (id) => {
    const p = await get(`/wiki/api/v2/pages/${id}?body-format=storage`).catch(async (e) => {
      // Confluence without the v2 API: the older one.
      const old = await get(`/wiki/rest/api/content/${id}?expand=body.storage`).catch(() => null);
      if (!old) throw e;
      return { title: old.title, body: old.body };
    });
    const html = p?.body?.storage?.value ?? '';
    if (!html.trim()) throw fail(`The Confluence page ${id} has no body the account can read`);
    return { title: String(p.title ?? '').slice(0, 200), html, from: `${site.origin}/wiki/pages/${id}` };
  };
  const pageId = url?.pathname.concat(url.search).match(CONFLUENCE_PAGE);
  if (pageId) return page(pageId[1] ?? pageId[2]);
  const issue = key ?? leadingJiraKey(raw);
  if (!issue) throw fail('A Jira issue (ABC-123, or its link) or a Confluence page link');
  const data = await get(`/rest/api/3/issue/${encodeURIComponent(issue)}?expand=names&fields=*all`);
  const f = data?.fields ?? {};
  // A field named for the PRD, with a link to a page on the site: that page is the PRD.
  for (const [id, name] of Object.entries(data?.names ?? {})) {
    if (!/\bprd\b|product requirement/i.test(name)) continue;
    const v = f[id];
    const text = typeof v === 'string' ? v : v ? JSON.stringify(v) : '';
    for (const m of text.matchAll(/https:\/\/[^\s"'<>)\]]+/g)) {
      let to;
      try {
        to = new URL(m[0]);
      } catch {
        continue;
      }
      const id2 = to.host === site.host && to.pathname.concat(to.search).match(CONFLUENCE_PAGE);
      if (id2) return { ...(await page(id2[1] ?? id2[2])), viaIssue: issue };
    }
  }
  const md = adfMarkdown(f.description);
  if (!md.trim()) throw fail(`${issue} has no description and no PRD page on ${site.host}`);
  return { title: `${issue}: ${String(f.summary ?? '').slice(0, 180)}`, text: md, from: `${site.origin}/browse/${issue}` };
}
