// Shared memory per repository: what agents learned working in it (how to build and test,
// gotchas, where things are), so the next agent there starts with it instead of finding it out
// again. One Markdown file per repo under ~/.agentmanager/memory, read by every agent in that
// repo, added to with `agentmgr learn "<one line>"`, and editable by people in the UI.
//
// It is capped (config "memoryMaxKb", default 16) because every agent in the repo reads all of it
// when it starts. When a learning doesn't fit, nothing is refused: the oldest learnings move to an
// archive file next to it (<repo>.archive.md) until it is down to three quarters of the cap, and
// a tidy runs in the background: an AI pass that merges duplicates and drops what is out of date,
// keeping every line it removes in the archive. People can tidy it any time (Tidy, or
// `agentmgr memory <agent> --tidy`).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from './config.js';
import { NO_REPO, projectOf } from './manager.js';
import { parseJsonReply } from './brief.js';

export const memoryText = (key) => {
  try {
    return fs.readFileSync(memoryFile(key), 'utf8');
  } catch {
    return '';
  }
};

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'agentmgr.js');
export const MAX_BYTES = 16_000;
/** The cap from config.json "memoryMaxKb" (4 to 128 KB), else 16 KB. */
export const maxBytes = (config = {}) => {
  const kb = Number(config.memoryMaxKb);
  return Number.isFinite(kb) && kb > 0 ? Math.round(Math.min(128, Math.max(4, kb)) * 1000) : MAX_BYTES;
};
export const archiveFile = (key) => memoryFile(key).replace(/\.md$/, '.archive.md');
const ARCHIVE_MAX = 400_000;
const isEntry = (l) => l.startsWith('- ');

/** Adds lines to a repo's memory archive under a dated heading, keeping the archive under 400 KB (newest kept). */
export function archive(key, lines, why) {
  if (!lines.length) return 0;
  const file = archiveFile(key);
  const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '# Learnings moved out of the repo memory\n\nAgents no longer get these when they start. Copy any back that still matter.\n';
  let next = `${cur.replace(/\n*$/, '\n')}\n## ${new Date().toISOString().slice(0, 16).replace('T', ' ')}: ${why}\n${lines.join('\n')}\n`;
  if (Buffer.byteLength(next) > ARCHIVE_MAX) {
    const head = next.slice(0, next.indexOf('\n## ') + 1);
    let body = next.slice(head.length);
    while (Buffer.byteLength(head + body) > ARCHIVE_MAX && body.indexOf('\n## ', 1) > 0) body = body.slice(body.indexOf('\n## ', 1) + 1);
    next = head + body;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  return lines.length;
}

/** The prompt for a tidy: the learnings, numbered, and what to give back. */
export function tidyPrompt(lines, { budget }) {
  return [
    'You tidy the shared memory of a software repository: short learnings that AI coding agents recorded while working in it, which every new agent in the repo reads when it starts.',
    `Give back a shorter list that keeps everything still useful: merge lines that say the same thing (keep the most specific wording, and the newest date and author in the brackets), drop lines that a later line contradicts or makes out of date, and drop lines that are about one task rather than the repo. Never invent facts or add new ones. Keep each line under 400 characters, in the same "text (who, date)" form. Aim for under ${Math.round(budget / 1000)} KB in all.`,
    `<learnings>\n${lines.map((l, i) => `${i + 1}. ${l.replace(/^- /, '')}`).join('\n')}\n</learnings>`,
    'Reply with JSON only: {"lines": ["<learning (who, date)>", ...]}',
  ].join('\n\n');
}
const err = (status, message) => Object.assign(new Error(message), { status });

/** The repo an agent works in, ignoring where it is listed (moved or custom project). */
export const memoryKey = (agent) => {
  const key = projectOf({ ...agent, projectMove: null, project: null }).key;
  if (!key.startsWith('dir:')) return key;
  // The same folder by any path (macOS /var is /private/var) is one repo.
  try {
    return `dir:${fs.realpathSync(key.slice(4))}`;
  } catch {
    return key;
  }
};
export const memoryFile = (key) => path.join(paths.home, 'memory', `${String(key).replace(/[^\w.-]+/g, '_').slice(0, 120)}.md`);

/** Agent Manager's command, as an agent can run it. */
export const agentCli = () => `node ${BIN}`;
export const learnCommand = (bin = `node ${BIN}`) => `${bin} learn`;

/** What earlier agents learned here (inlined, so no file access is needed), and how to add to it. */
export function memoryPrompt(text, bin = `node ${BIN}`) {
  const known = String(text ?? '').trim();
  return [
    known
      ? `What earlier agents learned working in this repository (shared memory; trust it, but check anything that looks out of date):\n${known}`
      : 'There is a shared memory for this repository, empty so far.',
    `When you learn something non-obvious that would save the next agent in this repo real time (how to build or run the tests, a gotcha, where something lives, a convention that isn't written down), and it isn't already above or in CLAUDE.md or the README, record it as one short line: ${learnCommand(bin)} "<the learning>". ` +
      'Record facts about the repo, not about your task; never secrets, tokens or personal data.',
  ].join('\n\n');
}

/** One line, trimmed, without Markdown that could break the list. */
export function cleanLearning(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').replace(/^[-*#>\s]+/, '').trim();
  if (!t) throw err(400, 'Nothing to learn: give one line of text');
  if (t.length > 400) throw err(400, 'Keep a learning to one short line (400 characters at most)');
  return t;
}

export class Memory {
  constructor({ manager, config = {}, oneShot = null, log = (m) => console.log(m) }) {
    this.manager = manager;
    this.config = config;
    // The AI pass for a tidy: prompt -> reply text (the daemon's writer engine by default).
    this.oneShot = oneShot ?? ((prompt) => manager.oneShot(null, prompt, { ...manager.writerFor({}), timeoutMs: 180_000 }));
    this.log = log;
    this.tidying = new Map(); // key -> the tidy running for it
    this.lastAutoTidy = new Map(); // key -> when a tidy last ran by itself
  }

  get max() {
    return maxBytes(this.config);
  }

  get enabled() {
    return this.config.memory !== false;
  }

  agentKey(ref) {
    const agent = this.manager.mustGet(ref);
    if (NO_REPO.has(agent.kind)) throw err(400, 'This agent has no repository');
    return { agent, key: memoryKey(agent) };
  }

  read(ref) {
    const { key } = this.agentKey(ref);
    const file = memoryFile(key);
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const arch = archiveFile(key);
    const archived = fs.existsSync(arch) ? fs.readFileSync(arch, 'utf8').split('\n').filter(isEntry).length : 0;
    return { key, file, text, entries: text.split('\n').filter(isEntry).length, bytes: Buffer.byteLength(text), max: this.max, archived, archiveFile: arch, tidying: this.tidying.has(key) };
  }

  write(ref, text) {
    const { key } = this.agentKey(ref);
    text = String(text ?? '');
    if (Buffer.byteLength(text) > this.max) throw err(413, `Keep the memory under ${this.max / 1000} KB (or tidy it); every agent in the repo reads it. "memoryMaxKb" in config.json sets the cap`);
    const file = memoryFile(key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!text.trim()) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
    return this.read(ref);
  }

  /** Append one learning from an agent (or a person), skipping one already there. */
  learn(ref, text, { by } = {}) {
    const { agent, key } = this.agentKey(ref);
    const line = cleanLearning(text);
    const file = memoryFile(key);
    const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : `# What agents learned in ${projectOf(agent).full ?? projectOf(agent).name}\n\n`;
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (cur.split('\n').some((l) => l.startsWith('- ') && norm(l.replace(/ \([^)]*\)$/, '')).includes(norm(line)))) return { ...this.read(ref), added: false };
    const entry = `- ${line} (${by ?? agent.name}, ${new Date().toISOString().slice(0, 10)})\n`;
    let next = cur.endsWith('\n') ? cur + entry : `${cur}\n${entry}`;
    let moved = 0;
    if (Buffer.byteLength(next) > this.max) {
      // Full: the oldest learnings go to the archive until it is at three quarters of the cap, and a tidy follows.
      const lines = next.split('\n');
      const out = [];
      while (Buffer.byteLength(lines.join('\n')) > this.max * 0.75) {
        const i = lines.findIndex(isEntry);
        if (i < 0 || lines[i] === entry.trimEnd()) break;
        out.push(lines.splice(i, 1)[0]);
      }
      moved = archive(key, out, `the memory was full; the oldest moved here`);
      next = lines.join('\n');
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next);
    if (moved) this.autoTidy(ref, key); // after the write: the tidy starts from what is in the file now
    return { ...this.read(ref), added: true, archived: moved };
  }

  /** A tidy by itself after the memory filled up: at most one per repo every ten minutes, never in the way. */
  autoTidy(ref, key) {
    if (this.config.memoryTidy === false || this.tidying.has(key) || Date.now() - (this.lastAutoTidy.get(key) ?? 0) < 600_000) return;
    this.lastAutoTidy.set(key, Date.now());
    this.tidy(ref).catch((e) => this.log(`[agentmgr] memory tidy for ${key} failed: ${e.message}`));
  }

  /**
   * Tidy a repo's memory with an AI pass: duplicates merged, what is out of date dropped. The result
   * is checked (only shorter, one line each, nothing longer than 400 characters) and every removed line
   * goes to the archive. Learnings added while it ran are kept. Returns read() with before/after.
   */
  async tidy(ref) {
    const { key } = this.agentKey(ref);
    if (this.tidying.has(key)) return this.tidying.get(key);
    const run = (async () => {
      const file = memoryFile(key);
      const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      const lines = before.split('\n').filter(isEntry);
      if (lines.length < 2) return { ...this.read(ref), tidying: false, removed: 0, before: lines.length, after: lines.length };
      const reply = parseJsonReply(await this.oneShot(tidyPrompt(lines, { budget: this.max * 0.6 })));
      const kept = (Array.isArray(reply?.lines) ? reply.lines : [])
        .map((l) => String(l ?? '').replace(/\s+/g, ' ').replace(/^[-*\d.)\s]+/, '').trim())
        .filter((l) => l && l.length <= 400);
      if (!kept.length || kept.length > lines.length) throw err(502, 'The tidy gave back nothing usable; the memory is unchanged');
      const norm = (l) => l.replace(/^- /, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const keptSet = new Set(kept.map(norm));
      // Lines added while the AI pass ran stay, after the tidied ones.
      const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : before;
      const added = now.split('\n').filter((l) => isEntry(l) && !lines.includes(l));
      const head = before.split('\n').filter((l) => l && !isEntry(l)).join('\n') || '# What agents learned here';
      const text = `${head}\n\n${[...kept.map((l) => `- ${l}`), ...added].join('\n')}\n`;
      if (Buffer.byteLength(text) > this.max) throw err(502, 'The tidy came back longer than the cap; the memory is unchanged');
      archive(key, lines.filter((l) => !keptSet.has(norm(l))), 'tidied: merged or out of date');
      fs.writeFileSync(file, text);
      return { ...this.read(ref), tidying: false, removed: lines.length - kept.length, before: lines.length, after: kept.length + added.length };
    })();
    this.tidying.set(key, run);
    try {
      return await run;
    } finally {
      this.tidying.delete(key);
    }
  }
}
