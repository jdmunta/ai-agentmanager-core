// An agent's conversation as messages instead of terminal text: what it was asked, what it said, the
// questions and plans it put to you, and its steps (files read and edited, commands run) one line
// each. Read from the session's own transcript; no model is called and nothing is sent anywhere.
// A transcript can be hundreds of megabytes, so it is read from the end, a page at a time: a place
// in it is "<session>:<byte>", always the start of a line.
import fs from 'node:fs/promises';
import { said } from './corrections.js';
import { engineOf } from './engines/index.js';
import { digestEntries } from './search.js';
import { describeTool } from './tracker.js';

const MAX_TEXT = 60_000; // characters of one message
const MAX_DETAIL = 2000; // of a command, or of what a failed step printed
export const PAGE = { chunk: 1024 * 1024, max: 12 * 1024 * 1024, messages: 20 };
const MAX_LIVE = 6 * 1024 * 1024; // what is read again while it is watched; past it, from the end anew

const cap = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
const base = (f) => String(f ?? '').split(/[\\/]/).pop();

/** A message as the person wrote it: a command as typed, without the wrappers and notes around it. */
function words(text) {
  const s = String(text ?? '');
  const command = /<command-name>([\s\S]*?)<\/command-name>/.exec(s);
  if (command) return `${command[1].trim()} ${/<command-args>([\s\S]*?)<\/command-args>/.exec(s)?.[1] ?? ''}`.trim();
  return s
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<(command-[\w-]+|local-command-[\w-]+)>[\s\S]*?<\/\1>/g, '')
    .replace(/<\/?pasted_content\b[^>]*>/g, '')
    .trim();
}

const blocksOf = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content.filter(Boolean) : []);
const textOf = (content) =>
  blocksOf(content)
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('\n');

/** One tool call as a step: { kind: read|edit|run|agent|other, text, file?, detail? }. */
export function stepOf(name, input = {}) {
  const file = input.file_path ?? input.notebook_path ?? null;
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) return { kind: 'edit', text: `Edited ${base(file)}`, file };
  if (name === 'Read') return { kind: 'read', text: `Read ${base(file)}`, file };
  if (name === 'Grep' || name === 'Glob') return { kind: 'read', text: `Searched for ${cap(String(input.pattern ?? ''), 120)}` };
  if (name === 'Bash') return { kind: 'run', text: cap(String(input.description || input.command || 'Ran a command').split('\n')[0], 160), detail: cap(String(input.command ?? ''), MAX_DETAIL) };
  if (name === 'Agent' || name === 'Task') return { kind: 'agent', text: `Gave a subagent: ${cap(String(input.description || input.prompt || ''), 160)}` };
  const d = describeTool(name, input) ?? `used ${name}`;
  return { kind: 'other', text: cap(d[0].toUpperCase() + d.slice(1), 400) };
}

/**
 * Transcript lines as the conversation's items, oldest first. Each has `id` and `at`, and `k`:
 *   you    what you wrote (images: how many came with it)
 *   app    what Agent Manager sent it for you (`fromApp(text)` says which)
 *   agent  what it said, Markdown
 *   ask    questions it put to you: questions [{ question, options }], answer
 *   plan   a plan it proposed, Markdown; approved: true | false | null
 *   step   something it did: kind, text, file, detail; failed, out (what a failed one printed)
 *   note   a line between: interrupted, or the earlier part summarized
 */
export function itemsOf(lines, { fromApp = () => false } = {}) {
  const out = [];
  const calls = new Map(); // tool call id -> its item
  const person = (rec, id, text, images = 0) => {
    const t = words(text);
    if (!t && !images) return;
    if (/^\[Request interrupted by user/.test(t)) return out.push({ k: 'note', id, at: rec.timestamp ?? null, text: 'Interrupted' });
    // A finished background task, told to the agent by its own program: not something anyone said.
    if (/^<task-notification/.test(t)) return;
    out.push({ k: fromApp(t) ? 'app' : 'you', id, at: rec.timestamp ?? null, text: cap(t, MAX_TEXT), ...(images ? { images } : {}) });
  };
  const byPerson = (origin) => !origin?.kind || origin.kind === 'human';
  lines.forEach((line, n) => {
    // Most of a transcript is other bookkeeping, some of it large: not even parsed.
    if (!line || !/"type":\s*"(user|assistant|queued_command)"|"compact_boundary"/.test(line)) return;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      return;
    }
    if (!rec || rec.isSidechain) return;
    const id = String(rec.uuid ?? `${rec.timestamp ?? ''}-${n}-${line.length}`);
    const at = rec.timestamp ?? null;
    if (rec.type === 'system' && rec.subtype === 'compact_boundary') return out.push({ k: 'note', id, at, text: 'The conversation so far was summarized for the agent here' });
    // Sent while it worked: kept as a note of the program's, not as a message.
    if (rec.type === 'attachment' && rec.attachment?.type === 'queued_command') {
      const a = rec.attachment;
      if ((a.commandMode ?? 'prompt') === 'prompt' && byPerson(a.origin)) person(rec, id, textOf(a.prompt), blocksOf(a.prompt).filter((b) => b.type === 'image').length);
      return;
    }
    if (rec.type === 'user') {
      const blocks = blocksOf(rec.message?.content);
      for (const b of blocks) {
        if (b.type !== 'tool_result') continue;
        const item = calls.get(b.tool_use_id);
        if (!item) continue;
        const text = textOf(b.content).trim();
        if (item.k === 'ask') item.answer = b.is_error ? null : cap(text, 4000);
        else if (item.k === 'plan') item.approved = !b.is_error;
        else if (b.is_error) Object.assign(item, { failed: true, out: cap(text, MAX_DETAIL) });
      }
      if (rec.isMeta || rec.isCompactSummary || !byPerson(rec.origin) || blocks.some((b) => b.type === 'tool_result')) return;
      return person(rec, id, textOf(blocks), blocks.filter((b) => b.type === 'image').length);
    }
    if (rec.type !== 'assistant') return;
    blocksOf(rec.message?.content).forEach((b, i) => {
      if (b.type === 'text') {
        const t = words(b.text);
        if (t) out.push({ k: 'agent', id: `${id}-${i}`, at, text: cap(t, MAX_TEXT) });
      } else if (b.type === 'tool_use') {
        const input = b.input ?? {};
        const one = { id: String(b.id ?? `${id}-${i}`), at };
        const item =
          b.name === 'AskUserQuestion'
            ? { k: 'ask', ...one, questions: (Array.isArray(input.questions) ? input.questions : []).map((q) => ({ question: String(q?.question ?? ''), options: (Array.isArray(q?.options) ? q.options : []).map((o) => String(o?.label ?? o)) })), answer: null }
            : b.name === 'ExitPlanMode' && input.plan
              ? { k: 'plan', ...one, text: cap(String(input.plan), MAX_TEXT), approved: null }
              : { k: 'step', ...one, ...stepOf(String(b.name ?? ''), input) };
        calls.set(b.id, item);
        out.push(item);
      }
    });
  });
  return out;
}

/** Bytes [from, to) of a file. */
async function bytes(fh, from, to) {
  const buf = Buffer.alloc(to - from);
  let n = 0;
  while (n < buf.length) {
    const { bytesRead } = await fh.read(buf, n, buf.length - n, from + n);
    if (!bytesRead) break;
    n += bytesRead;
  }
  return buf.subarray(0, n);
}

const spoken = (items) => items.filter((i) => i.k !== 'step' && i.k !== 'note').length;

/**
 * The end of a transcript up to byte `end`: at least `messages` messages, unless its start or
 * `max` bytes come first. → { items, start (where the page begins), end }
 */
export async function pageBefore(file, end, { fromApp, chunk = PAGE.chunk, max = PAGE.max, messages = PAGE.messages } = {}) {
  const fh = await fs.open(file, 'r');
  try {
    let at = end;
    let buf = Buffer.alloc(0);
    for (;;) {
      const from = Math.max(0, at - chunk);
      buf = Buffer.concat([await bytes(fh, from, at), buf]);
      at = from;
      // Cut mid-line: from the next line on. A line longer than what was read: read more.
      const nl = at === 0 ? 0 : buf.indexOf(10) + 1;
      const whole = at === 0 || nl > 0;
      const items = whole ? itemsOf(buf.subarray(nl).toString('utf8').split('\n'), { fromApp }) : [];
      const full = buf.length >= max && whole && nl < buf.length;
      if (at === 0 || full || spoken(items) >= messages) return { items, start: at + nl, end };
      await new Promise((r) => setImmediate(r));
    }
  } finally {
    await fh.close();
  }
}

const sizeOf = async (file) => (await fs.stat(file).catch(() => null))?.size ?? null;

/**
 * An agent's conversation, a page of it:
 *   nothing   the end of it
 *   before    the page before that place ("Show earlier")
 *   from, seen  what is there from that place to the end now, to follow it live; `same: true` when
 *             nothing was added since `seen`, `reset: true` when it goes on elsewhere (a new session)
 * → { items, from, seen, before (where an earlier page ends, or null), engine, live }
 */
export async function conversation(agent, { before = null, from = null, seen = null, appSaid = [], page = {} } = {}) {
  const engine = engineOf(agent);
  const app = new Set(appSaid);
  const fromApp = (t) => app.has(said(t));
  const none = { items: [], from: null, seen: null, before: null, engine: engine.id };
  if (!agent.workdir || !engine.sessionFile) return none;
  const ids = [...new Set([...(agent.sessions ?? []).map((s) => s.id), agent.sessionId].filter(Boolean))];
  const fileOf = (id) => engine.sessionFile(agent.workdir, id);
  /** The newest session before index `i` that has a transcript: "<id>:<its size>", or null. */
  const endBefore = async (i) => {
    for (let n = i - 1; n >= 0; n--) {
      const size = await sizeOf(fileOf(ids[n]));
      if (size) return { id: ids[n], n, size };
    }
    return null;
  };
  const place = (s) => {
    const m = /^(.+):(\d+)$/.exec(String(s ?? ''));
    const n = m ? ids.indexOf(m[1]) : -1;
    if (n < 0) throw Object.assign(new Error('No such place in this conversation'), { status: 400 });
    return { id: m[1], n, size: Number(m[2]) };
  };
  const last = await endBefore(ids.length);
  if (!last) return none;

  // Other engines keep their own records: read whole, as the digest they give (without times).
  if (engine.id !== 'claude') {
    const now = `${last.id}:${last.size}`;
    if (before) return none;
    if (seen === now) return { same: true, seen };
    const items = digestEntries(engine.digest?.(fileOf(last.id), { maxChars: 400_000 })?.digest).map((e, i) => (e.who === 'action' ? { k: 'step', id: `d${i}`, at: null, kind: 'other', text: e.text } : { k: e.who === 'you' && fromApp(e.text) ? 'app' : e.who, id: `d${i}`, at: null, text: e.text }));
    return { ...none, items, from: `${last.id}:0`, seen: now };
  }

  const pageOf = async (p) => {
    const end = Math.min(p.size, (await sizeOf(fileOf(p.id))) ?? 0);
    const r = await pageBefore(fileOf(p.id), end, { fromApp, ...page });
    const older = r.start > 0 ? { id: p.id, size: r.start } : await endBefore(p.n);
    return { items: r.items, from: `${p.id}:${r.start}`, seen: `${p.id}:${end}`, before: older ? `${older.id}:${older.size}` : null, engine: engine.id };
  };
  if (before) return pageOf(place(before));
  if (!from) return pageOf(last);
  const now = `${last.id}:${last.size}`;
  if (seen === now) return { same: true, seen };
  const start = place(from);
  if (start.id !== last.id || start.size > last.size || last.size - start.size > (page.live ?? MAX_LIVE)) return { ...(await pageOf(last)), reset: true };
  const fh = await fs.open(fileOf(last.id), 'r');
  try {
    const text = (await bytes(fh, start.size, last.size)).toString('utf8');
    return { items: itemsOf(text.split('\n'), { fromApp }), from, seen: now, engine: engine.id };
  } finally {
    await fh.close();
  }
}
