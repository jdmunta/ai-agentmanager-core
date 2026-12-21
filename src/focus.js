// Time to think. Two things:
//   - What needs you is split in two: judgement (an agent's question, a plan or what done means to
//     agree, a design proposal, a secret, an idea to keep private…) and chores (allowing a command,
//     a reminder, an overlap, a finished cloud run…). Chores within your autonomy are handled by it.
//   - Focus blocks: for a set time (by hand, or a calendar event called "Focus", "Deep work" or
//     "Thinking"), only judgement reaches you; chores and alerts are held and come as one digest
//     when it ends. The minutes count as thinking time in Your time.

export const JUDGEMENT = new Set(['question', 'waiting', 'plan', 'acceptance', 'idea', 'secret', 'design', 'team', 'adapt']);
export const needClass = (kind) => (JUDGEMENT.has(kind) ? 'judgement' : 'chore');
// Alerts that still go out during a focus block: something waits on your judgement, or broke.
export const JUDGEMENT_ALERTS = new Set(['question', 'blocked', 'error']);
const FOCUS_EVENT = /\b(focus|deep work|thinking|think time|no meetings)\b/i;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export class Focus {
  constructor({ store, now = () => Date.now(), onEnd = () => {}, log = () => {} } = {}) {
    this.store = store;
    this.now = now;
    this.onEnd = onEnd;
    this.log = log;
    store.data.focus ??= { until: null, startedAt: null, why: null, held: 0, days: {}, fromEvent: null };
  }

  get s() {
    return this.store.data.focus;
  }

  active() {
    return Boolean(this.s.until && this.now() < Date.parse(this.s.until));
  }

  view() {
    const today = this.s.days[day(this.now())] ?? 0;
    const running = this.active() ? Math.max(0, this.now() - Date.parse(this.s.startedAt)) : 0;
    return { on: this.active(), until: this.active() ? this.s.until : null, startedAt: this.active() ? this.s.startedAt : null, why: this.active() ? this.s.why : null, held: this.active() ? this.s.held : 0, minutesToday: Math.round((today + running) / 60_000), days: this.s.days };
  }

  start({ minutes = 90, why = '', until = null, fromEvent = null } = {}) {
    const end = until ? Date.parse(until) : this.now() + Math.min(Math.max(Number(minutes) || 90, 5), 8 * 60) * 60_000;
    if (!(end > this.now())) throw Object.assign(new Error('A focus block ends in the future'), { status: 400 });
    if (this.active()) this.close('extended');
    Object.assign(this.s, { until: new Date(end).toISOString(), startedAt: new Date(this.now()).toISOString(), why: String(why || '').slice(0, 120) || null, held: 0, fromEvent });
    this.store.save();
    this.log(`focus: until ${this.s.until}${this.s.why ? ` (${this.s.why})` : ''}`);
    return this.view();
  }

  /** Count its minutes, and end it. */
  close(why) {
    if (!this.s.startedAt) return null;
    const started = Date.parse(this.s.startedAt);
    const ended = Math.min(this.now(), Date.parse(this.s.until));
    if (ended > started) this.s.days[day(started)] = (this.s.days[day(started)] ?? 0) + (ended - started);
    const held = this.s.held;
    Object.assign(this.s, { until: null, startedAt: null, why: null, held: 0 });
    const keep = Object.keys(this.s.days).sort().slice(-90);
    this.s.days = Object.fromEntries(keep.map((k) => [k, this.s.days[k]]));
    this.store.save();
    this.log(`focus: ended (${why}), ${held} held`);
    this.onEnd({ held, why });
    return held;
  }

  /** Time spent in the design space counts as thinking (not twice during a focus block). */
  addThinking(ms) {
    const n = Math.max(0, Math.min(Number(ms) || 0, 4 * 3_600_000));
    if (!n || this.active()) return;
    const k = day(this.now());
    this.s.days[k] = (this.s.days[k] ?? 0) + n;
    this.store.save();
  }

  /** Thinking time over the last `days` days, in ms. */
  thinkingMs(days = 30) {
    const from = day(this.now() - days * 86_400_000);
    const running = this.active() ? Math.max(0, this.now() - Date.parse(this.s.startedAt)) : 0;
    return Object.entries(this.s.days).filter(([k]) => k > from).reduce((s, [, v]) => s + v, 0) + running;
  }

  stop() {
    if (this.s.startedAt) this.close('stopped');
    return this.view();
  }

  /** During a focus block: should this alert wait for the digest? Counts it when so. */
  hold(kind) {
    if (!this.active() || JUDGEMENT_ALERTS.has(kind)) return false;
    this.s.held++;
    return true;
  }

  /** Every minute: end a block whose time is up; start one for a focus event on the calendar. */
  tick(events = []) {
    if (this.s.startedAt && !this.active()) this.close('its time was up');
    const t = this.now();
    const ev = events.find((e) => FOCUS_EVENT.test(e.title ?? '') && Date.parse(e.start) <= t && t < Date.parse(e.end));
    if (ev && !this.active()) {
      const id = `${ev.title}|${ev.start}`;
      if (this.s.fromEvent !== id) this.start({ until: ev.end, why: ev.title, fromEvent: id });
    }
  }
}
