// Traceability: one agent's work from what was asked to what it achieved, as one chain to follow or
// hand to someone who audits it. The requirement trace (trace.js) follows each point of what done
// means to the scorecard and the recorded checks; this puts it between the request (and its ticket)
// and what came after: the changed files and tests each point's evidence names, the changed files no
// point names, the pull request with its checks, and the outcome read after it shipped (outcome.js).
//
// Joined from what the app already keeps; no model is called. A point is linked to a file only when
// its evidence or its recorded checks name it.
import { traceLine } from './trace.js';
import { changeLine, VERDICT_LABEL } from './outcome.js';

export const TEST_FILE = /(^|\/)(tests?|__tests__|spec|specs|e2e)\/|[._-](test|spec)\.[a-z]+$|_test\.go$|Tests?\.(java|kt|cs)$|(^|\/)test_[^/]*\.py$/i;
const lower = (s) => String(s ?? '').toLowerCase();

/** Whether `text` names `file`: its path, or its file name standing as a word. */
export function namesFile(text, file) {
  const t = lower(text);
  if (t.includes(lower(file))) return true;
  const b = lower(file.split('/').pop());
  if (b.length < 4) return false;
  for (let at = t.indexOf(b); at !== -1; at = t.indexOf(b, at + 1)) {
    if (!/[\w-]/.test(t[at - 1] ?? ' ') && !/[\w-]/.test(t[at + b.length] ?? ' ')) return true;
  }
  return false;
}

/**
 * The chain. `trace` is traceOf's result; `files` the changed paths; `prs` its own pull requests;
 * `issue` its ticket ({ key, url, title }) or null; `outcome` Outcomes.view's result or null.
 */
export function chainOf({ agent, trace, files = [], prs = [], issue = null, outcome = null }) {
  const rows = (trace?.rows ?? []).map((r) => {
    const said = [r.evidence, ...r.proof.map((p) => `${p.title} ${p.command ?? ''}`)].join('\n');
    const linked = files.filter((f) => namesFile(said, f));
    return { ...r, code: linked.filter((f) => !TEST_FILE.test(f)), tests: linked.filter((f) => TEST_FILE.test(f)) };
  });
  const named = new Set(rows.flatMap((r) => [...r.code, ...r.tests]));
  const untraced = rows.length ? files.filter((f) => !named.has(f)) : [];
  const own = prs.filter((p) => p.source !== 'mentioned');
  const o = outcome && ['agreed', 'proposed'].includes(outcome.status) ? outcome : null;
  const gaps = [];
  if (!rows.length) gaps.push('Nothing to trace to: no points agreed as what done means, and no scorecard criteria');
  for (const r of rows) if (r.gap) gaps.push(`${r.id}: ${r.gap}`);
  if (untraced.length) gaps.push(`${untraced.length} changed file${untraced.length === 1 ? '' : 's'} no point names`);
  if (!own.length) gaps.push('No pull request yet');
  if (o?.verdict === 'not_achieved') gaps.push(`The outcome was not achieved: ${changeLine(o.baseline, o.after)} against ${o.op} ${o.target}`);
  return {
    id: agent.id,
    name: agent.name,
    request: { intent: String(agent.intent ?? ''), issue },
    source: trace?.source ?? 'none',
    summary: traceLine(trace),
    rows,
    changes: { files: files.length, tests: files.filter((f) => TEST_FILE.test(f)).length, untraced },
    prs: own.map((p) => ({ url: p.url, number: p.number ?? null, title: p.title ?? null, state: p.state ?? null, checks: p.checks ?? null, review: p.reviewDecision ?? null })),
    outcome: o,
    gaps,
  };
}

const MARK = { met: '✅', not_met: '❌', unverified: '❔', unscored: '⏳' };

/** The chain as Markdown, for an audit, a pull request or a status update. */
export function chainMarkdown(c) {
  const iss = c.request.issue;
  const out = [`# Traceability: ${c.name}`, '', '## 1. Request', ''];
  out.push(iss ? `Ticket: ${iss.url ? `[${iss.key}](${iss.url})` : iss.key}${iss.title ? `: ${iss.title}` : ''}` : 'No ticket.', '', `> ${c.request.intent.replace(/\s+/g, ' ').slice(0, 600)}`, '');
  out.push('## 2. What done means', '');
  if (!c.rows.length) out.push('Not agreed, and no scorecard criteria.', '');
  else out.push(`${c.source === 'agreed' ? 'Agreed with you' : "The scorecard's criteria"}. ${c.summary}.`, '');
  for (const r of c.rows) {
    out.push(`- ${MARK[r.status] ?? ''} **${r.id}** ${r.text}`);
    if (r.evidence) out.push(`  - Evidence: ${r.evidence}`);
    if (r.code.length) out.push(`  - Code: ${r.code.map((f) => `\`${f}\``).join(', ')}`);
    if (r.tests.length) out.push(`  - Tests: ${r.tests.map((f) => `\`${f}\``).join(', ')}`);
    for (const p of r.proof) out.push(`  - Check: ${p.command ? `\`${p.command}\`${p.exit === null || p.exit === undefined ? '' : ` (exit ${p.exit})`}${p.rerun ? `, ${p.rerun === 'same' ? 'same result run again' : 'a different result run again'}` : ''}` : `by reading: ${p.title}`}`);
    if (r.gap) out.push(`  - **Gap:** ${r.gap}`);
  }
  out.push('', '## 3. Changes', '', `${c.changes.files} file${c.changes.files === 1 ? '' : 's'} changed, ${c.changes.tests} of them tests.`);
  if (c.changes.untraced.length) out.push('', 'No point names these:', ...c.changes.untraced.slice(0, 40).map((f) => `- \`${f}\``));
  out.push('', '## 4. Pull request', '');
  if (!c.prs.length) out.push('None yet.');
  for (const p of c.prs) out.push(`- [${p.number ? `#${p.number}` : p.url}](${p.url})${p.title ? ` ${p.title}` : ''} (${lower(p.state || 'unknown')}${p.checks ? `, checks ${lower(typeof p.checks === 'string' ? p.checks : p.checks.state ?? 'reported')}` : ''})`);
  out.push('', '## 5. Outcome', '');
  const o = c.outcome;
  if (!o) out.push('Not measured.');
  else if (o.status === 'proposed') out.push(`Proposed, not agreed: ${o.what}, target ${o.op} ${o.target}.`);
  else {
    out.push(`${o.what}: target ${o.op} ${o.target}, read ${o.days} day${o.days === 1 ? '' : 's'} after it merged.`);
    out.push(`Before: ${o.baseline ? o.baseline.value ?? 'no number' : 'not read'}. After: ${o.after ? o.after.value ?? 'no number' : 'not read yet'}.`);
    if (o.verdict) out.push(`**${VERDICT_LABEL[o.verdict]}**${o.after?.value !== null && o.after?.value !== undefined ? `: ${changeLine(o.baseline, o.after)}` : ''}`);
  }
  if (c.gaps.length) out.push('', '## Gaps', '', ...c.gaps.map((g) => `- ${g}`));
  return `${out.join('\n')}\n`;
}
