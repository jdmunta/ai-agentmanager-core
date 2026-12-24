// Alerts when an agent needs you: an unanswered prompt, a backlog item ready for
// review, an error, or (optionally) an agent sitting idle. To Slack, to your own devices as
// notifications (Web Push, webpush.js), and to the phone through ntfy (ntfy.sh, or a server of your own).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { paths } from './config.js';
import { alertPrompt, hash } from './judge.js';
import { toLookAt, VERDICTS } from './firstuse.js';

const FILE = path.join(paths.home, 'notify.json');

// Your devices that take notifications (webpush.js), set by the daemon.
let devices = null;
export const useDevices = (push) => (devices = push);
// What you call this computer (computer.js), set by the daemon: its alerts start with it.
let computerName = () => '';
export const useComputerName = (fn) => (computerName = fn);
/** `text` with [the computer's name] at its start, after a leading :icon:. */
export const fromComputer = (text, name = computerName()) => (name ? String(text).replace(/^(\s*:[\w+-]+:\s*)?/, (icon) => `${icon}[${name}] `) : text);
const hasDevices = () => Boolean(devices?.count());

export const EVENT_DEFAULTS = {
  needsInput: true, // trust / permission prompt or a question menu, unanswered
  review: true, // backlog item moved to review
  error: true, // workspace setup or launch failed
  blocked: true, // the agent reports it is blocked (brief status / results outcome)
  waiting: false, // finished its turn and idle (can be noisy)
  stuck: true, // going in circles: same failure, undoing its edits, or long stretches without changes
  conflict: true, // changing the same files as another agent in the same repo
  question: true, // asked a question in the decision inbox
  assistant: true, // an agent was started for new work (assistant, GitHub label, webhook)
  budget: true, // an agent neared or reached its budget, or today's spend reached the daily limit
  standup: true, // the daily standup is ready to play
  value: true, // a scheduled value report (week, month, quarter)
  milestone: true, // a project's date (code complete, RC, GA) is coming up, at risk or late
  ops: true, // Ops found something: the app down, CI failing on main, a security alert, a new Jira issue or review request
  usage: true, // an engine's plan limit is nearly used up (Usage)
  decided: true, // something was decided for you (a standing decision, or within the autonomy you set)
  announce: true, // an update for the people who asked is written and ready for you to send
};

// Alerts the AI judge may hold for the digest or drop; the rest are always sent at once.
const TRIAGE = new Set(['stuck', 'conflict', 'waiting', 'blocked', 'review']);

export function loadNotify() {
  let s = {};
  try {
    s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {}
  return {
    slack: { webhookUrl: s.slack?.webhookUrl ?? null, botToken: s.slack?.botToken ?? null, channel: s.slack?.channel ?? null },
    phone: { server: s.phone?.server ?? NTFY, topic: s.phone?.topic ?? null, token: s.phone?.token ?? null },
    // Where updates for stakeholders are posted (their channel), when not where the alerts go.
    announce: { webhookUrl: s.announce?.webhookUrl ?? null },
    events: { ...EVENT_DEFAULTS, ...s.events },
    needsInputDelaySec: s.needsInputDelaySec ?? 60,
    waitingDelaySec: s.waitingDelaySec ?? 120,
    skipWhenWatching: s.skipWhenWatching ?? true,
    includeIntent: s.includeIntent ?? true,
    enabled: s.enabled ?? Boolean(s.slack?.webhookUrl || (s.slack?.botToken && s.slack?.channel) || s.phone?.topic || hasDevices()),
  };
}

const NTFY = 'https://ntfy.sh';
const hasSlack = (n) => Boolean(n.slack.webhookUrl || (n.slack.botToken && n.slack.channel));
const hasPhone = (n) => Boolean(n.phone.topic);

/** Where an update for stakeholders is posted: its own webhook, else the Slack the alerts use; null when neither. */
export function announceSlack(n = loadNotify()) {
  if (n.announce.webhookUrl) return { slack: { webhookUrl: n.announce.webhookUrl, botToken: null, channel: null }, where: 'the updates webhook' };
  if (hasSlack(n)) return { slack: n.slack, where: n.slack.botToken && n.slack.channel ? n.slack.channel : 'the alerts webhook' };
  return null;
}

/** A topic nobody can guess: on a public ntfy server, whoever knows the name can read the alerts. */
export const newTopic = () => `agentmgr-${crypto.randomBytes(12).toString('base64url')}`;

export function saveNotify(patch) {
  const cur = loadNotify();
  const next = {
    ...cur,
    ...patch,
    slack: { ...cur.slack, ...patch.slack },
    phone: { ...cur.phone, ...patch.phone },
    announce: { ...cur.announce, ...patch.announce },
    events: { ...cur.events, ...patch.events },
  };
  fs.mkdirSync(paths.home, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 }); // holds a webhook / token
  fs.renameSync(tmp, FILE);
  return next;
}

/** Settings safe to show in a UI: secrets masked. */
export function publicNotify() {
  const n = loadNotify();
  const mask = (v) => (v ? `${v.slice(0, 24)}…${v.slice(-4)}` : null);
  return {
    ...n,
    slack: { webhookUrl: mask(n.slack.webhookUrl), botToken: mask(n.slack.botToken), channel: n.slack.channel },
    // The topic is shown: it is what you subscribe to on the phone, and these settings are local only.
    phone: { ...n.phone, token: mask(n.phone.token) },
    announce: { webhookUrl: mask(n.announce.webhookUrl) },
    configured: hasSlack(n) || hasPhone(n) || hasDevices(),
    devices: devices?.count() ?? 0,
    slackConfigured: hasSlack(n),
  };
}

/** Workflow Builder webhook ("From a webhook" trigger) rather than an app's incoming webhook. */
export const isWorkflowUrl = (url) => /^https:\/\/hooks\.slack\.com\/triggers\//.test(url ?? '') || /\/triggers\//.test(url ?? '');

/**
 * Post one message: via a bot token (chat.postMessage), an incoming webhook, or a
 * Workflow Builder webhook. `text` may use Slack link markup (<url|label>);
 * `plain` is the same message without it, for workflows, which insert the
 * "text" variable verbatim and only accept the variables they define.
 */
export async function sendSlack(text, n = loadNotify(), plain = text) {
  const { webhookUrl, botToken, channel } = n.slack;
  if (botToken && channel) {
    const res = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${botToken}` },
      body: JSON.stringify({ channel, text, unfurl_links: false }),
    });
    const body = await res.json().catch(() => ({}));
    if (!body.ok) throw new Error(`Slack: ${body.error || `HTTP ${res.status}`}`);
    return;
  }
  if (!webhookUrl) throw new Error('Slack is not configured (set a webhook URL, or a bot token and channel)');
  const workflow = isWorkflowUrl(webhookUrl);
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(workflow ? { text: plain } : { text, unfurl_links: false }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 160);
    const hint = workflow && res.status === 400 ? ' (does the workflow define exactly one variable named "text"?)' : '';
    throw new Error(`Slack ${workflow ? 'workflow' : 'webhook'}: HTTP ${res.status} ${detail}${hint}`);
  }
}

// Slack's names for the icons that lead a message, where ntfy calls them something else.
const TAGS = { robot_face: 'robot' };

/**
 * A plain message as a phone notification: the icon as a tag, the first line as the title, and
 * the link (a last "Open: https://…" line) as what a tap opens.
 */
export function phoneMessage(plain, { title = null, message = null, link = null, priority = 3 } = {}) {
  const tags = [];
  let lines = String(plain ?? '')
    .replace(/^\s*:([\w+-]+):\s*/, (_m, code) => (tags.push(TAGS[code] ?? code), ''))
    .split('\n')
    .map((l) => l.replace(/^>\s*/, '').trimEnd());
  lines = lines.filter((l) => {
    const m = /^[^:\n]{0,24}:\s*(https?:\/\/\S+)$/.exec(l);
    if (m) link ??= m[1];
    return !m && l.trim();
  });
  const clip = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const head = title ?? (lines.length > 1 ? lines.shift() : 'AI Agent Manager');
  const text = message ?? lines.join('\n');
  return { title: clip(head, 120), message: clip(text || head, 1500), tags, priority, ...(link ? { click: link } : {}) };
}

/** One notification to the phone, through ntfy: the ntfy app on it is subscribed to the topic. */
export async function sendPhone(msg, n = loadNotify()) {
  const { server, topic, token } = n.phone;
  if (!topic) throw new Error('Phone alerts are not set up (agentmgr notify phone)');
  const res = await fetch(`${server.replace(/\/+$/, '')}/`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ topic, ...msg }),
  });
  if (!res.ok) throw new Error(`ntfy: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
}

/** A phone message as a notification on your devices: a tap opens the link's place on this page. */
export function deviceMessage(m) {
  const hash = m.click?.includes('#') ? m.click.slice(m.click.indexOf('#')) : '';
  return { title: m.title, body: m.message, url: `/${hash}`, tag: hash ? hash.slice(1) : undefined };
}

/**
 * Send one alert everywhere it is set up to go: Slack, your devices, the phone through ntfy.
 * `phone` may give the notification's own title, message, link and priority; otherwise they are
 * read from `plain`.
 */
export async function sendAlert(text, n = loadNotify(), plain = text, phone = {}) {
  // In Slack's markup & < > are special; a name is only a name.
  const slackName = computerName().replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  text = fromComputer(text, slackName);
  plain = fromComputer(plain);
  if (phone.title) phone = { ...phone, title: fromComputer(phone.title) };
  const sends = [];
  if (hasSlack(n)) sends.push(sendSlack(text, n, plain));
  if (hasPhone(n)) sends.push(sendPhone(phoneMessage(plain, phone), n));
  if (hasDevices()) {
    const m = phoneMessage(plain, phone);
    sends.push(devices.sendAll(deviceMessage(m), { urgent: m.priority >= 4 }));
  }
  if (!sends.length) throw new Error('Alerts have nowhere to go: set up Slack (a webhook URL, or a bot token and channel), notifications on a device, or ntfy');
  const failed = (await Promise.allSettled(sends)).filter((r) => r.status === 'rejected');
  if (failed.length) throw new Error(failed.map((r) => r.reason.message).join('; '));
}

/**
 * Watches agents and the backlog and sends each alert once per episode (an
 * episode ends when the condition clears, e.g. the prompt is answered).
 */
export class Notifier {
  constructor({ manager, backlog, linkFor }) {
    this.manager = manager;
    this.backlog = backlog;
    this.linkFor = linkFor; // (agentId) => URL to open it
    this.state = new Map(); // agentId -> { attentionSince, idleSince, worked, sent: Set }
    this.reviewed = new Set(); // backlog item ids already announced
    this.log = []; // recent sends, for the settings view
    this.digest = []; // alerts the AI judge said can wait: { at, kind, agent, line }
    manager.on('change', (a) => this.observe(a));
    backlog?.on('change', (v) => this.observeBacklog(v));
    this.timer = setInterval(() => this.tick().catch(() => {}), 5000);
    this.timer.unref();
  }

  st(id) {
    if (!this.state.has(id)) this.state.set(id, { attentionSince: null, idleSince: null, worked: false, sent: new Set() });
    return this.state.get(id);
  }

  observe(a) {
    const s = this.st(a.id);
    const rt = a.runtime ?? {};
    // A known prompt, or a question / error the AI judge read on an idle screen.
    if (rt.attention || rt.waiting) s.attentionSince ??= Date.now();
    else {
      s.attentionSince = null;
      s.sent.delete('needsInput');
    }
    if (rt.busy) {
      s.worked = true;
      s.idleSince = null;
      s.sent.delete('waiting');
    } else if (rt.running && !rt.attention && !rt.waiting) {
      s.idleSince ??= Date.now();
    } else {
      s.idleSince = null;
    }
    const blocked = a.brief?.status === 'blocked' || a.brief?.results?.outcome === 'blocked';
    if (blocked) {
      if (!s.sent.has('blocked')) {
        s.sent.add('blocked');
        const why = a.brief?.results?.blockers?.[0];
        this.send('blocked', a, `is blocked${why ? `: ${why}` : ''}`);
      }
    } else s.sent.delete('blocked');
    for (const f of a.stuck ?? []) {
      const k = `stuck:${f.key}:${f.since}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('stuck', a, `may be stuck: ${f.title}`);
      }
    }
    for (const g of a.conflicts ?? []) {
      const feats = g.features ?? [];
      const k = `conflict:${g.agent.id}:${g.files.map((f) => f.file).join(',')}${feats.length ? `:${feats.map((f) => f.key).join(',')}` : ''}`;
      // Announce each pair once, from the agent that should rebase.
      if (g.mergeFirst !== a.id && !s.sent.has(k)) {
        s.sent.add(k);
        const what = g.files.length
          ? `changes the same files as *${g.agent.name}*: ${g.files.slice(0, 3).map((f) => f.file).join(', ')}${g.files.length > 3 ? '…' : ''}`
          : feats.length
            ? `changes the same feature as *${g.agent.name}*, from other files: ${feats.slice(0, 3).map((f) => f.name).join(', ')}`
            : `may collide with *${g.agent.name}*`;
        this.send('conflict', a, what);
      }
    }
    for (const q of a.questions ?? []) {
      const k = `question:${q.id}`;
      if (!q.answer && !s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, `asks: ${q.question}`);
      }
    }
    for (const e of a.autonomy?.log ?? []) {
      const k = `auto:${e.id}`;
      // A question it stopped on, answered for you (autonomy.js); what Decide handled is alerted by Decide.
      if (e.kind === 'answer' && e.via !== 'decide' && !e.ack && !s.sent.has(k)) {
        s.sent.add(k);
        this.send('decided', a, `asked: ${e.question} It was answered for you: ${e.answer}`);
      }
    }
    // A plan waiting for review is an inbox decision too (same switch as questions).
    // So are its points for what done means, when it waits for them to be agreed.
    if (a.acceptance?.status === 'review' && a.acceptance.wait) {
      const k = `acceptance:${a.acceptance.updatedAt}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, `wrote what done means (${a.acceptance.points.length} point${a.acceptance.points.length === 1 ? '' : 's'}); agree on it before it starts`);
      }
    }
    // How its product should behave waits for the person, or a run of the checks ended (behavior.js).
    const checks = a.behavior;
    if (checks?.status === 'review') {
      const k = `behavior:${checks.updatedAt}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, 'wrote how its product should behave; agree on it before it is checked');
      }
    }
    if (checks?.last && !checks.last.seen && !checks.running) {
      const k = `behavior-run:${checks.last.at}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, checks.last.stopped ? `could not be checked: ${checks.last.stopped}` : `had its behavior checked: ${checks.last.ok} of ${checks.last.of} hold`);
      }
    }
    // Someone new to it tried it, with something to look at (firstuse.js).
    const tried = a.firstUse?.last;
    if (toLookAt(tried) && !a.firstUse.running) {
      const k = `firstuse:${tried.at}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, tried.verdict === 'failed' ? `could not be tried as a new user: ${tried.summary}` : `was tried as a new user. ${VERDICTS[tried.verdict]}${tried.problems[0] ? `: ${tried.problems[0].title}` : ''}`);
      }
    }
    // Its memo, or its prototype, waits for the person (memo.js).
    if (a.memo?.status === 'review') {
      const k = `memo:${a.memo.updatedAt}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, 'wrote its memo; agree on it before anything is built');
      }
    }
    if (a.prototype?.status === 'review' || (a.prototype?.status === 'building' && a.prototype.timeUpAt)) {
      const k = `prototype:${a.prototype.rounds}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, a.prototype.status === 'review' ? 'has its prototype to show; continue, change or stop' : 'is out of time on its prototype; look at what it has');
      }
    }
    if (a.planReview?.status === 'review') {
      const k = `plan:${a.planReview.updatedAt}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        this.send('question', a, 'wrote its implementation plan; review it before it starts');
      }
    }
    // The AI judge reviewed finished work (backlog items already alert when they reach review).
    if (a.aiReview?.verdict && !a.aiReview.seen && !a.backlogItem) {
      const k = `review:${a.aiReview.at}`;
      if (!s.sent.has(k)) {
        s.sent.add(k);
        const r = a.aiReview;
        this.send('review', a, `finished; AI review: *${r.verdict.replace('_', ' ')}*${r.missing.length ? `, ${r.missing.length} item${r.missing.length > 1 ? 's' : ''} missing` : ''}`);
      }
    }
    if (a.status === 'error') {
      if (!s.sent.has('error')) {
        s.sent.add('error');
        this.send('error', a, `failed: ${a.error ?? 'unknown error'}`);
      }
    } else s.sent.delete('error');
  }

  observeBacklog(view) {
    for (const it of view.items) {
      if (it.status === 'review' && !this.reviewed.has(it.id)) {
        this.reviewed.add(it.id);
        const agent = it.agentId && this.manager.get(it.agentId);
        this.send('review', agent ?? { id: it.agentId, name: it.title, intent: it.title }, `finished backlog item *${it.title}*; ready for your review`);
      } else if (it.status !== 'review') this.reviewed.delete(it.id);
    }
  }

  async tick() {
    this.flushDigest();
    const n = loadNotify();
    for (const [id, s] of this.state) {
      const a = this.manager.get(id);
      if (!a) {
        this.state.delete(id);
        continue;
      }
      const watching = n.skipWhenWatching && a.runtime.clients > 0;
      if (s.attentionSince && !s.sent.has('needsInput') && Date.now() - s.attentionSince >= n.needsInputDelaySec * 1000 && !watching) {
        s.sent.add('needsInput');
        this.send('needsInput', a, `needs input: ${a.runtime.attention ?? a.runtime.waiting?.question ?? a.runtime.waiting?.summary}`);
      }
      if (s.idleSince && s.worked && !s.sent.has('waiting') && Date.now() - s.idleSince >= n.waitingDelaySec * 1000 && !watching) {
        s.sent.add('waiting');
        this.send('waiting', a, 'is waiting for your next instruction');
      }
    }
  }

  /**
   * Prompts, questions and errors always go out at once. Other alerts go through the AI judge
   * (when on): now, in the next digest, or not at all. Without an answer they go out at once.
   */
  send(kind, agent, what) {
    // Heard by plugins and outgoing webhooks whether or not alerts are on (outhooks.js).
    this.manager.plugins?.emit?.('agent.attention', { kind, what, agent: this.manager.auditView?.(agent) ?? { id: agent.id, name: agent.name } });
    const n = loadNotify();
    if (!n.enabled || !n.events[kind]) return;
    // A focus block (focus.js): only what needs your judgement goes out now; the rest waits for its end.
    if (this.manager.focus?.hold(kind)) return void this.digest.push({ at: new Date().toISOString(), kind, agent: agent.name, agentId: agent.id, line: what });
    const judge = this.manager.judge;
    if (!judge?.enabled || !TRIAGE.has(kind)) return this.deliver(kind, agent, what, n);
    const recent = this.log.slice(0, 8).map((r) => ({ at: r.at, kind: r.kind, agent: r.agent, urgency: r.urgency }));
    judge
      .ask(`alert:${kind}:${agent.id}:${hash(what)}`, agent, alertPrompt({ kind, what, agent, recent }, judge.examples('alert')), (d) => ['now', 'digest', 'skip'].includes(d.urgency))
      .then((d) => {
        if (!d || d.urgency === 'now' || d.confidence < 0.5) return this.deliver(kind, agent, what, loadNotify(), d ? 'now' : null);
        if (d.urgency === 'digest') this.digest.push({ at: new Date().toISOString(), kind, agent: agent.name, agentId: agent.id, line: d.line || what });
        this.record(kind, agent, null, d.urgency);
      });
  }

  /** Send what the judge held back as one message, every `judge.digestMin` minutes. */
  flushDigest(force = false) {
    if (!this.digest.length) return null;
    const every = (this.manager.judge?.settings.digestMin ?? 60) * 60_000;
    if (!force && Date.now() - Date.parse(this.digest[0].at) < every) return null;
    const n = loadNotify();
    const items = this.digest.splice(0);
    if (!n.enabled) return null;
    const line = (x) => `${x.agent}: ${x.line.replace(/\s+/g, ' ').slice(0, 200)}`;
    const text = `:memo: *Agent digest* (${items.length})\n${items.map((x) => `• *${line(x).replace(/^([^:]+):/, '$1*:')}`).join('\n')}`;
    const plain = `:memo: Agent digest (${items.length})\n${items.map((x) => `- ${line(x)}`).join('\n')}`;
    const who = { name: `${items.length} alerts` };
    return sendAlert(text, n, plain, { title: `Agent digest (${items.length})`, message: items.map((x) => `• ${line(x)}`).join('\n') })
      .then(() => this.record('digest', who, null))
      .catch((err) => this.record('digest', who, err.message));
  }

  deliver(kind, agent, what, n, urgency = null) {
    if (!n.enabled || !n.events[kind]) return;
    const icon = { needsInput: ':raised_hand:', review: ':white_check_mark:', error: ':x:', waiting: ':hourglass_flowing_sand:', blocked: ':no_entry:', stuck: ':repeat:', conflict: ':crossed_swords:', question: ':question:', assistant: ':robot_face:', budget: ':moneybag:', announce: ':mega:' }[kind];
    const project = agent.projectInfo?.name ? ` (${agent.projectInfo.name})` : '';
    const link = this.linkFor(agent.id);
    const intent = n.includeIntent && agent.intent ? `\n> ${agent.intent.replace(/\s+/g, ' ').slice(0, 200)}` : '';
    const prio = agent.priority <= 1 ? `[P${agent.priority}] ` : '';
    const text = `${icon} ${prio ? `*${prio.trim()}* ` : ''}*${agent.name}*${project} ${what}${intent}${link ? `\n<${link}|Open in AI Agent Manager>` : ''}`;
    const plain = `${icon} ${prio}${agent.name}${project} ${what.replace(/\*/g, '')}${intent}${link ? `\nOpen: ${link}` : ''}`;
    // On the phone: the agent as the title, and a tap opens it. What waits for an answer is urgent.
    const phone = {
      title: `${prio}${agent.name}${project}`,
      message: `${what.replace(/\*/g, '')}${intent.replace('\n> ', '\n')}`,
      link,
      priority: ['needsInput', 'question', 'error', 'blocked'].includes(kind) ? 4 : 3,
    };
    sendAlert(text, n, plain, phone)
      .then(() => this.record(kind, agent, null, urgency))
      .catch((err) => this.record(kind, agent, err.message, urgency));
  }

  record(kind, agent, error, urgency = null) {
    this.log.unshift({ at: new Date().toISOString(), kind, agent: agent.name, error, ...(urgency ? { urgency } : {}) });
    this.log.length = Math.min(this.log.length, 20);
    if (error) console.error(`[agentmgr] Alert failed: ${error}`);
  }
}
