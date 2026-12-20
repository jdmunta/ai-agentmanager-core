// Specialists: a way for a team (teams.js) to run. Two to five agents, each with one speciality,
// study the problem at the same time; a lead puts what they found into one plan, saying where they
// disagree; you approve it; the lead builds it alone; then the same specialists check the result,
// at the same time again. Only the lead changes the project, so there is nothing to merge.
// Here: the ready-made roles, the checks on those you write, and what each agent is told.

const err = (status, message) => Object.assign(new Error(message), { status });

export const MIN_SPECIALISTS = 2;
export const MAX_SPECIALISTS = 5;
const MAX_SAVED = 20;

/** key → what it is called, a line for the form, and what it looks at. */
export const SPECIALISTS = {
  security: { label: 'Security', hint: 'Untrusted input, sign-in, secrets, permissions', focus: 'where untrusted input comes in and how far it gets, sign-in and permissions, secrets and personal data, unsafe defaults, and what an attacker would try first' },
  performance: { label: 'Performance', hint: 'Slow paths, load, memory, cost', focus: 'the slow and hot paths, what grows with data or users, queries and calls in loops, memory, caching, and what it costs to run. Measure where you can, and say what you only estimated' },
  data: { label: 'Data', hint: 'Schema, migrations, queries, consistency', focus: 'the data model, migrations and how to roll them back, existing rows, queries and indexes, transactions and consistency, and what is lost or wrong when something stops halfway' },
  api: { label: 'API', hint: 'Contracts, callers, compatibility', focus: 'the contracts between parts: routes, types, errors, versions, who calls them today and what would break for them, and the smallest interface that does the job' },
  ux: { label: 'User experience', hint: 'Flows, wording, states, accessibility', focus: 'what the person using it sees and does: the steps, wording, empty, loading and error states, phones and keyboards, accessibility, and what would confuse them' },
  reliability: { label: 'Reliability', hint: 'Failures, retries, rollout, monitoring', focus: 'what happens when a part is slow, down or called twice: timeouts, retries, partial failure, concurrency, rollout and rollback, and how anyone would notice it is broken' },
  testing: { label: 'Testing', hint: 'What to test, edge cases, flaky tests', focus: 'what has to be proved and how: the edge cases, which level of test each needs, what the existing tests miss, and tests that would pass even if the code were wrong' },
  docs: { label: 'Docs', hint: 'What users and the next developer need', focus: 'what users, operators and the next developer have to know: which documents, examples, messages and comments change, and what is already wrong in them' },
};

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** A role you wrote: a name and what it looks at. */
export function cleanRole(input = {}) {
  const label = line(input.label ?? input.name, 40);
  const focus = line(input.focus, 600);
  const key = slug(label);
  if (!key) throw err(400, 'A role needs a name');
  if (SPECIALISTS[key]) throw err(400, `${SPECIALISTS[key].label} is a ready-made role; give yours another name`);
  if (focus.length < 8) throw err(400, `Say what ${label} looks at`);
  return { key, label, focus, own: true };
}

/**
 * The specialists chosen for a team: ready-made keys, saved roles of yours, or new ones
 * ({ name, focus }), each with a model and engine of its own when given. → [{ key, label, focus, model, engine, own }]
 */
export function cleanSpecialists(input, saved = []) {
  const raw = (Array.isArray(input) ? input : String(input ?? '').split(',')).filter((x) => (typeof x === 'string' ? x.trim() : x));
  const out = raw.map((x) => {
    const o = typeof x === 'string' ? { key: x.trim() } : x;
    const want = String(o.key ?? '').toLowerCase();
    const known = SPECIALISTS[want] ? { key: want, ...SPECIALISTS[want] } : saved.find((r) => r.key === want);
    if (!known && !o.focus) throw err(400, `No specialist "${o.key ?? o.name ?? ''}" (one of ${[...Object.keys(SPECIALISTS), ...saved.map((r) => r.key)].join(', ')})`);
    const r = known ?? cleanRole(o);
    return { key: r.key, label: r.label, focus: r.focus, own: Boolean(r.own), model: line(o.model, 80) || null, engine: line(o.engine, 40) || null };
  });
  const twice = out.find((r, i) => out.findIndex((x) => x.key === r.key) !== i);
  if (twice) throw err(400, `${twice.label} is in there twice`);
  if (out.length < MIN_SPECIALISTS || out.length > MAX_SPECIALISTS) throw err(400, `Pick ${MIN_SPECIALISTS} to ${MAX_SPECIALISTS} specialists`);
  return out;
}

/** Your saved roles with those of `picked` that you wrote, the latest wording kept. */
export function rememberRoles(saved = [], picked) {
  const own = picked.filter((r) => r.own).map(({ key, label, focus }) => ({ key, label, focus, own: true }));
  return [...own, ...saved.filter((r) => !own.some((o) => o.key === r.key))].slice(0, MAX_SAVED);
}

const HANDOFF = (dir) =>
  `How the team works: you hand off through Markdown files in the team folder ${dir}. Each message tells you which files to read and which file to write. ` +
  'Write that file only when you are finished, and end it with a line "verdict: <word>" using one of the words you are given; ' +
  'AI Agent Manager reads that line and passes the work on. Then stop and wait: a message comes when it is your turn again. ' +
  "Don't edit other members' files, and don't watch the folder or wait for the others yourself. " +
  'Questions for the other members go in your file; questions only the person can answer go in your questions file, as usual.';

/** Instructions every launch of a member gets (an appended system prompt). `key`: the specialist's; null: the lead. */
export function specialistPrompt(team, key, dir) {
  const all = team.settings.specialists;
  const me = all.find((r) => r.key === key);
  const names = all.map((r) => r.label).join(', ');
  if (!me) {
    return [
      `You lead a small team of AI agents solving one problem: ${names}, and you. They study the problem at the same time, each for their own speciality. You put what they found into one plan; when the person has approved it you build it, alone; then they check what you built.`,
      'In the plan, decide: take what matters for this request, leave out what does not, and say so. Where two of them pull in different directions, say who wants what, what you chose and why. ' +
        "Do not change any project files before you are told the plan is approved, and don't push or open a pull request until you are told to. " +
        'When a check comes back, fix every [must] item and the [should] items that make sense, or say in your notes why one is wrong.',
      HANDOFF(dir),
    ].join('\n\n');
  }
  return [
    `You are the ${me.label} specialist on a small team of AI agents solving one problem: ${names}, and a lead who builds it.`,
    `Your speciality: ${me.focus}. Look at the problem and the code only for that, and go deep: the others cover the rest. Check claims against the code, with file and line references, and keep apart what you verified from what you assume. ` +
      'A short file with the few points that matter is better than a long one; say so plainly when there is little to say.',
    'Never change the project: no edits, no commits, no installs, no switching branches. The others read the same working copy at the same moment, so run only what leaves it as it is; put anything you need to write in the team folder or a temporary folder.',
    HANDOFF(dir),
  ].join('\n\n');
}

export const studyText = (file) =>
  `Study the problem and the code for your speciality. Write to ${file}: what you found (with file and line references), what the solution has to do, each marked [must], [should] or [nit], the risks, and how you will check the result. End it with "verdict: ready".`;

export const planText = (studies, file, { prev = null, note = null } = {}) =>
  `${prev ? `The person read your plan (${prev}) and wants it changed:\n${note}\n\nThe studies are still in:` : 'The specialists finished their studies:'}\n${studies.map(([label, f]) => `- ${label}: ${f}`).join('\n')}\n\n` +
  `${prev ? 'Write the new plan' : 'Read them all, and the code where you need to, then write one plan'} to ${file}, short enough for the person to read in a few minutes, with these sections:\n` +
  '"## What we will do": the steps, in order, with the files to change and how each is tested.\n' +
  '"## Where the specialists disagree": who wants what, what you chose and why, or "Nowhere".\n' +
  '"## Left out": what they raised that the plan does not take on, and why, or "Nothing".\n' +
  '"## For you to decide": only what the person has to choose, each with your default, or "Nothing". Ask it only here, not in your questions file too: they answer it with the plan.\n' +
  'Do not change any project files yet: the person approves the plan first. End it with "verdict: ready".';

export const buildText = (plan, file, { note = null, testCommand = null } = {}) =>
  `The person approved the plan: ${plan}.${note ? `\n\nFrom the person:\n${note}\n\n` : ' '}Build it in this working copy and commit on the current branch with clear messages. Don't push or open a pull request yet. ` +
  `Run the project's tests${testCommand ? ` (${testCommand})` : ''} and fix what fails. Then write your notes to ${file}: what changed (files), anything done differently from the plan and why, and the test commands you ran with their results. End them with "verdict: done", or "verdict: blocked" with the reason.`;

export const checkText = ({ plan, notes, study, file, diff, before = null }) =>
  `The lead built round ${notes.round}: notes in ${notes.file}; the approved plan is ${plan}; your study is ${study}. ${before ? `Your last check is ${before}: see whether its points were addressed, and whether the fixes broke anything new. ` : ''}` +
  `Check the change (${diff}) for your speciality only, against the plan: what the plan left out on purpose is not a fault. Number your points and mark each [must], [should] or [nit], with file and line. Write to ${file}, ending with "verdict: approve" when no [must] point is left, or "verdict: changes".`;

/** The points a check leaves open: its [must] and [should] items, each on one line, without the mark-up. */
export function openPoints(text) {
  return String(text ?? '')
    .split('\n')
    .map((l) => l.match(/^\s*(?:(?:\d+[.)]|[-*])\s+)?\**\[(must|should)\]\**\s*(\S.*)$/i))
    .filter(Boolean)
    .map(([, level, rest]) => ({ level: level.toLowerCase(), text: line(rest.replace(/\*\*/g, ''), 400) }));
}
