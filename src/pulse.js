// Pulse: what an agent was doing over the last hours, as the times its state changed (working,
// waiting for you to say more, needing you, off), for the strip under it in the agents list.
// Kept on the agent as { seen, log: [[ms, kind, why?], ...] } (why: what it needs you for); seen is the last time the daemon was up,
// so the time it was down shows as off rather than as whatever the agent was doing then.

export const PULSE_WINDOW_MS = 6 * 3600e3;
const KEEP_MS = 24 * 3600e3;
const MAX = 300;
export const PULSE_KINDS = ['working', 'waiting', 'needs', 'off'];

/** The kind of state an agent's view is in now. */
export function pulseKind(v) {
  if (!v.runtime?.running) return v.status === 'error' ? 'needs' : v.status === 'preparing' ? 'working' : 'off';
  const rt = v.runtime;
  if (rt.attention || rt.limited || rt.waiting) return 'needs';
  return rt.busy ? 'working' : 'waiting';
}

/** What an agent needing you needs you for: permission, question, limit or error; else null. */
export function pulseWhy(v) {
  if (pulseKind(v) !== 'needs') return null;
  const rt = v.runtime ?? {};
  if (!rt.running || rt.waiting?.state === 'error') return 'error';
  if (rt.limited) return 'limit';
  if (rt.attention) return /permission|trust|approv|allow/i.test(rt.attention) ? 'permission' : 'question';
  return 'question';
}

/** The pulse with `kind` (needing you for `why`) from `t` on: unchanged when it already is that; old entries let go. */
export function notePulse(pulse, kind, t, why = null) {
  const log = pulse?.log ?? [];
  const last = log.at(-1);
  if (last?.[1] === kind && (last[2] ?? null) === why) return pulse;
  const next = [...log, why ? [t, kind, why] : [t, kind]];
  // Keep the last entry before the cut: it says what the agent was doing when the window opens.
  let from = 0;
  while (from < next.length - 1 && next[from + 1][0] <= t - KEEP_MS) from++;
  return { seen: t, log: next.slice(Math.max(from, next.length - MAX)) };
}

/** On a daemon start: an agent not seen off was off from the last time the daemon was up. */
export function pulseRestart(pulse, t) {
  const last = pulse?.log?.at(-1);
  if (!last || last[1] === 'off') return pulse;
  return notePulse(pulse, 'off', Math.min(t, Math.max(pulse.seen ?? last[0], last[0])));
}

/** The pulse for the view: the entries in the last `windowMs`, the first one moved to its start. */
export function pulseView(pulse, t, windowMs = PULSE_WINDOW_MS) {
  const log = pulse?.log ?? [];
  if (!log.length) return null;
  const start = t - windowMs;
  let from = 0;
  while (from < log.length - 1 && log[from + 1][0] <= start) from++;
  return log.slice(from).map(([at, kind], i) => [i === 0 ? Math.max(at, start) : at, kind]);
}
