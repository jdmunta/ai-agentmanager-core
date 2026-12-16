// Ask on the side: a quick conversation about an agent with an AI buddy, while the agent keeps
// working. The buddy is a separate one-shot call, not the agent: it is given what the agent is
// doing (its request, state, conversation so far, changes, brief, spec and plan) and may read the
// repository, but changes nothing and never types into the agent's session. When the talk
// changes what the agent should do (a decision, a correction, a constraint), the buddy says so
// and drafts a short message; the person reads it, edits it if they like, and Send to agent
// queues it for the session (the same queue as Message: typed in when the agent is idle).
// One thread per agent, kept in the state file (the last 40 turns).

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

export class SideChat {
  /**
   * @param manager   the AgentManager (agents, their context, tell)
   * @param ask       (prompt, agent) -> reply text: the buddy's call (read-only in the agent's folder)
   * @param parse     reply text -> object (parseJsonReply)
   */
  constructor({ manager, ask, parse }) {
    Object.assign(this, { manager, ask, parse });
  }

  get threads() {
    return (this.manager.store.data.sideChats ??= {});
  }

  thread(ref) {
    const agent = this.manager.mustGet(ref);
    const t = this.threads[agent.id] ?? { turns: [] };
    return { agent: agent.id, name: agent.name, turns: t.turns, busy: Boolean(this.busy?.has(agent.id)) };
  }

  add(agentId, turn) {
    const t = (this.threads[agentId] ??= { turns: [] });
    t.turns.push({ ...turn, at: now() });
    if (t.turns.length > MAX_TURNS) t.turns.splice(0, t.turns.length - MAX_TURNS);
    this.manager.store.save();
  }

  /** Ask the buddy; the agent is not disturbed. Returns the thread with the answer (and a drafted message, if any). */
  async askAbout(ref, question) {
    const agent = this.manager.mustGet(ref);
    const q = String(question ?? '').trim();
    if (!q) throw err(400, 'Ask something');
    if (q.length > MAX_TEXT) throw err(400, `Keep a question under ${MAX_TEXT} characters`);
    this.busy ??= new Set();
    if (this.busy.has(agent.id)) throw err(409, 'Still answering the last question');
    this.busy.add(agent.id);
    try {
      const before = this.thread(agent.id).turns;
      this.add(agent.id, { role: 'you', text: q });
      const ctx = await this.manager.explainContext(agent);
      let reply;
      try {
        reply = this.parse(await this.ask(sidePrompt(ctx, before, q), agent));
      } catch (e) {
        throw err(502, `The buddy could not answer: ${e.message}`);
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

  clear(ref) {
    const agent = this.manager.mustGet(ref);
    delete this.threads[agent.id];
    this.manager.store.save();
    return this.thread(agent.id);
  }
}
