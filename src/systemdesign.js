// The system design: each project's design, written by the person (agents follow it, they don't
// write it). A Markdown page with Goals, Parts, Constraints and Decisions; each part may say where
// its code lives and what it may and may not use, which the drift check (drift.js) holds the
// agents' changes to. Every agent of the project is given it. AI is a sparring partner here, not
// the author: Critique points out risks, alternatives not considered, open questions and
// contradictions. When the design changes, the change is turned into proposed work (one item per
// thing to make the code match), which the person adds to the backlog in one go.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';

const KEEP_VERSIONS = 30;
const PROMPT_CHARS = 6000;
const err = (status, message) => Object.assign(new Error(message), { status });

export const TEMPLATE = (name) => `# ${name}: system design

## Goals
- What this system is for, and for whom.

## Parts
- **web**: what the person sees. Code: src/web/**. Uses: api. Never uses: db.
- **api**: the rules. Code: src/api/**. Uses: db.
- **db**: storage. Code: src/db/**.

## Constraints
- What must stay true (performance, security, cost, compatibility).

## Decisions
- A decision, and why (what was given up for it).
`;

const listOf = (s) => String(s ?? '').split(/[,;]/).map((x) => x.trim().replace(/\.$/, '')).filter(Boolean);

/** The parts named under ## Parts: { name, about, code: [globs], uses: [names], never: [names] }. */
export function parseParts(markdown) {
  const block = /^##\s*Parts\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(String(markdown ?? ''))?.[1] ?? '';
  const parts = [];
  for (const line of block.split('\n')) {
    const m = /^\s*[-*]\s+\*\*([^*]+)\*\*\s*:?\s*(.*)$/.exec(line);
    if (!m) continue;
    const rest = m[2];
    const field = (label) => new RegExp(`${label === 'Uses' ? '(?<!never\\s)' : ''}\\b${label}\\s*:\\s*([^.]*(?:\\.[^\\s][^.]*)*)`, 'i').exec(rest)?.[1];
    parts.push({
      name: m[1].trim(),
      about: rest.split(/\b(?:Code|Uses|Never uses)\s*:/i)[0].trim().replace(/\.$/, ''),
      code: listOf(field('Code')).flatMap((x) => x.split(/\s+/)).filter(Boolean),
      uses: listOf(field('Uses')).map((x) => x.toLowerCase()),
      never: listOf(field('Never uses')).map((x) => x.toLowerCase()),
    });
  }
  return parts;
}

/** What changed between two versions: the lines added or changed, with the section each is in. */
export function designChanges(before, after) {
  const section = (text) => {
    const out = [];
    let head = '';
    for (const l of String(text ?? '').split('\n')) {
      const h = /^##\s+(.+)$/.exec(l);
      if (h) head = h[1].trim();
      else if (l.trim() && !/^#\s/.test(l)) out.push({ section: head, line: l.trim() });
    }
    return out;
  };
  const old = new Set(section(before).map((x) => `${x.section}|${x.line}`));
  return section(after).filter((x) => !old.has(`${x.section}|${x.line}`));
}

/** The work a change asks for, without a model: one item per line added to the parts, constraints and decisions. */
export function plainProposals(changes, name) {
  return changes
    .filter((c) => /^(parts|constraints|decisions)$/i.test(c.section) && /^[-*]\s+/.test(c.line))
    .map((c) => {
      const text = c.line.replace(/^[-*]\s+/, '').replace(/\*\*/g, '');
      return { title: `${c.section}: ${text}`.slice(0, 120), intent: `The system design of ${name} changed (${c.section}): "${text}". Make the code match it: find what doesn't yet, change it, test it, and open a pull request. If the code already matches, say so and change nothing.` };
    });
}

export const critiquePrompt = (name, markdown) =>
  `You are a sparring partner for the person who designs the system "${name}". They think; you challenge. Do not rewrite the design.\n` +
  'Read it and answer in Markdown with exactly these sections, each a short bulleted list (at most 5 points, each one or two sentences, specific to this design, the most important first):\n' +
  '## Risks\n## Alternatives not considered\n## Open questions\n## Contradictions\n' +
  'Write "- None." in a section with nothing worth saying. No preamble.\n\n' +
  `The design:\n\n${String(markdown).slice(0, 20_000)}`;

export const proposalPrompt = (name, changes, markdown) =>
  `The person changed the system design of "${name}". Turn the change into the work that makes the code match it: one item per piece of work an agent can do and open a pull request for. ` +
  'Answer with JSON only: {"items":[{"title":"<at most 80 characters>","intent":"<what the agent should do, 1 to 4 sentences, naming the part and the design line it serves>"}]} (at most 8 items; none for a change that needs no code, like rewording).\n\n' +
  `What changed (section | line):\n${changes.map((c) => `${c.section} | ${c.line}`).join('\n').slice(0, 6000)}\n\nThe whole design now:\n${String(markdown).slice(0, 12_000)}`;

/** For each agent of the project: the design to follow. */
export const designPrompt = (name, markdown) =>
  `The person's system design for ${name} is below: follow it (its parts, what each may and may not use, its constraints and decisions). If your task can't be done without going against it, don't: say so in your brief, with what you would change in the design and why, and do the rest.\n\n<system-design>\n${String(markdown).slice(0, PROMPT_CHARS)}${String(markdown).length > PROMPT_CHARS ? '\n…' : ''}\n</system-design>`;

export class SystemDesigns {
  constructor({ dir = path.join(paths.home, 'systems'), ask = null, log = () => {} } = {}) {
    this.dir = dir;
    this.ask = ask; // (prompt) → text, a tool-less model call; null: without a model
    this.log = log;
    this.cache = new Map();
  }

  folder(key) {
    return path.join(this.dir, crypto.createHash('sha1').update(String(key)).digest('hex').slice(0, 16));
  }

  read(key) {
    if (this.cache.has(key)) return this.cache.get(key);
    let doc = null;
    try {
      doc = JSON.parse(fs.readFileSync(path.join(this.folder(key), 'design.json'), 'utf8'));
    } catch {}
    this.cache.set(key, doc);
    return doc;
  }

  write(key, doc) {
    fs.mkdirSync(this.folder(key), { recursive: true });
    fs.writeFileSync(path.join(this.folder(key), 'design.json'), JSON.stringify(doc, null, 1));
    fs.writeFileSync(path.join(this.folder(key), 'SYSTEM.md'), doc.markdown);
    this.cache.set(key, doc);
  }

  /** The project's design: its text, parts, the last critique and the work proposed from the last change. */
  view(key, name) {
    const d = this.read(key);
    if (!d) return { key, name, markdown: null, template: TEMPLATE(name), parts: [], versions: 0 };
    return { key, name, markdown: d.markdown, parts: parseParts(d.markdown), updatedAt: d.updatedAt, versions: d.versions.length, critique: d.critique ?? null, proposal: d.proposal ?? null, thinkingMs: d.thinkingMs ?? 0 };
  }

  /** The person saves it: a new version, and the work the change asks for, proposed. */
  async save(key, name, markdown, { thinkingMs = 0 } = {}) {
    const text = String(markdown ?? '').replace(/\r\n/g, '\n');
    if (!text.trim()) throw err(400, 'The design is empty');
    if (text.length > 100_000) throw err(400, 'The design is too long (100,000 characters at most)');
    const d = this.read(key) ?? { markdown: '', versions: [], createdAt: new Date().toISOString() };
    if (d.markdown === text) return this.view(key, name);
    const changes = designChanges(d.markdown, text);
    d.versions = [...d.versions, { at: new Date().toISOString(), markdown: d.markdown }].filter((v) => v.markdown).slice(-KEEP_VERSIONS);
    Object.assign(d, { markdown: text, updatedAt: new Date().toISOString(), thinkingMs: (d.thinkingMs ?? 0) + Math.max(0, Math.min(Number(thinkingMs) || 0, 4 * 3_600_000)) });
    d.proposal = changes.length && d.versions.length ? { at: d.updatedAt, changes: changes.slice(0, 40), items: plainProposals(changes, name), by: 'rules', pending: Boolean(this.ask) } : null;
    this.write(key, d);
    if (d.proposal && this.ask) this.propose(key, name, changes, text, d.updatedAt).catch((e) => this.log(`design: proposing work failed: ${e.message}`));
    return this.view(key, name);
  }

  async propose(key, name, changes, markdown, at) {
    const raw = await this.ask(proposalPrompt(name, changes, markdown));
    const json = JSON.parse(/\{[\s\S]*\}/.exec(raw)?.[0] ?? '{}');
    const items = (json.items ?? []).filter((i) => i?.title && i?.intent).slice(0, 8).map((i) => ({ title: String(i.title).slice(0, 120), intent: String(i.intent).slice(0, 2000) }));
    const d = this.read(key);
    if (!d?.proposal || d.proposal.at !== at) return;
    d.proposal = { ...d.proposal, items: items.length ? items : d.proposal.items, by: items.length ? 'ai' : 'rules', pending: false };
    this.write(key, d);
  }

  /** The person's answer to the proposal: the items picked go to the backlog (by the caller); it is cleared. */
  takeProposal(key, picks) {
    const d = this.read(key);
    if (!d?.proposal) throw err(409, 'Nothing proposed');
    const chosen = (Array.isArray(picks) ? picks : []).map(Number).filter((i) => d.proposal.items[i]).map((i) => d.proposal.items[i]);
    d.proposal = null;
    this.write(key, d);
    return chosen;
  }

  async critique(key, name) {
    const d = this.read(key);
    if (!d?.markdown) throw err(409, 'Write the design first');
    if (!this.ask) throw err(501, 'Critique needs a model (the AI judge or Explain engine)');
    const text = await this.ask(critiquePrompt(name, d.markdown));
    d.critique = { at: new Date().toISOString(), markdown: String(text).trim().slice(0, 20_000), version: d.updatedAt };
    this.write(key, d);
    return d.critique;
  }

  versions(key) {
    return (this.read(key)?.versions ?? []).map((v, i) => ({ i, at: v.at, chars: v.markdown.length })).reverse();
  }

  version(key, i) {
    const v = this.read(key)?.versions?.[Number(i)];
    if (!v) throw err(404, 'No such version');
    return v;
  }
}
