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
  'Add --video to record the page loading and each step, for a change in how something moves or responds. When your change is behind a feature flag, add ' +
  '--flag <name> (and --flag-via cookie, storage or header when the app reads it from there, not from the address) to look with it forced on and then off: both must work. ' +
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
    // The first = that isn't inside the selector's own brackets: input[name="bill"]=120.
    const t = rest.match(/^((?:\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]|[^=[])+)=(.*)$/s);
    if (!t) throw err(400, `type needs <selector>=<text>: "${rest.slice(0, 60)}"`);
    return { kind, selector: t[1], text: t[2] };
  }
  if (kind === 'wait') return { kind, ms: Math.min(Math.max(Number(rest) || 0, 0), STEP_TIMEOUT_MS) };
  if (kind === 'key') return { kind, key: rest.trim() };
  return { kind, selector: rest.trim() };
}

// A video of a look: the frames Chrome paints while it loads and follows the steps, played back
// on a canvas in a page of the same Chrome and recorded there as WebM (MediaRecorder), so nothing
// else needs installing. Long waits are shortened; the whole is at most a minute.
const MAX_FRAMES = 600;
const MAX_GAP_MS = 1500;
const MAX_VIDEO_MS = 60_000;
const VIDEO_TAIL_MS = 800;

/** Runs in the player page: the frames in window.__f, at `times` (ms), recorded; → base64 WebM. */
function playFrames(times, tail) {
  const load = (d) => new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('A frame did not decode'));
    i.src = `data:image/jpeg;base64,${d}`;
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  return (async () => {
    const imgs = [];
    for (const d of window.__f) imgs.push(await load(d));
    const c = document.createElement('canvas');
    c.width = imgs[0].naturalWidth;
    c.height = imgs[0].naturalHeight;
    document.body.append(c);
    const g = c.getContext('2d');
    g.drawImage(imgs[0], 0, 0);
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(c.captureStream(25), { mimeType: type, videoBitsPerSecond: 2_500_000 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start(200);
    const t0 = performance.now();
    for (let k = 0; k < imgs.length; k++) {
      await wait(Math.max(0, times[k] - (performance.now() - t0)));
      g.drawImage(imgs[k], 0, 0);
    }
    // The last picture held: drawn again, as a canvas only gives a frame when drawn on.
    for (let left = tail; left > 0; left -= 200) {
      await wait(200);
      g.drawImage(imgs.at(-1), 0, 0);
    }
    rec.stop();
    await stopped;
    const url = await new Promise((r) => {
      const f = new FileReader();
      f.onload = () => r(f.result);
      f.readAsDataURL(new Blob(chunks, { type: 'video/webm' }));
    });
    return String(url).split(',')[1] ?? '';
  })();
}

/** The frames as a WebM: { data } (a Buffer). */
async function encodeVideo(cdp, frames) {
  if (!frames.length) throw new Error('Chrome painted no frames');
  const times = [];
  let at = 0;
  for (const [i, f] of frames.entries()) {
    at += i ? Math.min(Math.max(0, f.t - frames[i - 1].t), MAX_GAP_MS) : 0;
    if (at > MAX_VIDEO_MS) break;
    times.push(at);
  }
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => cdp.send(m, p, sessionId);
    await send('Runtime.evaluate', { expression: 'window.__f = []' });
    for (const f of frames.slice(0, times.length)) await send('Runtime.evaluate', { expression: `window.__f.push(${JSON.stringify(f.data)})` });
    const r = await send('Runtime.evaluate', { expression: `(${playFrames.toString()})(${JSON.stringify(times)}, ${VIDEO_TAIL_MS})`, awaitPromise: true, returnByValue: true, timeout: MAX_VIDEO_MS + 30_000 });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text ?? 'The video could not be made');
    const data = Buffer.from(r.result?.value ?? '', 'base64');
    if (data.length < 100) throw new Error('The video came out empty');
    return { data };
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

// A feature flag forced for a look: in the address (?name=value), a cookie, the page's
// localStorage (set before its own scripts run) or a request header.
export const FLAG_VIA = ['query', 'cookie', 'storage', 'header'];

/** "new-checkout", "new-checkout=on/off" → { name, on, off }. */
export function parseFlag(raw, via = 'query') {
  const m = String(raw ?? '').trim().match(/^([\w.:-]{1,80})(?:=([^/]{0,100})\/(.{0,100}))?$/);
  if (!m) throw err(400, `A flag is a name, or name=<on value>/<off value> (like new-checkout or theme=dark/light), not "${String(raw).slice(0, 60)}"`);
  if (!FLAG_VIA.includes(via)) throw err(400, `A flag is set by ${FLAG_VIA.join(', ')}, not ${via}`);
  return { name: m[1], on: m[2] ?? 'true', off: m[3] ?? 'false', via };
}

/** Set the flag ({ name, value, via }) before the page opens; → the address to open. */
async function forceFlag(send, url, flag) {
  if (!flag) return url;
  const { name, value, via } = flag;
  if (via === 'query') {
    const u = new URL(url);
    u.searchParams.set(name, value);
    return u.href;
  }
  if (via === 'cookie') await send('Network.setCookie', { name, value, url });
  else if (via === 'storage') await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem(${JSON.stringify(name)}, ${JSON.stringify(value)}); } catch {}` });
  else if (via === 'header') await send('Network.setExtraHTTPHeaders', { headers: { [name]: value } });
  return url;
}

const KEYS = { Enter: [13, '\r'], Tab: [9, '\t'], Escape: [27, ''], Backspace: [8, ''], ArrowDown: [40, ''], ArrowUp: [38, ''], ArrowLeft: [37, ''], ArrowRight: [39, ''], Space: [32, ' '] };

/** Start a headless Chrome of its own (a fresh profile, removed after) and give its CDP client. */
export async function launch(config) {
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
export async function lookAt({ url, steps = [], phone = false, full = false, video = false, flag = null, config = {} }) {
  const started = Date.now();
  const frames = [];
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
      else if (msg.method === 'Page.screencastFrame') {
        send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
        if (frames.length < MAX_FRAMES) frames.push({ data: p.data, t: (p.metadata?.timestamp ?? Date.now() / 1000) * 1000 });
      }
    });
    await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Network.enable'), send('Log.enable')]);
    const vp = VIEWPORTS[phone ? 'phone' : 'desktop'];
    await send('Emulation.setDeviceMetricsOverride', vp);
    if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true }).catch(() => {});
    const at = await forceFlag(send, url, flag);
    // A video from the start: the page loading, then each step.
    if (video) await send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: vp.width, maxHeight: vp.height, everyNthFrame: 1 });
    const nav = await send('Page.navigate', { url: at });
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
    let webm = null;
    if (video) {
      await sleep(VIDEO_TAIL_MS);
      await send('Page.stopScreencast').catch(() => {});
      // A page that painted before the screencast began, on a slow machine, sends no frame: its picture now stands in.
      if (!frames.length) {
        const still = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }).catch(() => null);
        if (still?.data) frames.push({ data: still.data, t: Date.now() });
      }
      // A busy machine can record nothing once; once more before giving up.
      webm = await encodeVideo(cdp, frames).catch(() => encodeVideo(cdp, frames)).catch((e) => ({ error: e.message }));
    }
    const page = (await evaluate(`({ title: document.title, url: location.href, text: (document.body?.innerText ?? '').replace(/\\n{3,}/g, '\\n\\n').slice(0, ${TEXT_CHARS}), height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0) })`)) ?? {};
    const shot = full
      ? await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: vp.width, height: Math.min(Math.max(page.height ?? vp.height, vp.height), 6000), scale: 1 } })
      : await send('Page.captureScreenshot', { format: 'png' });
    return { png: Buffer.from(shot.data, 'base64'), ...(webm?.data ? { webm: webm.data } : webm?.error ? { videoError: webm.error } : {}), title: page.title ?? '', url: page.url ?? url, status, errors: errors.slice(0, 30), failed: failed.slice(0, 30), text: page.text ?? '', stepError, ms: Date.now() - started };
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
  // By page: its before and after, and a flag's on and off, under the label it was given.
  const labels = new Map();
  for (const l of list) {
    const k = l.flag ? String(l.label || l.url).replace(` · ${l.flag.name} ${l.flag.state}`, '') : l.label || l.url;
    const row = labels.get(k) ?? { label: k, before: null, after: null, flags: {} };
    if (l.flag) row.flags[`${l.flag.name} ${l.flag.state}`] = l.n;
    else row[l.before ? 'before' : 'after'] = l.n;
    labels.set(k, row);
  }
  const pairs = [...labels.values()].filter((p) => p.before && p.after).length;
  const latest = [...labels.values()].flatMap((p) => [p.after ?? (Object.keys(p.flags).length ? null : p.before), ...Object.values(p.flags)]).map((n) => list.find((l) => l.n === n)).filter(Boolean);
  return {
    count: list.length,
    pages: labels.size,
    pairs,
    errors: latest.filter((l) => l.errors.length || l.failed.length || l.stepError || (l.status ?? 200) >= 400).length,
    videos: list.filter((l) => l.video).length,
    // Flags looked at both on and off.
    flags: [...new Set(list.filter((l) => l.flag?.state === 'on' && list.some((o) => o.flag?.name === l.flag.name && o.flag.state === 'off')).map((l) => l.flag.name))],
    at: list.at(-1).at,
  };
}

/** For the scorecard: what the app saw, not the agent's word. */
export function lookFacts(s) {
  if (!s) return [];
  return [`the agent looked at its pages in a real browser (screenshots taken by the app): ${s.count} screenshot${s.count === 1 ? '' : 's'} of ${s.pages} page${s.pages === 1 ? '' : 's'}, ${s.pairs} with a before and after; ${s.errors ? `${s.errors} of the latest still show console errors, failed requests or a step that failed` : 'the latest show no console errors or failed requests'}${s.videos ? `; ${s.videos} recorded as video` : ''}${s.flags?.length ? `; with the feature flag${s.flags.length === 1 ? '' : 's'} ${s.flags.join(', ')} forced on and then off` : ''}`];
}

/** Where a look was taken: a page's path, or the device and app. */
export const where = (l) => (l.device ? `${l.device === 'ios' ? 'iOS Simulator' : 'Android'}${l.asked ? ` · ${l.asked}` : ''}` : (() => { try { return new URL(l.url).pathname; } catch { return l.url; } })());

/** Markdown for the pull request: before/after images at `urlOf(file)`, and what each showed. */
export function looksMarkdown(list, urlOf) {
  const byLabel = new Map();
  for (const l of list) {
    const k = l.flag ? String(l.label || l.url).replace(` · ${l.flag.name} ${l.flag.state}`, '') : l.label || l.url;
    byLabel.set(k, { ...(byLabel.get(k) ?? {}), [l.flag ? `flag_${l.flag.state}` : l.before ? 'before' : 'after']: l });
  }
  const out = ['### Checked in a browser', '', '_Screenshots taken by AI Agent Manager in a headless Chrome, as the agent checked its change._', ''];
  const video = (l) => (l.video ? `<br>[▶ Video](${urlOf(l.video)})` : '');
  for (const [label, { before, after, flag_on: on, flag_off: off }] of byLabel) {
    const last = after ?? on ?? off ?? before;
    const notes = [last.status ? `HTTP ${last.status}` : null, last.phone && !last.device ? 'phone size' : null, last.errors.length ? `${last.errors.length} console error${last.errors.length === 1 ? '' : 's'}` : 'no console errors', last.failed.length ? `${last.failed.length} failed request${last.failed.length === 1 ? '' : 's'}` : null, last.stepError].filter(Boolean).join(' · ');
    out.push(`**${label}** · \`${where(last)}\` · ${notes}`, '');
    if (on && off) {
      const d = flagDiff(on, off);
      out.push(`| \`${on.flag.name}\` on | \`${off.flag.name}\` off |`, '| --- | --- |', `| <img src="${urlOf(on.file)}" width="400">${video(on)} | <img src="${urlOf(off.file)}" width="400">${video(off)} |`, '', d.length ? `On and off differ: ${d.join('; ')}.` : 'On and off: the same status, title and problems.', '');
    }
    if (before && after) out.push('| Before | After |', '| --- | --- |', `| <img src="${urlOf(before.file)}" width="400">${video(before)} | <img src="${urlOf(after.file)}" width="400">${video(after)} |`, '');
    else if (before || after) out.push(`<img src="${urlOf((after ?? before).file)}" width="600">${video(after ?? before)}`, '');
    else if (!(on && off)) out.push(`<img src="${urlOf(last.file)}" width="600">${video(last)}`, '');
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
export async function lookInto(dir, { url, steps = [], label = '', before = false, phone = false, full = false, device = null, video = false, flag = null, flagVia = 'query' } = {}, { take = lookAt, takeDevice = deviceLook, config = {} } = {}) {
  if (device && !['ios', 'android'].includes(device)) throw err(400, 'The device is ios or android');
  if (device && (video || flag)) throw err(400, 'A video and a forced flag are for web pages, not a simulator or phone');
  const href = device ? String(url ?? '').trim().slice(0, 300) : localUrl(url);
  const parsed = (Array.isArray(steps) ? steps : [steps]).filter(Boolean).map(parseStep);
  if (parsed.length > MAX_STEPS) throw err(400, `At most ${MAX_STEPS} steps`);
  const f = flag ? parseFlag(flag, flagVia || 'query') : null;
  // With a flag: the same look twice, the flag forced on, then off.
  const passes = f ? [{ state: 'on', value: f.on }, { state: 'off', value: f.off }] : [null];
  fs.mkdirSync(dir, { recursive: true });
  let list = looksIn(dir);
  const made = [];
  for (const pass of passes) {
    const r = device ? await takeDevice({ device, target: href, steps: parsed, config }) : await take({ url: href, steps: parsed, phone: Boolean(phone), full: Boolean(full), video: Boolean(video), flag: pass && { name: f.name, value: pass.value, via: f.via }, config });
    const n = (list.at(-1)?.n ?? 0) + 1;
    const name = slug(label) || (device ? device : slug(new URL(href).pathname)) || 'page';
    const stem = `${n}-${name}${pass ? `-${slug(f.name)}-${pass.state}` : ''}${before ? '-before' : ''}${phone ? '-phone' : ''}${device ? `-${device}` : ''}`;
    fs.writeFileSync(path.join(dir, `${stem}.png`), r.png);
    if (r.webm) fs.writeFileSync(path.join(dir, `${stem}.webm`), r.webm);
    const base = String(label || '').slice(0, 80) || null;
    const entry = { n, at: new Date().toISOString(), url: r.url, asked: href, label: pass ? `${base ?? where({ url: r.url })} · ${f.name} ${pass.state}` : base, before: Boolean(before), phone: Boolean(phone || device), device: device || null, title: r.title, status: r.status, errors: r.errors, failed: r.failed, stepError: r.stepError, steps: parsed.length, file: `${stem}.png`, ...(r.webm ? { video: `${stem}.webm` } : {}), ...(r.videoError ? { videoError: r.videoError } : {}), ...(pass ? { flag: { name: f.name, state: pass.state, value: pass.value, via: f.via } } : {}), ms: r.ms };
    list = [...list, entry];
    for (const old of list.splice(0, Math.max(0, list.length - MAX_LOOKS))) for (const x of [old.file, old.video]) if (x) fs.rmSync(path.join(dir, x), { force: true });
    fs.writeFileSync(path.join(dir, 'looks.json'), JSON.stringify(list, null, 1));
    made.push({ entry, path: path.join(dir, entry.file), text: r.text });
  }
  const last = made.at(-1);
  return { ...last, list, made };
}

/** On and off side by side: what differs between them a person would notice first. */
export function flagDiff(on, off) {
  const issues = (l) => l.errors.length + l.failed.length + (l.stepError ? 1 : 0) + ((l.status ?? 200) >= 400 ? 1 : 0);
  const out = [];
  if ((on.status ?? null) !== (off.status ?? null)) out.push(`HTTP ${on.status ?? '?'} on, ${off.status ?? '?'} off`);
  if (issues(on) !== issues(off)) out.push(`${issues(on)} problem${issues(on) === 1 ? '' : 's'} on, ${issues(off)} off`);
  if (on.title !== off.title) out.push('the title differs');
  return out;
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
    if (!/^[\w.-]+\.(png|webm)$/.test(name)) throw err(400, 'Not a screenshot or video');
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
      const video = /^[\w.-]+\.webm$/.test(e.video ?? '') && fs.existsSync(path.join(from, e.video)) ? `${n}-${e.video.replace(/^\d+-/, '')}` : null;
      if (video) fs.copyFileSync(path.join(from, e.video), path.join(dir, video));
      const { video: _, ...rest } = e;
      list.push({ ...rest, n, file, ...(video ? { video } : {}) });
    }
    for (const old of list.splice(0, Math.max(0, list.length - MAX_LOOKS))) for (const x of [old.file, old.video]) if (x) fs.rmSync(path.join(dir, x), { force: true });
    fs.writeFileSync(path.join(dir, 'looks.json'), JSON.stringify(list, null, 1));
    this.manager.patch(agent.id, { looks: lookSummary(list) });
    return list;
  }

  /**
   * The person's Add to the pull request: the latest screenshot of each page (and its before, its
   * flag on and off, and their videos)
   * pushed to a ref of their own (refs/agentmgr/looks/…, not a branch: nothing to merge or delete),
   * then one comment on the agent's open pull request showing them from that commit.
   */
  async toPr(agentId, { run, gh = 'gh' }) {
    const agent = this.manager.mustGet(agentId);
    const pr = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN' && /github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(p.url ?? ''));
    if (!pr) throw err(409, 'This agent has no open pull request on GitHub to add them to');
    const list = this.list(agent.id);
    const byLabel = new Map();
    for (const l of list) byLabel.set(`${l.label || l.url}|${l.before}|${l.flag?.state ?? ''}`, l);
    const chosen = [...byLabel.values()].sort((a, b) => a.n - b.n);
    if (!chosen.length) throw err(409, 'No screenshots yet');
    const cwd = agent.workdir;
    const dir = this.dir(agent.id);
    // A tree of just the screenshots, made in an index of its own (the agent's is left alone).
    const env = { GIT_INDEX_FILE: path.join(dir, '.pr-index') };
    fs.rmSync(env.GIT_INDEX_FILE, { force: true });
    for (const file of chosen.flatMap((l) => [l.file, l.video].filter((f) => f && fs.existsSync(path.join(dir, f))))) {
      const blob = (await run('git', ['hash-object', '-w', path.join(dir, file)], { cwd })).trim();
      await run('git', ['update-index', '--add', '--cacheinfo', `100644,${blob},${file}`], { cwd, env });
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
  async look(agentId, { url, steps = [], label = '', before = false, phone = false, full = false, device = null, video = false, flag = null, flagVia = 'query' } = {}) {
    const agent = this.manager.mustGet(agentId);
    if (this.busy.has(agent.id)) throw err(409, 'Already looking at a page for this agent; wait for it');
    this.busy.add(agent.id);
    try {
      const r = await lookInto(this.dir(agent.id), { url, steps, label, before, phone, full, device, video, flag, flagVia }, { take: this.take, takeDevice: this.takeDevice, config: this.config });
      this.manager.patch(agent.id, { looks: lookSummary(r.list) });
      const dirOf = this.dir(agent.id);
      const one = (m) => ({ ...m.entry, path: m.path, ...(m.entry.video ? { videoPath: path.join(dirOf, m.entry.video) } : {}), text: m.text });
      return { ...one(r), ...(r.made.length > 1 ? { passes: r.made.map(one), differs: flagDiff(r.made[0].entry, r.made[1].entry) } : {}) };
    } finally {
      this.busy.delete(agent.id);
    }
  }
}
