// Your time: how much of yours the agents' work took, set against what it delivered, so "how much
// more do I get done" has a number. Two things are recorded per day and project:
//   your time  - what you did in the page (pressed or typed, from this computer or the phone; the
//                page says when a request came from your own click or key) and typing in a
//                terminal. Actions less than 2 minutes apart are one stretch of your time; a
//                stretch's first action counts as a minute. A step in is coming to an agent: a new
//                stretch, or another agent than the last action's.
//   agent time - each agent's hours working, needing you (a prompt, a question, a limit, a crash)
//                and idle (finished, or waiting for you to say more), from its pulse (pulse.js);
//                needing you by what for: a permission prompt, a question, a limit, an error.
// Against pull requests merged (the work record, worklog.js). An estimate: reading in another
// window, or thinking, is not seen. Kept with the state for 120 days; nothing is sent anywhere.

const STRETCH_GAP_MS = 2 * 60_000;
const FIRST_MS = 60_000;
const KEEP_DAYS = 120;
const SAVE_MS = 30_000;
const DAY = 86_400_000;
const KINDS = ['working', 'needs', 'waiting'];

/** The local day of `t`: "2026-11-29". */
export function dayOf(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The start of the local day after the one `t` is in. */
function nextDay(t) {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

const blank = () => ({ you: 0, stepIns: 0, working: 0, needs: 0, waiting: 0 });
const NUMBERS = Object.keys(blank());

/** A terminal's own replies (focus, cursor position, device attributes, its colors): not typed by you. */
export const termReply = (d) => /^(?:\x1b\[(?:[?>]?[\d;]*[cRn]|I|O)|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))+$/.test(d);

export class YourTime {
  constructor({ store, manager = null, projectOf = () => null }) {
    Object.assign(this, { store, manager, projectOf });
    store.data.yourTime ??= { days: {}, last: null, counted: {} };
    this.timer = null;
  }

  get state() {
    return this.store.data.yourTime;
  }

  row(day, project) {
    const d = (this.state.days[day] ??= {});
    return (d[project ?? ''] ??= blank());
  }

  /** Saved now and then, not on every key typed. */
  later() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.store.save();
    }, SAVE_MS);
    this.timer.unref?.();
  }

  close() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      this.store.save();
    }
  }

  /** You did something: on agent `agentId` (its project), or on none. */
  touch(agentId = null, at = Date.now()) {
    const st = this.state;
    const agent = agentId ? this.store.get?.(agentId) : null;
    const project = agent ? this.projectOf(agent) : null;
    const last = st.last;
    const along = last && at >= last.at && at - last.at <= STRETCH_GAP_MS;
    const r = this.row(dayOf(at), project);
    r.you += along ? at - last.at : FIRST_MS;
    if (agent && (!along || last.agent !== agent.id)) r.stepIns++;
    st.last = { at, agent: agent?.id ?? null };
    this.later();
  }

  /**
   * Agents' time from their pulses, the stretches that ended since last counted (a pulse keeps a
   * day, so this runs more often than that). Agents gone are let go.
   */
  count() {
    const st = this.state;
    const seen = new Set();
    for (const a of this.store.list()) {
      seen.add(a.id);
      const log = a.pulse?.log ?? [];
      const from = st.counted[a.id] ?? 0;
      if (log.length < 2 || log.at(-1)[0] <= from) continue;
      const project = this.projectOf(a);
      for (let i = 0; i < log.length - 1; i++) this.add(project, log[i][1], Math.max(log[i][0], from), log[i + 1][0], null, log[i][2]);
      st.counted[a.id] = log.at(-1)[0];
    }
    for (const id of Object.keys(st.counted)) if (!seen.has(id)) delete st.counted[id];
    const cut = dayOf(Date.now() - KEEP_DAYS * DAY);
    for (const day of Object.keys(st.days)) if (day < cut) delete st.days[day];
    this.later();
  }

  /** `kind` (needing you for `why`) from `a` to `b`, split at midnights. */
  add(project, kind, a, b, into = null, why = null) {
    if (!KINDS.includes(kind)) return;
    for (let t = a; t < b; ) {
      const end = Math.min(b, nextDay(t));
      const r = into ? ((into[dayOf(t)] ??= {})[project ?? ''] ??= blank()) : this.row(dayOf(t), project);
      r[kind] += end - t;
      if (kind === 'needs') (r.why ??= {})[why ?? 'question'] = (r.why?.[why ?? 'question'] ?? 0) + end - t;
      t = end;
    }
  }

  /**
   * The last `days` days (0: all kept): totals, each day, and each project, with pull requests
   * merged from the work record's events.
   */
  view({ days = 30, now = Date.now(), events = this.store.data.worklog?.events ?? [] } = {}) {
    this.count();
    // What agents are doing now, from when it started, without counting it for good yet.
    const open = {};
    for (const a of this.store.list()) {
      const last = a.pulse?.log?.at(-1);
      if (last) this.add(this.projectOf(a), last[1], Math.max(last[0], this.state.counted[a.id] ?? 0), now, open, last[2]);
    }
    const from = days ? dayOf(now - (days - 1) * DAY) : '';
    const merged = {};
    for (const e of events) {
      if (e.event !== 'pr_merged') continue;
      const day = dayOf(Date.parse(e.date));
      if (day < from) continue;
      const k = `${day}\n${e.project ?? ''}`;
      merged[k] = (merged[k] ?? 0) + 1;
    }
    const sum = () => ({ ...blank(), merged: 0, why: {} });
    const total = sum();
    const byDay = {};
    const byProject = {};
    const take = (day, project, r, m = 0) => {
      for (const b of [total, (byDay[day] ??= { day, ...sum() }), (byProject[project] ??= { project, ...sum() })]) {
        for (const k of NUMBERS) b[k] += r[k] ?? 0;
        for (const [k, ms] of Object.entries(r.why ?? {})) b.why[k] = (b.why[k] ?? 0) + ms;
        b.merged += m;
      }
    };
    const dayKeys = new Set([...Object.keys(this.state.days), ...Object.keys(open)]);
    for (const day of dayKeys) {
      if (day < from) continue;
      const projects = new Set([...Object.keys(this.state.days[day] ?? {}), ...Object.keys(open[day] ?? {})]);
      for (const p of projects) {
        const r = { ...blank(), why: {} };
        for (const src of [this.state.days[day]?.[p], open[day]?.[p]]) {
          for (const k of NUMBERS) r[k] += src?.[k] ?? 0;
          for (const [k, ms] of Object.entries(src?.why ?? {})) r.why[k] = (r.why[k] ?? 0) + ms;
        }
        take(day, p, r);
      }
    }
    for (const [k, m] of Object.entries(merged)) {
      const [day, p] = k.split('\n');
      take(day, p, blank(), m);
    }
    const shape = (b) => ({
      ...b,
      // Hours agents worked for each hour of yours.
      leverage: b.you >= 5 * 60_000 ? Math.round((b.working / b.you) * 10) / 10 : null,
      youPerMerged: b.merged ? Math.round(b.you / b.merged) : null,
    });
    return {
      days,
      total: shape(total),
      byDay: Object.values(byDay).sort((x, y) => x.day.localeCompare(y.day)).map(shape),
      byProject: Object.values(byProject)
        .filter((p) => p.you || p.working || p.needs || p.merged)
        .sort((x, y) => y.you - x.you || y.working - x.working)
        .map((p) => ({ ...shape(p), project: p.project || null })),
    };
  }
}
