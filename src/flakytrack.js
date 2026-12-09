// Flaky test issues: a flaky test hunt (bughunt.js) can keep a GitHub issue for each test CI shows
// flaky, by itself. A test whose first attempt failed in a GitHub Actions run that then passed on a
// later attempt gets an issue ("Flaky test: <name>", label "flaky"), with the runs it failed in.
// Seen again, the issue gets a comment with the new runs; closed, it is reopened. Quiet for long
// enough (no failure for 14 days, over at least 10 runs of its workflow: days alone say nothing
// when CI didn't run), it is closed with what was seen since. An issue you close or reopen is
// taken as you left it: one you closed is reopened only if the test fails again afterwards.
// Off unless turned on for the hunt, since it writes to GitHub; nothing is done while on hold.
// planTracking decides from what was seen; FlakyTracker.track does it through gh.

export const QUIET_DAYS = 14;
export const MIN_RUNS = 10;
const MAX_TRACKED = 200;
const MAX_RUN_IDS = 30;
const DAY = 86_400_000;
const clip = (s, n) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// A test's record, never one of Object's own (a test named "constructor").
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

export const issueTitle = (test) => `Flaky test: ${clip(test, 200)}`;

/** The runs in a sighting list, a line each: "- 2026-12-04, CI · ubuntu-latest (main, passed on attempt 2) <url>". */
const runLines = (list) => list.map((s) => `- ${String(s.at ?? '').slice(0, 10)}, ${s.where}${s.what ? ` (${s.what})` : ''}${s.url ? ` ${s.url}` : ''}`).join('\n');

export function openBody(test, sightings, { quietDays = QUIET_DAYS, minRuns = MIN_RUNS, project = null } = {}) {
  return [
    `\`${clip(test, 300)}\` failed on a first attempt in CI and passed when the run was tried again: flaky, as far as CI can tell.`,
    `**Seen failing**\n\n${runLines(sightings)}`,
    `This issue is kept by AI Agent Manager: each new failure is added here, and it is closed by itself once CI has run its workflow at least ${minRuns} times over ${quietDays} days without this test failing (and reopened if it fails again). Close or reopen it yourself and that is kept.${project ? ` To have an agent find why and fix the test: \`agentmgr flaky-tests ${project}\`.` : ''}`,
  ].join('\n\n');
}

/**
 * What to do with the flaky test issues: from what CI showed (sightings: [{ tests[], runId, at,
 * url, where, what, workflow }]) and its recent runs ([{ at, workflow }]), against what is tracked
 * ({ [test]: { url, state, runs[], firstAt, lastAt, workflow, closedAt } }). Returns
 * [{ op: 'open'|'comment'|'reopen'|'close'|'note', test, sightings?, since? }]: 'note' records runs
 * without a word to GitHub: seen before the issue was closed, or before a quiet spell.
 */
export function planTracking(tracked, sightings, runs, { now = Date.now(), quietDays = QUIET_DAYS, minRuns = MIN_RUNS } = {}) {
  const fresh = new Map();
  for (const s of sightings ?? []) {
    if (!s?.runId) continue;
    for (const test of s.tests ?? []) {
      if ((own(tracked, test)?.runs ?? []).includes(String(s.runId))) continue;
      if (!fresh.has(test)) fresh.set(test, []);
      fresh.get(test).push(s);
    }
  }
  // Quiet since: long enough, with enough runs of its workflow (days alone say nothing when CI didn't run).
  const runsSince = (last, workflow) => (runs ?? []).filter((r) => Date.parse(r.at) > last && (!workflow || r.workflow === workflow)).length;
  const quiet = (last, workflow) => now - last >= quietDays * DAY && runsSince(last, workflow) >= minRuns;
  const out = [];
  for (const [test, list] of fresh) {
    list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const rec = own(tracked, test);
    const newest = list.at(-1).at;
    // A failure from before a quiet spell (CI's history, the first time) is noted, not filed.
    if (!rec?.url) out.push({ op: quiet(Date.parse(newest), list.at(-1).workflow) ? 'note' : 'open', test, sightings: list });
    else if (rec.state === 'open') out.push({ op: 'comment', test, sightings: list });
    else if (Date.parse(newest) > Date.parse(rec.closedAt ?? 0)) out.push({ op: 'reopen', test, sightings: list.filter((s) => Date.parse(s.at) > Date.parse(rec.closedAt ?? 0)) });
    else out.push({ op: 'note', test, sightings: list });
  }
  for (const [test, rec] of Object.entries(tracked)) {
    if (fresh.has(test) || rec.state !== 'open' || !rec.url) continue;
    const last = Date.parse(rec.lastAt ?? 0);
    if (quiet(last, rec.workflow)) out.push({ op: 'close', test, since: runsSince(last, rec.workflow) });
  }
  return out;
}

/** The record kept for a test after an action, with the runs it was seen in. */
function seen(rec, list) {
  const runs = [...new Set([...(rec.runs ?? []), ...list.map((s) => String(s.runId))])].slice(-MAX_RUN_IDS);
  const at = list.map((s) => s.at).filter(Boolean).sort();
  return {
    ...rec,
    runs,
    seen: (rec.seen ?? 0) + list.length,
    firstAt: rec.firstAt ?? at[0] ?? null,
    lastAt: [rec.lastAt, at.at(-1)].filter(Boolean).sort().at(-1) ?? null,
    workflow: list.at(-1)?.workflow ?? rec.workflow ?? null,
  };
}

/**
 * Keeps one hunt's flaky test issues (h.tracked), through git: { flakes(project, { max }),
 * ciRuns(project), issue(project, op, { url, title, body }) } where op is find, create, comment,
 * close, reopen or state.
 */
export class FlakyTracker {
  constructor({ git, log = () => {}, save = () => {} }) {
    this.git = git;
    this.log = log;
    this.save = save;
  }

  /** One pass: sync with what people did on GitHub, then open, comment, reopen and close. */
  async track(h, { now = Date.now() } = {}) {
    const tracked = (h.tracked ??= {});
    const quietDays = h.quietDays ?? QUIET_DAYS;
    const opts = { quietDays, minRuns: MIN_RUNS, project: h.project };
    // An issue a person closed or reopened is taken as they left it.
    for (const [test, rec] of Object.entries(tracked).slice(0, 50)) {
      if (!rec.url) continue;
      const state = await this.git.issue(h.project, 'state', { url: rec.url }).catch(() => null);
      if (state === 'CLOSED' && rec.state === 'open') Object.assign(rec, { state: 'closed', closedAt: new Date(now).toISOString(), closedBy: 'you' });
      if (state === 'OPEN' && rec.state === 'closed') Object.assign(rec, { state: 'open', closedAt: null, closedBy: null, lastAt: new Date(now).toISOString() });
    }
    const sightings = (await this.git.flakes(h.project, { max: 20 })).filter((s) => s.tests?.length);
    const runs = await this.git.ciRuns(h.project).catch(() => []);
    const done = [];
    for (const a of planTracking(tracked, sightings, runs, { now, quietDays, minRuns: MIN_RUNS })) {
      const rec = own(tracked, a.test) ?? {};
      try {
        if (a.op === 'open') {
          const title = issueTitle(a.test);
          // One kept before (state lost, or filed by hand with this title): that one, reopened.
          const found = await this.git.issue(h.project, 'find', { title }).catch(() => null);
          if (found?.url) {
            if (found.state === 'CLOSED') await this.git.issue(h.project, 'reopen', { url: found.url, body: `Failing again:\n\n${runLines(a.sightings)}` });
            else await this.git.issue(h.project, 'comment', { url: found.url, body: `Seen failing again:\n\n${runLines(a.sightings)}` });
            tracked[a.test] = { ...seen(rec, a.sightings), test: a.test, url: found.url, state: 'open', openedAt: new Date(now).toISOString(), closedAt: null, closedBy: null };
          } else {
            const url = await this.git.issue(h.project, 'create', { title, body: openBody(a.test, a.sightings, opts) });
            tracked[a.test] = { ...seen(rec, a.sightings), test: a.test, url, state: 'open', openedAt: new Date(now).toISOString(), closedAt: null, closedBy: null };
          }
        } else if (a.op === 'comment') {
          await this.git.issue(h.project, 'comment', { url: rec.url, body: `Seen failing again:\n\n${runLines(a.sightings)}` });
          tracked[a.test] = seen(rec, a.sightings);
        } else if (a.op === 'reopen') {
          await this.git.issue(h.project, 'reopen', { url: rec.url, body: `Failing again since it was closed:\n\n${runLines(a.sightings)}` });
          tracked[a.test] = { ...seen(rec, a.sightings), state: 'open', closedAt: null, closedBy: null };
        } else if (a.op === 'note') {
          tracked[a.test] = { ...seen(rec, a.sightings), test: a.test };
        } else if (a.op === 'close') {
          await this.git.issue(h.project, 'close', { url: rec.url, body: `No failure of this test in CI for ${quietDays} days, over ${a.since} runs${rec.workflow ? ` of ${rec.workflow}` : ''}: closed. It is reopened if it fails again.` });
          tracked[a.test] = { ...rec, state: 'closed', closedAt: new Date(now).toISOString(), closedBy: 'app' };
        }
        if (a.op !== 'note') done.push({ op: a.op, test: a.test, url: tracked[a.test].url });
      } catch (e) {
        this.log(`flaky issues: ${h.name}: couldn't ${a.op} the issue for ${a.test}: ${e.message}`);
      }
    }
    // The oldest closed ones go first when there are too many.
    const keys = Object.keys(tracked);
    if (keys.length > MAX_TRACKED) {
      const drop = keys.filter((k) => tracked[k].state === 'closed').sort((a, b) => String(tracked[a].closedAt).localeCompare(String(tracked[b].closedAt))).slice(0, keys.length - MAX_TRACKED);
      for (const k of drop) delete tracked[k];
    }
    h.trackedAt = new Date(now).toISOString();
    this.save();
    return done;
  }
}

/** A hunt's tracked tests for the app and the CLI, open ones first, newest failure first. */
export function trackedView(h) {
  return Object.values(h.tracked ?? {})
    .filter((r) => r.url)
    .map((r) => ({ test: r.test, url: r.url, state: r.state, seen: r.seen ?? 0, firstAt: r.firstAt, lastAt: r.lastAt, closedAt: r.closedAt ?? null, closedBy: r.closedBy ?? null }))
    .sort((a, b) => (a.state === b.state ? String(b.lastAt).localeCompare(String(a.lastAt)) : a.state === 'open' ? -1 : 1));
}
