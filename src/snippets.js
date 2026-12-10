// Snippets: text you keep adding to requests, saved once and added to a new agent's request when
// you tick it: where to deploy, where the code is kept, how to add an AI assistant, which design
// system to use. Each has a name and its text, and when it goes in by itself: only when ticked,
// for every new agent, or for the agents of some projects. New agent shows them as ticks, those
// for the chosen project already ticked; `agentmgr new --with <name>` and the API's `snippets`
// name them. The text goes at the end of the request, under the snippet's name, so the agent and
// you see it as part of what was asked. One JSON file, ~/.agentmanager/snippets.json. Only the
// person sets them: an agent's own calls to change them are refused (server.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';

export const MAX_SNIPPETS = 50;
export const MAX_TEXT = 4000;
export const WHEN = ['pick', 'always', 'projects'];
const err = (status, message) => Object.assign(new Error(message), { status });

/** A snippet as given, checked: { name, text, when, projects }. */
export function cleanSnippet(input = {}, prev = null) {
  const name = String(input.name ?? prev?.name ?? '').replace(/\s+/g, ' ').trim();
  const text = String(input.text ?? prev?.text ?? '').trim();
  if (!name || name.length > 60) throw err(400, 'A snippet needs a name of up to 60 characters');
  if (!text) throw err(400, 'A snippet needs its text');
  if (text.length > MAX_TEXT) throw err(400, `A snippet's text is at most ${MAX_TEXT} characters`);
  const projects = (Array.isArray(input.projects) ? input.projects : String(input.projects ?? '').split(','))
    .map((p) => String(p).trim())
    .filter(Boolean)
    .slice(0, 30);
  const when = input.when ?? prev?.when ?? (projects.length ? 'projects' : 'pick');
  if (!WHEN.includes(when)) throw err(400, `When is one of ${WHEN.join(', ')}`);
  if (when === 'projects' && !(projects.length || prev?.projects?.length)) throw err(400, 'Name the projects it is for');
  return { name, text, when, projects: when === 'projects' ? (projects.length ? projects : prev.projects) : [] };
}

/** Does the snippet go in by itself for a project ({ key, name, shortcut })? */
export function forProject(s, info = {}) {
  if (s.when === 'always') return true;
  if (s.when !== 'projects') return false;
  const names = [info.shortcut, info.name, info.full, info.key].filter(Boolean).map((x) => String(x).toLowerCase());
  return s.projects.some((p) => names.includes(p.toLowerCase()));
}

/** The text added to a request: each snippet under its name. */
export const suffixOf = (list) => list.map((s) => `## ${s.name}\n\n${s.text}`).join('\n\n');

export class Snippets {
  constructor({ file = path.join(paths.home, 'snippets.json') } = {}) {
    this.file = file;
  }

  list() {
    try {
      const l = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  }

  write(list) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, `${JSON.stringify(list, null, 1)}\n`);
    return list;
  }

  /** One by its id, or its name (any case). */
  find(ref) {
    const r = String(ref ?? '').trim().toLowerCase();
    return this.list().find((s) => s.id === r || s.name.toLowerCase() === r) ?? null;
  }

  /** Add one, or change it when `id` is given. */
  save(input = {}, id = null) {
    const list = this.list();
    const at = id ? list.findIndex((s) => s.id === id) : -1;
    if (id && at < 0) throw err(404, 'No such snippet');
    const s = cleanSnippet(input, at >= 0 ? list[at] : null);
    if (list.some((x, i) => i !== at && x.name.toLowerCase() === s.name.toLowerCase())) throw err(409, `There is already a snippet named ${s.name}`);
    if (at >= 0) list[at] = { ...list[at], ...s, updatedAt: new Date().toISOString() };
    else {
      if (list.length >= MAX_SNIPPETS) throw err(400, `At most ${MAX_SNIPPETS} snippets`);
      list.push({ id: crypto.randomBytes(4).toString('hex'), ...s, createdAt: new Date().toISOString() });
    }
    this.write(list);
    return at >= 0 ? list[at] : list.at(-1);
  }

  remove(ref) {
    const s = this.find(ref);
    if (!s) throw err(404, 'No such snippet');
    this.write(this.list().filter((x) => x.id !== s.id));
    return { removed: s.id };
  }

  /**
   * What goes on a new agent's request: `chosen` (ids or names) when given, else those that go in
   * by themselves for its project. → { list, text }; an unknown name is an error.
   */
  pick(info, chosen) {
    const all = this.list();
    if (chosen === undefined || chosen === null) {
      const list = all.filter((s) => forProject(s, info));
      return { list, text: suffixOf(list) };
    }
    const refs = (Array.isArray(chosen) ? chosen : String(chosen).split(',')).map((r) => String(r).trim()).filter(Boolean);
    const list = refs.map((r) => this.find(r) ?? (() => { throw err(400, `No snippet named ${r} (see agentmgr snippets)`); })());
    const once = [...new Map(list.map((s) => [s.id, s])).values()];
    return { list: once, text: suffixOf(once) };
  }
}
