// Talking with one agent (🎙 Talk): you say something, it answers aloud. Read without a model
// call: a question ("what are you doing?", "is it done?") gets the agent's state, from what the
// app already knows; "yes"/"go ahead" or "no" answers the prompt it waits on; "stop" interrupts
// it; anything else is sent to it as a message.

const QUESTION = /^(what|what's|whats|how|where|why|when|which|who|status|progress|update|are you|is it|is there|did you|have you|has it|can you tell|tell me|any)\b|\?\s*$/i;
const YES = /^(yes|yeah|yep|yup|ok|okay|sure|go ahead|go on|allow( it)?|approve( it)?|do it|proceed|continue|sounds good)\b[.!]?\s*(please)?[.!]?$/i;
const NO = /^(no|nope|don't|do not|deny|reject|cancel|not now)\b[.!]?\s*(thanks|thank you)?[.!]?$/i;
const STOP = /^(stop|pause|hold on|wait|interrupt|halt)\b[.!]?\s*(it|now|please|that)?[.!]?$/i;

/** What a spoken line means: 'yes' and 'no' only when it waits on you. */
export function talkIntent(text, { waiting = false, busy = false } = {}) {
  const t = String(text ?? '').trim();
  if (!t) return 'nothing';
  if (waiting && YES.test(t)) return 'yes';
  if (waiting && NO.test(t)) return 'no';
  if (STOP.test(t)) return busy ? 'stop' : 'status';
  if (QUESTION.test(t)) return 'status';
  return 'tell';
}

const clip = (s, n = 160) => {
  const t = String(s ?? '').replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, '')}…` : t;
};

const stop = (s) => (/[.?!…]$/.test(s) ? s : `${s}.`);

/** A few sentences on where the agent is, to be read aloud. */
export function statusSpeech(v) {
  const name = v.name ?? 'The agent';
  const rt = v.runtime ?? {};
  const out = [];
  if (rt.attention) out.push(`${name} is waiting for you: ${stop(clip(rt.prompt?.question || rt.attention))}${rt.prompt?.choices?.length ? ' Say yes or no.' : ''}`);
  else if (rt.limited) out.push(`${name} is paused: ${stop(clip(rt.limited.text))}`);
  else if (rt.waiting) out.push(`${name} stopped with a question: ${stop(clip(rt.waiting.question || rt.waiting.summary))}`);
  else if (rt.busy) out.push(`${name} is working.`);
  else if (rt.running) out.push(`${name} is idle, waiting for its next instruction.`);
  else out.push(`${name} is ${v.status === 'error' ? 'stopped with an error' : 'not running'}.`);
  const b = v.brief;
  const r = b?.results;
  if (r?.outcome && r.outcome !== 'in progress') out.push(stop(`It says the work is ${r.outcome}${r.delivered?.length ? `: ${clip(r.delivered[0])}` : ''}`));
  else if (b?.solution) out.push(stop(`Its plan: ${clip(b.solution)}`));
  else if (b?.problem) out.push(stop(`It is on: ${clip(b.problem)}`));
  else out.push(stop(`It is on: ${clip(v.intent, 120)}`));
  const s = b?.summary;
  if (s?.total) out.push(`${s.passed} of ${s.total} checks passed${s.failed ? `, ${s.failed} failed` : ''}.`);
  if (r?.notDone?.length) out.push(stop(`Not done: ${clip(r.notDone.join('; '), 140)}`));
  const pr = (v.prs ?? []).find((p) => p.state === 'OPEN');
  if (pr) out.push(`Its pull request is open${pr.checks?.state ? `, checks ${pr.checks.state}` : ''}.`);
  return out.join(' ');
}

/** The choice that means yes on the prompt it waits on (a permission menu, a trust question, a question menu). */
export function yesKey(prompt) {
  const c = prompt?.choices ?? [];
  return (c.find((x) => x.key === 'trust') ?? c.find((x) => /^(yes|allow|approve|ok)\b/i.test(x.label)) ?? c[0])?.key ?? '1';
}
