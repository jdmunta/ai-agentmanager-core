// The agent engines' own versions (Claude Code, Codex…), whether a newer one is out, and updating
// one from the app. How it is updated follows how it was installed, read from where its command
// really lives: Homebrew (a cask or a formula), npm install -g, or Claude Code's own installer
// (`claude update`). Anything else is shown with its version and no button. Agents already running
// keep the version they started with until they are restarted; new ones get the new version.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINES } from './engines/index.js';

const CACHE_MS = 10 * 60_000;
const UPDATE_TIMEOUT_MS = 15 * 60_000;
// The npm package each engine's command comes from, for "is a newer one out" when it isn't
// installed with npm itself (Claude Code's own installer ships the same versions).
const NPM_OF = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex' };

// npm and engines written in JavaScript start with `env node`: the login service's PATH may lack it.
const withNode = [path.dirname(process.execPath), process.env.PATH].filter(Boolean).join(path.delimiter);
const err = (status, message) => Object.assign(new Error(message), { status });
const run = (cmd, args, { timeout = 10_000 } = {}) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 << 20, env: { ...process.env, PATH: withNode, HOMEBREW_NO_ENV_HINTS: '1', NO_COLOR: '1' } }, (e, out, stderr) => {
      if (e) reject(new Error(`${path.basename(cmd)} ${args.join(' ')}: ${String(stderr || e.message).trim().split('\n').pop()}`));
      else resolve(String(out));
    });
  });

/** The first version number in a `--version` line ("2.1.326 (Claude Code)", "codex-cli 0.163.0"). */
export const versionIn = (text) => String(text ?? '').match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?/)?.[0] ?? null;

/** Whether version `a` is older than `b` (numbers compared part by part; a pre-release is older). */
export function older(a, b) {
  if (!a || !b) return false;
  const parts = (v) => v.split(/[-+]/)[0].split('.').map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return a.includes('-') && !b.includes('-');
}

/** Where a command really is: its absolute path on PATH, links followed; null when not found. */
function realBin(bin) {
  const found = path.isAbsolute(bin) ? bin : (process.env.PATH ?? '').split(path.delimiter).map((d) => d && path.join(d, bin)).find((p) => p && fs.existsSync(p));
  if (!found) return null;
  try {
    return { bin: found, real: fs.realpathSync(found) };
  } catch {
    return null;
  }
}

/**
 * How the command at `real` was installed, and so how to update it: { kind, name, cmd, latestFrom }.
 * `id` is the engine's; Claude Code's own installer is told apart by where it keeps versions.
 */
export function howInstalled(id, bin, real) {
  const brew = (root) => {
    const b = path.join(root, 'bin', 'brew');
    return fs.existsSync(b) ? b : 'brew';
  };
  let m = real.match(/^(.*)\/Caskroom\/([^/]+)\//);
  if (m) return { kind: 'Homebrew', name: m[2], cmd: [brew(m[1]), 'upgrade', '--cask', m[2]], latestFrom: { cask: m[2] } };
  m = real.match(/^(.*)\/Cellar\/([^/]+)\//);
  if (m) return { kind: 'Homebrew', name: m[2], cmd: [brew(m[1]), 'upgrade', m[2]], latestFrom: { formula: m[2] } };
  m = real.match(/^(.*)\/lib\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (m) {
    const npm = path.join(m[1], 'bin', 'npm');
    return { kind: 'npm', name: m[2], cmd: [fs.existsSync(npm) ? npm : 'npm', 'install', '-g', `${m[2]}@latest`, '--prefer-online'], latestFrom: { npm: m[2] } };
  }
  if (id === 'claude' && /\/claude\/versions\//.test(real)) return { kind: "Claude Code's installer", name: 'claude', cmd: [bin, 'update'], latestFrom: { npm: NPM_OF.claude } };
  return { kind: null, name: null, cmd: null, latestFrom: NPM_OF[id] ? { npm: NPM_OF[id] } : null };
}

/** The newest version where it comes from, or null when that can't be told. */
async function latestOf(from, fetchJson) {
  if (!from) return null;
  if (from.npm) return (await fetchJson(`https://registry.npmjs.org/${from.npm.replace('/', '%2F')}/latest`))?.version ?? null;
  if (from.cask) return String((await fetchJson(`https://formulae.brew.sh/api/cask/${from.cask}.json`))?.version ?? '').split(',')[0] || null;
  if (from.formula) return (await fetchJson(`https://formulae.brew.sh/api/formula/${from.formula}.json`))?.versions?.stable ?? null;
  return null;
}

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

/** The engine commands on this computer, one row per command (local engines share theirs). */
export function engineCommands(config, engines = ENGINES) {
  const seen = new Map();
  for (const e of Object.values(engines)) {
    let bin;
    try {
      bin = e.installedBin?.(config) ?? e.bin(config);
    } catch {
      continue;
    }
    if (!bin || bin === process.execPath) continue;
    const where = realBin(bin);
    if (!where) continue;
    const row = seen.get(where.real);
    if (row) row.engines.push(e.id);
    else seen.set(where.real, { id: e.id, label: e.label, bin: where.bin, real: where.real, engines: [e.id] });
  }
  return [...seen.values()];
}

/** The daemon's side: versions (cached a while), and one update at a time per engine. */
export class EngineUpdates {
  constructor({ config, log = () => {}, fetchJson = getJson, sessions = () => [], engines = ENGINES, history = () => {} } = {}) {
    this.config = config;
    this.history = history;
    this.engines = engines;
    this.log = log;
    this.fetchJson = fetchJson;
    this.sessions = sessions; // (engineIds, before ms) → agents still running an older start
    this.cache = null;
    this.jobs = new Map(); // engine id → { step: 'install' | 'done' | 'failed', from, to, detail, error, at }
  }

  async row(c) {
    const how = howInstalled(c.id, c.bin, c.real);
    const [current, latest] = await Promise.all([
      run(c.bin, ['--version']).then(versionIn, () => null),
      latestOf(how.latestFrom, this.fetchJson).catch(() => null),
    ]);
    const { real, ...rest } = c;
    return { ...rest, current, latest, newer: older(current, latest), via: how.kind, command: how.cmd ? how.cmd.map((a, i) => (i ? a : path.basename(a))).join(' ') : null, canUpdate: Boolean(how.cmd) };
  }

  /** Each engine command: its version, the newest, how it updates, and an update in progress. */
  async list({ fresh = false } = {}) {
    if (fresh || !this.cache || Date.now() - this.cache.at > CACHE_MS) {
      this.cache = { at: Date.now(), rows: await Promise.all(engineCommands(this.config, this.engines).map((c) => this.row(c))) };
    }
    return this.cache.rows.map((r) => {
      const job = this.jobs.get(r.id) ?? null;
      const stale = job?.step === 'done' && job.to !== job.from ? this.sessions(r.engines, Date.parse(job.at)) : [];
      return { ...r, job, stale };
    });
  }

  /** Update one engine in the background; list() follows it. */
  async update(id) {
    if (this.jobs.get(id)?.step === 'install') throw err(409, 'That engine is already being updated');
    const c = engineCommands(this.config, this.engines).find((x) => x.id === id || x.engines.includes(id));
    if (!c) throw err(404, `No engine "${String(id).slice(0, 40)}" is installed here`);
    const how = howInstalled(c.id, c.bin, c.real);
    if (!how.cmd) throw err(409, `${c.label} wasn't installed with Homebrew, npm or its own installer, so update it the way you installed it`);
    const from = await run(c.bin, ['--version']).then(versionIn, () => null);
    const command = how.cmd.map((a, i) => (i ? a : path.basename(a))).join(' ');
    const job = { step: 'install', from, to: null, detail: '', error: null, at: new Date().toISOString(), command };
    this.jobs.set(c.id, job);
    this.log(`engine update: ${c.label} ${from ?? ''} via ${how.cmd.join(' ')}`);
    run(how.cmd[0], how.cmd.slice(1), { timeout: UPDATE_TIMEOUT_MS })
      .then(async (out) => {
        job.detail = out.trim().split('\n').pop()?.slice(0, 200) ?? '';
        job.to = await run(c.bin, ['--version']).then(versionIn, () => null);
        Object.assign(job, { step: 'done', at: new Date().toISOString() });
        this.log(`engine update: ${c.label} ${from} → ${job.to}`);
        this.history({ kind: 'engine', ok: true, id: c.id, label: c.label, from, to: job.to });
      })
      .catch((e) => {
        Object.assign(job, { step: 'failed', error: e.message.slice(0, 400) });
        this.log(`engine update: ${c.label} failed: ${e.message}`);
        this.history({ kind: 'engine', ok: false, id: c.id, label: c.label, from, error: job.error });
      })
      .finally(() => (this.cache = null));
    return { started: true, id: c.id, from, command };
  }
}
