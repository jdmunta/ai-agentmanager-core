// Ways of thinking an agent applies to its work: critical thinking (what it rests on, and what
// would prove it wrong), systems thinking (what else it touches, the loops, where it breaks first)
// and thinking differently (the outcome behind the ask, another way, the leverage). Ticked in New
// agents, they go in the agent's instructions for the whole task. On an agent already running,
// Think reviews its work so far with them in a separate one-off call (like Explain: its session
// is not touched), and Send to the agent asks it to weigh what the review suggests in its session.
// `"lenses": ["critical"]` in config.json ticks some for every agent you start yourself.

export const LENSES = {
  critical: {
    label: 'Critical thinking',
    short: 'Critical',
    title: 'What it rests on, what would prove it wrong, what was checked and what was only assumed',
    agent: [
      'Name the assumptions the request and your plan rest on, and check the risky ones against the code, data or docs instead of taking them as given.',
      'Look for what would prove your approach wrong, and weigh the strongest other reading of the request or other approach.',
      'Keep apart what you verified (and how) from what you inferred.',
    ],
    review: [
      '### Critical thinking',
      '- **Rests on:** the 2 to 4 assumptions the work depends on, each marked checked (with how) or assumed.',
      '- **Weak spots:** claims or results without evidence, and tests that would pass even if it were wrong.',
      '- **Strongest objection:** the best case against the approach or against how the request was read.',
    ],
  },
  systems: {
    label: 'Systems thinking',
    short: 'Systems',
    title: 'What else it touches, the loops and second-order effects, where it breaks first',
    agent: [
      'Map what the change touches beyond the lines you edit: callers, data and its shape, jobs, other services, the people who use it and those who run it.',
      'Follow the effects past the first one: retries, caches, queues, load, timing, and how it behaves at scale and over time.',
      'Find where it would break first, and fix causes, not symptoms.',
    ],
    review: [
      '### Systems thinking',
      '- **Touches:** what depends on the changed parts, beyond the files edited.',
      '- **Loops and knock-on effects:** what it changes further away or later (load, retries, caches, data, people, operations).',
      '- **Breaks first:** the weakest point, and what would show it.',
    ],
  },
  strategic: {
    label: 'Thinking differently',
    short: 'Differently',
    title: 'The outcome behind the ask, a different way to get it, and what gives the most for the least',
    agent: [
      'Before building, say what the request is for: the outcome behind it.',
      'Weigh at least one different way to that outcome: invert the problem, remove instead of add, change the constraint, or reuse what exists.',
      'Prefer what gives most of the value for the least, and what it makes easier later. If another direction is clearly better, ask before taking it instead of switching quietly.',
    ],
    review: [
      '### Thinking differently',
      '- **For:** the outcome behind the request, in one sentence.',
      '- **Another way:** a different approach to that outcome, and what it would gain or lose.',
      '- **Leverage:** what gives most of the value for the least, and what the current path makes easier or harder later.',
    ],
  },
};
export const LENS_KEYS = Object.keys(LENSES);

/** The lenses named (keys or labels, any case; a list or "a,b"), known ones only, in their order. */
export function cleanLenses(input) {
  if (input == null || input === '') return [];
  const raw = (Array.isArray(input) ? input : String(input).split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const out = new Set();
  for (const r of raw) {
    if (r === 'all') LENS_KEYS.forEach((k) => out.add(k));
    else {
      const k = LENS_KEYS.find((key) => key === r || LENSES[key].short.toLowerCase() === r || LENSES[key].label.toLowerCase() === r || (key === 'strategic' && r === 'different'));
      if (!k) throw Object.assign(new Error(`No lens named ${r} (one of ${LENS_KEYS.join(', ')}, or all)`), { status: 400 });
      out.add(k);
    }
  }
  return LENS_KEYS.filter((k) => out.has(k));
}

export const lensText = (keys) => keys.map((k) => `${LENSES[k].label}:\n${LENSES[k].agent.map((l) => `- ${l}`).join('\n')}`).join('\n\n');

/** The instruction for an agent started with these lenses. */
export function lensesPrompt(keys) {
  if (!keys?.length) return '';
  return [
    'Think this task through with these, while you plan and again before you call it done:',
    '',
    lensText(keys),
    '',
    'In your final summary, say in a line or two what this changed: an assumption that turned out wrong, an effect you handled, a different way you took or proposed. Say so if it changed nothing.',
  ].join('\n');
}

/** The one-off review of an agent's work so far with these lenses (context as for Explain). */
export function thinkPrompt({ intent, status, digest, repo, briefMarkdown }, keys) {
  return [
    "You are reviewing an AI coding agent's work so far for a busy engineer, with the ways of thinking below. Use",
    'only the context (its conversation, actions and repository changes). Be specific to this task: name files,',
    'parts and results. No generic advice.',
    '',
    'Write Markdown with exactly these sections:',
    '',
    ...keys.flatMap((k) => [...LENSES[k].review, '']),
    '### What to do differently',
    'A numbered list of at most 5 concrete changes, most valuable first, each one line the agent could act on.',
    'Write "Nothing: the approach holds." when there is none worth making.',
    '',
    'Rules: when the context is too thin to judge a point, say so instead of guessing. No preamble. Keep it under',
    'about 450 words.',
    '',
    '<agent_status>',
    status,
    '</agent_status>',
    '<intent>',
    intent || '(none)',
    '</intent>',
    '<conversation>',
    digest || '(no session yet)',
    '</conversation>',
    '<repository>',
    repo || '(no changes yet)',
    '</repository>',
    '<brief>',
    briefMarkdown || '(none yet)',
    '</brief>',
  ].join('\n');
}

/** "What to do differently" from a review, as its lines; [] when it says nothing to change. */
export function suggestionsOf(markdown) {
  const part = String(markdown ?? '').split(/^###\s+What to do differently\s*$/im)[1];
  if (!part) return [];
  return part
    .split(/^###\s/m)[0]
    .split('\n')
    .map((l) => l.match(/^\s*(?:\d+[.)]|[-*])\s+(.+)/)?.[1]?.trim())
    .filter(Boolean)
    .slice(0, 5);
}

/** What Send to the agent says: the lenses to apply now, and the review's suggestions when there is one. */
export function lensMessage(keys, markdown = null) {
  const ideas = suggestionsOf(markdown);
  return [
    `Step back and look at your work so far with ${keys.length === 1 ? 'this' : 'these'}:`,
    '',
    lensText(keys),
    ...(ideas.length ? ['', 'A separate review of your work suggested:', ...ideas.map((s, i) => `${i + 1}. ${s}`)] : []),
    '',
    ideas.length
      ? 'Check each against the code before acting. Make the ones that hold up, say which you are not making and why, and ask me first if one changes the direction of the task.'
      : 'Say what this changes, make the changes that hold up, and ask me first if one changes the direction of the task.',
  ].join('\n');
}
