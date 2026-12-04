// Agents check their own UI in a browser. `agentmgr look <url>` asks the daemon to open the page
// the agent is running (its own dev server: local addresses only) in a headless Chrome of its own,
// follow a few steps (click, type, a key, wait for something), and save a screenshot. It answers
// with what a person would notice first: the page's title and status, its console errors and
// exceptions, the requests that failed, and the start of its text. The agent opens the screenshot
// to look at it. Screenshots are kept with the brief (outside the repository); one taken with
// --before and the same label as a later one makes a before/after pair. They show in Proof, count
// in the scorecard as taken by the app (not the agent's word), and go into the pull request only
// when the person asks (Add to the pull request).
import { execFile as execFileCb, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { briefDir } from './brief.js';
import { Cdp, findBrowser } from './livebrowser.js';

export const MAX_LOOKS = 40;
const MAX_STEPS = 20;
const LOAD_TIMEOUT_MS = 20_000;
const STEP_TIMEOUT_MS = 10_000;
const TEXT_CHARS = 1200;
const VIEWPORTS = { desktop: { width: 1280, height: 800, mobile: false, deviceScaleFactor: 1 }, phone: { width: 390, height: 844, mobile: true, deviceScaleFactor: 2 } };
const err = (status, message) => Object.assign(new Error(message), { status });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** For an iOS or Android app, when a simulator or adb is here. */
export const devicePrompt = (tools) =>
  `For a change to a${tools.ios && tools.android ? 'n iOS or Android' : tools.ios ? 'n iOS' : 'n Android'} app, look at it the same way: start it in the ${[tools.ios && 'iOS Simulator', tools.android && 'Android emulator'].filter(Boolean).join(' or ')} and run ` +
  `${[tools.ios && '`agentmgr look --ios <bundle id or deep link>`', tools.android && '`agentmgr look --android <package or deep link>`'].filter(Boolean).join(' or ')} (with --before and --label as for pages): it opens the app, saves a screenshot and prints the errors the system logged.`;

export const lookPrompt = () =>
  'When your change affects what a person sees in a browser (a page, a component, styles, how a web app behaves), check it yourself in a real ' +
  'browser before you say it is done: start the app (on your own port when you were given one) and run `agentmgr look <url>`, for example ' +
  '`agentmgr look http://localhost:3000/settings --label settings --step "click:button.save" --step "wait-for:.toast"`. ' +
  'It opens the page in a headless Chrome, follows the steps in order (click:<selector>, type:<selector>=<text>, key:<Enter|Tab|Escape…>, ' +
  'wait-for:<selector>, wait:<ms>), saves a screenshot and prints the page title and status, its console errors and failed requests, and ' +
  "the screenshot's path: open that image and look at it. Add --phone for a phone-sized screen and --full for the whole page. " +
  'Before you change a page, take one with --before and a label, then the same label after, so the person sees before and after. ' +
  'Fix console errors and failed requests your change caused, and look again. Only local addresses can be opened. The screenshots are kept by ' +
  'Agent Manager outside the repository: do not commit them or write them yourself.';

/** Only the agent's own servers: localhost and loopback addresses, http or https. */
export function localUrl(raw) {
  let u;
  try {
    u = new URL(String(raw ?? '').trim());
  } catch {
    throw err(400, 'Give a full address, like http://localhost:3000/');
  }
  if (!/^https?:$/.test(u.protocol)) throw err(400, 'Only http and https addresses');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(host) && !host.endsWith('.localhost')) throw err(400, `Only local addresses (localhost, 127.0.0.1) can be opened, not ${host}`);
  return u.href;
}

/** "click:button.save", "type:#q=hello", "key:Enter", "wait-for:.toast", "wait:500" → { kind, … }. */
export function parseStep(s) {
  const m = String(s).match(/^(click|type|key|wait-for|wait):(.+)$/s);
  if (!m) throw err(400, `Unknown step "${String(s).slice(0, 60)}": use click:<selector>, type:<selector>=<text>, key:<key>, wait-for:<selector> or wait:<ms>`);
  const [, kind, rest] = m;
  if (kind === 'type') {
    const i = rest.indexOf('=');
    if (i < 1) throw err(400, `type needs <selector>=<text>: "${rest.slice(0, 60)}"`);
    return { kind, selector: rest.slice(0, i), text: rest.slice(i + 1) };
  }
  if (kind === 'wait') return { kind, ms: Math.min(Math.max(Number(rest) || 0, 0), STEP_TIMEOUT_MS) };
  if (kind === 'key') return { kind, key: rest.trim() };
  return { kind, selector: rest.trim() };
}

const KEYS = { Enter: [13, '\r'], Tab: [9, '\t'], Escape: [27, ''], Backspace: [8, ''], ArrowDown: [40, ''], ArrowUp: [38, ''], ArrowLeft: [37, ''], ArrowRight: [39, ''], Space: [32, ' '] };

/** Start a headless Chrome of its own (a fresh profile, removed after) and give its CDP client. */
async function launch(config) {
  const bin = findBrowser(config);
  if (!bin) throw err(501, 'No Chrome, Chromium, Brave or Edge found on this computer (set "browserBin" in config.json)');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-look-'));
  const proc = spawn(bin, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars', '--disable-features=Translate,MediaRouter', ...(config.browserNoSandbox ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const done = () => {
    try {
      proc.kill('SIGKILL');
    } catch {}
    setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500).unref?.();
  };
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => reject(new Error(`Chrome did not start: ${text.slice(-300)}`)), 20_000);
      proc.stderr.on('data', (d) => {
        text += d;
        const m = text.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.once('exit', () => reject(new Error(`Chrome exited: ${text.slice(-300)}`)));
    });
    const cdp = new Cdp(wsUrl);
    await cdp.ready;
    return { cdp, close: () => (cdp.close(), done()) };
  } catch (e) {
    done();
    throw e;
  }
}

/**
 * Open `url`, follow `steps`, take a screenshot. { png, title, url, status, errors, failed, text,
 * stepError, ms }. Errors of the page are reported, not thrown; a page that doesn't load throws.
 */
export async function lookAt({ url, steps = [], phone = false, full = false, config = {} }) {
  const started = Date.now();
  const { cdp, close } = await launch(config);
  const errors = [];
  const failed = [];
  let status = null;
  let stepError = null;
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => cdp.send(m, p, sessionId);
    const requests = new Map();
    let loaded = null;
    const loadedOnce = new Promise((r) => (loaded = r));
    cdp.on('event', (msg) => {
      if (msg.sessionId !== sessionId) return;
      const p = msg.params ?? {};
      if (msg.method === 'Runtime.exceptionThrown') errors.push({ type: 'exception', text: (p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'exception').split('\n').slice(0, 3).join(' ').slice(0, 400) });
      else if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push({ type: 'console', text: (p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 400) });
      else if (msg.method === 'Log.entryAdded' && p.entry?.level === 'error' && p.entry.source !== 'network') errors.push({ type: p.entry.source ?? 'log', text: String(p.entry.text).slice(0, 400) });
      else if (msg.method === 'Network.requestWillBeSent') requests.set(p.requestId, p.request?.url);
      else if (msg.method === 'Network.responseReceived') {
        if (p.type === 'Document' && status === null) status = p.response.status;
        if (p.response.status >= 400) failed.push({ url: p.response.url.slice(0, 300), status: p.response.status });
      } else if (msg.method === 'Network.loadingFailed' && !p.canceled) failed.push({ url: String(requests.get(p.requestId) ?? '').slice(0, 300), status: p.errorText });
      else if (msg.method === 'Page.loadEventFired') loaded();
    });
    await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Network.enable'), send('Log.enable')]);
    const vp = VIEWPORTS[phone ? 'phone' : 'desktop'];
    await send('Emulation.setDeviceMetricsOverride', vp);
    if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true }).catch(() => {});
    const nav = await send('Page.navigate', { url });
    if (nav.errorText) throw err(502, `${url} didn't open: ${nav.errorText} (is the app running?)`);
    await Promise.race([loadedOnce, sleep(LOAD_TIMEOUT_MS)]);
    await sleep(600); // what the page does just after it loads
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
    const find = async (selector) => {
      const deadline = Date.now() + STEP_TIMEOUT_MS;
      for (;;) {
        const r = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; })()`);
        if (r && r.w > 0 && r.h > 0) return r;
        if (Date.now() > deadline) return null;
        await sleep(200);
      }
    };
    for (const [i, s] of steps.slice(0, MAX_STEPS).entries()) {
      const where = `step ${i + 1} (${s.kind}${s.selector ? ` ${s.selector}` : s.key ? ` ${s.key}` : ''})`;
      if (s.kind === 'wait') await sleep(s.ms);
      else if (s.kind === 'key') {
        const [code, text] = KEYS[s.key] ?? [0, s.key.length === 1 ? s.key : ''];
        const key = s.key === 'Space' ? ' ' : s.key;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode: code, text });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code });
      } else {
        const at = await find(s.selector);
        if (!at) {
          stepError = `${where}: nothing visible matches ${s.selector} after ${STEP_TIMEOUT_MS / 1000} s`;
          break;
        }
        if (s.kind === 'click') {
          for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
        } else if (s.kind === 'type') {
          await evaluate(`document.querySelector(${JSON.stringify(s.selector)}).focus()`);
          await send('Input.insertText', { text: s.text });
        }
      }
      await sleep(350);
    }
    const page = (await evaluate(`({ title: document.title, url: location.href, text: (document.body?.innerText ?? '').replace(/\\n{3,}/g, '\\n\\n').slice(0, ${TEXT_CHARS}), height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0) })`)) ?? {};
    const shot = full
      ? await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: vp.width, height: Math.min(Math.max(page.height ?? vp.height, vp.height), 6000), scale: 1 } })
      : await send('Page.captureScreenshot', { format: 'png' });
    return { png: Buffer.from(shot.data, 'base64'), title: page.title ?? '', url: page.url ?? url, status, errors: errors.slice(0, 30), failed: failed.slice(0, 30), text: page.text ?? '', stepError, ms: Date.now() - started };
  } finally {
    close();
  }
}

// Phones: the iOS Simulator (xcrun simctl) and an Android emulator or device (adb), when installed.
// The app (a bundle id or package) or a link is opened first; then a screenshot and the errors
// the system logged meanwhile. Steps other than wait: aren't offered there.
const execBuf = (cmd, args, timeout = 30_000) =>
  new Promise((resolve, reject) => execFileCb(cmd, args, { timeout, encoding: 'buffer', maxBuffer: 64 << 20 }, (e, out, errOut) => (e ? reject(new Error(`${path.basename(cmd)} ${args.slice(0, 3).join(' ')}: ${String(errOut || e.message).trim().split('\n').pop()}`)) : resolve(out))));

export function deviceTools(config = {}, exists = fs.existsSync) {
  const onPath = (name) => [...(process.env.PATH ?? '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), 'Library/Android/sdk/platform-tools')].map((d) => d && path.join(d, name)).find((p) => p && exists(p)) ?? null;
  const xcrun = config.xcrunBin ?? (process.platform === 'darwin' && exists('/Applications/Xcode.app') ? onPath('xcrun') : null);
  return { ios: xcrun, android: config.adbBin ?? onPath('adb') };
}

export async function deviceLook({ device, target = '', steps = [], config = {}, run = execBuf, tools = deviceTools(config) }) {
  const started = Date.now();
  const bad = steps.find((s) => s.kind !== 'wait');
  if (bad) throw err(400, `On a ${device === 'ios' ? 'simulator' : 'phone'} only wait:<ms> steps are offered, not ${bad.kind}`);
  const t = String(target ?? '').trim();
  let png;
  let logs = '';
  if (device === 'ios') {
    const x = tools.ios;
    if (!x) throw err(501, 'No iOS Simulator here (it comes with Xcode)');
    const booted = String(await run(x, ['simctl', 'list', 'devices', 'booted'])).match(/^\s+(.+?) \(([0-9A-F-]{36})\) \(Booted\)/m);
    if (!booted) throw err(409, 'No simulator is running: start one (open -a Simulator) and your app in it');
    if (/^[a-z][\w+.-]*:/i.test(t)) await run(x, ['simctl', 'openurl', 'booted', t]);
    else if (t) await run(x, ['simctl', 'launch', 'booted', t]);
    for (const s of steps) await sleep(s.ms);
    await sleep(t ? 1500 : 200);
    const file = path.join(os.tmpdir(), `agentmgr-sim-${process.pid}-${Date.now()}.png`);
    await run(x, ['simctl', 'io', 'booted', 'screenshot', file]);
    png = fs.readFileSync(file);
    fs.rmSync(file, { force: true });
    logs = String(await run(x, ['simctl', 'spawn', 'booted', 'log', 'show', '--style', 'compact', '--last', `${Math.ceil((Date.now() - started) / 1000) + 5}s`, '--predicate', 'messageType == error']).catch(() => ''));
    return { png, title: booted[1], url: t || 'simulator', status: null, errors: errorLines(logs, t), failed: [], text: '', stepError: null, ms: Date.now() - started };
  }
  const a = tools.android;
  if (!a) throw err(501, 'No adb here (Android platform tools)');
  const devices = String(await run(a, ['devices'])).split('\n').slice(1).filter((l) => /\tdevice$/.test(l));
  if (!devices.length) throw err(409, 'No Android emulator or phone is connected: start one, and your app in it');
  await run(a, ['logcat', '-c']).catch(() => {});
  if (/^[a-z][\w+.-]*:/i.test(t)) await run(a, ['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', t]);
  else if (t) await run(a, ['shell', 'monkey', '-p', t, '-c', 'android.intent.category.LAUNCHER', '1']);
  for (const s of steps) await sleep(s.ms);
  await sleep(t ? 1500 : 200);
  png = Buffer.from(await run(a, ['exec-out', 'screencap', '-p']));
  logs = String(await run(a, ['logcat', '-d', '-t', '300', '*:E']).catch(() => ''));
  const model = String(await run(a, ['shell', 'getprop', 'ro.product.model']).catch(() => 'Android')).trim();
  return { png, title: model, url: t || 'android', status: null, errors: errorLines(logs, t), failed: [], text: '', stepError: null, ms: Date.now() - started };
}

/** The error lines worth showing: the app's own first when it is named, at most 30. */
export function errorLines(logs, app = '') {
  const lines = String(logs).split('\n').map((l) => l.trim()).filter((l) => l && !/^(Timestamp|-+ beginning of|Filtering the log)/.test(l));
  const own = app && !/:/.test(app) ? lines.filter((l) => l.includes(app.split('.').pop())) : [];
  return [...new Set([...own, ...lines])].slice(0, 30).map((text) => ({ type: 'log', text: text.slice(0, 400) }));
}

const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** The agent record's summary of its looks, for the list, Proof and the scorecard. */
export function lookSummary(list) {
  if (!list.length) return null;
  const labels = new Map();
  for (const l of list) {
    const k = l.label || l.url;
    const row = labels.get(k) ?? { label: k, before: null, after: null };
    row[l.before ? 'before' : 'after'] = l.n;
    labels.set(k, row);
  }
  const pairs = [...labels.values()].filter((p) => p.before && p.after).length;
  const latest = [...labels.values()].map((p) => list.find((l) => l.n === (p.after ?? p.before))).filter(Boolean);
  return {
    count: list.length,
    pages: labels.size,
    pairs,
    errors: latest.filter((l) => l.errors.length || l.failed.length || l.stepError || (l.status ?? 200) >= 400).length,
    at: list.at(-1).at,
  };
}

/** For the scorecard: what the app saw, not the agent's word. */
export function lookFacts(s) {
  if (!s) return [];
  return [`the agent looked at its pages in a real browser (screenshots taken by the app): ${s.count} screenshot${s.count === 1 ? '' : 's'} of ${s.pages} page${s.pages === 1 ? '' : 's'}, ${s.pairs} with a before and after; ${s.errors ? `${s.errors} of the latest still show console errors, failed requests or a step that failed` : 'the latest show no console errors or failed requests'}`];
}

/** Where a look was taken: a page's path, or the device and app. */
export const where = (l) => (l.device ? `${l.device === 'ios' ? 'iOS Simulator' : 'Android'}${l.asked ? ` · ${l.asked}` : ''}` : (() => { try { return new URL(l.url).pathname; } catch { return l.url; } })());

/** Markdown for the pull request: before/after images at `urlOf(file)`, and what each showed. */
export function looksMarkdown(list, urlOf) {
  const byLabel = new Map();
  for (const l of list) {
    const k = l.label || l.url;
    byLabel.set(k, { ...(byLabel.get(k) ?? {}), [l.before ? 'before' : 'after']: l });
  }
  const out = ['### Checked in a browser', '', '_Screenshots taken by AI Agent Manager in a headless Chrome, as the agent checked its change._', ''];
  for (const [label, { before, after }] of byLabel) {
    const last = after ?? before;
    const notes = [last.status ? `HTTP ${last.status}` : null, last.phone && !last.device ? 'phone size' : null, last.errors.length ? `${last.errors.length} console error${last.errors.length === 1 ? '' : 's'}` : 'no console errors', last.failed.length ? `${last.failed.length} failed request${last.failed.length === 1 ? '' : 's'}` : null, last.stepError].filter(Boolean).join(' · ');
    out.push(`**${label}** · \`${where(last)}\` · ${notes}`, '');
    if (before && after) out.push('| Before | After |', '| --- | --- |', `| <img src="${urlOf(before.file)}" width="400"> | <img src="${urlOf(after.file)}" width="400"> |`, '');
    else out.push(`<img src="${urlOf(last.file)}" width="600">`, '');
  }
  return out.join('\n');
}

/** Each agent's looks: taken, kept with the brief (the last MAX_LOOKS), listed. */
/** The screenshots kept in `dir`, oldest first (looks.json). */
export function looksIn(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'looks.json'), 'utf8'));
  } catch {
    return [];
  }
}

/**
 * Take one and keep it in `dir`: the PNG, and its entry in looks.json (the oldest dropped past
 * MAX_LOOKS). Used for an agent's looks here, and on its own (`agentmgr look --out`) where there is
 * no Agent Manager, as on a cloud run's runner. → { entry, list, path, text }
 */
export async function lookInto(dir, { url, steps = [], label = '', before = false, phone = false, full = false, device = null } = {}, { take = lookAt, takeDevice = deviceLook, config = {} } = {}) {
  if (device && !['ios', 'android'].includes(device)) throw err(400, 'The device is ios or android');
  const href = device ? String(url ?? '').trim().slice(0, 300) : localUrl(url);
  const parsed = (Array.isArray(steps) ? steps : [steps]).filter(Boolean).map(parseStep);
  if (parsed.length > MAX_STEPS) throw err(400, `At most ${MAX_STEPS} steps`);
  const r = device ? await takeDevice({ device, target: href, steps: parsed, config }) : await take({ url: href, steps: parsed, phone: Boolean(phone), full: Boolean(full), config });
  fs.mkdirSync(dir, { recursive: true });
  const list = looksIn(dir);
  const n = (list.at(-1)?.n ?? 0) + 1;
  const name = slug(label) || (device ? device : slug(new URL(href).pathname)) || 'page';
  const file = `${n}-${name}${before ? '-before' : ''}${phone ? '-phone' : ''}${device ? `-${device}` : ''}.png`;
  fs.writeFileSync(path.join(dir, file), r.png);
  const entry = { n, at: new Date().toISOString(), url: r.url, asked: href, label: String(label || '').slice(0, 80) || null, before: Boolean(before), phone: Boolean(phone || device), device: device || null, title: r.title, status: r.status, errors: r.errors, failed: r.failed, stepError: r.stepError, steps: parsed.length, file, ms: r.ms };
  const kept = [...list, entry];
  for (const old of kept.splice(0, Math.max(0, kept.length - MAX_LOOKS))) fs.rmSync(path.join(dir, old.file), { force: true });
  fs.writeFileSync(path.join(dir, 'looks.json'), JSON.stringify(kept, null, 1));
  return { entry, list: kept, path: path.join(dir, file), text: r.text };
}

export class Looks {
  constructor({ manager, config = {}, take = lookAt, takeDevice = deviceLook, log = () => {} } = {}) {
    this.manager = manager;
    this.config = config;
    this.take = take;
    this.takeDevice = takeDevice;
    this.log = log;
    this.busy = new Set();
  }

  dir(agentId) {
    return path.join(briefDir(agentId), 'looks');
  }

  list(agentId) {
    return looksIn(this.dir(agentId));
  }

  file(agentId, name) {
    if (!/^[\w.-]+\.png$/.test(name)) throw err(400, 'Not a screenshot');
    const p = path.join(this.dir(agentId), name);
    if (!fs.existsSync(p)) throw err(404, 'No such screenshot');
    return p;
  }

  /** Screenshots taken elsewhere (a cloud run's: `entries` as in looks.json, files in `from`) added after this agent's own. */
  adopt(agentId, from, entries) {
    const agent = this.manager.mustGet(agentId);
    const dir = this.dir(agent.id);
    fs.mkdirSync(dir, { recursive: true });
    const list = this.list(agent.id);
    let n = list.at(-1)?.n ?? 0;
    for (const e of entries) {
      if (!/^[\w.-]+\.png$/.test(e.file ?? '') || !fs.existsSync(path.join(from, e.file))) continue;
      n++;
      const file = `${n}-${e.file.replace(/^\d+-/, '')}`;
      fs.copyFileSync(path.join(from, e.file), path.join(dir, file));
      list.push({ ...e, n, file });
    }
    for (const old of list.splice(0, Math.max(0, list.length - MAX_LOOKS))) fs.rmSync(path.join(dir, old.file), { force: true });
    fs.writeFileSync(path.join(dir, 'looks.json'), JSON.stringify(list, null, 1));
    this.manager.patch(agent.id, { looks: lookSummary(list) });
    return list;
  }

  /**
   * The person's Add to the pull request: the latest screenshot of each page (and its before)
   * pushed to a ref of their own (refs/agentmgr/looks/…, not a branch: nothing to merge or delete),
   * then one comment on the agent's open pull request showing them from that commit.
   */
  async toPr(agentId, { run, gh = 'gh' }) {
    const agent = this.manager.mustGet(agentId);
    const pr = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN' && /github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(p.url ?? ''));
    if (!pr) throw err(409, 'This agent has no open pull request on GitHub to add them to');
    const list = this.list(agent.id);
    const byLabel = new Map();
    for (const l of list) byLabel.set(`${l.label || l.url}|${l.before}`, l);
    const chosen = [...byLabel.values()].sort((a, b) => a.n - b.n);
    if (!chosen.length) throw err(409, 'No screenshots yet');
    const cwd = agent.workdir;
    const dir = this.dir(agent.id);
    // A tree of just the screenshots, made in an index of its own (the agent's is left alone).
    const env = { GIT_INDEX_FILE: path.join(dir, '.pr-index') };
    fs.rmSync(env.GIT_INDEX_FILE, { force: true });
    for (const l of chosen) {
      const blob = (await run('git', ['hash-object', '-w', path.join(dir, l.file)], { cwd })).trim();
      await run('git', ['update-index', '--add', '--cacheinfo', `100644,${blob},${l.file}`], { cwd, env });
    }
    const tree = (await run('git', ['write-tree'], { cwd, env })).trim();
    fs.rmSync(env.GIT_INDEX_FILE, { force: true });
    const commit = (await run('git', ['-c', 'user.name=AI Agent Manager', '-c', 'user.email=agentmgr@localhost', 'commit-tree', tree, '-m', `Screenshots for ${pr.url}`], { cwd })).trim();
    const ref = `refs/agentmgr/looks/${agent.id}/${Date.now()}`;
    await run('git', ['push', 'origin', `${commit}:${ref}`], { cwd, timeout: 120_000 });
    const repo = pr.url.match(/github\.com\/([^/]+\/[^/]+)\/pull/)[1];
    const body = looksMarkdown(chosen, (file) => `https://github.com/${repo}/blob/${commit}/${encodeURIComponent(file)}?raw=true`);
    await run(gh, ['pr', 'comment', pr.url, '--body', body], { cwd, timeout: 60_000 });
    this.manager.patch(agent.id, { looksPr: { at: new Date().toISOString(), url: pr.url, ref, count: chosen.length } });
    this.log(`looks: ${chosen.length} screenshots added to ${pr.url}`);
    return { added: chosen.length, url: pr.url, ref };
  }

  /** Take one: { url, steps: ["click:…"], label, before, phone, full }. */
  async look(agentId, { url, steps = [], label = '', before = false, phone = false, full = false, device = null } = {}) {
    const agent = this.manager.mustGet(agentId);
    if (this.busy.has(agent.id)) throw err(409, 'Already looking at a page for this agent; wait for it');
    this.busy.add(agent.id);
    try {
      const r = await lookInto(this.dir(agent.id), { url, steps, label, before, phone, full, device }, { take: this.take, takeDevice: this.takeDevice, config: this.config });
      this.manager.patch(agent.id, { looks: lookSummary(r.list) });
      return { ...r.entry, path: r.path, text: r.text };
    } finally {
      this.busy.delete(agent.id);
    }
  }
}
