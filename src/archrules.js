// Architecture rules: one component must not use another ("the UI never calls the store directly"),
// set by you in Architecture → Logical, per project. A link the code shows from one to the other
// breaks the rule: shown in Architecture and on a pull request's What it changes (Land, Reviews),
// told to agents in their instructions, and to an agent whose changes add one when it says it is
// done. Components are the Logical view's (named by Find components with AI, or the top folders).

export const MAX_RULES = 30;
const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

/** A list of rules as sent -> [{ id, from, to, fromName, toName, why }], or a 400. */
export function cleanRules(list) {
  if (!Array.isArray(list)) throw err(400, 'rules is a list of { from, to, why }');
  const out = [];
  for (const r of list) {
    const from = clip(r?.from, 200);
    const to = clip(r?.to, 200);
    if (!from || !to) throw err(400, 'Each rule names the component that must not use another (from) and that one (to)');
    if (from === to) throw err(400, 'A component may use itself');
    const id = `${from}>${to}`;
    if (out.some((x) => x.id === id)) continue;
    out.push({ id, from, to, fromName: clip(r.fromName, 120) || from, toName: clip(r.toName, 120) || to, why: clip(r.why, 300) });
  }
  if (out.length > MAX_RULES) throw err(400, `At most ${MAX_RULES} rules per project`);
  return out;
}

/** The links (from the code, not guessed) that break a rule: [{ rule, from, to, found }]. */
export function ruleBreaks(rules = [], edges = []) {
  const out = [];
  for (const e of edges) {
    if (e.guessed) continue;
    const rule = rules.find((r) => r.from === e.from && r.to === e.to);
    if (rule) out.push({ rule: rule.id, from: e.from, to: e.to, found: e.found ?? '' });
  }
  return out;
}

const said = (r) => `${r.fromName} must not use ${r.toName}${r.why ? ` (${r.why})` : ''}`;

/** For an agent's instructions. */
export function rulesPrompt(rules = []) {
  if (!rules.length) return '';
  return `Architecture rules of this project, set by the person you work for. Don't add a dependency that breaks one (an import, a call to its routes, a use of what it owns); if the task seems to need one, ask first:\n${rules.map((r) => `- ${said(r)}`).join('\n')}`;
}

/** What an agent is told when its changes add links that break rules. */
export function breakMessage(rules, breaks) {
  const lines = breaks.map((b) => {
    const r = rules.find((x) => x.id === b.rule);
    return `- ${r ? said(r) : `${b.from} must not use ${b.to}`}: your changes add this link${b.found ? ` (${b.found})` : ''}.`;
  });
  return `Your changes break the project's architecture rules:\n${lines.join('\n')}\nRework them so the link isn't needed, or, if it truly is, say why so the person can change the rule.`;
}
