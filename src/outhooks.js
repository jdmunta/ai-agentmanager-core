// Outgoing webhooks: what happens here, posted to your company's systems as it happens. An agent
// opened a pull request, merged, needs you, is blocked; a skill was added. Each webhook names an
// address and the events it wants ("*" for all but the chatty ones). Every delivery is JSON, signed
// with HMAC-SHA256 when the webhook has a secret (from the vault), redacted like the logs, and tried
// up to three times. The last deliveries are kept, to see what was sent and what came back.
// Events are the same as plugins hear (plugins.js), plus agent.attention (notify.js).
import crypto from 'node:crypto';
import { redact } from './redact.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const SECRET = /^[A-Z_][A-Z0-9_]{0,63}$/;
const MAX_HOOKS = 20;
const LOG_MAX = 100;
// What "*" leaves out: what people typed to agents, and every MCP tool run. Name them to get them.
export const NOT_IN_ALL = new Set(['agent.message', 'mcp.run', 'agent.prompt.allowed']);
/** Events a webhook can name (others are accepted as they are: a plugin's, or a new one). */
export const EVENTS = ['agent.created', 'agent.starting', 'agent.stopping', 'agent.removed', 'agent.commit', 'agent.pr', 'agent.merge', 'agent.attention', 'agent.continued', 'agent.message', 'skill.added', 'skill.replaced', 'skill.installed', 'skill.updated', 'skill.removed', 'hub.action', 'mcp.run'];
const DELAYS = [0, 5_000, 30_000];

/** An address a webhook may post to: https, or http on this computer; `allowed` host suffixes when set. */
export function hookUrl(u, allowed = []) {
  let url;
  try {
    url = new URL(String(u ?? '').trim());
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password) return null;
  if (allowed.length && !local && !allowed.some((h) => url.hostname === h || url.hostname.endsWith(`.${h.replace(/^\./, '')}`))) return null;
  return url.href;
}

/** Whether a webhook wants an event. */
export const wants = (hook, event) => hook.events.includes(event) || (hook.events.includes('*') && !NOT_IN_ALL.has(event)) || hook.events.some((e) => e.endsWith('.*') && event.startsWith(e.slice(0, -1)));

/** The signature header's value: sha256=<hex of HMAC(secret, "<timestamp>.<body>")>. */
export const signature = (secret, timestamp, body) => `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;

export class OutHooks {
  /**
   * @param config  config.json, its "webhooks": { "out": [...], "allowedHosts": [...] }
   * @param secret  (name) => a value from the vault
   * @param save    () => config.json written
   */
  constructor({ config, secret = () => null, save = () => {}, fetchImpl = (...a) => fetch(...a), log = () => {}, now = () => new Date().toISOString(), delays = DELAYS }) {
    Object.assign(this, { config, secret, save, fetchImpl, log, now, delays });
    this.recent = [];
  }

  get settings() {
    const w = (this.config.webhooks ??= {});
    w.out ??= [];
    w.allowedHosts ??= [];
    return w;
  }

  list() {
    return { hooks: this.settings.out.map((h) => ({ ...h, secretThere: h.secret ? Boolean(this.secret(h.secret)) : null })), allowedHosts: this.settings.allowedHosts, events: EVENTS, recent: this.recent.slice(0, 50) };
  }

  /** A new webhook: { url, events, secret?, name? }. */
  add({ url, events = ['*'], secret = null, name = '' } = {}) {
    const s = this.settings;
    const href = hookUrl(url, s.allowedHosts);
    if (!href) throw err(400, s.allowedHosts.length ? `The address must be https on ${s.allowedHosts.join(', ')} (webhooks.allowedHosts)` : 'The address must be https (or http on this computer), with no name or key in it');
    const list = (Array.isArray(events) ? events : String(events).split(',')).map((e) => String(e).trim()).filter(Boolean);
    if (!list.length) throw err(400, 'Name the events, or * for all');
    if (list.some((e) => !/^(\*|[a-z][a-z0-9._-]*(\.\*)?)$/.test(e))) throw err(400, 'Events are names like agent.pr, skill.*, or *');
    if (secret && !SECRET.test(secret)) throw err(400, 'secret names a secret in the vault, like ACME_HOOK_SECRET');
    if (s.out.length >= MAX_HOOKS) throw err(400, `At most ${MAX_HOOKS} webhooks`);
    const hook = { id: crypto.randomBytes(4).toString('hex'), name: String(name || new URL(href).hostname).slice(0, 60), url: href, events: [...new Set(list)], secret: secret || null, enabled: true, createdAt: this.now() };
    s.out.push(hook);
    this.save();
    return hook;
  }

  find(id) {
    const h = this.settings.out.find((x) => x.id === id);
    if (!h) throw err(404, 'No such webhook');
    return h;
  }

  change(id, { enabled, events } = {}) {
    const h = this.find(id);
    if (enabled != null) h.enabled = Boolean(enabled);
    if (events != null) {
      const list = (Array.isArray(events) ? events : String(events).split(',')).map((e) => String(e).trim()).filter(Boolean);
      if (!list.length) throw err(400, 'Name the events, or * for all');
      h.events = [...new Set(list)];
    }
    this.save();
    return h;
  }

  remove(id) {
    this.find(id);
    this.settings.out = this.settings.out.filter((x) => x.id !== id);
    this.save();
    return { ok: true };
  }

  /** A listener for the plugins' event stream: every event to each webhook that wants it. */
  listener() {
    return (event, payload) => this.emit(event, payload);
  }

  emit(event, payload = {}) {
    const hooks = this.settings.out.filter((h) => h.enabled && wants(h, event));
    return Promise.all(hooks.map((h) => this.deliver(h, event, payload)));
  }

  /** Sends now: `ping`, to see that the other end gets it and the signature checks out. */
  test(id) {
    return this.deliver(this.find(id), 'ping', { message: 'A test from AI Agent Manager' }, { retries: false });
  }

  async deliver(hook, event, payload, { retries = true } = {}) {
    const id = crypto.randomUUID();
    // Redacted like the logs: a token in an agent's request or a pull request's title does not leave.
    const body = redact(JSON.stringify({ id, event, at: payload.at ?? this.now(), data: { ...payload, at: undefined } }));
    const entry = { id, hook: hook.id, event, at: this.now(), status: null, error: null, attempts: 0 };
    this.recent.unshift(entry);
    this.recent.length = Math.min(this.recent.length, LOG_MAX);
    const tries = retries ? this.delays : [0];
    for (const wait of tries) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      entry.attempts++;
      try {
        const ts = String(Math.floor(Date.now() / 1000));
        const secret = hook.secret ? this.secret(hook.secret) : null;
        if (hook.secret && !secret) throw new Error(`The secret ${hook.secret} is not in the vault: not sent`);
        const headers = { 'content-type': 'application/json', 'user-agent': 'ai-agentmanager', 'x-agentmgr-event': event, 'x-agentmgr-delivery': id, 'x-agentmgr-timestamp': ts, ...(secret ? { 'x-agentmgr-signature': signature(secret, ts, body) } : {}) };
        const res = await this.fetchImpl(hook.url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
        entry.status = res.status;
        if (res.ok) {
          entry.error = null;
          return entry;
        }
        entry.error = `HTTP ${res.status}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break; // it said no: trying again won't change that
      } catch (e) {
        entry.error = String(e.message ?? e).slice(0, 200);
        if (/not in the vault/.test(entry.error)) break;
      }
    }
    this.log(`webhook ${hook.name}: ${event} not delivered (${entry.error})`);
    return entry;
  }
}
