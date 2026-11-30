// Corrections you repeat: what you tell agents after their request ("don't use axios, use fetch",
// "always run the linter first") is read from their sessions; when you have told two or more agents
// of a repository much the same thing, it is proposed as a lesson in its Standards (standards.js),
// in your own words, for you to accept, reword or dismiss. Once accepted, every later agent there is
// given it and the scorecard checks it, so you stop saying it. Read from the transcripts on this
// computer; no model is called and nothing is sent anywhere.
import crypto from 'node:crypto';
import { alike, words } from './repeats.js';

export const MIN_AGENTS = 2; // agents told much the same thing before it is proposed
const MAX_CHARS = 400; // longer messages are new work, not a correction
const ALIKE = 0.5;

// How a correction reads: a don't, a never or always, an instead, a stop, a prefer.
const CUE = /\b(don'?t|do not|never|always|instead|rather than|stop\b|avoid|prefer|shouldn'?t|should not|must not|mustn'?t|no need to|not supposed to|wrong\b)|^\s*no[,.!]\s/i;

// Words that say it is a correction, not what it is about: left out when two are compared.
const CUE_WORDS = new Set('don do does not never always instead rather than stop avoid prefer shouldn should must mustn no need wrong here there again just ok okay supposed'.split(' '));
/** What a correction is about: its words without the ones that make it a correction. */
export const topic = (text) => words(text).filter((w) => !CUE_WORDS.has(w));

/** Whether something you said to an agent reads as a correction of how it works. */
export function isCorrection(text) {
  const t = String(text ?? '').trim();
  if (!t || t.length > MAX_CHARS || t.split('\n').length > 6) return false;
  if (/^\/\w/.test(t)) return false; // a slash command
  return CUE.test(t) && topic(t).length >= 2;
}

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
/** The same text, however it is spaced or cased: how a message the app sent is recognised. */
export const said = (text) => hash(String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim());

/**
 * Two corrections about the same thing: most of their words in common, or three or more of them
 * (said differently, with more detail one time than the other: "always use a named constant for
 * the discount" and "never inline magic numbers, use a named constant for the price too").
 */
export function same(a, b, threshold = ALIKE) {
  const r = alike(a, b);
  if (r >= threshold) return true;
  const sb = new Set(b);
  return r >= 0.3 && a.filter((w) => sb.has(w)).length >= 3;
}

/**
 * Corrections told to more than one agent: [{ key, agents: [{ id, name }], examples: [{ text, at,
 * agentId }], text }], most agents first. `items`: [{ agentId, agentName, text, at }]. `text` is
 * the shortest example, as a first wording of the lesson.
 */
export function repeatedCorrections(items, { minAgents = MIN_AGENTS, threshold = ALIKE } = {}) {
  const groups = [];
  for (const it of items) {
    it.words ??= topic(it.text);
    const g = groups.find((x) => x.items.some((y) => same(y.words, it.words, threshold)));
    if (g) g.items.push(it);
    else groups.push({ items: [it] });
  }
  return groups
    .map((g) => {
      const agents = [...new Map(g.items.map((i) => [i.agentId, { id: i.agentId, name: i.agentName }])).values()];
      const examples = [...g.items].sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const first = examples[0];
      const text = [...g.items].map((i) => i.text.trim()).sort((a, b) => a.length - b.length)[0];
      return { key: hash(`${first.agentId}|${first.text}`), agents, examples, text: text.replace(/\s+/g, ' ').slice(0, 300) };
    })
    .filter((g) => g.agents.length >= minAgents)
    .sort((a, b) => b.agents.length - a.agents.length || b.examples.length - a.examples.length);
}

/** The lesson's source line: who was told, and what. */
export function correctionSource(g) {
  const quote = (t) => `"${t.replace(/\s+/g, ' ').slice(0, 120)}${t.length > 120 ? '…' : ''}"`;
  const shown = g.examples.slice(0, 3).map((e) => quote(e.text));
  return {
    kind: 'correction',
    key: g.key,
    title: `You told ${g.agents.length} agents much the same thing`,
    detail: `${shown.join('; ')}${g.examples.length > 3 ? ` and ${g.examples.length - 3} more` : ''} (${g.agents.map((a) => a.name).slice(0, 4).join(', ')})`,
    agentId: g.agents[0].id,
    examples: g.examples.slice(0, 8).map((e) => ({ text: e.text.slice(0, MAX_CHARS), at: e.at, agentId: e.agentId })),
  };
}
