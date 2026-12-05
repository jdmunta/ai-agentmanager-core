// 4D review: how a finished job went, scored on Anthropic's AI Fluency framework (the 4Ds, by
// Rick Dakan and Joseph Feller), and the request rewritten as it could have been. The four are the
// person's competencies in working with AI; the agent's work is the evidence:
//   Delegation   - was this work to hand to an agent, scoped and set up (project, autonomy) to fit?
//   Description  - did the request say what done looks like (product), how to go about it (process)
//                  and how the agent should behave (performance)?
//   Discernment  - was what came back checked: its claims, its tests, its changes, before trusting it?
//   Diligence    - is the person answerable for what ships: verified, honest about the AI's part,
//                  reviewed before it goes out?
// The app counts what it can without a model (the person's messages, the corrections among them, the
// AI review, the scorecard, agreed points, proof, pull requests) and gives those to the writer as
// facts; the writer scores each D from 1 to 5 against them, names the moment that shows it, and then
// rewrites the request with what the conversation had to add later, so the next one starts there.
import { contextBlock } from './brief.js';
import { isCorrection } from './corrections.js';

export const FOUR_D = {
  delegation: 'Delegation',
  description: 'Description',
  discernment: 'Discernment',
  diligence: 'Diligence',
};
export const MODES = { automation: 'Automation', augmentation: 'Augmentation', agency: 'Agency' };
const MAX_LIST = 5;

const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));

/** What the person said to the agent after its request, from a session digest ("[user] …" lines). */
export function personMessages(digest) {
  const said = String(digest ?? '')
    .split('\n')
    .filter((l) => l.startsWith('[user] '))
    .map((l) => l.slice(7).trim());
  return said.slice(1); // the first is the request (and what the app adds to it)
}

/** The facts the app can count, for the writer to score against. `v` is the agent's view. */
export function fluencyFacts(v, digest) {
  const later = personMessages(digest);
  const corrections = later.filter(isCorrection);
  const prs = v.prs ?? [];
  const sc = v.docs?.scorecard?.data;
  return {
    messages: later.length,
    corrections: corrections.slice(0, MAX_LIST).map((t) => clip(t, 200)),
    correctionCount: corrections.length,
    agreed: v.acceptance?.status === 'agreed' ? (v.acceptance.points ?? []).length : 0,
    aiReview: v.aiReview?.verdict ? `${v.aiReview.verdict}${v.aiReview.missing?.length ? `, missing: ${v.aiReview.missing.slice(0, 3).join('; ')}` : ''}` : null,
    scorecard: Number.isFinite(sc?.overall) ? sc.overall : null,
    prs: prs.map((p) => `${p.url ?? ''} ${p.state ?? ''}`.trim()).slice(0, 4),
    permissionMode: v.permissionMode ?? null,
    costUsd: Number.isFinite(v.costUsd) ? Math.round(v.costUsd * 100) / 100 : null,
  };
}

const factLines = (f) =>
  [
    `the person wrote ${f.messages} message${f.messages === 1 ? '' : 's'} to the agent after the request; ${f.correctionCount} read as corrections${f.corrections.length ? `:\n${f.corrections.map((c) => `  - "${c}"`).join('\n')}` : ''}`,
    f.agreed ? `${f.agreed} points of what done means were agreed with the agent before it started` : 'no points of what done means were agreed before it started',
    f.aiReview ? `the AI review of the work: ${f.aiReview}` : 'no AI review of the work',
    f.scorecard != null ? `the review scorecard: ${f.scorecard}/100` : 'no review scorecard',
    f.prs.length ? `pull requests: ${f.prs.join('; ')}` : 'no pull request',
    f.permissionMode ? `permission mode: ${f.permissionMode}` : null,
    f.costUsd != null ? `cost: $${f.costUsd}` : null,
  ]
    .filter(Boolean)
    .map((l) => `- ${l}`)
    .join('\n');

/** The writer's prompt. `ctx` is the agent's context (brief.js contextBlock), `facts` fluencyFacts. */
export function fluencyPrompt(ctx, facts) {
  return [
    "You coach a person on how they work with AI coding agents, using Anthropic's AI Fluency framework (the 4Ds).",
    'A job they gave an agent has finished. Score how the person handled it, not how good the code is: the agent\'s',
    'work is the evidence. Be concrete and fair; quote or point to the moment in the conversation that shows each score.',
    '',
    'The four, each scored 1 to 5 (5: nothing to improve; 3: fine with clear gaps; 1: missing):',
    '- delegation: was this the right work to hand to an agent, scoped to one job, in the right project, with the right',
    '  amount of autonomy? Problem awareness: did the person know what they wanted before handing it over?',
    '- description: did the request say what done looks like (product), how to go about it and what to leave alone',
    '  (process), and how the agent should behave: when to ask, when to stop, what to report (performance)?',
    '  Corrections the person had to send later are things the request could have said.',
    '- discernment: did the person check what came back (the claims, tests, changes, the review) before trusting it,',
    '  and catch what was wrong? Few messages is fine when the work was checked by the app and held up.',
    '- diligence: is the person answerable for what ships: verified, reviewed before merging, honest about the AI\'s part?',
    '',
    'Also name the mode of the job: "automation" (the agent carried out a set task), "augmentation" (person and agent',
    'thought it through together) or "agency" (the agent was set up to act on its own), and say if another would have fitted.',
    '',
    'Then rewrite the person\'s request (the <intent>) as it could have been written, in their voice and about as long as',
    'it needs to be, no longer: add what the conversation shows had to be said later, what done looks like and how to',
    'check it, the limits, and what the agent should ask about. Do not invent requirements the conversation does not',
    'support. Then say how the run could have gone with that request, plainly: which corrections it would have saved.',
    '',
    'The first [user] message in the conversation may carry instructions the app adds (its brief file, how to report);',
    'do not credit or fault the person for those. The person\'s own words are the <intent> and the later [user] messages.',
    '',
    'Return one JSON object, no code fence and no other text:',
    '{"scores": {"delegation": {"score": 1, "saw": "what shows it, quoting the moment", "better": "one concrete thing to do next time"},',
    '  "description": {...}, "discernment": {...}, "diligence": {...}},',
    ' "mode": "automation|augmentation|agency", "modeNote": "one sentence",',
    ' "summary": "two sentences: how it went and the one thing that would have helped most",',
    ' "rewrite": "the request as it could have been written",',
    ' "added": ["what the rewrite adds, and the moment in the conversation that shows it was needed"],',
    ' "replay": "two or three sentences: how the run could have gone with the rewritten request",',
    ' "habits": ["up to 3 habits to keep or start, one line each"]}',
    '',
    '<facts_the_app_counted>',
    factLines(facts),
    '</facts_the_app_counted>',
    ...contextBlock(ctx),
  ].join('\n');
}

const list = (x, n = MAX_LIST, len = 400) => (Array.isArray(x) ? x.map((s) => clip(String(s ?? '').trim(), len)).filter(Boolean).slice(0, n) : []);

/** The reply, checked and tidied; throws when it can't be used. */
export function parseFluency(data) {
  if (!data || typeof data !== 'object' || !data.scores || typeof data.scores !== 'object') throw new Error('The reply had no scores');
  const scores = {};
  for (const k of Object.keys(FOUR_D)) {
    const s = data.scores[k];
    const n = Math.round(Number(s?.score));
    if (!Number.isFinite(n)) throw new Error(`The reply had no score for ${FOUR_D[k]}`);
    scores[k] = { score: Math.max(1, Math.min(5, n)), saw: clip(String(s.saw ?? '').trim(), 1000), better: clip(String(s.better ?? '').trim(), 400) };
  }
  const rewrite = String(data.rewrite ?? '').trim();
  if (!rewrite) throw new Error('The reply had no rewritten request');
  return {
    scores,
    total: Object.values(scores).reduce((a, s) => a + s.score, 0),
    mode: MODES[data.mode] ? data.mode : null,
    modeNote: clip(String(data.modeNote ?? '').trim(), 300),
    summary: clip(String(data.summary ?? '').trim(), 600),
    rewrite: clip(rewrite, 6000),
    added: list(data.added, 8),
    replay: clip(String(data.replay ?? '').trim(), 800),
    habits: list(data.habits, 3, 200),
  };
}

/** Markdown, for Copy / Download / Print. */
export function fluencyMarkdown(doc, name, intent) {
  const d = doc.data;
  const out = [`# 4D review: ${name}`, '', `**${d.total}/20**${d.mode ? ` · ${MODES[d.mode]}` : ''}`, ''];
  if (d.summary) out.push(d.summary, '');
  for (const [k, label] of Object.entries(FOUR_D)) {
    const s = d.scores[k];
    out.push(`## ${label}: ${s.score}/5`, '');
    if (s.saw) out.push(`- **Saw:** ${s.saw}`);
    if (s.better) out.push(`- **Next time:** ${s.better}`);
    out.push('');
  }
  if (d.modeNote) out.push(`**Mode:** ${d.modeNote}`, '');
  if (intent) out.push('## The request as written', '', ...String(intent).split('\n').map((l) => `> ${l}`), '');
  out.push('## The request as it could have been', '', ...d.rewrite.split('\n').map((l) => `> ${l}`), '');
  if (d.added.length) out.push('What it adds:', '', ...d.added.map((a) => `- ${a}`), '');
  if (d.replay) out.push('## How it could have gone', '', d.replay, '');
  if (d.habits.length) out.push('## Habits', '', ...d.habits.map((h) => `- ${h}`), '');
  out.push('_Scored with the AI Fluency framework (the 4Ds) by Rick Dakan and Joseph Feller, with Anthropic._');
  return out.join('\n').trim();
}
