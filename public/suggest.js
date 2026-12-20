// New agents' suggestion: one agent, specialists or a big task, from the words of the request. Plain
// rules, run here as you type: nothing is sent anywhere, it says why, and you choose.

const SIGNS = [
  ['security', /\b(auth\w*|log-?ins?|sign[ -]?ins?|sso|oauth|passwords?|passkeys?|tokens?|secrets?|permissions?|roles?|encrypt\w*|pii|personal data|payments?|upload\w*)\b/i, 'sign-in, data or payments'],
  ['performance', /\b(slow\w*|fast\w*|latency|performance|throughput|p9[59]|memory|cach\w+|load|scal(e|es|ing|able)|millions?)\b/i, 'speed or load'],
  ['data', /\b(migrat\w+|schemas?|databases?|tables?|columns?|sql|postgres|mysql|sqlite|index(es)?|backfill\w*|transactions?)\b/i, 'the database'],
  ['api', /\b(apis?|endpoints?|rest|graphql|grpc|webhooks?|sdk|contracts?|versioning|backwards?[ -]compatib\w+)\b/i, 'an API others call'],
  ['ux', /\b(ui|ux|screens?|pages?|forms?|buttons?|checkout|dashboards?|onboarding|accessib\w+|mobile|wording)\b/i, 'what people see'],
  ['reliability', /\b(retr(y|ies)|timeouts?|outages?|queues?|fail-?overs?|rollbacks?|rollouts?|deploy\w*|monitor\w*|alerts?|concurren\w+|race conditions?)\b/i, 'failures or rollout'],
];
const WIDE = /\b(rewrite|re-?architect|port|redesign|overhaul|replace|migrate)\b[^.]{0,40}\b(everything|codebase|platform)\b|\b(whole|entire) (app|codebase|platform|system|project)\b/i;

/** → { setup: 'one' | 'specialists' | 'big', roles, why }, or null when there is too little to go on. */
export function suggestSetup(text) {
  const t = String(text ?? '').trim();
  if (t.length < 30) return null;
  const parts = t.split('\n').filter((l) => /^\s*([-*•]|\d+[.)])\s+\S/.test(l)).length;
  if (parts >= 5 || WIDE.test(t)) return { setup: 'big', roles: [], why: parts >= 5 ? `it lists ${parts} parts that can be built at the same time` : 'it reaches across the whole project' };
  const hits = SIGNS.filter(([, re]) => re.test(t));
  // Two areas in one sentence are still one agent's work; three, or two in a longer request, are not.
  if (hits.length >= 3 || (hits.length === 2 && t.length >= 160)) {
    const top = hits.slice(0, 4);
    const words = top.map(([, , w]) => w);
    return { setup: 'specialists', roles: top.map(([k]) => k), why: `it touches ${words.slice(0, -1).join(', ')} and ${words.at(-1)}` };
  }
  return { setup: 'one', roles: [], why: 'it looks like one focused change' };
}
