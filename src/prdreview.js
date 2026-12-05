// PRD review: a product requirements document checked against the engineering work done, as a
// checklist with the evidence for each line. Requirements get lost between the PRD and the code (the
// metrics a monitoring page was to report, an empty state, an alert), and are found late. Here:
//
//   1. You give the PRD (pasted, or a text, Markdown or HTML file), the project, and the branch, tag
//      or commit the work is on (its base branch by default), with any hint of where the work is.
//   2. An agent, in a checkout of its own at that ref, changes nothing. It turns every statement of
//      the PRD into a checklist item, quoting the PRD word for word, and looks for each in the code:
//      the files and lines that do it, quoted exactly, and the tests that check it. Each is met,
//      partial, missing, unclear or not for code (a launch email, a pricing decision), or it differs:
//      the code does it, but not as the PRD expects (another threshold, name, receiver, order), with
//      what the PRD expects beside what the code does. It says what is missing and how to check it,
//      and where the PRD contradicts itself. It also checks what PRDs often leave unsaid for this kind of
//      work (IMPLIED: the metrics, logs, alerts and dashboards a new page or service needs, its error
//      and empty states, permissions...), listed apart so they don't pass for the PRD's own.
//   3. The app checks the agent, with no model: every quote must be in the PRD, every piece of
//      evidence must be in its file at that ref (the snippet as quoted), and a "met" or "differs"
//      with no such evidence is "not shown"; both quotes of a contradiction must be in the PRD. Every line of the PRD that states something (a bullet, a numbered
//      line, a table row, a sentence with must, should, shall or will) and that no item covers is
//      listed as not checked, so a requirement the agent passed over can't go missing quietly.
//
//   4. From first principles, apart from what the PRD lists (FUNDAMENTALS): the requirements
//      themselves (measurable, testable, tied to the problem, rates with their denominator and
//      window, failure behaviour said), the design and architecture as the code has it, with the
//      design doc when one is given (one source of truth, boundaries, failure modes, bounded
//      growth, observability and security built in, reversible changes), and the implementation
//      (edges, inputs left alone, the arithmetic right, errors not swallowed, tests of behaviour).
//      Each is backed by a quote of the PRD or design doc, or by code found in its file, as above.
//
// Fix the gaps starts an agent on the missing and partial items, with their PRD quotes; Check again
// runs it anew and says what changed since the last run.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { briefDir } from './brief.js';

export const PRD_FILE = 'PRDCHECK.json';
export const prdPath = (agentId) => path.join(briefDir(agentId), PRD_FILE);
export const STATUSES = { met: 'Met', differs: 'Differs', partial: 'Partial', missing: 'Missing', unclear: 'Unclear', not_code: 'Not for code', not_shown: 'Not shown' };
export const KINDS = {
  functional: 'Functional',
  ui: 'UI and states',
  observability: 'Observability',
  analytics: 'Analytics',
  performance: 'Performance',
  security: 'Security and access',
  accessibility: 'Accessibility',
  i18n: 'Languages and locales',
  data: 'Data and migration',
  rollout: 'Rollout',
  docs: 'Documentation',
  other: 'Other',
};
// What a PRD often leaves unsaid for a new page, endpoint, job or service: checked as well, apart.
export const IMPLIED = [
  ['observability', 'Metrics for what it does: counts, errors and latency, named and emitted where the work happens'],
  ['observability', 'Logs at its failure points, with enough context to find the request or user'],
  ['observability', 'Alerts or a dashboard for those metrics, where the project keeps them'],
  ['ui', 'Loading, empty and error states for every screen or response it adds'],
  ['security', 'Who may see and do what: permission checks on what it adds'],
  ['analytics', 'Product analytics events, when the project tracks usage'],
  ['performance', 'Limits, timeouts or paging for what can grow (lists, queries, uploads)'],
  ['rollout', 'A feature flag or another way to turn it off, when the project uses them'],
  ['docs', 'Docs, a changelog entry or an API description, when the project keeps them'],
  ['functional', 'Tests for its main paths and its failures'],
];
// First principles, by layer: what the agent checks beyond the PRD's own items.
export const LAYERS = { requirements: 'Requirements', design: 'Design and architecture', implementation: 'Implementation' };
export const FUNDAMENTALS = {
  requirements: [
    'each states a measurable outcome: a number, its unit, its window',
    'each can be tested: someone could write the check',
    'each serves the problem the PRD states; none asks for what nobody needs',
    'rates and percentages name their denominator and population; percentiles their sample',
    'failure, empty and edge behaviour is said, not only the happy path',
    'who it is for and who may do what is said',
    'non-functional targets say how they are measured',
  ],
  design: [
    'one source of truth for each fact; nothing computed in two places that can disagree',
    'clear boundaries: each part owns its job (the page does not compute what the service owns)',
    'failure modes designed for: a dependency down or slow, data late, partial or wrong',
    'bounded growth: memory, time and cost stay bounded as data, users and services grow',
    'observability built in at the boundaries, not added after',
    'secure by default: least privilege, input checked where it enters',
    'changes reversible: a flag, a migration that can go back, a compatible interface',
    'consistent with how the repository already does the like of it',
  ],
  implementation: [
    'correct at the edges: empty, zero, one, many, the largest, missing values',
    'inputs are not changed behind the caller’s back',
    'the arithmetic is right: percentiles, rounding, units, division by zero, time zones',
    'errors are handled or passed on, never swallowed',
    'resources are bounded and released',
    'the tests check behaviour, including the failures, not only that it runs',
  ],
};
export const SEVERITY = { high: 'High', medium: 'Medium', low: 'Low' };
const DEFAULT_MAX_USD = 3;
const MAX_ITEMS = 120;
const MAX_EVIDENCE = 4;
const MAX_RUNS = 5;
const MAX_PRD_CHARS = 120_000;
// A review written and its agent quiet this long: taken in, though it didn't say it was done.
const QUIET_MS = 60_000;

const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));
const now = () => new Date().toISOString();
const err = (status, message) => Object.assign(new Error(message), { status });
/** Text as compared: no markup, quotes and dashes alike, one space. */
export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[*_`#>|\\~]/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
const words = (s) => norm(s).match(/[a-z0-9][a-z0-9'-]*/g) ?? [];

/** HTML to text: what a PRD exported from a docs tool reads as. */
export function textOf(name, text) {
  const s = String(text ?? '');
  if (!/\.html?$/i.test(name ?? '') && !/^\s*<(!doctype|html|body|div|h1|p)\b/i.test(s)) return s;
  return s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<h([1-6])[^>]*>/gi, (_, n) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|ul|ol|section)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const STATES = /\b(must|should|shall|will|needs? to|has to|have to|required?|requires|expected to|can|cannot|can't|won't|allow|show|display|track|log|alert|emit|record|support)\b/i;
// Sections that tell the story rather than ask something of the work.
const BACKGROUND = /\b(background|context|problem|overview|summary|motivation|why|goals?|non-goals|out of scope|open questions?|appendix|glossary|references|personas?|research|faq)\b/i;
/**
 * The lines of a PRD that state something, with the heading they are under: bullets, numbered
 * lines, table rows and sentences that say what it must, should or will do anywhere; and every
 * other sentence outside the story-telling sections (problem, context, goals, open questions...)
 * and the title's own introduction. Headings, short labels and table rules are not.
 */
export function prdLines(text) {
  const out = [];
  let heading = '';
  // Under the title, before any section; a text with no headings at all (from a PDF) is all statements.
  let story = /^#{1,6}\s/m.test(String(text ?? ''));
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      heading = h[2].trim();
      story = h[1].length === 1 || BACKGROUND.test(heading);
      continue;
    }
    if (/^\|?\s*:?-{3,}/.test(line)) continue; // a table rule
    const bullet = /^([-*•+]|\d+[.)]|[a-z][.)])\s+/i.test(line);
    const row = /^\|.*\|$/.test(line);
    const body = line.replace(/^([-*•+]|\d+[.)]|[a-z][.)])\s+/i, '').replace(/^\||\|$/g, '').trim();
    if (words(body).length < 3) continue;
    if (bullet || row || STATES.test(body) || (!story && words(body).length >= 4)) out.push({ heading, text: body });
  }
  return out;
}

/** The agent's instructions. `file`: where it writes its report; `r`: the hunting record. */
export function prdPrompt(file, r) {
  return [
    `# PRD review: check the work against the product requirements`,
    '',
    `You are checking whether the code in this folder (${r.ref ? `at ${r.ref}` : 'its base branch'}) does what the product requirements document (PRD) below asks. Change nothing: no edits, no commits, no installs. Read, search and run read-only commands (grep, git log, git show, the tests if they are quick) only.`,
    r.hint ? `\nWhere the work is, as the person said: ${r.hint}` : '',
    r.design ? '\nA design or architecture document is given below the PRD: check the design against it too.' : '',
    '',
    '1. Turn every statement of the PRD into a checklist item: each thing it says the product must, should or will do, show, track, log, alert on or allow, one item each. Include the non-functional ones (metrics, logging, alerts, dashboards, performance, access, accessibility, rollout). Leave out background, goals and open questions that ask nothing of the work. Quote the PRD word for word for each (a sentence or a line, exactly as written).',
    '2. For each item, look for it in the code. Search by the words the PRD uses and by what the code would call it (metric names, event names, routes, components, config keys, log messages). Status:',
    '   - "met": the code does it as the PRD says; give the evidence.',
    '   - "differs": the code does it, but not as the PRD expects: another threshold, name, unit, receiver, order, default, wording or behaviour. Give "expected" (what the PRD says) and "actual" (what the code does), and the evidence of what the code does. Use it rather than "partial" whenever what is there contradicts the PRD, even in a detail.',
    '   - "partial": some of it is there; say what is not.',
    '   - "missing": you looked and it is not there; say where you looked.',
    '   - "unclear": the PRD is too vague to check, or it may be done outside this repository (another service, a dashboard tool); say what would settle it.',
    '   - "not_code": it is not for the code (a launch email, a pricing decision, legal review).',
    '3. Evidence is exact: for each, the file path from the repository root, the line number, and a snippet of 1 to 3 lines copied character for character from that file. The app checks every snippet is in the file, and an item whose evidence it cannot find counts as not shown. Name the tests that check the item, with their file.',
    '4. Where the PRD contradicts itself (two statements that cannot both hold, or a number given two ways), list each under "conflicts", quoting both statements word for word.',
    '5. Check from first principles, beyond what the PRD lists, in three layers, and list under "fundamentals" each place one does not hold, worst first (leave out what holds):',
    ...Object.entries(FUNDAMENTALS).map(([layer, list]) => `   - ${layer}: ${list.join('; ')}.`),
    '   For requirements, quote the PRD word for word (or the design document, for its own statements). For design and implementation, give the code as evidence, exactly as in 3. Severity: "high" (it will fail people or mislead them), "medium" (it will cost later), "low" (worth knowing). Say what to do about it.',
    '6. Then check what a PRD like this one often leaves unsaid, for the kind of work it describes, and list each that applies under "implied" (not under "items"): ' +
      IMPLIED.map(([, t]) => t).join('; ') +
      '. Same statuses and evidence. Leave out the ones that don\'t apply to this work.',
    '',
    `When done, write this JSON to ${file} (and only there):`,
    '{"summary": "two or three sentences: how much of the PRD the work does, and the gaps that matter most",',
    ' "headSha": "the commit you checked (git rev-parse HEAD)",',
    ' "items": [{"id": "R1", "quote": "the PRD, word for word", "section": "its heading", "requirement": "what it asks, in a line",',
    '   "kind": "functional|ui|observability|analytics|performance|security|accessibility|i18n|data|rollout|docs|other",',
    '   "status": "met|partial|missing|unclear|not_code", "evidence": [{"file": "src/x.js", "line": 12, "snippet": "exact text", "what": "how it shows the item"}],',
    '   "expected": "for differs: what the PRD expects", "actual": "for differs: what the code does",',
    '   "tests": [{"file": "test/x.test.js", "name": "the test"}], "gap": "what is missing, or empty", "check": "how a person can see it works"}],',
    ' "implied": [the same shape, with "quote" empty],',
    ' "conflicts": [{"quotes": ["one PRD statement, word for word", "the one it contradicts"], "what": "the contradiction, in a line"}],',
    ' "fundamentals": [{"layer": "requirements|design|implementation", "principle": "which one, in a few words", "finding": "what does not hold, concretely", "severity": "high|medium|low",',
    '   "quote": "for requirements: the PRD or design document, word for word", "evidence": [{"file": "...", "line": 1, "snippet": "exact text", "what": "..."}], "suggestion": "what to do"}]}',
    'Then set your status as done in the brief, with how many items are met, differ and are missing, in one line.',
    '',
    '<prd>',
    clip(r.prd, MAX_PRD_CHARS),
    '</prd>',
    ...(r.design ? ['<design>', clip(r.design, MAX_PRD_CHARS), '</design>'] : []),
  ]
    .filter((l) => l !== '')
    .join('\n');
}

function item(x, i, implied) {
  if (!x || typeof x !== 'object') return null;
  const status = STATUSES[x.status] && x.status !== 'not_shown' ? x.status : 'unclear';
  const requirement = clip(String(x.requirement ?? x.quote ?? '').trim(), 400);
  if (!requirement) return null;
  return {
    id: implied ? `I${i + 1}` : clip(String(x.id ?? `R${i + 1}`), 12),
    quote: implied ? '' : clip(String(x.quote ?? '').trim(), 800),
    section: clip(String(x.section ?? '').trim(), 120),
    requirement,
    kind: KINDS[x.kind] ? x.kind : 'other',
    status,
    evidence: (Array.isArray(x.evidence) ? x.evidence : [])
      .filter((e) => e && typeof e.file === 'string' && e.file.trim())
      .slice(0, MAX_EVIDENCE)
      .map((e) => ({ file: clip(e.file.trim().replace(/^\.\//, ''), 300), line: Number.isFinite(Number(e.line)) ? Math.max(1, Math.round(Number(e.line))) : null, snippet: clip(String(e.snippet ?? ''), 600), what: clip(String(e.what ?? ''), 300) })),
    tests: (Array.isArray(x.tests) ? x.tests : []).filter((t) => t && (t.file || t.name)).slice(0, MAX_EVIDENCE).map((t) => ({ file: clip(String(t.file ?? ''), 300), name: clip(String(t.name ?? ''), 200) })),
    expected: status === 'differs' ? clip(String(x.expected ?? '').trim(), 400) : '',
    actual: status === 'differs' ? clip(String(x.actual ?? '').trim(), 400) : '',
    gap: clip(String(x.gap ?? '').trim(), 500),
    check: clip(String(x.check ?? '').trim(), 400),
  };
}

/** The agent's report, tidied; null when there is none to use. */
export function normalizeReport(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return null;
  return {
    summary: clip(String(data.summary ?? '').trim(), 1000),
    headSha: /^[0-9a-f]{7,40}$/i.test(String(data.headSha ?? '')) ? String(data.headSha) : null,
    items: data.items.slice(0, MAX_ITEMS).map((x, i) => item(x, i, false)).filter(Boolean),
    implied: (Array.isArray(data.implied) ? data.implied : []).slice(0, IMPLIED.length + 4).map((x, i) => item(x, i, true)).filter(Boolean),
    conflicts: (Array.isArray(data.conflicts) ? data.conflicts : [])
      .filter((c) => c && Array.isArray(c.quotes))
      .slice(0, 20)
      .map((c) => ({ quotes: c.quotes.map((q) => clip(String(q ?? '').trim(), 600)).filter(Boolean).slice(0, 4), what: clip(String(c.what ?? '').trim(), 400) }))
      .filter((c) => c.quotes.length >= 2),
    fundamentals: (Array.isArray(data.fundamentals) ? data.fundamentals : [])
      .filter((f) => f && LAYERS[f.layer] && String(f.finding ?? '').trim())
      .slice(0, 30)
      .map((f, i) => {
        const x = item({ ...f, requirement: f.finding, status: 'unclear' }, i, false);
        return { id: `F${i + 1}`, layer: f.layer, principle: clip(String(f.principle ?? '').trim(), 120), finding: x.requirement, severity: SEVERITY[f.severity] ? f.severity : 'medium', quote: x.quote, evidence: x.evidence, suggestion: clip(String(f.suggestion ?? '').trim(), 500) };
      })
      .sort((a, b) => Object.keys(SEVERITY).indexOf(a.severity) - Object.keys(SEVERITY).indexOf(b.severity))
      .map((f, i) => ({ ...f, id: `F${i + 1}` })),
  };
}

export function readReport(agentId) {
  try {
    const text = fs.readFileSync(prdPath(agentId), 'utf8');
    return normalizeReport(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)));
  } catch {
    return null;
  }
}

/** A file of the checkout, read only when it is inside it. */
function readIn(root, file) {
  if (!root) return null;
  const full = path.resolve(root, file);
  if (full !== root && !full.startsWith(`${root}${path.sep}`)) return null;
  try {
    const st = fs.statSync(full);
    if (!st.isFile() || st.size > 2_000_000) return null;
    return fs.readFileSync(full, 'utf8');
  } catch {
    return null;
  }
}

/** Where a snippet is in a file's text: its first line number, or null. Spacing doesn't matter. */
export function findSnippet(text, snippet, near = null) {
  const want = String(snippet ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!want.length || !text) return null;
  const lines = text.split('\n').map((l) => l.trim());
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(want[0])) continue;
    if (want.every((w, k) => (lines[i + k] ?? '').includes(w))) hits.push(i + 1);
  }
  if (!hits.length) return null;
  return near ? hits.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a)) : hits[0];
}

/** Whether a PRD line is covered by an item's quote: the same words, most of them. */
export function covers(quote, line) {
  const q = norm(quote);
  const l = norm(line);
  if (!q || !l) return false;
  if (q.includes(l) || l.includes(q)) return true;
  const lw = new Set(words(l));
  const qw = new Set(words(q));
  if (lw.size < 3) return false;
  let shared = 0;
  for (const w of lw) if (qw.has(w)) shared++;
  return shared / lw.size >= 0.7;
}

/**
 * The app's check of the agent: quotes in the PRD, evidence in its files, "met" only with evidence
 * found, and the PRD lines no item covers. `root` is the checkout the agent read.
 */
export function verify(report, prd, root, design = '') {
  const prdNorm = norm(prd);
  const designNorm = norm(design);
  const check = (x) => {
    const evidence = x.evidence.map((e) => {
      const line = findSnippet(readIn(root, e.file), e.snippet, e.line);
      return { ...e, found: line != null, line: line ?? e.line };
    });
    const shown = evidence.some((e) => e.found);
    const quoted = x.quote ? prdNorm.includes(norm(x.quote)) : null;
    // Met, or differing, with nothing found in the code is not shown; partial keeps its word, with a mark.
    const status = ['met', 'differs'].includes(x.status) && !shown ? 'not_shown' : x.status;
    return { ...x, evidence, quoted, status, claimed: status !== x.status ? x.status : undefined };
  };
  const items = report.items.map(check);
  const implied = report.implied.map(check);
  const quotes = items.filter((x) => x.quoted).map((x) => x.quote);
  const unchecked = prdLines(prd).filter((l) => !quotes.some((q) => covers(q, l.text)));
  // A contradiction in the PRD stands only when its quotes are in it.
  const conflicts = (report.conflicts ?? []).map((c) => ({ ...c, found: c.quotes.map((q) => prdNorm.includes(norm(q))) })).filter((c) => c.found.filter(Boolean).length >= 2);
  // A first-principles finding stands on its quote (in the PRD or the design doc) or on code found in its file.
  const fundamentals = (report.fundamentals ?? []).map((f) => {
    const evidence = f.evidence.map((e) => {
      const line = findSnippet(readIn(root, e.file), e.snippet, e.line);
      return { ...e, found: line != null, line: line ?? e.line };
    });
    const quoted = f.quote ? prdNorm.includes(norm(f.quote)) || Boolean(designNorm && designNorm.includes(norm(f.quote))) : null;
    return { ...f, evidence, quoted, shown: Boolean(quoted) || evidence.some((e) => e.found) };
  });
  return { ...report, items, implied, conflicts, fundamentals, unchecked, counts: countsOf(items), impliedCounts: countsOf(implied) };
}

export function countsOf(list) {
  const c = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, 0]));
  for (const x of list) c[x.status] = (c[x.status] ?? 0) + 1;
  return c;
}

/** The gaps: what differs from the PRD first, then missing, partial and not shown. */
export const GAPS = ['differs', 'missing', 'partial', 'not_shown'];
export const gapsOf = (res) => [...res.items, ...res.implied].filter((x) => GAPS.includes(x.status)).sort((a, b) => GAPS.indexOf(a.status) - GAPS.indexOf(b.status));

/** What changed since the last run, by the PRD quote (or the requirement, for implied ones). */
export function changesSince(res, prev) {
  if (!prev) return null;
  const key = (x) => norm(x.quote || x.requirement);
  const before = new Map([...prev.items, ...prev.implied].map((x) => [key(x), x.status]));
  const out = { better: [], worse: [] };
  const rank = { met: 3, not_code: 3, partial: 2, differs: 1, unclear: 1, not_shown: 1, missing: 0 };
  for (const x of [...res.items, ...res.implied]) {
    const was = before.get(key(x));
    if (was == null || was === x.status) continue;
    (rank[x.status] > rank[was] ? out.better : rank[x.status] < rank[was] ? out.worse : []).push({ id: x.id, requirement: x.requirement, was, now: x.status });
  }
  return out;
}

/** First-principles findings an agent can act on: design and implementation, shown by the code, high or medium. */
export const fixable = (res) => (res.fundamentals ?? []).filter((f) => f.layer !== 'requirements' && f.shown && f.severity !== 'low');

/** The request for an agent to close the gaps. */
export function gapsIntent(review, res) {
  const gaps = gapsOf(res);
  return [
    `Close the gaps a PRD review found between "${review.title}" and the code${review.ref ? ` at ${review.ref}` : ''}:`,
    '',
    ...gaps.map((x) => `- [${x.id}] ${STATUSES[x.status]}: ${x.requirement}${x.quote ? `\n  PRD: "${clip(x.quote, 300)}"` : ''}${x.status === 'differs' ? `\n  Expected: ${x.expected}\n  The code now: ${x.actual}${x.evidence.find((e) => e.found) ? ` (${x.evidence.find((e) => e.found).file}:${x.evidence.find((e) => e.found).line})` : ''}` : ''}${x.gap ? `\n  Missing: ${x.gap}` : ''}`),
    ...fixable(res).map((f) => `- [${f.id}] ${LAYERS[f.layer]}, ${f.principle}: ${f.finding}${f.evidence.find((e) => e.found) ? ` (${f.evidence.find((e) => e.found).file}:${f.evidence.find((e) => e.found).line})` : ''}${f.suggestion ? `\n  To do: ${f.suggestion}` : ''}`),
    '',
    'Do each in the way the code already does the like of it, with a test, and say in your brief how each can be seen to work. Where the code differs from the PRD, make it do what the PRD expects; if you think the PRD is wrong there, ask before changing it.',
  ].join('\n');
}

const mark = { met: '✅', differs: '≠', partial: '🟡', missing: '❌', unclear: '❔', not_code: '➖', not_shown: '⚠️' };
/** The checklist as Markdown, to copy or download. */
export function reportMarkdown(review, res) {
  const c = res.counts;
  const differ = [...res.items, ...res.implied].filter((x) => x.status === 'differs');
  const line = (x) => {
    const ev = x.evidence.map((e) => `\`${e.file}${e.line ? `:${e.line}` : ''}\`${e.found ? '' : ' (not found in the file)'}${e.what ? ` ${e.what}` : ''}`).join('; ');
    return [
      `- ${mark[x.status]} **${x.id} ${STATUSES[x.status]}**${x.claimed ? ` (the agent said ${STATUSES[x.claimed].toLowerCase()})` : ''}: ${x.requirement}`,
      x.quote ? `  - PRD${x.section ? ` (${x.section})` : ''}: "${x.quote}"${x.quoted === false ? ' (not found in the PRD as quoted)' : ''}` : null,
      ev ? `  - Evidence: ${ev}` : null,
      x.tests.length ? `  - Tests: ${x.tests.map((t) => `${t.name}${t.file ? ` (\`${t.file}\`)` : ''}`).join('; ')}` : null,
      x.status === 'differs' ? `  - PRD expects: ${x.expected}\n  - The code does: ${x.actual}` : null,
      x.gap ? `  - Missing: ${x.gap}` : null,
      x.check ? `  - To check: ${x.check}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  };
  return [
    `# PRD review: ${review.title}`,
    '',
    `${review.project}${review.ref ? ` at ${review.ref}` : ''}${res.headSha ? ` (${res.headSha.slice(0, 9)})` : ''} · ${c.met} met, ${c.differs} differ, ${c.partial} partial, ${c.missing} missing, ${c.not_shown} not shown, ${c.unclear} unclear, ${c.not_code} not for code`,
    '',
    res.summary,
    '',
    ...(differ.length || res.conflicts.length
      ? ['## Inconsistencies', '', ...differ.map(line), ...res.conflicts.map((k) => `- ↯ **The PRD contradicts itself**: ${k.what}\n${k.quotes.map((q, i) => `  - "${q}"${k.found[i] ? '' : ' (not found in the PRD as quoted)'}`).join('\n')}`), '']
      : []),
    '## The PRD',
    '',
    ...res.items.map(line),
    ...((res.fundamentals ?? []).length
      ? [
          '',
          '## From first principles',
          ...Object.entries(LAYERS).flatMap(([layer, label]) => {
            const list = res.fundamentals.filter((f) => f.layer === layer);
            return list.length
              ? ['', `### ${label}${layer === 'requirements' ? ' (for the PRD’s author)' : ''}`, '', ...list.map((f) => [`- **${f.id} ${SEVERITY[f.severity]}** · ${f.principle}: ${f.finding}${f.shown ? '' : ' (not shown: its quote or code was not found)'}`, f.quote ? `  - Says: "${f.quote}"` : null, f.evidence.length ? `  - Evidence: ${f.evidence.map((e) => `\`${e.file}${e.line ? `:${e.line}` : ''}\`${e.found ? '' : ' (not found in the file)'}${e.what ? ` ${e.what}` : ''}`).join('; ')}` : null, f.suggestion ? `  - To do: ${f.suggestion}` : null].filter(Boolean).join('\n'))]
              : [];
          }),
        ]
      : []),
    ...(res.unchecked.length ? ['', '## PRD lines no item checks', '', ...res.unchecked.map((l) => `- ${l.heading ? `${l.heading}: ` : ''}${l.text}`)] : []),
    ...(res.implied.length ? ['', '## Usually expected, not in the PRD', '', ...res.implied.map(line)] : []),
  ].join('\n');
}

/** PRD reviews: kept in the store, run one at a time by an agent of the project. */
export class PrdReviews {
  constructor({ manager, store, log = () => {}, read = readReport }) {
    this.manager = manager;
    this.store = store;
    this.log = log;
    this.read = read;
    this.checking = new Set();
    this.onFinished = (agent) => {
      if (agent?.hunting?.mode === 'prd') this.ingest(agent.id).catch((e) => this.log(`prd review: ${e.message}`));
    };
    manager.on('finished', this.onFinished);
    this.timer = setInterval(() => this.sweep().catch(() => {}), 60_000);
    this.timer.unref?.();
  }

  close() {
    this.manager.off('finished', this.onFinished);
    clearInterval(this.timer);
  }

  get reviews() {
    return (this.store.data.prdReviews ??= []);
  }

  must(id) {
    const r = this.reviews.find((x) => x.id === id);
    if (!r) throw err(404, 'No such PRD review');
    return r;
  }

  settings(input = {}, prev = {}) {
    const project = String(input.project ?? prev.project ?? '').trim().replace(/^@/, '');
    if (!project) throw err(400, 'Which project? (its shortcut)');
    if (!this.manager.resolveProject(project)) throw err(400, `No project @${project}; see agentmgr project ls`);
    const name = String(input.prdName ?? prev.prdName ?? '').trim();
    const prd = input.prd != null ? textOf(name, input.prd).trim() : prev.prd;
    if (!prd) throw err(400, 'Paste the PRD, or drop its file (text, Markdown or HTML)');
    if (prd.length > MAX_PRD_CHARS) throw err(400, `The PRD is too long (${prd.length} characters; up to ${MAX_PRD_CHARS})`);
    const ref = String(input.ref ?? prev.ref ?? '').trim();
    if (ref && !/^[\w./@^~-]+$/.test(ref)) throw err(400, 'The branch, tag or commit has characters a ref cannot have');
    const maxUsd = Number(input.maxUsd ?? prev.maxUsd ?? DEFAULT_MAX_USD);
    if (!(maxUsd >= 0.5 && maxUsd <= 100)) throw err(400, 'The cost limit is from $0.5 to $100');
    const title = clip(String(input.title ?? prev.title ?? '').trim() || prd.match(/^#\s+(.+)$/m)?.[1] || name.replace(/\.[^.]+$/, '') || 'PRD', 120);
    const design = input.design != null ? textOf(String(input.designName ?? ''), input.design).trim() : prev.design ?? '';
    if (design.length > MAX_PRD_CHARS) throw err(400, `The design document is too long (${design.length} characters; up to ${MAX_PRD_CHARS})`);
    return { project, prd, prdName: name || null, design: design || null, ref: ref || null, hint: clip(String(input.hint ?? prev.hint ?? '').trim(), 600) || null, maxUsd, title };
  }

  add(input) {
    const r = { id: crypto.randomBytes(4).toString('hex'), ...this.settings(input), runs: [], createdAt: now() };
    this.reviews.unshift(r);
    this.store.save();
    return r;
  }

  update(id, input) {
    const r = this.must(id);
    Object.assign(r, this.settings(input, r));
    this.store.save();
    return this.view(r);
  }

  remove(id) {
    const r = this.must(id);
    this.reviews.splice(this.reviews.indexOf(r), 1);
    this.store.save();
    return { ok: true };
  }

  running() {
    return this.store.list().find((a) => a.hunting?.mode === 'prd' && !a.hunting.ingestedAt && a.desired === 'running') ?? null;
  }

  /** Start a review (a new one from `input`, or `id` again). */
  start({ id, ...input } = {}) {
    const busy = this.running();
    if (busy) throw err(409, `A PRD review is running already (${busy.name}); one at a time`);
    const r = id ? this.must(id) : this.add(input);
    const agent = this.manager.create({
      project: r.project,
      intent: `PRD review: ${r.title}`,
      name: `prd-${r.title.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'review'}`,
      base: r.ref ?? undefined,
      worktree: true,
      hunting: { mode: 'prd', reviewId: r.id, prd: r.prd, design: r.design ?? null, ref: r.ref, hint: r.hint },
      planReview: false,
      acceptance: false,
      designDoc: false,
      demoPage: false,
      benchmarks: false,
    });
    this.manager.patch(agent.id, { budgetUsd: r.maxUsd });
    r.runs.unshift({ agentId: agent.id, at: now(), status: 'running' });
    r.runs.splice(MAX_RUNS);
    this.store.save();
    this.log(`prd review: ${r.title}: started ${agent.name}`);
    return { review: this.view(r), agent: { id: agent.id, name: agent.name } };
  }

  /** The agent is done: its report checked by the app and kept with the run. Safe to call again. */
  async ingest(agentId) {
    const agent = this.store.get(agentId);
    if (agent?.hunting?.mode !== 'prd' || agent.hunting.ingestedAt || this.checking.has(agentId)) return null;
    this.checking.add(agentId);
    try {
      const r = this.reviews.find((x) => x.id === agent.hunting.reviewId);
      const run = r?.runs.find((x) => x.agentId === agentId);
      const got = this.read(agentId);
      if (run) {
        if (!got) Object.assign(run, { status: 'failed', doneAt: now(), error: 'It wrote no review' });
        else {
          const root = agent.workdir ? fs.realpathSync(agent.workdir) : null;
          const res = verify(got, r.prd, root, r.design ?? '');
          const prev = r.runs.find((x) => x !== run && x.result)?.result ?? null;
          Object.assign(run, { status: 'done', doneAt: now(), result: res, since: changesSince(res, prev) });
        }
      }
      this.manager.patch(agentId, { hunting: { ...agent.hunting, ingestedAt: now() } });
      this.store.save();
      try {
        this.manager.stop(agentId);
      } catch {}
      this.log(`prd review: ${agent.name}: ${got ? `${got.items.length} items` : 'no review written'}`);
      return run ?? null;
    } finally {
      this.checking.delete(agentId);
    }
  }

  /**
   * A review agent that ended without being taken in (a restart), or that wrote its review and has
   * been quiet for a minute without saying it is done: taken in now.
   */
  async sweep(t = Date.now()) {
    for (const a of this.store.list()) {
      if (a.hunting?.mode !== 'prd' || a.hunting.ingestedAt) continue;
      const rt = this.manager.runtimes?.get(a.id);
      let wrote = 0;
      try {
        wrote = fs.statSync(prdPath(a.id)).mtimeMs;
      } catch {}
      const quiet = wrote && rt && !rt.busy && t - Math.max(wrote, rt.lastOutputAt ?? 0) > QUIET_MS;
      if (a.brief?.status === 'done' || (a.desired !== 'running' && !rt?.pty) || quiet) await this.ingest(a.id).catch(() => {});
    }
  }

  markdown(id) {
    const r = this.must(id);
    const res = r.runs.find((x) => x.result)?.result;
    if (!res) throw err(404, 'This review has no result yet');
    return reportMarkdown(r, res);
  }

  /** Start an agent on the gaps of the last result. */
  fixGaps(id) {
    const r = this.must(id);
    const res = r.runs.find((x) => x.result)?.result;
    if (!res) throw err(404, 'This review has no result yet');
    if (!gapsOf(res).length && !fixable(res).length) throw err(400, 'No gaps to close');
    const agent = this.manager.create({ project: r.project, intent: gapsIntent(r, res), name: `prd-gaps-${r.title.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 28)}`, base: r.ref ?? undefined });
    return { agent: { id: agent.id, name: agent.name } };
  }

  /** A review as listed: the PRD's length and start only (`full` for its whole text). */
  view(r, { full = false } = {}) {
    const a = r.runs[0]?.agentId ? this.store.get(r.runs[0].agentId) : null;
    const { prd, design, ...rest } = r;
    return {
      ...rest,
      prdChars: prd.length,
      designChars: design?.length ?? 0,
      ...(full ? { prd, design } : { prdStart: clip(prd, 200) }),
      running: Boolean(a && a.hunting?.mode === 'prd' && !a.hunting.ingestedAt && a.desired === 'running'),
    };
  }

  get(id) {
    return this.view(this.must(id), { full: true });
  }

  list() {
    return { reviews: this.reviews.map((r) => this.view(r)), statuses: STATUSES, kinds: KINDS, layers: LAYERS, severities: SEVERITY, running: this.running() ? { id: this.running().id, name: this.running().name } : null };
  }
}
