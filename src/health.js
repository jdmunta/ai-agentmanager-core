// How the daemon's background work is going, for the chip by the connection light. GitHub: every
// gh call (git.run) says whether GitHub answered; rate limited, gh calls wait (a minute, doubling
// up to 30) instead of making it worse, and pull request data in the page is marked as old. And
// background jobs that failed (refreshing an agent, a checkpoint, a handoff...): kept here, with
// how often and the last error, instead of dropped unseen.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';

export const health = new EventEmitter();
const MIN_WAIT = 60_000;
const MAX_WAIT = 30 * 60_000;
const MAX_JOBS = 30;
/** A job that last failed this long ago, with no failure since, is let go. */
export const JOB_FORGET_MS = 60 * 60_000;

const fresh = () => ({ state: 'ok', since: null, lastOk: null, error: null, until: null, strikes: 0 });
let gh = fresh();
const jobs = new Map(); // area -> { area, count, first, last, message }
const line = (s, n = 300) => String(s ?? '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 2).join(' ').slice(0, n);

/** A failed gh call -> what it says about GitHub: limited, auth, down, missing, or null (GitHub answered). */
export function ghKind(err) {
  if (!err) return null;
  if (err.code === 'ENOENT') return 'missing';
  const s = String(err.message ?? '');
  if (/rate limit|secondary rate|abuse detection|HTTP 429/i.test(s)) return 'limited';
  if (/gh auth login|not logged in|authentication required|HTTP 401|bad credentials/i.test(s)) return 'auth';
  if (err.killed || /could not resolve|dial tcp|i\/o timeout|connection (refused|reset)|network is unreachable|TLS handshake|HTTP 50[0234]|unexpected EOF/i.test(s)) return 'down';
  // No such pull request, a merge refused...: the call's own failure; GitHub itself answered.
  return null;
}

/** Called after every gh call, with its error or none. */
export function ghDone(err, at = Date.now()) {
  const kind = ghKind(err);
  if (!kind) {
    gh.lastOk = at;
    if (gh.state !== 'ok') {
      gh = { ...fresh(), lastOk: at };
      health.emit('change');
    }
    return;
  }
  const was = gh.state;
  if (was !== kind) Object.assign(gh, { state: kind, since: at, strikes: 0, until: null });
  gh.error = line(err.message) || (kind === 'missing' ? 'gh is not installed' : err.killed ? 'gh took too long and was stopped' : null);
  if (kind === 'limited') {
    gh.strikes++;
    gh.until = at + Math.min(MAX_WAIT, MIN_WAIT * 2 ** (gh.strikes - 1));
  }
  if (was !== kind || kind === 'limited') health.emit('change');
}

/** When gh calls may go again (ms), while GitHub is rate limiting; else null. */
export function ghWaitUntil(at = Date.now()) {
  return gh.state === 'limited' && gh.until > at ? gh.until : null;
}

/** A background job failed (`area`: what it was, e.g. "refresh"). */
export function jobFailed(area, err, at = Date.now()) {
  const message = line(err?.message ?? err);
  const j = jobs.get(area);
  if (j) Object.assign(j, { count: j.count + 1, last: at, message });
  else {
    jobs.set(area, { area, count: 1, first: at, last: at, message });
    while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value);
  }
  // Said once per new message, not every second.
  if (!j || j.message !== message) {
    console.log(`[agentmgr] ${area} failed: ${message}`);
    health.emit('change');
  }
}

/** For `.catch()`: the job's failure kept instead of dropped. */
export const failedAs = (area) => (err) => jobFailed(area, err);

/** What the page shows: { github, jobs }. */
export function healthView(at = Date.now()) {
  for (const [k, j] of jobs) if (at - j.last > JOB_FORGET_MS) jobs.delete(k);
  return { github: { ...gh, waiting: Boolean(ghWaitUntil(at)) }, jobs: [...jobs.values()].sort((a, b) => b.last - a.last) };
}

/** For tests. */
export function resetHealth() {
  gh = fresh();
  jobs.clear();
}

export const LOG_MAX_BYTES = 10 * 1024 * 1024;

/**
 * The daemon's log, once past `max`: copied to `<log>.1` (the one before it goes) and emptied.
 * Emptied rather than renamed: launchd, systemd and `agentmgr start` keep it open for appending,
 * and go on writing at its new end. True when it was trimmed.
 */
export function trimLog(file, max = LOG_MAX_BYTES) {
  try {
    if (fs.statSync(file).size <= max) return false;
    fs.copyFileSync(file, `${file}.1`);
    fs.truncateSync(file, 0);
    return true;
  } catch {
    return false;
  }
}
