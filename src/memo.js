// Memo first: before anything is built, the agent drafts a one-page memo (what it is and why, who
// it is for, what it is not, what done looks like, the smallest proof) and waits. The person edits
// it and agrees. Then, when asked for, a prototype: only the smallest proof, by a time limit, and
// a decision by the person: continue, change, or stop. Off unless asked for ("memoFirst" in config).
//
// The agreed memo is kept by the app. What done looks like and what it is not become the agreed
// acceptance points (acceptance.js), so the review scorecard reports each, and something the memo
// ruled out shows as not met. While a prototype is not decided on, the app neither opens its pull
// request nor merges it.
//
// The top is pure (reading, cleaning, the messages); class Memos keeps the state on the agent:
//   agent.memo      { status: writing | review | changes | agreed, wait, memo, updatedAt, agreedAt, rounds }
//   agent.prototype { minutes, status: memo | building | review | continue | stop, startedAt, dueAt, timeUpAt, report, decision, rounds }
import fs from 'node:fs';
import path from 'node:path';
import { briefDir } from './brief.js';
import { held } from './hold.js';

export const MEMO_FILE = 'MEMO.md';
export const PROTOTYPE_FILE = 'PROTOTYPE.md';
export const memoPath = (id) => path.join(briefDir(id), MEMO_FILE);
export const prototypePath = (id) => path.join(briefDir(id), PROTOTYPE_FILE);

const fail = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => tidy(s).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, '').replace(/\s+/g, ' ').trim();

/** The memo's parts, in order. `max`: at most this many lines (done, proof and not fit the 12 acceptance points). */
export const SECTIONS = [
  { key: 'what', title: 'What and why' },
  { key: 'who', title: 'Who it is for' },
  { key: 'not', title: 'What it is not', max: 6 },
  { key: 'done', title: 'Done looks like', max: 6 },
  { key: 'proof', title: 'Smallest proof', max: 6 },
  { key: 'features', title: 'Core features', max: 6 },
  { key: 'custom', title: 'Is custom code needed' },
  { key: 'questions', title: 'Questions for you', max: 6 },
];
export const MAX_LINE = 280;
const MAX_TEXT = 2000;
export const NOT_PREFIX = 'Left out, as agreed: ';

/** "## Title" sections of a Markdown file: Map of lower-case title -> body. */
function sectionsOf(text) {
  const out = new Map();
  let cur = null;
  for (const line of String(text ?? '').slice(0, 100_000).split('\n')) {
    const h = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) out.set((cur = h[1].toLowerCase().replace(/[?:.]+$/, '')), []);
    else if (cur) out.get(cur).push(line);
  }
  return new Map([...out].map(([k, v]) => [k, v.join('\n').trim()]));
}

/** The lines of a list; wrapped lines joined. A part written as plain text is one line per paragraph. */
function listOf(body) {
  const out = [];
  let open = false;
  for (const line of String(body ?? '').split('\n')) {
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX~!]\]\s*)?(.*)$/.exec(line);
    if (item) out.push(item[1]);
    else if (!line.trim()) open = false;
    else if (open) out[out.length - 1] += ` ${line}`;
    else out.push(line);
    if (line.trim()) open = true;
  }
  return out.map(tidy).filter((t) => /[\p{L}\p{N}]/u.test(t) && !/^(none|n\/a|nothing)\.?$/i.test(t));
}

/** MEMO.md as { what, who, not, done, proof, features, custom, questions }, or null when it has none of it. */
export function parseMemo(text) {
  const s = sectionsOf(text);
  const memo = {};
  for (const { key, title, max } of SECTIONS) {
    const body = s.get(title.toLowerCase()) ?? '';
    memo[key] = max ? listOf(body).map((l) => l.slice(0, MAX_LINE)).slice(0, max) : body.slice(0, MAX_TEXT);
  }
  return SECTIONS.some(({ key }) => memo[key].length) ? memo : null;
}

/** What the person sends, over what the agent drafted. Throws when a line or a part is too long, or too many. */
export function cleanMemo(input, draft = null) {
  if (input != null && (typeof input !== 'object' || Array.isArray(input))) throw fail(400, 'memo must be an object of its parts');
  const memo = {};
  for (const { key, title, max } of SECTIONS) {
    const v = input?.[key] ?? draft?.[key] ?? (max ? [] : '');
    if (!max) {
      memo[key] = String(v).trim();
      if (memo[key].length > MAX_TEXT) throw fail(400, `"${title}" is at most ${MAX_TEXT} characters`);
      continue;
    }
    const seen = new Set();
    memo[key] = (Array.isArray(v) ? v.map(tidy) : listOf(v)).filter((l) => l && !seen.has(norm(l)) && seen.add(norm(l)));
    if (memo[key].length > max) throw fail(400, `"${title}" takes at most ${max} lines: keep the ones that matter`);
    if (memo[key].some((l) => l.length > MAX_LINE)) throw fail(400, `A line in "${title}" is at most ${MAX_LINE} characters: split it`);
  }
  return memo;
}

/** The parts still needed before the memo can be agreed on. */
export function missingParts(memo, { prototype = false } = {}) {
  const need = ['what', 'who', 'done', ...(prototype ? ['proof'] : [])];
  return SECTIONS.filter((s) => need.includes(s.key) && !memo?.[s.key]?.length).map((s) => s.title);
}

export function memoText(memo, name = '', { questions = true } = {}) {
  const out = [`# Memo${name ? `: ${tidy(name)}` : ''}`];
  for (const { key, title, max } of SECTIONS) {
    if (!memo[key]?.length || (key === 'questions' && !questions)) continue;
    out.push(`## ${title}`, max ? memo[key].map((l) => `- ${l}`).join('\n') : memo[key]);
  }
  return `${out.join('\n')}\n`;
}

/** The points the work is checked against: the proof while it is a prototype, else what done looks like; and what it is not. */
export function memoPoints(memo, draft = null, { proof = false } = {}) {
  const theirs = new Set([...(draft?.done ?? []), ...(draft?.proof ?? []), ...(draft?.not ?? [])].map(norm));
  const lines = [...(proof ? memo.proof : memo.done).map((l) => [l, l]), ...memo.not.map((l) => [l, `${NOT_PREFIX}${l.replace(/^(?:it(?: is|'s) )?not (?:an? |the )?(?=\S)/i, '')}`])];
  return lines.map(([raw, text], i) => ({ id: `A${i + 1}`, text, from: theirs.has(norm(raw)) ? 'agent' : 'you' }));
}

/** What the memo says to build, for the scope fence (fence.js); what it rules out must not count as in scope. */
export const memoScope = (memo) => (memo ? [memo.what, ...memo.done, ...memo.proof, ...memo.features].join('\n') : '');
/** Text (a spec, the agreed points) without the points that say what was left out. */
export const withoutLeftOut = (text) => String(text).split('\n').filter((l) => !l.includes(NOT_PREFIX.trim())).join('\n');

// ------------------------------------------------------------------ the prototype's time and report

export const DEFAULT_MINUTES = 240;
const UNIT = { m: 1, h: 60, d: 1440 };

/** "30m", "4h", "2d" (or a number of minutes) in minutes: 15 minutes to 14 days. */
export function parseTime(v) {
  if (v === true) return DEFAULT_MINUTES;
  const m = /^(\d+(?:\.\d+)?)\s*(m|h|d)?[a-z]*$/i.exec(String(v ?? '').trim());
  const minutes = m ? Math.round(Number(m[1]) * UNIT[(m[2] ?? 'm').toLowerCase()]) : NaN;
  if (!(minutes >= 15 && minutes <= 14 * 1440)) throw fail(400, 'The time for a prototype is 15 minutes to 14 days, like 30m, 4h or 2d');
  return minutes;
}

export function timeText(minutes) {
  const [n, unit] = minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export const RECOMMEND = ['continue', 'change', 'stop'];

/** PROTOTYPE.md as { works, tryIt, cut, learned, recommend, why }, or null when it says nothing yet. */
export function parseReport(text) {
  const s = sectionsOf(text);
  const get = (k) => (s.get(k) ?? '').slice(0, 4000);
  const rec = get('recommendation');
  const m = /^\W*(continue|change|stop)\b[\W_]*/i.exec(rec);
  const r = { works: get('what works'), tryIt: get('try it'), cut: get('cut'), learned: get('learned'), recommend: m?.[1].toLowerCase() ?? null, why: (m ? rec.slice(m[0].length) : rec).trim() };
  return r.works || r.learned || r.recommend || r.why ? r : null;
}

// ------------------------------------------------------------------ what the agent is told

const NO_CHANGES = 'do not edit, create or delete files in the repository, commit, or run commands that change anything';

/** The short name the agent gave it ("# Memo: <short name>"), or null. */
export const memoTitle = (text) => tidy(/^#[ \t]+(?:memo\b[ \t]*:?[ \t]*)?(.*)$/im.exec(String(text ?? ''))?.[1]).slice(0, 120) || null;

export const memoPrompt = (file, { minutes = null } = {}) =>
  'The user agrees with you on a one-page memo before anything is built. First look into it as much as you need (reading code, docs and running read-only commands is fine), ' +
  `then write ${file} (Markdown), short and specific, with exactly these sections:\n` +
  '# Memo: <short name>\n' +
  '## What and why\nTwo or three sentences: what it is and why it matters. One point of view, not a list of everything it could be.\n' +
  '## Who it is for\nA real person or a specific role, and the moment they need it. If the request does not say, give your best guess, mark it as a guess, and ask under Questions for you.\n' +
  '## What it is not\nA list of up to 6: what someone might expect and will not get. Name the thing itself ("an accounting tool", not "not an accounting tool"). Be strict; this is what keeps it focused.\n' +
  '## Done looks like\nA list of 2 to 6 points a person can check without reading the code.\n' +
  `## Smallest proof\nA list of 1 to 6 points: the least that shows the idea works${minutes ? `, buildable in ${timeText(minutes)}` : ''}. Cut everything that is not needed to find out.\n` +
  '## Core features\nA list of up to 6, most important first.\n' +
  '## Is custom code needed\nWhether something that exists (a tool, a library, a setting, what the repository already has) would do instead, and your recommendation.\n' +
  '## Questions for you\nOnly questions whose answer would change the memo.\n' +
  `Each list line is one sentence. The file is outside the repository: never copy it in or commit it. Then stop and wait. Until a message starting with "Memo agreed" or "Memo skipped" arrives, ${NO_CHANGES}, and write no spec, plan or design doc yet. ` +
  'If a message starts with "Memo changes", revise the file and wait again. The agreed memo may differ from yours: it is the one that counts.';

const pointsText = (points) => points.map((p) => `${p.id}: ${p.text}`).join('\n');

/** How a prototype is built, for the agent: at the start of a round and when a session starts again. */
export const buildPrompt = (proto, file) =>
  `Build only the prototype now: the "Smallest proof" of the memo and nothing else. The time limit is ${timeText(proto.minutes)}: it ends at ${proto.dueAt}. ` +
  'Take the shortest honest way (what exists before new code, sample data where it does not change the answer), and never fake a result. Skip polish, edge cases and extra features. ' +
  'Commit your work on your branch, but do not push it or open a pull request. ' +
  'When it works, first make the demo page you were asked for, if you were (that is how the user sees it). ' +
  `Then, or as soon as the time is up, write ${file} (Markdown; outside the repository, never commit it) and stop:\n` +
  '# Prototype: <short name>\n## What works\nWhat it shows, against each point of the smallest proof; say plainly what does not work.\n' +
  '## Try it\nThe exact commands or steps to see it.\n## Cut\nWhat you left out or faked.\n## Learned\nWhat you know now that the memo did not.\n' +
  '## Recommendation\nStart with one word: continue, change or stop. Then why, in a sentence or two.\n' +
  'The user decides what happens next. Until they do, build nothing more.';

/** The instructions of a session, for where the memo and the prototype stand; [] when there are none. */
export function memoInstructions(agent, dir) {
  const m = agent.memo;
  if (!m) return [];
  const proto = agent.prototype;
  if (m.status !== 'agreed') return [memoPrompt(path.join(dir, MEMO_FILE), { minutes: proto?.minutes })];
  const out = [`The user agreed on this memo for the task. Stay within it: build nothing listed under "What it is not".\n${memoText(m.memo, agent.name, { questions: false })}`];
  const file = path.join(dir, PROTOTYPE_FILE);
  const planning = Boolean(agent.planReview) && agent.planReview.status !== 'approved';
  if (proto?.status === 'building') out.push((planning ? planFor(proto) : buildPrompt(proto, file)) + (proto.decision?.note ? `\nFrom the user on the last prototype:\n${proto.decision.note}` : ''));
  if (proto?.status === 'review') out.push(`The prototype is built and ${file} is written. Until the user decides, ${NO_CHANGES}. Answering their questions is fine.`);
  if (proto?.status === 'stop') out.push(`The user decided to stop after the prototype. Build nothing more unless they say so: ${NO_CHANGES}.`);
  if (proto?.status === 'continue') out.push('The user saw the prototype and decided to continue: build it properly now, to what "Done looks like" says.');
  return out;
}

const planFor = (proto) => `The plan is for a prototype only: the "Smallest proof" of the memo and nothing else, in ${timeText(proto.minutes)}, counted from when the plan is approved.`;

export function agreedMessage(agent, points, { file, again = false, planNext = false }) {
  const proto = agent.prototype;
  const building = proto?.status === 'building';
  const next = planNext ? `Now write your implementation plan and wait for its approval, as instructed.${building ? ` ${planFor(proto)}` : ''}` : (again ? 'Check the work you have done against it and fix what does not fit; say in your brief what you changed.' : building ? null : 'Go ahead with the work.');
  return [
    `Memo agreed${again ? ' again: the user changed it' : ''}. This is the one that counts; stay within it and build nothing listed under "What it is not".`,
    memoText(agent.memo.memo, agent.name, { questions: false }),
    `The work is checked against these points, as written. Use them under "## Acceptance criteria" in your spec, word for word:\n${pointsText(points)}`,
    ...(building && !planNext ? [buildPrompt(proto, file)] : []),
    ...(next ? [next] : []),
  ].join('\n');
}

export const changesMessage = (note) => `Memo changes requested. Revise the memo file and wait again:\n${note}`;
export const SKIPPED_MESSAGE = 'Memo skipped. Go ahead with the task as it was asked, without a memo or a prototype.';
export const TIME_UP_MESSAGE = (file) =>
  `The time for the prototype is up. Stop building. Leave what works in a state the user can try, commit it on your branch, write ${file} as asked (say plainly what does not work), and wait for the user's decision.`;

export function decisionMessage(agent, points, { note, file, extra = '' }) {
  const proto = agent.prototype;
  const said = note ? `\nFrom the user:\n${note}` : '';
  if (proto.status === 'building') return `Prototype: change it and show it again. Set your brief's status to in progress until you have.${said}\n${buildPrompt(proto, file)}`;
  return [
    `Prototype accepted: continue.${said}`,
    'Build it properly now: replace what was cut or faked for the prototype, add tests, and stay within the memo.',
    ...(points ? [`From here the work is checked against these points. Put them under "## Acceptance criteria" in your spec, word for word:\n${pointsText(points)}`] : []),
    'Set your brief\'s status to in progress now, and back to done when this is. Pull requests are allowed again, as you were told at the start.',
    ...(extra ? [extra] : []),
  ].join('\n');
}

// ------------------------------------------------------------------ where it stands

/** Whether the agent is stopped until the person agrees on the memo. */
export const memoWaits = (agent) => Boolean(agent?.memo) && agent.memo.status !== 'agreed';

/** Why the app does not open or merge its pull request now, or null. */
export function prototypeHold(agent) {
  if (memoWaits(agent)) return 'Its memo is not agreed on yet';
  const s = agent?.prototype?.status;
  if (s === 'stop') return 'You decided to stop after its prototype. Continue it on its page to take it further';
  if (s === 'building' || s === 'review') return 'It is a prototype: decide on its page whether to continue, change or stop first';
  return null;
}

export function mustBeDecided(agent) {
  const why = prototypeHold(agent);
  if (why) throw fail(409, why);
}

const STATUS_TEXT = {
  memo: 'comes after the memo',
  building: 'being built',
  review: 'waiting for your decision',
  continue: 'continued',
  stop: 'stopped',
};

export function memoMarkdown(v) {
  const out = [];
  if (!v.memo) out.push(`# Memo: ${v.name}`, '', v.status === 'none' ? 'No memo was asked for (agentmgr add --memo).' : 'The agent is writing its memo; it changes nothing until you agree.');
  else {
    out.push(memoText(v.memo, v.name).trim(), '');
    out.push(v.status === 'agreed' ? `Agreed ${v.agreedAt}.` : v.status === 'changes' ? 'Sent back; the agent is revising it.' : `Waiting for you. The agent changes nothing until you agree.${v.missing.length ? ` Still needed: ${v.missing.join(', ')}.` : ''}`);
  }
  const p = v.prototype;
  if (p) {
    out.push('', `Prototype (${timeText(p.minutes)}): ${STATUS_TEXT[p.status]}${p.status === 'building' ? (p.timeUpAt ? ', the time is up' : `, until ${p.dueAt}`) : ''}.`);
    const r = p.report;
    if (r) {
      for (const [t, b] of [['What works', r.works], ['Try it', r.tryIt], ['Cut', r.cut], ['Learned', r.learned]]) if (b) out.push('', `## ${t}`, b);
      if (r.recommend || r.why) out.push('', `The agent recommends: ${[r.recommend, r.why].filter(Boolean).join('. ')}`);
    }
    if (p.decision) out.push('', `You decided: ${p.decision.choice}${p.decision.note ? ` (${tidy(p.decision.note)})` : ''}, ${p.decision.at}.`);
  }
  return `${out.join('\n')}\n`;
}

/** What a new agent starts with, or null. `time`: the prototype's time, when one is wanted. */
export function newMemo({ memo, prototype }) {
  const minutes = prototype ? parseTime(prototype) : null;
  if (!memo && !minutes) return null;
  return { memo: { status: 'writing', memo: null }, prototype: minutes ? { minutes, status: 'memo', rounds: 0 } : null };
}

export class Memos {
  /** `designPrompt(agent)`: what to add when a prototype continues (its design doc, held until then). */
  constructor({ manager, designPrompt = () => '' }) {
    Object.assign(this, { manager, designPrompt, ticked: 0 });
  }

  get(id) {
    return this.manager.store.get(id);
  }

  dir(id) {
    fs.mkdirSync(briefDir(id), { recursive: true });
    return fs.realpathSync(briefDir(id));
  }

  /** A file's { text, at }, or null. */
  read(file) {
    try {
      return { text: fs.readFileSync(file, 'utf8'), at: fs.statSync(file).mtimeMs };
    } catch {
      return null;
    }
  }

  view(ref) {
    const a = this.manager.mustGet(ref);
    const m = a.memo;
    return {
      id: a.id,
      name: a.name,
      status: m?.status ?? 'none',
      wait: memoWaits(a),
      memo: m?.memo ?? null,
      missing: m?.memo ? missingParts(m.memo, { prototype: Boolean(a.prototype) }) : [],
      updatedAt: m?.updatedAt ?? null,
      agreedAt: m?.agreedAt ?? null,
      prototype: a.prototype ?? null,
    };
  }

  /** From the manager, when the agent's files change: a memo or a prototype's report written or revised. */
  reload(id) {
    const a = this.get(id);
    if (memoWaits(a)) {
      const f = this.read(memoPath(id));
      const memo = f && f.at !== a.memo.fileAt ? parseMemo(f.text) : null;
      if (memo) this.manager.patch(id, { memo: { ...a.memo, status: 'review', memo, title: memoTitle(f.text), fileAt: f.at, updatedAt: now() } });
      return;
    }
    const p = a?.prototype;
    if (!['building', 'review'].includes(p?.status)) return;
    const f = this.read(prototypePath(id));
    const report = f && f.at !== p.fileAt ? parseReport(f.text) : null;
    if (report) this.manager.patch(id, { prototype: { ...p, status: 'review', report, fileAt: f.at, reportAt: now() } });
  }

  /** Its plan is still to be approved: the prototype's time starts then. */
  planNext(a) {
    return Boolean(a.planReview) && a.planReview.status !== 'approved';
  }

  clock(p) {
    const t = Date.now();
    return { ...p, startedAt: new Date(t).toISOString(), dueAt: new Date(t + p.minutes * 60_000).toISOString(), timeUpAt: null };
  }

  agree(ref, input) {
    const a = this.manager.mustGet(ref);
    if (!a.memo) throw fail(409, 'This agent was not asked for a memo');
    if (!a.memo.memo) throw fail(409, 'The agent has not written its memo yet');
    const again = a.memo.status === 'agreed';
    // Agreeing answers the questions: they are not part of the agreed memo.
    const memo = { ...cleanMemo(input, a.memo.memo), questions: [] };
    const missing = missingParts(memo, { prototype: Boolean(a.prototype) });
    if (missing.length) throw fail(400, `Fill in first: ${missing.join(', ')}`);
    if (again && JSON.stringify(memo) === JSON.stringify(a.memo.memo)) return this.manager.view(a);
    const draft = a.memo.draft ?? a.memo.memo;
    const at = now();
    const prototype = a.prototype?.status === 'memo' ? { ...this.clock(a.prototype), status: 'building', rounds: 1 } : a.prototype;
    const points = memoPoints(memo, draft, { proof: ['building', 'review'].includes(prototype?.status) });
    this.manager.patch(a.id, {
      memo: { status: 'agreed', memo, draft, title: a.memo.title ?? null, agreedAt: at, updatedAt: at, rounds: (a.memo.rounds ?? 0) + 1 },
      prototype: prototype ?? null,
      acceptance: this.points(points, at),
    });
    const cur = this.get(a.id);
    const dir = this.dir(a.id);
    fs.writeFileSync(path.join(dir, MEMO_FILE), memoText(memo, a.name, { questions: false }));
    // Not told when nothing is under way: a session started later reads it in its instructions.
    if (again && !this.manager.runtimes.get(a.id)?.pty) return this.manager.view(cur);
    return this.manager.tell(a.id, agreedMessage(cur, points, { file: path.join(dir, PROTOTYPE_FILE), again, planNext: !again && this.planNext(cur) }));
  }

  points(points, at) {
    return { status: 'agreed', wait: false, points, agreedAt: at, rounds: 1, yours: points.filter((p) => p.from === 'you').length, from: 'memo' };
  }

  changes(ref, note) {
    const a = this.manager.mustGet(ref);
    if (!memoWaits(a)) throw fail(409, 'There is no memo waiting for you');
    note = String(note ?? '').trim();
    if (!note) throw fail(400, 'Say what should change');
    this.manager.patch(a.id, { memo: { ...a.memo, status: 'changes', note } });
    return this.manager.tell(a.id, changesMessage(note));
  }

  skip(ref) {
    const a = this.manager.mustGet(ref);
    if (!memoWaits(a)) throw fail(409, 'The agent is not waiting for its memo');
    this.manager.patch(a.id, { memo: null, prototype: null });
    return this.manager.tell(a.id, SKIPPED_MESSAGE);
  }

  /** The plan was approved: the prototype's time starts now, not when the memo was agreed. */
  planApproved(id) {
    const p = this.get(id)?.prototype;
    if (p?.status !== 'building') return '';
    const next = this.clock(p);
    this.manager.patch(id, { prototype: next });
    return `\n\n${buildPrompt(next, path.join(this.dir(id), PROTOTYPE_FILE))}`;
  }

  /** The person on the prototype: continue (build it properly), change (another round) or stop. */
  async decide(ref, { choice, note, time } = {}) {
    const a = this.manager.mustGet(ref);
    const p = a.prototype;
    if (!RECOMMEND.includes(choice)) throw fail(400, `The decision is one of ${RECOMMEND.join(', ')}`);
    if (!['building', 'review', 'stop'].includes(p?.status)) throw fail(409, p?.status === 'continue' ? 'You already continued it' : p ? 'Agree on its memo first' : 'This agent has no prototype');
    if (p.status === 'stop' && choice === 'stop') throw fail(409, 'You already stopped it');
    note = String(note ?? '').trim().slice(0, 4000) || null;
    if (choice === 'change' && !note) throw fail(400, 'Say what the next prototype should change');
    const minutes = time ? parseTime(time) : p.minutes;
    const decision = { choice, note, at: now() };
    const next = choice === 'change' ? { ...this.clock({ ...p, minutes }), status: 'building', rounds: (p.rounds ?? 1) + 1, decision, report: null } : { ...p, status: choice, decision, timeUpAt: null };
    // From here what done looks like counts; points the person has changed themself since stay theirs.
    const points = choice === 'continue' && a.acceptance?.from === 'memo' ? memoPoints(a.memo.memo, a.memo.draft) : null;
    this.manager.patch(a.id, { prototype: next, ...(points ? { acceptance: this.points(points, decision.at) } : {}) });
    if (choice === 'stop') {
      if (this.manager.runtimes.get(a.id)?.pty) await this.manager.stop(a.id);
      return this.manager.view(this.get(a.id));
    }
    const cur = this.get(a.id);
    this.manager.emit('prototype-goes-on', cur);
    return this.manager.tell(a.id, decisionMessage(cur, points, { note, file: path.join(this.dir(a.id), PROTOTYPE_FILE), extra: choice === 'continue' ? this.designPrompt(cur) : '' }));
  }

  /** More time for the prototype being built. */
  extend(ref, time) {
    const a = this.manager.mustGet(ref);
    const p = a.prototype;
    if (p?.status !== 'building') throw fail(409, 'There is no prototype being built');
    const more = parseTime(time);
    const dueAt = new Date(Math.max(Date.now(), Date.parse(p.dueAt)) + more * 60_000).toISOString();
    this.manager.patch(a.id, { prototype: { ...p, dueAt, timeUpAt: null } });
    const text = `The user gave the prototype ${timeText(more)} more: it now ends at ${dueAt}. Still only the smallest proof.`;
    return this.manager.runtimes.get(a.id)?.pty ? this.manager.tell(a.id, text) : this.manager.view(this.get(a.id));
  }

  /** A prototype whose time is up: marked for the person, and a running agent is told once to wrap up. Waits while on hold. */
  tick(t = Date.now()) {
    if (t - this.ticked < 15_000 || held()) return;
    this.ticked = t;
    for (const a of this.manager.store.list()) {
      const p = a.prototype;
      if (p?.status !== 'building' || p.timeUpAt || this.planNext(a) || t < Date.parse(p.dueAt)) continue;
      this.manager.patch(a.id, { prototype: { ...p, timeUpAt: new Date(t).toISOString() } });
      if (this.manager.runtimes.get(a.id)?.pty) this.manager.tell(a.id, TIME_UP_MESSAGE(path.join(this.dir(a.id), PROTOTYPE_FILE)), { source: 'app' });
    }
  }
}
