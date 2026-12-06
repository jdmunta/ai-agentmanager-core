// When Agent Manager started and why (restarted from the app or a terminal, by an update, after a
// crash or the computer stopping it), its updates and the engines' updates, with their times. Kept
// in history.json (the last 50), so it outlives the restarts it records; shown in About and by
// `agentmgr about`.
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';

const KEEP = 50;
const file = () => path.join(paths.home, 'history.json');

export function readHistory(at = file()) {
  try {
    const list = JSON.parse(fs.readFileSync(at, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Add an event ({ kind, … }); `at` is now unless given. */
export function record(event, at = file()) {
  const list = [...readHistory(at), { at: new Date().toISOString(), ...event }].slice(-KEEP);
  try {
    fs.writeFileSync(`${at}.tmp`, JSON.stringify(list, null, 1));
    fs.renameSync(`${at}.tmp`, at);
  } catch {}
  return list;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

/**
 * The daemon starting: why, from how the one before ended. A clean stop leaves a "stop" event and
 * no pid file; a crash, kill -9 or power loss leaves the pid file of a process that is gone.
 */
export function recordStart({ version, pidFile = paths.pid, at = file() } = {}) {
  let leftover = null;
  try {
    leftover = Number(fs.readFileSync(pidFile, 'utf8').trim()) || null;
  } catch {}
  const last = readHistory(at).at(-1);
  let after = 'start';
  let downMs = null;
  if (leftover && leftover !== process.pid && !alive(leftover)) after = 'crash';
  else if (last?.kind === 'stop') {
    after = last.by ? `restart:${last.by}` : last.why === 'restart' ? 'restart:terminal' : last.why;
    downMs = Date.now() - Date.parse(last.at);
  }
  return record({ kind: 'start', version, after, ...(downMs != null ? { downMs } : {}) }, at);
}

const AFTER = {
  start: 'started',
  crash: 'started after it stopped unexpectedly (a crash, a forced quit, or the computer losing power)',
  'restart:app': 'restarted from the app',
  'restart:update': 'restarted by an update',
  'restart:auto': 'restarted by itself onto an update, once no agent was working',
  'restart:terminal': 'restarted with agentmgr restart',
  shutdown: 'started after agentmgr shutdown',
  service: 'started by the login service (installed or set up again)',
  signal: 'started after the system stopped it (logout, restart or the login service)',
  api: 'started after it was stopped',
};
// Who started an update: by itself (config "updates": { "auto": true }) or by you. Older entries say neither.
const BY = { auto: 'by itself', app: 'from the app', terminal: 'with agentmgr update' };
const secs = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/** One line for an event, for About and the CLI; null for the ones not shown (stops). */
export function describe(e) {
  if (e.kind === 'start') return `${e.version}: ${AFTER[e.after] ?? 'started'}${e.downMs != null && e.after?.startsWith('restart') ? ` (back in ${secs(e.downMs)})` : ''}`;
  if (e.kind === 'update') {
    const by = BY[e.by] ? ` ${BY[e.by]}` : '';
    return e.ok ? `Updated ${e.from} → ${e.to}${by}${e.ms ? ` (installed in ${secs(e.ms)})` : ''}` : `Update ${e.from} → ${e.to}${by} failed: ${e.error}`;
  }
  if (e.kind === 'engine') return e.ok ? (e.to && e.to !== e.from ? `${e.label} updated ${e.from ?? '?'} → ${e.to}` : `${e.label}: no newer version`) : `${e.label} update failed: ${e.error}`;
  return null;
}

/** Newest first, the ones shown, each with its text. */
export function historyView(list = readHistory()) {
  return list.map((e) => ({ ...e, text: describe(e) })).filter((e) => e.text).reverse();
}
