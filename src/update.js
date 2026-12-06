// Updating Agent Manager in place, then restarting so agents resume on the new version. Two kinds
// of install: a git checkout (cloned at a release tag, or `npm link`ed from one) moves to the
// newest release tag; an npm install runs `npm install -g <package>@<version>`. A checkout on a
// branch or with uncommitted changes is someone's working copy, so it is left alone.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from './config.js';
import { latestRelease, newerThan } from './about.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(root, 'bin', 'agentmgr.js');
const err = (status, message) => Object.assign(new Error(message), { status });
const CHECK_EVERY_MS = 12 * 3_600_000;
const AUTO_EVERY_MS = 60_000; // how often updating by itself looks whether agents are quiet

const run = (cmd, args, { cwd = root, timeoutMs = 120_000 } = {}) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 8 << 20, env: process.env }, (e, stdout, stderr) => {
      if (e) reject(Object.assign(new Error(`${cmd} ${args.join(' ')}: ${(stderr || e.message).trim().split('\n').pop()}`), { status: 500 }));
      else resolve(stdout.trim());
    });
  });

/** Like run, with each line of output (stdout and stderr) passed to `onLine` as it comes. */
const runLines = (cmd, args, { cwd = root, timeoutMs = 120_000, onLine = () => {} } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    let buf = '';
    const feed = (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines.map((l) => l.trim()).filter(Boolean)) {
        tail = `${tail}\n${line}`.slice(-4000);
        onLine(line);
      }
    };
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    const fail = (why) => reject(Object.assign(new Error(`${cmd} ${args.join(' ')}: ${why}`), { status: 500 }));
    child.on('error', (e) => (clearTimeout(timer), fail(e.message)));
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve(tail.trim());
      // npm's own summary of what went wrong, not the progress lines around it.
      const lines = `${tail}\n${buf}`.split('\n').filter(Boolean);
      const errors = lines.filter((l) => /^npm (error|ERR!)/.test(l));
      fail(signal ? `stopped after ${Math.round(timeoutMs / 1000)} s without finishing` : (errors.length ? errors.slice(0, 3).join('; ') : lines.pop() ?? `exit ${code}`));
    });
  });

const pkg = (dir = root) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));

/** The newest release tag (vX.Y.Z, no pre-releases) among `tags`, or null. */
export function newestTag(tags) {
  return (
    tags
      .map((t) => t.trim())
      .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
      .sort((a, b) => (newerThan(a.slice(1), b.slice(1)) ? -1 : newerThan(b.slice(1), a.slice(1)) ? 1 : 0))[0] ?? null
  );
}

/** How this copy was installed: 'git' (a checkout, worktrees included) or 'npm'. */
export const installKind = (dir = root) => (fs.existsSync(path.join(dir, '.git')) ? 'git' : 'npm');

/** Why a git checkout can't be moved to a release tag, or null when it can. */
export async function gitBlocker(dir = root) {
  const branch = await run('git', ['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: dir }).catch(() => '');
  if (branch) return `This copy is a git checkout on branch "${branch}" (someone's working copy); update it with git, or run a release from a checkout at a release tag`;
  const changed = await run('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: dir });
  if (changed) return 'This checkout has uncommitted changes; commit or discard them first';
  return null;
}

/** What is installed, the newest release, and whether this copy can update itself to it. */
export async function checkUpdate({ dir = root, fetchTags = true } = {}) {
  const kind = installKind(dir);
  const current = pkg(dir).version;
  if (kind === 'git') {
    if (fetchTags) await run('git', ['fetch', '--tags', '--quiet', 'origin'], { cwd: dir, timeoutMs: 60_000 });
    const tag = newestTag((await run('git', ['tag', '-l', 'v*'], { cwd: dir })).split('\n'));
    const latest = tag ? tag.slice(1) : current;
    const newer = newerThan(latest, current);
    return { kind, current, latest, newer, blocker: newer ? await gitBlocker(dir) : null, checkedAt: new Date().toISOString() };
  }
  const r = await latestRelease();
  return { kind, current, latest: r.latest, newer: r.newer, blocker: null, checkedAt: new Date().toISOString() };
}

/**
 * Put the newest release in place (no restart). Returns { from, to } or { upToDate }. `info`: a
 * check made just now, to skip making another; `onLine`: the installer's output as it comes.
 */
// Right after a release is published, npm's /latest can name it while the version list npm install
// reads (from npm's CDN or its own cache) doesn't have it yet: ETARGET. It shows up within minutes.
const NOT_LISTED_YET = /ETARGET|notarget|No matching version/i;
const RETRY_WAITS_MS = [15_000, 30_000, 60_000];

export async function installUpdate({ dir = root, log = () => {}, onLine = () => {}, info = null, install = runLines, waits = RETRY_WAITS_MS } = {}) {
  info ??= await checkUpdate({ dir });
  if (!info.newer) return { upToDate: true, current: info.current };
  if (info.blocker) throw err(409, info.blocker);
  if (info.kind === 'git') {
    const lockBefore = await run('git', ['rev-parse', 'HEAD:package-lock.json'], { cwd: dir }).catch(() => '');
    log(`checking out v${info.latest}`);
    await run('git', ['checkout', '--quiet', '--detach', `v${info.latest}`], { cwd: dir });
    const lockAfter = await run('git', ['rev-parse', 'HEAD:package-lock.json'], { cwd: dir }).catch(() => '');
    if (lockAfter !== lockBefore || !fs.existsSync(path.join(dir, 'node_modules'))) {
      log('installing dependencies');
      await runLines('npm', ['install', '--no-audit', '--no-fund', '--loglevel=http'], { cwd: dir, timeoutMs: 600_000, onLine });
    }
  } else {
    const name = pkg(dir).name;
    log(`npm install -g ${name}@${info.latest}`);
    // --loglevel=http: a line per package fetched, so a long install shows that it is moving.
    // --prefer-online: ask npm for the version list instead of its cache, which can predate the release.
    const args = ['install', '-g', `${name}@${info.latest}`, '--prefer-online', '--no-audit', '--no-fund', '--loglevel=http'];
    for (let attempt = 0; ; attempt++) {
      try {
        await install('npm', args, { timeoutMs: 600_000, onLine });
        break;
      } catch (e) {
        if (NOT_LISTED_YET.test(e.message) && attempt < waits.length) {
          log(`npm doesn't list ${info.latest} yet (just published); trying again in ${waits[attempt] / 1000} s`);
          await new Promise((r) => setTimeout(r, waits[attempt]));
          continue;
        }
        const why = /EACCES|permission/i.test(e.message) ? ' (npm needs write access to its global folder)' : NOT_LISTED_YET.test(e.message) ? ` (npm doesn't list ${info.latest} yet; try again in a few minutes)` : '';
        throw err(500, `${e.message}${why}`);
      }
    }
  }
  return { from: info.current, to: info.latest, kind: info.kind };
}

/** Restart the daemon from a separate process, so it outlives this one (`agentmgr restart`). */
export function restartDetached(by = 'app') {
  const out = fs.openSync(paths.log, 'a');
  // Who asked, for the history (history.js): the app's Restart, or an update.
  const child = spawn(process.execPath, [BIN, 'restart'], { detached: true, stdio: ['ignore', out, out], env: { ...process.env, AGENTMGR_RESTART_BY: by } });
  child.unref();
}

/** The daemon's side: a check twice a day (config "updates": { "check": false } turns it off). */
export class Updates {
  constructor({ config = {}, log = (m) => console.log(`[agentmgr] ${m}`), check = checkUpdate, history = () => {} } = {}) {
    this.config = config;
    this.history = history;
    this.log = log;
    this.check = check;
    this.last = null;
    this.busy = null;
    this.progress = null;
    this.schedule();
  }

  get enabled() {
    return this.config.updates?.check !== false && process.env.AGENTMGR_UPDATE_CHECK !== '0';
  }

  /** Start or stop the periodic check to match the setting. */
  schedule() {
    this.close();
    if (!this.enabled) return;
    this.first = setTimeout(() => this.refresh().catch(() => {}), 30_000);
    this.timer = setInterval(() => this.refresh().catch(() => {}), CHECK_EVERY_MS);
    this.first.unref?.();
    this.timer.unref?.();
  }

  setCheck(on) {
    this.config.updates = { ...this.config.updates, check: Boolean(on) };
    this.schedule();
    return this.config.updates;
  }

  get auto() {
    return this.config.updates?.auto === true;
  }

  /** Updating by itself on or off; on also turns the check on, as it is what finds a release. */
  setAuto(on) {
    this.config.updates = { ...this.config.updates, auto: Boolean(on), ...(on ? { check: true } : {}) };
    this.schedule();
    return this.config.updates;
  }

  /**
   * Update by itself (config.updates.auto): a release found is installed at once while agents go
   * on, and the restart onto it waits until every agent is waiting for you or stopped (`quiet()`
   * says so, or why not), seen twice a minute apart so the gap between two turns isn't taken for
   * it. A failed install is not tried again for that release. Checked every minute.
   */
  startAuto({ quiet, beforeInstall = () => {}, every = AUTO_EVERY_MS, apply = (o) => this.apply(o), restart = () => this.restartNow({ by: 'auto' }) } = {}) {
    clearInterval(this.autoTimer);
    this.autoState = { quietSince: null, why: null, failed: null };
    const tick = async () => {
      const st = this.autoState;
      if (!this.auto || this.busy || this.restarting) return;
      if (this.progress?.step === 'failed' && this.progress.to) st.failed = this.progress.to;
      if (this.pending) {
        const q = quiet();
        st.why = q.ok ? null : q.why;
        if (!q.ok) return void (st.quietSince = null);
        if (!st.quietSince) return void (st.quietSince = Date.now());
        this.log(`update: every agent is waiting or stopped; restarting onto ${this.pending.to}`);
        return void restart();
      }
      st.quietSince = null;
      const last = this.last;
      if (!last?.newer || last.blocker || !last.latest || st.failed === last.latest) return;
      this.log(`update: ${last.latest} is out; installing it by itself, agents keep running`);
      await apply({ restartAfter: false, beforeInstall, by: 'auto' }).catch((e) => {
        st.failed = last.latest;
        this.log(`update: by itself: ${e.message}`);
      });
    };
    this.autoTimer = setInterval(() => tick().catch(() => {}), every);
    this.autoTimer.unref?.();
    return tick;
  }

  close() {
    clearTimeout(this.first);
    clearInterval(this.timer);
  }

  async refresh() {
    try {
      this.last = await this.check();
    } catch (e) {
      this.last = { ...(this.last ?? {}), error: e.message, checkedAt: new Date().toISOString() };
      throw e;
    }
    return this.last;
  }

  status() {
    return { check: this.enabled, auto: this.auto, waitingFor: this.auto && this.pending ? (this.autoState?.why ?? null) : null, updating: Boolean(this.busy), progress: this.progress, pending: this.pending ?? null, ...(this.last ?? {}) };
  }

  /**
   * Restart without updating (About's Restart): the same restart an update ends with. `by: 'auto'`:
   * updating by itself moving onto the release it installed, recorded as such in the history.
   */
  restartNow({ restart = restartDetached, by = null } = {}) {
    if (this.busy) throw err(409, 'An update is running; it restarts by itself when installed');
    if (this.restarting) return { restarting: true };
    this.restarting = true;
    setTimeout(() => (this.restarting = false), 120_000).unref?.(); // the restart didn't happen: let it be asked again
    if (by !== 'auto') this.log(this.pending ? `restart: asked from the app, onto ${this.pending.to} (installed earlier)` : 'restart: asked from the app');
    setTimeout(() => restart(by === 'auto' ? 'auto' : this.pending ? 'update' : 'app'), 200);
    return { restarting: true };
  }

  /**
   * Install the newest release, then restart onto it. Answers once it knows there is something to
   * install ({ started, from, to }); the install goes on in the background and status().progress
   * says where it is: step "install" (with the installer's last line and how many packages it
   * fetched), "restart", or "failed" with the error. `restartAfter: false` installs only: the
   * step ends "installed", agents keep running on this version, and status().pending names the one
   * a restart (restartNow) moves onto. `beforeInstall` runs first (the server keeps the page it serves).
   * `by`: who started it, for the history: "auto" (updating by itself), "app" or "terminal".
   */
  async apply({ restart = restartDetached, install = installUpdate, check = checkUpdate, restartAfter = true, beforeInstall = () => {}, by = 'app' } = {}) {
    if (this.busy) throw err(409, 'An update is already running');
    this.busy = true; // held through the check, so a second click can't start another
    let info;
    try {
      info = await check();
    } catch (e) {
      this.busy = null;
      throw e;
    }
    this.last = info;
    if (!info.newer || info.blocker) {
      this.busy = null;
      if (info.blocker) throw err(409, info.blocker);
      return { upToDate: true, current: info.current };
    }
    const p = { step: 'install', from: info.current, to: info.latest, kind: info.kind, by, restartAfter, startedAt: new Date().toISOString(), detail: '', fetched: 0, error: null };
    this.progress = p;
    try {
      beforeInstall();
    } catch (e) {
      this.log(`update: ${e.message}`);
    }
    this.busy = install({
      info,
      log: (m) => {
        p.detail = m;
        this.log(`update: ${m}`);
      },
      onLine: (line) => {
        if (/^npm http /.test(line)) p.fetched++;
        else if (!/^npm notice/.test(line)) p.detail = line.slice(0, 200);
      },
    })
      .then((r) => {
        this.last = { ...(this.last ?? {}), current: r.to, newer: false };
        Object.assign(p, { step: restartAfter ? 'restart' : 'installed', detail: '', installedAt: new Date().toISOString() });
        this.history({ kind: 'update', ok: true, by, from: r.from, to: r.to, ms: Date.parse(p.installedAt) - Date.parse(p.startedAt), restart: restartAfter ? 'now' : 'later' });
        if (!restartAfter) {
          // The files on disk are the new version; this daemon, and its agents, go on as they are.
          this.pending = { from: r.from, to: r.to, by, installedAt: p.installedAt };
          this.log(`update: ${r.from} → ${r.to} installed; it is used from the next restart`);
          return;
        }
        this.log(`update: ${r.from} → ${r.to} installed; restarting`);
        setTimeout(() => restart('update'), 200);
      })
      .catch((e) => {
        this.history({ kind: 'update', ok: false, by, from: info.current, to: info.latest, error: e.message.slice(0, 300) });
        this.log(`update: failed: ${e.message}`);
        Object.assign(p, { step: 'failed', error: e.message, manual: info.kind === 'npm' ? `npm install -g ${pkg().name}@${info.latest} --prefer-online && agentmgr restart` : null });
      })
      .finally(() => (this.busy = null));
    return { started: true, from: info.current, to: info.latest };
  }
}
