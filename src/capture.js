// Capture: work handed to AI Agent Manager from wherever you are, in a few seconds. A thought
// dictated on the phone, a screenshot of a bug, a Jira or GitHub link shared from another app, a
// recording of how something is done. It comes in from the capture page (add it to the Home
// Screen), from an iPhone Shortcut in the Share Sheet (with a capture token), or from any script,
// and goes where you said:
//   backlog  a task for an agent to pick up when there is room (the default: nothing starts by itself)
//   start    an agent starts on it now
//   skill    photos or a video drafted into a skill (skillmedia.js)
// A ticket link names the task after its issue, as a drop on the page does (dropzone.js). Photos
// and files go with the task as attachments. The answer is one line, for the Shortcut to show.
import crypto from 'node:crypto';
import { classifyUrl } from '../public/dropzone.js';
import { mediaKind } from './skillmedia.js';

const err = (status, message) => Object.assign(new Error(message), { status });
export const ACTIONS = ['backlog', 'start', 'skill'];
const MAX_TEXT = 8000;

/** Links in a text, each classified (ticket, repo, doc, design, link). */
export function linksIn(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    const c = classifyUrl(m[0].replace(/[.,;:!?]+$/, ''));
    if (c && !out.some((x) => x.url === c.url)) out.push(c);
  }
  return out;
}

/**
 * What the agent is asked, from what was captured: the words as given, a ticket named after its
 * issue when the words are only a link. { intent, name }; name is the ticket's key, when there is one.
 */
export function captureIntent({ text = '', url = '' } = {}) {
  const words = [String(text ?? '').trim(), String(url ?? '').trim()].filter(Boolean).join('\n').slice(0, MAX_TEXT);
  const links = linksIn(words);
  const ticket = links.find((l) => l.kind === 'ticket');
  const bare = words.replace(/https?:\/\/[^\s<>"')\]]+/g, '').trim();
  if (!words) return { intent: '', name: null };
  if (ticket && !bare) return { intent: `Work on ${ticket.label}: ${ticket.url}`, name: ticket.label };
  if (!bare && links.length === 1) return { intent: `Look at ${links[0].url} and do what it needs`, name: null };
  return { intent: words, name: ticket?.label ?? null };
}

/** Whether uploaded bytes are text (a dictated note, a shared link) rather than a file. */
export function looksLikeText(buf, { name = '', type = '' } = {}) {
  if (/^text\//i.test(type) || /\.(txt|url|webloc)$/i.test(name)) return true;
  if (mediaKind(name) || /^(image|video|audio)\//i.test(type) || /^application\/(pdf|zip|octet-stream)/i.test(type)) return false;
  const head = buf.subarray(0, 4096);
  if (head.includes(0)) return false;
  return !/�/.test(head.toString('utf8'));
}

export class Capture {
  /**
   * @param manager      the AgentManager (agents, projects, staged uploads)
   * @param backlog      the Backlog
   * @param skillDrafts  SkillDrafts (skillmedia.js), for "skill"
   * @param save         () => config.json written
   */
  constructor({ manager, backlog, skillDrafts = null, config, save = () => {}, now = () => new Date().toISOString() }) {
    Object.assign(this, { manager, backlog, skillDrafts, config, save, now });
  }

  get settings() {
    const c = (this.config.capture ??= {});
    return { project: c.project ?? null, action: ACTIONS.includes(c.action) ? c.action : 'backlog', tokenHash: c.tokenHash ?? null, createdAt: c.createdAt ?? null };
  }

  view() {
    const s = this.settings;
    return { enabled: Boolean(s.tokenHash), project: s.project, action: s.action, since: s.createdAt, actions: ACTIONS, recent: (this.manager.store.data.captures ?? []).slice(-10).reverse() };
  }

  /** Where captured work goes when the request names nothing: a project shortcut and an action. */
  setDefaults({ project, action } = {}) {
    const c = (this.config.capture ??= {});
    if (project !== undefined) {
      if (project && !this.manager.resolveProject(project)) throw err(400, `No project ${project}: agentmgr projects lists them`);
      c.project = project || null;
    }
    if (action !== undefined) {
      if (!ACTIONS.includes(action)) throw err(400, `action is one of ${ACTIONS.join(', ')}`);
      c.action = action;
    }
    this.save();
    return this.view();
  }

  /** A new capture token (an old one stops working): shown once, its hash kept. */
  newToken() {
    const token = `acap_${crypto.randomBytes(24).toString('base64url')}`;
    Object.assign((this.config.capture ??= {}), { tokenHash: crypto.createHash('sha256').update(token).digest('hex'), createdAt: this.now() });
    this.save();
    return token;
  }

  dropToken() {
    Object.assign((this.config.capture ??= {}), { tokenHash: null, createdAt: null });
    this.save();
    return this.view();
  }

  /**
   * Take one capture: { text, url, project, action, priority, name, files } where files are staged
   * uploads (manager.stageUpload). Returns { action, message, ... } with one line to show.
   */
  take({ text = '', url = '', project, action, priority, name, files = [] } = {}) {
    const s = this.settings;
    const act = action || s.action;
    if (!ACTIONS.includes(act)) throw err(400, `action is one of ${ACTIONS.join(', ')}`);
    const where = String(project || s.project || '').trim().replace(/^@/, '');
    const entry = where ? this.manager.resolveProject(where) : null;
    if (where && !entry) throw err(400, `No project ${where}`);
    const staged = (Array.isArray(files) ? files : [files]).filter(Boolean).map(String);
    const { intent, name: ticket } = captureIntent({ text, url });
    let out;
    if (act === 'skill') {
      if (!this.skillDrafts) throw err(400, 'Skills from photos are not available here');
      const media = staged.filter((f) => mediaKind(f));
      if (!media.length) throw err(400, 'A skill is made from photos or a video: share one');
      const d = this.skillDrafts.create({ files: media, note: intent, name: name || '', place: entry ? `project:${entry.shortcut ?? entry.key}` : 'personal' });
      out = { action: 'skill', id: d.id, message: `Drafting a skill from ${media.length} picture${media.length === 1 ? '' : 's'}: read it in Skills when it is ready` };
    } else {
      if (!intent && !staged.length) throw err(400, 'Nothing to capture: send words, a link or a file');
      if (!entry) throw err(400, 'Name the project (or set one for captures: agentmgr capture --default <shortcut>)');
      const task = intent || `Look at the attached ${staged.length === 1 ? 'file' : 'files'} and do what ${staged.length === 1 ? 'it shows' : 'they show'}`;
      const label = entry.name ?? entry.shortcut ?? where;
      if (act === 'start') {
        const [a] = this.manager.createMany([task], { project: entry.shortcut ?? where, name: name || ticket || undefined, attachments: staged.length ? staged : undefined, priority });
        out = { action: 'start', id: a.id, name: a.name, message: `Started ${a.name} in ${label}` };
      } else {
        const [it] = this.backlog.add([task], { project: entry.shortcut ?? where, name: name || ticket || undefined, attachments: staged.length ? staged : undefined, priority: priority ?? 2 });
        out = { action: 'backlog', id: it.id, message: `Added to the backlog in ${label}: ${task.split('\n')[0].slice(0, 80)}` };
      }
    }
    const log = (this.manager.store.data.captures ??= []);
    log.push({ at: this.now(), action: out.action, id: out.id, what: (intent || `${staged.length} file(s)`).split('\n')[0].slice(0, 120), files: staged.length });
    if (log.length > 100) log.splice(0, log.length - 100);
    this.manager.store.save();
    return out;
  }
}
