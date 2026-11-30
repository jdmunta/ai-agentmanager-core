// Trend (Plan → Trend): where each codebase is heading, week by week, for deciding what to redesign
// rather than what to do next. From what is already kept: each merged pull request of its agents
// and what happened to it afterwards (quality.js), what was known as it merged (record.js: how many
// small breaks its tests caught, whether they passed with the change undone, drift from the system
// design), and the Debt scan's files that keep changing together across parts (debt.js). Also the
// parts where agents' merged work most often needed fixing. A few plain sentences say what moved.
// No model is called.
import { areaOf } from './debt.js';
import { partOf } from './drift.js';
import { verdictOf } from './quality.js';

export const WEEKS = 8;
const DAY = 86_400_000;
const PROBLEMS = new Set(['incident', 'reverted', 'fixed', 'broke', 'problem']);
const UNSETTLED = new Set(['watching', 'unchecked']);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (v) => `${Math.round(v * 100)}%`;

/** The Monday a time's week starts on (local midnight). */
export function weekOf(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** Merged pull requests by week, oldest first: what held up and what was known as they merged. */
export function weekly(items, verdict, { weeks = WEEKS, t = Date.now() } = {}) {
  const last = weekOf(t);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(last);
    start.setDate(start.getDate() - i * 7);
    out.push({ start: start.getTime(), label: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), merged: 0, settled: 0, held: 0, problems: 0, caught: 0, tried: 0, withoutTried: 0, withoutMissed: 0, driftChecked: 0, drift: 0 });
  }
  for (const it of items) {
    const at = Date.parse(it.mergedAt);
    const w = out.findLast((x) => at >= x.start);
    if (!w || at > t) continue;
    w.merged++;
    const v = verdict(it);
    if (!UNSETTLED.has(v)) {
      w.settled++;
      if (PROBLEMS.has(v)) w.problems++;
      else w.held++;
    }
    const s = it.said ?? {};
    if (s.breaks?.tried) (w.caught += s.breaks.caught), (w.tried += s.breaks.tried);
    if (s.without) w.withoutTried++, (w.withoutMissed += s.without === 'missed' ? 1 : 0);
    if (s.drift) w.driftChecked++, (w.drift += s.drift.never > 0 ? 1 : 0);
  }
  for (const w of out) {
    w.heldShare = w.settled ? w.held / w.settled : null;
    w.caughtShare = w.tried ? w.caught / w.tried : null;
    w.start = new Date(w.start).toISOString();
  }
  return out;
}

/**
 * Parts where agents' merged work most often needed fixing: a part of the system design (or a
 * folder), with at least `min` settled pull requests that changed it and a third or more of them
 * with a problem. [{ part, merged, problems, asked, why }], worst first.
 */
export function struggles(items, verdict, { parts = [], min = 3, top = 5 } = {}) {
  const by = new Map();
  for (const it of items) {
    const files = it.facts?.files ?? [];
    const v = verdict(it);
    if (!files.length || UNSETTLED.has(v)) continue;
    const ruled = parts.filter((p) => p.code?.length);
    const areas = new Set(files.map((f) => (ruled.length ? partOf(f, ruled)?.name : null) ?? areaOf(f)));
    for (const a of areas) {
      const x = by.get(a) ?? { part: a, merged: 0, problems: 0, asked: 0 };
      x.merged++;
      if (PROBLEMS.has(v)) x.problems++;
      if ((it.facts?.changesRequested ?? 0) > 0) x.asked++;
      by.set(a, x);
    }
  }
  return [...by.values()]
    .filter((x) => x.merged >= min && x.problems >= 2 && x.problems / x.merged >= 1 / 3)
    .sort((a, b) => b.problems / b.merged - a.problems / a.merged || b.problems - a.problems)
    .slice(0, top)
    .map((x) => ({ ...x, why: `${x.problems} of ${x.merged} merged changes there were reverted, fixed soon after or broke checks${x.asked ? `; reviewers asked for changes on ${x.asked}` : ''}` }));
}

/** Why two files changing together matter, in words. */
export const coupledWhy = (c) => `${pct(c.share)} of the times one changed, the other did too, across ${c.areas[0]} and ${c.areas[1]}: one thing split in two, or a missing seam`;

/** Earlier weeks against later ones, for a share: { before, after } over enough pull requests, else null. */
function halves(weeks, num, den, min = 3) {
  const h = Math.floor(weeks.length / 2);
  const sum = (ws, f) => ws.reduce((n, w) => n + f(w), 0);
  const a = weeks.slice(0, h);
  const b = weeks.slice(h);
  if (sum(a, den) < min || sum(b, den) < min) return null;
  return { before: sum(a, num) / sum(a, den), after: sum(b, num) / sum(b, den) };
}

/** A few sentences on what moved, and where to look. */
export function trendSays({ weeks, struggles: hard = [], coupled = [] }) {
  const says = [];
  const move = (label, h, better = 'up', min = 0.1) => {
    if (!h || Math.abs(h.after - h.before) < min) return;
    const up = h.after > h.before;
    says.push(`${label} ${up ? 'went up' : 'went down'}: ${pct(h.before)} in the first ${weeks.length / 2} weeks, ${pct(h.after)} since${(up ? better === 'up' : better === 'down') ? '.' : ', worth a look.'}`);
  };
  move('Merged work that held up', halves(weeks, (w) => w.held, (w) => w.settled));
  move('Breaks its tests caught', halves(weeks, (w) => w.caught, (w) => w.tried));
  move('Changes whose tests passed without them', halves(weeks, (w) => w.withoutMissed, (w) => w.withoutTried), 'down');
  move('Changes against the system design', halves(weeks, (w) => w.drift, (w) => w.driftChecked), 'down');
  if (hard[0]) says.push(`${hard[0].part} is where agents' work most often needed fixing (${hard[0].problems} of ${hard[0].merged}): a candidate to redesign, or to describe better in the system design.`);
  if (coupled[0]) says.push(`${coupled[0].a} and ${coupled[0].b} changed together ${plural(coupled[0].together, 'time')} from different parts: worth asking whether they belong together.`);
  return says;
}

export class Trend {
  /**
   * `quality`: Quality (its items and verdicts); `debt`: Debt (its scans); `projectKeyOf(item)`:
   * the project of a merged pull request; `partsOf(project)`: its system design's parts.
   */
  constructor({ quality, debt, projects, projectKeyOf, partsOf = () => [], now = () => Date.now() }) {
    Object.assign(this, { quality, debt, projects, projectKeyOf, partsOf, now });
  }

  view({ weeks = WEEKS } = {}) {
    const t = this.now();
    const s = this.quality.settings;
    const verdict = (it) => verdictOf(it, s, t);
    const since = weekOf(t) - (weeks - 1) * 7 * DAY;
    const all = Object.values(this.quality.state.items ?? {});
    const out = this.projects().map((p) => {
      const mine = all.filter((it) => this.projectKeyOf(it) === p.key);
      const recent = mine.filter((it) => Date.parse(it.mergedAt) >= since);
      const parts = this.partsOf(p);
      const w = weekly(recent, verdict, { weeks, t });
      // Struggles over a longer time than the weeks shown: they need enough settled work to say.
      const hard = struggles(mine.filter((it) => Date.parse(it.mergedAt) >= t - 90 * DAY), verdict, { parts });
      const rec = this.debt?.state.projects[p.key];
      const coupled = (rec?.coupled ?? []).map((c) => ({ ...c, why: coupledWhy(c) }));
      return { key: p.key, name: p.name, shortcut: p.shortcut, merged: recent.length, weeks: w, struggles: hard, coupled, scanned: Boolean(rec?.at), says: trendSays({ weeks: w, struggles: hard, coupled }), watchDays: s.watchDays };
    });
    return { weeks, projects: out.filter((p) => p.merged || p.coupled.length || p.struggles.length).sort((a, b) => b.merged - a.merged || a.name.localeCompare(b.name)) };
  }
}
