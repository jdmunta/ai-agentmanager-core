// The page itself, in headless Chrome, against a daemon of its own (test/fake-claude.js as the
// engine): the top bar fits the window, and the split screen splits, loads, types, resizes and
// remembers. Skipped when no Chrome-family browser is installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { findBrowser } from '../src/livebrowser.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const chromeBin = findBrowser();
const skip = chromeBin ? false : 'no Chrome-family browser installed';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

let home, daemon, chrome, ws, base, notes;
// AI News reads its release notes from here, never the internet.
const today = new Date().toISOString().slice(0, 10);
const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
// ...and Today's calendar: a meeting late today (this computer's time), and one that names an agent.
const calIcs = () => {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Design sync', 'DESCRIPTION:About task-2', `DTSTART:${ymd}T235000`, `DTEND:${ymd}T235500`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
};
let notesMd = `## ${longDate(today)}\n\n* We launched **Model One** ([docs](https://example.com/one)).\n* Faster batches. See [batches](https://example.com/batches).\n`;
let seq = 0;
const pending = new Map();
const errors = [];
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, replMode: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n  in: ${expression.slice(0, 160)}`);
  return r.result.value;
};
// Waits for an expression to be true; one that throws (the page is between two loads) is tried again.
const until = async (expression, what, ms = 10_000, info = null) => {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    try {
      if (await js(expression)) return;
    } catch (e) {
      last = e;
    }
  }
  // What the page showed when the wait gave up, when the caller said what to look at.
  let seen = '';
  if (info) {
    try {
      seen = `; saw ${JSON.stringify(await js(info))}`;
    } catch (e) {
      seen = `; could not read what it saw: ${e.message}`;
    }
  }
  throw new Error(`timed out waiting for ${what}${last ? ` (last error: ${last.message})` : ''}${seen}`);
};
// A reload: the checks that follow must see the new page, not the old one still on screen.
const reload = async () => {
  await js(`window.__old = true`);
  await send('Page.reload');
  await until(`!window.__old && document.readyState === 'complete'`, 'the page to reload', 20_000);
};
const width = (w, h = 900) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
// Keys as Chrome sends them: modifiers Alt 1, Ctrl 2, Meta 4, Shift 8.
const key = async (code, keyName, vk, modifiers) => {
  for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key: keyName, windowsVirtualKeyCode: vk, modifiers });
};
const api = async (method, route, body) => (await fetch(`${base}/api${route}`, { method, headers: { 'content-type': 'application/json', 'x-agentmgr': '1' }, body: body && JSON.stringify(body) })).json();

// The daemon on `port`, waited for until it answers (started again by a test that restarts it).
async function startDaemon(port) {
  daemon = spawn(process.execPath, [path.join(here, '..', 'bin', 'agentmgr.js'), 'serve'], {
    env: { ...process.env, AGENTMGR_HOME: home, AGENTMGR_PORT: String(port), AGENTMGR_REMOTE: '0', AGENTMGR_PLUGINS: '', AGENTMGR_NO_GH: '1', AGENTMGR_SECRETS_FILE: path.join(home, 'secret-values.json'), AGENTMGR_CLIPBOARD_FILE: path.join(home, 'clipboard.txt'), CLAUDE_CONFIG_DIR: path.join(home, 'claude'), AGENTMGR_CLAUDE_DESKTOP_DIR: path.join(home, 'claude-desktop'), FAKE_CLAUDE_LOG: path.join(home, 'fake.log') },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/api/agents`)).ok) break;
    } catch {}
    await sleep(100);
  }
}

test('Intent files with your l2: turned on beside the file, its decision shown, and no start while it cannot run', { skip }, async () => {
  const yaml = (goal) => `id: conv\ngoal: ${goal}\ncapabilities:\n  - id: cap_convert\n    description: Convert\nscale:\n  sustained_rps: 10\n`;
  const attach = (name, text) => js(`{ const i = document.querySelector('#new-attach input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)})); i.files = dt.files; i.dispatchEvent(new Event('change')); }`);
  const box = () => js(`document.querySelector('#new-intent').textContent.replace(/\\s+/g, ' ').trim()`);
  const form = `document.querySelector('#new-form')`;
  await js(`document.querySelector('#new-btn').click()`);
  await attach('conv.yaml', yaml('Convert temperatures'));
  await until(`document.querySelector('#new-intent [data-l2-on]')`, 'the switch');
  assert.equal(await js(`document.querySelector('#new-intent [data-l2-on]').checked`), false, 'off by default');
  assert.doesNotMatch(await box(), /Promote|could not run/);
  try {
    // On, with no program set: l2 is looked for on the PATH (where the tests have none).
    await js(`{ const c = document.querySelector('#new-intent [data-l2-on]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }`);
    await until(`(await (await fetch('/api/intent/l2')).json()).on`, 'saved');
    await until(`/l2 could not run on it: l2 was not found/.test(document.querySelector('#new-intent').textContent)`, 'not found', 20_000);
    await js(`{ const i = document.querySelector('#new-intent [data-l2-command]'); i.value = ${JSON.stringify(path.join(here, 'fake-l2.js'))}; i.dispatchEvent(new Event('change', { bubbles: true })); }`);
    await until(`/l2 Promote, with your approval: d1 Latency-optimised request path; 2 on the frontier, 1 rejected/.test(document.querySelector('#new-intent').textContent)`, 'its decision', 20_000);
    assert.match(await box(), /Also kept: d3 Cost-floor plane \(best on cost\)[\s\S]*Rejected: d2 breaks slo_p99/);
    await width(390);
    assert.ok(await js(`document.querySelector('#new-dialog').scrollWidth <= document.querySelector('#new-dialog').clientWidth + 1`), 'fits a phone');
    await width(1600);

    // A file it cannot run on: said beside it, and the agent is not started.
    await js(`document.querySelector('#new-attach [data-drop]').click()`);
    await until(`document.querySelector('#new-intent').hidden`, 'gone with the file');
    await attach('conv.yaml', yaml('L2_FAILS here'));
    await until(`/l2 could not run on it: .*ValidationError/.test(document.querySelector('#new-intent').textContent)`, 'its reason', 20_000);
    const before = (await api('GET', '/agents')).length;
    await js(`${form}.intents.value = 'Build the converter'; ${form}.dir.value = ${JSON.stringify(path.join(home, 'l2-ui'))}; ${form}.requestSubmit()`);
    assert.match(await js(`document.querySelector('#new-error').textContent`), /l2 could not run on the intent file/);
    assert.equal((await api('GET', '/agents')).length, before);
  } finally {
    await api('PUT', '/intent/l2', { on: false, command: null });
    await js(`document.querySelector('#new-attach [data-drop]')?.click(); document.querySelector('#new-dialog').open && document.querySelector('#new-dialog').close()`);
  }
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Rattle: not offered until it is on in Settings; then a language, and a Proofs row with the check and the contracts to read', { skip }, async () => {
  const { fakeRattle, rattleProject, RT, BUILD } = await import('./fake-rattle.js');
  const option = `document.querySelector('#new-form [data-rattle]')`;
  assert.deepEqual(await js(`[${option}.hidden, ${option}.disabled]`), [true, true], 'off by default');
  const dir = path.join(home, 'rattle-ui');
  let id;
  try {
    await api('PUT', '/rattle', { where: 'here', home: fakeRattle(path.join(home, 'rattle-src')), bazel: path.join(here, 'fake-bazel.js') });
    await js(`document.querySelector('#settings-btn').click()`);
    await until(`!document.querySelector('#settings-rattle').hidden`, 'the setting');
    await js(`{ const f = document.querySelector('#settings-form'); f.rattleOn.checked = true; f.requestSubmit(); }`);
    await until(`!${option}.disabled`, 'offered');
    rattleProject(dir, { 'BUILD.bazel': BUILD.replace('deps', 'axioms = ["Prim.Axiom.lem"], deps') });
    const { execFileSync } = await import('node:child_process');
    const g = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir });
    g('init', '-q');
    g('add', '-A');
    g('commit', '-q', '-m', 'one');
    [{ id }] = await api('POST', '/agents', { intents: ['Add numbers in Rattle'], dir, language: 'rattle' });
    await js(`document.querySelector('[data-tab="agents"]').click()`);
    await until(`document.querySelector('#agent-list li[data-id="${id}"]')`, 'it in the list');
    await js(`document.querySelector('#agent-list li[data-id="${id}"]').click()`);
    await until(`document.querySelector('[data-rattle-box]')`, 'the row');
    assert.match(await js(`document.querySelector('[data-rattle-box] summary').textContent`), /Proofs\s+Not checked yet/);
    await js(`document.querySelector('[data-rattle-box] summary').click()`);
    await until(`document.querySelector('[data-act="rattle-check"]')`, 'what it holds');
    assert.match(await js(`document.querySelector('.rattle-contract').textContent`), /#\[total\][\s\S]*ensures \{ result ≡ a \+ b \}/);
    await js(`document.querySelector('[data-act="rattle-check"]').click()`);
    await until(`/Not fully proved/.test(document.querySelector('[data-rattle-box] summary').textContent) && document.querySelector('[data-act="rattle-accept"]')`, 'the result', 20_000);
    assert.match(await js(`document.querySelector('[data-rattle-box]').textContent`), /these facts are assumed, not proved\s+BUILD\.bazel:3/);
    await width(390);
    assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth + 1`), 'fits a phone');
    await width(1600);
    await js(`document.querySelector('[data-act="rattle-accept"]').click()`);
    await until(`/Taken by you/.test(document.querySelector('[data-rattle-box] summary').textContent) && /It may merge/.test(document.querySelector('[data-rattle-box]').textContent)`, 'taken');
  } finally {
    if (id) await api('DELETE', `/agents/${id}`);
    await api('PUT', '/rattle', { on: false, where: 'docker', home: null, bazel: null });
    await width(1600);
  }
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Model boxes: the Claude models with their prices to pick from, for Claude Code only; any name can still be typed', { skip }, async () => {
  await js(`document.querySelector('#new-btn').click()`);
  const form = `document.querySelector('#new-form')`;
  await until(`document.querySelectorAll('#claude-models-list option').length >= 7`, 'the list');
  assert.equal(await js(`${form}.model.getAttribute('list')`), 'claude-models-list');
  assert.equal(await js(`document.querySelector('#claude-models-list option[value="claude-opus-5-6"]').label`), 'Opus 5.6, $4 in / $20 out per 1M tokens');
  // Codex has its own model names: no Claude list beside it, and back with Claude Code.
  await js(`{ const e = ${form}.engine; e.value = 'codex'; e.dispatchEvent(new Event('change')); }`);
  await until(`!${form}.model.hasAttribute('list')`, 'no list for Codex');
  await js(`{ const e = ${form}.engine; e.value = ''; e.dispatchEvent(new Event('change')); }`);
  await until(`${form}.model.getAttribute('list') === 'claude-models-list'`, 'back for Claude Code');
  assert.equal(await js(`document.querySelector('#pb-form').model.getAttribute('list')`), 'claude-models-list', 'playbooks too');
  await js(`document.querySelector('#new-dialog').close()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

before(async () => {
  if (skip) return;
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-browser-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const http = await import('node:http');
  notes = http.createServer((req, res) => res.end(req.url.endsWith('.ics') ? calIcs() : notesMd));
  await new Promise((r) => notes.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ claudeBin: process.execPath, claudeArgs: [path.join(here, 'fake-claude.js')], updates: { check: false }, announce: { auto: false }, judge: { enabled: false, idleSec: 2, warmupSec: 0 }, localModels: { enabled: false }, preReview: { enabled: false }, shell: '/bin/sh', gitRefreshSec: 1, conflictRefreshSec: 0, engines: { codex: { bin: path.join(here, 'fake-codex.js') } }, aikido: { command: [process.execPath, path.join(here, 'fake-aikido.js')] }, news: { sources: [], custom: [{ id: 'local', lab: 'Anthropic', label: 'Local notes', url: `http://127.0.0.1:${notes.address().port}/notes.md` }] } }));
  // Quality: merged pull requests already looked at (GitHub is not asked in these tests).
  const mergedPr = (n, title, extra = {}) => [`https://github.com/acme/shop/pull/${n}`, { url: `https://github.com/acme/shop/pull/${n}`, number: n, title, repo: 'acme/shop', agentId: 'gone', agentName: `agent-${n}`, project: 'Shop', openedAt: new Date(Date.now() - 3 * 3_600_000 - 2000).toISOString(), mergedAt: new Date(Date.now() - 2000).toISOString(), facts: { mergeCommit: `sha${n}`, base: 'main', files: ['src/cache.js'], lines: 40 + n, changesRequested: n === 71 ? 2 : 0, reviews: 1 }, after: { reverted: null, fixes: [], checks: { state: 'passed', failed: [] } }, checkedAt: new Date().toISOString(), ...extra }];
  const qualityItems = Object.fromEntries([
    mergedPr(71, 'Cache prices', { said: { confidence: 90, recommendation: 'ready', breaks: null, engine: 'claude', model: 'opus', level: 'pr' }, after: { reverted: null, fixes: [{ number: 75, title: 'Fix stale prices', url: 'https://github.com/acme/shop/pull/75', at: new Date().toISOString(), shared: ['src/cache.js'], named: false }], checks: { state: 'passed', failed: [] } } }),
    mergedPr(72, 'Export orders', { said: { confidence: 96, recommendation: 'look', breaks: { caught: 1, tried: 3 }, engine: 'claude', model: 'opus', level: 'pr' }, after: { reverted: { number: 76, title: 'Revert "Export orders"', url: 'https://github.com/acme/shop/pull/76', at: new Date().toISOString() }, fixes: [], checks: { state: 'passed', failed: [] } } }),
    mergedPr(73, 'Faster search'),
    mergedPr(74, 'New footer', { facts: null, after: null, checkedAt: null }),
  ]);
  // Standards: a repository with a lesson proposed from the pull request that was reverted.
  const shop = 'repo:github.com/acme/shop';
  const standards = {
    repos: { [shop]: { name: 'acme/shop', risk: [], bar: { tests: false, secrets: true, checks: [] }, lessons: [{ id: 'p72', text: '', state: 'proposed', source: { kind: 'reverted', detail: 'Reverted by #76 Revert "Export orders"', url: 'https://github.com/acme/shop/pull/72', number: 72, title: 'Export orders', agentId: 'gone' }, at: new Date().toISOString() }] } },
    seen: { 'https://github.com/acme/shop/pull/72': shop },
  };
  fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ version: 1, agents: {}, quality: { items: qualityItems }, standards }));
  await startDaemon(port);
  for (const n of [1, 2, 3]) {
    fs.mkdirSync(path.join(home, `w${n}`));
    await api('POST', '/agents', { intent: `Task ${n}`, workdir: path.join(home, `w${n}`) });
  }

  const cdpPort = await freePort();
  // A loaded CI runner can take long to open Chrome's first page, or lose it: wait, then start it once more.
  let target;
  for (let attempt = 0; attempt < 2 && !target; attempt++) {
    chrome?.kill('SIGKILL');
    chrome = spawn(chromeBin, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${path.join(home, 'chrome')}`, '--no-first-run', '--no-default-browser-check', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
    for (let i = 0; i < 200 && !target; i++) {
      await sleep(150);
      try {
        target = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find((t) => t.type === 'page');
      } catch {}
    }
  }
  assert.ok(target, 'Chrome opened a page to drive');
  ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((r) => ws.once('open', r));
  ws.on('message', (data) => {
    const m = JSON.parse(data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  await send('Runtime.enable');
  await send('Page.enable');
  // BROWSER_TEST_CPU=6 runs the page 6x slower, to find waits that only hold on a fast machine.
  if (Number(process.env.BROWSER_TEST_CPU) > 1) await send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.BROWSER_TEST_CPU) });
  await width(1600);
  await send('Page.navigate', { url: `${base}/` });
  await until(`document.querySelectorAll('#agent-list li[data-id]').length === 3`, 'the agents listed', 20_000);
});

// Chrome and the daemon write to the home folder as they stop: let them exit before removing it.
const stopped = (child) => (child && child.exitCode === null && child.signalCode === null ? new Promise((r) => (child.once('exit', r), child.kill(), setTimeout(r, 5000))) : null);
after(async () => {
  ws?.close();
  await Promise.all([stopped(chrome), stopped(daemon)]);
  notes?.close();
  // Chrome's helper processes can still be writing its profile for a moment; a temp folder left behind isn't a failure.
  if (home) {
    try {
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {}
  }
});

test('the top bar fits the window: the view buttons that do not fit go into More', { skip }, async () => {
  for (const w of [1600, 1280, 1024, 800, 420]) {
    await width(w);
    await sleep(300);
    const r = await js(`({
      page: document.documentElement.scrollWidth,
      inRow: document.querySelectorAll('#top-nav > button').length,
      inMore: document.querySelector('#top-more').hidden ? 0 : document.querySelectorAll('#top-more-menu > button').length,
      newOk: document.querySelector('#new-btn').getBoundingClientRect().right <= innerWidth,
      menuOk: document.querySelector('#menu-btn').getBoundingClientRect().right <= innerWidth,
    })`);
    assert.ok(r.page <= w, `${w}px: the page is ${r.page}px wide`);
    assert.equal(r.inRow + r.inMore, 30, `${w}px: every view button is in the row or in More`);
    assert.ok(r.newOk && r.menuOk, `${w}px: New agents and the account menu are on screen`);
    if (w >= 1024) assert.ok(r.inRow >= 3, `${w}px: only ${r.inRow} buttons in the row`);
  }
  // On a phone the menu is longer than the screen: it ends at the bottom and scrolls to its last item.
  await width(420, 700);
  await sleep(300);
  await js(`document.querySelector('#top-more-btn').click()`);
  // A loaded runner lays the menu out a moment after the click.
  await until(`(() => { const m = document.querySelector('#top-more-menu'); return m.getBoundingClientRect().height > 0 && m.scrollHeight > m.clientHeight; })()`, 'the menu open, longer than the screen');
  const long = await js(`(() => { const m = document.querySelector('#top-more-menu'); const last = m.querySelector(':scope > button:last-of-type');
    const fits = m.getBoundingClientRect().bottom <= innerHeight; const scrolls = m.scrollHeight > m.clientHeight; last.scrollIntoView({ block: 'nearest' });
    return { fits, scrolls, lastSeen: last.getBoundingClientRect().bottom <= innerHeight }; })()`);
  assert.deepEqual(long, { fits: true, scrolls: true, lastSeen: true });
  await js(`document.querySelector('#top-more-btn').click()`);
  // Go to: on a phone too, a view is found by name instead of in that menu.
  assert.equal(await js(`(() => { const r = document.querySelector('#go-btn').getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; })()`), true, 'the Go to button is on screen');
  await js(`document.querySelector('#go-btn').click()`);
  await until(`document.querySelector('#go-dialog').open && document.activeElement.id === 'go-input'`, 'the box, ready to type in');
  assert.ok((await js(`document.querySelectorAll('#go-list li').length`)) >= 30, 'every view, list and menu item');
  const find = (text) => js(`(() => { const i = document.querySelector('#go-input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return [...document.querySelectorAll('#go-list .go-name')].map((n) => n.textContent.trim()); })()`);
  assert.equal((await find('scr'))[0], 'Screen', 'a name that starts with it comes first');
  assert.deepEqual(await find('no such thing anywhere'), ['Search every agent for "no such thing anywhere"'], 'nothing by that name: only the search of every agent\'s work');
  assert.equal(await js(`document.querySelector('#go-none').hidden`), false);
  assert.ok((await find('shortcuts')).includes('Keyboard shortcuts'), 'the account menu too');
  assert.equal((await find('backlog'))[0], 'Backlog');
  await find('usage');
  await js(`document.querySelector('#go-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await until(`!document.querySelector('#go-dialog').open && document.querySelector('dialog[open]')`, 'Usage open, the box gone');
  await js(`document.querySelector('dialog[open]').close()`);
  // Ctrl+K opens it, and closes it again.
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))`);
  await until(`document.querySelector('#go-dialog').open`, 'Ctrl+K');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))`);
  await until(`!document.querySelector('#go-dialog').open`, 'Ctrl+K again');
  await width(1024);
  await sleep(300);
  await js(`document.querySelector('#top-more-btn').click()`);
  assert.equal(await js(`document.querySelector('#top-more-menu').hidden`), false);
  await js(`document.querySelector('#top-more-menu > button').click()`);
  await until(`document.querySelector('#top-more-menu').hidden`, 'More to close after picking an item');
  await width(1600);
  await reload();
  await until(`document.querySelectorAll('#agent-list li[data-id]').length === 3`, 'the agents listed again');
});

test('three columns: the views at the left in groups, back in the top bar by the button, and More in an agent\'s actions', { skip }, async () => {
  await width(1600);
  await sleep(300);
  const nav = () => js(`(() => { const n = document.querySelector('#top-nav'); const r = n.getBoundingClientRect(); const l = document.querySelector('.layout').getBoundingClientRect();
    return { fixed: getComputedStyle(n).position === 'fixed', left: Math.round(r.left), list: Math.round(l.left) >= Math.round(r.right), groups: [...n.querySelectorAll('.nav-group')].filter((g) => g.offsetHeight).map((g) => g.textContent),
      buttons: n.querySelectorAll(':scope > button').length, more: !document.querySelector('#top-more').hidden }; })()`);
  assert.deepEqual(await nav(), { fixed: true, left: 0, list: true, groups: ['Work', 'Review', 'Plan', 'Insights', 'This computer'], buttons: 30, more: false });
  // The button by the logo puts them in the top bar (with More), remembered; and back.
  await js(`document.querySelector('#nav-toggle').click()`);
  await sleep(300);
  const top = await nav();
  assert.equal(top.fixed, false);
  assert.deepEqual(top.groups, [], 'no group names in the top bar');
  assert.equal(await js(`localStorage.getItem('agentmgr.nav')`), 'top');
  await reload();
  assert.equal(await js(`document.body.classList.contains('nav-top')`), true, 'remembered');
  await js(`document.querySelector('#nav-toggle').click()`);
  await sleep(300);
  assert.equal((await nav()).fixed, true);
  // The agent list and the page hide by their buttons too; not both: hiding one shows the other.
  const cols = () => js(`({ list: document.querySelector('.sidebar').offsetWidth > 0, page: document.querySelector('#detail').offsetWidth > 0, pageLeft: Math.round(document.querySelector('#detail').getBoundingClientRect().left) })`);
  await js(`document.querySelector('#list-toggle').click()`);
  assert.deepEqual(await cols(), { list: false, page: true, pageLeft: 208 }, 'the page takes the list\'s room');
  assert.equal(await js(`localStorage.getItem('agentmgr.list')`), 'hidden');
  await js(`document.querySelector('#page-toggle').click()`);
  assert.deepEqual(await cols(), { list: true, page: false, pageLeft: 0 }, 'hiding the page shows the list');
  // Picking an agent shows the page again (the list is drawn a moment after the reload).
  await until(`document.querySelector('#agent-list li[data-id]')`, 'the agent list');
  await js(`document.querySelector('#agent-list li[data-id]').click()`);
  assert.equal((await cols()).page, true);
  assert.equal(await js(`document.querySelector('#page-toggle').getAttribute('aria-pressed')`), 'true');
  await js(`location.hash = ''`);
  await reload();
  await until(`document.querySelectorAll('#agent-list li[data-id]').length === 3`, 'the agents listed again');
  // An agent's actions: the main ones in the bar, the rest under More, which stays open while the page redraws.
  const id = await js(`document.querySelector('#agent-list li[data-id]').dataset.id`);
  await js(`document.querySelector('#agent-list li[data-id="${id}"]').click()`);
  await until(`document.querySelector('#detail-body .d-more')`, 'the More button');
  const bar = await js(`[...document.querySelectorAll('#detail-body .d-actions > button')].map((b) => b.dataset.act)`);
  assert.ok(bar.includes('terminal') && bar.includes('edit') && bar.includes('timeline') && !bar.includes('delete') && !bar.includes('fork'), `in the bar: ${bar}`);
  // Its timeline: the milestones in a thread, from its start.
  await js(`document.querySelector('#detail-body [data-act="timeline"]').click()`);
  await until(`document.querySelector('#timeline-dialog').open && document.querySelector('#timeline-body .tl-start')`, 'the timeline with its start');
  assert.match(await js(`document.querySelector('#timeline-title').textContent`), /^Timeline: /);
  assert.match(await js(`document.querySelector('#timeline-body > p.hint').textContent`), /^\d+ asks?, \d+ with changes/);
  await js(`document.querySelector('[data-timeline="close"]').click()`);
  await until(`!document.querySelector('#timeline-dialog').open`, 'the timeline closed');
  await js(`document.querySelector('#detail-body [data-act="more"]').click()`);
  await until(`!document.querySelector('#detail-body .d-more .menu').hidden`, 'More open');
  assert.deepEqual(await js(`['delete', 'fork', 'debug', 'keep'].map((k) => Boolean(document.querySelector('#detail-body .d-more .menu [data-act="' + k + '"]')))`), [true, true, true, true]);
  const name = await js(`document.querySelector('#detail-body .d-name').textContent`);
  await api('PATCH', `/agents/${id}`, { name: 'redrawn-agent' });
  await until(`document.querySelector('#detail-body .d-name').textContent === 'redrawn-agent'`, 'the page redrawn');
  assert.equal(await js(`document.querySelector('#detail-body .d-more .menu').hidden`), false, 'still open after a redraw');
  await api('PATCH', `/agents/${id}`, { name });
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  assert.equal(await js(`document.querySelector('#detail-body .d-more .menu').hidden`), true, 'Escape closes it');
  // A view opens in the pane at the right, beside the list, not over the page; its button shows it is open.
  const today = () => js(`(() => { const d = document.querySelector('#today-dialog'); const r = d.getBoundingClientRect(); const side = document.querySelector('.sidebar').getBoundingClientRect();
    return { open: d.open, modal: d.matches(':modal'), beside: Math.round(r.left) === Math.round(side.right), toRight: Math.round(r.right) === innerWidth, active: document.querySelector('#today-btn').classList.contains('active') }; })()`);
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog').open`, 'Today open');
  assert.deepEqual(await today(), { open: true, modal: false, beside: true, toRight: true, active: true });
  assert.ok(await js(`document.querySelector('#agent-list li[data-id]').getBoundingClientRect().width > 0`), 'the list still there');
  // Another view takes its place; Escape closes it; an agent picked from the list takes the pane.
  await js(`document.querySelector('#value-btn').click()`);
  await until(`document.querySelector('#value-dialog.docked[open]') && !document.querySelector('#today-dialog').open`, 'Value in the pane instead of Today');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  assert.equal(await js(`document.querySelector('#value-dialog').open`), false, 'Escape closes it');
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog.docked[open]')`, 'Today again');
  await js(`document.querySelector('#agent-list li[data-id="${id}"]').click()`);
  await until(`!document.querySelector('#today-dialog').open`, 'the agent in the pane');
  // Map takes the same pane, the list beside it; a view or an agent picked takes it back.
  const map = () => js(`(() => { const r = document.querySelector('#map-view').getBoundingClientRect(); const side = document.querySelector('.sidebar').getBoundingClientRect();
    return { open: document.body.classList.contains('mapping'), list: side.width > 0, beside: Math.round(r.left) === Math.round(side.right), toRight: Math.round(r.right) === innerWidth }; })()`);
  await js(`document.querySelector('#map-btn').click()`);
  await until(`document.body.classList.contains('mapping')`, 'Map open');
  assert.deepEqual(await map(), { open: true, list: true, beside: true, toRight: true });
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog.docked[open]') && !document.body.classList.contains('mapping')`, 'Today instead of Map');
  await js(`document.querySelector('#map-btn').click()`);
  await until(`document.body.classList.contains('mapping') && !document.querySelector('#today-dialog').open`, 'Map instead of Today');
  await js(`document.querySelector('#agent-list li[data-id="${id}"]').click()`);
  await until(`!document.body.classList.contains('mapping')`, 'the agent instead of Map');
  // Closed and opened again at once (its close event comes after): it stays in the pane.
  await js(`document.querySelector('#today-btn').click(); document.querySelector('#today-dialog').close(); document.querySelector('#today-btn').click()`);
  await sleep(200);
  assert.deepEqual(await today(), { open: true, modal: false, beside: true, toRight: true, active: true });
  await js(`document.querySelector('#today-dialog').close()`);
  // The title goes home from anywhere: Map or a docked view closed, Agents, no agent open.
  await js(`document.querySelector('#agent-list li[data-id="${id}"]').click()`);
  await js(`document.querySelector('#map-btn').click()`);
  await until(`document.body.classList.contains('mapping')`, 'Map open');
  await js(`document.querySelector('#home-link').click()`);
  await until(`!document.body.classList.contains('mapping') && document.querySelector('#detail-body').hidden`, 'home from Map');
  assert.equal(await js(`!document.querySelector('#agents-view').hidden && !document.querySelector('#placeholder').hidden`), true, 'the agent list, no agent open');
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog.docked[open]')`, 'Today docked');
  await js(`document.querySelector('#home-link').click()`);
  await until(`!document.querySelector('#today-dialog').open`, 'home closes a docked view');
  // With the views in the top bar, or on a narrower window, a view opens over the page as before.
  await js(`document.querySelector('#nav-toggle').click()`);
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog').open`, 'Today open');
  assert.equal((await today()).modal, true, 'over the page with the views in the top bar');
  await js(`document.querySelector('#today-dialog').close(); document.querySelector('#nav-toggle').click()`);
  await width(1024);
  await sleep(300);
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog').open`, 'Today open');
  assert.equal((await today()).modal, true, 'over the page on a narrower window');
  await js(`document.querySelector('#today-dialog').close()`);
  await width(1600);
  await js(`location.hash = ''`);
  await reload();
  await until(`document.querySelectorAll('#agent-list li[data-id]').length === 3`, 'the agents listed again');
});

test('agent list by priority: P0 first, each with its priority shown, remembered', { skip }, async () => {
  const ids = `[...document.querySelectorAll('#agent-list li[data-id]')].map((l) => l.dataset.id)`;
  await until(`${ids}.length === 3`, 'the three agents listed', undefined, ids);
  const before = await js(ids);
  const [a, b, c] = before;
  await api('PATCH', `/agents/${c}`, { priority: 0 });
  await api('PATCH', `/agents/${a}`, { priority: 3 });
  await js(`(() => { const s = document.querySelector('#list-order'); s.value = 'priority'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`JSON.stringify(${ids}) === ${JSON.stringify(JSON.stringify([c, b, a]))}`, 'P0, P2, P3', undefined, ids);
  assert.deepEqual(await js(`[...document.querySelectorAll('#agent-list li[data-id] .line1 .prio')].map((p) => p.textContent)`), ['P0', 'P2', 'P3']);
  await reload();
  await until(`document.querySelector('#list-order').value === 'priority' && JSON.stringify(${ids}) === ${JSON.stringify(JSON.stringify([c, b, a]))}`, 'remembered');
  await api('PATCH', `/agents/${c}`, { priority: 2 });
  await api('PATCH', `/agents/${a}`, { priority: 2 });
  await js(`(() => { const s = document.querySelector('#list-order'); s.value = 'recent'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`JSON.stringify(${ids}) === ${JSON.stringify(JSON.stringify(before))}`, 'Recently used again', undefined, ids);
});

test('split screen: split, load, type, follow sizes, keys, reload, close', { skip }, async () => {
  const ids = await js(`[...document.querySelectorAll('#agent-list li[data-id]')].map((l) => l.dataset.id)`);
  const xtermRows = (sel) => `document.querySelector('${sel} .xterm-rows')?.textContent ?? ''`;

  // The main panel shows the first agent's session.
  await js(`document.querySelector('#agent-list li[data-id="${ids[0]}"]').click()`);
  await until(`[...document.querySelectorAll('#detail-body button')].some((b) => b.textContent.trim() === 'Open terminal')`, 'Open terminal');
  await js(`[...document.querySelectorAll('#detail-body button')].find((b) => b.textContent.trim() === 'Open terminal').click()`);
  await until(`${xtermRows('#terminal')}.includes('fake-claude ready')`, 'the main terminal');

  // Plain Ctrl+\ in a terminal is the terminal's; Ctrl+Shift+\ splits.
  await js(`document.querySelector('#terminal textarea').focus()`);
  await key('Backslash', '\\', 220, 2);
  await sleep(300);
  assert.equal(await js(`document.querySelectorAll('.gpane').length`), 0, 'plain Ctrl+\\ did not split');
  await key('Backslash', '|', 220, 2 | 8);
  await until(`document.querySelectorAll('.gpane.active.empty').length === 1`, 'an empty active group');

  // Clicking an agent in the list loads it into the active group; the main panel stays.
  await js(`document.querySelector('#agent-list li[data-id="${ids[1]}"]').click()`);
  await until(`${xtermRows('.gpane')}.includes('fake-claude ready')`, 'the session in the group');
  assert.ok(await js(`location.hash.includes('${ids[0]}')`), 'the main panel still shows the first agent');

  // Typing in the group reaches its session.
  await js(`document.querySelector('.gpane .gterm textarea').focus()`);
  await send('Input.insertText', { text: 'hello-split' });
  await key('Enter', 'Enter', 13, 0);
  await until(`${xtermRows('.gpane')}.includes('echo:hello-split')`, 'the echo in the group');

  // The same session in two views of different sizes: the one typed in sets the size, the other
  // shows it at that size with the font scaled to fit; going back to the other hands it back.
  await js(`(() => { const s = document.querySelector('.gpane .gpick'); s.value = '${ids[0]}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`${xtermRows('.gpane')}.includes('fake-claude ready')`, 'the first agent in the group too');
  await js(`document.querySelector('.gsplit').firstElementChild.style.flex = '0 0 calc(70% - 3px)'`);
  await sleep(400);
  const rows = (sel) => `document.querySelector('${sel} .xterm-rows').children.length`;
  const font = (sel) => `parseFloat(getComputedStyle(document.querySelector('${sel} .xterm-rows')).fontSize)`;
  // What the two views show, said when a wait below gives up: this test has failed on slow machines
  // and the sizes at that moment are what tells why.
  const sizes = `(() => { const v = (sel) => { const el = document.querySelector(sel); const r = el?.querySelector('.xterm-rows'); const sc = el?.querySelector('.xterm-screen'); return el ? { rows: r?.children.length, cols: Math.round((sc?.offsetWidth ?? 0) / ((r?.firstElementChild?.offsetWidth ?? 0) / Math.max(1, r?.firstElementChild?.textContent.length || 1) || 1)), font: r ? parseFloat(getComputedStyle(r).fontSize) : null, shrunk: el.classList.contains('shrunk') || Boolean(el.querySelector('.shrunk')), box: [el.clientWidth, el.clientHeight], screen: [sc?.offsetWidth, sc?.offsetHeight] } : null; }; return { main: v('#terminal'), pane: v('.gpane .gterm') ?? v('.gpane'), active: document.querySelector('#detail').classList.contains('gactive'), setting: localStorage.getItem('agentmgr.termFont') }; })()`;
  await js(`document.querySelector('.gpane .gterm textarea').focus()`);
  await send('Input.insertText', { text: 'x' });
  await until(`${rows('#terminal')} === ${rows('.gpane')} && ${font('.gpane')} === 13`, 'the main terminal following the group', 10_000, sizes);
  const saw = await js(sizes);
  assert.ok(saw.main.rows > 0 && saw.pane.rows > 0 && saw.pane.font === 13, `the sizes can be read: ${JSON.stringify(saw)}`);
  // Made much smaller for it, the view says why and how to end it.
  await until(`${font('#terminal')} < 10 && document.querySelector('#terminal').classList.contains('shrunk')`, 'the note on the shrunk view', 10_000, sizes);
  await key('Digit1', '!', 49, 2 | 8);
  await until(`document.querySelector('#detail').classList.contains('gactive')`, 'the main group active');
  await until(`${rows('#terminal')} === ${rows('.gpane')} && ${font('#terminal')} === 13`, 'the group following the main terminal', 10_000, sizes);
  await until(`!document.querySelector('#terminal').classList.contains('shrunk') && document.querySelector('.gpane .gterm').classList.contains('shrunk')`, 'the note moves to the view that follows now', 10_000, sizes);

  // Terminal text size, in the menu: every terminal takes it, and it is kept.
  await js(`document.querySelector('#menu-btn').click()`);
  await js(`document.querySelector('[data-term-font="1"]').click()`);
  await until(`${font('#terminal')} === 14 && ${font('.gpane')} < 10 && document.querySelector('#term-font-now').textContent === '14'`, 'the larger text; the following view still fits', 10_000, sizes);
  assert.equal(await js(`!document.querySelector('#menu').hidden && localStorage.getItem('agentmgr.termFont')`), '14', 'kept, and the menu stays open');
  await js(`document.querySelector('#term-font-now').click()`);
  await until(`${font('#terminal')} === 13 && localStorage.getItem('agentmgr.termFont') === null`, 'back to 13');
  await js(`document.querySelector('#menu-btn').click()`);

  // Ctrl+Shift+2 goes to the split group (Ctrl+Shift+1 went to the main one above).
  await key('Digit2', '@', 50, 2 | 8);
  await until(`document.querySelector('.gpane').classList.contains('active')`, 'the split group active');

  // Dropping an agent on the group's bottom edge splits it down, showing that agent.
  await js(`(() => {
    const li = document.querySelector('#agent-list li[data-id="${ids[2]}"]');
    const dt = new DataTransfer();
    li.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const pane = document.querySelector('.gpane');
    const r = pane.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.bottom - 8 };
    pane.dispatchEvent(new DragEvent('dragover', at));
    pane.dispatchEvent(new DragEvent('drop', at));
    document.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
  })()`);
  await until(`document.querySelectorAll('.gpane').length === 2 && document.querySelector('.gsplit.gcol')`, 'a group below');
  await until(`${xtermRows('.gpane.active')}.includes('fake-claude ready')`, 'the dropped agent in the new group');

  // A reload brings the layout and the sessions back.
  await reload();
  await until(`document.querySelectorAll('.gpane').length === 2 && document.querySelectorAll('.gpane .xterm-rows').length === 2 && [...document.querySelectorAll('.gpane .xterm-rows')].every((r) => r.textContent.includes('fake-claude ready'))`, 'the groups after a reload', 15_000);

  // Ctrl+Shift+X closes the active group; the group's name moves the last one to the main panel.
  await js(`document.querySelectorAll('.gpane')[1].querySelector('.gterm textarea').focus()`);
  await until(`document.querySelectorAll('.gpane')[1].classList.contains('active') && document.activeElement?.closest('.gpane') === document.querySelectorAll('.gpane')[1]`, 'the lower group active');
  await sleep(500); // the main terminal reconnecting must not take the keyboard back
  assert.ok(await js(`document.querySelectorAll('.gpane')[1].classList.contains('active')`), 'the lower group stays active after the sessions reconnect');
  await key('KeyX', 'X', 88, 2 | 8);
  await until(`document.querySelectorAll('.gpane').length === 1`, 'one group left');
  await js(`document.querySelector('.gpane [data-g="main"]').click()`);
  await until(`document.querySelectorAll('.gpane').length === 0 && !document.querySelector('#groups').classList.contains('split')`, 'back to one panel');

  assert.deepEqual(errors, [], 'no errors on the page');
});

test("expanded, the terminal bar names the agent whose session it is; it follows the tab and a rename", { skip }, async () => {
  const listed = await api('GET', '/agents');
  const [a] = listed;
  const shown = `(() => { const e = document.querySelector('#term-agent'); return e.offsetParent ? e.textContent : null; })()`;
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`[...document.querySelectorAll('#detail-body button')].some((x) => x.textContent.trim() === 'Open terminal')`, 'Open terminal');
  await js(`[...document.querySelectorAll('#detail-body button')].find((x) => x.textContent.trim() === 'Open terminal').click()`);
  await until(`!document.querySelector('#term-wrap').hidden`, 'the terminal');
  assert.equal(await js(shown), null, 'not shown while the detail above names the agent');

  await js(`document.querySelector('#term-max').click()`);
  await until(`${shown} === ${JSON.stringify(a.name)}`, 'the name when expanded');
  await js(`document.querySelector('.term-tab[data-kind="code"]').click()`);
  await until(`${shown} === ${JSON.stringify(a.name)} && document.querySelector('#term-wrap').classList.contains('coding')`, 'the name on the Code tab too');
  // Renamed while expanded: the new name.
  await fetch(`${base}/api/agents/${a.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-agentmgr': '1' }, body: JSON.stringify({ name: 'Renamed agent' }) });
  await until(`${shown} === 'Renamed agent'`, 'the new name');

  await js(`document.querySelector('#term-max').click()`);
  await until(`${shown} === null`, 'hidden again when restored');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('in the terminal, what the agent waits on is answered by its own words, and the next agent waiting is one tap away', { skip }, async () => {
  const made = [];
  for (const n of [1, 2]) {
    fs.mkdirSync(path.join(home, `ask${n}`), { recursive: true });
    made.push(await api('POST', '/agents', { intent: `Check ${n} #ask`, workdir: path.join(home, `ask${n}`) }));
  }
  const [x, y] = made.map((m) => (Array.isArray(m) ? m[0] : m));
  for (let end = Date.now() + 15_000; Date.now() < end; await sleep(150)) {
    const all = await api('GET', '/agents');
    if ([x, y].every((a) => all.find((v) => v.id === a.id)?.runtime.prompt?.choices?.length)) break;
  }
  const open = async (a) => {
    await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
    await until(`[...document.querySelectorAll('#detail-body button')].some((e) => /^(Open terminal|Resume & open terminal)$/.test(e.textContent.trim()))`, `Open terminal of ${a.name}`);
    await js(`[...document.querySelectorAll('#detail-body button')].find((e) => /^(Open terminal|Resume & open terminal)$/.test(e.textContent.trim())).click()`);
    await until(`!document.querySelector('#term-wrap').hidden && location.hash.startsWith('#${a.id}/')`, `the terminal of ${a.name}`);
  };
  await open(x);
  await until(`!document.querySelector('#term-answers').hidden`, 'the answers above the reply box', 15_000);
  assert.deepEqual(await js(`[...document.querySelectorAll('#term-answers button')].map((b) => b.textContent)`), ['Yes', 'No', 'Esc']);
  assert.match(await js(`document.querySelector('#term-answers .term-q').textContent`), /Wants to run npm test/);
  await until(`!document.querySelector('#term-next').hidden && document.querySelector('#term-next').textContent === '1 waiting ›'`, 'the other agent waiting');

  await js(`document.querySelector('#term-next').click()`);
  await until(`location.hash.startsWith('#${y.id}/') && !document.querySelector('#term-answers').hidden`, 'the next agent waiting, with its answers');
  await js(`document.querySelector('#term-answers [data-answer-key="1"]').click()`);
  assert.equal(await js(`document.querySelector('#term-answers').hidden`), true, 'gone once answered');
  for (let end = Date.now() + 10_000; Date.now() < end; await sleep(150)) if (!(await api('GET', '/agents')).find((v) => v.id === y.id)?.runtime.attention) break;
  assert.equal((await api('GET', '/agents')).find((v) => v.id === y.id)?.runtime.attention ?? null, null, 'the agent took the answer');
  await until(`document.querySelector('#term-answers').hidden && document.querySelector('#term-next').textContent === '1 waiting ›'`, 'the first one still waiting');

  // ⋯ shows the tabs for a moment.
  await js(`document.querySelector('#term-more').click()`);
  assert.equal(await js(`document.querySelector('#term-wrap').classList.contains('bar-open')`), true);
  await js(`document.querySelector('#term-more').click()`);
  assert.equal(await js(`document.querySelector('#term-wrap').classList.contains('bar-open')`), false);

  // Find: every place, the newest first; going to an old one shows ↓ Latest, which comes back down.
  await until(`(document.querySelector('#terminal .xterm-rows')?.textContent ?? '').includes('Ran the command')`, 'the command ran');
  const find = (q) => js(`(() => { const i = document.querySelector('#term-find input'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input')); return document.querySelector('#term-find .term-find-n').textContent; })()`);
  await js(`document.querySelector('#term-find-open').click()`);
  assert.equal(await js(`!document.querySelector('#term-find').hidden && document.activeElement === document.querySelector('#term-find input')`), true, 'the find bar, ready to type in');
  const [at, of] = (await find('ran THE command')).split(' of ').map(Number);
  assert.ok(of >= 90 && at === of, `the newest of them all: ${at} of ${of}`);
  assert.equal(await find('nowhere-to-be-found'), 'None');
  assert.match(await find('fake-claude ready'), /^1 of 1$/);
  await until(`!document.querySelector('#term-latest').hidden`, '↓ Latest, scrolled up to it');
  await js(`document.querySelector('#term-find input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  assert.equal(await js(`document.querySelector('#term-find').hidden`), true, 'Esc closes it');
  await js(`document.querySelector('#term-latest').click()`);
  assert.equal(await js(`document.querySelector('#term-latest').hidden`), true, 'back at the newest');
  await js(`document.querySelector('#term-close').click()`);
  for (const a of [x, y]) await fetch(`${base}/api/agents/${a.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Conversation: off until chosen, then the session as messages with its steps folded; a reply, an answer, earlier pages, a closed session, a phone', { skip }, async () => {
  const dir = path.join(home, 'convo');
  fs.mkdirSync(dir, { recursive: true });
  const [x] = [await api('POST', '/agents', { intent: 'Read me #ask', workdir: dir })].flat();
  const now = async () => (await api('GET', '/agents')).find((v) => v.id === x.id);
  for (let end = Date.now() + 15_000; Date.now() < end && !(await now())?.runtime.prompt?.choices?.length; ) await sleep(150);
  const a = await now();
  const { transcriptPath } = await import('../src/tracker.js');
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.join(home, 'claude');
  const file = transcriptPath(a.workdir, a.sessionId);
  if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = saved;
  let n = 0;
  const put = (...recs) => fs.appendFileSync(file, recs.map((r) => `${JSON.stringify({ uuid: `c${++n}`, timestamp: new Date().toISOString(), ...r })}\n`).join(''));
  const says = (type, text) => ({ type, message: { content: [{ type: 'text', text }] } });
  // Long enough for more than one page: messages with other records between them.
  for (let i = 0; i < 40; i++) put(says(i % 2 ? 'assistant' : 'user', `Message ${i}`), { type: 'bookkeeping', pad: 'x'.repeat(60_000) });
  put(says('assistant', 'Here is **the plan** ![dot](https://example.com/dot.png) and [a page](https://example.com/p)\n\n```\nnpm test\n```'));
  put({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'k1', name: 'Bash', input: { command: 'npm run lint', description: 'Lint' } }] } }, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'k1', is_error: true, content: 'Exit code 2' }] } });
  await js(`document.querySelector('[data-tab="agents"]')?.click()`);
  await until(`document.querySelector('#agent-list li[data-id="${x.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${x.id}"]').click()`);
  await until(`[...document.querySelectorAll('#detail-body button')].some((e) => /^Open terminal$/.test(e.textContent.trim()))`, 'Open terminal');
  await js(`[...document.querySelectorAll('#detail-body button')].find((e) => /^Open terminal$/.test(e.textContent.trim())).click()`);
  await until(`!document.querySelector('#term-wrap').hidden && (document.querySelector('#terminal .xterm-rows')?.textContent ?? '').trim()`, 'the terminal');
  const seen = (s) => js(`getComputedStyle(document.querySelector('${s}')).display !== 'none' && getComputedStyle(document.querySelector('${s}')).visibility !== 'hidden'`);
  assert.deepEqual([await seen('#terminal'), await seen('#convo'), await seen('#convo-flip')], [true, false, false], 'the terminal, until Conversation is chosen');
  const sizeOf = `document.querySelector('#terminal .xterm-screen').getBoundingClientRect().width`;
  const was = await js(sizeOf);

  await js(`document.querySelector('#convo-tab').click()`);
  await until(`/the plan/.test(document.querySelector('#convo-list').textContent)`, 'the conversation');
  assert.deepEqual([await seen('#terminal'), await seen('#convo'), await seen('#compose')], [false, true, true]);
  assert.equal(await js(sizeOf), was, 'the terminal under it keeps its size');
  const said = `[...document.querySelectorAll('#convo .convo-msg.agent')].at(-1)`;
  assert.deepEqual(await js(`[${said}.querySelector('strong').textContent, ${said}.querySelectorAll('img').length, [...${said}.querySelectorAll('a')].map((l) => l.textContent + ' ' + l.target).join()]`), ['the plan', 0, 'dot _blank,a page _blank'], 'its Markdown; a picture is a link, not loaded');
  const steps = `document.querySelector('#convo .convo-steps')`;
  assert.match(await js(`${steps}.querySelector('summary').textContent`), /^Ran 1 command 1 failed$/);
  const end = `(() => { const c = document.querySelector('#convo'); return c.scrollHeight - c.scrollTop - c.clientHeight < 3; })()`;
  assert.equal(await js(end), true, 'at the newest message');

  // Its question is answered from here too.
  await until(`!document.querySelector('#term-answers').hidden && getComputedStyle(document.querySelector('#term-answers')).display === 'flex'`, 'the answers, on a computer too');
  assert.match(await js(`document.querySelector('#convo-foot').textContent`), /Waiting for your answer, below/);
  await js(`document.querySelector('#term-answers [data-answer-key="1"]').click()`);
  for (let stop = Date.now() + 10_000; Date.now() < stop && (await now()).runtime.attention; ) await sleep(150);

  // What is unfolded stays while new messages come; a reply shows at once, then as the transcript has it.
  await js(`${steps}.open = true`);
  put(says('assistant', 'One more thing'));
  await until(`/One more thing/.test(document.querySelector('#convo-list').textContent)`, 'a new message, by itself', 15_000);
  assert.equal(await js(`${steps}.open`), true);
  await js(`(() => { const t = document.querySelector('#compose-text'); t.value = 'Use SQLite'; document.querySelector('#compose').requestSubmit(); })()`);
  await until(`document.querySelector('#convo .convo-msg.pending')?.textContent.includes('Use SQLite')`, 'the reply, just sent');
  await until(`(document.querySelector('#terminal .xterm-rows')?.textContent ?? '').includes('Use SQLite')`, 'typed into its session');
  put(says('user', 'Use SQLite'));
  await until(`!document.querySelector('#convo .convo-msg.pending') && [...document.querySelectorAll('#convo .convo-msg.you')].at(-1).textContent.includes('Use SQLite')`, 'kept in the transcript', 15_000);

  // Earlier pages come as you scroll up, and what you were reading stays in view.
  await js(`(() => { const c = document.querySelector('#convo'); c.scrollTop = 0; c.dispatchEvent(new Event('scroll')); })()`);
  await until(`(() => { const c = document.querySelector('#convo'); if (!document.querySelector('#convo-earlier').hidden) { c.scrollTop = 0; return false; } return /Message 0/.test(c.textContent); })()`, 'the first message', 20_000);
  assert.equal(await js(`[...document.querySelectorAll('#convo .convo-msg')].filter((m) => /Message \\d+$/.test(m.textContent.trim())).length`), 40, 'each message once');
  await js(`document.querySelector('#convo').scrollTop = 0`);
  await until(`!document.querySelector('#convo-latest').hidden`, '↓ Latest');
  await js(`document.querySelector('#convo-latest').click()`);
  assert.equal(await js(end), true);

  // A phone: a button in the bar flips it, and nothing is wider than the screen.
  await width(390, 800);
  assert.deepEqual([await seen('#convo-flip'), await js(`document.querySelector('#convo-flip').textContent`)], [true, 'Terminal']);
  assert.ok(await js(`document.querySelector('#convo').scrollWidth <= document.querySelector('#convo').clientWidth && document.querySelector('.term-bar').scrollWidth <= 391`), 'fits a phone');
  await js(`document.querySelector('#convo-flip').click()`);
  assert.deepEqual([await seen('#terminal'), await seen('#convo')], [true, false]);
  await js(`document.querySelector('#convo-flip').click()`);
  await width(1600);

  // Closed: still read, and resumed from here. Kept after a reload.
  await api('POST', `/agents/${x.id}/stop`);
  await until(`/This session is closed/.test(document.querySelector('#convo-foot').textContent) && document.querySelector('#term-overlay').hidden`, 'closed, the conversation still there');
  assert.equal(await seen('#compose'), false);
  await reload();
  await until(`/One more thing/.test(document.querySelector('#convo-list')?.textContent ?? '')`, 'the conversation after a reload', 20_000);
  // From the agent's page too, without resuming it.
  await js(`document.querySelector('#term-close').click()`);
  await until(`document.querySelector('#detail-body [data-act="conversation"]')`, 'Conversation on the agent');
  await js(`document.querySelector('#detail-body [data-act="conversation"]').click()`);
  await until(`/One more thing/.test(document.querySelector('#convo-list').textContent) && /This session is closed/.test(document.querySelector('#convo-foot').textContent)`, 'opened from the agent');
  assert.equal((await now()).runtime.running, false);
  await js(`document.querySelector('#convo-foot [data-convo="resume"]').click()`);
  for (let stop = Date.now() + 10_000; Date.now() < stop && !(await now()).runtime.running; ) await sleep(150);
  assert.equal((await now()).runtime.running, true);
  await js(`document.querySelector('.term-tab[data-kind="claude"]').click()`);
  await until(`getComputedStyle(document.querySelector('#terminal')).visibility === 'visible'`, 'back to the terminal');
  assert.equal(await js(`localStorage.getItem('agentmgr.conversation')`), 'off');
  await js(`document.querySelector('#term-close').click()`);
  await fetch(`${base}/api/agents/${x.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test("the reply box keeps each agent's unsent text: a reply started for one never goes to another", { skip }, async () => {
  const [a, b] = await api('GET', '/agents');
  assert.ok(b, 'two agents');
  const open = async (x) => {
    await js(`document.querySelector('#agent-list li[data-id="${x.id}"]').click()`);
    await until(`[...document.querySelectorAll('#detail-body button')].some((e) => /^(Open terminal|Resume & open terminal)$/.test(e.textContent.trim()))`, `Open terminal of ${x.name}`);
    await js(`[...document.querySelectorAll('#detail-body button')].find((e) => /^(Open terminal|Resume & open terminal)$/.test(e.textContent.trim())).click()`);
    await until(`!document.querySelector('#term-wrap').hidden && location.hash.startsWith('#${x.id}/')`, `the terminal of ${x.name}`);
  };
  const box = `document.querySelector('#compose-text').value`;
  await open(a);
  await js(`(() => { const t = document.querySelector('#compose-text'); t.value = 'Half a reply for A'; t.dispatchEvent(new Event('input')); })()`);
  await open(b);
  assert.equal(await js(box), '', "B's box is empty");
  await open(a);
  assert.equal(await js(box), 'Half a reply for A', "A's text is back");
  await js(`(() => { const t = document.querySelector('#compose-text'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  assert.equal(await js(`localStorage.getItem('agentmgr.draft.${a.id}.claude')`), null, 'cleared once empty');

  // Keys puts the keys away and brings them back, remembered on this device.
  const hidden = `document.querySelector('#term-wrap').classList.contains('keys-hidden')`;
  assert.equal(await js(hidden), false, 'the keys are shown at first');
  await js(`document.querySelector('#keys-toggle').click()`);
  assert.equal(await js(hidden), true, 'hidden');
  assert.equal(await js(`localStorage.getItem('agentmgr.keys')`), 'hidden');
  await js(`document.querySelector('#keys-toggle').click()`);
  assert.equal(await js(hidden), false, 'shown again');
  assert.equal(await js(`document.querySelector('#keys-toggle').getAttribute('aria-pressed')`), 'true');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Actions: the Due tab lists what is due and not done, soonest first, overdue in red', { skip }, async () => {
  const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
  const late = await api('POST', '/actions', { text: 'Send the numbers', due: 'today', when: days(-3) });
  await api('POST', '/actions', { text: 'Plan the rollout', due: 'next sprint' });
  await api('POST', '/actions', { text: 'Book the review', due: 'tomorrow' });
  await api('POST', '/actions', { text: 'No date on this one' });
  const done = await api('POST', '/actions', { text: 'Already handled', due: 'today' });
  await api('POST', '/actions/set', { ids: [done.id], state: 'done' });
  await api('POST', '/actions/set', { ids: [late.id], state: 'skip' });

  // The button shows only with Slack or meeting notes set up; the window itself works either way.
  await js(`document.querySelector('#actions-btn').click()`);
  await until(`document.querySelector('#actions-dialog').open && document.querySelector('[data-act-filter="due"]')`, 'the Actions window');
  await js(`document.querySelector('[data-act-filter="due"]').click()`);
  await until(`document.querySelectorAll('#actions-body tbody tr').length === 3`, 'three dues');
  const r = await js(`({
    texts: [...document.querySelectorAll('#actions-body .action-text')].map((e) => e.textContent),
    dues: [...document.querySelectorAll('#actions-body .action-due')].map((e) => [e.textContent, e.classList.contains('late')]),
    chip: document.querySelector('[data-act-filter="due"]').classList.contains('late'),
  })`);
  assert.deepEqual(r.texts, ['Send the numbers', 'Book the review', 'Plan the rollout'], 'overdue first (skipped is still yours), then by date; no date said last; done and dateless left out');
  assert.deepEqual(r.dues, [['overdue 3 days', true], ['due tomorrow', false], ['due next sprint', false]]);
  assert.ok(r.chip, 'the Due tab shows there is something overdue');
  await js(`document.querySelector('[data-act="close"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test("overlaps: behind their own button in the agent's detail, not on the page", { skip }, async () => {
  // Two agents in one repo changing the same lines.
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd });
  const origin = path.join(home, 'ov.git');
  const seed = path.join(home, 'ov-seed');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, seed]);
  fs.writeFileSync(path.join(seed, 'app.js'), 'line1\nline2\nline3\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'app');
  git(seed, 'push', '-q', 'origin', 'main');
  const [x, y] = await api('POST', '/agents', { intents: ['Change line two', 'Also change line two'], repo: `file://${origin}` });
  const ready = async (id) => {
    for (let i = 0; i < 200; i++) {
      const a = (await api('GET', '/agents')).find((v) => v.id === id);
      if (a?.workdir && a.status === 'running') return a;
      await sleep(100);
    }
    throw new Error(`agent ${id} not ready`);
  };
  const [rx, ry] = [await ready(x.id), await ready(y.id)];
  fs.writeFileSync(path.join(rx.workdir, 'app.js'), 'line1\nLINE TWO\nline3\n');
  fs.writeFileSync(path.join(ry.workdir, 'app.js'), 'line1\nline 2!\nline3\nline4\n');

  let seen;
  for (let i = 0; i < 200 && !seen?.conflicts?.length; i++) {
    seen = (await api('GET', '/agents')).find((v) => v.id === x.id);
    await sleep(100);
  }
  assert.ok(seen?.conflicts?.length, 'the radar flags them');
  await js(`document.querySelector('#agent-list li[data-id="${x.id}"]').click()`);
  await until(`document.querySelector('#detail-body button[data-act="overlaps"] .count')?.textContent === '1'`, 'the Overlaps button with its count', 20_000);
  assert.equal(await js(`document.querySelectorAll('#detail-body .need').length`), 0, 'no overlap card on the page');
  await js(`document.querySelector('#detail-body button[data-act="overlaps"]').click()`);
  await until(`document.querySelector('#needs-dialog').open && document.querySelector('#needs-title').textContent === ${JSON.stringify(`Overlaps: ${rx.name}`)}`, 'the Overlaps panel');
  const card = await js(`document.querySelector('#needs-body .need')?.textContent ?? ''`);
  assert.match(card, new RegExp(ry.name), 'names the other agent');
  assert.match(card, /app\.js/, 'and the file');
  await js(`document.querySelector('#needs-close').click()`);
  for (const id of [x.id, y.id]) await fetch(`${base}/api/agents/${id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('design layers: from an agent to where its changes sit, out to the system, into a file and its code', { skip }, async () => {
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd });
  const origin = path.join(home, 'dl.git');
  const seed = path.join(home, 'dl-seed');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, seed]);
  fs.mkdirSync(path.join(seed, 'src', 'lib'), { recursive: true });
  fs.mkdirSync(path.join(seed, 'web'), { recursive: true });
  fs.writeFileSync(path.join(seed, 'src', 'lib', 'fmt.js'), 'export function fmt(x) {\n  return x;\n}\n');
  fs.writeFileSync(path.join(seed, 'web', 'app.js'), "import { fmt } from '../src/lib/fmt.js';\nexport function show() {}\n");
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'code');
  git(seed, 'push', '-q', 'origin', 'main');
  const [x] = await api('POST', '/agents', { intents: ['Format money'], repo: `file://${origin}` });
  let a;
  for (let i = 0; i < 200 && !(a?.workdir && a.status === 'running'); i++) {
    a = (await api('GET', '/agents')).find((v) => v.id === x.id);
    await sleep(100);
  }
  fs.appendFileSync(path.join(a.workdir, 'src', 'lib', 'fmt.js'), 'export const money = (x) => x;\n');
  await js(`document.querySelector('#agent-list li[data-id="${x.id}"]').click()`);
  await until(`document.querySelector('#detail-body [data-act="design-map"]')`, 'Where its changes sit, under More');
  await js(`document.querySelector('#detail-body [data-act="design-map"]').click()`);
  const crumbs = `[...document.querySelectorAll('#map-warn .design-crumbs > :is(button, b)')].map((c) => c.textContent).join(' › ')`;
  await until(`document.body.classList.contains('mapping') && ${crumbs} === 'System › src › lib' && document.querySelector('#map-box .design-box.changed')`, 'Map at where its changes are', 15_000, crumbs);
  assert.equal(await js(`document.querySelector('[data-design-agent]').value`), x.id, 'its changes picked');
  assert.equal(await js(`document.querySelector('[data-map-layer="design"]').classList.contains('active')`), true);
  // Architecture is its own button: Logical and Code there, Map keeps Agents, Bugs and Speed.
  const chips = `[...document.querySelectorAll('#map-bar [data-map-layer]')].map((c) => c.dataset.mapLayer).join()`;
  assert.equal(await js(chips), 'logical,design');
  assert.equal(await js(`document.querySelector('#arch-btn').classList.contains('active') && !document.querySelector('#map-btn').classList.contains('active') && location.hash`), '#architecture');
  await js(`document.querySelector('#map-btn').click()`);
  await until(`${chips} === 'agents,bugs,speed' && document.querySelector('#map-btn').classList.contains('active') && location.hash === '#map'`, 'Map on its own views');
  await js(`document.querySelector('#arch-btn').click()`);
  await until(`${crumbs} === 'System › src › lib' && document.querySelector('[data-map-layer="design"].active')`, 'back on Architecture where it was');
  // The browser's Back closes it, and a dialog over the page, instead of leaving the app.
  await js(`history.back()`);
  await until(`!document.body.classList.contains('mapping') && document.querySelector('#map-view').hidden`, 'Back closes Architecture');
  await js(`document.getElementById('about-dialog').showModal()`);
  await js(`history.back()`);
  await until(`!document.getElementById('about-dialog').open`, 'Back closes a dialog');
  // One closed by its own Close, then another opened just after: the step taken back off leaves the new one open.
  for (const delay of [0, 2, 5, 9]) {
    const stays = await js(`await new Promise((done) => { const a = document.getElementById('about-dialog'), b = document.getElementById('readfirst-dialog'); a.showModal(); setTimeout(() => { a.close(); setTimeout(() => { b.showModal(); setTimeout(() => { const ok = b.open; b.close(); setTimeout(() => done(ok), 100); }, 150); }, ${delay}); }, 30); })`);
    assert.equal(stays, true, `opened ${delay} ms after another closed`);
  }
  await js(`document.querySelector('#arch-btn').click()`);
  await until(`${crumbs} === 'System › src › lib' && document.querySelector('[data-map-layer="design"].active')`, 'Architecture again, where it was');
  // Out to the system: web uses what it changed, with an arrow to src.
  await js(`document.querySelector('#map-warn [data-design-at=""]').click()`);
  await until(`${crumbs} === 'System' && document.querySelector('#map-box .design-box.dependent[data-design-at="web"]')`, 'the system, web lit up as using it');
  assert.equal(await js(`document.querySelectorAll('#map-box .design-arrow.risk').length`), 1, 'the arrow from web to what changed');
  // Described by a model: a summary and a line on each box.
  await js(`document.querySelector('[data-design-describe]').click()`);
  await until(`document.querySelector('#map-warn .design-summary') && document.querySelectorAll('#map-box .design-purpose').length === 2`, 'the layer described', 30_000, `({ crumbs: ${crumbs}, button: document.querySelector('[data-design-describe]')?.textContent, purposes: document.querySelectorAll('#map-box .design-purpose').length, boxes: [...document.querySelectorAll('#map-box [data-design-at]')].map((b) => b.dataset.designAt), toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent) })`);
  assert.match(await js(`document.querySelector('#map-warn .design-summary').textContent`), /Fake summary of the whole repository/);
  assert.equal(await js(`document.querySelector('[data-design-describe]').textContent`), 'Describe again');
  // A box's ⋯: ask the agent about it.
  const typeIn = (text) => js(`(() => { const t = document.querySelector('#map-warn [data-design-text]'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await js(`document.querySelector('#map-box [data-design-menu="src/lib"]').click()`);
  await until(`document.querySelector('#map-warn .design-panel [data-design-text]')`, 'the ask panel');
  assert.equal(await js(`document.querySelector('[data-design-to]').value`), x.id, 'to the agent lit up');
  assert.equal(await js(`document.querySelector('#map-box [data-design-at="src/lib"]') !== null`), true, 'still on the system');
  await typeIn('Why is fmt here?');
  await js(`document.querySelector('[data-design-send]').click()`);
  await until(`!document.querySelector('#map-warn .design-panel') && /Asked/.test(document.body.textContent)`, 'asked');
  // Change the design: tap src/lib then web, cut the arrow from web, add a part, drag it onto src/lib.
  await js(`document.querySelector('[data-design-edit]').click()`);
  await until(`document.querySelector('#map-warn .design-editing') && document.querySelector('#map-box [data-design-box="web"]')`, 'changing');
  await js(`document.querySelector('#map-box [data-design-box="src/lib"]').click()`);
  await until(`document.querySelector('#map-box .design-box.picked')`, 'src/lib picked');
  await js(`document.querySelector('#map-box [data-design-box="web"]').click()`);
  await js(`document.querySelector('#map-box .design-hit').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await js(`(() => { const f = document.querySelector('[data-design-new]'); f.elements.name.value = 'cache'; f.requestSubmit(); })()`);
  await until(`document.querySelector('#map-box [data-design-box="new:cache"]')`, 'the new part');
  await js(`(() => {
    const at = (el) => { el.scrollIntoView({ block: 'center' }); const q = el.getBoundingClientRect(); return { clientX: q.left + q.width / 2, clientY: q.top + q.height / 2 }; };
    const from = document.querySelector('#map-box [data-design-box="new:cache"]');
    const to = document.querySelector('#map-box [data-design-box="src/lib"]');
    const a = at(from);
    from.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ...a }));
    const b = at(to);
    to.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, ...b }));
    to.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, ...b }));
  })()`);
  const drawn = `[...document.querySelectorAll('#map-warn .design-changes li')].map((l) => l.firstChild.textContent.trim())`;
  await until(`${drawn}.length === 4`, 'four changes drawn', 5000, drawn);
  assert.deepEqual(await js(drawn), ['src/lib uses web', 'web no longer uses src/lib', 'New part "cache"', 'new "cache" uses src/lib']);
  assert.equal(await js(`document.querySelectorAll('#map-box .design-arrow.cut').length + document.querySelectorAll('#map-box .design-arrow.asked').length`), 3, 'cut and drawn arrows');
  // Written as a request, read and changed before it is sent.
  await js(`document.querySelector('[data-design-preview]').click()`);
  await until(`/^Change the design of/.test(document.querySelector('#map-warn [data-design-text]')?.value ?? '')`, 'the request written');
  assert.match(await js(`document.querySelector('#map-warn [data-design-text]').value`), /4\. The new part "cache" \(`cache`\) should use `src\/lib\/`/);
  await typeIn('Change the design: only point 2, please.');
  await js(`document.querySelector('[data-design-send]').click()`);
  await until(`document.querySelector('#map-warn .design-request') && !document.querySelector('#map-warn .design-editing')`, 'sent and shown with its progress');
  assert.match(await js(`document.querySelector('#map-warn .design-request').textContent`), /Asked[\s\S]*0 of 4 changes in its code now[\s\S]*web no longer uses src\/lib/);
  // The Logical view: the folders and their links, then components found by a model; a box, an arrow, a part opened in the Design view.
  await js(`document.querySelector('[data-map-layer="logical"]').click()`);
  await until(`document.querySelector('#map-box [data-logical-box="c:web"]') && document.querySelector('#map-box [data-logical-box="c:src-lib"].changed')`, 'the folders as components, its change lit up');
  // A route the web page calls, to follow as a feature.
  fs.writeFileSync(path.join(a.workdir, 'src', 'server.js'), "import express from 'express';\nimport { fmt } from './lib/fmt.js';\nconst app = express();\napp.get('/money', (q, r) => r.send(fmt(1)));\n");
  fs.writeFileSync(path.join(a.workdir, 'web', 'page.js'), "export function pay() {\n  return fetch('/money');\n}\n");
  await js(`document.querySelector('[data-logical-describe]').click()`);
  await until(`document.querySelector('#map-box [data-logical-box="c:pages"]') && /Fake system/.test(document.querySelector('#map-warn .design-summary')?.textContent)`, 'components found', 30_000);
  await js(`document.querySelector('#map-box [data-logical-box="c:pages"]').click()`);
  await until(`document.querySelector('#map-warn .logical-panel')`, 'what is in Pages');
  assert.match(await js(`document.querySelector('#map-warn .logical-panel').textContent`), /Pages[\s\S]*What people see[\s\S]*web[\s\S]*Uses[\s\S]*Core formatted money · HTTP: 1 route; imports \(1\)/);
  await js(`[...document.querySelectorAll('#map-box [data-logical-edge]')].find((h) => h.dataset.logicalEdge === JSON.stringify(['c:pages', 'c:core'])).dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await until(`document.querySelector('#map-warn .logical-panel')?.textContent.includes('The code shows: HTTP: 1 route; imports (1)')`, 'the link from Pages to Core');
  assert.match(await js(`document.querySelector('#map-warn .logical-panel').textContent`), /formatted money \(Core → Pages; named by the model\)/);
  // Follow a feature: who calls it, the code it goes through, the components on its path lit.
  await js(`document.querySelector('[data-logical-close]').click()`);
  await js(`(() => { const s = document.querySelector('[data-logical-feature]'); s.value = 'money'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('#map-warn .logical-flow')`, 'the feature followed');
  assert.match(await js(`document.querySelector('#map-warn .logical-flow').textContent`), /money[\s\S]*Called from[\s\S]*web\/page\.js pay\(\)[\s\S]*GET \/money[\s\S]*src\/server\.js GET \/money[\s\S]*src\/lib\/fmt\.js fmt\(\)/);
  assert.equal(await js(`document.querySelectorAll('#map-box .logical-arrow.follow').length`), 1, 'the hop from Pages to Core');
  assert.equal(await js(`document.querySelector('#map-box [data-logical-box="c:core"]').classList.contains('on-path')`), true);
  // The agent made it: marked new, against its code when it started.
  assert.match(await js(`document.querySelector('#map-warn .logical-flow').textContent`), /new\s+\S+ changed it: \+1 route, 3 new/);
  // Change this feature: what should change, written with its flow, read, then sent.
  await js(`document.querySelector('#map-warn [data-logical-change]').click()`);
  await until(`document.querySelector('#map-warn [data-logical-words]')`, 'what should change');
  await js(`(() => { const t = document.querySelector('#map-warn [data-logical-words]'); t.value = 'Show cents too'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await js(`document.querySelector('[data-logical-write]').click()`);
  await until(`/about the feature "money":\\n\\nShow cents too/.test(document.querySelector('#map-warn [data-logical-text]')?.value ?? '')`, 'the request written');
  assert.match(await js(`document.querySelector('#map-warn [data-logical-text]').value`), /- Called from: pay\(\) in `web\/page\.js`/);
  await js(`document.querySelector('[data-logical-send]').click()`);
  await until(`document.querySelector('#map-warn .design-request') && !document.querySelector('#map-warn [data-logical-text]')`, 'sent and kept');
  assert.match(await js(`document.querySelector('#map-warn .design-request').textContent`), /Asked[\s\S]*to change money: Show cents too[\s\S]*Nothing in it has changed in its code yet/);
  await js(`document.querySelector('[data-logical-unfollow]').click()`);
  await until(`!document.querySelector('#map-warn .logical-flow')`, 'no longer followed');
  // Without a feature followed: what the agent's changes touch.
  await until(`document.querySelector('#map-warn .logical-impact')`, 'what its changes touch');
  assert.match(await js(`document.querySelector('#map-warn .logical-impact').textContent`), /new\s+money[\s\S]*Links between components[\s\S]*Pages → Core[\s\S]*now also GET \/money/);
  await js(`document.querySelector('[data-logical-box="c:pages"]').click()`);
  await until(`document.querySelector('#map-warn [data-logical-code="web/app.js"]')`, 'Pages again, its file');
  await js(`document.querySelector('#map-warn [data-logical-code="web/app.js"]').click()`);
  await until(`document.querySelector('[data-map-layer="design"]').classList.contains('active') && document.querySelector('#map-box .design-file')`, 'its file in the Design view');
  // Into web, then its file, then the code.
  await js(`document.querySelector('#map-warn [data-design-at=""]').click()`);
  await until(`document.querySelector('#map-box [data-design-at="web"]')`, 'the system again');
  await js(`document.querySelector('#map-box [data-design-at="web"]').click()`);
  await until(`document.querySelector('#map-box [data-design-at="web/app.js"]')`, 'inside web');
  await js(`document.querySelector('#map-box [data-design-at="web/app.js"]').click()`);
  await until(`document.querySelector('#map-box .design-file')`, 'the file');
  assert.match(await js(`document.querySelector('#map-box .design-file').textContent`), /uses what the agent changed[\s\S]*show[\s\S]*src\/lib\/fmt\.js/);
  await js(`document.querySelector('#map-box [data-design-code]').click()`);
  await until(`!document.body.classList.contains('mapping') && document.querySelector('#term-wrap.coding')`, 'its code open');
  await fetch(`${base}/api/agents/${x.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('OS: this computer and its load, what an open session takes; the running count filters the list', { skip }, async () => {
  const [a] = await api('POST', '/agents', { intents: ['Watch the load'], workdir: home });
  for (let i = 0; i < 100 && (await api('GET', '/agents')).find((v) => v.id === a.id)?.status !== 'running'; i++) await sleep(100);
  await js(`document.querySelector('#os-btn').click()`);
  await until(`document.querySelector('#os-dialog').open && document.querySelector('[data-os-card="cpu"] .value-big')`, 'the OS window');
  await until(`document.querySelector('[data-os-agent="${a.id}"]')`, 'the open session in the list', 15_000);
  const r = await js(`({
    cards: [...document.querySelectorAll('[data-os-card]')].map((c) => c.dataset.osCard),
    big: [...document.querySelectorAll('[data-os-card] .value-big')].map((b) => b.textContent),
    level: document.querySelector('.os-level').textContent,
    facts: [...document.querySelectorAll('.os-facts th')].map((t) => t.textContent),
    procs: document.querySelectorAll('.os-table')[1].querySelectorAll('tbody tr').length,
  })`);
  assert.deepEqual(r.cards, ['cpu', 'memory', 'disk', 'agents']);
  assert.match(r.big[0], /^[\d.]+%$/);
  assert.match(r.big[1], /^[\d.]+%$/);
  assert.match(r.level, /^(Light load|Busy|Heavy load)$/);
  assert.ok(['Name', 'System', 'Processor', 'Memory', 'Up for'].every((f) => r.facts.includes(f)), JSON.stringify(r.facts));
  assert.ok(r.procs > 1, 'the busiest processes');
  // It reads again by itself while open.
  const at = await js(`(await (await fetch('/api/system')).json()).at`);
  await sleep(3500);
  assert.ok((await js(`(await (await fetch('/api/system')).json()).history.length`)) >= 1 && at, 'sampled');
  // The session's name goes to the agent.
  await js(`document.querySelector('[data-os-agent="${a.id}"]').click()`);
  await until(`!document.querySelector('#os-dialog').open && location.hash === '#${a.id}'`, 'the agent opened');

  // "N running" above the list: only the agents with an open session, and back.
  const [b] = await api('POST', '/agents', { intents: ['Stay closed'], workdir: home });
  for (let i = 0; i < 100 && (await api('GET', '/agents')).find((v) => v.id === b.id)?.status !== 'running'; i++) await sleep(100);
  await api('POST', `/agents/${b.id}/stop`);
  const ids = `[...document.querySelectorAll('#agent-list li[data-id]')].map((l) => l.dataset.id)`;
  await until(`${ids}.includes('${b.id}') && ${ids}.includes('${a.id}') && /running/.test(document.querySelector('#running-btn')?.textContent ?? '')`, 'both listed');
  await until(`!(await (await fetch('/api/agents')).json()).find((v) => v.id === '${b.id}').runtime.running`, 'one stopped');
  await js(`document.querySelector('#running-btn').click()`);
  await until(`${ids}.includes('${a.id}') && !${ids}.includes('${b.id}') && document.querySelector('#running-btn').getAttribute('aria-pressed') === 'true'`, 'only the running one');
  await js(`document.querySelector('#running-btn').click()`);
  await until(`${ids}.includes('${b.id}') && document.querySelector('#running-btn').getAttribute('aria-pressed') === 'false'`, 'all again');
  for (const id of [a.id, b.id]) await fetch(`${base}/api/agents/${id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Settings when AI Agent Manager is busy: opens at once, each part fills in when it comes, saves only what changed, and keeps what failed', { skip }, async () => {
  const before = await api('GET', '/prereview');
  // Stands in for a busy daemon: some answers come late, and one save fails.
  await js(`(() => {
    window.__realFetch ??= window.fetch;
    window.__sent = [];
    window.fetch = async (url, opts = {}) => {
      const u = String(url);
      if ((opts.method ?? 'GET') !== 'GET') window.__sent.push((opts.method ?? 'GET') + ' ' + u.replace(location.origin, ''));
      if ((u.endsWith('/api/autonomy') || u.endsWith('/api/cleanup')) && (opts.method ?? 'GET') === 'GET') await new Promise((r) => setTimeout(r, 2500));
      if (u.endsWith('/api/judge') && opts.method === 'PUT') return new Response(JSON.stringify({ error: 'busy, try again' }), { status: 503, headers: { 'content-type': 'application/json' } });
      return window.__realFetch(url, opts);
    };
  })()`);
  try {
    const t0 = Date.now();
    await js(`document.querySelector('#settings-btn').click()`);
    await until(`document.querySelector('#settings-dialog').open`, 'opens at once');
    assert.ok(Date.now() - t0 < 1500, 'the window did not wait for the slow answers');
    assert.equal(await js(`document.querySelector('#settings-save').disabled && document.querySelector('#settings-form').maxRunning.closest('fieldset').disabled`), true, 'the limits wait for what is set now');
    await until(`!document.querySelector('#settings-review').hidden`, 'a quick part filled in already');
    await until(`!document.querySelector('#settings-loading').hidden && /Loading .*open agents.*autonomy|Loading .*autonomy.*open agents/.test(document.querySelector('#settings-loading').textContent)`, 'says what it is still waiting for');
    await until(`!document.querySelector('#settings-save').disabled && !document.querySelector('#settings-autonomy').hidden && document.querySelector('#settings-loading').hidden`, 'the slow parts came');
    // Change two things: the judge (its save fails) and the review rounds.
    await js(`(() => { const f = document.querySelector('#settings-form'); f.judgeOn.checked = !f.judgeOn.checked; f.roundsCritics.value = String(Number(f.roundsCritics.value) === 1 ? 2 : 1); f.requestSubmit(); })()`);
    await until(`!document.querySelector('#settings-error').hidden`, 'the failure shown');
    assert.match(await js(`document.querySelector('#settings-error').textContent`), /Not saved: the AI judge: busy, try again\. The rest is saved/);
    assert.equal(await js(`document.querySelector('#settings-dialog').open`), true, 'the window stays open with the change');
    assert.deepEqual((await js(`window.__sent`)).sort(), ['PUT /api/judge', 'PUT /api/prereview'], 'only what changed was sent');
    await js(`document.querySelector('#settings-cancel').click()`);
  } finally {
    await js(`(() => { if (window.__realFetch) window.fetch = window.__realFetch; })()`);
    await js(`document.querySelector('#settings-dialog').open && document.querySelector('#settings-dialog').close()`);
    await api('PUT', '/prereview', { critics: before.critics });
  }
});

test('review rounds and the AI judge: switches at the top of the inbox, and their numbers in Settings', { skip }, async () => {
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  const bar = `document.querySelector('#inbox-view .inbox-switches')?.textContent.replace(/\\s+/g, ' ')`;
  await until(`/Review rounds off/.test(${bar}) && /AI judge off/.test(${bar})`, 'the switches');
  assert.equal(await js(`document.querySelector('#inbox-view').firstElementChild.className`), 'inbox-switches hint', 'above the cards');
  await js(`document.querySelector('#inbox-view [data-rounds="on"]').click()`);
  await until(`/Review rounds on · 2 critics, up to 4 rounds/.test(${bar})`, 'rounds on');
  // Settings: the same switch, with the numbers.
  await js(`document.querySelector('#inbox-view [data-inbox-settings]').click()`);
  await until(`document.querySelector('#settings-dialog').open && !document.querySelector('#settings-review').hidden && !document.querySelector('#settings-form').judgeOn.closest('label').hidden && !document.querySelector('#settings-save').disabled`, 'Settings');
  assert.equal(await js(`(() => { const f = document.querySelector('#settings-form'); return [f.roundsOn.checked, f.roundsMax.value, f.roundsCritics.value, f.roundsPr.checked, f.judgeOn.checked].join() })()`), 'true,4,2,true,false');
  await js(`(() => { const f = document.querySelector('#settings-form'); f.roundsMax.value = '3'; f.roundsCritics.value = '1'; f.roundsPr.checked = false; f.requestSubmit(); })()`);
  await until(`!document.querySelector('#settings-dialog').open && /Review rounds on · 1 critic, up to 3 rounds/.test(${bar})`, 'saved, and shown in the inbox');
  const saved = await api('GET', '/prereview');
  assert.deepEqual([saved.enabled, saved.rounds, saved.critics, saved.openPr], [true, 3, 1, false]);
  assert.equal((await api('GET', '/judge')).enabled, false, 'the judge was left alone');
  await api('PUT', '/prereview', { enabled: false, rounds: 4, critics: 2, openPr: true });
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test("Screen: off until turned on here, the screen sharing sign-in, the screen drawn, typing sent, and Turn off", { skip }, async (t) => {
  const net = await import('node:net');
  const socks = new Set();
  // A failed check must not leave the stand-in listening: the run would never end.
  t.after(() => {
    for (const s of socks) s.destroy();
    vnc.close();
  });
  // A stand-in screen sharing service (RFB 3.8, password sign-in): a 64x48 screen named Test Mac.
  const keys = [];
  const clicks = []; // [buttons, x, y] while a button is down
  let pointer = null; // [buttons, x, y] as last told
  let conns = 0;
  const vnc = net.createServer((sock) => {
    conns++;
    socks.add(sock);
    let buf = Buffer.alloc(0);
    let step = 'version';
    sock.on('error', () => {});
    sock.on('close', () => conns--);
    sock.write('RFB 003.008\n');
    const need = (n) => {
      if (buf.length < n) return null;
      const out = buf.subarray(0, n);
      buf = buf.subarray(n);
      return out;
    };
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (step === 'version') {
          if (!need(12)) return;
          sock.write(Buffer.from([1, 2])); // one way to sign in: a password
          step = 'security';
        } else if (step === 'security') {
          if (!need(1)) return;
          sock.write(Buffer.alloc(16, 7)); // the challenge
          step = 'response';
        } else if (step === 'response') {
          if (!need(16)) return;
          sock.write(Buffer.from([0, 0, 0, 0])); // accepted
          step = 'init';
        } else if (step === 'init') {
          if (!need(1)) return;
          const name = Buffer.from('Test Mac');
          const head = Buffer.alloc(24);
          head.writeUInt16BE(64, 0);
          head.writeUInt16BE(48, 2);
          Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]).copy(head, 4);
          head.writeUInt32BE(name.length, 20);
          sock.write(Buffer.concat([head, name]));
          step = 'run';
        } else {
          if (!buf.length) return;
          const t = buf[0];
          const size = t === 0 ? 20 : t === 2 ? (buf.length >= 4 ? 4 + 4 * buf.readUInt16BE(2) : Infinity) : t === 3 ? 10 : t === 4 ? 8 : t === 5 ? 6 : t === 6 ? (buf.length >= 8 ? 8 + buf.readUInt32BE(4) : Infinity) : 1;
          const m = need(size);
          if (!m) return;
          if (t === 4 && m[1] === 1) keys.push(m.readUInt32BE(4));
          if (t === 5 && m[1]) clicks.push([m[1], m.readUInt16BE(2), m.readUInt16BE(4)]);
          if (t === 5) pointer = [m[1], m.readUInt16BE(2), m.readUInt16BE(4)];
        }
      }
    });
  });
  await new Promise((r) => vnc.listen(0, '127.0.0.1', r));
  await api('PUT', '/screen/settings', { enabled: false, port: vnc.address().port });

  const body = `document.querySelector('#screen-body').textContent.replace(/\\s+/g, ' ')`;
  await js(`document.querySelector('#screen-btn').click()`);
  await until(`document.querySelector('#screen-dialog').open && /controls the whole computer/.test(${body})`, 'the dialog, off, saying what it gives');
  assert.equal(await js(`document.querySelector('#screen-off').hidden && document.querySelector('#screen-keys').hidden`), true);
  await js(`document.querySelector('[data-screen="on"]').click()`);
  await until(`/Ready/.test(${body}) && !document.querySelector('#screen-off').hidden`, 'on, and ready');
  assert.equal((await api('GET', '/screen')).enabled, true);

  await js(`document.querySelector('[data-screen="connect"]').click()`);
  await until(`document.querySelector('#screen-login input[name="password"]')`, 'the sign-in the service asks for');
  assert.equal(await js(`document.querySelector('#screen-login input[name="username"]')`), null, 'only what it asked for');
  // Typed blind on a phone a password goes wrong easily: it can be shown.
  await js(`document.querySelector('#screen-login [data-screen-show]').click()`);
  assert.equal(await js(`document.querySelector('#screen-login input[name="password"]').type`), 'text');
  await js(`document.querySelector('#screen-login [data-screen-show]').click()`);
  assert.equal(await js(`document.querySelector('#screen-login input[name="password"]').type`), 'password');
  await js(`(() => { const f = document.querySelector('#screen-login'); f.password.value = 'secret'; f.requestSubmit(); })()`);
  await until(`document.querySelector('#screen-state').textContent === 'Connected' && document.querySelector('#screen-view canvas') && !document.querySelector('#screen-view').hidden`, 'the screen');
  await until(`document.querySelector('#screen-name').textContent === 'Test Mac'`, "the computer's name");
  assert.equal(await js(`document.querySelector('#screen-view canvas').width + 'x' + document.querySelector('#screen-view canvas').height`), '64x48');
  assert.deepEqual((await api('GET', '/screen')).viewers.map((v) => v.who), ['this computer']);
  assert.equal(await js(`document.querySelector('#screen-dot').hidden`), true, 'no note for your own view');

  // Zoom draws the screen larger and scrolls it; Move is for getting around without clicking in it.
  const drawn = () => js(`Math.round(document.querySelector('#screen-view canvas').getBoundingClientRect().width)`);
  // The screen is scaled to the dialog a moment after it connects: wait for a size that holds.
  let fit = 0;
  for (let i = 0, last = -1; i < 50 && (fit === 0 || fit !== last); i++) {
    last = fit;
    await sleep(150);
    fit = await drawn();
  }
  assert.ok(fit > 0, 'the screen is drawn');
  assert.equal(await js(`document.querySelector('#screen-move').hidden`), true, 'nothing to move around at Fit');
  await js(`document.querySelector('[data-screen-zoom="1"]').click(); document.querySelector('[data-screen-zoom="1"]').click()`);
  await until(`document.querySelector('#screen-zoom-now').textContent === '200%'`, 'zoomed');
  for (let i = 0; i < 30 && Math.abs((await drawn()) - fit * 2) > 3; i++) await sleep(100);
  await sleep(300); // scrollbars that take room must not change the size afterwards
  assert.ok(Math.abs((await drawn()) - fit * 2) <= 3, `twice as large: ${await drawn()} for ${fit}`);
  assert.equal(await js(`(() => { const v = document.querySelector('#screen-view'); return v.scrollWidth > v.clientWidth && v.scrollLeft > 0; })()`), true, 'scrolls, around the middle');
  assert.equal(await js(`document.querySelector('.screen-pan').hidden`), true, 'a click still goes to the computer');
  await js(`document.querySelector('#screen-move').click()`);
  assert.equal(await js(`!document.querySelector('.screen-pan').hidden && document.querySelector('#screen-move').getAttribute('aria-pressed')`), 'true');
  await js(`document.querySelector('#screen-zoom-now').click()`);
  for (let i = 0; i < 30 && Math.abs((await drawn()) - fit) > 3; i++) await sleep(100);
  assert.equal(await js(`document.querySelector('#screen-zoom-now').textContent + document.querySelector('.screen-pan').hidden + document.querySelector('#screen-move').hidden`), 'Fittruetrue');
  assert.ok(Math.abs((await drawn()) - fit) <= 3, 'back to the whole screen');

  // A click, and a finger's tap, land where they point on the computer's screen.
  const at = await js(`(() => { const r = document.querySelector('#screen-view canvas').getBoundingClientRect(); return { x: r.left + r.width / 4, y: r.top + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
  for (let i = 0; i < 30 && clicks.length < 1; i++) await sleep(100);
  assert.deepEqual(clicks.splice(0).map(([b, x, y]) => [b, Math.round(x / 4), Math.round(y / 4)])[0], [1, 4, 6], 'a click');
  // The sheet noVNC lays over the page while a button is down is gone when it is up: left there, it would take the next click after the dialog closes.
  await until(`getComputedStyle(document.getElementById('noVNC_mouse_capture_elem')).display === 'none'`, 'nothing left over the page');
  await js(`(() => { window.__rings = 0; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.className === 'screen-tap') window.__rings++; }).observe(document.querySelector('#screen-dialog'), { childList: true }); document.querySelector('#screen-type').focus(); })()`);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
  await sleep(60);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await js(`window.__rings`), 1, 'a ring where the tap landed');
  for (let i = 0; i < 30 && clicks.length < 1; i++) await sleep(100);
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  assert.deepEqual(clicks.splice(0).map(([b, x, y]) => [b, Math.round(x / 4), Math.round(y / 4)])[0], [1, 4, 6], 'a tap');
  assert.equal(await js(`document.activeElement.id`), 'screen-type', "the tap left the phone's keyboard open");

  // Pad: the screen as a trackpad, for targets a fingertip covers. It shows once the page was touched.
  const touch = (type, ...points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const settle = async (ok, what) => {
    for (let i = 0; i < 40 && !ok(); i++) await sleep(50);
    assert.ok(ok(), `${what}: pointer ${JSON.stringify(pointer)}, clicks ${JSON.stringify(clicks)}`);
  };
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await settle(() => pointer?.[0] === 0, 'the tap above let go');
  assert.equal(await js(`document.querySelector('#screen-pad').hidden`), false, 'offered after a touch');
  assert.equal(await js(`document.querySelector('.screen-pad').hidden && document.querySelector('.screen-pointer').hidden`), true, 'off until asked for');
  await js(`document.querySelector('#screen-pad').click()`);
  assert.equal(await js(`!document.querySelector('.screen-pad').hidden && !document.querySelector('.screen-pointer').hidden && document.querySelector('#screen-pad').getAttribute('aria-pressed')`), 'true');
  await settle(() => pointer?.[0] === 0 && pointer[1] === 32 && pointer[2] === 24, 'the pointer starts in the middle');
  // A drag moves the pointer and clicks nothing.
  await touch('touchStart', [at.x, at.y]);
  for (let i = 1; i <= 6; i++) {
    await sleep(20);
    await touch('touchMove', [at.x + i * 50, at.y]);
  }
  await touch('touchEnd');
  await settle(() => pointer[1] >= 36 && pointer[2] === 24, 'moved right, not down');
  assert.deepEqual(clicks, [], 'a drag is not a click');
  // The drag's last moves can still be on their way: wait until none arrive and the arrow is drawn where they end.
  const arrowAt = () => js(`(() => { const c = document.querySelector('#screen-view canvas').getBoundingClientRect(); const a = document.querySelector('.screen-pointer').getBoundingClientRect(); return ((a.left - c.left) / c.width) * 64; })()`);
  let arrow = NaN;
  for (let i = 0, last = null; i < 20 && !(pointer === last && Math.abs(arrow - pointer[1]) < 2); i++) {
    last = pointer;
    await sleep(300);
    arrow = await arrowAt();
  }
  const [, px, py] = pointer;
  assert.ok(Math.abs(arrow - px) < 2, `the arrow drawn where the pointer is: ${arrow} for ${px}`);
  // A tap clicks where the pointer is, not under the finger.
  await touch('touchStart', [at.x, at.y]);
  await sleep(40);
  await touch('touchEnd');
  await settle(() => clicks.length === 1 && pointer[0] === 0, 'a tap: pressed and released');
  assert.deepEqual(clicks.splice(0), [[1, px, py]]);
  // Two fingers: a tap is the right button, a drag turns the wheel.
  await touch('touchStart', [at.x, at.y], [at.x + 60, at.y]);
  await sleep(40);
  await touch('touchEnd');
  await settle(() => clicks.length === 1 && pointer[0] === 0, 'a two-finger tap');
  assert.deepEqual(clicks.splice(0), [[4, px, py]]);
  await touch('touchStart', [at.x, at.y], [at.x + 60, at.y]);
  for (let i = 1; i <= 4; i++) {
    await sleep(20);
    await touch('touchMove', [at.x, at.y + i * 20], [at.x + 60, at.y + i * 20]);
  }
  await touch('touchEnd');
  await settle(() => clicks.length >= 2 && pointer[0] === 0, 'the wheel');
  assert.deepEqual([...new Set(clicks.splice(0).map(([b]) => b))], [8], 'fingers down: the page above comes into view');
  // A finger held still holds the button, to drag; lifting lets go.
  await touch('touchStart', [at.x, at.y]);
  await settle(() => pointer[0] === 1, 'held: the button is down');
  await touch('touchMove', [at.x - 200, at.y]);
  await settle(() => pointer[0] === 1 && pointer[1] < px, 'dragged left with it down');
  await touch('touchEnd');
  await settle(() => pointer[0] === 0, 'let go');
  clicks.splice(0);
  await js(`document.querySelector('#screen-pad').click()`);
  assert.equal(await js(`document.querySelector('.screen-pad').hidden && document.querySelector('.screen-pointer').hidden && document.querySelector('#screen-pad').getAttribute('aria-pressed')`), 'false');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });

  // The field for a phone's keyboard, and the keys it lacks.
  await js(`(() => { const t = document.querySelector('#screen-type'); t.value = 'hi'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await js(`document.querySelector('[data-screen-key="esc"]').click()`);
  for (let i = 0; i < 50 && keys.length < 3; i++) await sleep(100);
  assert.deepEqual(keys, [0x68, 0x69, 0xff1b]);
  // Shortcuts from the Keys list: the modifier held, the key, then released.
  assert.match(await js(`document.querySelector('#screen-combo').textContent`), /copy.*paste.*force quit|copy.*paste.*Alt\+F4/s);
  await js(`(() => { const c = document.querySelector('#screen-combo'); c.value = [...c.options].find((o) => o.textContent.includes('copy')).value; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  for (let i = 0; i < 50 && keys.length < 5; i++) await sleep(100);
  const [mod, c] = keys.splice(3);
  assert.ok([0xffeb, 0xffe3].includes(mod) && c === 0x63, `a modifier, then c: ${mod} ${c}`);
  assert.equal(await js(`document.querySelector('#screen-combo').value`), '', 'ready for the next one');
  // Return on a phone's keyboard, however it is reported: as a key, as a line break, or as both (sent once).
  const ret = (how) => js(`(() => { const t = document.querySelector('#screen-type');
    if (${JSON.stringify(how)}.includes('key')) t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    if (${JSON.stringify(how)}.includes('input')) t.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertLineBreak', bubbles: true, cancelable: true })); })()`);
  await ret('key');
  await sleep(150);
  await ret('input');
  await sleep(150);
  await ret('key input');
  for (let i = 0; i < 50 && keys.length < 6; i++) await sleep(100);
  await sleep(300);
  assert.deepEqual(keys.splice(3), [0xff0d, 0xff0d, 0xff0d]);

  // Clip: text to the computer's clipboard and pasted there; what was copied there, fetched.
  const clipFile = path.join(home, 'clipboard.txt');
  assert.equal(await js(`document.querySelector('#screen-clip').hidden`), true);
  await js(`document.querySelector('#screen-clip-btn').click()`);
  assert.equal(await js(`!document.querySelector('#screen-clip').hidden && document.activeElement.id`), 'screen-clip-text');
  await js(`(() => { document.querySelector('#screen-clip-text').value = 'héllo ✓ wörld'; document.querySelector('[data-screen="clip-paste"]').click(); })()`);
  for (let i = 0; i < 50 && keys.length < 5; i++) await sleep(100);
  const [pasteMod, v] = keys.splice(3);
  assert.ok([0xffeb, 0xffe3].includes(pasteMod) && v === 0x76, `paste: a modifier, then v: ${pasteMod} ${v}`);
  assert.equal(fs.readFileSync(clipFile, 'utf8'), 'héllo ✓ wörld', "on the computer's clipboard before the paste");
  assert.equal(await js(`document.querySelector('#screen-clip-text').value`), '', 'ready for the next');
  fs.writeFileSync(clipFile, 'copied on the mac');
  await js(`document.querySelector('[data-screen="clip-get"]').click()`);
  await until(`document.querySelector('#screen-clip-text').value === 'copied on the mac'`, 'what was copied there');
  await js(`document.querySelector('#screen-clip-btn').click()`);
  assert.equal(await js(`document.querySelector('#screen-clip').hidden`), true);

  // The phone's way in (a stream out, POSTs in; no WebSocket there): the same viewer over it.
  assert.equal(
    await js(`await (async () => {
      const { StreamChannel } = await import('/screen.js');
      const { default: RFB } = await import('/vendor/novnc/core/rfb.js');
      const el = document.body.appendChild(document.createElement('div'));
      const r = new RFB(el, new StreamChannel(), { credentials: { password: 'secret' } });
      const how = await new Promise((res) => { r.addEventListener('connect', () => res('connected')); r.addEventListener('disconnect', () => res('disconnected')); });
      r.sendKey(0x7a, null);
      await new Promise((res) => setTimeout(res, 300));
      const size = el.querySelector('canvas').width;
      r.disconnect();
      el.remove();
      return how + ' ' + size;
    })()`),
    'connected 64',
  );
  for (let i = 0; i < 50 && keys.length < 4; i++) await sleep(100);
  assert.equal(keys[3], 0x7a, 'what it sends arrives');
  await until(`(await (await fetch('/api/screen')).json()).viewers.length === 1`, 'that view gone again');

  // Turn off ends the view; closing the dialog leaves nothing connected.
  await js(`document.querySelector('#screen-off').click()`);
  await until(`/controls the whole computer/.test(${body}) && document.querySelector('#screen-view').hidden`, 'off again');
  for (let i = 0; i < 50 && conns; i++) await sleep(100);
  assert.equal(conns, 0, 'the connection to the service is closed');
  await js(`document.querySelector('#screen-dialog [data-screen="close"]').click()`);
  await until(`!document.querySelector('#screen-dialog').open`, 'closed');
  await api('PUT', '/screen/settings', { enabled: false, port: 5900 });
  await new Promise((r) => vnc.close(r));
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Decide: a question arrives with a recommendation, on its inbox card too; doing it; a standing decision then answers the next one', { skip }, async () => {
  await api('PUT', '/judge', { enabled: true });
  const mk = async (intent) => {
    const [a] = await api('POST', '/agents', { intents: [intent], workdir: home });
    await until(`(await (await fetch('/api/agents')).json()).find((v) => v.id === '${a.id}')?.questions?.length === 1`, 'its question', 20_000);
    return a;
  };
  const a = await mk('Pick a store #question');
  // Looked at now, not at the next 20-second round.
  await api('POST', '/advisor/briefs/refresh', { key: '' });
  await until(`document.querySelector('#decide-count').textContent === '1'`, 'one waiting on the button', 20_000);
  await js(`document.querySelector('#decide-btn').click()`);
  await until(`document.querySelector('#decide-dialog').open && document.querySelector('#decide-body .decide-card .decide-rec')`, 'the Decide window with its card');
  const card = await js(`document.querySelector('#decide-body .decide-card').textContent.replace(/\\s+/g, ' ')`);
  assert.match(card, /Postgres or SQLite for the cache\?/);
  assert.match(card, /Recommended Postgres 90% sure/);
  assert.match(card, /Fake reasoning: Postgres\./);
  assert.match(card, /Fake evidence/);
  assert.match(card, /Risk: Fake risk/);
  assert.match(card, /SQLite → Fake consequence of SQLite/);
  assert.match(card, /Try both/);
  await js(`document.querySelector('[data-decide="close"]').click()`);

  // The same recommendation on the inbox card.
  await js(`document.querySelector('.side-tab[data-tab="inbox"], [data-tab="inbox"]').click()`);
  await until(`document.querySelector('#inbox-view [data-need="q:${a.id}:"] .decide-advice, #inbox-view .decide-advice')`, 'the recommendation in the inbox');
  await js(`document.querySelector('#inbox-view .decide-advice [data-decide-apply="0"]').click()`);
  await until(`Object.values((await (await fetch('/api/agents')).json()).find((v) => v.id === '${a.id}').answers ?? {})[0]?.text === 'Postgres'`, 'answered as recommended');
  await until(`document.querySelector('#decide-count').textContent === ''`, 'nothing waiting');
  const log = await api('GET', '/decisions');
  const d = log.items.find((i) => i.agentId === a.id);
  assert.deepEqual([d.decision, d.reason, d.followed, d.by], ['Postgres', 'Fake reasoning: Postgres.', true, 'you']);

  // A standing decision, written in the window; the next agent's question is answered without you.
  await js(`document.querySelector('#decide-btn').click()`);
  await js(`document.querySelector('[data-decide-tab="standing"]').click()`);
  await js(`document.querySelector('[data-decide="add"]').click()`);
  await js(`(() => { const f = document.querySelector('[data-decide-form="standing"]'); f.kind.value = 'question'; f.when.value = 'an agent asks which store to use for the cache'; f.action.value = 'answer'; f.text.value = 'Postgres'; f.requestSubmit(); })()`);
  await until(`document.querySelector('#decide-body .decide-card .decide-rec')?.textContent.includes('an agent asks which store to use for the cache')`, 'the standing decision listed');
  assert.match(await js(`document.querySelector('.decide-autonomy select').value`), /^standing$/, 'only standing decisions act by default');
  const b = await mk('Pick a store again #question');
  await api('POST', '/advisor/briefs/refresh', { key: '' });
  await until(`Object.values((await (await fetch('/api/agents')).json()).find((v) => v.id === '${b.id}').answers ?? {})[0]?.text === 'Postgres'`, 'decided for you', 20_000);
  await js(`document.querySelector('[data-decide-tab="handled"]').click()`);
  await until(`document.querySelector('#decide-body .decide-card')?.textContent.includes('Answered: Postgres')`, 'reported under Handled for you');
  assert.match(await js(`document.querySelector('#decide-body .decide-card').textContent.replace(/\\s+/g, ' ')`), /By your standing decision: when an agent asks which store to use for the cache\./);
  // The other tabs draw.
  for (const t of ['priority', 'tradeoffs', 'lookback', 'waiting']) {
    await js(`document.querySelector('[data-decide-tab="${t}"]').click()`);
    await until(`document.querySelector('[data-decide-tab="${t}"]').classList.contains('active') && document.querySelector('#decide-body .decide-scroll')`, `the ${t} tab`);
  }
  await js(`document.querySelector('[data-decide="close"]').click()`);
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await api('PUT', '/judge', { enabled: false });
  for (const id of [a.id, b.id]) await fetch(`${base}/api/agents/${id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('AI News: release notes summarized, the top labs from a web search, filters, and what is new', { skip }, async () => {
  await js(`document.querySelector('#news-btn').click()`);
  await until(`document.querySelector('#news-dialog').open && document.querySelector('[data-news="refresh"]')`, 'the AI News window');
  await until(`!document.querySelector('[data-news="refresh"]').disabled`, 'not refreshing', 20_000);
  await js(`document.querySelector('[data-news="refresh"]').click()`);
  const titles = `[...document.querySelectorAll('#news-body .news-title')].map((a) => a.textContent)`;
  await until(`${titles}.length === 3 && [...document.querySelectorAll('#news-body .news-summary')].every((p) => !p.classList.contains('hint'))`, 'three entries, each summarized', 30_000);
  const r = await js(`({
    titles: ${titles},
    summaries: [...document.querySelectorAll('#news-body .news-summary')].map((p) => p.textContent),
    day: document.querySelector('#news-body .news-day').textContent,
    chips: [...document.querySelectorAll('[data-news-lab]')].map((c) => c.textContent.replace(/\\s+/g, ' ').trim()),
    links: [...document.querySelectorAll('#news-body .news-links a')].map((a) => a.href),
  })`);
  assert.deepEqual([...r.titles].sort(), ['Faster batches.', 'Grok Fake 9', 'We launched Model One (docs).']);
  assert.ok(r.summaries.includes('Fake summary: Faster batches.') && r.summaries.includes('A fake frontier model from the web search.'), JSON.stringify(r.summaries));
  assert.equal(r.day, 'Today');
  assert.deepEqual(r.chips, ['All 3', 'Anthropic 2', 'xAI 1'], 'the web search adds a lab without release notes here; the old one is left out');
  assert.ok(r.links.includes('https://example.com/batches'), 'its links');

  // On a phone the list scrolls inside the window; it isn't cut off below it.
  await width(390, 320);
  const fit = await js(`(() => {
    const d = document.querySelector('#news-dialog').getBoundingClientRect();
    const l = document.querySelector('#news-body .news-list');
    return { inside: l.getBoundingClientRect().bottom <= d.bottom + 1, scrolls: l.scrollHeight > l.clientHeight && getComputedStyle(l).overflowY === 'auto' };
  })()`);
  assert.deepEqual(fit, { inside: true, scrolls: true }, 'the news list scrolls on a small screen');
  await width(1600);

  // Filters: a lab, then words.
  await js(`document.querySelector('[data-news-lab="xAI"]').click()`);
  await until(`JSON.stringify(${titles}) === '["Grok Fake 9"]'`, 'only xAI');
  await js(`document.querySelector('[data-news-lab="all"]').click()`);
  await js(`(() => { const f = document.querySelector('[data-news-find]'); f.focus(); f.value = 'batch'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`JSON.stringify(${titles}) === '["Faster batches."]' && document.activeElement?.matches('[data-news-find]')`, 'found by words, still typing');
  await js(`(() => { const f = document.querySelector('[data-news-find]'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  // Closing is the first look; what comes after it is new, counted on the button.
  await js(`document.querySelector('[data-news="close"]').click()`);
  await until(`(await (await fetch('/api/news')).json()).seenAt`, 'seen');
  notesMd = notesMd.replace('\n\n', '\n\n* Brand new thing.\n');
  await api('POST', '/news/refresh');
  await until(`document.querySelector('#news-count').textContent === '1'`, 'one new on the button', 30_000);
  await js(`document.querySelector('#news-btn').click()`);
  await until(`[...document.querySelectorAll('#news-body .news-item.new .news-title')].map((a) => a.textContent).join() === 'Brand new thing.'`, 'marked new');
  await js(`document.querySelector('[data-news="close"]').click()`);
  await until(`document.querySelector('#news-count').textContent === ''`, 'the count cleared after looking');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Debug: asked beside the session, the report drawn with its animated diagrams, follow-ups and fixes', { skip }, async () => {
  const a = (await api('GET', '/agents')).find((v) => v.intent === 'Task 2');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('#detail-body button[data-act="debug"]')`, 'the Debug button');
  await js(`document.querySelector('#detail-body button[data-act="debug"]').click()`);
  await until(`!document.querySelector('#side-pane').hidden && document.querySelector('[data-side="debug"]').classList.contains('active') && document.querySelector('[data-debug-text]')`, 'the Debug tab beside the terminal');
  assert.equal(await js(`document.querySelector('[data-debug-form] button.primary').textContent`), 'Debug');
  assert.equal(await js(`Boolean(document.querySelector('[data-debug-fix]'))`), false, 'no fixes to apply before a report');

  // An idea fills the box; what you type instead is what's sent.
  await js(`document.querySelector('[data-debug-idea]').click()`);
  assert.equal(await js(`document.querySelector('[data-debug-text]').value`), 'Unstable at max scale');
  await js(`(() => { const t = document.querySelector('[data-debug-text]'); t.value = 'Imports stall at 500 tenants'; t.form.requestSubmit(); })()`);
  await until(`document.querySelector('.debug-asked summary')?.textContent === 'Asked (1)'`, 'the question listed');
  // The message is long: its end is what's still on screen (lines wrap, so spaces aside).
  await until(`document.querySelector('#terminal .xterm-rows').textContent.replace(/\\s/g, '').includes('whichfixyourecommendfirst.')`, "typed into the agent's session", 20_000);

  // The agent writes its report: it shows here, diagrams drawn and the path animated.
  const dir = path.join(home, 'briefs', a.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'DEBUG.md'), '# Debug: imports at scale\n## Summary\nThe pool runs dry.\n## Code path\n```mermaid\nflowchart LR\n  A["importer.run"] e1@--> B["pool.get"]\n  e1@{ animate: true }\n  classDef fault stroke:#ef4444,stroke-width:3px\n  class B fault\n```\n## Recommended fixes\n1. Raise the pool size.\n');
  await until(`document.querySelector('.debug-report h1')?.textContent === 'Debug: imports at scale'`, 'the report', 20_000);
  await until(`document.querySelector('.debug-report .diagram svg')`, 'its diagram drawn', 20_000);
  assert.ok(await js(`/animat|dash/i.test(document.querySelector('.debug-report .diagram svg').outerHTML)`), 'the path is animated');
  assert.equal(await js(`document.querySelector('[data-debug-form] button.primary').textContent`), 'Ask');
  await until(`/report/.test(document.querySelector('#detail-body button[data-act="debug"]').textContent)`, 'the Debug button says there is a report');

  // What's typed survives the pane redrawing; then the fixes are asked for by name.
  await js(`(() => { const t = document.querySelector('[data-debug-text]'); t.focus(); t.value = '1'; })()`);
  await js(`document.querySelector('[data-debug-fix]').click()`);
  await until(`document.querySelector('.debug-asked summary')?.textContent === 'Asked (2)' && document.querySelector('.debug-asked li:last-child').textContent.trim() === 'fix Apply fixes: 1'`, 'the fix asked for');
  await js(`document.querySelector('#side-chat-close').click()`);
  await until(`!document.querySelector('#side-dialog').open`, 'Close closes the panel');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Reverse engineer: a target and a question beside the session, whether REA is there, the report with its diagram, and building your own', { skip }, async () => {
  const a = (await api('GET', '/agents')).find((v) => v.intent === 'Task 3');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('#detail-body button[data-act="reverse"]')`, 'the Reverse engineer button');
  await js(`document.querySelector('#detail-body button[data-act="reverse"]').click()`);
  await until(`!document.querySelector('#side-pane').hidden && document.querySelector('[data-side="reverse"]').classList.contains('active') && document.querySelector('[data-reverse-text]')`, 'the Reverse tab beside the session');
  assert.equal(await js(`document.querySelector('[data-reverse-form] button.primary').textContent`), 'Investigate');
  assert.equal(await js(`Boolean(document.querySelector('[data-reverse-build]'))`), false, 'nothing to build before a report');
  // REA is not registered here: said, with how to set it up; and what this is for.
  await until(`document.querySelector('.reverse-rea.missing')`, 'REA not found');
  assert.match(await js(`document.querySelector('.reverse-rea.missing').textContent`), /REA was not found[\s\S]*npx rea-agents setup[\s\S]*restart this agent's session/);
  assert.match(await js(`document.querySelector('.reverse-note').textContent`), /software you own or are allowed to analyse/);

  // A question needs a target; with both it goes to the agent's session, rules and all.
  await js(`document.querySelector('[data-reverse-idea]').click()`);
  assert.equal(await js(`document.querySelector('[data-reverse-text]').value`), 'How does search work?');
  await js(`document.querySelector('[data-reverse-form]').requestSubmit()`);
  await sleep(300);
  assert.equal(await js(`document.querySelectorAll('.debug-asked').length`), 0, 'not sent without a target');
  await js(`(() => { document.querySelector('[data-reverse-target]').value = '/Applications/Notes.app'; document.querySelector('[data-reverse-form]').requestSubmit(); })()`);
  await until(`document.querySelector('.debug-asked summary')?.textContent === 'Asked (1)'`, 'the question listed');
  await until(`document.querySelector('#terminal .xterm-rows').textContent.replace(/\\s/g, '').includes('whatyoucouldnotdetermine.')`, "typed into the agent's session", 20_000);
  const sent = (await api('GET', '/agents')).find((v) => v.id === a.id).reverse;
  assert.deepEqual([sent.target, sent.asks.map((x) => [x.kind, x.text])], ['/Applications/Notes.app', [['reverse', 'How does search work?']]]);

  // REA registered in the project's .mcp.json: seen on Check again.
  fs.writeFileSync(path.join(a.workdir, '.mcp.json'), JSON.stringify({ mcpServers: { rea: { command: 'node', args: ['/opt/rea/main.js'] } } }));
  await js(`document.querySelector('[data-reverse-recheck]').click()`);
  await until(`document.querySelector('.reverse-rea.ok')`, 'REA found');
  assert.match(await js(`document.querySelector('.reverse-rea.ok').textContent`), /REA is registered in the project's \.mcp\.json/);
  fs.rmSync(path.join(a.workdir, '.mcp.json'));

  // The agent writes its report: drawn here, the path animated; then our own version is asked for, by part.
  const dir = path.join(home, 'briefs', a.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'REVERSE.md'), '# Reverse engineering: search in Notes\n## Summary\nAn SQLite full-text index.\n## How it works\n```mermaid\nflowchart LR\n  A["SearchBar"] e1@--> B["fts5 query"]\n  e1@{ animate: true }\n  classDef inferred stroke:#f59e0b,stroke-dasharray:4\n  class B inferred\n```\n## Findings\n1. Uses FTS5 (confirmed).\n## Build it\n1. An index table.\n');
  await until(`document.querySelector('.debug-report h1')?.textContent === 'Reverse engineering: search in Notes'`, 'the report', 20_000);
  await until(`document.querySelector('.debug-report .diagram svg')`, 'its diagram drawn', 20_000);
  assert.equal(await js(`document.querySelector('[data-reverse-form] button.primary').textContent`), 'Ask');
  assert.equal(await js(`document.querySelector('[data-reverse-target]').value`), '/Applications/Notes.app', 'the target is remembered');
  await until(`/report/.test(document.querySelector('#detail-body button[data-act="reverse"]').textContent)`, 'the button says there is a report');
  await js(`(() => { const t = document.querySelector('[data-reverse-text]'); t.focus(); t.value = 'the index table'; })()`);
  await js(`document.querySelector('[data-reverse-build]').click()`);
  await until(`document.querySelector('.debug-asked summary')?.textContent === 'Asked (2)' && document.querySelector('.debug-asked li:last-child').textContent.trim() === 'build Build it: the index table'`, 'the build asked for');
  // Security audit on the same agent: nothing named audits the whole project; the report, then fixes by number.
  await js(`document.querySelector('[data-side="security"]').click()`);
  await until(`document.querySelector('[data-security-text]') && !document.querySelector('[data-reverse-target]')`, 'the Security tab');
  assert.equal(await js(`document.querySelector('[data-security-form] button.primary').textContent`), 'Audit');
  // The view says "Loading…" until the agent's audit state has been read.
  await until(`/does not replace a penetration test/.test(document.querySelector('.security-view')?.textContent ?? '')`, 'what an audit is not');
  await js(`document.querySelector('[data-security-form]').requestSubmit()`);
  await until(`document.querySelector('.debug-asked summary')?.textContent === 'Asked (1)' && document.querySelector('.debug-asked li').textContent.trim() === 'The whole project'`, 'the audit asked for');
  fs.writeFileSync(path.join(dir, 'SECURITY-AUDIT.md'), '# Security audit: the whole project\n## Summary\nOne high finding. 0 critical, 1 high, 0 medium, 0 low.\n## Attack surface\n```mermaid\nflowchart LR\n  A["POST /import"] e1@--> B["readFile"]\n  e1@{ animate: true }\n  classDef fault stroke:#ef4444,stroke-width:3px\n  class B fault\n```\n## Findings\n| # | Severity | Title | Where | Status |\n|---|---|---|---|---|\n| 1 | high | Path traversal in import | src/import.js:12 | verified |\n');
  await until(`document.querySelector('.debug-report h1')?.textContent === 'Security audit: the whole project'`, 'the audit report', 20_000);
  await until(`document.querySelector('.debug-report .diagram svg') && document.querySelector('.debug-report table')`, 'its diagram and findings table', 20_000);
  await js(`document.querySelector('[data-security-form]').requestSubmit()`);
  await sleep(300);
  assert.equal(await js(`document.querySelector('.debug-asked summary').textContent`), 'Asked (1)', 'a follow-up says what to look at');
  await js(`(() => { document.querySelector('[data-security-text]').value = '1'; })()`);
  await js(`document.querySelector('[data-security-fix]').click()`);
  await until(`document.querySelector('.debug-asked summary')?.textContent === 'Asked (2)' && document.querySelector('.debug-asked li:last-child').textContent.trim() === 'fix Fix findings: 1'`, 'the fix asked for');
  // Debug on the same agent is its own thing.
  await js(`document.querySelector('[data-side="debug"]').click()`);
  await until(`document.querySelector('[data-debug-text]') && !document.querySelector('[data-reverse-target]')`, 'the Debug tab');
  assert.equal(await js(`document.querySelectorAll('.debug-asked').length`), 0, 'nothing asked there');
  await js(`document.querySelector('#side-chat-close').click()`);
  await until(`!document.querySelector('#side-dialog').open`, 'Close closes the panel');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Usage: the chip by the connection light, every engine with what is used and left, the alert and hold levels, and where new agents start', { skip }, async () => {
  // Nothing read yet: no chip. Then Claude Code's status line writes its numbers (as statusline.js does).
  assert.equal(await js(`document.querySelector('#usage-chip').hidden`), true);
  const soon = Math.floor(Date.now() / 1000) + 2 * 3600 + 60;
  fs.mkdirSync(path.join(home, 'usage'), { recursive: true });
  fs.writeFileSync(path.join(home, 'usage', 'claude.json'), JSON.stringify({ at: new Date().toISOString(), version: '9.9.9', rate_limits: { five_hour: { used_percentage: 86, resets_at: soon }, seven_day: { used_percentage: 41.2, resets_at: soon + 4 * 86400 } } }));
  await until(`!document.querySelector('#usage-chip').hidden && document.querySelector('#usage-chip').textContent === 'Claude Code 5h 86% · wk 41%'`, 'the chip', 40_000);
  assert.equal(await js(`document.querySelector('#usage-chip').classList.contains('warn')`), true, 'past the alert level');
  assert.deepEqual(await js(`[...document.querySelectorAll('#usage-chip .chip-gauge')].map((g) => [g.className, g.firstElementChild.style.width])`), [['chip-gauge busy', '86%'], ['chip-gauge light', '41%']], 'each window a meter');
  await js(`document.querySelector('#usage-chip').click()`);
  await until(`document.querySelector('#usage-dialog').open && document.querySelector('[data-usage-engine="claude"] [data-usage-window="five_hour"]')`, 'the Usage window');
  const r = await js(`({
    five: document.querySelector('[data-usage-window="five_hour"]').textContent.replace(/\\s+/g, ' ').trim(),
    week: document.querySelector('[data-usage-window="seven_day"]').textContent.replace(/\\s+/g, ' ').trim(),
    level: document.querySelector('[data-usage-engine="claude"] .usage-level').textContent,
    head: document.querySelector('[data-usage-engine="claude"] .plan-project-head').textContent.replace(/\\s+/g, ' '),
    bar: document.querySelector('[data-usage-window="five_hour"] .os-meter span').style.width,
    warn: document.querySelector('[data-usage-set="warnAt"]').value,
    hold: document.querySelector('[data-usage-set="holdAt"]').value,
  })`);
  assert.match(r.five, /^5-hour session\s*86% used\s*14% left\s*resets in 2h/);
  assert.match(r.week, /^Week\s*41% used\s*59% left\s*resets in 4 days/);
  assert.deepEqual([r.level, r.bar, r.warn, r.hold], ['Getting close', '86%', '80', 'off']);
  assert.match(r.head, /from Claude Code 9\.9\.9[\s\S]*✓ New agents start here/);

  try {
    // Hold new work at 85%: no new agent on Claude Code, and the reason is said.
    await js(`(() => { const s = document.querySelector('[data-usage-set="holdAt"]'); s.value = '85'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(`document.querySelector('[data-usage-engine="claude"] .usage-level')?.textContent === 'Held for new work'`, 'held');
    const refused = await fetch(`${base}/api/agents`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agentmgr': '1' }, body: JSON.stringify({ intents: ['Held back'], workdir: home }) });
    assert.match((await refused.json()).error, /Claude Code is held for new work: 86% of its 5-hour session limit is used/);
    assert.ok(refused.status >= 400);
    // Another engine is one click away for new agents; then back.
    const other = 'codex';
    await until(`document.querySelector('[data-usage-default="codex"]')`, 'another installed engine is offered');
    await js(`document.querySelector('[data-usage-default="${other}"]').click()`);
    await until(`(await (await fetch('/api/usage')).json()).default === '${other}'`, 'new agents start there');
    await until(`/New agents start here/.test(document.querySelector('[data-usage-engine="${other}"] .plan-project-head')?.textContent ?? '')`, 'marked in the window');
  } finally {
    // Whatever happened above, the tests after this one can start agents.
    await api('PUT', '/usage', { engine: 'claude', holdAt: 'off' });
  }
  await until(`document.querySelector('[data-usage-set="holdAt"]').value === 'off' && document.querySelector('[data-usage-engine="claude"] .usage-level').textContent === 'Getting close'`, 'not held any more');
  // Lean output: off until switched on; then the sessions started from now on trim long command output.
  assert.equal(await js(`document.querySelector('[data-usage-lean]').checked`), false);
  await js(`document.querySelector('[data-usage-lean]').click()`);
  await until(`(await (await fetch('/api/usage')).json()).lean.enabled === true && document.querySelector('[data-usage-lean]')?.checked`, 'lean output on');
  assert.match(await js(`document.querySelector('.usage-lean').textContent`), /Nothing long enough to trim yet/);
  await api('PUT', '/usage', { lean: false });
  await until(`document.querySelector('[data-usage-lean]')?.checked === false`, 'and off again');
  // Read now: a one-word session brings the numbers as they are now, not as the last reply left them.
  await js(`document.querySelector('[data-usage-is-default]').click()`);
  await until(`[...document.querySelectorAll('.toast')].some((t) => /New agents already start on Claude Code/.test(t.textContent))`, 'pressing the engine new agents already start on says so');
  await js(`document.querySelector('[data-usage="refresh"]').click()`);
  await until(`/^5-hour session\\s*12% used\\s*88% left/.test(document.querySelector('[data-usage-window="five_hour"]')?.textContent.replace(/\\s+/g, ' ').trim() ?? '')`, 'a reading taken now', 30_000);
  await until(`document.querySelector('[data-usage="refresh"]').textContent === '↻ Read now' && /from Claude Code 9\\.9\\.10/.test(document.querySelector('[data-usage-engine="claude"] .plan-project-head').textContent)`, 'where it came from');
  await js(`document.querySelector('[data-usage="close"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Skills: the skills Claude Code has here with their scripts flagged, one read, and one removed', { skip }, async () => {
  const dir = path.join(home, 'claude', 'skills', 'pdf');
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: pdf\ndescription: Read and fill PDF forms.\n---\n# Working with PDFs\n\nUse the script.\n');
  fs.writeFileSync(path.join(dir, 'scripts', 'fill.py'), 'print(1)\n');
  await js(`document.querySelector('#skills-btn').click()`);
  await until(`document.querySelector('#skills-dialog').open && document.querySelector('[data-skill="personal/pdf"]')`, 'the Skills window');
  const row = await js(`document.querySelector('[data-skill="personal/pdf"]').textContent.replace(/\\s+/g, ' ').trim()`);
  assert.match(row, /^pdf ?1 script Read .*Remove Read and fill PDF forms\. added by hand ?2 files/);
  assert.equal(await js(`document.querySelector('[data-skills-place="personal"] h3').textContent`), 'Yours (every project)');
  assert.equal(await js(`Boolean(document.querySelector('[data-skill-check="personal/pdf"]'))`), false, 'nothing to check for one added by hand');
  // Read it: its files, and its instructions without the front matter.
  await js(`document.querySelector('[data-skill-show="personal/pdf"]').click()`);
  await until(`document.querySelector('#skills-body .md h1')?.textContent === 'Working with PDFs'`, 'the skill to read');
  assert.match(await js(`document.querySelector('.skills-files').textContent.replace(/\\s+/g, ' ')`), /2 files, 1 of them script.*scripts\/fill\.py .*script/);
  assert.equal(await js(`/name: pdf/.test(document.querySelector('#skills-body .md').textContent)`), false);
  await js(`document.querySelector('[data-skills="back"]').click()`);
  // A repository that is not one is refused before anything is fetched.
  await js(`(() => { const f = document.querySelector('[data-skills-form]'); f.repo.value = 'not a repository'; f.requestSubmit(); })()`);
  await until(`[...document.querySelectorAll('.toast')].some((t) => /Give a repository/.test(t.textContent))`, 'a bad repository refused');
  // Removed: its folder is gone.
  await api('DELETE', '/skills?id=' + encodeURIComponent('personal/pdf'));
  await js(`document.querySelector('[data-skills="refresh"]').click()`);
  await until(`!document.querySelector('[data-skill="personal/pdf"]') && /No skills here/.test(document.querySelector('[data-skills-place="personal"]').textContent)`, 'the skill gone');
  assert.equal(fs.existsSync(dir), false);
  // The history: who removed it, from where.
  await js(`document.querySelector('[data-skills="history"]').click()`);
  await until(`document.querySelector('.skills-history tbody tr')`, 'the skills history');
  assert.match(await js(`document.querySelector('.skills-history tbody tr').textContent.replace(/\\s+/g, ' ')`), /Removed\s*personal\/pdf.*this computer/);
  await width(390);
  assert.ok(await js(`document.querySelector('#skills-dialog').scrollWidth <= document.querySelector('#skills-dialog').clientWidth + 1`), 'the history fits a phone');
  await width(1600);
  await js(`document.querySelector('[data-skills="history-close"]').click()`);
  await until(`document.querySelector('[data-skills-place="personal"]')`, 'back to the skills');
  await js(`document.querySelector('[data-skills="close"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Skills from photos: a draft from two screenshots read with its pictures, the reference one marked, and New agent with it fills the skill in', { skip }, async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const files = [];
  for (const name of ['login.png', 'settings.png']) files.push((await (await fetch(`${base}/api/skills/drafts/upload?name=${name}`, { method: 'POST', headers: { 'x-agentmgr': '1', 'content-type': 'application/octet-stream' }, body: png })).json()).path);
  const d = await api('POST', '/skills/drafts', { files, note: 'Turning on two-factor sign-in' });
  for (let i = 0; i < 100 && (await api('GET', `/skills/drafts/${d.id}`)).status === 'reading'; i++) await sleep(100);
  await js(`document.querySelector('#skills-btn').click()`);
  await until(`document.querySelector('[data-draft-row="${d.id}"]')`, 'the draft in Skills');
  assert.match(await js(`document.querySelector('[data-learn-box] summary').textContent`), /From photos or a video/);
  assert.match(await js(`document.querySelector('[data-draft-row="${d.id}"]').textContent.replace(/\\s+/g, ' ')`), /fake-from-pictures ?ready to read ?2 files, 2 pictures/);
  await js(`document.querySelector('[data-draft-open="${d.id}"]').click()`);
  await until(`document.querySelectorAll('.skills-frames img').length === 2 && [...document.querySelectorAll('.skills-frames img')].every((i) => i.complete && i.naturalWidth === 1)`, 'its pictures shown');
  assert.equal(await js(`document.querySelectorAll('.skills-frames a.is-ref').length`), 1, 'the reference picture marked');
  assert.equal(await js(`document.querySelector('.skills-draft-md h1').textContent`), 'Fake from pictures');
  assert.match(await js(`document.querySelector('.skills-use').textContent.replace(/\\s+/g, ' ')`), /Keep it.*with its 1 picture.*Add skill.*Use it now.*Give to agent.*New agent with it/);
  await width(390);
  assert.ok(await js(`document.querySelector('#skills-dialog').scrollWidth <= document.querySelector('#skills-dialog').clientWidth + 1`), 'the draft fits a phone');
  await width(1600);
  await js(`document.querySelector('[data-draft-act="new"]').click()`);
  await until(`document.querySelector('#new-dialog').open`, 'New agents');
  assert.match(await js(`document.querySelector('#new-form').skills.value`), new RegExp(`skill-drafts/${d.id}/skill/fake-from-pictures$`));
  assert.equal(await js(`document.querySelector('#new-form').skills.closest('details').open`), true);
  await js(`document.querySelector('#new-form').skills.value = ''; document.querySelector('#new-dialog').close()`);
  await api('DELETE', `/skills/drafts/${d.id}`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('For a company in Settings: the model gateway set with its key into the vault, an MCP token shown once, a webhook added and tested', { skip }, async () => {
  await js(`document.querySelector('#settings-btn').click()`);
  const box = `document.querySelector('#company-body')`;
  await until(`document.querySelector('#settings-dialog').open && ${box}.querySelector('[data-company="gateway"]')`, 'the company section');
  assert.match(await js(`${box}.querySelector('[data-company="gateway"]').textContent.replace(/\\s+/g, ' ')`), /Model gateway Off: agents use Claude Code and Codex as they are set up here/);
  // The gateway: its key typed here goes into the vault under its name, never into config.json.
  await js(`(() => { const v = (n, x) => (${box}.querySelector('[name="' + n + '"]').value = x); v('gwUrl', 'http://127.0.0.1:9/llm'); v('gwKeyName', 'BT_GW_KEY'); v('gwKey', 'bt-gw-key-0123456789'); v('gwModels', 'sonnet=acme-sonnet'); v('gwHeaders', 'X-Team: qa'); })()`);
  await js(`${box}.querySelector('[data-gw="save"]').click()`);
  await until(`/On: Claude Code through anthropic/.test(${box}.querySelector('[data-company="gateway"]').textContent)`, 'the gateway on');
  assert.match(await js(`${box}.querySelector('[data-company="gateway"]').textContent.replace(/\\s+/g, ' ')`), /key BT_GW_KEY in the vault/);
  const g = await api('GET', '/gateway');
  assert.deepEqual([g.claude.baseUrl, g.claude.keyThere, g.claude.models.sonnet, g.claude.headers['X-Team']], ['http://127.0.0.1:9/llm', true, 'acme-sonnet', 'qa']);
  assert.equal(fs.readFileSync(path.join(home, 'config.json'), 'utf8').includes('bt-gw-key'), false, 'the key is not in config.json');
  // The MCP server: a token, shown once, with the command to add it.
  await js(`${box}.querySelector('[data-mcp="token"]').click()`);
  await until(`${box}.querySelector('[data-mcp-token]')`, 'the token');
  const token = await js(`${box}.querySelector('[data-mcp-token]').textContent`);
  assert.match(token, /^amcp_/);
  assert.match(await js(`${box}.querySelector('.company-token').textContent`), /claude mcp add --transport http agentmanager http:\/\/127\.0\.0\.1:\d+\/mcp --header "Authorization: Bearer amcp_/);
  // A webhook, tested: nothing listens there, so it says so.
  await js(`(() => { ${box}.querySelector('[name="hookUrl"]').value = 'http://127.0.0.1:9/hook'; ${box}.querySelector('[name="hookEvents"]').value = 'agent.pr, skill.*'; })()`);
  await js(`${box}.querySelector('[data-hook-add]').click()`);
  await until(`${box}.querySelector('[data-hook]')`, 'the webhook listed');
  assert.match(await js(`${box}.querySelector('[data-hook]').textContent.replace(/\\s+/g, ' ')`), /127\.0\.0\.1 http:\/\/127\.0\.0\.1:9\/hook ?agent\.pr, skill\.\* · not signed/);
  await js(`${box}.querySelector('[data-hook-act="test"]').click()`);
  await until(`[...document.querySelectorAll('.toast')].some((t) => /Not delivered/.test(t.textContent))`, 'the test says it was not delivered', 15_000);
  await width(390);
  assert.ok(await js(`document.querySelector('#settings-company').getBoundingClientRect().right <= 390 + 1 && document.querySelector('#settings-company').scrollWidth <= document.querySelector('#settings-company').clientWidth + 1`), 'fits a phone');
  await width(1600);
  // Closed and opened again: the token is not shown again.
  await js(`document.querySelector('#settings-cancel').click()`);
  await js(`document.querySelector('#settings-btn').click()`);
  await until(`document.querySelector('#settings-dialog').open && ${box}.querySelector('[data-company="mcp"]')`, 'open again');
  assert.equal(await js(`Boolean(${box}.querySelector('[data-mcp-token]'))`), false, 'shown once');
  assert.match(await js(`${box}.querySelector('[data-company="mcp"]').textContent`), /HTTP: on at/);
  await js(`document.querySelector('#settings-cancel').click()`);
  await api('PUT', '/gateway', { off: true });
  await api('DELETE', '/mcp-server/token');
  for (const h of (await api('GET', '/webhooks/out')).hooks) await api('DELETE', `/webhooks/out/${h.id}`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Bugs dashboard in the Jira window: the open bugs counted from Jira, by priority and age, created against resolved, each bug with Fix with an agent; fits a phone', { skip }, async () => {
  const http = await import('node:http');
  const day = 86_400_000;
  const issue = (key, f = {}) => ({ key, fields: { summary: `Checkout bug ${key}`, issuetype: { name: 'Bug' }, status: { name: 'To Do' }, priority: { name: 'High' }, labels: [], components: [{ name: 'Checkout' }], created: new Date(Date.now() - 5 * day).toISOString(), ...f } });
  const jira = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const jql = String((b ? JSON.parse(b) : {}).jql ?? '');
      res.setHeader('content-type', 'application/json');
      if (req.url !== '/rest/api/3/search/jql' || !jql.includes('issuetype = Bug')) return res.end(JSON.stringify({ issues: [], isLast: true }));
      const issues = jql.includes('statusCategory != Done') ? [issue('SHOP-7', { priority: { name: 'Highest' } }), issue('SHOP-9', { created: new Date(Date.now() - 100 * day).toISOString(), assignee: { displayName: 'Ana' } })] : jql.includes('created >=') ? [issue('SHOP-7')] : [];
      res.end(JSON.stringify({ issues, isLast: true }));
    });
  });
  await new Promise((r) => jira.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(home, 'jira.json'), JSON.stringify({ site: `http://127.0.0.1:${jira.address().port}`, email: 'me@acme.com', token: 't' }));
  try {
    await js(`document.querySelector('#issues-btn').click()`);
    await until(`document.querySelector('#issues-dialog').open && document.querySelector('[data-issues="bugboard"]')`, 'the Jira window');
    await js(`document.querySelector('[data-issues="bugboard"]').click()`);
    const dlg = `document.querySelector('#issues-dialog')`;
    await until(`${dlg}.querySelectorAll('.bb-tile').length === 4`, 'the dashboard', 15_000);
    assert.deepEqual(await js(`[...${dlg}.querySelectorAll('.bb-tile')].map((t) => t.textContent.replace(/\\s+/g, ' ').trim())`), ['2open', '1unassigned', '0with an agent', '1 / 0created / resolved, 8 weeks']);
    assert.deepEqual(await js(`[...${dlg}.querySelectorAll('.bb-part')].slice(0, 2).map((p) => [...p.querySelectorAll('.bb-row')].map((r) => r.querySelector('.bb-k').textContent + '=' + r.querySelector('.bb-n').textContent))`), [['Highest=1', 'High=1'], ['under a week=1', '1–4 weeks=0', '1–3 months=0', 'over 3 months=1']], 'by priority, in Jira order, and by age');
    assert.deepEqual(await js(`[...${dlg}.querySelectorAll('.bb-bug')].map((b) => b.dataset.bug)`), ['SHOP-7', 'SHOP-9']);
    assert.ok(await js(`Boolean(${dlg}.querySelector('[data-bug="SHOP-7"] [data-bb-fix="backlog"]'))`), 'Fix with an agent on each');
    await width(390);
    assert.ok(await js(`${dlg}.scrollWidth <= ${dlg}.clientWidth + 1`), 'fits a phone');
    await width(1600);
    await js(`${dlg}.querySelector('[data-bb="back"]').click()`);
    await until(`${dlg}.querySelector('[data-issues="bugboard"]')`, 'back to the Jira list');
    await js(`${dlg}.close()`);
  } finally {
    fs.rmSync(path.join(home, 'jira.json'), { force: true });
    jira.close();
  }
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Board: agents as cards by where their work stands, resumed and closed from it; a lane of ports for each in its detail and in OS', { skip }, async () => {
  const running = async (id) => {
    for (let i = 0; i < 100 && (await api('GET', '/agents')).find((v) => v.id === id)?.status !== 'running'; i++) await sleep(100);
  };
  const [a] = await api('POST', '/agents', { intents: ['Board: stay open'], workdir: home });
  const [b] = await api('POST', '/agents', { intents: ['Board: closed one'], workdir: home });
  await running(a.id);
  await running(b.id);
  await api('POST', `/agents/${b.id}/stop`);
  const col = (id) => `document.querySelector('[data-board-card="${id}"]')?.closest('[data-board-col]').dataset.boardCol`;
  await js(`document.querySelector('#board-btn').click()`);
  await until(`document.querySelector('#board-dialog').open && ${col(a.id)} === 'idle' && ${col(b.id)} === 'closed'`, 'the board with both cards');
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-board-col] h3')].map((h) => h.firstChild.textContent.trim())`), ['Starting', 'Working', 'Needs you', 'Waiting', 'In review', 'Done', 'Closed']);
  assert.equal(await js(`Number(document.querySelector('[data-board-col="closed"] h3 .hint').textContent) === document.querySelectorAll('[data-board-col="closed"] [data-board-card]').length`), true, 'the count of a column');
  // Resume from the Closed column; close from Waiting. Each card moves by itself.
  await js(`document.querySelector('[data-board-card="${b.id}"] [data-board-act="start"]').click()`);
  await until(`${col(b.id)} === 'idle'`, 'the resumed one in Waiting', 15_000);
  // (The button is there while its card is in Waiting: a burst of output moves it to Working for a moment.)
  await until(`(document.querySelector('[data-board-card="${a.id}"] [data-board-act="stop"]')?.click(), ${col(a.id)} === 'closed')`, 'the closed one in Closed', 20_000);
  // A drag: onto a column agents reach by themselves it says so; from Closed onto Waiting it resumes.
  const drag = (id, to) => js(`(() => {
    const dt = new DataTransfer();
    const card = document.querySelector('[data-board-card="${id}"]');
    const target = document.querySelector('[data-board-col="${to}"]');
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const lit = target.classList.contains('drop');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    card.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return lit;
  })()`);
  assert.equal(await drag(a.id, 'review'), true, 'the column lights up under the card');
  await until(`[...document.querySelectorAll('.toast')].some((t) => /moves to In review by itself/.test(t.textContent))`, 'why nothing moved');
  assert.equal(await js(col(a.id)), 'closed');
  await drag(a.id, 'idle');
  await until(`['idle', 'working'].includes(${col(a.id)})`, 'resumed by a drag', 15_000);
  // (A session that is producing output is not closed by a drag: wait for it to be quiet.)
  for (let i = 0; i < 20 && (await js(col(b.id))) !== 'closed'; i++) {
    await drag(b.id, 'closed');
    await sleep(750);
  }
  assert.equal(await js(col(b.id)), 'closed', 'closed by a drag');
  // A card opens its agent, whose detail has its lane.
  await js(`document.querySelector('[data-board-card="${a.id}"] b').click()`);
  await until(`!document.querySelector('#board-dialog').open && location.hash === '#${a.id}'`, 'the agent opened');
  const lane = (await api('GET', '/agents')).find((v) => v.id === a.id).laneInfo;
  assert.ok(lane && lane.last - lane.first === 9, JSON.stringify(lane));
  await until(`[...document.querySelectorAll('#detail dl.kv dt')].some((d) => d.textContent === 'Lane' && d.nextElementSibling.textContent.replace(/\\s+/g, ' ').trim() === 'ports ${lane.first}–${lane.last} · names end with ${lane.suffix}')`, 'the lane in its detail');
  // OS: the lane beside the open session, and the switches for lanes.
  await js(`document.querySelector('#os-btn').click()`);
  await until(`document.querySelector('[data-os-agent="${a.id}"]')?.closest('tr').querySelector('.os-ports').textContent.includes('${lane.first}–${lane.last}')`, 'the lane in OS', 15_000);
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-os-lanes]')].map((c) => [c.dataset.osLanes, c.checked])`), [['enabled', true], ['port', true]]);
  await js(`document.querySelector('[data-os-lanes="port"]').click()`);
  await until(`document.querySelector('[data-os-lanes="port"]')?.checked === false && [...document.querySelectorAll('.toast')].some((t) => /PORT is left alone/.test(t.textContent))`, 'PORT off');
  assert.equal((await api('GET', '/lanes')).port, false);
  await js(`document.querySelector('[data-os-lanes="enabled"]').click()`);
  await until(`!document.querySelector('[data-os-lanes="port"]') && document.querySelector('[data-os-lanes="enabled"]').checked === false`, 'lanes off');
  await api('PUT', '/lanes', { enabled: true, port: true });
  await js(`document.querySelector('[data-os="close"]').click()`);
  for (const x of [a, b]) await api('DELETE', `/agents/${x.id}`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Plan: project dates with checklists, the decision log, the tech debt radar, feedback grouped, the trend; Today shows the date and the day around a meeting', { skip }, async () => {
  // A project with an agent at work in its folder, and one that is a git repository.
  for (const n of ['p1', 'p3']) fs.mkdirSync(path.join(home, n));
  const [worker] = await api('POST', '/agents', { intent: 'Plan task', dir: path.join(home, 'p1') });
  for (let i = 0; i < 100 && (await api('GET', '/agents')).find((a) => a.id === worker.id)?.status !== 'running'; i++) await sleep(100);
  const w3 = await api('POST', '/projects', { shortcut: 'pthree', dir: path.join(home, 'p3') });
  const w1 = (await api('GET', '/projects')).find((p) => p.dir === path.join(home, 'p1'));
  assert.ok(w1, 'the agent\'s folder is a project');
  const iso = (days) => {
    const d = new Date(Date.now() + days * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  // Dates: code complete in 3 days with an agent still working is at risk.
  await js(`document.querySelector('#plan-btn').click()`);
  await until(`document.querySelector('#plan-dialog').open && document.querySelector('[data-plan="add"]')`, 'the Plan window');
  await js(`document.querySelector('[data-plan-tab="dates"]').click()`);
  await until(`document.querySelector('[data-plan="add"]') && !document.querySelector('[data-plan="add"]').disabled`, 'projects to add dates for');
  await js(`document.querySelector('[data-plan="add"]').click()`);
  // The window first shows the projects it knew before; the one just made arrives with its refresh.
  await until(`document.querySelector('form[data-plan-dates=""] option[value=${JSON.stringify(w1.shortcut)}]')`, 'the new project in the form', 20_000);
  await js(`(() => { const f = document.querySelector('form[data-plan-dates=""]'); f.project.value = ${JSON.stringify(w1.shortcut)}; f.codeComplete.value = '${iso(3)}'; f.rc.value = '${iso(10)}'; f.ga.value = '${iso(30)}'; f.requestSubmit(); })()`);
  await until(`document.querySelectorAll('.plan-stage').length === 3`, 'the three dates');
  const stages = await js(`[...document.querySelectorAll('.plan-stage')].map((s) => [s.querySelector('b').textContent, s.querySelector('.tag').textContent, s.querySelector('.plan-left').textContent, s.querySelectorAll('.plan-reminder').length])`);
  assert.deepEqual(stages, [['Code complete', 'At risk', 'in 3 days', 5], ['Release candidate', 'On track', 'in 10 days', 5], ['GA', 'On track', 'in 30 days', 5]]);
  assert.match(await js(`document.querySelector('.plan-stage .plan-check.open').textContent`), /1\s*1 agent still working/);
  await until(`document.querySelector('#plan-count').textContent === '1'`, 'one date at risk on the button');
  // One of yours ticked; the dates out of order are refused.
  await js(`document.querySelector('.plan-stage input[type=checkbox]').click()`);
  await until(`document.querySelector('.plan-stage .plan-check.ok input[type=checkbox]')?.checked`, 'ticked');
  await js(`(() => { const f = document.querySelector('form[data-plan-dates]:not([data-plan-dates=""])'); f.rc.value = '${iso(1)}'; f.requestSubmit(); })()`);
  await until(`[...document.querySelectorAll('.toast, #toast')].some((t) => /in order/.test(t.textContent))`, 'refused: the dates go in order');

  // Decisions: one of yours, found by a word.
  await js(`document.querySelector('[data-plan-tab="decisions"]').click()`);
  await until(`document.querySelector('[data-plan-find]')`, 'the decision log');
  await js(`document.querySelector('[data-plan="add"]').click()`);
  await js(`(() => { const f = document.querySelector('[data-plan-decision]'); f.project.value = ${JSON.stringify(w1.shortcut)}; f.title.value = 'Cursor or offset paging'; f.decision.value = 'Offset'; f.why.value = 'Small tables'; f.requestSubmit(); })()`);
  await until(`document.querySelector('.plan-decision b')?.textContent === 'Cursor or offset paging'`, 'the decision listed');
  assert.match(await js(`document.querySelector('.plan-decision').textContent`), /Decided:\s*Offset[\s\S]*Why:\s*Small tables[\s\S]*Added by you/);
  await js(`(() => { const f = document.querySelector('[data-plan-find]'); f.focus(); f.value = 'nothing like it'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`!document.querySelector('.plan-decision') && document.activeElement?.matches('[data-plan-find]')`, 'filtered while typing');
  await js(`document.activeElement.blur()`);

  // Debt: a real repository, one file changed often and tangled.
  const repo = w3.dir;
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: repo });
  git('init', '-q', '-b', 'main');
  for (let i = 1; i <= 5; i++) {
    fs.writeFileSync(path.join(repo, 'importer.js'), `export function run(a) {\n${Array.from({ length: 70 + i }, (_, k) => `          if (a.x${k} && a.y${k}) { a.z += ${k}; } // TODO ${k}`).join('\n')}\n}\n`);
    git('add', 'importer.js');
    git('commit', '-q', '-m', i % 2 ? 'Fix the importer' : 'Importer: more');
  }
  await js(`document.querySelector('[data-plan-tab="debt"]').click()`);
  await until(`document.querySelector('[data-plan-scan="${w3.shortcut}"]') && !document.querySelector('[data-plan-scan="${w3.shortcut}"]').disabled`, 'the project to scan');
  await js(`document.querySelector('[data-plan-scan="${w3.shortcut}"]').click()`);
  await until(`document.querySelector('table.plan-debt code')?.textContent === 'importer.js'`, 'the hot spot', 20_000);
  assert.match(await js(`document.querySelector('table.plan-debt tr').textContent`), /changed 5 times in 90 days · 3 of them fixes/);
  await js(`document.querySelector('[data-plan-notdebt]').click()`);
  await until(`!document.querySelector('table.plan-debt code')`, 'set aside');

  // Feedback: reports pasted for a project, two about the same thing proposed; Not now sets it aside.
  await js(`document.querySelector('[data-plan-tab="feedback"]').click()`);
  await until(`document.querySelector('form[data-plan-feedback] option[value="${w3.shortcut}"]')`, 'the feedback form');
  await js(`(() => { const f = document.querySelector('form[data-plan-feedback]'); f.project.value = '${w3.shortcut}'; f.project.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('[data-plan-fbgithub="${w3.shortcut}"]')`, 'the project picked');
  await js(`(() => { const f = document.querySelector('form[data-plan-feedback]'); f.text.value = 'Import crashes on large CSV files\\nThe CSV import crashed with a big file\\nPlease add an export to PDF'; f.source.value = 'support'; f.requestSubmit(); })()`);
  await until(`document.querySelector('.plan-fb .plan-fb-n')?.textContent === '2×'`, 'the two reports grouped');
  assert.match(await js(`document.querySelector('.plan-fb').textContent`), /2×\s*Problem\s*Import crashes on large CSV files/);
  assert.match(await js(`document.querySelector('.about-fold summary')?.textContent ?? ''`), /Said once · 1/);
  await js(`document.querySelector('[data-plan-fbnot]').click()`);
  await until(`!document.querySelector('[data-plan-fbnot]') && /Added or set aside · 1/.test(document.querySelector('#plan-body').textContent)`, 'set aside');

  // Trend: the weeks of its merged work, or that there is none yet.
  await js(`document.querySelector('[data-plan-tab="trend"]').click()`);
  await until(`/Where each codebase is heading/.test(document.querySelector('#plan-body').textContent)`, 'the trend');
  await js(`document.querySelector('[data-plan="close"]').click()`);

  // Today: the date near the top, and the day planned around a meeting once the calendar is connected.
  await js(`document.querySelector('#today-btn').click()`);
  await until(`document.querySelector('#today-dialog').open && document.querySelector('tr.today-milestone')`, 'the date in Today', 20_000);
  assert.match(await js(`document.querySelector('tr.today-milestone').textContent`), /At risk[\s\S]*Code complete in 3 days[\s\S]*1 agent still working/);
  // The meeting is at 23:50 today: in the day's last half hour there is no free time left before it
  // (and at midnight it is no longer today's), so that part is left out of a run that late.
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < 23 * 60 + 30) {
    await js(`document.querySelector('[data-day="settings"]').click()`);
    await js(`(() => { const f = document.querySelector('[data-day-form]'); f.ics.value = 'http://127.0.0.1:${notes.address().port}/secret/cal.ics'; f.workStart.value = '00:00'; f.workEnd.value = '23:59'; f.requestSubmit(); })()`);
    await until(`document.querySelector('.day-meeting b')?.textContent === 'Design sync'`, 'the meeting', 20_000);
    const dayRows = await js(`({ free: document.querySelectorAll('.day-free').length, about: document.querySelector('.day-meeting [data-day-agent]')?.textContent, head: document.querySelector('.today-day-head').textContent, html: document.querySelector('#today-body').innerHTML.includes('secret') })`);
    assert.ok(dayRows.free >= 1, 'free time before it');
    assert.equal(dayRows.about, 'task-2', 'the agent the meeting names');
    assert.match(dayRows.head, /1 meeting today \(5m\)[\s\S]*Next: Design sync/);
    assert.equal(dayRows.html, false, "the calendar's address isn't shown");
  }
  await js(`document.querySelector('[data-today="close"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Runbooks: written from the code changes of a time frame, read, revised, edited and deleted in Plan', { skip }, async () => {
  // A project that is a git repository with two commits; one names a Jira ticket (Jira is not set up here).
  const repo = path.join(home, 'rb');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: repo });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'config.js'), 'export const retry_limit = 3;\n');
  git('add', '.');
  git('commit', '-q', '-m', 'Add retries');
  fs.writeFileSync(path.join(repo, 'config.js'), 'export const retry_limit = 5;\n');
  git('commit', '-q', '-am', 'SUP-7 Raise retry_limit to 5');
  await api('POST', '/projects', { shortcut: 'rbproj', dir: repo });

  await js(`document.querySelector('#plan-btn').click()`);
  await until(`document.querySelector('#plan-dialog').open && document.querySelector('[data-plan-tab="runbooks"]')`, 'the Plan window');
  await js(`document.querySelector('[data-plan-tab="runbooks"]').click()`);
  await until(`document.querySelector('[data-rb-form="new"] input[name="key"]')`, 'the Runbooks tab, a release ticket first');
  await js(`document.querySelector('[data-rb-source="code"]').click()`);
  await until(`document.querySelector('[data-rb-form="new"] select[name="project"] option[value="rbproj"]')`, 'the project to read');
  await js(`(() => { const f = document.querySelector('[data-rb-form="new"]'); f.project.value = 'rbproj'; f.since.value = '2020-01-01'; f.note.value = 'Cover the retries'; f.requestSubmit(); })()`);
  await until(`document.querySelector('.rb-list .rb-status.ready')`, 'written', 30_000);
  const row = await js(`document.querySelector('.rb-list tr').textContent.replace(/\\s+/g, ' ')`);
  assert.match(row, /Fake runbook for the changes to the code of rb from 2020-01-01 until now/, 'titled by its own heading');
  assert.match(row, /rb: code changes since 2020-01-01 · 2 commits, 1 file /);

  // Read it: the chatter before the title is gone, the table is a table, and the diff reached the model.
  await js(`document.querySelector('[data-rb-open]').click()`);
  await until(`document.querySelector('#rb-doc h1')`, 'the runbook');
  const doc = await js(`({ h1: document.querySelector('#rb-doc h1').textContent, text: document.querySelector('#rb-doc').textContent, table: document.querySelectorAll('#rb-doc table tr').length, h2: [...document.querySelectorAll('#rb-doc h2')].map((h) => h.textContent) })`);
  assert.doesNotMatch(doc.text, /Here you go/);
  assert.match(doc.text, /Written from 0 tickets and 2 commits\./);
  assert.match(doc.text, /Saw the diff of retry_limit\./);
  assert.match(doc.text, /Cover the retries/);
  assert.ok(doc.table >= 2 && doc.h2.includes('To confirm with engineering'), JSON.stringify(doc.h2));

  // Revise with a note, then edit by hand.
  await js(`(() => { const f = document.querySelector('[data-rb-form="revise"]'); f.note.value = 'Add the on-call rota'; f.requestSubmit(); })()`);
  await until(`/Revised\\./.test(document.querySelector('#rb-doc')?.textContent ?? '') && /Add the on-call rota/.test(document.querySelector('#rb-doc').textContent)`, 'revised with the note', 30_000);
  await js(`document.querySelector('[data-rb="edit"]').click()`);
  await until(`document.querySelector('[data-rb-text]')`, 'the editor');
  await js(`(() => { const t = document.querySelector('[data-rb-text]'); t.value = t.value.replace('Check the setting.', 'Check the setting in Admin.'); document.querySelector('[data-rb="save"]').click(); })()`);
  await until(`/Check the setting in Admin\\./.test(document.querySelector('#rb-doc')?.textContent ?? '')`, 'your edit saved');
  const id = (await api('GET', '/runbooks')).items[0].id;
  assert.equal((await api('GET', '/runbooks')).items[0].edited, true);
  const dl = await js(`const rbRes = await fetch('/api/runbooks/${id}?format=markdown'); ({ type: rbRes.headers.get('content-type'), name: rbRes.headers.get('content-disposition'), text: await rbRes.text() })`);
  assert.match(dl.type, /text\/markdown/);
  assert.match(dl.name, /attachment; filename=".*\.md"/);
  assert.match(dl.text, /^# Fake runbook[\s\S]*Check the setting in Admin\./);

  // What can't be written says why: a ticket needs Jira, a time frame needs commits.
  await js(`document.querySelector('[data-rb="back"]').click()`);
  await js(`(() => { const f = document.querySelector('[data-rb-form="new"]'); f.project.value = 'rbproj'; f.since.value = '2000-01-01'; f.until.value = '2000-01-02'; f.requestSubmit(); })()`);
  await until(`/Nothing was committed in rb between 2000-01-01 and 2000-01-02/.test(document.querySelector('.rb-list')?.textContent ?? '')`, 'no commits in the frame', 20_000);
  assert.equal((await fetch(`${base}/api/runbooks`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agentmgr': '1' }, body: JSON.stringify({ source: 'code', project: 'rbproj', since: '2999-01-01' }) })).status, 400, 'a time frame in the future');
  await js(`document.querySelector('[data-rb-source="ticket"]').click()`);
  await js(`(() => { const f = document.querySelector('[data-rb-form="new"]'); f.key.value = 'https://x.atlassian.net/browse/rel-42'; f.requestSubmit(); })()`);
  await until(`/Release ticket REL-42[\\s\\S]*Jira is not set up/.test(document.querySelector('.rb-list')?.textContent ?? '')`, 'Jira is not set up', 20_000);
  for (let n = 3; n > 0; n--) {
    await js(`document.querySelector('[data-rb-remove]:not([disabled])').click()`);
    await until(`document.querySelectorAll('.rb-list tr').length === ${n - 1}`, `${n - 1} left`);
  }
  await js(`document.querySelector('[data-plan="close"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Files: a folder on this computer listed, a file sent into it, a folder opened and a file fetched', { skip }, async () => {
  const dir = path.join(home, 'files-test');
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'logs', 'build.log'), 'built fine');
  fs.writeFileSync(path.join(dir, 'report.txt'), 'the report');
  const names = `[...document.querySelectorAll('#files-list .files-name')].map((n) => n.textContent)`;
  await js(`document.querySelector('#files-btn').click()`);
  await until(`document.querySelector('#files-dialog').open && document.querySelector('#files-path').value`, 'the dialog, at a folder');
  // Typed, a folder is gone to; not this computer's own Downloads in a test.
  await js(`(() => { const p = document.querySelector('#files-path'); p.value = ${JSON.stringify(dir)}; p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
  await until(`JSON.stringify(${names}) === '["logs","report.txt"]'`, 'folders first, then files');
  assert.match(await js(`document.querySelector('#files-note').textContent`), /goes into files-test/);
  // Dropped (or picked) files go into the folder shown, and never over one that is there.
  const drop = (name, text) => js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)})); document.querySelector('#files-dialog').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
  await drop('photo.jpg', 'from the phone');
  await until(`${names}.includes('photo.jpg')`, 'the file sent, in the list');
  assert.equal(fs.readFileSync(path.join(dir, 'photo.jpg'), 'utf8'), 'from the phone');
  await drop('report.txt', 'another');
  await until(`${names}.includes('report (2).txt')`, 'a second one beside the first');
  assert.equal(fs.readFileSync(path.join(dir, 'report.txt'), 'utf8'), 'the report');
  // A folder opens; a file is a download of that file.
  await js(`document.querySelector('#files-list [data-dir]').click()`);
  await until(`JSON.stringify(${names}) === '["build.log"]' && document.querySelector('#files-path').value.endsWith('/logs')`, 'inside logs');
  assert.equal(await js(`await (async () => { const a = document.querySelector('#files-list a'); const r = await fetch(a.href); return a.download + ' | ' + r.headers.get('content-disposition').split(';')[0] + ' | ' + (await r.text()); })()`), 'build.log | attachment | built fine');
  await js(`document.querySelector('#files-up').click()`);
  await until(`${names}.includes('logs')`, 'up again');
  // Reached from the terminal on this computer and from Screen too.
  assert.equal(await js(`document.querySelectorAll('#machine-dialog [data-open-files], #screen-dialog [data-open-files]').length`), 2);
  await js(`document.querySelector('#files-close').click()`);
  await until(`!document.querySelector('#files-dialog').open`, 'closed');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Open Terminal on a phone: a swipe scrolls back through what was printed, and forward again', { skip }, async () => {
  await width(390, 800);
  await js(`document.querySelector('#machine-btn').click()`);
  const rows = `(document.querySelector('#machine-term .xterm-rows')?.textContent ?? '')`;
  await until(`document.querySelector('#machine-dialog').open && document.querySelector('#machine-term .xterm-rows')`, 'the terminal');
  await sleep(1500);
  await js(`document.querySelector('#machine-term textarea').focus()`);
  await send('Input.insertText', { text: `printf 'L%s-\\n' $(seq 1 300)` });
  await key('Enter', 'Enter', 13);
  await until(`${rows}.includes('L300-')`, 'the lines printed', 15_000, `${rows}.slice(-300)`);
  const at = await js(`(() => { const r = document.querySelector('#machine-term').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3 }; })()`);
  const swipe = async (dy) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
    for (let i = 1; i <= 8; i++) {
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y + (dy * i) / 8 }] });
      await sleep(20);
    }
    await sleep(150); // a pause: no flick
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await swipe(240);
  await until(`!${rows}.includes('L300-') && /L2\\d\\d-/.test(${rows})`, 'earlier lines after a swipe down');
  await swipe(-240);
  await until(`${rows}.includes('L300-')`, 'the end again after a swipe up');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  const n = await js(`Number(document.querySelector('#machine-tabs .term-tab.active').dataset.n)`);
  await js(`document.querySelector('#machine-close').click()`);
  await api('POST', '/machine/shell/drop', { n });
  await width(1600);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Inbox, one at a time: a single card with the next after it, stepped through with ‹ › and a swipe; Show all brings the list back', { skip }, async () => {
  const made = await api('POST', '/agents', { intents: ['First, please #ask me', 'Second, please #ask me'], workdir: home });
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  const cards = `document.querySelectorAll('#inbox-view .needs.inbox > .need')`;
  const seen = `[...${cards}].filter((c) => c.offsetParent !== null)`;
  await until(`${cards}.length >= 2`, 'two cards at least', 30_000);
  // Two agents asking the same thing get a card for both as well: wait for a count that holds.
  let total = 0;
  for (let i = 0, last = -1; i < 40 && total !== last; i++) {
    last = total;
    await sleep(700);
    total = await js(`${cards}.length`);
  }
  assert.equal(await js(`${seen}.length`), total, 'the whole list on a wide screen');
  await js(`document.querySelector('#inbox-view [data-inbox-one]').click()`);
  await until(`${seen}.length === 1 && document.querySelector('.inbox-step')`, 'one card');
  // Where the steps are gone, say what the inbox looks like instead of failing on a missing element.
  const nowSrc = `document.querySelector('.inbox-step span') ? document.querySelector('.inbox-step span').textContent + ' ' + ${seen}[0].dataset.need
    : 'no steps: ' + JSON.stringify({ at: location.href, cards: [...${cards}].map((c) => c.dataset.need), hidden: document.querySelector('#inbox-view').hidden, head: document.querySelector('#inbox-view .counts')?.textContent ?? document.querySelector('#inbox-view').textContent.slice(0, 200), open: [...document.querySelectorAll('dialog[open]')].map((d) => d.id) })`;
  const now = () => js(nowSrc);
  const first = await now();
  assert.match(first, new RegExp(`^1 of ${total} `));
  await js(`document.querySelector('[data-inbox-step="1"]').click()`);
  const second = await now();
  assert.match(second, new RegExp(`^2 of ${total} `));
  assert.notEqual(second.split(' ').pop(), first.split(' ').pop(), 'another card');
  // A swipe to the right goes back; one to the left goes on, and round to the first after the last.
  const swipe = async (from, to) => {
    const y = await js(`Math.round(${seen}[0].getBoundingClientRect().top + 20)`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (from + to) / 2, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(100);
  };
  const box = await js(`(() => { const r = document.querySelector('#inbox-view').getBoundingClientRect(); return { left: Math.round(r.left + 30), right: Math.round(r.right - 30) }; })()`);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  // The card drawn a moment after the swipe on a loaded runner: waited for, not read at once.
  const nowIs = (want, what) => until(`(${nowSrc}) === ${JSON.stringify(want)}`, what, 5000, nowSrc);
  await swipe(box.left, box.right);
  await nowIs(first, 'swiped back');
  await swipe(box.right, box.left);
  await nowIs(second, 'swiped on');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  // Reloaded, it is still one at a time, and the last card steps round to the first.
  assert.equal(await js(`localStorage.getItem('agentmgr.inboxOne')`), '1');
  for (let i = 2; i < total; i++) await js(`document.querySelector('[data-inbox-step="1"]').click()`);
  await js(`document.querySelector('[data-inbox-step="1"]').click()`);
  assert.equal(await now(), first, 'round to the first');
  // Answered, a card gives way to the next: still one shown, of one fewer.
  const key = first.split(' ').pop();
  const id = made.map((a) => a.id).find((x) => key.includes(x)) ?? made[0].id;
  await api('POST', `/agents/${id}/stop`);
  await api('DELETE', `/agents/${id}`).catch(() => {});
  await until(`${cards}.length < ${total} && ${seen}.length === (${cards}.length ? 1 : 0)`, 'the next card in its place', 20_000);
  await js(`document.querySelector('#inbox-view [data-inbox-one]')?.click()`);
  await until(`${seen}.length === ${cards}.length && !document.querySelector('.inbox-step')`, 'the whole list again');
  assert.equal(await js(`localStorage.getItem('agentmgr.inboxOne')`), '0');
  for (const a of made) await api('DELETE', `/agents/${a.id}`).catch(() => {});
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Value: the pull requests merged next to the value, by day, week, month, quarter and year', { skip }, async () => {
  await js(`document.querySelector('#value-btn').click()`);
  await until(`document.querySelector('#value-dialog').open && document.querySelector('#value-body .value-cards')`, 'Value, open');
  assert.deepEqual(await js(`[...document.querySelectorAll('#value-body [data-value-period]')].map((b) => b.textContent)`), ['Day', 'Week', 'Month', 'Quarter', 'Year']);
  const card = `[...document.querySelectorAll('#value-body .value-card')].find((c) => c.textContent.startsWith('Pull requests'))`;
  assert.match(await js(`${card}.textContent.replace(/\\s+/g, ' ')`), /^Pull requests\s*0\s*merged · 0 a day/);
  await js(`document.querySelector('#value-body [data-value-period="year"]').click()`);
  await until(`document.querySelector('#value-body [data-value-period="year"].active') && document.querySelectorAll('#value-body .value-bar').length === 5`, 'five years of bars');
  assert.equal(await js(`document.querySelector('#value-body .value-period b').textContent`), String(new Date().getFullYear()));
  assert.match(await js(`document.querySelector('#value-body .value-bar.on').title`), /0 pull requests merged$/);
  assert.equal(await js(`document.querySelector('#value-body .value-bar.on .lbl').textContent`), String(new Date().getFullYear()));
  await js(`document.querySelector('#value-body [data-value-period="week"]').click()`);
  await until(`document.querySelector('#value-body [data-value-period="week"].active')`, 'back to weeks');
  // Agents and you: asked for, eight weeks, saying why yours aren't counted (GitHub is off here). No money in it.
  await js(`document.querySelector('#value-body [data-value="prod"]').click()`);
  await until(`document.querySelectorAll('#value-body table.value-prod tbody tr').length === 8`, 'Agents and you, eight weeks');
  const prod = await js(`document.querySelector('#value-body table.value-prod').closest('#value-body').textContent.replace(/\\s+/g, ' ')`);
  assert.match(prod, /Agents and you 0 merged in 8 weeks: 0 by agents here, 0 by you with an AI assistant[^.]*, 0 by hand\./);
  assert.match(prod, /Your own pull requests aren't counted: GitHub is off here \(AGENTMGR_NO_GH\)/);
  assert.deepEqual(await js(`[...document.querySelectorAll('#value-body table.value-prod th')].map((th) => th.textContent)`), ['Week', 'Agents', 'No PR', 'You with AI', 'By hand', "Agents' share", 'You reviewed']);
  assert.doesNotMatch(await js(`document.querySelector('#value-body table.value-prod').textContent`), /\$/);
  await js(`document.querySelector('#value-dialog').close()`);
});

test('Hold: one press holds what goes on by itself, a bar says so on every view and on a phone, an agent cannot; Release lets it go on', { skip }, async () => {
  assert.equal(await js(`document.querySelector('#hold-btn').textContent`), '⏸ Hold');
  assert.ok(await js(`document.querySelector('#hold-banner').hidden`));
  await js(`document.querySelector('#hold-btn').click()`);
  await until(`!document.querySelector('#hold-banner').hidden && document.querySelector('#hold-btn').classList.contains('on')`, 'held');
  assert.equal((await api('GET', '/hold')).on, true);
  assert.match(await js(`document.querySelector('#hold-banner').textContent.replace(/\\s+/g, ' ')`), /^On hold, set .* ago\. Nothing starts, lands or is sent for you by itself: .* Running agents keep working; .* Release$/);
  assert.equal(await js(`document.querySelector('#hold-btn').textContent`), '▶ Release');
  // An agent can't release it.
  const r = await fetch(`${base}/api/hold`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agentmgr': '1', 'x-agentmgr-agent': 'x' }, body: JSON.stringify({ on: false }) });
  assert.equal(r.status, 403);
  // Set elsewhere (the phone, the CLI): this page follows.
  await api('PUT', '/hold', { on: false });
  await until(`document.querySelector('#hold-banner').hidden && !document.querySelector('#hold-btn').classList.contains('on')`, 'released from elsewhere');
  await api('PUT', '/hold', { on: true });
  await until(`!document.querySelector('#hold-banner').hidden`, 'held from elsewhere');
  await width(390);
  assert.ok(await js(`(() => { const b = document.querySelector('#hold-banner').getBoundingClientRect(), h = document.querySelector('#hold-btn').getBoundingClientRect(); return b.left >= 0 && b.right <= 390 && h.width > 0 && h.right <= 390 && document.documentElement.scrollWidth <= 390; })()`), 'the bar and the switch fit a phone');
  await width(1600);
  await js(`document.querySelector('#hold-banner [data-hold-release]').click()`);
  await until(`document.querySelector('#hold-banner').hidden`, 'released');
  assert.equal((await api('GET', '/hold')).on, false);
});

test('Preview, the mic and ready worktrees: one press opens what an agent runs; a mic in the text box you are in; ⚙ on a project', { skip }, async () => {
  const dir = path.join(fs.realpathSync(home), 'pv');
  fs.mkdirSync(dir, { recursive: true });
  await api('POST', '/projects', { shortcut: 'pv', dir });
  const [a] = await api('POST', '/agents', { intents: ['Preview it'], dir });
  let ag;
  for (let i = 0; i < 100 && (ag = (await api('GET', '/agents')).find((v) => v.id === a.id))?.status !== 'running'; i++) await sleep(100);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`[...document.querySelectorAll('#detail-body button')].some((x) => x.textContent.trim() === 'Open terminal')`, 'Open terminal');
  await js(`[...document.querySelectorAll('#detail-body button')].find((x) => x.textContent.trim() === 'Open terminal').click()`);
  await until(`!document.querySelector('#term-wrap').hidden && !document.querySelector('#preview-open').disabled`, 'the agent open, Preview offered');
  // Nothing listens yet: the address box, and why.
  await js(`document.querySelector('#preview-open').click()`);
  await until(`document.querySelector('#browser-new').classList.contains('active')`, 'the address box');
  await until(`[...document.querySelectorAll('.toast')].some((t) => /Nothing of this agent listens on a port yet/.test(t.textContent))`, 'told why');
  // A dev server in its lane: one press opens it, a second goes back to the same tab.
  const http = await import('node:http');
  const dev = http.createServer((q, r) => r.end('<title>dev</title>hello'));
  await new Promise((r) => dev.listen(ag.laneInfo.first, '127.0.0.1', r));
  try {
    await js(`document.querySelector('#preview-open').click()`);
    await until(`/\\/browser:\\d+$/.test(location.hash)`, 'a browser tab');
    const now = async () => (await api('GET', '/agents')).find((v) => v.id === a.id);
    const tabs = (await now()).browsers;
    assert.deepEqual(tabs.map((t) => t.url.replace(/\/$/, '')), [`http://localhost:${ag.laneInfo.first}`]);
    await js(`document.querySelector('.term-tab[data-kind="claude"]').click()`);
    await js(`document.querySelector('#preview-open').click()`);
    await until(`location.hash.endsWith('/browser:${tabs[0].n}')`, 'the same tab again');
    assert.equal((await now()).browsers.length, 1);
    // The address box offers it as listening now.
    await js(`document.querySelector('#browser-new').click()`);
    await until(`/Listening now:/.test(document.querySelector('#browser-suggest').textContent)`, 'listening now, suggested');
  } finally {
    dev.close();
  }
  // The mic: on the text box you are in (where this browser can hear), not in the terminal.
  if (await js(`Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)`)) {
    await until(`document.querySelector('#detail-body textarea.notes')`, "the agent's notes");
    // A page without the window's focus gets no focus events; a person's tap gives it the focus.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    // The terminal, still connecting, can take the focus back: put it on the notes until it stays.
    const notesBox = `document.querySelector('#detail-body textarea.notes')`;
    await until(`(document.activeElement === ${notesBox} || (${notesBox}.focus(), false)) && !document.querySelector('.dictate-mic').hidden`, 'the mic by the notes', 10_000, `JSON.stringify({ active: document.activeElement?.tagName + '.' + document.activeElement?.className, style: document.querySelector('.dictate-mic').style.cssText, focus: document.hasFocus() })`);
    assert.ok(await js(`(() => { const m = document.querySelector('.dictate-mic').getBoundingClientRect(), b = document.querySelector('#detail-body textarea.notes').getBoundingClientRect(); return m.right <= b.right + 1 && m.bottom <= b.bottom + 1 && m.left >= b.left - 1; })()`), await js(`JSON.stringify([document.querySelector('.dictate-mic').getBoundingClientRect(), document.querySelector('#detail-body textarea.notes').getBoundingClientRect()])`));
    // Left for the terminal's own box: no mic there.
    await js(`document.querySelector('.term-tab[data-kind="claude"]').click()`);
    await until(`document.activeElement?.classList.contains('xterm-helper-textarea') || (document.querySelector('.xterm-helper-textarea').focus(), false)`, 'in the terminal');
    await until(`document.querySelector('.dictate-mic').hidden`, 'not in the terminal');
    await send('Emulation.setFocusEmulationEnabled', { enabled: false });
  }
  // ⚙ on the project: its setup command and one kept ready.
  await js(`location.hash = ''`);
  const sc = 'pv';
  const order = await js(`document.querySelector('#list-order').value`);
  await js(`(() => { const o = document.querySelector('#list-order'); o.value = 'project'; o.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('[data-ready-project="pv"]')`, 'the ⚙ on its project');
  await js(`document.querySelector('[data-ready-project="${sc}"]').click()`);
  await until(`document.querySelector('.ready-dialog').open && document.querySelector('.ready-dialog input[name="setup"]')`, 'the ready dialog');
  await js(`(() => { const f = document.querySelector('.ready-form'); f.setup.value = 'npm ci'; f.requestSubmit(); })()`);
  await until(`!document.querySelector('.ready-dialog').open`, 'saved');
  assert.equal((await api('GET', '/projects')).find((p) => p.shortcut === sc).setup, 'npm ci');
  await js(`(() => { const o = document.querySelector('#list-order'); o.value = ${JSON.stringify(order)}; o.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await fetch(`${base}/api/projects/pv`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  await fetch(`${base}/api/agents/${a.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
});

test('Your time in Results: a click of yours is counted, a script\'s is not; the agents\' time beside it', { skip }, async () => {
  // A click of an earlier test counts for a few seconds more (the browser's user activation).
  await until(`!navigator.userActivation.isActive`, 'no click of yours in the last seconds', 10_000);
  const before = (await api('GET', '/your-time?days=7')).total.you;
  // Opened by the page itself (no click of yours): not your time.
  await js(`document.querySelector('#spend-btn').click()`);
  await until(`document.querySelector('#spend-dialog').open && document.querySelector('#yourtime-body').textContent`, 'Results, open');
  assert.equal((await api('GET', '/your-time?days=7')).total.you, before);
  // Emptied, so what is waited for below is the answer to the clicked opening (asked as your click),
  // not what the first opening left.
  await js(`document.querySelector('#spend-dialog').close(); document.querySelector('#yourtime-body').textContent = ''`);
  // Opened by your click.
  await send('Runtime.evaluate', { expression: `document.querySelector('#spend-btn').click()`, userGesture: true });
  await until(`document.querySelector('#spend-dialog').open && /your time/.test(document.querySelector('#yourtime-body').textContent)`, 'Your time, filled');
  const y = await api('GET', '/your-time?days=7');
  assert.ok(y.total.you > before, 'your click counted');
  assert.match(await js(`document.querySelector('#yourtime-body .kpis').textContent.replace(/\\s+/g, ' ')`), /agent hours for each of yours.*your time.*of yours per merged PR.*agents needed you.*agents idle/);
  await js(`document.querySelector('#spend-dialog').close()`);
});

test('Weekly summary: opened from the Work record, last week and this week so far, copied and saved', { skip }, async () => {
  await js(`document.querySelector('#worklog-btn').click()`);
  await until(`document.querySelector('#worklog-dialog').open`, 'the Work record');
  await js(`document.querySelector('#weekly-open').click()`);
  const wd = `document.querySelector('#weekly-dialog')`;
  await until(`${wd}.open && ${wd}.querySelector('.weekly-md h1')`, 'the summary');
  assert.match(await js(`${wd}.querySelector('.weekly-md h1').textContent`), /^Weekly summary: /);
  assert.deepEqual(await js(`[...${wd}.querySelectorAll('#weekly-tabs .chip')].map((c) => [c.textContent, c.classList.contains('active')])`), [['Week', true], ['Month', false], ['Quarter', false], ['Last week', true], ['This week so far', false]]);
  await js(`${wd}.querySelector('[data-weekly-kind="month"]').click()`);
  await until(`/^Monthly summary: /.test(${wd}.querySelector('.weekly-md h1')?.textContent ?? '') && ${wd}.querySelector('[data-weekly-current="1"]').textContent === 'This month so far'`, 'the month');
  await js(`${wd}.querySelector('[data-weekly-kind="week"]').click()`);
  await until(`/^Weekly summary: /.test(${wd}.querySelector('.weekly-md h1')?.textContent ?? '')`, 'the week again');
  assert.match(await js(`${wd}.querySelector('.weekly-md').textContent`), /the week as it ended/);
  await js(`${wd}.querySelector('[data-weekly-current="1"]').click()`);
  await until(`/the week so far/.test(${wd}.querySelector('.weekly-md')?.textContent ?? '')`, 'this week so far');
  assert.match(await js(`${wd}.querySelector('#weekly-note').textContent`), /Nothing is sent from here\./);
  await js(`${wd}.querySelector('[data-weekly="save"]').click()`);
  await until(`/^Saved as .*weekly-\\d{4}-\\d\\d-\\d\\d\\.md\\./.test(${wd}.querySelector('#weekly-note').textContent)`, 'saved on this computer');
  const file = (await api('GET', '/weekly?current=1')).file;
  assert.match(fs.readFileSync(file, 'utf8'), /^# Weekly summary: /);
  await width(390);
  assert.ok(await js(`${wd}.getBoundingClientRect().right <= 390 && ${wd}.scrollWidth <= ${wd}.clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`${wd}.querySelector('[data-weekly="close"]').click()`);
  await js(`document.querySelector('#worklog-dialog').close()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Quality: the share of merged pull requests that held up, why each did not, Not a problem and back, only the problems, by year', { skip }, async () => {
  await js(`document.querySelector('#quality-btn').click()`);
  await until(`document.querySelector('#quality-dialog').open && document.querySelector('#quality-body .value-cards')`, 'Quality, open');
  const cards = () => js(`Object.fromEntries([...document.querySelectorAll('#quality-body .value-card')].map((c) => [c.children[0].textContent, c.children[1].textContent + ' | ' + (c.children[2]?.textContent ?? '')]))`);
  const c = await cards();
  assert.equal(c['Held up'], '33% | 1 of 3 looked at; 1 still watched');
  assert.equal(c['Problems after the merge'], '2 | 67% of those looked at');
  assert.deepEqual([c.Reverted.split(' | ')[0], c['Fixed afterwards'].split(' | ')[0], c['Checks failed'].split(' | ')[0]], ['1', '1', '0']);
  assert.equal(c['Changes requested'], '33% | by a reviewer, before the merge (1)');
  assert.equal(c['Opened to merged'], '3h | median');
  // Track record: what was said as they merged against what held, and the level the project's record supports.
  await api('PUT', '/autonomy', { project: 'Shop', level: 'pr' });
  await js(`document.querySelector('#quality-body [data-quality-mode="record"]').click()`);
  await until(`document.querySelector('#quality-body .rec-table')`, 'the track record');
  const rc = await cards();
  assert.deepEqual([rc['Held up'], rc['Said by the agents'], rc['Not settled yet']], ['0% | 0 of 2 settled pull requests', '93% | their own confidence, on average; 0% of those held up', '2 | still watched, or not looked at']);
  const recRows = () => js(`[...document.querySelectorAll('#quality-body .rec-table tbody tr')].map((r) => [...r.children].map((td) => td.textContent.replace(/\\s+/g, ' ').trim()).join(' | '))`);
  const rr = await recRows();
  assert.ok(rr.includes('90 to 100% | 0 of 2 | 0% | 93% | too few to say'), rr.join('\n'));
  assert.ok(rr.includes('Ready to approve | 0 of 1 | 0% | too few to say') && rr.includes('Tests tested: a break not noticed | 0 of 1 | 0% | too few to say') && rr.includes('claude · opus | 0 of 2 | 0% | too few to say') && rr.includes('Run to pull request | 0 of 2 | 0% | too few to say'), rr.join('\n'));
  assert.ok(rr.some((x) => /^Shop \| 0 of 2 \| 0% \| Run to pull request \| The record supports Agree, then run ?2 of its last 2 merged pull requests did not hold up \| Set Agree, then run ?Use the default$/.test(x)), rr.join('\n'));
  await js(`document.querySelector('#quality-body [data-record-level="run"]').click()`);
  await until(`document.querySelector('#quality-body [data-record-level="ask"]')`, 'set, and the next step down offered');
  assert.deepEqual((await api('GET', '/autonomy')).projects, { Shop: 'run' });
  await js(`document.querySelector('#quality-body [data-record-level="default"]').click()`);
  await until(`!document.querySelector('#quality-body [data-record-level]')`, 'the default again: nothing below Ask me');
  assert.deepEqual((await api('GET', '/autonomy')).projects, {});
  await width(390);
  assert.ok(await js(`document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('#quality-body .value-card, #quality-body .issues-scroll')].every((el) => el.getBoundingClientRect().right <= 390)`), 'the record fits a phone');
  await width(1600);
  await js(`document.querySelector('#quality-body [data-quality-mode="after"]').click()`);
  await until(`document.querySelector('#quality-body .quality-items')`, 'back to After the merge');
  assert.match(await js(`document.querySelector('#quality-body .value-period').textContent`), /4 pull requests from agents merged · 1 not looked at yet/);
  assert.match(await js(`document.querySelector('#quality-body').textContent`), /GitHub is not asked on this computer/);
  const rows = () => js(`[...document.querySelectorAll('#quality-body .quality-items tbody tr')].map((r) => [r.children[1].querySelector('a').textContent, r.children[2].textContent.trim(), r.children[3].textContent.replace(/\\s+/g, ' ').trim()])`);
  const byName = async (n) => (await rows()).find((r) => r[0].startsWith(`#${n} `));
  assert.deepEqual(await byName(71), ['#71 Cache prices', 'Fixed afterwards', '#75 Fix stale prices same file: src/cache.js']);
  assert.deepEqual(await byName(72), ['#72 Export orders', 'Reverted', 'Reverted by #76 Revert "Export orders"']);
  assert.deepEqual((await byName(73)).slice(0, 2), ['#73 Faster search', 'Fine so far']);
  assert.deepEqual(await byName(74), ['#74 New footer', 'Not looked at', 'GitHub is not asked here']);
  assert.equal(await js(`document.querySelector('#quality-body .value-bar.on').title.replace(/^.*?: /, '')`), '4 merged, 2 with a problem, 33% held up');
  // Not a problem: the fix was about something else. It counts as held up, marked as yours; Undo takes it back.
  const btn = (n, label) => `[...document.querySelectorAll('#quality-body .quality-items tbody tr')].find((r) => r.textContent.includes('#${n} ')).querySelector('button[data-quality-mark]')`;
  assert.equal(await js(`${btn(71)}.textContent`), 'Not a problem');
  await js(`${btn(71)}.click()`);
  await until(`${btn(71)}?.textContent === 'Undo'`, 'marked as not a problem');
  assert.deepEqual(await byName(71), ['#71 Cache prices', 'Held up ✎', 'You said so']);
  assert.equal((await cards())['Held up'], '67% | 2 of 3 looked at; 1 still watched');
  // Only the ones with a problem.
  await js(`document.querySelector('#quality-body [data-quality-only]').click()`);
  await until(`document.querySelectorAll('#quality-body .quality-items tbody tr').length === 1`, 'only the reverted one');
  assert.equal((await rows())[0][0], '#72 Export orders');
  await js(`document.querySelector('#quality-body [data-quality-only]').click()`);
  await until(`document.querySelectorAll('#quality-body .quality-items tbody tr').length === 4`, 'all four again');
  await js(`${btn(71)}.click()`);
  await until(`${btn(71)}?.textContent === 'Not a problem'`, 'back to what was found');
  // It was a problem nothing here saw.
  assert.equal(await js(`${btn(73)}.textContent`), 'It was a problem');
  await js(`${btn(73)}.click()`);
  await until(`${btn(73)}?.textContent === 'Undo'`, 'marked as a problem');
  assert.equal((await cards())['Problems after the merge'], '3 | 100% of those looked at');
  await js(`${btn(73)}.click()`);
  await until(`${btn(73)}?.textContent === 'It was a problem'`, 'and back');
  // By year; the watch days saved.
  await js(`document.querySelector('#quality-body [data-quality-period="year"]').click()`);
  await until(`document.querySelector('#quality-body [data-quality-period="year"].active') && document.querySelectorAll('#quality-body .value-bar').length === 5`, 'five years of bars');
  assert.equal(await js(`document.querySelector('#quality-body .value-period b').textContent`), String(new Date().getFullYear()));
  await js(`(() => { const f = document.querySelector('[data-quality-settings]'); f.watchDays.value = '21'; f.requestSubmit(); })()`);
  await until(`document.querySelector('[data-quality-settings]').watchDays.value === '21' && document.querySelector('#quality-body').textContent.includes('within 21 days')`, 'the watch days saved');
  assert.equal((await api('GET', '/quality')).settings.watchDays, 21);
  await api('PUT', '/quality', { watchDays: 14 });
  await js(`document.querySelector('#quality-body [data-quality-period="week"]').click()`);
  await until(`document.querySelector('#quality-body [data-quality-period="week"].active')`, 'back to weeks');
  await js(`document.querySelector('#quality-dialog').close()`);
  // The shortcut opens it too (from the page, not a terminal left with the keyboard).
  await js(`document.activeElement?.blur()`);
  await key('KeyQ', 'Q', 81, 8);
  await until(`document.querySelector('#quality-dialog').open`, 'opened with Q');
  await js(`document.querySelector('#quality-dialog').close()`);
});

test('Standards, in Quality: a proposed lesson worded and accepted, one of your own, a high-risk path, and the checks of the bar', { skip }, async () => {
  await js(`document.querySelector('#quality-btn').click()`);
  await until(`document.querySelector('#quality-dialog').open && document.querySelector('#quality-body [data-quality-mode="standards"] .badge')?.textContent === '1'`, 'Quality, with one lesson proposed');
  await js(`document.querySelector('#quality-body [data-quality-mode="standards"]').click()`);
  await until(`document.querySelector('#quality-body .std-proposed')`, 'Standards, open');
  const repo = async () => (await api('GET', '/standards')).repos.find((r) => r.name === 'acme/shop');
  assert.equal(await js(`document.querySelector('#quality-body [data-std-repo]').selectedOptions[0].textContent`), 'acme/shop (1 proposed)');
  assert.equal(await js(`document.querySelector('#quality-body .std-proposed .hint').textContent`), '#72 Export orders · Reverted by #76 Revert "Export orders"');
  // Not worded yet: Accept asks for the words. Worded: it joins the lessons, and the badge goes.
  await js(`document.querySelector('#quality-body .std-proposed [data-std="accept"]').click()`);
  await until(`[...document.querySelectorAll('.toast, #toast')].some((t) => /Word the lesson first/.test(t.textContent))`, 'asked for the words');
  await js(`(() => { const i = document.querySelector('#quality-body .std-proposed input'); i.focus(); i.value = 'Exports are paged, never loaded whole'; })()`);
  await js(`document.querySelector('#quality-body .std-proposed [data-std="accept"]').click()`);
  await until(`!document.querySelector('#quality-body .std-proposed') && document.querySelector('#quality-body .std-list .std-text')?.textContent === 'Exports are paged, never loaded whole'`, 'accepted');
  assert.equal(await js(`document.querySelector('#quality-body [data-quality-mode="standards"] .badge')`), null);
  assert.deepEqual((await repo()).lessons.map((l) => [l.text, l.source.number]), [['Exports are paged, never loaded whole', 72]]);
  // One of your own.
  await js(`(() => { const f = document.querySelector('#quality-body [data-std-form="lesson"]'); f.text.value = 'Every endpoint checks permissions in a test'; f.requestSubmit(); })()`);
  await until(`document.querySelectorAll('#quality-body .std-list .std-text').length === 2`, 'a lesson added');
  assert.match(await js(`document.querySelector('#quality-body .std-section h3').textContent`), /^Lessons 2 of 40$/);
  // A high-risk path, with why.
  await js(`(() => { const f = document.querySelector('#quality-body [data-std-form="risk"]'); f.pattern.value = 'src/payments/**'; f.why.value = 'money'; f.requestSubmit(); })()`);
  await until(`[...document.querySelectorAll('#quality-body code.std-text')].some((c) => c.textContent === 'src/payments/**')`, 'marked high risk');
  assert.deepEqual((await repo()).risk, [{ pattern: 'src/payments/**', why: 'money' }]);
  // The bar: a built-in check turned on, a command added and removed.
  await js(`document.querySelector('#quality-body [data-std-bar="tests"]').click()`);
  await until(`document.querySelector('#quality-body [data-std-bar="tests"]')?.checked && [...document.querySelectorAll('#quality-body .std-section h3')].some((h) => h.textContent === 'Quality bar 2 checks')`, 'tests required');
  await js(`(() => { const f = document.querySelector('#quality-body [data-std-form="check"]'); f.label.value = 'Lint'; f.command.value = 'npm run lint'; f.requestSubmit(); })()`);
  await until(`[...document.querySelectorAll('#quality-body code.std-text')].some((c) => c.textContent === 'npm run lint')`, 'a check added');
  assert.deepEqual((await repo()).bar, { tests: true, secrets: true, checks: [{ name: 'Lint', command: 'npm run lint' }] });
  await js(`document.querySelector('#quality-body [data-std="uncheck"][data-name="Lint"]').click()`);
  await until(`![...document.querySelectorAll('#quality-body code.std-text')].some((c) => c.textContent === 'npm run lint')`, 'the check removed');
  await js(`document.querySelector('#quality-body [data-std="unrisk"]').click()`);
  await until(`!document.querySelector('#quality-body [data-std="unrisk"]')`, 'no longer high risk');
  // Removed: one that came from a pull request stays dismissed, so it is not proposed again.
  await js(`document.querySelector('#quality-body [data-std-lesson="p72"] [data-std="remove"]').click()`);
  await until(`document.querySelectorAll('#quality-body .std-list .std-text').length === 1`, 'the lesson removed');
  const end = await repo();
  assert.deepEqual([end.lessons.length, end.proposed.length, end.dismissed, end.risk.length, end.bar.checks.length], [1, 0, 1, 0, 0]);
  // Fits a phone: nothing wider than the dialog.
  assert.ok(await js(`document.querySelector('#quality-body').scrollWidth <= document.querySelector('#quality-body').clientWidth + 1`), 'no sideways scroll');
  await js(`document.querySelector('#quality-body [data-quality-mode="after"]').click()`);
  await until(`document.querySelector('#quality-body .value-cards')`, 'back to After the merge');
  await js(`document.querySelector('#quality-dialog').close()`);
});

test('Update: written when an agent finishes, a card in the inbox, the Slack message and email to change and send, the link to the details', { skip }, async () => {
  const http = await import('node:http');
  const got = [];
  const hook = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      got.push(JSON.parse(b).text);
      res.end('ok');
    });
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  await api('PUT', '/announce/slack', { webhookUrl: `http://127.0.0.1:${hook.address().port}/services/T/B/u` });
  await api('PUT', '/announce/settings', { auto: true });
  try {
    const [a] = await api('POST', '/agents', { intents: ['Ship the export #done'], workdir: home });
    const card = `document.querySelector('#inbox-view [data-need="update:${a.id}"]')`;
    await js(`document.querySelector('[data-tab="inbox"]').click()`);
    await until(card, 'its card in the inbox', 30_000);
    assert.match(await js(`${card}.textContent.replace(/\\s+/g, ' ')`), /Update to send.*Ship the export #done: finished.*It is finished: what to tell the people who asked is written.*Nothing is sent until you send it/);
    await js(`${card}.querySelector('[data-ib="update-open"]').click()`);
    await until(`document.querySelector('#doc-dialog').open && document.querySelector('#doc-body [data-upd]')`, 'the update, open');
    const val = (k) => js(`document.querySelector('#doc-body [data-upd-text="${k}"]').value`);
    assert.equal(await val('slack'), '*Ship the export #done*: finished\n• Safe call.');
    assert.equal(await val('subject'), 'Ship the export #done: finished');
    assert.match(await val('email'), /^Hi Pat,\n\n- It is finished\./);
    assert.equal(await val('to'), '', 'a name is not an address');
    assert.equal(await js(`document.querySelector('#doc-body [data-upd-text="to"]').placeholder`), "Pat Lee's address");
    assert.match(await js(`document.querySelector('#doc-body .upd-details').textContent`), /Update: .*What was asked.*Ship the export #done.*Status.*It is finished/s);
    await until(`document.querySelector('[data-upd-act="post-slack"]').textContent === 'Post to the updates webhook'`, 'where it would be posted');
    assert.match(await js(`document.querySelector('[data-upd-note="slack"]').textContent`), /No link to the details yet/);

    // Your words, and the link to the details, are what goes out; what you typed survives the page's updates.
    await js(`(() => { const t = document.querySelector('[data-upd-text="slack"]'); t.value = 'The export is live. Thanks all.'; const l = document.querySelector('[data-upd-text="link"]'); l.value = 'https://docs.example.com/d/9'; l.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(`/The link to the details goes under it/.test(document.querySelector('[data-upd-note="slack"]').textContent)`, 'the link kept');
    assert.equal(await val('slack'), 'The export is live. Thanks all.', 'not written over');
    // Asked twice: the first press posts nothing.
    await js(`document.querySelector('[data-upd-act="post-slack"]').click()`);
    assert.equal(await js(`document.querySelector('[data-upd-act="post-slack"]').textContent`), 'Post it to the updates webhook?');
    await sleep(300);
    assert.deepEqual(got, []);
    await js(`document.querySelector('[data-upd-act="post-slack"]').click()`);
    await until(`/^Posted /.test(document.querySelector('[data-upd-note="slack"]').textContent)`, 'posted, and said so');
    assert.deepEqual(got, ['The export is live. Thanks all.\n\nDetails: https://docs.example.com/d/9']);
    assert.equal(await js(`document.querySelector('[data-upd-act="post-slack"]').textContent`), 'Post to the updates webhook');

    // Its statements were checked against the work by another model: said over the drafts, the whole check one press away.
    await until(`document.querySelector('[data-upd-claims] [data-doc="claims"]:not([data-run])')`, 'the check, said over the drafts', 30_000);
    assert.match(await js(`document.querySelector('[data-upd-claims]').textContent`), /^(Read before sending: |Checked against the work: ).*\d+ backed/);
    assert.equal(await val('slack'), 'The export is live. Thanks all.', 'still not written over');
    await js(`document.querySelector('[data-upd-claims] [data-doc="claims"]').click()`);
    await until(`document.querySelector('#doc-body .cl [data-claims-text="update"]')`, 'the claims check, open');
    assert.match(await js(`document.querySelector('#doc-title').textContent`), /^Claims · /);
    assert.match(await js(`document.querySelector('#doc-meta').textContent`), /^Checked .* by Codex/);
    const checked = await js(`document.querySelector('#doc-body .cl').textContent.replace(/\\s+/g, ' ')`);
    assert.match(checked, /The agent's brief.*Update.*Sources: What the app measured/);
    assert.match(await js(`document.querySelector('[data-claims-text="brief"] .cl-claim.cl-not_backed .cl-said').closest('ul').textContent`), /Fix the token refresh in `auth\/session\.go`/, 'what the brief says and nothing shows');
    assert.ok(await js(`document.querySelector('[data-claims-text="brief"] details.cl-group').open && !document.querySelector('[data-claims-text="update"] details .cl-chip.cl-backed').closest('details').open`), 'what needs reading is open; the backed ones are folded');
    assert.ok(await js(`document.documentElement.scrollWidth <= window.innerWidth`), 'no sideways scroll');
    await js(`document.querySelector('#doc-close').click()`);
    await until(`!${card}`, 'sent: out of the inbox');

    // Reached from the agent's documents too, and one that is not needed is set aside.
    const [b] = await api('POST', '/agents', { intents: ['Tidy the logs #done'], workdir: home });
    const other = `document.querySelector('#inbox-view [data-need="update:${b.id}"]')`;
    await until(other, 'the next one', 30_000);
    await js(`${other}.querySelector('[data-ib="update-dismiss"]').click()`);
    await until(`!${other}`, 'set aside');
    assert.equal((await api('GET', `/agents/${b.id}`)).docs.update.parts.subject, 'Tidy the logs #done: finished', 'still there to open');
    for (const x of [a, b]) await api('DELETE', `/agents/${x.id}`).catch(() => {});
    await js(`document.querySelector('[data-tab="agents"]').click()`);
    assert.deepEqual(errors, [], 'no errors on the page');
  } finally {
    await api('PUT', '/announce/settings', { auto: false });
    await api('PUT', '/announce/slack', { webhookUrl: '' });
    hook.close();
  }
});

test('Without you and ground rules: the level on a new agent and on one that runs, your rules and the models in Settings, and the agent\'s own confidence in its results', { skip }, async () => {
  // New agent: a level past "Ask me" also asks to agree on what done means first.
  await js(`document.querySelector('#new-btn')?.click()`);
  const sel = `document.querySelector('#new-dialog select[name="autonomy"]')`;
  assert.deepEqual(await js(`[...${sel}.options].map((o) => o.textContent)`), ['The default', 'Ask me', 'Agree, then run', 'Run to pull request', 'Run to merge']);
  assert.equal(await js(`document.querySelector('#new-dialog input[name="acceptance"]').checked`), false);
  await js(`(() => { ${sel}.value = 'pr'; ${sel}.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  assert.equal(await js(`document.querySelector('#new-dialog input[name="acceptance"]').checked`), true, 'what done means is agreed first');
  // It says that permission prompts still stop it, until the mode is one that does not ask for each.
  const perm = `document.querySelector('#new-autonomy-perm')`;
  assert.equal(await js(`${perm}.hidden`), false);
  assert.match(await js(`${perm}.textContent`), /still stops at each permission prompt.*never answered for you/);
  await js(`document.querySelector('#new-autonomy-auto').click()`);
  assert.deepEqual(await js(`[${perm}.hidden, document.querySelector('#new-dialog select[name="permissionMode"]').value]`), [true, 'auto']);
  await js(`(() => { const m = document.querySelector('#new-dialog select[name="permissionMode"]'); m.value = ''; m.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  assert.equal(await js(`${perm}.hidden`), false);
  await js(`(() => { ${sel}.value = ''; ${sel}.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-dialog input[name="acceptance"]').checked = false; document.querySelector('#new-dialog').close(); })()`);
  assert.equal(await js(`${perm}.hidden`), true);

  // Settings: your ground rules, one per line, and the level and models for agents that run without you.
  await js(`document.querySelector('#settings-btn').click()`);
  const form = `document.querySelector('#settings-form')`;
  // Each part fills in when its answer comes: wait for the two typed into below (typing before would be replaced).
  await until(`document.querySelector('#settings-dialog').open && !document.querySelector('#settings-autonomy').hidden && ${form}.autoModels.value && !document.querySelector('#settings-ground').hidden`, 'settings open');
  assert.equal(await js(`${form}.autoModels.value`), 'fable, opus, sonnet');
  assert.equal(await js(`${form}.autoLevel.value`), 'ask');
  assert.match(await js(`document.querySelector('#settings-ground').textContent.replace(/\\s+/g, ' ')`), /Ground rules Your own rules for every agent, in every repository, one per line/);
  await js(`(() => { ${form}.groundRules.value = '- Ask before adding a dependency\\nNever force-push'; ${form}.autoModels.value = 'opus, sonnet'; })()`);
  // The sandbox for checks: off, not set up here, which checks it takes, and hosts named.
  await until(`!document.querySelector('#settings-sandbox').hidden && document.querySelectorAll('[data-sandbox-kind]').length === 6`, 'the sandbox for checks');
  assert.match(await js(`document.querySelector('#settings-sandbox-state').textContent`), /Not set up yet .*agentmgr sandbox checks setup/);
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-sandbox-kind]')].map((b) => b.dataset.sandboxKind + (b.checked ? '+' : ''))`), ['stack+', 'proof+', 'nightwatch+', 'outcome+', 'mutate', 'practice']);
  await js(`(() => { ${form}.sandboxOn.checked = true; document.querySelector('[data-sandbox-kind="outcome"]').checked = false; ${form}.sandboxNet.value = 'registry.npmjs.org'; })()`);
  await width(390);
  assert.ok(await js(`['#settings-ground', '#settings-autonomy', '#settings-sandbox'].every((q) => document.querySelector(q).getBoundingClientRect().right <= 390 && document.querySelector(q).scrollWidth <= document.querySelector(q).clientWidth + 1)`), 'both fit a phone');
  await width(1600);
  await js(`${form}.requestSubmit()`);
  await until(`!document.querySelector('#settings-dialog').open`, 'settings saved');
  assert.deepEqual((await api('GET', '/ground-rules')).rules, ['Ask before adding a dependency', 'Never force-push']);
  assert.deepEqual((await api('GET', '/autonomy')).models, ['opus', 'sonnet']);
  const sbx = await api('GET', '/sandbox');
  assert.deepEqual([sbx.on, sbx.for, sbx.net], [true, ['stack', 'proof', 'nightwatch'], ['registry.npmjs.org']]);
  await api('PUT', '/sandbox', { on: false });
  await js(`document.querySelector('#settings-btn').click()`);
  await until(`document.querySelector('#settings-dialog').open && ${form}.groundRules.value && ${form}.autoModels.value === 'opus, sonnet'`, 'settings open again');
  assert.equal(await js(`${form}.groundRules.value`), 'Ask before adding a dependency\nNever force-push');
  assert.equal(await js(`${form}.autoModels.value`), 'opus, sonnet');
  await js(`document.querySelector('#settings-cancel').click()`);

  // An agent that runs without you: its row, and the dialog to change how far it goes.
  const [a] = await api('POST', '/agents', { intents: ['Add a cache'], autonomy: 'merge', acceptance: false, start: false });
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  const row = `document.querySelector('.auto-row')`;
  await until(`${row} && /Run to merge/.test(${row}.textContent)`, 'its level on the agent');
  await js(`${row}.querySelector('[data-act="auto-open"]').click()`);
  const dlg = `document.querySelector('#auto-dialog')`;
  await until(`${dlg}.open`, 'the dialog');
  assert.match(await js(`${dlg}.textContent.replace(/\\s+/g, ' ')`), /^ ?Without you: .*How far it goes .*merged when its checks pass, the scorecard says ready and no high-risk path is touched\. Never done for you: answering a permission prompt, or a question about deleting, publishing, money, credentials or the scope of the task\. It still stops at each permission prompt, and waits for you in the inbox\. .*Nothing was done for you yet\./);
  await js(`(() => { const s = ${dlg}.querySelector('[data-auto="level"]'); s.value = 'run'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`/Agree, then run/.test(${row}?.textContent ?? '')`, 'the level changed');
  assert.equal((await api('GET', `/agents/${a.id}`)).autonomy.level, 'run');
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().width <= 390 && ${dlg}.scrollWidth <= ${dlg}.clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`(() => { const s = ${dlg}.querySelector('[data-auto="level"]'); s.value = 'ask'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`!${row} && document.querySelector('[data-act="auto-open"]')?.textContent === 'Run without me…'`, 'asks you again: the way back in');
  await js(`${dlg}.querySelector('[data-auto="close"]').click()`);

  // Its own confidence in what it built, from its brief, beside the results.
  const briefs = path.join(home, 'briefs', a.id);
  fs.mkdirSync(briefs, { recursive: true });
  await api('POST', `/agents/${a.id}/start`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"] .pill')?.textContent && true`, 'started');
  for (let i = 0; i < 100 && (await api('GET', `/agents/${a.id}`)).status !== 'running'; i++) await sleep(200);
  await sleep(1500); // the stand-in engine writes its own brief as it starts
  fs.writeFileSync(path.join(briefs, 'PROOF.md'), '## The cache answers\nCommand: `echo ok`\nExit: 0\n```\nok\n```\n## The suite passes\nCommand: false\nExit: 0\n```\n12 passed\n```\n## Saved the log\nCommand: echo hi > log.txt\nExit: 0\n## Read the config\nCommand: none\nLooked at <config>.\n');
  fs.writeFileSync(path.join(briefs, 'BRIEF.md'), 'Status: done\n## Problem\nx\n## Solution\ny\n## Risks\n- [x] A stale entry is served: avoided, the expiry test passes\n- [ ] The cache grows without <limit>\n## Options\n1. Cache in memory: one process | now: high | later: low | cost: small | risk: low | when: one server is enough\n2. Shared cache: a service | now: medium | later: high | cost: large | risk: medium | when: a second server is planned\n- Preferred: 1, because it ships <now>\n## Checks\n- [x] the cache answers\n- [x] the suite passes\n## Results\nOutcome: done\nConfidence: 60% - read the code, ran nothing <b>yet</b>\n- Delivered: a cache\n- Not done: eviction when <full>\n## Self-review\n- [x] Asked: the cache, as asked\n- [x] Works: echo ok answered\n- [!] Edges: a full cache is not handled\n- [-] Undo: nothing stored\n');
  await until(`document.querySelector('.own-conf .tag')`, 'its confidence shown', 30_000);
  assert.match(await js(`document.querySelector('.own-conf').textContent.replace(/\\s+/g, ' ')`), /Its own confidence: 60% read the code, ran nothing <b>yet<\/b>/);
  assert.ok(await js(`document.querySelector('.own-conf .tag').classList.contains('conf-low')`));
  assert.ok(await js(`document.documentElement.scrollWidth <= window.innerWidth`), 'no sideways scroll');

  // What it left out, and the proof of its checks: its record, and the commands run again here when you ask.
  await until(`document.querySelector('.results .proof-row [data-act="proof-open"]')`, 'the proof row');
  assert.match(await js(`document.querySelector('.results .not-done').textContent.replace(/\\s+/g, ' ')`), /Not done, as the agent says ?eviction when <full>/);
  assert.match(await js(`document.querySelector('.results .proof-row').textContent.replace(/\\s+/g, ' ')`), /Proof 3 recorded runs, 1 by reading Open/);
  assert.match(await js(`document.querySelector('.results .risks').textContent.replace(/\\s+/g, ' ')`), /Risks it named before starting 1 avoided, 1 not checked ?Avoided A stale entry is served: avoided, the expiry test passes ?Not checked The cache grows without <limit>/);
  assert.ok(await js(`document.querySelector('.results .risks').open`), 'open when one was not checked');
  // Its self-review: the same first-principles questions, each answer set against what the app measured.
  assert.match(await js(`document.querySelector('.results .checklist summary').textContent.replace(/\\s+/g, ' ')`), /Self-review 2 hold, 1 no, 1 not applicable, 5 not checked · the app backs 1, contradicts 1/);
  assert.match(await js(`document.querySelector('.results .checklist li.cl-contra').textContent.replace(/\\s+/g, ' ')`), /Holds Asked the cache, as asked ?Contradicted It lists as not done: eviction when <full>/);
  assert.ok(await js(`document.querySelector('.results .checklist').open && document.querySelector('.results .checklist').scrollWidth <= document.querySelector('.results .checklist').clientWidth + 1`), 'open, and fits');
  // A procedure it proposes keeping as a skill: a card in the inbox, Not now puts it away.
  fs.appendFileSync(path.join(briefs, 'BRIEF.md'), `## Skill proposal\nName: warm-cache\nWhen to use: filling the <cache> before a load test\n1. \`echo ok\`\n2. check it answers with TOKEN=ghp_${'a'.repeat(36)}\n`);
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  const sk = `document.querySelector('#inbox-view [data-need^="skill:${a.id}:"]')`;
  await until(`${sk}`, 'the proposal in the inbox', 30_000);
  assert.match(await js(`${sk}.textContent.replace(/\\s+/g, ' ')`), /Skill proposal.*Proposed skill: warm-cache Use when: filling the <cache> before a load test 1\. `echo ok`[\s\S]*Contains what looks like a GitHub token\. It can't be added until that is removed[\s\S]*in your own skills\. Review the steps/);
  assert.ok(await js(`${sk}.querySelector('[data-ib="skill-add"]').disabled`), 'a token in it: Add is off');
  await width(390);
  assert.ok(await js(`${sk}.getBoundingClientRect().right <= 390 && ${sk}.scrollWidth <= ${sk}.clientWidth + 1`), 'the card fits a phone');
  await width(1600);
  await js(`${sk}.querySelector('[data-ib="skill-dismiss"]').click()`);
  await until(`!${sk}`, 'put away');
  assert.equal((await api('GET', `/agents/${a.id}`)).skillProposal.decided.state, 'dismissed');
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  // Read first: how much this finished work needs reading, why, and the queue in the top bar.
  await until(`document.querySelector('.results .read-first-row .tag')`, 'the review level in its Results');
  assert.match(await js(`document.querySelector('.results .read-first-row').textContent.replace(/\\s+/g, ' ')`), /^Review (Read closely|Look) .* Why$/);
  await js(`document.querySelector('.results [data-act="readfirst-open"]').click()`);
  const rfd = `document.querySelector('#readfirst-dialog')`;
  await until(`${rfd}.open && ${rfd}.querySelectorAll('.rf-item').length === 1`, 'why, for this one');
  const why = await js(`${rfd}.querySelector('.rf-item').textContent.replace(/\\s+/g, ' ')`);
  assert.match(why, /It lists 1 thing as not done: eviction when <full> \+6/);
  assert.match(why, /1 risk it named was not checked: The cache grows without <limit> \+5/);
  assert.match(why, /Its own confidence is 60%: read the code, ran nothing <b>yet<\/b> \+15/);
  assert.match(await js(`${rfd}.querySelector('#readfirst-body > .hint').textContent`), /No model decides it\. "Skim" means nothing measured speaks against it, not that it is correct\./);
  await width(390);
  assert.ok(await js(`${rfd}.getBoundingClientRect().right <= 390 && ${rfd}.scrollWidth <= ${rfd}.clientWidth + 1 && [...${rfd}.querySelectorAll('.rf-item')].every((li) => li.getBoundingClientRect().right <= 390)`), 'the queue fits a phone');
  await width(1600);
  await js(`${rfd}.querySelector('[data-rf="close"]').click()`);
  await js(`document.querySelector('#readfirst-btn').click()`);
  await until(`${rfd}.open && ${rfd}.querySelectorAll('.rf-item').length >= 1 && /Finished work waiting for your review: /.test(${rfd}.textContent)`, 'the whole queue from the top bar');
  // At a glance: this finished agent under To review, with why; a click opens it; it fits a phone.
  await js(`${rfd}.querySelector('[data-rf="close"]').click()`);
  await js(`document.querySelector('#glance-btn').click()`);
  const gld = `document.querySelector('#glance-dialog')`;
  await until(`${gld}.open && ${gld}.querySelector('.gl-review [data-gl-agent="${a.id}"], .gl-item.gl-review[data-gl-agent="${a.id}"]')`, 'this agent under To review');
  assert.match(await js(`${gld}.querySelector('.gl-item[data-gl-agent="${a.id}"] .gl-why').textContent`), /^(Read closely|Look): /);
  assert.match(await js(`${gld}.querySelector('.gl-line').textContent`), /^\d+ agents?: .*\d+ to review/);
  await width(390);
  assert.ok(await js(`${gld}.getBoundingClientRect().right <= 390 && ${gld}.scrollWidth <= ${gld}.clientWidth + 1`), 'the glance fits a phone');
  await width(1600);
  await js(`${gld}.querySelector('.gl-item[data-gl-agent="${a.id}"]').click()`);
  await until(`!${gld}.open`, 'closed on opening the agent');
  await js(`document.querySelector('#readfirst-btn').click()`);
  await until(`${rfd}.open && ${rfd}.querySelectorAll('.rf-item').length >= 1`, 'the queue again');
  // The understanding check, from the queue: questions to answer first, the answer shown, and whether you knew it.
  await js(`${rfd}.querySelector('[data-rf-understand]').click()`);
  const ud = `document.querySelector('#understand-dialog')`;
  await until(`${ud}.open && ${ud}.querySelector('.us-item') || ${ud}.querySelector('.error')`, 'the questions', 30_000);
  const usText = await js(`${ud}.textContent.replace(/\\s+/g, ' ')`);
  assert.ok(/Do you understand it\?/.test(usText), usText.slice(0, 200));
  if (await js(`Boolean(${ud}.querySelector('.us-item'))`)) {
    assert.equal(await js(`${ud}.querySelectorAll('.us-a').length`), 0, 'no answer until asked');
    await js(`${ud}.querySelector('[data-us-show="0"]').click()`);
    await until(`${ud}.querySelector('.us-a')`, 'the answer shown');
    await js(`${ud}.querySelector('[data-us-knew="0"][data-v="false"]').click()`);
    await until(`${ud}.querySelector('.us-item.us-miss') && /Knew 0 of|1 of \\d+ answered/.test(${ud}.textContent)`, 'said you did not know it', 15_000);
  }
  await width(390);
  assert.ok(await js(`${ud}.getBoundingClientRect().right <= 390 && ${ud}.scrollWidth <= ${ud}.clientWidth + 1`), 'the check fits a phone');
  await width(1600);
  await js(`${ud}.querySelector('[data-us="close"]').click()`);
  // Marked as reviewed: it leaves the queue and its Results; brought back for the rest of this test.
  const waitingBefore = await js(`${rfd}.querySelectorAll('.rf-item').length`);
  await js(`${rfd}.querySelector('[data-rf-reviewed="${a.id}"]').click()`);
  await until(`${rfd}.querySelectorAll('.rf-item').length === ${waitingBefore} - 1 && !document.querySelector('.results .read-first-row')`, 'reviewed: out of the queue');
  await api('POST', '/read-first/reviewed', { agent: a.id, reviewed: false });
  await until(`document.querySelector('.results .read-first-row')`, 'back in the queue');
  // One at a time: each piece on its own screen; a note is needed to send it back; A approves it and moves on.
  await until(`${rfd}.querySelector('[data-rf-walk]')`, 'Go through them, drawn again as the queue changes');
  await js(`${rfd}.querySelector('[data-rf-walk]').click()`);
  await until(`${rfd}.querySelector('.walk-card')`, 'the first piece');
  const walkAt = await js(`[...${rfd}.querySelectorAll('.walk-dot')].length`);
  for (let i = 0; i < walkAt && !(await js(`${rfd}.querySelector('.walk-card').textContent.includes(${JSON.stringify(a.name)})`)); i++) await js(`${rfd}.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  const card = await js(`${rfd}.querySelector('.walk-card').textContent.replace(/\\s+/g, ' ')`);
  assert.match(card, /(Read closely|Look) .* finished /);
  assert.match(card, /Not done, as the agent says ?eviction when <full>/);
  assert.match(card, /Why look ?Its own confidence is 60%.*It lists 1 thing as not done/);
  assert.match(await js(`${rfd}.querySelector('.walk-pos').textContent`), /^\d+ of \d+$/);
  await js(`${rfd}.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }))`);
  await until(`document.activeElement === ${rfd}.querySelector('[data-walk-note]')`, 'the note, focused');
  await js(`${rfd}.querySelector('[data-walk="send"]').click()`);
  await until(`[...document.querySelectorAll('.toast')].some((t) => /Write what to change first/.test(t.textContent))`, 'no note: not sent');
  assert.equal((await api('GET', `/agents/${a.id}`)).reviewed ?? null, null, 'nothing marked');
  await js(`${rfd}.querySelector('[data-walk="cancel"]').click()`);
  await width(390);
  assert.ok(await js(`${rfd}.getBoundingClientRect().right <= 390 && ${rfd}.scrollWidth <= ${rfd}.clientWidth + 1 && ${rfd}.querySelector('.walk-card').getBoundingClientRect().right <= 390`), 'one at a time fits a phone');
  await width(1600);
  await js(`${rfd}.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))`);
  await until(`/That's all \\d+\\. [1-9]\\d* approved/.test(${rfd}.querySelector('.walk-end')?.textContent) || ${rfd}.querySelector('.walk-dot.d-approved, .walk-dot.d-landing') && !${rfd}.querySelector('.walk-card').textContent.includes(${JSON.stringify(a.name)})`, 'approved, and on to the next');
  assert.ok((await api('GET', `/agents/${a.id}`)).reviewed?.at, 'marked as reviewed');
  await api('POST', '/read-first/reviewed', { agent: a.id, reviewed: false });
  await js(`${rfd}.querySelector('[data-walk="stop"]').click()`);
  await until(`${rfd}.querySelector('.rf-item') && document.querySelector('.results .read-first-row')`, 'the list again');
  await js(`${rfd}.querySelector('[data-rf="close"]').click()`);
  // The ways it weighed, preferred first; and Insights with what it is worth now and later, the kind of idea and the paths.
  assert.match(await js(`document.querySelector('.results .vl-options').textContent.replace(/\\s+/g, ' ')`), /Paths it weighed 2, preferred first: Cache in memory ?Preferred Cache in memory one process ?now high ?later low ?cost small ?risk low ?Pick when: one server is enough ?Shared cache a service ?now medium ?later high ?cost large ?risk medium ?Pick when: a second server is planned ?Try this path ?Why the first it ships <now>/);
  await js(`document.querySelector('[data-act="insights"]').click()`);
  await until(`document.querySelector('.insight-wide .insight.paths .vl-paths')`, 'Insights, with the decision cards', 30_000);
  const wideCards = await js(`Object.fromEntries([...document.querySelectorAll('.insight-wide .insight')].map((c) => [c.querySelector('h4').textContent, c.textContent.replace(/\\s+/g, ' ').trim()]))`);
  assert.match(wideCards['⚖️ Value: now and later'], /Now High ?support stops answering this by hand ?Later Medium ?the same check serves two planned features ?Waiting costs about three hours of support a week ?Design for now the gain is sure and near/);
  assert.match(wideCards['💡 Kind of idea'], /Worth a white paper ?New caching by <intent>, not by key ?Next write it up for the platform team/);
  assert.match(wideCards['🧭 Paths, preferred first'], /Preferred Cache in memory one process, no new service ?now high ?later low ?cost small ?risk low ?Pick when: one server is enough ?Shared cache .*Why the first it ships this week and does not block the second/);
  assert.equal(await js(`document.querySelectorAll('.insight-grid:not(.insight-wide) .insight').length`), 4, 'the four quick cards as before');
  // Kept private, by your own word: shown with why and what is held; allowed again; and back.
  assert.equal(await js(`document.querySelector('.kept-private')`), null);
  await js(`document.querySelector('[data-act="idea-keep"]').click()`);
  await until(`document.querySelector('.results .kept-private')`, 'kept private');
  assert.match(await js(`document.querySelector('.results .kept-private').textContent.replace(/\\s+/g, ' ')`), /🔒 Kept private You marked it private\. The app does not publish or send it: .*Publishing before filing can cost the right to a patent; talk to a patent attorney first\. Allow sharing/);
  assert.equal((await api('POST', `/agents/${a.id}/drive`)).error?.startsWith('Publishing to Google Drive is held'), true);
  await js(`document.querySelector('[data-act="idea-allow"]').click()`);
  await until(`!document.querySelector('.kept-private') && document.querySelector('.kept-private-off')`, 'sharing allowed');
  await js(`document.querySelector('[data-act="idea-reset"]').click()`);
  await until(`!document.querySelector('.kept-private-off')`, 'back to what was read');
  // The agent itself says part of its design is new: a card in the inbox until you decide.
  fs.writeFileSync(path.join(briefs, 'BRIEF.md'), fs.readFileSync(path.join(briefs, 'BRIEF.md'), 'utf8').replace('- Preferred: 1, because it ships <now>\n', '- Preferred: 1, because it ships <now>\n- New: eviction by <intent>\n'));
  await until(`document.querySelector('.need.idea')`, 'the card', 30_000);
  const ideaCard = `document.querySelector('.need.idea')`;
  assert.match(await js(`(${ideaCard}).textContent.replace(/\\s+/g, ' ')`), /Possibly patentable.*🔒 The agent says part of its design may be new: eviction by <intent>.*Kept private until you decide.*Keep it private ?Allow sharing/);
  await js(`document.querySelector('.need.idea [data-ib="idea-allow"]').click()`);
  await until(`!document.querySelector('.need.idea') && !document.querySelector('.results .kept-private')`, 'decided: the card is gone');
  await width(390);
  assert.ok(await js(`document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('.insight-wide .insight, .vl-options')].every((el) => el.getBoundingClientRect().right <= 390)`), 'the decision cards fit a phone');
  await width(1600);
  await js(`document.querySelector('.results [data-act="proof-open"]').click()`);
  const pd = `document.querySelector('#proof-dialog')`;
  await until(`${pd}.open && ${pd}.querySelectorAll('.proof-list li').length === 4`, 'the proof opens');
  assert.match(await js(`${pd}.textContent.replace(/\\s+/g, ' ')`), /Proof: .*The agent's own record of what it ran\. Its brief ticks 2 checks as passed; 3 have a command and output here\..*Not done, as the agent says ?eviction when <full>.*The cache answers ?echo ok exit 0 ?ok.*Saved the log ?echo hi > log\.txt exit 0 ?Not run again by the app: it writes to a file\..*Read the config ?Verified by reading: Looked at <config>\./);
  assert.equal(await js(`${pd}.querySelector('[data-proof="run"]').textContent`), 'Run these 2 again here');
  await js(`${pd}.querySelector('[data-proof="run"]').click()`);
  await until(`${pd}.querySelectorAll('.proof-list .tag').length === 3`, 'run again', 30_000);
  assert.deepEqual(await js(`[...${pd}.querySelectorAll('.proof-list .tag')].map((t) => t.textContent)`), ['Same result', 'Different result', 'Not run again']);
  assert.match(await js(`${pd}.textContent.replace(/\\s+/g, ' ')`), /Run again: exit 1, and its last recorded line was not printed.*Run again here .*: 1 same, 1 different, 1 not run\./);
  // Test the tests, in the same dialog: its changed lines broken one at a time, its tests run on each.
  const wd = (await api('GET', `/agents/${a.id}`)).workdir;
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: wd, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'start');
  const calc = "export function price(n, member) {\n  if (n <= 0) return 0;\n  const base = n * 5;\n  return member && n >= 10 ? base - 2 : base;\n}\nexport const label = (n) => (n === 1 ? 'item' : 'items');\n";
  fs.writeFileSync(path.join(wd, 'package.json'), '{"type":"module"}\n');
  fs.writeFileSync(path.join(wd, 'calc.js'), calc);
  fs.writeFileSync(path.join(wd, 'calc.test.js'), "import assert from 'node:assert';\nimport { price } from './calc.js';\nassert.equal(price(0), 0);\nassert.equal(price(2), 10);\nassert.equal(price(10, true), 48);\nassert.equal(price(10, false), 50);\n");
  assert.match(await js(`${pd}.querySelector('.breaks-head').textContent`), /Test the tests/);
  assert.equal(await js(`${pd}.querySelector('[data-breaks="command"]').placeholder`), 'echo ok && false', 'the passing commands it recorded, as the default');
  assert.equal(await js(`${pd}.querySelector('button[data-breaks="run"]').textContent`), 'Break the code and run the tests');
  await js(`(() => { const i = ${pd}.querySelector('[data-breaks="command"]'); i.focus(); i.value = 'node calc.test.js'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  // (The stand-in agent prints now and then, which counts as working for a moment: asked again then.)
  for (let i = 0; i < 20 && !(await js(`${pd}.querySelectorAll('.breaks-list li').length`)); i++) {
    await js(`${pd}.querySelector('button[data-breaks="run"]:not([disabled])')?.click()`);
    await sleep(1500);
  }
  await until(`${pd}.querySelectorAll('.breaks-list li').length === 4`, 'the breaks tried', 30_000);
  assert.deepEqual(await js(`[...${pd}.querySelectorAll('.breaks-list .tag')].map((t) => t.textContent)`), ['Caught', 'Caught', 'Caught', 'Not noticed']);
  assert.match(await js(`${pd}.textContent.replace(/\\s+/g, ' ')`), /with node calc\.test\.js: 3 of 4 breaks caught by its tests\..*calc\.js:6 === became !== ?export const label = .*The tests still passed with this line wrong: nothing checks it\./);
  assert.equal(await js(`${pd}.querySelector('[data-breaks="command"]').value`), 'node calc.test.js', 'the command typed is kept');
  assert.equal(fs.readFileSync(path.join(wd, 'calc.js'), 'utf8'), calc, 'the file is as it was');
  assert.equal(await js(`${pd}.querySelector('button[data-breaks="send"]').textContent`), 'Tell the agent');
  await js(`${pd}.querySelector('button[data-breaks="send"]').click()`);
  await until(`${pd}.querySelector('button[data-breaks="send"]')?.textContent === 'Tell the agent again'`, 'sent to the agent');
  assert.match(await js(`${pd}.textContent.replace(/\\s+/g, ' ')`), /The ones not noticed were sent to the agent/);
  await width(390);
  assert.ok(await js(`[...${pd}.querySelectorAll('.breaks-list li, .breaks-cmd input')].every((li) => li.getBoundingClientRect().right <= 390)`), 'the breaks fit a phone');
  assert.ok(await js(`${pd}.getBoundingClientRect().right <= 390 && ${pd}.scrollWidth <= ${pd}.clientWidth + 1 && [...${pd}.querySelectorAll('.proof-list li')].every((li) => li.getBoundingClientRect().right <= 390)`), 'the proof fits a phone');
  await width(1600);
  await js(`${pd}.querySelector('[data-proof="close"]').click()`);
  await until(`/1 different when run again/.test(document.querySelector('.results .proof-row .tag')?.textContent ?? '')`, 'the result beside the results');
  await until(`/Tests tested 3 of 4 breaks caught/.test(document.querySelector('.results')?.textContent.replace(/\\s+/g, ' ') ?? '')`, 'the breaks beside the results');
  assert.ok(!fs.existsSync(path.join((await api('GET', `/agents/${a.id}`)).workdir, 'log.txt')), 'the command that writes a file was not run');

  // Its pages in a browser: screenshots the app took (a real headless Chrome), before and after, in Proof.
  {
    const http = await import('node:http');
    let fixed = false;
    const page = http.createServer((q, r) => (r.setHeader('content-type', 'text/html'), r.end(fixed ? '<title>Cart</title><h1>Cart: 2 items</h1>' : '<title>Cart</title><h1>Cart</h1><script>console.error("total is NaN")</script>')));
    await new Promise((r) => page.listen(0, '127.0.0.1', r));
    try {
      const url = `http://127.0.0.1:${page.address().port}/cart`;
      const before = await api('POST', `/agents/${a.id}/look`, { url, label: 'cart', before: true });
      assert.match(before.errors[0].text, /total is NaN/);
      fixed = true;
      const after = await api('POST', `/agents/${a.id}/look`, { url, label: 'cart' });
      assert.deepEqual(after.errors, []);
      await until(`/In a browser 2 screenshots of 1 page, 1 before and after ?no errors/.test(document.querySelector('.results')?.textContent.replace(/\\s+/g, ' ') ?? '')`, 'beside the results');
      await js(`document.querySelector('.results [data-act="proof-open"]').click()`);
      await until(`${pd}.open && ${pd}.querySelectorAll('.look-pair img').length === 2 && [...${pd}.querySelectorAll('.look-pair img')].every((i) => i.complete && i.naturalWidth > 0)`, 'before and after shown', 20_000);
      assert.match(await js(`${pd}.querySelector('.look-list').textContent.replace(/\\s+/g, ' ')`), /cart No errors Cart · \/cart · HTTP 200 ?Before · .* ?After · /);
      assert.match(await js(`${pd}.textContent`), /Once the agent opens a pull request on GitHub, you can add them to it/);
      await width(390);
      assert.ok(await js(`[...${pd}.querySelectorAll('.look-pair img')].every((i) => i.getBoundingClientRect().right <= 390)`), 'the screenshots fit a phone');
      await width(1600);
      await js(`${pd}.querySelector('[data-proof="close"]').click()`);
      // With a flag forced on, then off, recorded as video: side by side, each playable.
      const flagged = await api('POST', `/agents/${a.id}/look`, { url, label: 'cart', flag: 'new-cart', video: true });
      assert.deepEqual([flagged.passes.map((x) => x.flag.state), flagged.passes.map((x) => /\.webm$/.test(x.video ?? '')), flagged.differs], [['on', 'off'], [true, true], []], JSON.stringify(flagged.passes.map((x) => x.videoError ?? null)));
      await until(`/In a browser 4 screenshots of 1 page, 1 before and after, 2 as video, new-cart on and off/.test(document.querySelector('.results')?.textContent.replace(/\\s+/g, ' ') ?? '')`, 'videos and the flag beside the results');
      await js(`document.querySelector('.results [data-act="proof-open"]').click()`);
      await until(`${pd}.open && ${pd}.querySelectorAll('.look-pair video').length === 2`, 'the flag pair, as videos');
      assert.match(await js(`${pd}.querySelector('.look-list > li').textContent.replace(/\\s+/g, ' ')`), /cart No errors .*flag forced by query ?Before · .* ?After · .* ?new-cart on · .* · video ?new-cart off · /, 'one page: its before and after, and the flag on and off');
      const res = await fetch(`${base}${await js(`${pd}.querySelector('.look-pair video').getAttribute('src')`)}`, { headers: { 'x-agentmgr': '1' } });
      assert.deepEqual([res.status, res.headers.get('content-type'), Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString('hex')], [200, 'video/webm', '1a45dfa3']);
      await js(`${pd}.querySelector('[data-proof="close"]').click()`);
    } finally {
      page.close();
    }
  }

  // A question it stops on is answered for you: a card in the inbox, seen with OK, and on its record.
  await api('PUT', '/judge', { enabled: true });
  try {
    const [w] = await api('POST', '/agents', { intents: ['Add a cache #waiting'], autonomy: 'run', acceptance: false });
    await js(`document.querySelector('[data-tab="inbox"]').click()`);
    const card = `document.querySelector('#inbox-view [data-need^="auto:${w.id}:"]')`;
    await until(card, 'answered for you, in the inbox', 90_000);
    assert.match(await js(`${card}.textContent.replace(/\\s+/g, ' ')`), /Done for you.*Which database should I use\? Answered for you: SQLite From: routine detail, cheap to change; ground rules read · Claude Code opus, 90% sure/);
    await width(390);
    assert.ok(await js(`${card}.getBoundingClientRect().right <= 390 && document.documentElement.scrollWidth <= window.innerWidth`), 'the card fits a phone');
    await width(1600);
    await js(`${card}.querySelector('[data-ib="auto-ok"]').click()`);
    await until(`!${card}`, 'seen: out of the inbox');
    await js(`document.querySelector('[data-tab="agents"]').click()`);
    await js(`document.querySelector('#agent-list li[data-id="${w.id}"]').click()`);
    await until(`/1 answered/.test(${row}?.textContent ?? '')`, 'on the agent: 1 answered');
    await js(`${row}.querySelector('[data-act="auto-open"]').click()`);
    await until(`${dlg}.open && ${dlg}.querySelector('.auto-log li')`, 'its record');
    assert.match(await js(`${dlg}.querySelector('.auto-log li').textContent.replace(/\\s+/g, ' ')`), /Answered .*Which database should I use\? → SQLite From: routine detail.*Change answer…/);
    assert.equal(await js(`Boolean(${dlg}.querySelector('.auto-log [data-auto="ok"]'))`), false, 'already seen');
    await js(`${dlg}.querySelector('[data-auto="close"]').click()`);
    await api('DELETE', `/agents/${w.id}`).catch(() => {});
  } finally {
    await api('PUT', '/judge', { enabled: false });
  }

  await api('PUT', '/ground-rules', { text: '' });
  await api('PUT', '/autonomy', { models: 'fable, opus, sonnet' });
  await api('DELETE', `/agents/${a.id}`).catch(() => {});
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Drop to start: a ticket, requirements and a design dropped on the page open New agents filled in; files attach; the form takes more', { skip }, async () => {
  // What a drag from another window carries: links as a uri-list and as text, or files.
  const drag = (type, target, { uris = '', text = '', file = null } = {}) =>
    js(`(() => {
      const dt = new DataTransfer();
      if (${JSON.stringify(uris)}) dt.setData('text/uri-list', ${JSON.stringify(uris)});
      if (${JSON.stringify(text)}) dt.setData('text/plain', ${JSON.stringify(text)});
      if (${JSON.stringify(file)}) dt.items.add(new File(['# PRD\\nFast checkout'], ${JSON.stringify(file)}, { type: 'text/markdown' }));
      const ev = new DragEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, dataTransfer: dt });
      document.querySelector(${JSON.stringify(target)}).dispatchEvent(ev);
      return ev.defaultPrevented;
    })()`);
  const overlay = `document.querySelector('#drop-overlay')`;
  const form = `document.querySelector('#new-form')`;
  const ticket = 'https://acme.atlassian.net/browse/SHOP-142';
  const links = `${ticket}\nhttps://docs.google.com/document/d/1abc/edit\nhttps://www.figma.com/file/abc/Checkout`;
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  assert.equal(await js(`${overlay}.hidden`), true);

  // Dragging over the page: the frame says what a drop does. Dropping opens the form, filled in.
  assert.equal(await drag('dragover', 'main, body', { uris: links, text: links }), true, 'the page takes it');
  assert.equal(await js(`${overlay}.hidden`), false);
  assert.match(await js(`${overlay}.textContent.replace(/\\s+/g, ' ')`), /Drop to start a new agent ?Tickets, requirements, designs, screenshots or files/);
  assert.equal(await js(`getComputedStyle(${overlay}).pointerEvents`), 'none', 'what is under it still gets the drop');
  await drag('drop', 'main, body', { uris: links, text: links });
  await until(`document.querySelector('#new-dialog').open`, 'New agents opened');
  assert.equal(await js(`${overlay}.hidden`), true);
  assert.equal(await js(`${form}.intents.value`), `${ticket}\n\nContext:\n- Requirements: https://docs.google.com/document/d/1abc/edit\n- Design: https://www.figma.com/file/abc/Checkout`);
  assert.equal(await js(`${form}.split.value`), 'one', 'one agent for the ticket and its context');
  assert.match(await js(`document.querySelector('#new-drop .drop-added').textContent`), /^Added: 1 ticket, 1 requirements link, 1 design\. Check the request below, then start\.$/);
  assert.ok(await js(`document.querySelector('#new-drop').classList.contains('filled')`));
  assert.match(await js(`document.querySelector('#new-dialog button[type=submit]').textContent`), /^Create agent$/);

  // On the open form: a repository link fills the repository, a file attaches, and the page frame stays away.
  assert.equal(await drag('dragover', '#new-drop', { uris: 'https://github.com/acme/web' }), true);
  assert.ok(await js(`document.querySelector('#new-drop').classList.contains('over')`), 'the box lights up');
  assert.equal(await js(`${overlay}.hidden`), true, 'a dialog is open: no page frame');
  await drag('drop', '#new-drop', { uris: 'https://github.com/acme/web' });
  assert.equal(await js(`${form}.repo.value`), 'https://github.com/acme/web.git');
  assert.ok(!(await js(`document.querySelector('#new-drop').classList.contains('over')`)));
  assert.equal(await js(`${form}.intents.value.split('\\n')[0]`), ticket, 'the request is left as it was');
  await drag('drop', '#new-drop', { file: 'prd.md' });
  await until(`/prd\\.md/.test(document.querySelector('#new-attach .attach-chips').textContent) && !/uploading/.test(document.querySelector('#new-attach .attach-chips').textContent)`, 'the file attached');
  assert.match(await js(`document.querySelector('#new-drop .drop-added').textContent`), /^Added: 1 file\./);
  // Text moved inside the page (a drag that started here) is left alone.
  await js(`document.dispatchEvent(new DragEvent('dragstart', { bubbles: true }))`);
  assert.equal(await drag('dragover', '#new-drop', { text: 'moved text' }), false);
  await js(`document.dispatchEvent(new DragEvent('dragend', { bubbles: true }))`);
  // On a phone the box fits, and offers to choose files.
  await width(390);
  assert.ok(await js(`(() => { const d = document.querySelector('#new-dialog').getBoundingClientRect(); return d.right <= 390 && [...document.querySelectorAll('#new-form > *')].every((el) => el.getBoundingClientRect().right <= d.right); })()`), 'fits a phone: nothing in the form is cut off');
  assert.ok(await js(`Boolean(document.querySelector('#new-drop [data-drop-act="pick"]'))`));
  await width(1600);

  // Opened again: empty, nothing "added".
  await js(`(() => { ${form}.intents.value = ''; ${form}.repo.value = ''; document.querySelector('#new-attach [data-drop]')?.click(); document.querySelector('#new-dialog').close(); })()`);
  await js(`document.querySelector('#new-btn').click()`);
  assert.equal(await js(`document.querySelector('#new-drop .drop-added').textContent`), '');
  assert.ok(!(await js(`document.querySelector('#new-drop').classList.contains('filled')`)));
  // Several tickets: one agent each.
  await drag('drop', '#new-drop', { text: 'https://acme.atlassian.net/browse/SHOP-1 https://acme.atlassian.net/browse/SHOP-2' });
  assert.equal(await js(`${form}.split.value`), 'lines');
  assert.match(await js(`document.querySelector('#new-dialog button[type=submit]').textContent`), /^Create 2 agents$/);
  await js(`(() => { ${form}.intents.value = ''; document.querySelector('#new-dialog').close(); })()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Snippets in New agents: saved text ticked onto each request, those for every agent already ticked; added and changed in Manage', { skip }, async () => {
  const dir = path.join(home, 'snip-folder');
  fs.mkdirSync(dir, { recursive: true });
  const form = `document.querySelector('#new-form')`;
  await js(`document.querySelector('#new-btn').click()`);
  await until(`/Save it as a snippet/.test(document.querySelector('#new-snippets').textContent)`, 'none yet: an offer to save one');
  // Added in Manage: a name, its text, and when it goes in by itself.
  await js(`document.querySelector('#new-snippets [data-snip="manage"]').click()`);
  const box = `document.querySelector('#snippets-dialog')`;
  await until(`${box}.open && ${box}.querySelector('input[name="snippetName"]')`, 'the editor, on a new one');
  await js(`(() => { const f = ${box}.querySelector('form'); f.snippetName.value = 'Code home'; f.text.value = 'Keep the code in github.com/acme.'; f.when.value = 'always'; f.when.dispatchEvent(new Event('change', { bubbles: true })); f.requestSubmit(); })()`);
  await until(`${box}.querySelectorAll('.snippet-list li').length === 1`, 'saved, in the list');
  await js(`${box}.querySelector('[data-snip="new"]').click()`);
  await js(`(() => { const f = ${box}.querySelector('form'); f.snippetName.value = 'Deploy'; f.text.value = 'Deploy to Railway.'; f.requestSubmit(); })()`);
  await until(`${box}.querySelectorAll('.snippet-list li').length === 2`, 'two');
  assert.deepEqual(await js(`[...${box}.querySelectorAll('.snippet-list li')].map((li) => [li.querySelector('b').textContent, li.querySelector('.hint').textContent, li.querySelector('.snippet-text').textContent])`), [['Code home', 'every new agent', 'Keep the code in github.com/acme.'], ['Deploy', 'when ticked', 'Deploy to Railway.']]);
  await width(390);
  assert.ok(await js(`${box}.getBoundingClientRect().right <= 390`), 'the editor fits a phone');
  await width(1600);
  await js(`${box}.querySelector('[data-snip="close"]').click()`);
  // In the form: every agent's ticked, the other not; ticked as you like, it goes on the request.
  await until(`document.querySelectorAll('#new-snippets input[data-snippet]').length === 2`, 'two ticks in the form');
  assert.deepEqual(await js(`[...document.querySelectorAll('#new-snippets label')].map((l) => [l.textContent.trim(), l.querySelector('input').checked])`), [['Code home', true], ['Deploy', false]]);
  await js(`(() => { ${form}.intents.value = 'Add a status page'; ${form}.dir.value = ${JSON.stringify(dir)}; ${form}.start.checked = false; document.querySelectorAll('#new-snippets input[data-snippet]')[1].click(); })()`);
  await js(`${form}.requestSubmit()`);
  await until(`!document.querySelector('#new-dialog').open`, 'created');
  const a = (await api('GET', '/agents')).find((x) => x.intent.startsWith('Add a status page'));
  assert.equal(a.intent, 'Add a status page\n\n## Code home\n\nKeep the code in github.com/acme.\n\n## Deploy\n\nDeploy to Railway.');
  await fetch(`${base}/api/agents/${a.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
  for (const s of (await api('GET', '/snippets')).list) await fetch(`${base}/api/snippets/${s.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
});

test('Snippets in New agents: one deleted elsewhere while ticked is named, and creating again goes on without it; last time\'s ticks are never sent', { skip }, async () => {
  const dir = path.join(home, 'snip-gone');
  fs.mkdirSync(dir, { recursive: true });
  const form = `document.querySelector('#new-form')`;
  const call = (method, p, body) => fetch(`${base}/api${p}`, { method, headers: { 'x-agentmgr': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.json());
  const remove = (id) => call('DELETE', `/snippets/${id}`);
  const fill = (intent) => `${form}.intents.value = ${JSON.stringify(intent)}; ${form}.dir.value = ${JSON.stringify(dir)}; ${form}.start.checked = false;`;
  const made = async (intent) => (await api('GET', '/agents')).filter((x) => x.intent.startsWith(intent));
  const keep = await call('POST', '/snippets', { name: 'Keep', text: 'Keep it small.', when: 'always' });
  const gone = await call('POST', '/snippets', { name: 'Gone', text: 'Old advice.', when: 'pick' });
  await js(`document.querySelector('#new-btn').click()`);
  await until(`document.querySelectorAll('#new-snippets input[data-snippet]').length === 2`, 'both listed');
  await js(`document.querySelector('#new-snippets input[data-snippet="${gone.id}"]').click()`);
  await remove(gone.id);
  await js(`(() => { ${fill('Add a health check')} ${form}.requestSubmit(); })()`);
  await until(`!document.querySelector('#new-error').hidden`, 'told');
  assert.equal(await js(`document.querySelector('#new-error').textContent`), 'The snippet "Gone" was deleted, so nothing was added. Press the button again to go on without it.');
  assert.equal((await made('Add a health check')).length, 0);
  assert.deepEqual(await js(`[...document.querySelectorAll('#new-snippets label')].map((l) => [l.textContent.trim(), l.querySelector('input').checked])`), [['Keep', true]], 'the other stays ticked');
  await js(`${form}.requestSubmit()`);
  await until(`!document.querySelector('#new-dialog').open`, 'created');
  const a = await made('Add a health check');
  assert.deepEqual(a.map((x) => x.intent), ['Add a health check\n\n## Keep\n\nKeep it small.']);
  // Deleted between two openings, and sent the moment the form opens: last time's tick isn't in it.
  await remove(keep.id);
  await js(`(() => { document.querySelector('#new-btn').click(); ${fill('Add a version page')} ${form}.requestSubmit(); })()`);
  await until(`!document.querySelector('#new-dialog').open`, 'created at once', 10_000, `document.querySelector('#new-error').textContent`);
  const b = await made('Add a version page');
  assert.deepEqual(b.map((x) => x.intent), ['Add a version page']);
  for (const x of [...a, ...b]) await call('DELETE', `/agents/${x.id}`);
  // Queued in the backlog: what is ticked stays with the item, and its agent gets it.
  const run = (await api('GET', '/backlog')).autoRun;
  await call('POST', '/backlog/settings', { autoRun: false });
  const tip = await call('POST', '/snippets', { name: 'Tip', text: 'Use the cache.', when: 'pick' });
  const always = await call('POST', '/snippets', { name: 'Always', text: 'Every time.', when: 'always' });
  await js(`document.querySelector('#new-btn').click()`);
  await until(`document.querySelectorAll('#new-snippets input[data-snippet]').length === 2 && document.querySelector('#new-lenses input[data-lens="systems"]')`, 'the ticks');
  await js(`(() => { document.querySelector('#new-dialog input[name="when"][value="backlog"]').click(); ${form}.outcome.checked = true; for (const id of ['${tip.id}', '${always.id}']) document.querySelector('#new-snippets input[data-snippet="' + id + '"]').click(); document.querySelector('#new-lenses input[data-lens="systems"]').click(); ${fill('Add a queue page')} ${form}.requestSubmit(); })()`);
  await until(`!document.querySelector('#new-dialog').open`, 'queued', 10_000, `document.querySelector('#new-error').textContent`);
  const item = (await api('GET', '/backlog')).items.find((x) => x.title === 'Add a queue page');
  assert.deepEqual([item.snippets, item.lenses, item.outcome], [[tip.id], ['systems'], true]);
  await call('POST', `/backlog/${item.id}/start`);
  const [c] = await made('Add a queue page');
  assert.equal(c.intent, 'Add a queue page\n\n## Tip\n\nUse the cache.', 'the one ticked, and not the one unticked');
  assert.deepEqual(c.lenses, ['systems']);
  await call('POST', `/backlog/${item.id}/cancel`);
  await call('DELETE', `/backlog/${item.id}`);
  await call('DELETE', `/agents/${c.id}`);
  for (const s of [tip, always]) await remove(s.id);
  await call('POST', '/backlog/settings', { autoRun: run });
  await js(`document.querySelector('[data-tab="agents"]').click()`);
});

test('Ways of thinking: ticked in New agents onto its instructions; Think in its Brief reviews it aside, and Send has it weigh them', { skip }, async () => {
  const dir = path.join(home, 'lens-folder');
  fs.mkdirSync(dir, { recursive: true });
  const form = `document.querySelector('#new-form')`;
  await js(`document.querySelector('#new-btn').click()`);
  await until(`document.querySelectorAll('#new-lenses input[data-lens]').length === 3`, 'a tick for each lens');
  assert.deepEqual(await js(`[...document.querySelectorAll('#new-lenses label')].map((l) => [l.textContent.trim(), l.querySelector('input').checked])`), [['Critical', false], ['Systems', false], ['Differently', false]]);
  await js(`(() => { ${form}.intents.value = 'Add a rate limit'; ${form}.dir.value = ${JSON.stringify(dir)}; ${form}.start.checked = false; document.querySelector('#new-lenses input[data-lens="systems"]').click(); })()`);
  await js(`${form}.requestSubmit()`);
  await until(`!document.querySelector('#new-dialog').open`, 'created', 20_000, `[document.querySelector('#new-error')?.textContent, [...document.querySelectorAll('dialog[open]')].map((d) => d.id)]`);
  const a = (await api('GET', '/agents')).find((x) => x.intent === 'Add a rate limit');
  assert.deepEqual(a.lenses, ['systems']);
  // Think in its Brief: the review, with the lens it was started with.
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('.brief [data-act="think"]')`, 'Think beside Explain');
  await js(`document.querySelector('.brief [data-act="think"]').click()`);
  await until(`document.querySelector('.thinking h3')`, 'the review', 20_000);
  assert.deepEqual(await js(`[...document.querySelectorAll('.thinking h3')].map((h) => h.textContent)`), ['Systems thinking', 'What to do differently']);
  assert.deepEqual(await js(`[...document.querySelectorAll('.thinking input[data-think-lens]')].map((i) => [i.dataset.thinkLens, i.checked])`), [['critical', false], ['systems', true], ['strategic', false]]);
  assert.match(await js(`document.querySelector('.thinking').textContent`), /started with Systems/);
  // Another lens ticked, then sent: the agent is told those.
  await js(`document.querySelector('.thinking input[data-think-lens="critical"]').click()`);
  await js(`document.querySelector('.thinking [data-act="think-send"]').click()`);
  await until(`/Sent to the agent/.test(document.querySelector('.thinking .explain-foot')?.textContent ?? '')`, 'when it was sent');
  assert.ok((await api('GET', `/agents/${a.id}`)).thinking.sentAt);
  await width(390);
  assert.ok(await js(`document.querySelector('.thinking').getBoundingClientRect().right <= 390`), 'fits a phone');
  await width(1600);
  await fetch(`${base}/api/agents/${a.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
});

test('Docs review: a Google Docs link read in, reviewed with lenses; findings with their quotes, the one not in the doc marked', { skip }, async () => {
  await js(`document.querySelector('#docs-btn').click()`);
  await until(`document.querySelector('#docreview-body [data-doc-act="new"]')`, 'the reviews');
  await js(`document.querySelector('#docreview-body [data-doc-act="new"]').click()`);
  await until(`document.querySelector('[data-doc-form]')`, 'the form');
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-doc-form] select[name="kind"] option')].map((o) => o.value)`), ['auto', 'prd', 'design', 'spec', 'runbook', 'other']);
  await js(`(() => { const f = document.querySelector('[data-doc-form]'); f.link.value = 'https://docs.google.com/document/d/1DocFake_ui/edit'; f.querySelector('[data-doc-act="link"]').click(); })()`);
  await until(`/Payments must settle/.test(document.querySelector('[data-doc-form] textarea').value)`, 'the doc read from Drive', 15_000);
  assert.match(await js(`document.querySelector('[data-doc-name]').textContent`), /Read from https:\/\/docs\.google\.com\/document\/d\/1DocFake_ui\/edit · \d+ words/);
  assert.equal(await js(`document.querySelector('[data-doc-form]').title.value`), 'Drive doc 1DocFake_ui');
  await js(`(() => { const f = document.querySelector('[data-doc-form]'); f.querySelector('input[name="lens"][value="critical"]').click(); f.requestSubmit(); })()`);
  await until(`document.querySelector('#docreview-body .prd-counts')`, 'the review', 20_000);
  assert.match(await js(`document.querySelector('#docreview-body .prd-counts').textContent`), /Revise first · Design doc, RFC or ADR · 1 high · 1 medium · 1 low · 1 quote not found in the doc/);
  assert.deepEqual(await js(`[...document.querySelectorAll('#docreview-body .prd-list .prd-item')].map((li) => li.className)`), ['prd-item prd-differs-item', 'prd-item prd-sev-high', 'prd-item prd-sev-medium', 'prd-item prd-sev-low']);
  assert.match(await js(`document.querySelector('#docreview-body .prd-sev-high').textContent`), /Critical thinking[\s\S]*Payments must settle within 2 seconds[\s\S]*Write instead: Say p95 over a day/);
  assert.match(await js(`document.querySelector('#docreview-body .prd-sev-low').textContent`), /not found in the doc as quoted/);
  await js(`document.querySelector('[data-doc-show="questions"]').click()`);
  assert.match(await js(`document.querySelector('#docreview-body ol').textContent`), /Who owns the alert\?/);
  // To share: the PDF in its own tab, and a Google Doc when asked for.
  const share = `document.querySelector('#docreview-body [data-docshare]')`;
  assert.match(await js(`${share}.querySelector('a').getAttribute('href')`), /^\/api\/doc-share\/review\/\w+\/pdf$/);
  await js(`${share}.querySelector('[data-docshare-google]').click()`);
  await until(`/^https:\\/\\/docs\\.google\\.com\\/document/.test(${share}.querySelector('a.has')?.href ?? '')`, 'its Google Doc', 20_000);
  assert.equal(await js(`Boolean(${share}.querySelector('[data-docshare-google]'))`), false, 'made, and nothing changed since');
  await width(390);
  assert.ok(await js(`document.querySelector('#docreview-body .prd-counts').getBoundingClientRect().right <= 390`), 'fits a phone');
  assert.ok(await js(`${share}.getBoundingClientRect().right <= 390`), 'the share buttons too');
  await width(1600);
  await js(`document.querySelector('#docreview-dialog').close()`);
  for (const r of (await api('GET', '/doc-reviews')).reviews) await fetch(`${base}/api/doc-reviews/${r.id}`, { method: 'DELETE', headers: { 'x-agentmgr': '1' } });
});

test('Production readiness: a project checked, the agent\'s evidence shown and the line not in the file marked, signed off in the page', { skip }, async () => {
  const dir = path.join(home, 'prr-repo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), '# Ready web\n\nnpm start\n');
  await api('POST', '/projects', { shortcut: 'prrweb', dir });
  await api('PUT', '/readiness/template', { text: '## Docs\n- The README says how to run it\n- Config is documented\n## Ops\n- [person] On-call named' });
  await js(`document.querySelector('#readiness-btn').click()`);
  await until(`document.querySelector('#readiness-body tr[data-ready] [data-ready-act="run"]')`, 'the projects');
  await js(`[...document.querySelectorAll('#readiness-body tr[data-ready]')].find((tr) => /prr-repo/.test(tr.textContent)).querySelector('[data-ready-act="run"]').click()`);
  await until(`document.querySelector('#readiness-body .prd-counts')`, 'the result', 20_000);
  assert.match(await js(`document.querySelector('#readiness-body .prd-counts').textContent`), /Not ready · 1 of 3 items passed · 2 required items open/);
  assert.deepEqual(await js(`[...document.querySelectorAll('#readiness-body .prd-list .prd-item')].map((li) => li.className)`), ['prd-item prr-pass', 'prd-item prr-unverified', 'prd-item prr-waiting']);
  assert.match(await js(`document.querySelector('#readiness-body .prr-pass').textContent`), /README\.md:1[\s\S]*# Ready web/);
  assert.match(await js(`document.querySelector('#readiness-body .prr-unverified').textContent`), /not found as quoted/);
  // Signed off in the page: the verdict moves without checking again.
  await js(`document.querySelector('#readiness-body .prr-waiting [data-ready-act="sign"]').click()`);
  await until(`document.querySelector('[data-ready-signoff]')`, 'the sign-off form');
  await js(`(() => { const f = document.querySelector('[data-ready-signoff]'); f.note.value = 'Rota in PagerDuty'; f.requestSubmit(); })()`);
  await until(`/1 required item open/.test(document.querySelector('#readiness-body .prd-counts').textContent)`, 'signed off');
  assert.match(await js(`document.querySelector('#readiness-body [data-item^="on-call"]').textContent`), /Signed off by you on [\d-]+: Rota in PagerDuty/);
  await width(390);
  assert.ok(await js(`document.querySelector('#readiness-body .prd-counts').getBoundingClientRect().right <= 390`), 'fits a phone');
  await width(1600);
  await js(`document.querySelector('#readiness-dialog').close()`);
  await api('PUT', '/readiness/template', { reset: true });
});

test('Design doc: opened with its diagram drawn, with a PDF and a Google Doc to share', { skip }, async () => {
  const [a] = await api('POST', '/agents', { intents: ['Design a cache'] });
  const briefs = path.join(home, 'briefs', a.id);
  fs.mkdirSync(briefs, { recursive: true });
  fs.writeFileSync(path.join(briefs, 'DESIGN.md'), '# Design: cache\n## Architecture\n```mermaid\nflowchart LR\n  A --> B\n```\n');
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('.spec-buttons [data-doc="designdoc"].has')`, 'its design doc', 30_000);
  await js(`document.querySelector('.spec-buttons [data-doc="designdoc"]').click()`);
  await until(`document.querySelector('#doc-body .diagram svg')`, 'the diagram drawn', 20_000);
  const share = `document.querySelector('#doc-share')`;
  assert.equal(await js(`${share}.querySelector('a').getAttribute('href')`), `/api/doc-share/design/${a.id}/pdf`);
  const pdf = await fetch(`${base}/api/doc-share/design/${a.id}/pdf`);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  await pdf.arrayBuffer();
  await width(390);
  assert.ok(await js(`${share}.getBoundingClientRect().right <= 390`), 'fits a phone');
  await width(1600);
  await js(`document.querySelector('#doc-dialog').close()`);
  await api('DELETE', `/agents/${a.id}`);
});

test('Memo first: asked for in New agent, agreed on from the inbox, then the prototype decided on', { skip }, async () => {
  const f = `document.querySelector('#new-form')`;
  await js(`document.querySelector('#new-btn')?.click()`);
  assert.deepEqual(await js(`[${f}.memoFirst.checked, document.querySelector('#new-prototype').hidden]`), [false, true], 'off unless asked for');
  await js(`${f}.memoFirst.click()`);
  assert.deepEqual(await js(`[document.querySelector('#new-prototype').hidden, ${f}.prototype.value, ${f}.acceptance.disabled]`), [false, '4h', true]);
  await js(`${f}.memoFirst.click(); document.querySelector('#new-dialog').close()`);

  const [a] = await api('POST', '/agents', { intents: ['Make a tip calculator'], prototype: '1h' });
  const briefs = path.join(home, 'briefs', a.id);
  fs.mkdirSync(briefs, { recursive: true });
  fs.writeFileSync(path.join(briefs, 'MEMO.md'), '## What and why\nTips <b>fast</b>\n## Who it is for\nSam\n## What it is not\n- Accounting\n## Done looks like\n- 20% of 50 shows 10\n## Smallest proof\n- One page\n## Questions for you\n- Is it Sam?\n');
  const card = (k) => `document.querySelector('#inbox-view [data-need="${k}:${a.id}"]')`;
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  await until(card('memo'), 'its memo in the inbox', 30_000);
  assert.match(await js(`${card('memo')}.textContent.replace(/\\s+/g, ' ')`), /Tips <b>fast<\/b>.*For Sam.*It is not\s*Accounting.*It asks you\s*Is it Sam\?.*builds nothing until you agree/);
  await js(`${card('memo')}.querySelector('[data-ib="memo-open"]').click()`);
  const dlg = `document.querySelector('#memo-dialog')`;
  const part = (k) => `${dlg}.querySelector('[data-part="${k}"]')`;
  await until(`${dlg}.open && ${part('who')}`, 'the memo, to edit');
  // What is typed survives the page's updates.
  await js(`(() => { const t = ${part('not')}; t.value += '\\nA phone app'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await api('PATCH', `/agents/${a.id}`, { priority: 'P1' });
  await sleep(400);
  assert.equal(await js(`${part('not')}.value`), 'Accounting\nA phone app');
  assert.equal(await js(`${dlg}.querySelector('[data-docshare] a').getAttribute('href')`), `/api/doc-share/memo/${a.id}/pdf`);
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().width <= 390 && ${dlg}.scrollWidth <= ${dlg}.clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`${dlg}.querySelector('[data-memo="agree"]').click()`);
  await until(`!${dlg}.open && !${card('memo')}`, 'agreed, and out of the inbox');
  assert.deepEqual((await api('GET', `/agents/${a.id}`)).memo.memo.not, ['Accounting', 'A phone app']);

  // The prototype: its report, a change that needs a note, then continue.
  fs.writeFileSync(path.join(briefs, 'PROTOTYPE.md'), '## What works\nThe tip shows <img src=x onerror="window.hurt=1">\n## Cut\nSplitting\n## Recommendation\nContinue. It is quick.\n');
  await until(card('prototype'), 'its prototype in the inbox', 30_000);
  assert.match(await js(`${card('prototype')}.textContent.replace(/\\s+/g, ' ')`), /ready to see.*recommends: Continue\. It is quick\./);
  await js(`${card('prototype')}.querySelector('[data-ib="memo-open"]').click()`);
  await until(`${dlg}.open && /What works/.test(${dlg}.textContent)`, 'the prototype');
  assert.equal(await js(`window.hurt ?? null`), null);
  await js(`${dlg}.querySelector('[data-memo="change"]').click()`);
  assert.equal(await js(`document.activeElement === ${dlg}.querySelector('[data-note]')`), true, 'a change needs a note');
  await js(`${dlg}.querySelector('[data-memo="continue"]').click()`);
  await until(`!${dlg}.open && !${card('prototype')}`, 'decided');
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`/Memo agreed.*Prototype continued/.test(document.querySelector('.memo-row')?.textContent.replace(/\\s+/g, ' ') ?? '')`, 'on its page');
  await api('DELETE', `/agents/${a.id}`);
});

test('Behavior checks: asked for in New agent, agreed on from the inbox, the number of calls before Run, then what holds and what does not', { skip }, async () => {
  const f = `document.querySelector('#new-form')`;
  await js(`document.querySelector('#new-btn')?.click()`);
  assert.equal(await js(`${f}.behaviors.checked`), false, 'off unless asked for');
  await js(`document.querySelector('#new-dialog').close()`);
  const [a] = await api('POST', '/agents', { intents: ['Make a menu assistant'], behaviors: true });
  const briefs = path.join(home, 'briefs', a.id);
  fs.mkdirSync(briefs, { recursive: true });
  const list = { command: 'cat', behaviors: [{ name: 'Says <b>30</b>', blocking: true, cases: [{ input: 'It is 30 <img src=x onerror="window.hurt=2">', contains: '30' }] }, { name: 'Is polite', blocking: true, cases: [{ input: 'hello', contains: 'please' }] }, { name: 'Is short', cases: [{ input: 'x', contains: 'x' }] }] };
  fs.writeFileSync(path.join(briefs, 'BEHAVIORS.json'), JSON.stringify(list));
  const card = (k) => `document.querySelector('#inbox-view [data-need="${k}:${a.id}"]')`;
  const dlg = `document.querySelector('#behavior-dialog')`;
  const press = (act) => js(`${dlg}.querySelector('[data-beh="${act}"]').click()`);
  const text = () => js(`${dlg}.textContent.replace(/\\s+/g, ' ')`);
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  await until(card('behavior'), 'its behaviors in the inbox', 30_000);
  assert.match(await js(`${card('behavior')}.textContent`), /3 behaviors, 2 blocking the launch/);
  await js(`${card('behavior')}.querySelector('[data-ib="behavior-open"]').click()`);
  await until(`${dlg}.open && ${dlg}.querySelectorAll('.beh-item').length === 3`, 'the list');
  // What is chosen survives the page's updates.
  await js(`(() => { const el = ${dlg}.querySelector('[data-id="B3"] [data-f="drop"]'); el.click(); })()`);
  await api('PATCH', `/agents/${a.id}`, { priority: 'P1' });
  await sleep(400);
  assert.equal(await js(`${dlg}.querySelector('[data-id="B3"] [data-f="drop"]').checked`), true);
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().width <= 390 && ${dlg}.scrollWidth <= ${dlg}.clientWidth + 1`), 'fits a phone');
  await width(1600);
  await press('agree');
  await until(`${dlg}.querySelector('[data-runs]')`, 'agreed');
  assert.match(await text(), /Not ready to launch\. Its behavior checks have not been run yet.*2 examples, 3 times each: 6 runs of the product\./);
  await js(`(() => { const el = ${dlg}.querySelector('[data-runs]'); el.value = '1'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.match(await text(), /1 time each: 2 runs of the product\. A quick look/);
  await js(`(() => { const el = ${dlg}.querySelector('[data-runs]'); el.value = '4'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await press('run');
  await until(`${dlg}.querySelector('.beh-below')`, 'the result', 30_000);
  assert.deepEqual(await js(`[...${dlg}.querySelectorAll('.beh-item')].map((el) => [el.dataset.id, el.querySelector('.beh-state').textContent])`), [['B2', 'Under its bar'], ['B1', 'Holds']], 'the weakest first');
  assert.match(await text(), /0 of 4 runs \(0%\).*does not contain "please"hello/);
  assert.equal(await js(`window.hurt ?? null`), null);
  await js(`${dlg}.close()`);
  await until(card('behaviorrun'), 'the result in the inbox');
  await js(`${card('behaviorrun')}.querySelector('[data-ib="behavior-open"]').click()`);
  await until(`${dlg}.open && ${dlg}.querySelector('[data-beh="cut"]')`, 'open again');
  await press('cut');
  assert.equal((await api('GET', `/agents/${a.id}`)).behavior.count, 2, 'pressed twice to cut');
  await press('cut');
  await until(`/Ready to launch/.test(${dlg}.textContent)`, 'cut, and what is left holds');
  await js(`${dlg}.close(); document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`/Behavior 1 of 1 hold/.test(document.querySelector('.beh-row')?.textContent.replace(/\\s+/g, ' ') ?? '')`, 'on its page');
  await api('DELETE', `/agents/${a.id}`);
});

test('First use: off in New agent, tried from the page, what went wrong in the inbox and sent back, and it fits a phone', { skip }, async () => {
  const repo = path.join(home, 'firstuse-repo');
  fs.mkdirSync(repo, { recursive: true });
  const g = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: repo });
  g('init', '-q');
  fs.writeFileSync(path.join(repo, 'README.md'), '# x\n');
  g('add', '.');
  g('commit', '-q', '-m', 'first');
  await js(`document.querySelector('#new-btn')?.click()`);
  assert.equal(await js(`document.querySelector('#new-form').firstUse.checked`), false, 'off unless asked for');
  await js(`document.querySelector('#new-dialog').close()`);

  const [a] = await api('POST', '/agents', { intents: ['A bill splitter'], dir: repo });
  const row = `document.querySelector('.fu-row')`;
  const dlg = `document.querySelector('#firstuse-dialog')`;
  const press = (act) => js(`${dlg}.querySelector('[data-fu="${act}"]').click()`);
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('.card.brief')`, 'its page');
  // The stand-in agent writes a brief of its own as it starts: after that, ours stays.
  for (const end = Date.now() + 20_000; !(await api('GET', `/agents/${a.id}`)).brief && Date.now() < end; ) await sleep(100);
  assert.equal(await js(`Boolean(${row})`), false, 'nothing about it before it is done');
  fs.writeFileSync(path.join(home, 'briefs', a.id, 'BRIEF.md'), '# Bills\n**Status:** done\n\n## Problem\nBills\n');
  await until(`/not tried.*Try it as a new user/.test(${row}?.textContent.replace(/\\s+/g, ' ') ?? '')`, 'offered when it is done', 30_000);
  await js(`${row}.querySelector('button').click()`);
  await until(`${dlg}.open && ${dlg}.querySelector('[data-task]')`, 'the dialog');
  // What is typed survives the page's updates.
  await js(`${dlg}.querySelector('[data-task]').value = 'Split 90 by 3'`);
  await js(`${dlg}.querySelector('[data-auto]').click()`);
  await until(`/when the agent says/.test(document.body.textContent) && ${dlg}.querySelector('[data-auto]').checked && !${dlg}.querySelector('[data-fu="run"]').disabled`, 'turned on');
  await api('POST', `/agents/${a.id}/firstuse/auto`, { on: false });
  await until(`!${dlg}.querySelector('[data-auto]').checked`, 'off again');
  if (!(await api('GET', `/agents/${a.id}`)).firstUse.running) {
    assert.equal(await js(`${dlg}.querySelector('[data-task]').value`), 'Split 90 by 3');
    await press('run');
  }
  await until(`/Being tried now/.test(${dlg}.textContent)`, 'under way');
  const { testerId } = (await api('GET', `/agents/${a.id}`)).firstUse.running;
  await until(`/tries /.test(document.querySelector('#agent-list li[data-id="${testerId}"]')?.textContent ?? '')`, 'marked in the list');
  fs.mkdirSync(path.join(home, 'briefs', testerId), { recursive: true });
  fs.writeFileSync(
    path.join(home, 'briefs', testerId, 'FIRSTUSE.json'),
    JSON.stringify({ done: 'no', summary: 'Pressing Split <img src=x onerror="window.hurt=3">', task: 'Split', steps: [{ did: 'npm start', result: 'ok' }, { did: 'Split', result: 'stuck' }], problems: [{ title: 'It crashes <b>here</b>', severity: 'stuck', where: 'the page', tried: 'Split', got: `TypeError ${'x'.repeat(300)}`, expected: '30' }], evidence: 'nothing' }),
  );
  await until(`/They got stuck/.test(${dlg}.textContent)`, 'the report', 30_000);
  const text = await js(`${dlg}.textContent.replace(/\\s+/g, ' ')`);
  assert.match(text, /It crashes <b>here<\/b>.*Got stuck.*The app does not merge this by itself: a new user could not do its main task/);
  assert.equal(await js(`window.hurt ?? null`), null);
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().width <= 390 && ${dlg}.scrollWidth <= ${dlg}.clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`${dlg}.close(); document.querySelector('[data-tab="inbox"]').click()`);
  const card = `document.querySelector('#inbox-view [data-need="firstuse:${a.id}"]')`;
  await until(card, 'in the inbox');
  assert.match(await js(`${card}.textContent`), /Tried as a new user: they got stuck/);
  await js(`${card}.querySelector('[data-ib="firstuse-send"]').click()`);
  await until(`!${card}`, 'sent, and out of the inbox');
  assert.ok((await api('GET', `/agents/${a.id}`)).firstUse.last.sentAt);
  await api('DELETE', `/agents/${a.id}`);
});

test('Acceptance: what done means waits in the inbox, the points changed and agreed, then each one with what the check found', { skip }, async () => {
  const repo = path.join(home, 'accept-repo');
  fs.mkdirSync(repo, { recursive: true });
  const g = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: repo });
  g('init', '-q');
  fs.writeFileSync(path.join(repo, 'README.md'), '# x\n');
  g('add', '.');
  g('commit', '-q', '-m', 'first');
  // Asked for in New agent.
  await js(`document.querySelector('#new-btn')?.click()`);
  assert.match(await js(`document.querySelector('#new-dialog input[name="acceptance"]').closest('label').textContent.replace(/\\s+/g, ' ')`), /Agree on what done means first/);
  assert.equal(await js(`document.querySelector('#new-dialog input[name="acceptance"]').checked`), false, 'off unless asked for');
  await js(`document.querySelector('#new-dialog').close()`);

  const [a] = await api('POST', '/agents', { intents: ['Add a CSV export'], dir: repo, acceptance: true });
  const row = `document.querySelector('.acc-row')`;
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`${row} && /being written/.test(${row}.textContent)`, 'its points are being written');
  assert.equal(await js(`${row}.querySelector('[data-act="accept-open"]').disabled`), true);

  // The agent writes its spec: a card in the inbox with the points.
  const briefs = path.join(home, 'briefs', a.id);
  fs.mkdirSync(briefs, { recursive: true });
  fs.writeFileSync(path.join(briefs, 'SPEC.md'), '# Spec: export\n## Acceptance criteria\n- GET /export.csv answers 200\n- The first row is the header\n- It is fast <b>enough</b>\n');
  const card = `document.querySelector('#inbox-view [data-need="acceptance:${a.id}"]')`;
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  await until(card, 'its card in the inbox', 30_000);
  assert.match(await js(`${card}.textContent.replace(/\\s+/g, ' ')`), /Done means.*What done means: 3 points.*GET \/export\.csv answers 200.*The first row is the header.*It is fast <b>enough<\/b>.*The agent changes nothing until you agree/);

  // Change points: reword one, take one out, add one of your own; what is typed survives the page's updates.
  await js(`${card}.querySelector('[data-ib="accept-open"]').click()`);
  const dlg = `document.querySelector('#accept-dialog')`;
  await until(`${dlg}.open && ${dlg}.querySelectorAll('[data-acc-point]').length === 3`, 'the points, to edit');
  assert.match(await js(`${dlg}.querySelector('#acc-title').textContent`), /^What done means: /);
  assert.match(await js(`${dlg}.querySelector('#acc-body .hint').textContent`), /changes nothing until you agree/);
  await js(`(() => { const t = ${dlg}.querySelector('[data-acc-point="1"]'); t.value = 'The first row is the header, in table order #notmet'; })()`);
  await js(`${dlg}.querySelector('[data-acc-remove="2"]').click()`);
  await js(`${dlg}.querySelector('[data-acc="add"]').click()`);
  assert.equal(await js(`document.activeElement === ${dlg}.querySelector('[data-acc-point="2"]')`), true, 'the new point has the cursor');
  await js(`(() => { ${dlg}.querySelector('[data-acc-point="2"]').value = 'Dates are ISO 8601'; })()`);
  await api('PATCH', `/agents/${a.id}`, { priority: 'P1' });
  await sleep(400);
  assert.deepEqual(await js(`[...${dlg}.querySelectorAll('[data-acc-point]')].map((t) => t.value)`), ['GET /export.csv answers 200', 'The first row is the header, in table order #notmet', 'Dates are ISO 8601'], 'not written over');
  assert.match(await js(`${dlg}.querySelector('[data-acc="agree"]').textContent`), /^Agree and start$/);
  await js(`${dlg}.querySelector('[data-acc="agree"]').click()`);
  await until(`${dlg}.querySelectorAll('.acc-list li').length === 3`, 'agreed: the points, not checked yet');
  assert.match(await js(`${dlg}.querySelector('#acc-body').textContent.replace(/\\s+/g, ' ')`), /Agreed .* Not checked yet: the work is scored against these when the agent says it is done\..*Not checked yet GET \/export\.csv answers 200.*table order #notmet \(yours\).*Dates are ISO 8601 \(yours\)/);
  const got = (await api('GET', `/agents/${a.id}`)).acceptance;
  assert.deepEqual(got.points.map((p) => p.from), ['agent', 'you', 'you']);
  await until(`!${card}`, 'out of the inbox');

  // Checked: each point with what was found and why; the one not met is plain to see, also on the agent.
  fs.writeFileSync(path.join(repo, 'export.js'), 'export const csv = () => "a,b\\n";\n');
  await js(`${dlg}.querySelector('[data-acc="check"]').click()`);
  await until(`${dlg}.querySelector('.acc-chip.acc-not_met')`, 'checked', 30_000);
  assert.deepEqual(await js(`[...${dlg}.querySelectorAll('.acc-list li .acc-chip')].map((c) => c.textContent)`), ['Met', 'Not met', 'Met']);
  assert.match(await js(`${dlg}.querySelector('.acc-list li:nth-child(2) .acc-evidence').textContent`), /seen in H1/);
  assert.match(await js(`${dlg}.querySelector('#acc-body .hint').textContent`), /^Agreed .*\. Checked /);
  // The scores can show a moment before the button catches up (on the next update of the agent).
  await until(`${dlg}.querySelector('[data-acc="check"]').textContent === 'Check again'`, 'Check again', 10_000);
  assert.ok(await js(`document.documentElement.scrollWidth <= window.innerWidth`), 'no sideways scroll');
  // On a phone: the dialog fits.
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().width <= 390 && ${dlg}.scrollWidth <= ${dlg}.clientWidth + 1`), 'fits a phone');
  await width(1600);

  // Change the points afterwards: back to editing, and cancel leaves them.
  await js(`${dlg}.querySelector('[data-acc="edit"]').click()`);
  await until(`${dlg}.querySelectorAll('[data-acc-point]').length === 3`, 'editing the agreed points');
  assert.match(await js(`${dlg}.querySelector('[data-acc="agree"]').textContent`), /^Agree on these$/);
  await js(`${dlg}.querySelector('[data-acc="cancel"]').click()`);
  await until(`${dlg}.querySelectorAll('.acc-list li').length === 3`, 'back to the results');
  await js(`${dlg}.querySelector('[data-acc="close"]').click()`);
  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`${row} && /2 of 3 met, 1 not met/.test(${row}.textContent)`, 'on the agent: 2 of 3 met');
  assert.ok(await js(`${row}.querySelector('.tag').classList.contains('acc-bad')`));
  await api('DELETE', `/agents/${a.id}`).catch(() => {});
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('1.72 on a phone: Why on a review line, Try this path, the guess, and Glance with Your calibration and Night watch', { skip }, async () => {
  const repo = path.join(home, 'r172');
  fs.mkdirSync(repo, { recursive: true });
  const g = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd });
  g(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'README.md'), '# cart\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');

  // The guess, in New agent: given with it, kept on it.
  await js(`document.querySelector('#new-btn')?.click()`);
  await until(`document.querySelector('#new-dialog').open`, 'New agent');
  assert.deepEqual(await js(`[...document.querySelectorAll('#new-dialog .guess-row select')].map((s) => s.name)`), ['guessFinish', 'guessHours', 'guessReview']);
  await js(`document.querySelector('#new-dialog').close()`);
  const [a] = await api('POST', '/agents', { intents: ['Fix the cart total'], dir: repo, worktree: true, guess: { finish: 'yes', hours: 2, review: 'look' } });
  assert.deepEqual([a.guess.finish, a.guess.hours, a.guess.review], ['yes', 2, 'look']);
  let ra;
  for (let i = 0; i < 100 && !(ra = await api('GET', `/agents/${a.id}`)).workdir; i++) await sleep(200);
  for (let i = 0; i < 100 && (await api('GET', `/agents/${a.id}`)).status !== 'running'; i++) await sleep(200);
  ra = await api('GET', `/agents/${a.id}`);
  // Its change, and the edit that wrote it in its conversation.
  fs.writeFileSync(path.join(ra.workdir, 'cart.js'), 'export const total = (xs) =>\n  xs.reduce((n, x) => n + x.cents, 0);\n');
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.join(home, 'claude');
  const { transcriptPath } = await import('../src/tracker.js');
  const file = transcriptPath(ra.workdir, ra.sessionId);
  process.env.CLAUDE_CONFIG_DIR = prev;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const at = new Date().toISOString();
  fs.appendFileSync(file, `${JSON.stringify({ type: 'user', timestamp: at, message: { content: 'Sum the cart in <cents>' } })}\n${JSON.stringify({ type: 'assistant', timestamp: at, message: { content: [{ type: 'text', text: 'Cents avoid rounding.' }, { type: 'tool_use', id: 't1', name: 'Write', input: { file_path: path.join(ra.workdir, 'cart.js'), content: 'export const total = (xs) =>\n  xs.reduce((n, x) => n + x.cents, 0);\n' } }] } })}\n`);

  await js(`document.querySelector('[data-tab="agents"]').click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('[data-act="changes"]:not([disabled])')`, 'Review changes');
  await js(`document.querySelector('[data-act="changes"]').click()`);
  const rv = `document.querySelector('#review-dialog')`;
  await until(`${rv}.open && ${rv}.querySelector('tr.rv-add .rv-why')`, 'an added line with its ?', 20_000);
  await width(390);
  await js(`${rv}.querySelector('tr.rv-add:nth-of-type(2) .rv-why, tr.rv-add .rv-why').click()`);
  await until(`${rv}.querySelector('.rv-why-body') || ${rv}.querySelector('.rv-why-row .hint:not(:empty)')?.textContent.includes('No edit')`, 'why it is there', 15_000);
  const why = await js(`${rv}.querySelector('.rv-why-row').textContent.replace(/\\s+/g, ' ')`);
  assert.match(why, /Why is this line here\? Written by Write.* What it was asked ?Sum the cart in <cents> What it said just before ?Cents avoid rounding\./);
  assert.ok(await js(`${rv}.querySelector('.rv-why-row').getBoundingClientRect().right <= 390 + 1 && document.documentElement.scrollWidth <= 390`), 'fits a phone');
  await js(`${rv}.querySelector('[data-rv-why-close]').click()`);
  await until(`!${rv}.querySelector('.rv-why-row')`, 'closed');
  // The changes explained: shared with their code (Copy for sharing); no pull request, so nothing to post to.
  const wt = await api('POST', `/agents/${a.id}/docs/walkthrough`);
  assert.match(wt.docs.walkthrough.markdown, /```diff\n[\s\S]*\+export const total/, 'each explanation with its code');
  await until(`${rv}.querySelector('[data-rv-wt-copy]')`, 'Copy for sharing', 15_000);
  assert.equal(await js(`Boolean(${rv}.querySelector('[data-rv-wt-post]'))`), false, 'no pull request: no Post to PR');
  await js(`${rv}.querySelector('[data-rv-wt-copy]').click()`);
  await until(`[...document.querySelectorAll('.toast')].some((t) => /Copied: each explanation with its code|Saved as a Markdown file/.test(t.textContent))`, 'copied (or saved where there is no clipboard)');
  await width(1600);
  await js(`${rv}.close()`);

  // Try this path: on the path it did not take, starting a race.
  const briefs = path.join(home, 'briefs', a.id);
  for (let i = 0; i < 50 && !fs.existsSync(path.join(briefs, 'BRIEF.md')); i++) await sleep(200);
  await sleep(300);
  fs.writeFileSync(path.join(briefs, 'BRIEF.md'), 'Status: working\n## Problem\nx\n## Options\n1. Sum in cents: one pass | now: high | later: medium | cost: small | risk: low | when: always\n2. Money type: a class | now: low | later: high | cost: medium | risk: medium | when: more currencies\n- Preferred: 1, because it is small\n## Results\nOutcome: in progress\n');
  await until(`document.querySelector('.results [data-act="try-path"][data-path="2"]')`, 'Try this path on path 2', 20_000);
  assert.equal(await js(`document.querySelectorAll('.results [data-act="try-path"]').length`), 1, 'not on the path it takes');
  await js(`document.querySelector('.results [data-act="try-path"]').click()`);
  await until(`document.querySelector('#race-dialog').open`, 'the race opens');
  await until(`document.querySelector('.results [data-act="try-path-open"]')`, 'being tried, by whom');
  const race = (await api('GET', `/agents/${a.id}`)).raceId;
  const other = (await api('GET', `/races/${race}`)).rows.find((r) => r.id !== a.id);
  await js(`document.querySelector('#race-dialog').close()`);

  // Glance on a phone: your calibration, and night watch turned on and off.
  await width(390);
  await js(`document.querySelector('#glance-btn').click()`);
  const gl = `document.querySelector('#glance-dialog')`;
  await until(`${gl}.open && ${gl}.querySelector('.gl-line')`, 'the glance');
  await js(`${gl}.querySelector('[data-gl="calibration"]').click()`);
  await until(`${gl}.querySelector('.cal-lines')`, 'your calibration');
  assert.match(await js(`${gl}.querySelector('.cal-lines').textContent`), /No guess has settled yet|Whether it finishes/);
  assert.ok(await js(`${gl}.scrollWidth <= ${gl}.clientWidth + 1 && ${gl}.getBoundingClientRect().right <= 390`), 'calibration fits a phone');
  await js(`${gl}.querySelector('[data-gl-back]').click()`);
  await until(`${gl}.querySelector('.gl-line')`, 'back to the glance');
  await js(`${gl}.querySelector('[data-gl="night"]').click()`);
  await until(`${gl}.querySelector('[data-nw="enabled"]')`, 'night watch');
  assert.equal(await js(`${gl}.querySelector('[data-nw="enabled"]').checked`), false, 'off until turned on');
  await js(`(() => { const c = ${gl}.querySelector('[data-nw="enabled"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  // The box is ticked at once; the setting is saved when the page's request reaches the daemon.
  for (let i = 0; i < 30 && !(await api('GET', '/night-watch')).settings.enabled; i++) await sleep(100);
  assert.equal((await api('GET', '/night-watch')).settings.enabled, true);
  await js(`(() => { const s = ${gl}.querySelector('[data-nw="hour"]'); s.value = '5'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  for (let i = 0; i < 30 && (await api('GET', '/night-watch')).settings.hour !== 5; i++) await sleep(100);
  assert.equal((await api('GET', '/night-watch')).settings.hour, 5);
  await js(`${gl}.querySelector('[data-nw="run"]').click()`);
  await until(`/Last run/.test(${gl}.textContent)`, 'run now', 20_000);
  assert.ok(await js(`${gl}.scrollWidth <= ${gl}.clientWidth + 1 && ${gl}.getBoundingClientRect().right <= 390`), 'night watch fits a phone');
  await api('PUT', '/night-watch', { enabled: false });
  await js(`${gl}.querySelector('[data-gl="close"]').click()`);
  await width(1600);

  await api('DELETE', `/races/${race}`).catch(() => {});
  for (const id of [other.id, a.id]) await api('DELETE', `/agents/${id}?deleteWorkspace=1`).catch(() => {});
  assert.deepEqual(errors, [], 'no errors on the page');
});

// Last: it restarts the daemon.
test('the new screens: a secret asked for in the inbox, Secrets, Cloud runs, Share, Talk, Slack in Alerts, network limits on a project', { skip }, async () => {
  const [a] = await api('POST', '/agents', { intents: ['Needs a key'], start: false });
  await fetch(`${base}/api/agents/${a.id}/secrets/request`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agentmgr': '1', 'x-agentmgr-agent': a.id }, body: JSON.stringify({ name: 'PAY_KEY', why: 'the payment tests' }) });
  await js(`document.querySelector('[data-tab="inbox"], #tab-inbox, [data-view="inbox"]')?.click()`);
  await until(`document.querySelector('[data-need="secret:${a.id}:PAY_KEY"]')`, 'the ask in the inbox');
  const card = `document.querySelector('[data-need="secret:${a.id}:PAY_KEY"]')`;
  assert.match(await js(`${card}.textContent.replace(/\\s+/g, ' ')`), /Asks for the secret PAY_KEY.*For: the payment tests/);
  await js(`${card}.querySelector('[data-ib="secret-agent"]').click()`);
  await until(`/Type the value of PAY_KEY first/.test(document.body.textContent)`, 'a value is needed first');
  // Typed and pressed together: the inbox may redraw in between otherwise.
  await js(`(() => { const c = ${card}; c.querySelector('[data-secret-value]').value = 'pk_test_9'; c.querySelector('[data-ib="secret-agent"]').click(); })()`);
  await until(`!${card}`, 'answered: gone');
  assert.ok((await api('GET', '/vault')).secrets.some((x) => x.name === 'PAY_KEY' && x.agents.includes(a.id)));
  // Secrets in the menu: listed without the value.
  await js(`document.querySelector('#vault-btn').click()`);
  await until(`document.querySelector('.vault-dialog')?.open && /PAY_KEY/.test(document.querySelector('.vault-list')?.textContent ?? '')`, 'Secrets');
  assert.equal(await js(`document.querySelector('.vault-dialog').textContent.includes('pk_test_9')`), false);
  await js(`document.querySelector('.vault-dialog [data-vault-close]').click()`);
  // Cloud runs.
  await js(`document.querySelector('#cloud-btn').click()`);
  await until(`document.querySelector('.cloud-dialog')?.open && /Cloud runs/.test(document.querySelector('.cloud-dialog').textContent)`, 'Cloud runs');
  assert.equal(await js(`document.querySelector('.cloud-dialog [data-cloud-run]').disabled`), true, 'nothing to start before a project is set up');
  await js(`document.querySelector('.cloud-dialog [data-cloud-close]').click()`);
  // Slack in Alerts.
  await js(`document.querySelector('#alerts-btn').click()`);
  await until(`/Start and talk to agents from Slack/.test(document.querySelector('#slackbot-box')?.textContent ?? '')`, 'Slack in Alerts');
  await js(`document.querySelector('#alerts-close').click()`);
  // Share and Talk on the terminal bar.
  assert.ok(await js(`Boolean(document.querySelector('#share-open') && document.querySelector('#talk-open'))`));
  // Focus: the menu, the bar, only judgement in the inbox, and the end.
  await js(`document.querySelector('#focus-menu-btn').click()`);
  await js(`document.querySelector('.focus-menu [data-focus-min="30"]').click()`);
  await until(`!document.querySelector('#focus-bar').hidden && /Only what needs your judgement shows/.test(document.querySelector('#focus-bar').textContent)`, 'the focus bar');
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  await until(`/◐ Focus: only what needs your judgement/.test(document.querySelector('#inbox-view').textContent)`, 'the inbox in focus');
  await js(`document.querySelector('#focus-bar [data-focus="stop"]').click()`);
  await until(`document.querySelector('#focus-bar').hidden && document.querySelector('#focus-btn').hidden`, 'focus ended');
  // The system design editor: a project, its starting outline, saved.
  await js(`document.querySelector('#design-btn').click()`);
  await until(`document.querySelector('.design-dialog')?.open`, 'System design');
  // The first project the page knows.
  const sc = await js(`document.querySelector('.design-dialog [name=project]').options[1]?.value ?? null`);
  if (sc) {
    // A decision of yours on the project, offered for the design's Decisions.
    const d = await api('POST', '/decisions', { project: sc, title: 'Which database?', decision: 'SQLite until we have two servers' });
    await js(`(() => { const s = document.querySelector('.design-dialog [name=project]'); s.value = ${JSON.stringify(sc)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(`/## Parts/.test(document.querySelector('.design-dialog [name=markdown]')?.value ?? '')`, 'the outline');
    await until(`/SQLite until we have two servers/.test(document.querySelector('.design-dialog .design-answers')?.textContent ?? '')`, 'your answer offered');
    await js(`document.querySelector('.design-dialog [data-add-decision]').click()`);
    assert.match(await js(`document.querySelector('.design-dialog [name=markdown]').value`), /## Decisions\n- A decision, and why \(what was given up for it\)\.\n- Which database: SQLite until we have two servers\n$/, 'at the end of Decisions');
    await js(`document.querySelector('.design-dialog [data-design="save"]').click()`);
    await until(`/Saved/.test(document.querySelector('.design-dialog .design-edit .hint')?.textContent ?? '')`, 'saved');
    assert.match((await api('GET', `/systems/${sc}`)).markdown, /## Parts[\s\S]*- Which database: SQLite until we have two servers/);
    await until(`!document.querySelector('.design-dialog .design-answers')`, 'in the design now: no longer offered');
    await api('DELETE', `/decisions/${encodeURIComponent(d.id)}`);
  }
  await js(`document.querySelector('.design-dialog [data-design="close"]').click()`);
  await api('DELETE', '/vault/PAY_KEY');
  await api('DELETE', `/agents/${a.id}`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('About: Restart asks first, and the engines are listed with their versions', { skip }, async () => {
  await js(`document.querySelector('#about-btn').click()`);
  await until(`document.querySelector('#about-dialog').open && document.querySelector('#about-engines')`, 'About open');
  const pid = (await api('GET', '/about')).daemon.pid;
  await js(`document.querySelector('#about-restart').click()`);
  await until(`document.querySelector('#update-dialog').open && /Restart Agent Manager\?/.test(document.querySelector('#update-title').textContent)`, 'asked first');
  assert.ok(await js(`Boolean(document.querySelector('#update-actions [data-up="restart-go"]'))`));
  await js(`document.querySelector('#update-actions [data-up="cancel"]').click()`);
  await until(`!document.querySelector('#update-dialog').open`, 'cancelled');
  assert.equal((await api('GET', '/about')).daemon.pid, pid, 'nothing restarted');
  const rows = await api('GET', '/engines/versions');
  if (rows.length) await until(`document.querySelectorAll('#about-engines .eng-list li').length === ${rows.length}`, 'one line per engine');
  await until(`/started/.test(document.querySelector('#about-history')?.textContent ?? '')`, 'the history: when this daemon started');
  // Folded to one line until opened, and stays open when it loads again.
  assert.equal(await js(`document.querySelector('#about-history details').open`), false, 'history folded');
  assert.match(await js(`document.querySelector('#about-history summary').textContent`), /History\s+\d+ · last /);
  await js(`document.querySelector('#about-history summary').click()`);
  await until(`document.querySelector('#about-history details').open`, 'history opened');
  await js(`document.querySelector('#about-close').click()`);
  await js(`document.querySelector('#about-btn').click()`);
  await until(`document.querySelector('#about-dialog').open && document.querySelector('#about-history details')?.open`, 'still open the next time');
  await js(`document.querySelector('#about-close').click()`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('a terminal connects again by itself after the daemon restarts', { skip }, async () => {
  const [a] = await api('GET', '/agents');
  const rows = `(document.querySelector('#terminal .xterm-rows')?.textContent ?? '')`;
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`[...document.querySelectorAll('#detail-body button')].some((x) => x.textContent.trim() === 'Open terminal')`, 'Open terminal');
  await js(`[...document.querySelectorAll('#detail-body button')].find((x) => x.textContent.trim() === 'Open terminal').click()`);
  await until(`${rows}.includes('fake-claude ready')`, 'the session in the terminal', 15_000);

  const exited = new Promise((r) => daemon.once('exit', r));
  daemon.kill('SIGTERM');
  await exited;
  await until(`${rows}.includes('connection lost; connecting again')`, 'said in the terminal');
  await startDaemon(Number(new URL(base).port));
  // The hello redraws the screen: the note goes, the session is back.
  await until(`!${rows}.includes('connection lost') && ${rows}.includes('fake-claude ready')`, 'the terminal back', 30_000, rows);
  await until(`document.querySelector('#conn').classList.contains('ok')`, 'the events stream back too');
  const [last] = await api('GET', '/history');
  assert.deepEqual([last.kind, last.after], ['start', 'signal'], 'the history says the system stopped it and it started again');
  assert.equal(await js(`document.querySelector('#bg-chip').hidden`), true, 'nothing wrong in the background: no chip');
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Repo memory: how full it is, Tidy merges and drops what is out of date, what went is in the archive', { skip }, async () => {
  const a = (await api('GET', '/agents')).find((x) => x.intent === 'Task 1');
  await api('PUT', `/agents/${a.id}/memory`, { text: '# What agents learned here\n\n- Use pnpm, not npm (you, 2026-12-01)\n- Old way: npm #stale (you, 2026-01-01)\n- Use pnpm, not npm (you, 2026-12-01)\n' });
  await js(`document.querySelector('[data-tab="agents"]')?.click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('[data-act="memory"]')`, 'Repo memory on the agent');
  await js(`document.querySelector('[data-act="memory"]').click()`);
  await until(`document.querySelector('#memory-dialog').open && /3 learnings · 0\\.\\d of 16 KB/.test(document.querySelector('#memory-meta').textContent)`, 'the memory and how full it is');
  await js(`document.querySelector('#memory-tidy').click()`);
  await until(`[...document.querySelectorAll('.toast')].some((t) => /Tidied: 3 learnings → 1; what was dropped is kept in the archive/.test(t.textContent))`, 'tidied', 15_000);
  assert.equal(await js(`document.querySelector('#memory-form').text.value`), '# What agents learned here\n\n- Use pnpm, not npm (you, 2026-12-01)\n');
  assert.match(await js(`document.querySelector('#memory-meta').textContent`), /^1 learning · 0\.\d of 16 KB · 1 older in the archive \(.+\.archive\.md\)$/);
  assert.equal(await js(`document.querySelector('#memory-tidy').textContent`), 'Tidy');
  await js(`document.querySelector('#memory-close').click()`);
  await api('PUT', `/agents/${a.id}/memory`, { text: '' });
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Ask on the side: a question answered while the agent works, the message it drafts edited and sent; fits a phone', { skip }, async () => {
  const a = (await api('GET', '/agents')).find((x) => x.intent === 'Task 2');
  await js(`document.querySelector('[data-tab="agents"]')?.click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('#detail-body [data-act="side"]')`, 'Ask on the side on the agent');
  await js(`document.querySelector('#detail-body [data-act="side"]').click()`);
  const dlg = `document.querySelector('#side-dialog')`;
  await until(`${dlg}.open && /Ask anything about what this agent is doing/.test(${dlg}.textContent)`, 'the side panel, empty');
  assert.equal(await js(`document.querySelector('#side-agent').textContent`), a.name);
  // Enter asks; a change to what the agent should do comes with a message to send.
  await js(`(() => { const t = document.querySelector('#side-form').text; t.value = 'It must survive restarts #change'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await until(`${dlg}.querySelectorAll('.side-turn.buddy').length === 1 && !document.querySelector('#side-handoff').hidden`, 'the answer, and a message offered');
  assert.match(await js(`${dlg}.querySelector('.side-turn.buddy').textContent`), /it keeps the cache in memory/);
  assert.equal(await js(`document.querySelector('#side-form').handoff.value`), 'Use SQLite for the cache instead of memory, so it survives restarts.');
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().right <= 390 + 1 && document.querySelector('#side-thread').scrollWidth <= document.querySelector('#side-thread').clientWidth + 1`), 'fits a phone');
  await width(1600);
  // Edited, then sent: it goes to the agent's queue and shows in the thread.
  await js(`(() => { document.querySelector('#side-form').handoff.value = 'Use SQLite for the cache: it must survive restarts.'; document.querySelector('#side-send').click(); })()`);
  await until(`${dlg}.querySelector('.side-turn.sent') && document.querySelector('#side-handoff').hidden`, 'sent');
  assert.match(await js(`${dlg}.querySelector('.side-turn.sent').textContent`), /Sent to .*Use SQLite for the cache: it must survive restarts\./);
  assert.equal((await api('GET', `/agents/${a.id}/side`)).turns.at(-1).text, 'Use SQLite for the cache: it must survive restarts.');
  // Closed and opened again at once: the browser says "closed" late, which must not lose the new conversation.
  await js(`(() => { document.querySelector('#side-chat-close').click(); document.querySelector('#detail-body [data-act="side"]').click(); })()`);
  await until(`${dlg}.open && ${dlg}.querySelector('.side-turn.sent')`, 'the panel again');
  await js(`(() => { const f = document.querySelector('#side-form'); f.text.value = 'And after a crash?'; f.requestSubmit(); })()`);
  await until(`/And after a crash\\?": it keeps/.test(${dlg}.textContent) && !document.querySelector('#side-status').textContent`, 'answered after opening again');
  await js(`document.querySelector('#side-chat-close').click()`);
  await until(`!document.querySelector('#side-dialog').open`, 'Close closes the panel');
  await api('DELETE', `/agents/${a.id}/side`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Design discussion: a new agent discusses first, options refined in the panel, settled into its design, built only on Build it', { skip }, async () => {
  const dir = path.join(home, 'design-ui');
  fs.mkdirSync(dir, { recursive: true });
  await js(`document.querySelector('#new-btn')?.click()`);
  await until(`document.querySelector('#new-dialog').open`, 'New agents');
  // Every toast is kept, so a wait that gives up can say what the page told the person.
  await js(`(() => { window.__toasts = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.__toasts.push(n.textContent); }).observe(document.body, { childList: true, subtree: true }); })()`);
  await js(`(() => { const f = document.querySelector('#new-form'); f.intents.value = 'Make the cache survive restarts'; f.dir.value = ${JSON.stringify(dir)}; f.discussDesign.checked = true; f.requestSubmit(); })()`);
  const dlg = `document.querySelector('#side-dialog')`;
  await until(`${dlg}.open && document.querySelector('#side-title').textContent === 'Design discussion' && ${dlg}.querySelectorAll('.side-turn.buddy').length === 1`, 'the discussion opens with the options', 30_000, `({ newError: document.querySelector('#new-error')?.textContent, newOpen: document.querySelector('#new-dialog').open, sideOpen: document.querySelector('#side-dialog').open, title: document.querySelector('#side-title').textContent, status: document.querySelector('#side-status').textContent, thread: document.querySelector('#side-thread').textContent.slice(0, 300), typed: document.querySelector('#side-form').text.value, toasts: window.__toasts })`);
  const a = (await api('GET', '/agents')).find((x) => x.intent === 'Make the cache survive restarts');
  assert.equal(a.runtime.running, false, 'not started: the design comes first');
  assert.match(await js(`${dlg}.querySelector('.side-turn.buddy').textContent`), /Design partner[\s\S]*A\. JSON file[\s\S]*B\. SQLite[\s\S]*Recommended:/);
  assert.equal(await js(`document.querySelector('[data-side-mode="design"]').classList.contains('on')`), true);
  // Reply, then Settle on this: the recommended option picked, not built yet.
  await js(`(() => { const f = document.querySelector('#side-form'); f.text.value = 'Only one copy runs'; f.requestSubmit(); })()`);
  await until(`${dlg}.querySelectorAll('.side-turn.buddy').length === 2 && !document.querySelector('#side-settle-open').hidden`, 'revised');
  await js(`document.querySelector('#side-settle-open').click()`);
  assert.equal(await js(`document.querySelector('#side-form').choice.value`), 'A. JSON file', 'the recommended one');
  await js(`(() => { document.querySelector('#side-form').build.checked = false; document.querySelector('#side-settle-go').click(); })()`);
  await until(`!document.querySelector('#side-settled').hidden && document.querySelector('#side-build')`, 'settled, with Build it');
  assert.match(await js(`document.querySelector('#side-settled').textContent`), /Settled on Persistent cache: written to the agent's DESIGN\.md/);
  assert.equal((await api('GET', `/agents/${a.id}`)).runtime.running, false, 'still not started');
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().right <= 390 + 1 && document.querySelector('#side-thread').scrollWidth <= document.querySelector('#side-thread').clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`document.querySelector('#side-build').click()`);
  await until(`/The agent was told to build it/.test(document.querySelector('#side-settled').textContent)`, 'built');
  for (let i = 0; i < 100 && !(await api('GET', `/agents/${a.id}`)).runtime.running; i++) await new Promise((r) => setTimeout(r, 200));
  assert.equal((await api('GET', `/agents/${a.id}`)).runtime.running, true, 'the agent started on it');
  await js(`document.querySelector('#side-chat-close').click()`);
  await until(`!document.querySelector('#side-dialog').open`, 'Close closes the panel');
  await api('POST', `/agents/${a.id}/stop`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Aikido scan from the side panel: in the background with the findings shown and sent to the agent, or in its session', { skip }, async () => {
  const dir = path.join(home, 'aikido-ui');
  fs.mkdirSync(dir, { recursive: true });
  const g = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  g('commit', '-q', '--allow-empty', '-m', 'init');
  fs.writeFileSync(path.join(dir, 'config.js'), 'export const key = "AKIAABCDEFGHIJKLMNOP";\n');
  const [a] = await api('POST', '/agents', { intents: ['Load the config'], dir, start: false });
  await js(`document.querySelector('[data-tab="agents"]')?.click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('#detail-body [data-act="side"]')`, 'Ask on the side');
  await js(`document.querySelector('#detail-body [data-act="side"]').click()`);
  const dlg = `document.querySelector('#side-dialog')`;
  await until(`${dlg}.open`, 'the panel');
  // The first look for the findings doesn't reach the daemon: it looks again.
  await js(`(() => { const real = window.fetch; window.__lost = 0; window.fetch = (u, o) => (/\\/side$/.test(String(u?.url ?? u)) && (o?.method ?? 'GET') === 'GET' && !window.__lost++ ? (window.fetch = real, Promise.reject(new TypeError('Failed to fetch'))) : real(u, o)); })()`);
  await js(`(() => { document.querySelector('.side-aikido').open = true; document.querySelector('[data-aikido="background"]').click(); })()`);
  await until(`${dlg}.querySelector('.side-turn.aikido .side-findings') && !document.querySelector('#side-handoff').hidden`, 'the findings, and a message offered', 30_000, `[document.querySelector('#side-thread').textContent, document.querySelector('#side-handoff').hidden, document.querySelector('#toast')?.textContent]`);
  assert.equal(await js('window.__lost'), 1, 'one look was lost');
  assert.match(await js(`${dlg}.querySelector('.side-turn.aikido').textContent.replace(/\\s+/g, ' ')`), /Aikido scan · in the background ?1 issue \(1 high\) in 1 changed file\. ?high AWS access key in code config\.js:1 ?Move it to the vault and rotate the key/);
  assert.match(await js(`document.querySelector('#side-form').handoff.value`), /^An Aikido security scan of your changes found 1 issue:/);
  await js(`document.querySelector('#side-send').click()`);
  await until(`${dlg}.querySelector('.side-turn.sent')`, 'sent to the agent');
  // In its session: the agent is told to scan, fix and scan again.
  await js(`(() => { document.querySelector('.side-aikido').open = true; document.querySelector('[data-aikido="foreground"]').click(); })()`);
  await until(`[...${dlg}.querySelectorAll('.side-turn.sent')].some((t) => /Aikido scan in its session/.test(t.textContent))`, 'told to scan in its session');
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().right <= 390 + 1 && document.querySelector('#side-thread').scrollWidth <= document.querySelector('#side-thread').clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`document.querySelector('#side-chat-close').click()`);
  await until(`!document.querySelector('#side-dialog').open`, 'Close closes the panel');
  await api('POST', `/agents/${a.id}/stop`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Ask on the side closes on a phone: a tap on Close, and a click, with the question box focused', { skip }, async () => {
  const a = (await api('GET', '/agents')).find((x) => x.intent === 'Task 3');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  try {
    await js(`document.querySelector('[data-tab="agents"]')?.click()`);
    await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
    await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
    await until(`document.querySelector('#detail-body [data-act="side"]')`, 'Ask on the side');
    const centre = async (q) => js(`(() => { const r = document.querySelector('${q}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
    for (const how of ['tap', 'click']) {
      await js(`document.querySelector('#detail-body [data-act="side"]').click()`);
      await until(`document.querySelector('#side-dialog').open`, 'the panel open');
      await js(`document.querySelector('#side-form').text.focus()`);
      const at = await centre('#side-chat-close');
      assert.ok(at.w > 0 && at.h > 0, 'Close is on the screen');
      if (how === 'tap') {
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
        await sleep(60);
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      } else for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await until(`!document.querySelector('#side-dialog').open`, `closed by a ${how}`);
    }
  } finally {
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await width(1600);
  }
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Models scan in the side panel: the models and their prices as a report, the suggestions sent or turned into tasks', { skip }, async () => {
  const dir = path.join(home, 'models-ui');
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'app', 'classify.py'), 'from openai import OpenAI\nclient = OpenAI()\ndef label(t):\n    return client.chat.completions.create(model="gpt-4o", messages=[])\n');
  const g = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  const [a] = await api('POST', '/agents', { intents: ['Cut AI costs'], dir, start: false });
  await js(`document.querySelector('[data-tab="agents"]')?.click()`);
  await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the agent listed');
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  await until(`document.querySelector('#detail-body [data-act="side"]')`, 'Ask on the side');
  await js(`document.querySelector('#detail-body [data-act="side"]').click()`);
  const dlg = `document.querySelector('#side-dialog')`;
  await until(`${dlg}.open`, 'the panel');
  await js(`document.querySelector('#side-models').click()`);
  await until(`${dlg}.querySelector('.side-turn.models .side-report') && !document.querySelector('#side-handoff').hidden`, 'the report, and the suggestions to send', 20_000);
  assert.match(await js(`${dlg}.querySelector('.side-turn.models').textContent.replace(/\\s+/g, ' ')`), /1 model found; 1 suggestion to cut costs\./);
  assert.ok(await js(`[...${dlg}.querySelectorAll('.side-report table td')].some((td) => td.textContent === 'gpt-4o')`), 'the models table');
  assert.match(await js(`${dlg}.querySelector('.side-report').textContent`), /Switch gpt-4o → gpt-4o-mini \(about 94% less\)/);
  assert.match(await js(`document.querySelector('#side-form').handoff.value`), /^A models scan of this repository suggests/);
  await js(`${dlg}.querySelector('[data-models-tasks]').click()`);
  await until(`[...${dlg}.querySelectorAll('.side-turn.sent')].some((t) => /1 task added to the backlog from the models scan/.test(t.textContent))`, 'turned into a task');
  await width(390);
  assert.ok(await js(`${dlg}.getBoundingClientRect().right <= 390 + 1 && document.querySelector('#side-thread').scrollWidth <= document.querySelector('#side-thread').clientWidth + 1`), 'fits a phone (the table scrolls in its own box)');
  await width(1600);
  await js(`document.querySelector('#side-chat-close').click()`);
  await until(`!${dlg}.open`, 'closed');
  for (const i of (await api('GET', '/backlog')).items.filter((x) => /gpt-4o-mini/.test(x.title ?? x.intent ?? ''))) await api('DELETE', `/backlog/${i.id}`);
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Colors: Classic until a palette is chosen, from the top bar or the menu; kept after a reload; readable in light and dark', { skip }, async () => {
  const colors = () => js(`document.documentElement.dataset.colors ?? null`);
  const pick = (c) => js(`document.querySelector('#menu [data-colors-set="${c}"]').click()`);
  assert.equal(await colors(), null, 'Classic is the default');
  const classic = await js(`getComputedStyle(document.querySelector('.topbar')).backgroundColor`);
  // Text against what is behind it, through tints: the lowest contrast of what is on screen.
  const worst = () => js(`(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgba = (v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3]));
    const lum = (v) => { const [r, g, b] = v.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const back = (el) => { const s = []; for (let e = el; e; e = e.parentElement) { const v = rgba(getComputedStyle(e).backgroundColor); s.push(v); if (v[3] > 0.99) break; } return s.reverse().reduce((b, v) => over(v, b), [255, 255, 255]); };
    let low = { ratio: 99 };
    for (const el of document.querySelectorAll('.top-nav > button, .nav-group, .topbar button, .side-tab, #agent-list li.agent:not(.idle) :is(.name, .proj-name, .pill, .tag, .mono), .d-title h2 > span, .d-title .intent, .d-actions > button, #detail-body .card h3, #detail-body .doc-btn, #detail-body .brief-actions button')) {
      if (!el.getClientRects().length || el.disabled || !el.textContent.trim()) continue;
      const b = back(el), t = over(rgba(getComputedStyle(el).color), b), [x, y] = [lum(t), lum(b)].sort((p, q) => q - p);
      const ratio = (x + 0.05) / (y + 0.05);
      if (ratio < low.ratio) low = { ratio: Math.round(ratio * 100) / 100, what: el.className + ' ' + (el.id || el.textContent.trim().slice(0, 20)) };
    }
    return low;
  })()`);
  try {
    const id = await js(`document.querySelector('#agent-list li[data-id]').dataset.id`);
    await js(`document.querySelector('#agent-list li[data-id="${id}"]').click()`);
    await until(`document.querySelector('#detail-body .d-head')`, 'an agent open');
    const seen = new Set([classic]);
    const faint = [];
    for (const c of ['ocean', 'grape', 'forest', 'sunset', 'graphite']) {
      await pick(c);
      assert.equal(await colors(), c);
      for (const t of ['light', 'dark']) {
        await js(`document.querySelector('#menu [data-theme-set="${t}"]').click()`);
        // Buttons fade to their color: end the fades (reading a style starts them), so the final colors are measured.
        await js(`getComputedStyle(document.body).color; document.getAnimations().filter((x) => x instanceof CSSTransition).forEach((x) => x.finish()); void 0`);
        seen.add(await js(`getComputedStyle(document.querySelector('.topbar')).backgroundColor`));
        const low = await worst();
        if (low.ratio < 4.5) faint.push(`${c} ${t}: ${low.what} ${low.ratio}`);
      }
    }
    assert.deepEqual(faint, [], 'every text is readable (4.5:1)');
    assert.equal(seen.size, 11, 'each palette has its own frame, in light and in dark');
    assert.equal(await js(`[...document.querySelectorAll('#top-nav > button[id]')].filter((b) => b.id !== 'top-more-btn' && !getComputedStyle(b).getPropertyValue('--i')).length`), 0, 'every view has its icon');
    await reload();
    assert.equal(await colors(), 'graphite', 'kept');
    // The button in the top bar: a choice applies at once and the list stays, to compare; Escape closes it.
    await js(`document.querySelector('#colors-btn').click()`);
    await js(`document.querySelector('#colors-menu [data-colors-set="grape"]').click()`);
    assert.deepEqual([await colors(), await js(`document.querySelector('#colors-menu').hidden`)], ['grape', false]);
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-colors-set].on')].map((b) => b.dataset.colorsSet)`), ['grape', 'grape'], 'both lists show it');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    assert.equal(await js(`document.querySelector('#colors-menu').hidden`), true);
  } finally {
    await js(`document.querySelector('#menu [data-theme-set="auto"]').click()`);
    await pick('');
  }
  assert.equal(await colors(), null);
  assert.equal(await js(`localStorage.getItem('agentmgr.colors')`), null);
  assert.equal(await js(`getComputedStyle(document.querySelector('.topbar')).backgroundColor`), classic, 'Classic is as it was');
  assert.deepEqual(errors, []);
});

test("The simple agent page: off until chosen; every button of the full one, the main ones at the top, and groups that stay open", { skip }, async () => {
  const [a] = await api('POST', '/agents', { intents: ['Simple page #question'], workdir: home });
  await until(`(await (await fetch('/api/agents')).json()).find((v) => v.id === '${a.id}')?.questions?.length === 1`, 'its question', 20_000);
  // What the page offers: every button and field, by what it does.
  const offers = () => js(`[...document.querySelectorAll('#detail-body :is(button, a, input, textarea, select)')].map((b) => ['act', 'doc', 'docAll', 'field', 'link', 'copy', 'tokens', 'priority', 'ib'].filter((k) => k in b.dataset).map((k) => k + '=' + b.dataset[k]).join(' ')).filter(Boolean).sort().join('\\n')`);
  const fold = (id) => `document.querySelector('[data-sp-fold="${id}"]').parentElement.open`;
  try {
    await js(`document.querySelector('[data-tab="agents"]').click()`);
    await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'it in the list');
    await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
    await until(`document.querySelector('#detail-body .brief-grid') && document.querySelector('#detail-body [data-act="questions"]')`, 'its page with the brief', 20_000);
    // Its token button shows once the transcript is read: not between the two looks compared here.
    await until(`document.querySelector('#detail-body [data-tokens]')`, 'its tokens', 20_000);
    assert.equal(await js(`document.querySelectorAll('#detail-body .sp-folds').length`), 0, 'full until chosen');
    const before = await offers();
    await js(`document.querySelector('[data-agentpage-set="simple"]').click()`);
    await until(`document.querySelector('#detail-body .sp-folds')`, 'the new page');
    assert.equal(await offers(), before, 'nothing lost, nothing twice');
    assert.deepEqual(await js(`[...document.querySelectorAll('#detail-body .d-actions > button')].map((b) => b.dataset.act)`), ['terminal', 'questions', 'side']);
    assert.ok(await js(`document.querySelector('#detail-body .d-actions > [data-act="terminal"]').classList.contains('primary')`));
    assert.equal(await js(`document.querySelector('#detail-body .brief > h3').nextElementSibling.classList.contains('results')`), true, 'its results first');

    // A group opens, stays open when the page is drawn again, and closes.
    assert.equal(await js(fold('docs')), false);
    await js(`document.querySelector('[data-sp-fold="docs"]').click()`);
    assert.equal(await js(fold('docs')), true);
    // A note typed in its group stays there, and in focus, when it is saved; it is on the page once the group closes.
    await js(`document.querySelector('[data-sp-fold="links"]').click()`);
    await js(`{ const n = document.querySelector('#detail-body .sp-fold [data-field="notes"]'); n.focus(); n.value = 'Ask Pat first'; n.dispatchEvent(new Event('input', { bubbles: true })); }`);
    await until(`(await (await fetch('/api/agents')).json()).find((v) => v.id === '${a.id}')?.notes === 'Ask Pat first'`, 'the note saved');
    await api('PATCH', `/agents/${a.id}`, { priority: 1 });
    await until(`document.querySelector('#detail-body [data-priority]').value === '1'`, 'the page drawn again');
    assert.deepEqual(await js(`[document.activeElement.dataset.field, document.activeElement.value, Boolean(document.activeElement.closest('.sp-fold'))]`), ['notes', 'Ask Pat first', true]);
    await js(`document.activeElement.blur(); document.querySelector('[data-sp-fold="links"]').click()`);
    assert.equal(await js(`document.querySelector('#detail-body > .grid [data-field="notes"]')?.value`), 'Ask Pat first');
    assert.equal(await js(fold('docs')), true, 'still open');
    assert.equal(await js(fold('session')), false);
    await js(`document.querySelector('[data-sp-fold="docs"]').click()`);
    assert.equal(await js(fold('docs')), false);

    // More, in groups; an item does what it did.
    await js(`document.querySelector('#detail-body [data-act="more"]').click()`);
    assert.deepEqual(await js(`[...document.querySelectorAll('#detail-body .sp-group-name')].map((g) => g.textContent)`), ['Its work', 'Look deeper', 'Session', 'Set up']);
    assert.ok(await js(`document.querySelector('#detail-body .d-more .menu').getClientRects().length > 0`));
    await js(`document.querySelector('#detail-body .sp-group [data-act="timeline"]').click()`);
    await until(`document.querySelector('dialog[open]')`, 'the timeline');
    await js(`document.querySelector('dialog[open]').close()`);
    assert.equal(await js(`document.querySelector('#detail-body .d-more .menu').hidden`), true, 'closed once picked');

    // Kept after a reload.
    await reload();
    await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'the list again');
    await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
    await until(`document.querySelector('#detail-body .sp-folds')`, 'still simple');
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-agentpage-set].on')].map((b) => b.dataset.agentpageSet)`), ['simple']);

    await width(390, 780);
    await js(`document.querySelector('#detail-body [data-act="more"]').click()`);
    assert.ok(await js(`(() => { const r = document.querySelector('#detail-body .d-more .menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; })()`), 'More fits a phone');
    await js(`document.body.click()`);
  } finally {
    await width(1600);
    await js(`document.querySelector('[data-agentpage-set="full"]').click()`);
  }
  await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
  assert.equal(await js(`document.querySelectorAll('#detail-body :is(.sp-folds, .sp-group)').length`), 0, 'the full page is as it was');
  assert.deepEqual(errors, [], 'no errors on the page');
  assert.equal(await js(`localStorage.getItem('agentmgr.agentpage')`), null);
  await api('DELETE', `/agents/${a.id}`);
});

test('Specialists in New agents: suggested from the request, roles picked or written, the plan approved in the team view', { skip }, async () => {
  const dir = path.join(home, 'spec-new');
  const form = `document.querySelector('#new-form')`;
  const spec = (k) => `document.querySelector('#new-specialists [data-spec="${k}"]')`;
  const type = (text) => js(`{ ${form}.split.value = 'one'; const i = ${form}.intents; i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); }`);
  const hintText = () => js(`document.querySelector('#new-suggest').hidden ? null : document.querySelector('#new-suggest').textContent`);
  await js(`document.querySelector('#new-btn').click()`);
  await until(`${spec('security')}`, 'the roles');
  assert.equal(await hintText(), null);
  await type('Fix the typo in the footer of the settings panel');
  assert.match(await hintText(), /Suggested: one agent/);
  await type('Migrate the whole codebase from callbacks to promises');
  assert.match(await hintText(), /big task/);
  await js(`document.querySelector('[data-suggest="big"]').click()`);
  assert.equal(await js(`document.querySelector('#big-dialog').open && document.querySelector('#big-form').text.value`), 'Migrate the whole codebase from callbacks to promises');
  await js(`document.querySelector('#big-form').text.value = ''; document.querySelector('#big-cancel').click()`);

  await js(`document.querySelector('#new-btn').click()`);
  await until(`${spec('security')}`, 'the roles again');
  await type('Add refunds: a migration for the new table, an API endpoint with permissions checks');
  assert.match(await hintText(), /Suggested: specialists, because it touches/);
  assert.equal(await js(`document.querySelector('.spec-only').hidden`), true, 'off until you pick it');
  await js(`document.querySelector('[data-suggest="specialists"]').click()`);
  assert.deepEqual(await js(`[document.querySelector('.spec-only').hidden, document.querySelector('#new-suggest').hidden, [...document.querySelectorAll('#new-specialists [data-spec]:checked')].map((x) => x.dataset.spec)]`), [false, true, ['security', 'data', 'api']]);
  const shown = (name) => js(`${form}.elements['${name}'].checkVisibility()`);
  assert.deepEqual([await shown('designDoc'), await shown('planReview'), await js(`document.querySelector('#new-form [name=guessFinish]').closest('details').checkVisibility()`), await shown('autonomy')], [false, false, false, true], 'only what applies');
  const submit = () => js(`document.querySelector('#new-dialog button[type=submit]').textContent`);
  assert.equal(await submit(), 'Start 4 agents');
  assert.match(await js(`document.querySelector('.spec-count').textContent`), /3 specialists \+ 1 lead = 4 agents/);
  await js(`${spec('api')}.click()`);
  await js(`{ const n = document.querySelector('[data-spec-name]'), f = document.querySelector('[data-spec-focus]'); n.value = 'Billing'; f.value = 'Taxes and refunds'; n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }`);
  assert.deepEqual(await js(`[...document.querySelectorAll('#new-specialists [data-spec]:checked')].map((x) => x.dataset.spec)`), ['security', 'data', 'billing']);
  await width(390);
  assert.ok(await js(`document.querySelector('#new-dialog').scrollWidth <= document.querySelector('#new-dialog').clientWidth + 1`), 'fits a phone');
  await width(1600);

  await js(`${form}.repo.value = ''; ${form}.dir.value = ${JSON.stringify(dir)}; ${form}.requestSubmit()`);
  await until(`document.querySelector('#team-dialog').open && document.querySelectorAll('#team-body .race-table tr').length === 5`, 'the team', 20_000);
  const t = (await api('GET', '/teams')).find((x) => x.mode === 'specialists');
  try {
    assert.deepEqual(await js(`[...document.querySelectorAll('#team-body .team-step')].map((x) => x.textContent)`), ['Study', 'Plan', 'Your OK', 'Build', 'Check', 'Your call', 'Done']);
    const hand = (file, text) => {
      fs.writeFileSync(path.join(t.dir, file), text);
      fs.utimesSync(path.join(t.dir, file), new Date(Date.now() - 5000), new Date(Date.now() - 5000));
    };
    for (const k of ['security', 'data', 'billing']) hand(`study-${k}.md`, `Notes on ${k}.\nverdict: ready\n`);
    await until(`/the lead is writing the plan/.test(document.querySelector('#team-body').textContent)`, 'planning', 20_000);
    hand('plan-1.md', '## What we will do\nOne table, one route.\nverdict: ready\n');
    await until(`document.querySelector('[data-team-act="plan-ok"]')`, 'the plan, waiting', 20_000);
    assert.match(await js(`document.querySelector('.team-plan').textContent`), /One table, one route/);
    await js(`document.querySelector('#team-close').click(); document.querySelector('[data-tab="inbox"]').click()`);
    await until(`/plan for .* is ready/.test(document.querySelector('[data-ib="team-open"][data-team="${t.id}"]')?.closest('.need')?.textContent ?? '')`, 'in the inbox');
    await js(`document.querySelector('[data-ib="team-open"][data-team="${t.id}"]').click()`);
    await until(`document.querySelector('[data-team-act="plan-ok"]')`, 'the plan again');
    await js(`document.querySelector('[data-team-act="plan-ok"]').click()`);
    await until(`document.querySelector('#team-body .team-step.now')?.textContent === 'Build'`, 'building');
    hand('implementation-1.md', 'Done.\nverdict: done\n');
    await until(`document.querySelector('#team-body .team-step.now')?.textContent === 'Check'`, 'checking', 20_000);
    for (const k of ['security', 'data', 'billing']) hand(`check-1-${k}.md`, `${k === 'data' ? '1. [should] Name the column `cents`\n' : ''}verdict: approve\n`);
    await until(`document.querySelector('.team-open li')`, 'what is left open', 20_000);
    assert.equal(await js(`document.querySelector('.team-open li').textContent.trim()`), 'Data Name the column cents');
    await js(`document.querySelector('[data-team-act="fix-open"]').click()`);
    await until(`document.querySelector('#team-body .team-step.now')?.textContent === 'Build'`, 'building again');
    assert.match((await api('GET', '/teams')).find((x) => x.id === t.id).waiting[0].text, /left open:\n- Data: Name the column/);
    await js(`document.querySelector('#team-close').click()`);
  } finally {
    await api('DELETE', `/teams/${t.id}?agents=1`);
    await api('DELETE', '/team-roles/billing');
    await js(`document.querySelector('[data-tab="agents"]').click()`);
  }
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('Adapt: on in Settings, a check from its window, suggestions answered there and in the inbox, on a phone too', { skip }, async () => {
  const body = `document.querySelector('#adapt-body')`;
  await js(`document.querySelector('#adapt-btn').click()`);
  await until(`document.querySelector('#adapt-dialog').open && ${body}.querySelector('[data-adapt="check"]')`, 'the window');
  assert.equal(await js(`${body}.querySelector('[data-adapt-on]').checked`), false, 'off until turned on');
  await js(`${body}.querySelector('[data-adapt="check"]').click()`);
  await until(`${body}.querySelectorAll('.adapt-item').length === 1`, 'a suggestion: something to use, as its repository is no project here', 20_000);
  assert.match(await js(`${body}.textContent.replace(/\\s+/g, ' ')`), /Turn on Proof for every agent.*Because of: Replayable runs.*Here already.*Agents with roles.*Specialists/);
  // What is typed and unfolded stays when the window is drawn again.
  await js(`(() => { const n = ${body}.querySelector('.adapt-note'); n.focus(); n.value = 'Have it'; n.dispatchEvent(new Event('input', { bubbles: true })); ${body}.querySelector('.adapt-how').open = true; })()`);
  await until(`${body}.querySelector('.adapt-how').open`, 'unfolded');
  await width(390);
  assert.ok(await js(`document.querySelector('#adapt-dialog').scrollWidth <= document.querySelector('#adapt-dialog').clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`${body}.querySelector('[data-adapt-on]').click()`);
  await until(`(await (await fetch('/api/adapt')).json()).enabled`, 'on');
  await until(`${body}.querySelector('.adapt-note')?.value === 'Have it' && ${body}.querySelector('.adapt-how').open`, 'the note kept');
  await js(`${body}.querySelector('[data-adapt="close"]').click()`);
  // The same one in the inbox, answered there.
  await js(`document.querySelector('[data-tab="inbox"]').click()`);
  const card = `document.querySelector('#inbox-view [data-need^="adapt:"]')`;
  await until(`[...document.querySelectorAll('#inbox-view [data-inbox-one]')].length || ${card}`, 'the inbox');
  if (!(await js(`Boolean(${card})`))) await js(`document.querySelector('#inbox-view [data-inbox-one]').click()`);
  await until(card, 'its card');
  await js(`(() => { const n = ${card}.querySelector('.adapt-note'); n.value = 'On already'; n.dispatchEvent(new Event('input', { bubbles: true })); ${card}.querySelector('[data-ib="adapt-no"]').click(); })()`);
  await until(`!${card}`, 'gone once answered');
  assert.deepEqual((await api('GET', '/adapt')).decided.map((s) => [s.state, s.note]), [['no', 'On already']]);
  // Settings has the same switch.
  await js(`document.querySelector('#settings-btn').click()`);
  await until(`!document.querySelector('#settings-adapt').hidden && document.querySelector('#settings-form').adaptOn.checked && !document.querySelector('#settings-save').disabled`, 'on in Settings');
  await js(`(() => { document.querySelector('#settings-form').adaptOn.checked = false; document.querySelector('#settings-save').click(); })()`);
  await until(`!(await (await fetch('/api/adapt')).json()).enabled`, 'off again');
  await js(`document.querySelector('#settings-dialog').open && document.querySelector('#settings-dialog').close()`);
  await js(`document.querySelector('[data-tab="agents"]').click()`);
});

test('Intent files: checked as they attach, the language picked beside them, and the ids on the agent page', { skip }, async () => {
  const good = 'id: shop\ngoal: Coupons\ncapabilities:\n  - id: cap_apply\n    description: Apply a coupon\nscale:\n  sustained_rps: 10\nslos:\n  - id: slo_p99\n    metric: latency_p99_ms\n    comparator: "<="\n    target: 50\n';
  const attach = (name, text) => js(`{ const i = document.querySelector('#new-attach input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)})); i.files = dt.files; i.dispatchEvent(new Event('change')); }`);
  const box = () => js(`document.querySelector('#new-intent').hidden ? null : document.querySelector('#new-intent').textContent.replace(/\\s+/g, ' ').trim()`);
  await js(`document.querySelector('#new-btn').click()`);
  await attach('broken.yaml', 'id: x\ngoal: g\nslos:\n  - id: a\n');
  await until(`/does not follow the intent schema/.test(document.querySelector('#new-intent').textContent)`, 'its problems');
  assert.match(await box(), /scale: is required[\s\S]*slos\[0\]\.metric: is required/);
  const form = `document.querySelector('#new-form')`;
  await js(`${form}.intents.value = 'Build the coupon service'; ${form}.dir.value = ${JSON.stringify(path.join(home, 'intent-ui'))}; ${form}.requestSubmit()`);
  assert.match(await js(`document.querySelector('#new-error').textContent`), /intent file does not follow the schema/);
  await js(`document.querySelector('#new-attach [data-drop]').click()`);
  await until(`document.querySelector('#new-intent').hidden`, 'gone with the file');
  await attach('shop.yaml', good);
  await until(`document.querySelector('#new-intent .hint')`, 'the summary');
  assert.match(await box(), /Intent file shop\.yaml: Coupons 2 ids, 2 required \(1 capability, 1 objective\)/);
  await js(`${form}.language.value = 'go'`);
  await width(390);
  assert.ok(await js(`document.querySelector('#new-dialog').scrollWidth <= document.querySelector('#new-dialog').clientWidth + 1`), 'fits a phone');
  await width(1600);
  await js(`document.querySelector('#new-error').hidden = true; ${form}.requestSubmit()`);
  await until(`(await (await fetch('/api/agents')).json()).some((x) => x.intentSpec?.id === 'shop')`, 'the agent', 20_000);
  const a = (await api('GET', '/agents')).find((x) => x.intentSpec?.id === 'shop');
  assert.equal(a.intentSpec.language, 'go');
  try {
    await js(`document.querySelector('[data-tab="agents"]').click()`);
    await until(`document.querySelector('#agent-list li[data-id="${a.id}"]')`, 'it in the list');
    await js(`document.querySelector('#agent-list li[data-id="${a.id}"]').click()`);
    await until(`document.querySelector('#detail-body [data-intent-box]')`, 'its intent row', 20_000);
    assert.match(await js(`document.querySelector('[data-intent-box] summary').textContent`), /0 of 2 required shown/);
    await js(`document.querySelector('[data-intent-box] summary').click()`);
    const bdir = path.join(home, 'briefs', a.id);
    fs.mkdirSync(bdir, { recursive: true });
    fs.writeFileSync(path.join(bdir, 'EVIDENCE.md'), '## cap_apply\nStatus: shown\nMethod: test\nResult: 3 pass\n');
    fs.writeFileSync(path.join(bdir, 'PROOF.md'), '## cap_apply tests\nCommand: go test ./...\nExit: 0\n```\nok\n```\n');
    await api('GET', `/agents/${a.id}/intent`);
    await until(`/1 of 2 required shown/.test(document.querySelector('[data-intent-box] summary').textContent)`, 'its evidence', 20_000);
    assert.ok(await js(`document.querySelector('[data-intent-box]').open`), 'still open');
    assert.deepEqual(await js(`[...document.querySelectorAll('.intent-table tbody tr')].map((r) => r.querySelector('.tag').textContent)`), ['Shown', 'Not shown']);
    await js(`{ const n = document.querySelector('[data-intent-note]'); n.value = 'Measured in staging'; document.querySelector('[data-act="intent-accept"]').click(); }`);
    await until(`/1 accepted by you/.test(document.querySelector('[data-intent-box] summary').textContent)`, 'accepted');
    assert.match(await js(`document.querySelector('[data-intent-box]').textContent`), /You accepted slo_p99 as they are: Measured in staging/);
  } finally {
    await api('DELETE', `/agents/${a.id}`);
  }
  assert.deepEqual(errors, [], 'no errors on the page');
});

test('This computer: named in its window with a color and a picture, then in the top bar, the tab and the menu; a phone too', { skip }, async () => {
  const chip = `document.querySelector('#computer-chip')`;
  const dlg = `document.querySelector('#computer-dialog')`;
  assert.equal(await js(`${chip}.hidden && !/ · /.test(document.title)`), true, 'nothing until named');
  await js(`document.querySelector('#computer-btn').click()`);
  await until(`${dlg}.open`, 'the window');
  await js(`document.querySelector('[data-computer-name="Office"]').click(); document.querySelector('[data-computer-color="green"]').click(); document.querySelector('[data-computer-icon="🏢"]').click()`);
  assert.equal(await js(`document.querySelector('#computer-preview').textContent`), '🏢Office');
  await js(`document.querySelector('#computer-form').requestSubmit()`);
  await until(`!${dlg}.open && !${chip}.hidden && ${chip}.textContent === '🏢Office'`, 'in the top bar');
  assert.match(await js('document.title'), /^(\(\d+\) )?Office · AI Agent Manager$/);
  assert.equal(await js(`document.querySelector('#computer-btn').textContent`), 'This computer: Office…');
  assert.equal(await js(`(await (await fetch('/manifest.webmanifest')).json()).short_name`), 'Office');
  await reload();
  await until(`${chip}.textContent === '🏢Office'`, 'kept after a reload');
  // A picture instead of the icon, made small in the page.
  await js(`${chip}.click()`);
  await until(`${dlg}.open`, 'the window from the chip');
  await js(`(async () => { const c = Object.assign(document.createElement('canvas'), { width: 900, height: 600 }); c.getContext('2d').fillRect(0, 0, 900, 600); const blob = await new Promise((r) => c.toBlob(r)); const d = new DataTransfer(); d.items.add(new File([blob], 'me.png', { type: 'image/png' })); const i = document.querySelector('#computer-form').picture; i.files = d.files; i.dispatchEvent(new Event('change')); })()`);
  await until(`document.querySelector('#computer-preview img')?.naturalWidth === 96`, 'the picture, small');
  await js(`document.querySelector('#computer-form').requestSubmit()`);
  await until(`${chip}.querySelector('img') && !${dlg}.open`, 'the picture in the top bar');
  assert.deepEqual([(await api('GET', '/computer')).icon, /^data:image\/jpeg/.test((await api('GET', '/computer')).picture)], ['', true]);
  // The longest name still leaves the phone's top bar on the screen.
  await api('PUT', '/computer', { name: 'My office laptop upstair' });
  await width(390, 844);
  await reload();
  await until(`!${chip}.hidden`, 'on a phone');
  await js(`(() => { const u = document.querySelector('#update-btn'); u.hidden = false; u.textContent = 'Update to 1.150.1'; })()`);
  assert.ok(await js(`document.documentElement.scrollWidth <= 391 && document.querySelector('#hold-btn').getBoundingClientRect().right <= 390 && ${chip}.getBoundingClientRect().width > 40`), 'fits a phone, with an update out and Hold in reach');
  await width(1600);
  await js(`${chip}.click()`);
  await until(`${dlg}.open`, 'the window again');
  await js(`(() => { const f = document.querySelector('#computer-form'); f.name.value = ''; f.requestSubmit(); })()`);
  await until(`${chip}.hidden && !/ · /.test(document.title)`, 'nothing shown without a name');
  assert.deepEqual(errors, [], 'no errors on the page');
});
