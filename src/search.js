// Search every agent's work: one box that finds a word or phrase in what each agent was asked and
// said and did (its sessions' transcripts), and in its record here (the task, brief, documents,
// pull requests, reviews, notes), for closed agents too. Nothing is sent anywhere and no model is
// called. A transcript is read once and kept as plain text; after that only what was added to it
// is read, so searching again is quick.
import fs from 'node:fs';
import { engineOf } from './engines/index.js';
import { describeTool, stripNoise, subagentTranscripts } from './tracker.js';

const MAX_TEXT = 4000; // of one message kept for search
const PER_AGENT = 5; // hits shown for each agent; the rest are counted
const MAX_AGENTS = 40;

/** What was typed, as lowercase terms: "quoted phrases" stay whole, the rest are words. All must match. */
export function termsOf(q) {
  const out = [];
  const s = String(q ?? '').toLowerCase();
  for (const m of s.matchAll(/"([^"]+)"|(\S+)/g)) {
    const t = (m[1] ?? m[2]).trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 12);
}

/** A part of `text` around the first term, at most about 240 characters, on one line. */
export function snippetOf(text, terms, { before = 80, after = 160 } = {}) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  const low = flat.toLowerCase();
  const found = terms.map((t) => low.indexOf(t)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  const from = Math.max(0, at - before);
  const to = Math.min(flat.length, at + after);
  return `${from > 0 ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`;
}

const cap = (s) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s);

/** The entries of Claude Code transcript lines: { at, who: 'you'|'agent'|'action', text }. */
export function conversationEntries(lines) {
  const out = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if ((rec.type !== 'user' && rec.type !== 'assistant') || rec.isMeta || rec.isCompactSummary) continue;
    const content = rec.message?.content;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    for (const b of blocks) {
      if (b.type === 'text' && b.text) {
        const t = stripNoise(b.text);
        if (t) out.push({ at: rec.timestamp ?? null, who: rec.type === 'user' ? 'you' : 'agent', text: cap(t) });
      } else if (b.type === 'tool_use' && rec.type === 'assistant') {
        const d = describeTool(b.name ?? '', b.input ?? {});
        if (d) out.push({ at: rec.timestamp ?? null, who: 'action', text: cap(d) });
      }
    }
  }
  return out;
}

/** Another engine's digest ("[user] …", "[agent] …", "[action] …" lines) as entries, without times. */
export function digestEntries(digest) {
  const who = { user: 'you', agent: 'agent', action: 'action' };
  const out = [];
  for (const line of String(digest ?? '').split('\n')) {
    const m = line.match(/^\[(user|agent|action)\]\s*(.*)$/);
    if (m && m[2].trim()) out.push({ at: null, who: who[m[1]], text: cap(m[2].trim()) });
    else if (line.trim() && out.length) out[out.length - 1].text = cap(`${out[out.length - 1].text}\n${line}`);
  }
  return out;
}

// What a part of an agent's record is called in a result; what is left out (ids, paths, times,
// states) is not worth finding.
const LABELS = {
  name: 'Name',
  intent: 'Task',
  notes: 'Notes',
  brief: 'Brief',
  docs: 'Document',
  insights: 'Insights',
  prs: 'Pull request',
  aiReview: 'Review of the work',
  preReview: 'Review before the pull request',
  planReview: 'Plan review',
  acceptance: 'Acceptance',
  answers: 'Answers',
  explanation: 'Explanation',
  backlogItem: 'Backlog item',
  error: 'Error',
  branch: 'Branch',
};
const BRIEF = { problem: 'problem', solution: 'solution', checks: 'checks', results: 'results', risks: 'risks', options: 'options', references: 'references' };
const SKIP_KEY = /^(id|sessionId|hash|key|by|trigger|status|state|source|repo|number|isDraft|diagram|diagramNotes|missing|pending)$|At$/;

/** The text in an agent's record: [{ label, text }], one for each piece of text worth finding. */
export function recordEntries(agent) {
  const out = [];
  const walk = (v, label, key) => {
    if (v == null || (key && SKIP_KEY.test(key))) return;
    if (typeof v === 'string') {
      const t = v.trim();
      if (t.length >= 3) out.push({ label, text: cap(t) });
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, label, null));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, label, k);
  };
  for (const [key, label] of Object.entries(LABELS)) {
    const v = agent?.[key];
    if (key === 'brief' && v && typeof v === 'object') {
      for (const [k, part] of Object.entries(BRIEF)) walk(v[k], `Brief: ${part}`, null);
    } else if (key === 'docs' && v && typeof v === 'object') {
      for (const [k, d] of Object.entries(v)) walk(d?.markdown, `Document: ${k}`, null);
    } else if (key === 'prs' && v && typeof v === 'object') {
      for (const p of Object.values(v)) if (p?.title || p?.url) out.push({ label, text: `${p.title ?? ''} ${p.url ?? ''}`.trim() });
    } else if (key === 'insights') walk(v?.markdown, label, null);
    else walk(v, label, null);
  }
  return out;
}

/** Whether every term is in the text (lowercased already). */
const hasAll = (low, terms) => terms.every((t) => low.includes(t));

export class Search {
  /** `agents()`: every agent's record, closed ones too. */
  constructor({ agents, read = fs }) {
    this.agents = agents;
    this.read = read;
    this.files = new Map(); // file -> { size, mtimeMs, offset, rest, entries }
  }

  /** The files of an agent's sessions: [{ session, file, claude }], its subagents' transcripts too. */
  filesOf(agent) {
    const engine = (() => {
      try {
        return engineOf(agent.engine ?? 'claude');
      } catch {
        return null;
      }
    })();
    if (!engine?.sessionFile || !agent.workdir) return [];
    const claude = (agent.engine ?? 'claude') === 'claude';
    return (agent.sessions ?? []).flatMap((s) => {
      const main = { session: s.id, file: engine.sessionFile(agent.workdir, s.id), claude, digest: engine.digest };
      return claude ? [main, ...subagentTranscripts(agent.workdir, s.id).map((file) => ({ session: s.id, file, claude, sub: true }))] : [main];
    });
  }

  /** The entries of one session file, from the cache; only what was added since is read. */
  entriesOf({ file, claude, digest }) {
    let st;
    try {
      st = this.read.statSync(file);
    } catch {
      this.files.delete(file);
      return [];
    }
    let c = this.files.get(file);
    if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.entries;
    if (!claude) {
      const entries = digestEntries(digest?.(file, { maxChars: 2_000_000 })?.digest).map((e) => ({ ...e, low: e.text.toLowerCase() }));
      this.files.set(file, { size: st.size, mtimeMs: st.mtimeMs, entries });
      return entries;
    }
    // A transcript only grows; one that shrank was rewritten and is read again.
    if (!c || st.size < c.offset) c = { offset: 0, rest: '', entries: [] };
    const fd = this.read.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(st.size - c.offset);
      const n = buf.length ? this.read.readSync(fd, buf, 0, buf.length, c.offset) : 0;
      const text = c.rest + buf.subarray(0, n).toString('utf8');
      const end = text.lastIndexOf('\n') + 1;
      const added = conversationEntries(text.slice(0, end).split('\n')).map((e) => ({ ...e, low: e.text.toLowerCase() }));
      c = { offset: c.offset + n, rest: text.slice(end), entries: c.entries.concat(added), size: st.size, mtimeMs: st.mtimeMs };
    } finally {
      this.read.closeSync(fd);
    }
    this.files.set(file, c);
    return c.entries;
  }

  /** Read every transcript once, a file at a time, so the first search is quick. */
  async warm() {
    for (const a of this.agents()) {
      for (const f of this.filesOf(a)) {
        this.entriesOf(f);
        await new Promise((r) => setImmediate(r));
      }
    }
  }

  /**
   * The agents whose work has every term, newest first: [{ id, name, project, closed, total,
   * hits: [{ where: 'record'|'conversation', label, who, at, session, snippet }] }]. `agent` keeps
   * to one agent; `project` to one project.
   */
  query(q, { agent = null, project = null, limit = MAX_AGENTS, perAgent = PER_AGENT } = {}) {
    const terms = termsOf(q);
    if (!terms.length || terms.every((t) => t.length < 2)) return { q: String(q ?? ''), terms, agents: [], total: 0, read: 0 };
    const started = Date.now();
    const out = [];
    let read = 0;
    for (const a of this.agents()) {
      if (agent && a.id !== agent) continue;
      if (project && a.project !== project) continue;
      const hits = [];
      for (const e of recordEntries(a)) {
        if (hasAll(e.text.toLowerCase(), terms)) hits.push({ where: 'record', label: e.label, who: null, at: null, session: null, snippet: snippetOf(e.text, terms) });
      }
      const said = [];
      for (const f of this.filesOf(a)) {
        const entries = this.entriesOf(f);
        read += entries.length;
        for (const e of entries) if (hasAll(e.low, terms)) said.push({ e, f });
      }
      said.sort((x, y) => String(y.e.at ?? '').localeCompare(String(x.e.at ?? '')));
      for (const { e, f } of said) {
        hits.push({ where: 'conversation', label: { you: 'Asked', agent: f.sub ? 'A subagent said' : 'Said', action: 'Did' }[e.who], who: e.who, at: e.at, session: f.session, snippet: snippetOf(e.text, terms) });
      }
      if (!hits.length) continue;
      const newest = said[0]?.e.at ?? a.updatedAt ?? a.createdAt ?? '';
      out.push({ id: a.id, name: a.name, project: a.project ?? null, closed: Boolean(a.closedAt), status: a.status ?? null, newest, total: hits.length, hits: hits.slice(0, perAgent) });
    }
    out.sort((x, y) => String(y.newest).localeCompare(String(x.newest)));
    return { q: String(q), terms, agents: out.slice(0, limit), more: Math.max(0, out.length - limit), total: out.reduce((n, a) => n + a.total, 0), read, ms: Date.now() - started };
  }
}
