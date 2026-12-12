// Docs review: a document reviewed on its own, before anyone builds from it: a PRD, a design doc or
// RFC, a tech or API spec, a runbook, any other doc. Problems in a doc are cheapest to fix while it is
// still a doc. Here:
//
//   1. You give the doc: paste it, attach a file (PDF, Word, Markdown, text, HTML: read on this
//      computer, doctext.js), or give a link: a Google Docs or Google Drive file (read through the
//      Google Drive connector of your Claude account, drive.js, so the app holds no Google
//      credentials), a Confluence page or a Jira issue (your Atlassian site, jira.js). Say what kind
//      of doc it is (or let the reviewer tell), who it is for, and any ways of thinking (lenses.js).
//   2. One call to the engine that writes the agents' documents reviews it against what a doc of its
//      kind needs (KINDS), and from first principles: clear, complete, correct, consistent, measurable,
//      feasible, in scope. Each finding quotes the doc word for word, says what is wrong and what to
//      write instead. Contradictions quote both sides. It lists what the doc leaves out, the questions
//      its author should answer, what is good about it, and a verdict: ready, revise or rethink.
//   3. The app checks the reviewer, with no model: every quote must be in the doc. A finding whose
//      quote is not there is marked "not found", and a contradiction is kept only when both of its
//      quotes are in the doc, so the review can't pin on the doc what it doesn't say.
//
// Review again runs it anew (after you change the doc: paste or read it again) and says how the
// findings moved. Copy and Download give it as Markdown.
import crypto from 'node:crypto';
import { parseJsonReply } from './brief.js';
import { cleanLenses, LENSES, lensText } from './lenses.js';
import { textOf } from './prdreview.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const MAX_DOC_CHARS = 150_000;
const MAX_REVIEWS = 60;
const MAX_RUNS = 5;

export const SEVERITIES = { high: 'High', medium: 'Medium', low: 'Low' };
export const VERDICTS = { ready: 'Ready', revise: 'Revise first', rethink: 'Rethink' };
export const AREAS = {
  clarity: 'Clarity',
  completeness: 'Completeness',
  correctness: 'Correctness',
  consistency: 'Consistency',
  measurable: 'Measurable and testable',
  feasibility: 'Feasibility',
  risk: 'Risks and failure',
  scope: 'Scope',
  audience: 'Audience',
  structure: 'Structure',
};
// What a doc of each kind needs: checked as well as first principles.
export const KINDS = {
  auto: { label: 'Tell from the doc', needs: [] },
  prd: {
    label: 'PRD (product requirements)',
    needs: [
      'the problem, who has it and the evidence for it',
      'goals and non-goals',
      'success metrics with a number, unit and window; rates with their denominator',
      'requirements each testable, with priority',
      'error, empty and edge behaviour, not only the happy path',
      'who may see and do what',
      'rollout, launch and how to turn it off',
      'dependencies and open questions with owners',
    ],
  },
  design: {
    label: 'Design doc, RFC or ADR',
    needs: [
      'the context and the problem, with the constraints',
      'the options weighed, with their trade-offs, and why this one',
      'the design: components, boundaries, data and its shape, interfaces',
      'scale: the numbers it is designed for, and where it stops',
      'failure modes: what breaks, what the user sees, how it recovers',
      'data migration and compatibility',
      'security, privacy and access',
      'observability: metrics, logs, alerts',
      'rollout and rollback',
      'cost, and open questions',
    ],
  },
  spec: {
    label: 'Tech or API spec',
    needs: [
      'every interface with its inputs, outputs and errors',
      'types, units, formats and limits for every field',
      'auth and permissions',
      'versioning and compatibility',
      'idempotency, ordering and timeouts where calls can repeat or fail',
      'examples that agree with the definitions',
    ],
  },
  runbook: {
    label: 'Runbook or how-to',
    needs: [
      'when to use it: the symptoms or alert that start it',
      'what is needed first: access, tools',
      'steps exact enough to run as written, in order',
      'how to check each step worked',
      'how to roll back, and when to stop',
      'who to call when it does not work',
    ],
  },
  other: {
    label: 'Other (proposal, README, guide…)',
    needs: ['what it is for and who it is for, said early', 'claims backed by evidence or a source', 'what the reader should do next'],
  },
};

const FUNDAMENTALS = [
  'Clear: one reading only; terms defined; no vague words standing in for a decision ("fast", "scalable", "as needed", "etc.").',
  'Complete: what someone building or deciding from it needs is there, or marked open with an owner.',
  'Correct: facts, numbers and arithmetic hold; claims about other systems are plausible and sourced.',
  'Consistent: nothing said two ways; names, numbers and scope the same throughout.',
  'Measurable: goals and requirements can be checked by someone other than the author.',
  'Feasible: it can be built and run as written, within the constraints it states.',
  'In scope: it serves its stated problem; nothing in it that nobody needs.',
  'For its readers: the decision or action asked of them is plain.',
];

/** Text for matching quotes: case, spaces, double quote marks, dashes and Markdown emphasis left out. */
export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”"]/g, '')
    .replace(/[‐-―]/g, '-')
    .replace(/[*_#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether the quote is in the doc (an ellipsis in the quote may stand for left-out words). */
export function quoteIn(doc, quote) {
  const q = norm(quote);
  if (q.length < 3) return false;
  const d = typeof doc === 'string' ? norm(doc) : doc.n;
  if (d.includes(q)) return true;
  const parts = q.split(/\s*(?:\.\.\.|…)\s*/).filter((p) => p.length >= 3);
  if (parts.length < 2) return false;
  let at = 0;
  for (const p of parts) {
    const i = d.indexOf(p, at);
    if (i < 0) return false;
    at = i + p.length;
  }
  return true;
}

/** The instructions for the one call that reviews the doc. */
export function docReviewPrompt({ title, kind, audience, focus, lenses = [], text }) {
  const k = KINDS[kind] ?? KINDS.auto;
  return [
    'You are reviewing a document before people build or decide from it. Find what would mislead its readers, stall',
    'the work or cost later, specific to this document. No generic advice, no praise padding.',
    '',
    kind && kind !== 'auto' ? `It is a ${k.label}. Check it has what one needs:` : 'First decide what kind of document it is: prd, design (a design doc, RFC or ADR), spec (tech or API), runbook, or other. Then check it has what one of that kind needs:',
    ...(kind && kind !== 'auto' ? k.needs.map((n) => `- ${n}`) : Object.entries(KINDS).filter(([key]) => key !== 'auto' && key !== 'other').map(([key, v]) => `- ${key}: ${v.needs.join('; ')}`)),
    '',
    'And from first principles:',
    ...FUNDAMENTALS.map((f) => `- ${f}`),
    ...(lenses.length ? ['', 'Also review it with these ways of thinking; mark the findings they lead to with the lens key (' + lenses.join(', ') + '):', '', lensText(lenses)] : []),
    ...(audience ? ['', `Its readers: ${audience}`] : []),
    ...(focus ? ['', `The person asking wants you to look hardest at: ${focus}`] : []),
    '',
    'Rules:',
    '- Every finding quotes the document word for word, a phrase or sentence from it (no paraphrase, no added words), unless it is about something absent: then the quote is empty and it goes under "missing" instead.',
    '- A contradiction quotes both statements, word for word.',
    '- Severity: "high" (readers will build or decide the wrong thing, or it will fail people), "medium" (it will cost later or stall the work), "low" (worth fixing).',
    '- The suggestion says what to write instead, concretely: the sentence, number or section, not "clarify this".',
    '- When the document is too thin to judge a point, say so in a question rather than guess.',
    '- At most 20 findings, most important first.',
    '',
    'Reply with only this JSON, no prose and no code fence:',
    '{"kind": "prd|design|spec|runbook|other", "verdict": "ready|revise|rethink", "summary": "2-3 sentences: what it is, whether it is fit for its readers, the most important thing to change",',
    ' "strengths": ["what it does well, specifically (at most 4)"],',
    ' "findings": [{"severity": "high|medium|low", "area": "' + Object.keys(AREAS).join('|') + '", "lens": "' + (lenses.length ? `${lenses.join('|')}|` : '') + '", "quote": "word for word from the document", "issue": "what is wrong", "suggestion": "what to write instead"}],',
    ' "contradictions": [{"what": "how they disagree", "quotes": ["first statement, word for word", "second, word for word"]}],',
    ' "missing": [{"what": "what the document leaves out", "why": "who it stalls or what it risks", "severity": "high|medium|low"}],',
    ' "questions": ["what the author should answer, one line each (at most 8)"]}',
    '',
    `<document title="${String(title ?? '').replace(/"/g, "'")}">`,
    text,
    '</document>',
  ].join('\n');
}

const pick = (v, map, d) => (Object.hasOwn(map, v) ? v : d);
const str = (v, n) => clip(String(v ?? '').trim(), n);
const bq = (q) => `> ${String(q).replace(/\n+/g, '\n> ')}`;
const list = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);

/** The reply, made safe and checked against the doc: every quote looked for. */
export function docReviewFrom(reply, text, { lenses = [] } = {}) {
  const doc = { n: norm(text) };
  const findings = list(reply.findings, 20)
    .map((f, i) => {
      const quote = str(f?.quote, 600);
      return {
        id: `F${i + 1}`,
        severity: pick(f?.severity, SEVERITIES, 'medium'),
        area: pick(f?.area, AREAS, 'clarity'),
        lens: lenses.includes(f?.lens) ? f.lens : null,
        quote,
        quoted: quote ? quoteIn(doc, quote) : null,
        issue: str(f?.issue, 800),
        suggestion: str(f?.suggestion, 800),
      };
    })
    .filter((f) => f.issue);
  const rank = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity] || Number(b.quoted !== false) - Number(a.quoted !== false));
  findings.forEach((f, i) => (f.id = `F${i + 1}`));
  const contradictions = list(reply.contradictions, 10)
    .map((c) => {
      const quotes = list(c?.quotes, 2).map((q) => str(q, 600)).filter(Boolean);
      return { what: str(c?.what, 500), quotes, found: quotes.map((q) => quoteIn(doc, q)) };
    })
    // Only a contradiction the doc really has: both statements in it.
    .filter((c) => c.what && c.quotes.length === 2 && c.found.every(Boolean));
  const missing = list(reply.missing, 12)
    .map((m) => ({ what: str(m?.what, 400), why: str(m?.why, 500), severity: pick(m?.severity, SEVERITIES, 'medium') }))
    .filter((m) => m.what);
  const counts = { high: 0, medium: 0, low: 0, notFound: 0 };
  for (const f of findings) {
    counts[f.severity] += 1;
    if (f.quoted === false) counts.notFound += 1;
  }
  return {
    kind: pick(reply.kind, KINDS, 'other') === 'auto' ? 'other' : pick(reply.kind, KINDS, 'other'),
    verdict: pick(reply.verdict, VERDICTS, 'revise'),
    summary: str(reply.summary, 1200),
    strengths: list(reply.strengths, 4).map((s) => str(s, 400)).filter(Boolean),
    findings,
    contradictions,
    missing,
    questions: list(reply.questions, 8).map((s) => str(s, 400)).filter(Boolean),
    counts,
  };
}

/** How the findings moved since the review before: by their quote and issue's first words. */
export function sinceOf(prev, cur) {
  if (!prev) return null;
  const key = (f) => norm(f.quote || f.issue).slice(0, 80);
  const before = new Set(prev.findings.map(key));
  const after = new Set(cur.findings.map(key));
  return {
    fixed: prev.findings.filter((f) => !after.has(key(f))).map((f) => ({ severity: f.severity, issue: f.issue })),
    added: cur.findings.filter((f) => !before.has(key(f))).length,
    kept: cur.findings.filter((f) => before.has(key(f))).length,
  };
}

/** The review as Markdown, for Copy, Download and the CLI. */
export function docReviewMarkdown(r) {
  const res = r.runs.find((x) => x.result)?.result;
  const out = [`# Docs review: ${r.title}`, ''];
  if (r.source?.from) out.push(`Read from ${r.source.from}`, '');
  if (!res) return [...out, r.running ? 'Reviewing now.' : r.runs[0]?.error ?? 'Not reviewed yet.'].join('\n');
  out.push(`**${VERDICTS[res.verdict]}** · ${KINDS[res.kind]?.label ?? res.kind} · ${res.counts.high} high, ${res.counts.medium} medium, ${res.counts.low} low`, '', res.summary, '');
  if (res.contradictions.length) {
    out.push('## Where it contradicts itself', '');
    for (const c of res.contradictions) out.push(`- ${c.what}`, ...c.quotes.map((q) => `  ${bq(q).replace(/\n/g, '\n  ')}`));
    out.push('');
  }
  if (res.findings.length) {
    out.push('## Findings', '');
    for (const f of res.findings) {
      out.push(`### ${f.id} · ${SEVERITIES[f.severity]} · ${AREAS[f.area]}${f.lens ? ` · ${LENSES[f.lens].label}` : ''}`, '');
      if (f.quote) out.push(`${bq(f.quote)}${f.quoted === false ? ' *(not found in the doc as quoted)*' : ''}`, '');
      out.push(f.issue, '');
      if (f.suggestion) out.push(`**Write instead:** ${f.suggestion}`, '');
    }
  }
  if (res.missing.length) out.push('## What it leaves out', '', ...res.missing.map((m) => `- **${m.what}** (${SEVERITIES[m.severity].toLowerCase()})${m.why ? `: ${m.why}` : ''}`), '');
  if (res.questions.length) out.push('## Questions for the author', '', ...res.questions.map((q, i) => `${i + 1}. ${q}`), '');
  if (res.strengths.length) out.push('## What works', '', ...res.strengths.map((s) => `- ${s}`), '');
  return out.join('\n').trimEnd() + '\n';
}

export class DocReviews {
  /** `review(prompt)` answers the review prompt (by default the manager's document writer). */
  constructor({ manager, store, log = () => {}, review }) {
    this.manager = manager;
    this.store = store;
    this.log = log;
    this.review = review ?? ((prompt) => manager.oneShot(null, prompt, { ...manager.writerFor({}), timeoutMs: 600_000 }));
    this.running = new Set();
    // A review the app was stopped in the middle of: said, rather than left waiting.
    for (const r of this.store.data.docReviews ?? []) for (const run of r.runs) if (!run.doneAt) Object.assign(run, { doneAt: now(), error: 'Stopped when the app restarted: Review again' });
  }

  get reviews() {
    return (this.store.data.docReviews ??= []);
  }

  must(id) {
    const r = this.reviews.find((x) => x.id === id);
    if (!r) throw err(404, 'No such docs review');
    return r;
  }

  settings(input = {}, prev = {}) {
    const name = String(input.name ?? prev.source?.name ?? '').trim();
    const text = input.text != null ? textOf(name, input.text).trim() : prev.text;
    if (!text) throw err(400, 'Paste the doc, attach its file, or read it from a link');
    if (text.length > MAX_DOC_CHARS) throw err(400, `The doc is too long (${text.length} characters; up to ${MAX_DOC_CHARS})`);
    const kind = String(input.kind ?? prev.kind ?? 'auto');
    if (!KINDS[kind]) throw err(400, `No kind of doc named ${kind} (one of ${Object.keys(KINDS).join(', ')})`);
    const from = input.from !== undefined ? str(input.from, 500) : prev.source?.from ?? '';
    if (from && !/^https:\/\//.test(from)) throw err(400, 'A link it was read from is an https link');
    return {
      title: clip(String(input.title ?? '').trim() || prev.title || text.match(/^#\s+(.+)$/m)?.[1]?.trim() || name.replace(/\.[^.]+$/, '') || text.split('\n').find((l) => l.trim())?.trim().slice(0, 80) || 'Doc', 120),
      text,
      kind,
      audience: str(input.audience ?? prev.audience ?? '', 300) || null,
      focus: str(input.focus ?? prev.focus ?? '', 600) || null,
      lenses: cleanLenses(input.lenses ?? prev.lenses ?? []),
      source: { name: name || null, from: from || null },
    };
  }

  view(r) {
    const { text, ...rest } = r;
    return { ...rest, chars: text.length, running: this.running.has(r.id) };
  }

  list() {
    return {
      reviews: this.reviews.map((r) => this.view(r)),
      kinds: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label])),
      areas: AREAS,
      severities: SEVERITIES,
      verdicts: VERDICTS,
      lenses: Object.fromEntries(Object.entries(LENSES).map(([k, v]) => [k, v.label])),
    };
  }

  get(id) {
    const r = this.must(id);
    return { ...this.view(r), text: r.text };
  }

  markdown(id) {
    return docReviewMarkdown(this.view(this.must(id)));
  }

  /** A new review (`input`), or (`id`) the same one again, with the doc as given now if it is given. */
  start(input = {}) {
    let r;
    if (input.id) {
      r = this.must(input.id);
      if (input.text != null || input.title != null || input.kind != null || input.focus != null || input.lenses != null || input.audience != null) Object.assign(r, this.settings(input, r));
    } else {
      r = { id: crypto.randomBytes(4).toString('hex'), ...this.settings(input), runs: [], createdAt: now() };
      this.reviews.unshift(r);
      this.reviews.splice(MAX_REVIEWS);
    }
    if (this.running.has(r.id)) throw err(409, 'It is being reviewed now');
    const run = { at: now(), doneAt: null, error: null, result: null };
    r.runs.unshift(run);
    r.runs.splice(MAX_RUNS);
    this.running.add(r.id);
    this.store.save();
    this.done = this.run(r, run);
    return this.view(r);
  }

  async run(r, run) {
    const prev = r.runs.find((x) => x !== run && x.result)?.result ?? null;
    try {
      const reply = parseJsonReply(await this.review(docReviewPrompt(r)));
      run.result = docReviewFrom(reply, r.text, { lenses: r.lenses });
      run.result.since = sinceOf(prev, run.result);
    } catch (e) {
      run.error = e.message;
      this.log(`docs review ${r.id}: ${e.message}`);
    } finally {
      run.doneAt = now();
      this.running.delete(r.id);
      this.store.save();
      this.onChange?.(r.id);
    }
  }

  remove(id) {
    const r = this.must(id);
    if (this.running.has(id)) throw err(409, 'It is being reviewed now; delete it when it is done');
    this.reviews.splice(this.reviews.indexOf(r), 1);
    this.store.save();
    return { ok: true };
  }
}
