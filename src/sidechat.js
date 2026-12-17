// Ask on the side: a quick conversation about an agent with an AI buddy, while the agent keeps
// working. The buddy is a separate one-shot call, not the agent: it is given what the agent is
// doing (its request, state, conversation so far, changes, brief, spec and plan) and may read the
// repository, but changes nothing and never types into the agent's session. When the talk
// changes what the agent should do (a decision, a correction, a constraint), the buddy says so
// and drafts a short message; the person reads it, edits it if they like, and Send to agent
// queues it for the session (the same queue as Message: typed in when the agent is idle).
// One thread per agent, kept in the state file (the last 40 turns).
//
// Design discussion is the same thread in design mode: the buddy proposes two or three options
// (how each works, trade-offs, risks, effort), its recommendation and the questions that decide
// it; each reply revises them. Settle on this writes the agreed design as the agent's DESIGN.md
// (the design doc the Designs list and the decision log read), and Build it tells the agent to
// build that design. Nothing is built before then: an agent made to discuss first isn't started.
import fs from 'node:fs';
import path from 'node:path';
import { findingsMessage, sessionScanMessage } from './aikido.js';
import { suggestionsMessage } from './modeladvice.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const MAX_TURNS = 40;
const MAX_TEXT = 4000;
const now = () => new Date().toISOString();

/** The buddy's prompt: the agent's context, the thread so far, and the new question. */
export function sidePrompt(ctx, thread, question) {
  const turns = thread
    .filter((t) => t.role === 'you' || t.role === 'buddy')
    .slice(-12)
    .map((t) => `${t.role === 'you' ? 'Person' : 'You'}: ${t.text}`)
    .join('\n\n');
  return [
    "You are the person's AI buddy for a side conversation about an AI coding agent that is working right now. You are not that agent and you cannot change its work; the agent keeps going while you talk.",
    'Answer the question plainly and briefly (a few sentences, or a short list), from the context below and by reading the repository when it helps. Say when something is not known from what you can see. Do not edit files or run commands that change anything.',
    'If what is said here should change what the agent does (a decision, a correction, a constraint, a better approach the person agrees with, something it missed), also draft the message for it: one short paragraph in the first person as the person, saying what to do and why, that the agent can act on without seeing this conversation. Otherwise leave it empty.',
    `<agent>\nRequest: ${ctx.intent ?? ''}\n${ctx.status ?? ''}\n</agent>`,
    ctx.briefMarkdown ? `<brief_spec_plan>\n${String(ctx.briefMarkdown).slice(0, 12000)}\n</brief_spec_plan>` : '',
    ctx.repo ? `<changes>\n${String(ctx.repo).slice(0, 6000)}\n</changes>` : '',
    ctx.digest ? `<conversation_so_far>\n${String(ctx.digest).slice(-12000)}\n</conversation_so_far>` : '',
    turns ? `<side_conversation>\n${turns}\n</side_conversation>` : '',
    `<question>\n${question}\n</question>`,
    'Reply with JSON only: {"answer": "<your answer, Markdown allowed>", "handoff": "<the message for the agent, or empty>"}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The prompt that turns a whole thread into one message for the agent. */
export function handoffPrompt(ctx, thread) {
  return [
    "Turn this side conversation about an AI coding agent's work into one short message for the agent: what to do differently or keep in mind, and why, in the first person as the person. The agent has not seen the conversation, so the message must stand on its own. Only what was agreed or decided; nothing else. If nothing in it should change what the agent does, give an empty message.",
    `<agent>\nRequest: ${ctx.intent ?? ''}\n</agent>`,
    `<side_conversation>\n${thread.map((t) => `${t.role === 'you' ? 'Person' : t.role === 'buddy' ? 'Buddy' : 'Sent to the agent'}: ${t.text}`).join('\n\n')}\n</side_conversation>`,
    'Reply with JSON only: {"message": "<the message, or empty>"}',
  ].join('\n\n');
}

/** The buddy's prompt in design mode: options to choose from, revised with each reply. */
export function designPrompt(ctx, thread, text) {
  const turns = thread
    .filter((t) => t.role === 'you' || t.role === 'buddy')
    .slice(-12)
    .map((t) => `${t.role === 'you' ? 'Person' : 'You'}: ${t.text}`)
    .join('\n\n');
  return [
    "You are the person's design partner for a piece of software work, before any code is written. Think it through with them: read the repository to ground your proposals in the code as it is.",
    turns
      ? 'Revise the options in light of what the person just said: keep what still stands (same names), change or drop what they ruled out, add what they asked for, and answer them directly. Converge: once a choice is clear, say so.'
      : 'Propose two or three genuinely different options (not variations of one), each with how it works, its trade-offs, its risks and a rough effort; then which you recommend and why, and the questions whose answers would change the choice.',
    'Be concrete (files, components, data), brief, and honest about what you do not know. Do not edit files or run commands that change anything.',
    `<work>\nRequest: ${ctx.intent ?? ''}\n${ctx.status ?? ''}\n</work>`,
    ctx.briefMarkdown ? `<brief_spec_plan>\n${String(ctx.briefMarkdown).slice(0, 12000)}\n</brief_spec_plan>` : '',
    ctx.repo ? `<changes>\n${String(ctx.repo).slice(0, 4000)}\n</changes>` : '',
    turns ? `<discussion_so_far>\n${turns}\n</discussion_so_far>` : '',
    `<person>\n${text}\n</person>`,
    'Reply with JSON only: {"reply": "<your answer to the person, a few sentences>", "options": [{"name": "<short name>", "how": "<how it works>", "tradeoffs": ["..."], "risks": ["..."], "effort": "<small, medium or large, and why>"}], "recommendation": "<the option you recommend and why, or empty>", "questions": ["<what would change the choice>"]}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A design reply as Markdown, for the thread. */
export function designMarkdown(d) {
  const out = [];
  if (d.reply) out.push(String(d.reply).trim());
  (d.options ?? []).forEach((o, i) => {
    out.push(`**${String.fromCharCode(65 + i)}. ${o.name}**${o.effort ? ` · effort: ${o.effort}` : ''}\n\n${o.how ?? ''}`);
    if (o.tradeoffs?.length) out.push(`Trade-offs:\n${o.tradeoffs.map((x) => `- ${x}`).join('\n')}`);
    if (o.risks?.length) out.push(`Risks:\n${o.risks.map((x) => `- ${x}`).join('\n')}`);
  });
  if (d.recommendation) out.push(`**Recommended:** ${d.recommendation}`);
  if (d.questions?.length) out.push(`**Questions that decide it:**\n${d.questions.map((x) => `- ${x}`).join('\n')}`);
  return out.join('\n\n');
}

/** The prompt that writes the settled design as the agent's DESIGN.md. */
export function settlePrompt(ctx, thread, { choice, note }) {
  return [
    'Write the design the person settled on in this discussion as a short design doc (about 300-700 words) for the AI coding agent that will build it. Only what was agreed: the chosen option as refined in the discussion; the options not taken appear only under Decisions and risks, with why. Ground it in the repository as it is.',
    choice ? `The person chose: ${choice}` : 'Take the option the discussion converged on.',
    note ? `The person adds: ${note}` : '',
    `<work>\nRequest: ${ctx.intent ?? ''}\n</work>`,
    `<discussion>\n${thread.filter((t) => t.role === 'you' || t.role === 'buddy').map((t) => `${t.role === 'you' ? 'Person' : 'Design partner'}: ${t.text}`).join('\n\n').slice(-30000)}\n</discussion>`,
    'Use exactly these sections:\n# Design: <short name>\n## Summary\nTwo or three sentences: what is built and the key decision.\n## Architecture\nOne ```mermaid flowchart of the components and how they connect, what this work adds or changes marked; then a few bullets.\n## Design\nThe components, interfaces and data that change, as short bullets.\n## Data flow\nOne ```mermaid flowchart LR or sequenceDiagram of the main path.\n## Decisions and risks\nBullets: what was chosen over what and why (from the discussion); the main risks.\n## Open questions\nWhat was left open, or "None."\nDiagrams: valid Mermaid, at most about 12 nodes, short quoted labels.',
    'Reply with JSON only: {"markdown": "<the whole design doc>"}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** What the agent is told when the person says Build it. */
export const buildMessage = (file) =>
  `The design is settled: read ${file} and build it. Follow it; if something in the code makes it wrong or impossible, stop and say what and why instead of going another way. ` +
  `It is your design doc from now on: when the work is done, bring ${file} up to date with what was actually built, as your instructions say.`;

/** One line on a scan, for the thread and the CLI. */
export function aikidoSummary(r) {
  if (r.status === 'signin') return 'Aikido needs a sign-in first: open the link, then run the scan again (or keep a personal access token in the vault as AIKIDO_API_KEY).';
  if (r.status === 'failed') return `The Aikido scan failed: ${r.note ?? 'unknown error'}`;
  if (!r.files) return r.note ?? 'No changed files to scan.';
  const n = r.issues.length;
  const by = Object.entries(r.issues.reduce((m, f) => ((m[f.severity] = (m[f.severity] ?? 0) + 1), m), {})).map(([k, v]) => `${v} ${k}`).join(', ');
  const via = r.via ? ` Scanned with the agent's own Aikido server (${r.via.name}, from ${r.via.source}).` : '';
  const partial = r.errors ? ` Not every scanner ran: ${Object.entries(r.errors).map(([k, v]) => `${k}: ${v}`).join('; ')}` : '';
  return `${n ? `${n} issue${n === 1 ? '' : 's'} (${by})` : 'No issues'} in ${r.scanned ?? r.files} changed file${(r.scanned ?? r.files) === 1 ? '' : 's'}.${via}${partial}${r.note ? ` ${r.note}.` : ''}`;
}

export class SideChat {
  /**
   * @param manager   the AgentManager (agents, their context, tell)
   * @param ask       (prompt, agent) -> reply text: the buddy's call (read-only in the agent's folder)
   * @param parse     reply text -> object (parseJsonReply)
   */
  constructor({ manager, ask, parse, designFile = null, scan = null, bin = 'agentmgr', aikidoServer = () => null, models = null, addTasks = null }) {
    Object.assign(this, { manager, ask, parse, designFile, scan, bin, aikidoServer, models, addTasks });
  }

  get threads() {
    return (this.manager.store.data.sideChats ??= {});
  }

  thread(ref) {
    const agent = this.manager.mustGet(ref);
    const t = this.threads[agent.id] ?? { turns: [] };
    return { agent: agent.id, name: agent.name, mode: t.mode ?? 'ask', settled: t.settled ?? null, turns: t.turns, busy: Boolean(this.busy?.has(agent.id)) };
  }

  add(agentId, turn) {
    const t = (this.threads[agentId] ??= { turns: [] });
    t.turns.push({ ...turn, at: now() });
    if (t.turns.length > MAX_TURNS) t.turns.splice(0, t.turns.length - MAX_TURNS);
    this.manager.store.save();
  }

  /** Ask the buddy; the agent is not disturbed. Returns the thread with the answer (and a drafted message, if any). */
  async askAbout(ref, question, { mode } = {}) {
    const agent = this.manager.mustGet(ref);
    if (mode && !['ask', 'design'].includes(mode)) throw err(400, 'mode is ask or design');
    const t = (this.threads[agent.id] ??= { turns: [] });
    if (mode) t.mode = mode;
    const design = t.mode === 'design';
    const q = String(question ?? '').trim();
    if (!q) throw err(400, 'Ask something');
    if (q.length > MAX_TEXT) throw err(400, `Keep a question under ${MAX_TEXT} characters`);
    this.busy ??= new Set();
    if (this.busy.has(agent.id)) throw err(409, 'Still answering the last question');
    this.busy.add(agent.id);
    try {
      const before = [...this.thread(agent.id).turns]; // a copy: the question is added below, and is sent on its own
      this.add(agent.id, { role: 'you', text: q });
      const ctx = await this.manager.explainContext(agent);
      let reply;
      try {
        reply = this.parse(await this.ask(design ? designPrompt(ctx, before, q) : sidePrompt(ctx, before, q), agent));
      } catch (e) {
        throw err(502, `The buddy could not answer: ${e.message}`);
      }
      if (design) {
        const options = (Array.isArray(reply?.options) ? reply.options : []).slice(0, 4).map((o) => ({
          name: String(o?.name ?? '').trim().slice(0, 120),
          how: String(o?.how ?? '').trim().slice(0, 3000),
          tradeoffs: (Array.isArray(o?.tradeoffs) ? o.tradeoffs : []).map(String).slice(0, 8),
          risks: (Array.isArray(o?.risks) ? o.risks : []).map(String).slice(0, 8),
          effort: String(o?.effort ?? '').trim().slice(0, 200),
        })).filter((o) => o.name);
        const d = { reply: String(reply?.reply ?? '').trim(), options, recommendation: String(reply?.recommendation ?? '').trim(), questions: (Array.isArray(reply?.questions) ? reply.questions : []).map(String).slice(0, 8) };
        if (!d.reply && !options.length) throw err(502, 'The design partner gave no answer; ask again');
        this.add(agent.id, { role: 'buddy', text: designMarkdown(d), design: d });
        return this.thread(agent.id);
      }
      const answer = String(reply?.answer ?? '').trim();
      if (!answer) throw err(502, 'The buddy gave no answer; ask again');
      const handoff = String(reply?.handoff ?? '').trim().slice(0, MAX_TEXT) || null;
      this.add(agent.id, { role: 'buddy', text: answer, ...(handoff ? { handoff } : {}) });
      return this.thread(agent.id);
    } finally {
      this.busy.delete(agent.id);
    }
  }

  /** A message for the agent from the whole thread (to read and edit before sending), or null. */
  async draft(ref) {
    const agent = this.manager.mustGet(ref);
    const turns = this.thread(agent.id).turns;
    if (!turns.some((t) => t.role === 'you')) throw err(400, 'Nothing asked yet');
    const ctx = await this.manager.explainContext(agent);
    const reply = this.parse(await this.ask(handoffPrompt(ctx, turns), agent));
    return { message: String(reply?.message ?? '').trim().slice(0, MAX_TEXT) || null };
  }

  /** Send a message from the side conversation to the agent's session (queued, typed in when it is idle). */
  send(ref, text) {
    const agent = this.manager.mustGet(ref);
    const t = String(text ?? '').trim();
    if (!t) throw err(400, 'The message is empty');
    if (t.length > MAX_TEXT) throw err(400, `Keep the message under ${MAX_TEXT} characters`);
    this.manager.tell(agent.id, t, { source: 'user' });
    this.add(agent.id, { role: 'sent', text: t });
    return this.thread(agent.id);
  }

  /** The options of the last design reply, for Settle on this. */
  options(ref) {
    return [...this.thread(ref).turns].reverse().find((t) => t.design)?.design.options ?? [];
  }

  /**
   * Settle on this: the agreed design written as the agent's DESIGN.md (an earlier one is kept as
   * DESIGN.prev.md). `build`: the agent is told to build it (started if it isn't running).
   */
  async settle(ref, { choice = '', note = '', build = false } = {}) {
    const agent = this.manager.mustGet(ref);
    const turns = this.thread(agent.id).turns;
    if (!turns.some((t) => t.design)) throw err(400, 'Discuss the design first: nothing has been proposed yet');
    this.busy ??= new Set();
    if (this.busy.has(agent.id)) throw err(409, 'Still answering');
    this.busy.add(agent.id);
    try {
      const ctx = await this.manager.explainContext(agent);
      let reply;
      try {
        reply = this.parse(await this.ask(settlePrompt(ctx, turns, { choice: String(choice).slice(0, 300), note: String(note).slice(0, 2000) }), agent));
      } catch (e) {
        throw err(502, `The design could not be written: ${e.message}`);
      }
      const markdown = String(reply?.markdown ?? '').trim();
      if (!/^# Design: .+/m.test(markdown) || !/^## Decisions and risks/m.test(markdown)) throw err(502, 'The design came back without its sections; nothing was written. Try again');
      const file = this.designFile(agent.id);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file)) fs.copyFileSync(file, file.replace(/\.md$/, '.prev.md'));
      fs.writeFileSync(file, `${markdown}\n`);
      const name = /^# Design: (.+)$/m.exec(markdown)[1].trim();
      this.threads[agent.id].settled = { at: now(), name, file, choice: choice || null, built: Boolean(build) };
      this.add(agent.id, { role: 'settled', text: `Settled: ${name}${choice ? ` (${choice})` : ''}. Written to DESIGN.md${build ? ', and the agent was told to build it' : ''}.` });
      if (build) this.manager.tell(agent.id, buildMessage(file), { source: 'user' });
      return { ...this.thread(agent.id), markdown };
    } finally {
      this.busy.delete(agent.id);
    }
  }

  /** Build it, later: the settled design to the agent. */
  build(ref) {
    const agent = this.manager.mustGet(ref);
    const s = this.threads[agent.id]?.settled;
    if (!s) throw err(400, 'Settle on a design first');
    this.manager.tell(agent.id, buildMessage(s.file), { source: 'user' });
    s.built = true;
    this.add(agent.id, { role: 'sent', text: buildMessage(s.file) });
    return this.thread(agent.id);
  }

  /**
   * An Aikido security scan of the agent's changed files (aikido.js).
   *   background  runs apart from the agent; returns at once, the thread shows it when done
   *   foreground  the agent runs it in its own session, fixes what it finds and scans again
   *   wait        runs now and returns the result (the CLI, and an agent scanning its own work)
   */
  async aikido(ref, { mode = 'background' } = {}) {
    const agent = this.manager.mustGet(ref);
    if (!['background', 'foreground', 'wait'].includes(mode)) throw err(400, 'mode is background, foreground or wait');
    if (!agent.workdir) throw err(409, 'The agent has no folder to scan yet');
    if (mode === 'foreground') {
      const text = sessionScanMessage(this.bin, this.aikidoServer(agent));
      this.manager.tell(agent.id, text, { source: 'user' });
      this.add(agent.id, { role: 'sent', text: `Aikido scan in its session: ${text}` });
      return this.thread(agent.id);
    }
    if (!this.scan) throw err(400, 'Aikido scans are not available here');
    this.scanning ??= new Set();
    if (this.scanning.has(agent.id)) throw err(409, 'An Aikido scan of this agent is already running');
    const id = `aikido-${Date.now().toString(36)}`;
    this.add(agent.id, { role: 'aikido', id, mode, status: 'running' });
    this.scanning.add(agent.id);
    const run = (async () => {
      let r;
      try {
        r = await this.scan(agent);
      } catch (e) {
        r = { status: 'failed', issues: [], note: e.message };
      } finally {
        this.scanning.delete(agent.id);
      }
      const turn = this.threads[agent.id]?.turns.find((x) => x.id === id);
      if (turn) {
        Object.assign(turn, { ...r, issues: r.issues.slice(0, 200), finishedAt: new Date().toISOString(), text: aikidoSummary(r) }, r.issues.length ? { handoff: findingsMessage(r) } : {});
        this.manager.store.save();
      }
      return r;
    })();
    if (mode === 'wait') return { ...(await run), thread: this.thread(agent.id) };
    run.catch(() => {});
    return this.thread(agent.id);
  }

  /**
   * Models scan of the agent's repository (modelscan.js, modeladvice.js): the models used and
   * where, their prices from the providers' pages, and what would cost less. Runs in the
   * background; `wait` returns the result (the CLI). `advise: false` only lists the models.
   */
  async modelsScan(ref, { wait = false, advise = true } = {}) {
    const agent = this.manager.mustGet(ref);
    if (!this.models) throw err(400, 'Models scans are not available here');
    if (!agent.workdir) throw err(409, 'The agent has no folder to scan yet');
    this.modelScanning ??= new Set();
    if (this.modelScanning.has(agent.id)) throw err(409, 'A models scan of this agent is already running');
    const id = `models-${Date.now().toString(36)}`;
    this.add(agent.id, { role: 'models', id, status: 'running' });
    this.modelScanning.add(agent.id);
    const run = (async () => {
      let r;
      try {
        r = await this.models(agent, { advise });
      } catch (e) {
        r = { status: 'failed', note: e.message, models: [], advice: [] };
      } finally {
        this.modelScanning.delete(agent.id);
      }
      const turn = this.threads[agent.id]?.turns.find((x) => x.id === id);
      if (turn) {
        const changes = (r.advice ?? []).filter((a) => a.verdict !== 'keep');
        const n = r.models?.length ?? 0;
        Object.assign(turn, {
          status: r.status,
          finishedAt: new Date().toISOString(),
          text: r.status === 'failed' ? `The models scan failed: ${r.note}` : `${n} model${n === 1 ? '' : 's'} found${changes.length ? `; ${changes.length} suggestion${changes.length === 1 ? '' : 's'} to cut costs` : ''}.${(r.notes ?? []).length ? ` ${r.notes.join(' ')}` : ''}`,
          report: r.markdown ?? null,
          advice: r.advice ?? [],
          models: (r.models ?? []).map((m) => ({ model: m.model, kind: m.kind, provider: m.provider, uses: m.uses, price: m.price ? { input: m.price.input, output: m.price.output, url: m.price.url } : null })),
          ...(changes.length ? { handoff: suggestionsMessage(r) } : {}),
        });
        this.manager.store.save();
      }
      return r;
    })();
    if (wait) return { ...(await run), thread: this.thread(agent.id) };
    run.catch(() => {});
    return this.thread(agent.id);
  }

  /** Suggestions of a models scan as backlog tasks for the agent's project: one each, checked before switching. */
  modelsTasks(ref, { turn, ids } = {}) {
    const agent = this.manager.mustGet(ref);
    const t = (this.threads[agent.id]?.turns ?? []).find((x) => x.role === 'models' && (turn ? x.id === turn : x.status === 'done') && x.advice);
    if (!t) throw err(404, 'No models scan with suggestions');
    const picked = t.advice.filter((a) => a.verdict !== 'keep' && (!ids?.length || ids.includes(a.id)));
    if (!picked.length) throw err(400, 'No suggestions to turn into tasks');
    if (!this.addTasks) throw err(400, 'The backlog is not available here');
    const items = this.addTasks(
      agent,
      picked.map((a) => suggestionsMessage({ advice: [a] }).replace(/^A models scan of this repository suggests these changes to cut AI costs:\n/, '')),
    );
    this.add(agent.id, { role: 'sent', text: `${items.length} task${items.length === 1 ? '' : 's'} added to the backlog from the models scan.` });
    return { ...this.thread(agent.id), added: items.length };
  }

  clear(ref) {
    const agent = this.manager.mustGet(ref);
    delete this.threads[agent.id];
    this.manager.store.save();
    return this.thread(agent.id);
  }
}
