// Feedback from the people who use what you build: support tickets, app-store reviews, a feedback
// form's export, or GitHub issues with a label. Pasted or dropped in Plan → Feedback (text, CSV or
// JSON, as most tools export it) or brought in from GitHub; kept on this computer. Reports that say
// much the same thing are grouped, and a group told by two or more people is proposed as a backlog
// item with what they said as its evidence. You choose: add it to the backlog (an agent picks it
// up), or set it aside. No model is called and nothing is sent anywhere.
import crypto from 'node:crypto';
import { same } from './corrections.js';
import { words } from './repeats.js';

export const FEEDBACK_DEFAULTS = { label: 'feedback', minReports: 2 };
const MAX_ITEMS = 2000; // kept per project; the oldest go first
const MAX_CHARS = 1000;
const SAME = 0.4; // reports are worded more loosely than corrections

const err = (status, message) => Object.assign(new Error(message), { status });
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const norm = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Words every report uses, which say nothing about what it is about.
const GENERIC = new Set('app application please thanks thank love great good bad really just very would like can cant could doesn don isn add it im ive id when every time always still also even one thing things way get got use using used need want hi hello hey ok okay'.split(' '));
// The same thing said with another word.
const SYNONYMS = { picture: 'photo', image: 'photo', pic: 'photo', screenshot: 'photo', theme: 'mode', login: 'sign', log: 'sign', signin: 'sign', password: 'sign', pay: 'checkout', payment: 'checkout', purchase: 'checkout' };
/** A word's stem, roughly: crashes, crashed and crashing are one word; so are photos and photo. */
export function stem(w) {
  let s = w;
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith('es') && /(ch|sh|ss|x)es$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  s = SYNONYMS[s] ?? s;
  return s.length > 3 && s.endsWith('e') ? s.slice(0, -1) : s; // "save" and "saving" alike
}
/** What a report is about: its words, stemmed, without the ones every report has. */
export const about = (text) => [...new Set(words(text).filter((w) => !GENERIC.has(w)).map(stem).filter((w) => !GENERIC.has(w)))];

/** Two reports about the same thing: most words in common, or two or three of their few. */
export function alikeReports(a, b, threshold = SAME) {
  if (same(a, b, threshold)) return true;
  const sb = new Set(b);
  const both = a.filter((w) => sb.has(w)).length;
  return both >= 2 && both / (a.length + b.length - both) >= 0.3;
}

/** A problem, an idea, or neither, from its words. */
export function kindOf(text) {
  const t = String(text ?? '').toLowerCase();
  if (/\b(crash\w*|error\w*|broken|bug\w*|can'?t|cannot|doesn'?t|won'?t|didn'?t|fail\w*|stuck|freez\w*|slow\w*|lost|wrong|not working|hangs?|blank|missing data)\b/.test(t)) return 'problem';
  if (/\b(wish|would (be|love|like)|please add|add (a|an|the)|feature|could you|it'?d be|missing|wants?|would help|support for|option to)\b/.test(t)) return 'idea';
  return 'other';
}

// Where the words of a report are, in a JSON or CSV export, and its date and rating.
const TEXT_KEYS = ['text', 'body', 'content', 'review', 'comment', 'comments', 'feedback', 'message', 'description', 'details'];
const TITLE_KEYS = ['title', 'subject', 'summary'];
const DATE_KEYS = ['date', 'created_at', 'createdat', 'created', 'at', 'time', 'timestamp', 'submitted_at', 'updated_at'];
const RATING_KEYS = ['rating', 'stars', 'score'];

function fromRecord(rec) {
  if (typeof rec === 'string') return { text: rec };
  if (!rec || typeof rec !== 'object') return null;
  const lower = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k.toLowerCase().replace(/[\s-]/g, '_'), v]));
  // "review" also finds "Review Text" and "review_body"; an exact name first.
  const named = (key) => lower[key] ?? Object.entries(lower).find(([k]) => k.split('_').includes(key))?.[1];
  const pick = (keys) => keys.map(named).find((v) => typeof v === 'string' && v.trim());
  const title = pick(TITLE_KEYS);
  const body = pick(TEXT_KEYS);
  const date = DATE_KEYS.map((k) => lower[k]).find((v) => v && Number.isFinite(Date.parse(v)));
  const rating = Number(RATING_KEYS.map((k) => lower[k]).find((v) => v !== undefined && v !== ''));
  return { text: [title, body].filter(Boolean).join(': '), at: date ? new Date(date).toISOString() : null, rating: Number.isFinite(rating) ? rating : null };
}

/** CSV rows (quotes, commas and new lines in quotes) as arrays of strings. */
export function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell), rows.push(row), (row = []), (cell = '');
    } else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim()));
}

/**
 * Reports from what was pasted or dropped: a JSON array (of strings, or of objects with a text,
 * body, review… field), a CSV with a header naming such a column, or plain text (one report per
 * paragraph, or per line when there are no blank lines). [{ text, at, rating }].
 */
export function parseFeedback(input, { name = '' } = {}) {
  const raw = String(input ?? '').replace(/^﻿/, '').trim();
  if (!raw) return [];
  let recs = null;
  if (/\.json$/i.test(name) || /^[[{]/.test(raw)) {
    try {
      const j = JSON.parse(raw);
      const list = Array.isArray(j) ? j : (Object.values(j).find(Array.isArray) ?? [j]);
      recs = list.map(fromRecord);
    } catch {
      if (/\.json$/i.test(name)) throw err(400, "That file isn't JSON that can be read");
    }
  }
  if (!recs) {
    const head = raw.split('\n')[0].toLowerCase();
    const csvLike = /\.csv$/i.test(name) || (head.includes(',') && [...TEXT_KEYS, ...TITLE_KEYS].some((k) => new RegExp(`(^|,)\\s*"?([\\w ]+[ _])?${k}([ _][\\w ]+)?"?\\s*(,|$)`).test(head)));
    if (csvLike) {
      const [header, ...rows] = csvRows(raw);
      recs = rows.map((r) => fromRecord(Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? '']))));
      if (!recs.some((r) => r?.text)) throw err(400, `No column of the CSV holds the reports: name one ${TEXT_KEYS.slice(0, 6).join(', ')}…`);
    }
  }
  if (!recs) {
    const parts = /\n\s*\n/.test(raw) ? raw.split(/\n\s*\n/) : raw.split('\n');
    recs = parts.map((p) => ({ text: p.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '') }));
  }
  return recs
    .filter((r) => r?.text)
    .map((r) => ({ text: norm(r.text).slice(0, MAX_CHARS), at: r.at ?? null, rating: r.rating ?? null }))
    .filter((r) => r.text.length >= 8 && about(r.text).length >= 2);
}

/**
 * Reports that say much the same thing: [{ key, kind, title, items, count, sources, latest }], most
 * reported first. `title` is the shortest report, as a first wording.
 */
export function groupFeedback(items, { threshold = SAME } = {}) {
  const groups = [];
  for (const it of items) {
    const w = about(it.text);
    const g = groups.find((x) => x.words.some((y) => alikeReports(y, w, threshold)));
    if (g) g.items.push(it), g.words.push(w);
    else groups.push({ items: [it], words: [w] });
  }
  return groups
    .map(({ items: list }) => {
      const kinds = list.map((i) => kindOf(i.text));
      const kind = ['problem', 'idea', 'other'].sort((a, b) => kinds.filter((k) => k === b).length - kinds.filter((k) => k === a).length)[0];
      const sorted = [...list].sort((a, b) => String(b.at ?? b.addedAt).localeCompare(String(a.at ?? a.addedAt)));
      const title = [...list].map((i) => i.text).sort((a, b) => a.length - b.length)[0];
      return {
        key: hash(list[0].id ?? list[0].text), // the first report of it: stays as more come
        kind,
        title: title.length > 140 ? `${title.slice(0, 139)}…` : title,
        items: sorted,
        count: list.length,
        sources: [...new Set(list.map((i) => i.source).filter(Boolean))],
        latest: sorted[0]?.at ?? sorted[0]?.addedAt ?? null,
      };
    })
    .sort((a, b) => b.count - a.count || String(b.latest).localeCompare(String(a.latest)));
}

/** What the agent is asked when a group goes to the backlog. */
export function feedbackTask(g) {
  const quotes = g.items.slice(0, 5).map((i) => `"${i.text.slice(0, 200)}${i.text.length > 200 ? '…' : ''}"`);
  const ask =
    g.kind === 'problem'
      ? 'Find the cause, reproduce it with a test that fails, fix it, and keep the test.'
      : g.kind === 'idea'
        ? 'Work out what they need behind the request and plan the smallest change that meets it, then build it with tests. If it goes against the system design, stop and ask instead.'
        : 'Work out what they mean and what would answer it; if the answer is a change, plan it and build it with tests, else say what you found.';
  return `From user feedback (${plural(g.count, 'report')}${g.sources.length ? `, from ${g.sources.join(', ')}` : ''}): ${g.title} What they said: ${quotes.join(' ')}${g.count > 5 ? ` and ${g.count - 5} more` : ''}. ${ask}`;
}

/** GitHub issues as reports. */
export const issueItems = (issues) => issues.map((i) => ({ text: norm(`${i.title}${i.body ? `: ${i.body}` : ''}`).slice(0, MAX_CHARS), at: i.createdAt ?? null, url: i.url ?? null, ref: `#${i.number}` }));

export class Feedback {
  /**
   * `projects()` lists the projects; `queue(project, title)` hands a task to the backlog;
   * `issues(project, label)` the open GitHub issues with that label ([{ number, title, body, url, createdAt }]).
   */
  constructor({ store, config = {}, projects, queue = null, issues = null, onChange = () => {}, now = () => Date.now() }) {
    Object.assign(this, { store, config, projects, queue, issuesOf: issues, onChange, now });
  }

  get settings() {
    const s = { ...FEEDBACK_DEFAULTS, ...this.config.feedback };
    return { label: String(s.label || 'feedback'), minReports: Math.max(1, Number(s.minReports) || 2) };
  }

  get state() {
    return (this.store.data.feedback ??= { projects: {} });
  }

  project(ref) {
    const r = String(ref ?? '').trim().replace(/^@/, '').toLowerCase();
    const p = this.projects().find((x) => x.shortcut === r || x.key === ref || x.name.toLowerCase() === r);
    if (!p) throw err(404, `No project matches "${ref}"`);
    return p;
  }

  rec(p) {
    return (this.state.projects[p.key] ??= { items: [], dismissed: {}, queued: {} });
  }

  /** Add reports (from `parseFeedback` or `issueItems`); ones already here are skipped. { added, skipped } */
  addItems(ref, items, source) {
    const p = this.project(ref);
    const rec = this.rec(p);
    const have = new Set(rec.items.map((i) => i.id));
    const at = new Date(this.now()).toISOString();
    let added = 0;
    for (const it of items) {
      const id = hash(it.text.toLowerCase());
      if (have.has(id)) continue;
      have.add(id);
      rec.items.push({ id, text: it.text, at: it.at ?? null, rating: it.rating ?? null, source: String(source || 'pasted').slice(0, 60), url: it.url ?? null, ref: it.ref ?? null, addedAt: at });
      added++;
    }
    if (rec.items.length > MAX_ITEMS) rec.items = rec.items.slice(-MAX_ITEMS);
    this.store.save();
    this.onChange();
    return { added, skipped: items.length - added };
  }

  /** Paste or drop: text, CSV or JSON. */
  add(ref, { text = '', name = '', source = '' } = {}) {
    const items = parseFeedback(text, { name });
    if (!items.length) throw err(400, 'No reports found in that: one per paragraph or line, or a CSV or JSON export');
    return this.addItems(ref, items, source || (name ? name.replace(/\.[^.]+$/, '') : 'pasted'));
  }

  /** The project's open GitHub issues with the feedback label. */
  async fromGitHub(ref) {
    const p = this.project(ref);
    if (!this.issuesOf) throw err(409, 'GitHub is not available here');
    const label = this.settings.label;
    const issues = await this.issuesOf(p, label);
    const r = this.addItems(p.key, issueItems(issues), `GitHub issues (${label})`);
    this.rec(p).github = { at: new Date(this.now()).toISOString(), label, found: issues.length };
    this.store.save();
    return { ...r, found: issues.length, label };
  }

  /** Remove one report (it was not feedback, or should not be kept). */
  removeItem(ref, id) {
    const rec = this.rec(this.project(ref));
    rec.items = rec.items.filter((i) => i.id !== id);
    this.store.save();
    this.onChange();
    return this.view();
  }

  groupsOf(p) {
    const rec = this.rec(p);
    return groupFeedback(rec.items).map((g) => ({ ...g, queued: rec.queued[g.key] ?? null, dismissed: rec.dismissed[g.key] ?? null }));
  }

  /** Hand a group to an agent (through the backlog). */
  queueGroup(ref, key) {
    const p = this.project(ref);
    const g = this.groupsOf(p).find((x) => x.key === key);
    if (!g) throw err(404, 'No such group (more reports may have changed it: look again)');
    if (!this.queue) throw err(409, 'The backlog is not available');
    const added = this.queue(p, feedbackTask(g));
    this.rec(p).queued[key] = { at: new Date(this.now()).toISOString(), id: added?.id ?? null, count: g.count };
    this.store.save();
    this.onChange();
    return this.view();
  }

  /** Not now: off the proposals until more people report it. */
  dismiss(ref, key, dismissed = true) {
    const p = this.project(ref);
    const rec = this.rec(p);
    const g = this.groupsOf(p).find((x) => x.key === key);
    if (dismissed) rec.dismissed[key] = { at: new Date(this.now()).toISOString(), count: g?.count ?? 0 };
    else delete rec.dismissed[key];
    this.store.save();
    this.onChange();
    return this.view();
  }

  view() {
    const { minReports, label } = this.settings;
    return {
      label,
      minReports,
      projects: this.projects().map((p) => {
        const rec = this.state.projects[p.key];
        const groups = rec ? this.groupsOf(p) : [];
        // Set aside or handed over: back among the proposals once more people have said it since.
        const open = (g) => (!g.dismissed || g.count > g.dismissed.count) && (!g.queued || g.count > g.queued.count);
        const strip = (g) => ({ ...g, items: g.items.slice(0, 8), more: Math.max(0, g.items.length - 8) });
        return {
          key: p.key,
          name: p.name,
          shortcut: p.shortcut,
          reports: rec?.items.length ?? 0,
          github: rec?.github ?? null,
          proposed: groups.filter((g) => g.count >= minReports && open(g)).map(strip),
          handled: groups.filter((g) => g.count >= minReports && !open(g)).map(strip),
          once: groups.filter((g) => g.count < minReports).map(strip),
        };
      }),
    };
  }
}
