// Agents from Slack: mention the app ("@Agent Manager cc: fix the login bug") to start an agent in
// a project; reply in its thread to talk to it (talk.js: a question gets where it is, "yes"/"no"
// answers what it waits on, "stop" interrupts it, the rest is sent to it); its questions and its
// finish come back to the thread. A Slack app in Socket Mode (an app-level token, xapp-…, and a
// bot token, xoxb-…), so nothing on this computer has to be reachable from the internet. Only the
// Slack people you list can use it.
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { paths } from './config.js';
import { statusSpeech } from './talk.js';

const FILE = () => path.join(paths.home, 'slackbot.json');
const POLL_MS = 15_000;
const err = (status, message) => Object.assign(new Error(message), { status });

export function loadSlackbot(file = FILE()) {
  let s = {};
  try {
    s = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  return { enabled: Boolean(s.enabled), appToken: s.appToken ?? null, botToken: s.botToken ?? null, users: s.users ?? [], project: s.project ?? null, threads: s.threads ?? {} };
}

/** "@app cc: fix it", "cc fix it" when cc is a project, or "fix it" (the default project). */
export function parseStart(text, shortcuts = []) {
  const t = String(text ?? '').replace(/<@[A-Z0-9]+>/g, '').replace(/\s+/g, ' ').trim();
  const m = /^@?([\w-]{1,30})\s*:\s*(.+)$/s.exec(t) ?? /^@([\w-]{1,30})\s+(.+)$/s.exec(t);
  if (m && shortcuts.includes(m[1])) return { project: m[1], intent: m[2].trim() };
  return { project: null, intent: t };
}

/** Slack's own escapes: &amp; &lt; &gt; and <url|label> links. */
export const fromSlack = (text) => String(text ?? '').replace(/<(https?:[^|>]+)\|[^>]*>/g, '$1').replace(/<(https?:[^>]+)>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export class Slackbot {
  constructor({ manager, log = () => {}, file = FILE(), api = 'https://slack.com/api', connect = (url) => new WebSocket(url), pollMs = POLL_MS } = {}) {
    this.manager = manager;
    this.log = log;
    this.file = file;
    this.apiBase = api;
    this.connect = connect;
    this.pollMs = pollMs;
    this.s = loadSlackbot(file);
    this.state = { connected: false, team: null, bot: null, error: null, at: null };
    this.seen = new Map(); // agent id → last state sent to its thread
    if (this.s.enabled) this.start();
  }

  save() {
    fs.writeFileSync(this.file, JSON.stringify(this.s, null, 1), { mode: 0o600 });
  }

  view() {
    const mask = (t) => (t ? `${t.slice(0, 5)}…${t.slice(-4)}` : null);
    return { enabled: this.s.enabled, appToken: mask(this.s.appToken), botToken: mask(this.s.botToken), users: this.s.users, project: this.s.project, threads: Object.keys(this.s.threads).length, ...this.state };
  }

  /** From Settings or the CLI: tokens, the people allowed, the default project, on or off. */
  change(b = {}) {
    if (b.appToken !== undefined) {
      if (b.appToken && !/^xapp-/.test(b.appToken)) throw err(400, 'The app-level token starts with xapp- (Basic Information → App-Level Tokens, with connections:write)');
      this.s.appToken = b.appToken || null;
    }
    if (b.botToken !== undefined) {
      if (b.botToken && !/^xoxb-/.test(b.botToken)) throw err(400, 'The bot token starts with xoxb- (OAuth & Permissions)');
      this.s.botToken = b.botToken || null;
    }
    if (b.users !== undefined) {
      const users = (Array.isArray(b.users) ? b.users : String(b.users).split(/[\s,]+/)).map((u) => u.trim()).filter(Boolean);
      if (users.some((u) => !/^[UW][A-Z0-9]{2,}$/.test(u))) throw err(400, 'Slack people are given by member ID (U… — Profile → ⋯ → Copy member ID)');
      this.s.users = users;
    }
    if (b.project !== undefined) this.s.project = b.project || null;
    if (b.enabled !== undefined) {
      const on = Boolean(b.enabled);
      if (on && (!this.s.appToken || !this.s.botToken)) throw err(400, 'Give both tokens first: the app-level token (xapp-…) and the bot token (xoxb-…)');
      if (on && !this.s.users.length) throw err(400, 'Name at least one Slack person who may use it (member ID, U…)');
      this.s.enabled = on;
    }
    this.save();
    this.stop();
    if (this.s.enabled) this.start();
    return this.view();
  }

  async call(method, body, token = this.s.botToken) {
    const res = await fetch(`${this.apiBase}/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!data.ok) throw new Error(`Slack ${method}: ${data.error}`);
    return data;
  }

  post(channel, thread, text) {
    return this.call('chat.postMessage', { channel, thread_ts: thread, text, unfurl_links: false }).catch((e) => this.log(`slack: ${e.message}`));
  }

  start() {
    this.stopped = false;
    this.open().catch((e) => this.failed(e));
    this.poller = setInterval(() => this.follow().catch(() => {}), this.pollMs);
    this.poller.unref?.();
  }

  failed(e) {
    this.state = { ...this.state, connected: false, error: e.message, at: new Date().toISOString() };
    this.log(`slack: ${e.message}`);
    if (!this.stopped) this.retry = setTimeout(() => this.open().catch((x) => this.failed(x)), 30_000);
  }

  async open() {
    const who = await this.call('auth.test', {});
    this.state = { ...this.state, team: who.team, bot: who.user_id };
    const { url } = await this.call('apps.connections.open', {}, this.s.appToken);
    const ws = this.connect(url);
    this.ws = ws;
    ws.on('open', () => {
      this.state = { ...this.state, connected: true, error: null, at: new Date().toISOString() };
      this.log(`slack: connected to ${who.team}`);
    });
    ws.on('message', (raw) => this.onMessage(ws, raw).catch((e) => this.log(`slack: ${e.message}`)));
    ws.on('close', () => {
      if (this.ws !== ws) return;
      this.state = { ...this.state, connected: false };
      if (!this.stopped) this.retry = setTimeout(() => this.open().catch((x) => this.failed(x)), 2000);
    });
    ws.on('error', (e) => this.log(`slack: ${e.message}`));
  }

  async onMessage(ws, raw) {
    const m = JSON.parse(String(raw));
    if (m.envelope_id) ws.send(JSON.stringify({ envelope_id: m.envelope_id })); // acknowledged within 3 s, as Slack asks
    if (m.type === 'disconnect') return ws.close();
    if (m.type !== 'events_api') return;
    const e = m.payload?.event;
    if (!e || e.bot_id || e.subtype) return;
    await this.onEvent(e);
  }

  /** An @mention starts an agent; a message in an agent's thread is said to it. */
  async onEvent(e) {
    const thread = e.thread_ts ?? null;
    const known = thread && this.s.threads[`${e.channel}:${thread}`];
    const mention = e.type === 'app_mention' || (e.type === 'message' && e.channel_type === 'im');
    if (!known && !mention) return;
    if (!this.s.users.includes(e.user)) {
      if (mention) await this.post(e.channel, thread ?? e.ts, "Only the people set up in Agent Manager can start or talk to agents here.");
      return;
    }
    const text = fromSlack(e.text).replace(/<@[A-Z0-9]+>/g, '').trim();
    if (known) {
      const agent = this.manager.store.get(known);
      if (!agent) return this.post(e.channel, thread, 'That agent is gone (deleted in Agent Manager).');
      const r = this.manager.talk(agent.id, text);
      return this.post(e.channel, thread, r.say);
    }
    if (!text || /^(help|\?)$/i.test(text)) return this.post(e.channel, e.ts, 'Mention me with what to do, optionally after a project shortcut: `@Agent Manager cc: fix the login bug`. Then reply in the thread to talk to that agent.');
    const shortcuts = this.manager.listProjects().map((p) => p.shortcut).filter(Boolean);
    const { project, intent } = parseStart(text, shortcuts);
    const sc = project ?? this.s.project;
    if (!sc) return this.post(e.channel, e.ts, `Which project? Start with its shortcut, like \`${shortcuts[0] ?? 'cc'}: ${intent.slice(0, 40)}\`${shortcuts.length ? ` (${shortcuts.slice(0, 8).join(', ')})` : ''}, or set a default project in Agent Manager.`);
    const [a] = this.manager.createMany([intent], { project: sc, startedBy: 'slack' });
    this.s.threads[`${e.channel}:${e.ts}`] = a.id;
    this.save();
    this.seen.set(a.id, '');
    await this.post(e.channel, e.ts, `Started *${a.name}* in ${sc}. Reply in this thread to talk to it: ask how it's going, say yes or no to what it waits on, "stop", or tell it what to do.`);
    this.log(`slack: started ${a.name} in ${sc} for ${e.user}`);
  }

  /** What changed for the agents in threads: a question, a prompt, the finish, a pull request. */
  async follow() {
    for (const [key, id] of Object.entries(this.s.threads)) {
      const agent = this.manager.store.get(id);
      if (!agent) continue;
      const v = this.manager.view(agent);
      const rt = v.runtime;
      const open = (v.prs ?? []).find((p) => p.state === 'OPEN');
      const sig = [rt.attention && (rt.prompt?.question || rt.attention), rt.waiting?.question, (v.questions ?? []).filter((q) => !q.answer).map((q) => q.id).join(','), v.brief?.results?.outcome, open?.url].map((x) => x ?? '').join('|');
      if (this.seen.get(id) === sig) continue;
      const first = !this.seen.has(id);
      this.seen.set(id, sig);
      if (first || !sig.replace(/\|/g, '')) continue;
      const [channel, thread] = key.split(':');
      const ask = (v.questions ?? []).find((q) => !q.answer);
      await this.post(channel, thread, [statusSpeech(v), ask ? `It asks: ${ask.question}` : '', open ? open.url : ''].filter(Boolean).join('\n'));
    }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.poller);
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {}
    this.state = { ...this.state, connected: false };
  }
}
