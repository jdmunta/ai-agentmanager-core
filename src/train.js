// Landing train: pull requests you put on it are merged one after another, per repository, with
// nobody waiting on each. With many agents finishing at once, merging one by hand puts the others
// behind their base; each is then brought up to date, waits for its checks, and is merged, and
// the next falls behind again. The train does that for you, one at a time per repository, so CI
// runs once for each on the code it will merge onto:
//   ready             - merged (Land's merge method; your policies and branch protection apply)
//   behind its base   - brought up to date (merged in and pushed when the agent is idle, else the
//                       agent is asked), then its checks are waited for
//   checks running    - waited for
//   needs a fix       - failing checks, requested changes or a conflict go to its agent (Landing);
//                       it is passed over meanwhile, and goes again once the agent pushed. After 3
//                       goes back to the agent, or one GitHub refuses (a review required, a rule),
//                       it waits for you
//   waiting on review - passed over until it is ready
// Putting a pull request on the train is your approval to merge it as it is then; an agent cannot
// put one on. Changed by its agent after that (a fix, or brought up to date by the agent), it waits
// for you to look at what changed and say Again ("reapprove", on by default). Nothing merges with a
// check not passing that GitHub would let through (UNSTABLE): that one is yours to merge.
import { landState, unstable } from './tracker.js';
import { repoOf } from './landing.js';
import { ghWaitUntil, failedAs } from './health.js';
import { held } from './hold.js';

const TICK_MS = 30_000;
// How often the front pull request of each repository is asked of GitHub while it is waited for.
const ASK_MS = 60_000;
const MAX_TRIES = 3;
// Not brought up to date by then (its agent was asked and didn't): it waits for you.
const UPDATE_WAIT_MS = 30 * 60_000;
// Merged ones stay shown this long.
const SHOW_DONE_MS = 6 * 3600e3;
const err = (status, message) => Object.assign(new Error(message), { status });

export const CAR_LABEL = {
  queued: 'waiting its turn',
  updating: 'being brought up to date',
  checks: 'checks running',
  merging: 'merging',
  agent: 'with its agent',
  review: 'waiting for a review',
  held: 'needs you',
  merged: 'merged',
};

export class Train {
  constructor({ manager, store, landing, log = (m) => console.log(`[agentmgr] ${m}`) }) {
    Object.assign(this, { manager, store, landing, log });
    store.data.train ??= { cars: [] };
    this.asked = new Map(); // url -> when its pull request was last asked of GitHub
    this.listeners = new Set();
    this.kick = () => this.step().catch(failedAs('landing train'));
    manager.on('prs', this.kick);
    this.timer = setInterval(this.kick, TICK_MS);
    this.timer.unref?.();
  }

  close() {
    clearInterval(this.timer);
    this.manager.off('prs', this.kick);
  }

  get cars() {
    return this.store.data.train.cars;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  changed() {
    this.store.save();
    for (const fn of this.listeners) fn(this.view());
  }

  view(now = Date.now()) {
    return { cars: this.cars.filter((c) => c.state !== 'merged' || now - Date.parse(c.at) < SHOW_DONE_MS).map((c) => ({ ...c, label: CAR_LABEL[c.state] ?? c.state })) };
  }

  prOf(car) {
    const agent = this.store.get(car.agentId);
    return { agent, pr: agent?.prs?.[car.url] ?? Object.values(agent?.prs ?? {}).find((p) => p.url === car.url) };
  }

  /** Put an agent's open pull request on the train, at the back. */
  add(agentId, url) {
    const agent = this.manager.mustGet(agentId);
    const pr = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN' && p.source !== 'mentioned' && (!url || p.url === url));
    if (!pr) throw err(404, url ? 'That pull request is not open on this agent' : 'This agent has no open pull request');
    if (pr.isDraft) throw err(409, 'It is a draft: mark it ready for review first');
    const repo = repoOf(pr.url);
    if (!repo) throw err(400, 'Not a GitHub pull request');
    // Merged here: still open until GitHub is asked again, but not put on twice.
    const have = this.cars.find((c) => c.url === pr.url);
    // One that waited for you goes again, with its tries back.
    if (have?.state === 'held') {
      Object.assign(have, { tries: 0, updatedFrom: null, head: pr.head ?? null, approvedHead: pr.head ?? null, agentTouched: false, changedFrom: null, changedTo: null });
      this.set(have, 'queued');
      this.changed();
      this.kick();
    }
    if (have) return have;
    const car = { url: pr.url, number: pr.number ?? null, title: pr.title ?? null, agentId: agent.id, agent: agent.name, repo, addedAt: new Date().toISOString(), at: new Date().toISOString(), state: 'queued', note: null, tries: 0, head: pr.head ?? null, approvedHead: pr.head ?? null };
    this.cars.push(car);
    this.log(`train: ${pr.url} on the train for ${repo}`);
    this.changed();
    this.kick();
    return car;
  }

  /**
   * Every open pull request not needing a fix and not a draft, sure ones and higher priority
   * first, then the oldest. In one repository when `repo` is given. The ones added.
   */
  addAll({ repo = null } = {}) {
    const rows = [];
    for (const agent of this.store.list()) {
      const v = this.manager.view(agent);
      for (const pr of Object.values(agent.prs ?? {})) {
        if (pr.state !== 'OPEN' || pr.source === 'mentioned' || pr.isDraft) continue;
        if (repo && repoOf(pr.url) !== repo) continue;
        if (!['ready', 'behind', 'waiting'].includes(landState(pr))) continue;
        if (this.cars.some((c) => c.url === pr.url)) continue;
        rows.push({ agent, pr, priority: v.priority ?? 2 });
      }
    }
    rows.sort((x, y) => (landState(x.pr) === 'ready' ? 0 : 1) - (landState(y.pr) === 'ready' ? 0 : 1) || x.priority - y.priority || String(x.pr.openedAt ?? '').localeCompare(String(y.pr.openedAt ?? '')));
    return rows.map((r) => this.add(r.agent.id, r.pr.url));
  }

  remove(url) {
    const n = this.cars.length;
    this.store.data.train.cars = this.cars.filter((c) => c.url !== url);
    if (this.cars.length === n) throw err(404, 'That pull request is not on the train');
    this.changed();
    return this.view();
  }

  set(car, state, note = null) {
    if (car.state === state && car.note === note) return false;
    Object.assign(car, { state, note, at: new Date().toISOString() });
    return true;
  }

  /** One pass: in each repository, the first pull request that can go moves on a step. */
  async step() {
    if (held()) return;
    // Asked again while a pass runs: another one after it, so what changed meanwhile is seen.
    if (this.stepping) {
      this.again = true;
      return this.stepping;
    }
    this.stepping = (async () => {
      do {
        this.again = false;
        await this.pass();
      } while (this.again);
    })().finally(() => (this.stepping = null));
    return this.stepping;
  }

  async pass(now = Date.now()) {
    let changed = false;
    // Off the list: merged long ago, and pull requests gone with their agent or closed.
    for (const c of [...this.cars]) {
      const { agent, pr } = this.prOf(c);
      const gone = c.state === 'merged' ? now - Date.parse(c.at) > SHOW_DONE_MS : !agent || !pr || pr.state === 'CLOSED';
      if (gone) {
        this.store.data.train.cars = this.cars.filter((x) => x !== c);
        changed = true;
      }
    }
    for (const repo of new Set(this.cars.map((c) => c.repo))) if (await this.stepRepo(repo, now)) changed = true;
    if (changed) this.changed();
  }

  async stepRepo(repo, now) {
    let changed = false;
    for (const car of this.cars.filter((c) => c.repo === repo)) {
      if (car.state === 'merged' || car.state === 'held') continue;
      const { pr } = this.prOf(car);
      const land = landState(pr);
      if (land === 'merged') {
        changed = this.set(car, 'merged', null) || changed;
        continue;
      }
      // Back from its agent once it pushed.
      if (car.state === 'agent') {
        if (pr.head === car.head) continue;
        if (land === 'fix') {
          changed = this.toAgent(car, pr) || changed;
          continue;
        }
        car.head = pr.head;
        changed = this.set(car, 'queued') || changed;
      }
      // Changed by its agent since you put it on: yours to look at again.
      if (this.reapprove && car.agentTouched && pr.head && car.approvedHead && pr.head !== car.approvedHead) {
        Object.assign(car, { changedFrom: car.approvedHead, changedTo: pr.head });
        changed = this.set(car, 'held', 'Its agent changed it after you put it on the train: look at what changed, then Again') || changed;
        continue;
      }
      if (land === 'draft') {
        changed = this.set(car, 'held', 'It was turned back into a draft') || changed;
        continue;
      }
      if (land === 'waiting' && pr.checks?.state !== 'running') {
        // Nothing running: a review or a rule it waits for. Passed over until that changes.
        changed = this.set(car, 'review', pr.review === 'REVIEW_REQUIRED' ? 'A review is required' : 'Waiting for GitHub to allow it') || changed;
        await this.ask(car, now, 5 * ASK_MS);
        continue;
      }
      // A part of a stack waits for the part below it to merge (stack.js).
      const may = this.manager.stacks?.mayMerge(this.manager.get(car.agentId), car.url);
      if (may && !may.ok) {
        changed = this.set(car, 'review', may.why) || changed;
        continue;
      }
      // The front of this repository's train; the next one when it went back to its agent.
      changed = (await this.front(car, pr, land, now)) || changed;
      if (car.state !== 'agent' && car.state !== 'held') return changed;
    }
    return changed;
  }

  /** Ask GitHub about a pull request the train waits on, now and then. */
  async ask(car, now, every = ASK_MS) {
    if (ghWaitUntil(now) || now - (this.asked.get(car.url) ?? 0) < every) return;
    this.asked.set(car.url, now);
    await this.manager.refresh(car.agentId, { withPrs: true }).catch(() => {});
  }

  get reapprove() {
    return this.landing.settings?.reapprove !== false;
  }

  async front(car, pr, land, now) {
    // Not every check passed though GitHub would merge it: waited for (one may still run), then yours.
    if (land === 'ready' && unstable(pr)) {
      car.unstableSince ??= now;
      if (now - car.unstableSince > UPDATE_WAIT_MS) return this.set(car, 'held', 'GitHub would merge it, but not every check passed for 30 minutes: yours to merge');
      await this.ask(car, now);
      return this.set(car, 'checks', 'GitHub would merge it, but not every check passed yet');
    }
    car.unstableSince = null;
    if (land === 'ready') {
      this.set(car, 'merging');
      try {
        await this.landing.merge(car.agentId, { url: car.url });
        this.set(car, 'merged');
        this.log(`train: merged ${car.url}`);
        // The next one may be behind now: ask GitHub about it at once.
        for (const c of this.cars) if (c.repo === car.repo) this.asked.delete(c.url);
      } catch (e) {
        this.set(car, 'held', `GitHub refused the merge: ${e.message}`);
        this.log(`train: couldn't merge ${car.url}: ${e.message}`);
      }
      return true;
    }
    if (land === 'fix') return this.toAgent(car, pr);
    if (land === 'behind') {
      // Brought up to date once per head; then its new head's checks are waited for.
      if (car.updatedFrom === pr.head) {
        if (now - Date.parse(car.at) > UPDATE_WAIT_MS) return this.set(car, 'held', 'Not brought up to date within 30 minutes');
        await this.ask(car, now);
        return this.set(car, 'updating', car.note);
      }
      car.updatedFrom = pr.head;
      try {
        const r = await this.landing.updateBranch(car.agentId, { url: car.url });
        if (r.conflict) return this.toAgent(car, pr, `Conflicts with ${r.target}`);
        if (r.asked) car.agentTouched = true;
        this.set(car, 'updating', r.asked ? `Its agent was asked to bring it up to date (${r.why})` : `${r.merged ?? 0} commit${r.merged === 1 ? '' : 's'} from ${r.target} merged in`);
      } catch (e) {
        this.set(car, 'held', `Couldn't bring it up to date: ${e.message}`);
      }
      return true;
    }
    // Checks running on it.
    await this.ask(car, now);
    return this.set(car, 'checks', null);
  }

  /** Its agent is told what to fix (Landing does for checks and reviews); passed over until it pushes. */
  toAgent(car, pr, why = null) {
    car.tries += 1;
    car.head = pr.head;
    car.agentTouched = true;
    if (car.tries > MAX_TRIES) return this.set(car, 'held', `Sent back to its agent ${MAX_TRIES} times`);
    const reason = why ?? (pr.checks?.state === 'failed' ? `Failing checks: ${(pr.checks.failed ?? []).join(', ') || 'some'}` : pr.review === 'CHANGES_REQUESTED' ? 'Changes requested' : 'Conflicts with its base');
    // Conflicts aren't sent by Landing by itself: ask here.
    if (!why && (pr.mergeable === 'CONFLICTING' || pr.mergeState === 'DIRTY')) {
      try {
        this.landing.fix(car.agentId, { url: car.url });
      } catch {}
    }
    this.log(`train: ${car.url} back to its agent: ${reason}`);
    return this.set(car, 'agent', reason);
  }
}
