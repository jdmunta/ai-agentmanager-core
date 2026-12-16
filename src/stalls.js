// When AI Agent Manager is slow to answer (Settings taking long, the page lagging), it is almost
// always one piece of work holding the daemon's only thread: everything else waits behind it.
// Two ways to find which:
//   - Stalls: a timer that should tick every 200 ms notices when it couldn't, and the daemon log
//     says for how long and what the daemon was last asked ("blocked for 2.4 s; last: GET /api/…").
//   - A CPU profile on demand (`agentmgr doctor --profile`, POST /api/diagnostics/profile): a few
//     seconds of where the time goes, saved for a closer look, with the top functions listed.
import fs from 'node:fs';
import inspector from 'node:inspector';
import path from 'node:path';

const TICK = 200;

export class Stalls {
  constructor({ thresholdMs = 1000, log = (m) => console.log(m), now = () => Date.now() } = {}) {
    Object.assign(this, { thresholdMs, log, now });
    this.list = []; // { at, ms, last }
    this.last = null; // what the daemon was last asked to do (a request), for the log
    this.timer = null;
  }

  start() {
    let expected = this.now() + TICK;
    this.timer = setInterval(() => {
      const t = this.now();
      const late = t - expected;
      expected = t + TICK;
      if (late >= this.thresholdMs) this.record(late, t);
    }, TICK);
    this.timer.unref?.();
    return this;
  }

  stop() {
    clearInterval(this.timer);
  }

  /** What the daemon is doing now (the request being answered), named in the log if it stalls. */
  doing(what) {
    this.last = String(what).slice(0, 120);
  }

  record(ms, t = this.now()) {
    const entry = { at: new Date(t - ms).toISOString(), ms: Math.round(ms), last: this.last };
    this.list.push(entry);
    if (this.list.length > 50) this.list.shift();
    this.log(`[agentmgr] the daemon was blocked for ${(ms / 1000).toFixed(1)} s${this.last ? ` (last asked: ${this.last})` : ''}; agentmgr doctor --profile shows where the time goes`);
    return entry;
  }

  view() {
    const hour = this.now() - 3600_000;
    const recent = this.list.filter((s) => Date.parse(s.at) >= hour);
    return {
      thresholdMs: this.thresholdMs,
      lastHour: { count: recent.length, totalMs: recent.reduce((n, s) => n + s.ms, 0), worstMs: Math.max(0, ...recent.map((s) => s.ms)) },
      recent: this.list.slice(-20).reverse(),
    };
  }
}

/** The functions that took the most time in a CPU profile (Chrome's .cpuprofile format), with their share. */
export function topFunctions(profile, { limit = 15, root = '' } = {}) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map(); // node id -> microseconds
  const { samples = [], timeDeltas = [] } = profile;
  for (let i = 0; i < samples.length; i++) self.set(samples[i], (self.get(samples[i]) ?? 0) + Math.max(0, timeDeltas[i] ?? 0));
  const total = [...self.values()].reduce((a, b) => a + b, 0) || 1;
  const byFn = new Map();
  for (const [id, us] of self) {
    const f = nodes.get(id)?.callFrame;
    if (!f) continue;
    const name = f.functionName || '(anonymous)';
    if (name === '(idle)') continue;
    const file = f.url ? f.url.replace(/^file:\/\//, '').replace(root, '') : '';
    const where = file ? `${file}:${f.lineNumber + 1}` : '';
    const key = `${name} ${where}`;
    const row = byFn.get(key) ?? { fn: name, where, ms: 0 };
    row.ms += us / 1000;
    byFn.set(key, row);
  }
  const idle = [...self].filter(([id]) => nodes.get(id)?.callFrame.functionName === '(idle)').reduce((n, [, us]) => n + us, 0);
  return {
    busyPct: Math.round((100 * (total - idle)) / total),
    top: [...byFn.values()]
      .sort((a, b) => b.ms - a.ms)
      .slice(0, limit)
      .map((r) => ({ ...r, ms: Math.round(r.ms), pct: Math.round((1000 * r.ms * 1000) / total) / 10 })),
  };
}

let profiling = false;

/** Records `seconds` of the daemon's CPU time; saves the profile in `dir` and returns where the time went. */
export async function cpuProfile({ seconds = 15, dir, root = '' } = {}) {
  if (profiling) throw Object.assign(new Error('A profile is already being recorded'), { status: 409 });
  const secs = Math.min(120, Math.max(2, Number(seconds) || 15));
  profiling = true;
  const session = new inspector.Session();
  session.connect();
  const post = (method, params) => new Promise((resolve, reject) => session.post(method, params, (err, res) => (err ? reject(err) : resolve(res))));
  try {
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval', { interval: 1000 });
    await post('Profiler.start');
    await new Promise((r) => setTimeout(r, secs * 1000));
    const { profile } = await post('Profiler.stop');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `daemon-${new Date().toISOString().replace(/[:.]/g, '-')}.cpuprofile`);
    fs.writeFileSync(file, JSON.stringify(profile));
    // Keep the last ten.
    const old = fs.readdirSync(dir).filter((f) => f.endsWith('.cpuprofile')).sort().slice(0, -10);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
    return { seconds: secs, file, ...topFunctions(profile, { root }) };
  } finally {
    session.disconnect();
    profiling = false;
  }
}
