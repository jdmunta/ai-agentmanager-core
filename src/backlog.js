// The backlog: work orders that agents pick up automatically, one item per
// agent, up to a parallel limit per project, until each item is complete.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { parsePriority, projectOf } from './manager.js';
import { AUTOPILOT_LEVELS } from './autopilot.js';
import { dispatchPrompt, hash } from './judge.js';
import { failedAs } from './health.js';
import { engineOf } from './engines/index.js';
import { held } from './hold.js';
import { readAttach } from './attach.js';
import { cleanLanguage } from './intentspec.js';
import { cleanLenses } from './lenses.js';
import { parseTime } from './memo.js';

const now = () => new Date().toISOString();
const err = (status, message) => Object.assign(new Error(message), { status });

// queued → active → review → done; blocked / cancelled on the side.
const OPEN = new Set(['queued', 'active', 'review', 'blocked']);

export class Backlog extends EventEmitter {
  constructor({ manager, store, config }) {
    super();
    this.manager = manager;
    this.store = store;
    this.config = config;
    store.data.backlog ??= { items: {}, limits: {}, autoRun: true };
    this.data = store.data.backlog;
    this.data.autopilot ??= {};
    this.data.targets ??= {};
    this.dispatching = false;
    this.plan = null; // the AI judge's dispatch plan: { hash, data, pending }

    manager.on('change', (agent) => this.onAgent(agent));
    manager.on('removed', (id) => this.onAgentRemoved(id));
    this.timer = setInterval(() => this.dispatch().catch(failedAs('starting backlog items')), 2000);
    this.timer.unref();
  }

  // ------------------------------------------------------------ queries

  defaultLimit() {
    return this.config.backlogParallel ?? 2;
  }

  limitFor(projectKey) {
    return this.data.limits[projectKey] ?? this.defaultLimit();
  }

  /** Autopilot for a project's items (see autopilot.js): "off", "pr" or "merge". */
  autopilotFor(projectKey) {
    const level = this.data.autopilot[projectKey] ?? this.config.autopilot?.level;
    return AUTOPILOT_LEVELS.includes(level) ? level : 'off';
  }

  /**
   * Autopilot for one item: its own autonomy level when that says "pr" or "merge" (autonomy.js),
   * else its project's.
   */
  levelFor(it) {
    return ['pr', 'merge'].includes(it?.autonomy) ? it.autonomy : this.autopilotFor(it?.projectKey);
  }

  /** The score autopilot ships at (50-100), or null: whenever the scorecard says ready. */
  targetFor(projectKey) {
    const n = Number(this.data.targets[projectKey] ?? this.config.autopilot?.target);
    return n >= 50 && n <= 100 ? n : null;
  }

  items() {
    return Object.values(this.data.items).sort(
      (a, b) => a.priority - b.priority || a.order - b.order || a.createdAt.localeCompare(b.createdAt),
    );
  }

  view() {
    const items = this.items().map((it) => {
      const agent = it.agentId ? this.store.get(it.agentId) : null;
      return {
        ...it,
        agent: agent
          ? {
              id: agent.id,
              name: agent.name,
              status: agent.status,
              briefStatus: agent.brief?.status ?? null,
              attention: this.manager.view(agent).runtime.attention,
            }
          : null,
      };
    });
    const projects = {};
    for (const it of items) {
      const shortcut = Object.values(this.store.data.projects ?? {}).find((x) => x.key === it.projectKey)?.shortcut ?? null;
      const p = (projects[it.projectKey] ??= { key: it.projectKey, name: it.projectName, shortcut, limit: this.limitFor(it.projectKey), autopilot: this.autopilotFor(it.projectKey), target: this.targetFor(it.projectKey), counts: {} });
      p.counts[it.status] = (p.counts[it.status] ?? 0) + 1;
    }
    return {
      autoRun: this.data.autoRun,
      defaultLimit: this.defaultLimit(),
      maxActive: this.config.backlogMaxActive ?? 4,
      projects: Object.values(projects),
      items,
    };
  }

  changed() {
    this.store.save();
    this.emit('change', this.view());
  }

  get(id) {
    const it = this.data.items[id];
    if (!it) throw err(404, `No backlog item "${id}"`);
    return it;
  }

  // ------------------------------------------------------------ editing

  /** Queue one item per title. Options are what an agent would take (repo, dir, base, project, ...). */
  add(titles, { repo, dir, base, project, worktree, permissionMode, model, plan, planReview, acceptance, memoFirst, prototype, behaviors, firstUse, autonomy, designDoc, demoPage, benchmarks, engine, attachments, isolation, owner, skills, mcp, snippets, lenses, outcome, name, language, personMerges, priority = 2 } = {}) {
    const list = titles.map((t) => String(t ?? '').trim()).filter(Boolean);
    if (!list.length) throw err(400, 'At least one item is required');
    const pr = parsePriority(priority);
    language = cleanLanguage(language);
    // Skills and MCP servers for its agent (attach.js): checked now, read again when it starts.
    if (skills || mcp) readAttach({ skills, mcp }, engineOf(engine || this.config.engine || 'claude').id);
    // Snippets and ways of thinking ticked for it ([]: none; not given: the defaults when it starts). Checked now.
    const picked = snippets == null || !this.manager.snippets ? null : this.manager.snippets.pick(null, snippets).list.map((s) => s.id);
    const lensKeys = lenses == null ? null : cleanLenses(lenses);
    // A project shortcut fills in the repo / folder / base branch.
    const entry = project ? this.manager.resolveProject(project) : null;
    if (entry) {
      if (!repo && !dir) {
        repo = entry.repo ?? undefined;
        dir = entry.dir ?? undefined;
      }
      base ??= entry.base ?? undefined;
      project = entry.key.startsWith('custom:') ? entry.name : undefined;
    }
    const p = projectOf({ project: project?.trim() || null, repo: repo?.trim() || null, requestedDir: dir?.trim() || null });
    const order = Math.max(0, ...Object.values(this.data.items).map((i) => i.order ?? 0)) + 1;
    const added = list.map((title, i) => {
      const it = {
        id: crypto.randomBytes(3).toString('hex'),
        title,
        projectKey: p.key,
        projectName: p.name,
        project: project?.trim() || null,
        repo: repo?.trim() || null,
        dir: dir?.trim() || null,
        base: base?.trim() || null,
        // Parallel agents on one folder must not trample each other.
        worktree: worktree ?? true,
        permissionMode: permissionMode || null,
        model: model || null,
        engine: engine || null,
        // Staged uploads; each item's agent gets its own copies when it starts.
        attachments: Array.isArray(attachments) && attachments.length ? attachments.slice(0, 20).map(String) : undefined,
        // "container", "" (on this computer), or undefined (the default when it starts).
        isolation: isolation === undefined ? undefined : isolation || '',
        plan: Boolean(plan),
        planReview: planReview ?? null,
        acceptance: acceptance ?? null,
        // A memo to agree on first, and a prototype's time (memo.js).
        ...(memoFirst || prototype ? { memoFirst: Boolean(memoFirst), prototype: prototype ? parseTime(prototype) : null } : {}),
        ...(behaviors ? { behaviors: true } : {}), // how its product should behave (behavior.js)
        ...(firstUse ? { firstUse: true } : {}), // tried as a new user when done (firstuse.js)
        // How far its agent goes without you (autonomy.js): null = the default.
        autonomy: autonomy || null,
        designDoc: designDoc ?? null,
        demoPage: demoPage ?? null,
        benchmarks: benchmarks ?? null,
        // Started, landed and accepted by what made it (a big task, bigtasks.js), not by the queue or autopilot.
        owner: owner || null,
        // Its agent's name, when what made it gives one (a big task's task id).
        name: name || undefined,
        skills: skills || null,
        mcp: mcp || null,
        snippets: picked,
        lenses: lensKeys,
        outcome: outcome ?? null,
        // The language asked for (intentspec.js); null: a new project's default.
        language,
        // Its pull request is merged only by a person, whatever the project's level (adapt.js).
        personMerges: personMerges === true || undefined,
        priority: pr,
        order: order + i,
        status: 'queued',
        agentId: null,
        notes: '',
        createdAt: now(),
        startedAt: null,
        reviewAt: null,
        doneAt: null,
      };
      this.data.items[it.id] = it;
      return it;
    });
    this.changed();
    this.dispatch().catch(() => {});
    return added;
  }

  update(id, fields) {
    const it = this.get(id);
    if ('title' in fields && it.status === 'queued') it.title = String(fields.title).trim() || it.title;
    if ('priority' in fields) {
      it.priority = parsePriority(fields.priority, it.priority);
      if (it.agentId && this.store.get(it.agentId)) this.manager.update(it.agentId, { priority: it.priority });
    }
    if ('notes' in fields) it.notes = String(fields.notes ?? '');
    // Held back until a day (YYYY-MM-DD): cut from a date at risk, picked up again after it.
    if ('heldUntil' in fields) it.heldUntil = /^\d{4}-\d{2}-\d{2}$/.test(String(fields.heldUntil ?? '')) ? fields.heldUntil : null;
    this.changed();
    return it;
  }

  /** Reorder within the queue: "up", "down", "top" or "bottom" among items of the same priority. */
  move(id, where) {
    const it = this.get(id);
    const peers = this.items().filter((x) => x.priority === it.priority && x.status === 'queued');
    const i = peers.findIndex((x) => x.id === id);
    if (i < 0) throw err(409, 'Only queued items can be reordered');
    const j = { up: i - 1, down: i + 1, top: 0, bottom: peers.length - 1 }[where];
    if (j === undefined) throw err(400, 'where must be up, down, top or bottom');
    const target = Math.max(0, Math.min(peers.length - 1, j));
    peers.splice(target, 0, ...peers.splice(i, 1));
    const base = Math.min(...peers.map((x) => x.order));
    peers.forEach((x, k) => (x.order = base + k));
    this.changed();
    return it;
  }

  /** Put the queued items named in this order (each keeps its priority, which still comes first). */
  reorder(ids) {
    const queued = this.items().filter((x) => x.status === 'queued');
    const rank = new Map(ids.map((id, i) => [id, i]));
    const slots = queued.map((x) => x.order).sort((x, y) => x - y);
    [...queued].sort((x, y) => (rank.get(x.id) ?? 1e6) - (rank.get(y.id) ?? 1e6) || x.order - y.order).forEach((x, i) => (x.order = slots[i]));
    this.changed();
    return this.items();
  }

  remove(id) {
    const it = this.get(id);
    if (it.status === 'active') throw err(409, 'Cancel the item first (its agent is working on it)');
    delete this.data.items[id];
    this.changed();
    return { id };
  }

  settings({ autoRun, limits, project, limit, autopilot, target } = {}) {
    if (typeof autoRun === 'boolean') this.data.autoRun = autoRun;
    if (limits && typeof limits === 'object') Object.assign(this.data.limits, limits);
    const key =
      project === undefined
        ? null
        : this.manager.resolveProject(project)?.key ?? this.items().find((x) => x.projectKey === project || x.projectName === project)?.projectKey ?? project;
    if (key && autopilot !== undefined) {
      if (!AUTOPILOT_LEVELS.includes(autopilot)) throw err(400, `autopilot must be one of ${AUTOPILOT_LEVELS.join(', ')}`);
      this.data.autopilot[key] = autopilot;
    }
    if (key && target !== undefined) {
      const n = target === null || target === '' || target === 'none' ? 0 : Number(target);
      if (!(n === 0 || (n >= 50 && n <= 100))) throw err(400, 'target must be 50-100, or none');
      this.data.targets[key] = n; // 0: none, even with a default in config.json
    }
    if (key && limit !== undefined) {
      const n = Number(limit);
      if (!(n >= 0 && n <= 20)) throw err(400, 'limit must be 0-20');
      this.data.limits[key] = n;
    }
    this.changed();
    this.dispatch().catch(() => {});
    return this.view();
  }

  // ------------------------------------------------------------ lifecycle

  /** Start an item now, even if its project is at its limit or the backlog is paused. */
  start(id) {
    const it = this.get(id);
    if (it.status !== 'queued' && it.status !== 'blocked') throw err(409, `Item is ${it.status}`);
    if (it.status === 'blocked' && it.agentId && this.store.get(it.agentId)) {
      this.manager.start(it.agentId); // retries a failed setup
      Object.assign(it, { status: 'active', activeSince: now() });
      this.changed();
      return it;
    }
    return this.launch(it);
  }

  launch(it) {
    const opts = {
      intent: it.title,
      repo: it.repo,
      dir: it.dir,
      base: it.base,
      worktree: it.worktree,
      project: it.project,
      permissionMode: it.permissionMode,
      model: it.model,
      engine: it.engine ?? undefined,
      attachments: it.attachments,
      isolation: it.isolation,
      plan: it.plan,
      planReview: it.planReview ?? undefined,
      acceptance: it.acceptance ?? undefined,
      memoFirst: it.memoFirst || undefined,
      prototype: it.prototype ?? undefined,
      behaviors: it.behaviors || undefined,
      firstUse: it.firstUse || undefined,
      autonomy: it.autonomy ?? undefined,
      designDoc: it.designDoc ?? undefined,
      demoPage: it.demoPage ?? undefined,
      benchmarks: it.benchmarks ?? undefined,
      skills: it.skills ?? undefined,
      mcp: it.mcp ?? undefined,
      // Their text as it is now; one deleted while the item waited is left out, not a reason to hold the queue.
      snippets: it.snippets?.filter((id) => this.manager.snippets?.find(id)),
      lenses: it.lenses ?? undefined,
      outcome: it.outcome ?? undefined,
      language: it.language ?? undefined,
      personMerges: it.personMerges,
      priority: it.priority,
      name: it.name || undefined,
    };
    let agent;
    try {
      agent = this.manager.create(opts);
    } catch (e) {
      // Its engine is held for new work at a usage limit: on another one that isn't, when Usage says so.
      const from = opts.engine ?? this.config.engine ?? 'claude';
      const to = e.status === 403 && /held for new work/.test(e.message) ? this.spillTo?.(from) : null;
      if (!to) throw e;
      const modes = engineOf(to).permissionModes;
      agent = this.manager.create({ ...opts, engine: to, model: undefined, permissionMode: modes.includes(opts.permissionMode) ? opts.permissionMode : undefined });
      it.spilled = { from, to, at: now() };
    }
    Object.assign(it, { status: 'active', agentId: agent.id, startedAt: now(), activeSince: now() });
    this.store.patch(agent.id, { backlogItem: it.id });
    this.changed();
    return it;
  }

  /** Accept the agent's work: the item is done. */
  accept(id) {
    const it = this.get(id);
    if (!['review', 'active', 'blocked'].includes(it.status)) throw err(409, `Item is ${it.status}`);
    Object.assign(it, { status: 'done', doneAt: now() });
    this.changed();
    return it;
  }

  /** Send it back: the same agent session continues, with the reviewer's note. */
  reopen(id, { note } = {}) {
    const it = this.get(id);
    if (!['review', 'done', 'blocked'].includes(it.status)) throw err(409, `Item is ${it.status}`);
    if (!it.agentId || !this.store.get(it.agentId)) {
      Object.assign(it, { status: 'queued', agentId: null, reviewAt: null, doneAt: null });
      this.changed();
      return it;
    }
    it.reopened = (it.reopened ?? 0) + 1;
    // Only a brief update after this point counts as "done" again.
    Object.assign(it, { status: 'active', reviewAt: null, doneAt: null, activeSince: now() });
    this.changed();
    const agentId = it.agentId;
    const message = `Reopened from review${note ? `: ${note}` : '.'} Please continue until the task is complete, and set the brief's Status back to done when it is.`;
    // Resume if closed, then type the note into its session.
    Promise.resolve(this.manager.start(agentId))
      .then(() => new Promise((r) => setTimeout(r, 1500)))
      .then(() => {
        // Bracketed paste keeps a note of several lines one message (each line would submit).
        this.manager.write(agentId, message.includes('\n') ? `\x1b[200~${message}\x1b[201~` : message);
        setTimeout(() => this.manager.write(agentId, '\r'), 200);
      })
      .catch(() => {});
    return it;
  }

  /** Its agent goes on after a prototype (memo.js): being worked on again, so nothing ships what was shown. */
  goesOn(agentId) {
    for (const it of Object.values(this.data.items)) {
      if (it.agentId !== agentId || it.status !== 'review') continue;
      Object.assign(it, { status: 'active', reviewAt: null, activeSince: now() });
      this.changed();
    }
  }

  cancel(id) {
    const it = this.get(id);
    if (!OPEN.has(it.status)) throw err(409, `Item is ${it.status}`);
    it.status = 'cancelled';
    this.changed();
    return it;
  }

  // ------------------------------------------------------------ automation

  /** Follow the agent: its brief saying "done", or the agent ending, sends the item to review. */
  onAgent(agent) {
    const it = agent.backlogItem && this.data.items[agent.backlogItem];
    if (!it) return;
    let next = it.status;
    if (it.status === 'active') {
      if (agent.status === 'error') next = 'blocked';
      else if (agent.brief?.status === 'done' && agent.brief.updatedAt > (it.activeSince ?? '')) next = 'review';
      // The AI judge read the agent saying it finished (it may not have updated its brief).
      else if (agent.aiReview?.verdict && agent.aiReview.trigger === 'screen' && agent.aiReview.at > (it.activeSince ?? '')) next = 'review';
      else if (agent.status === 'exited' || (agent.status === 'stopped' && agent.desired === 'stopped')) next = 'review';
    } else if (it.status === 'blocked' && agent.status === 'running') {
      next = 'active';
      it.activeSince = now();
    }
    if (next !== it.status) {
      it.status = next;
      if (next === 'review') it.reviewAt = now();
      this.changed();
      if (next !== 'active') this.dispatch().catch(() => {});
    }
  }

  onAgentRemoved(id) {
    for (const it of Object.values(this.data.items)) {
      if (it.agentId === id && OPEN.has(it.status) && it.status !== 'queued') {
        it.status = 'cancelled';
        this.changed();
      }
    }
  }

  /**
   * The order to consider queued items in. Priority always wins; within a priority the AI judge
   * may move up what others depend on, hold back an item that waits for another open item or
   * would collide with work in progress, and suggest splitting one that bundles several tasks.
   * Resolves to null while the judge is thinking (dispatch tries again shortly).
   */
  planned(items) {
    const queued = items.filter((x) => x.status === 'queued' && !x.owner);
    const active = items.filter((x) => x.status === 'active');
    const judge = this.manager.judge;
    if (!judge?.enabled || !queued.length || (queued.length < 2 && !active.length)) return items;
    const h = hash(JSON.stringify([queued.map((x) => [x.id, x.title, x.priority]), active.map((x) => x.id)]));
    if (this.plan?.hash !== h) {
      this.plan = { hash: h, data: null, pending: true };
      const changes = (x) => (x.agentId && this.manager.changeSets.get(x.agentId)) || null;
      const prompt = dispatchPrompt(
        queued.map((x) => ({ id: x.id, title: x.title, priority: x.priority, project: x.projectName })),
        active.map((x) => ({ id: x.id, title: x.title, project: x.projectName, changes: changes(x) })),
        judge.examples('dispatch'),
      );
      judge.ask(`dispatch:${h}`, null, prompt, (d) => Array.isArray(d.order)).then((data) => {
        if (this.plan?.hash !== h) return;
        this.plan = { hash: h, data, pending: false };
        this.applyPlan(data);
        this.dispatch().catch(() => {});
      });
    }
    if (this.plan.pending) return null;
    const d = this.plan.data;
    if (!d) return items;
    const rank = new Map(d.order.map((id, i) => [id, i]));
    const r = (x) => rank.get(x.id) ?? Infinity;
    const held = new Set((d.hold ?? []).filter((x) => this.data.items[x.after] && OPEN.has(this.data.items[x.after].status) && x.after !== x.id).map((x) => x.id));
    return [...items].filter((x) => !held.has(x.id)).sort((a, b) => a.priority - b.priority || r(a) - r(b) || a.order - b.order);
  }

  /** Keep the judge's holds and split suggestions on the items, for the backlog view. */
  applyPlan(d) {
    let changed = false;
    for (const it of Object.values(this.data.items)) {
      const hold = d && it.status === 'queued' ? (d.hold ?? []).find((x) => x.id === it.id && this.data.items[x.after] && x.after !== it.id) : null;
      const split = d && it.status === 'queued' ? (d.split ?? []).find((x) => x.id === it.id && Array.isArray(x.parts) && x.parts.length > 1) : null;
      const next = {
        aiHold: hold ? { after: hold.after, afterTitle: this.data.items[hold.after].title, reason: String(hold.reason ?? '') } : null,
        aiSplit: split && !it.splitDismissed ? { reason: String(split.reason ?? ''), parts: split.parts.map(String).slice(0, 8) } : null,
      };
      if (JSON.stringify([it.aiHold ?? null, it.aiSplit ?? null]) !== JSON.stringify([next.aiHold, next.aiSplit])) {
        Object.assign(it, next);
        changed = true;
      }
    }
    if (changed) this.changed();
  }

  /** Replace a queued item with several, as the judge suggested (or as edited). */
  split(id, parts) {
    const it = this.get(id);
    if (it.status !== 'queued') throw err(409, 'Only queued items can be split');
    const titles = (Array.isArray(parts) ? parts : it.aiSplit?.parts ?? []).map((t) => String(t).trim()).filter(Boolean);
    if (titles.length < 2) throw err(400, 'Give at least two parts');
    const { repo, dir, base, project, worktree, permissionMode, model, plan, planReview, acceptance, memoFirst, prototype, behaviors, firstUse, autonomy, designDoc, demoPage, benchmarks, engine, skills, mcp, snippets, lenses, outcome, language, personMerges, priority } = it;
    const kept = snippets?.filter((s) => this.manager.snippets?.find(s));
    const added = this.add(titles, { repo, dir, base, project, worktree, permissionMode, model, plan, planReview, acceptance, memoFirst, prototype, behaviors, firstUse, autonomy, designDoc, demoPage, benchmarks, engine, skills: skills ?? undefined, mcp: mcp ?? undefined, snippets: kept, lenses, outcome, language, personMerges, priority });
    this.manager.judge?.feedback('dispatch', { summary: `split "${it.title}"`, verdict: it.aiSplit ? 'split suggested' : 'not suggested', outcome: 'split it' });
    delete this.data.items[id];
    this.changed();
    return added;
  }

  /** Keep an item whole although the judge suggested splitting it. */
  keepWhole(id) {
    const it = this.get(id);
    if (it.aiSplit) this.manager.judge?.feedback('dispatch', { summary: `split "${it.title}" into ${it.aiSplit.parts.length}`, verdict: 'split suggested', outcome: 'kept it whole' });
    Object.assign(it, { aiSplit: null, splitDismissed: true });
    this.changed();
    return it;
  }

  /** Start queued items wherever a project has a free slot (and the global cap allows). */
  async dispatch() {
    if (!this.data.autoRun || this.dispatching || this.manager.closing || held()) return [];
    this.dispatching = true;
    try {
      const started = [];
      const all = this.items();
      let active = all.filter((x) => x.status === 'active').length;
      const max = this.config.backlogMaxActive ?? 4;
      // Nothing can start: don't spend a judge call on the order.
      if (active >= max || !all.some((x) => x.status === 'queued' && !x.owner && all.filter((y) => y.projectKey === x.projectKey && y.status === 'active').length < this.limitFor(x.projectKey))) return [];
      const items = this.planned(all);
      if (!items) return [];
      for (const it of items) {
        if (active >= max) break;
        if (it.status !== 'queued' || it.owner) continue;
        if (it.heldUntil && it.heldUntil > new Date().toISOString().slice(0, 10)) continue;
        const busy = items.filter((x) => x.projectKey === it.projectKey && x.status === 'active').length;
        if (busy >= this.limitFor(it.projectKey)) continue;
        this.launch(it);
        started.push(it.id);
        active++;
      }
      return started;
    } finally {
      this.dispatching = false;
    }
  }
}
