// Rattle (github.com/anthropics/rattle): Anthropic's Rust-like language in which the agent also
// writes what the code promises (contracts) and a proof, and the build fails unless the proof holds.
// Off by default, and experimental: Rattle itself is a research preview, not maintained and not
// audited, and makes programs for x86-64 Linux only. When it is on:
//   - Rattle can be picked as the language of a new project (Rust stays the default);
//   - an agent working in it is pointed at Anthropic's own two skills, and at how to build here;
//   - its commit is built with proofs on, by Agent Manager and not by the agent, and searched for
//     the ways to skip a proof. It merges when that passes, or when you take it as it is;
//   - its contracts are listed for you to read, those that changed first: a proof only shows that
//     the code does what they say.
//
// The compiler runs in Docker (where: "docker", for a Mac) or on this computer ("here", Linux).
// Either way it is given a copy of the commit, never the agent's folder, and a cache of its own.
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as git from './git.js';

export const RATTLE_REPO = 'https://github.com/anthropics/rattle';
// The commit this was written against: Anthropic does not maintain Rattle, so a later one is your choice (setup --ref).
export const RATTLE_REF = '3237c1496bb7566637d2bacf51c67d8c984d4e56';
export const IMAGE = 'agentmgr-rattle';
export const VOLUME = 'agentmgr-rattle';
export const CACHE = 'agentmgr-rattle-cache';
export const SETUP = 'agentmgr-rattle-setup';
const COMMANDS = ['build', 'run', 'test'];
const err = (status, message) => Object.assign(new Error(message), { status });
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** The setting: { on, where, home, bazel, timeoutMin }. `home`: Rattle's repository on this computer. */
export function rattleSettings(config = {}, base = '') {
  const c = config.rattle ?? {};
  const where = c.where === 'here' ? 'here' : 'docker';
  const min = Number(c.timeoutMin);
  return {
    on: c.on === true,
    where,
    home: typeof c.home === 'string' && c.home.trim() ? c.home.trim() : path.join(base, 'rattle', 'src'),
    bazel: typeof c.bazel === 'string' && c.bazel.trim() ? c.bazel.trim() : 'bazel',
    timeoutMin: Number.isFinite(min) && min >= 1 ? Math.min(600, min) : 60,
  };
}

/** A change from the person → what config.json keeps. Throws 400 on a bad value. */
export function changeRattle(config = {}, body = {}) {
  const next = { ...config.rattle };
  if ('on' in body) {
    if (typeof body.on !== 'boolean') throw err(400, 'on: true or false');
    next.on = body.on;
  }
  if ('where' in body) {
    if (!['docker', 'here'].includes(body.where)) throw err(400, 'where: docker or here');
    next.where = body.where;
  }
  for (const k of ['home', 'bazel']) {
    if (!(k in body)) continue;
    const v = body[k] == null ? '' : String(body[k]).trim();
    if (v.length > 500 || /[\n\r\0]/.test(v)) throw err(400, `${k}: a path, on one line`);
    if (v && k === 'home' && !path.isAbsolute(v)) throw err(400, 'home: the full path of a folder');
    next[k] = v || null;
  }
  if ('timeoutMin' in body) {
    const n = Number(body.timeoutMin);
    if (!(n >= 1 && n <= 600)) throw err(400, 'timeoutMin: 1 to 600');
    next.timeoutMin = n;
  }
  return next;
}

// ------------------------------------------------------------ reading .rt files

/** The source with comments and strings blanked out, each character in its place. */
function mask(src) {
  return src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^\n']+|[^\\'\n])'/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** The index of the brace that closes the one at `i` (the end of the text when none does). */
function closing(text, i) {
  let depth = 0;
  for (let k = i; k < text.length; k++) {
    if (text[k] === '{') depth++;
    else if (text[k] === '}' && --depth === 0) return k;
  }
  return text.length;
}

const CLAUSE = /(?:^|[\s})])(requires|ensures|always|canceled|total_if|panics_only_if|spec)(\*?)(?:\s+([\w«»]+))?\s*$/;
const GHOST_PARAM = /(?:^|[\s})])ghost\s+([\w«»]+)\s*:\s*$/;
const MARKS = ['total', 'never_panics', 'partial', 'unconfined'];

/**
 * What a .rt file promises: { crate: ["total"], items: [{ key, name, line, sig, pub, marks, clauses, ghost }] }.
 * Functions with their contracts, and the ghost members of types and traits (invariants, models).
 */
export function readContracts(src, file = '') {
  src = String(src ?? '');
  const m = mask(src);
  const items = [];
  const seen = {};
  const stack = [];
  const lineAt = (i) => src.slice(0, i).split('\n').length;
  const add = (it) => {
    const id = [file, ...stack.map((s) => s.name).filter(Boolean), it.name].join(' › ');
    seen[id] = (seen[id] ?? 0) + 1;
    items.push({ key: seen[id] > 1 ? `${id} (${seen[id]})` : id, file, within: stack.map((s) => s.name).filter(Boolean).join(' › ') || null, ...it });
  };
  let start = 0;
  let round = 0; // depth of ( and [
  let clauses = [];
  let sigEnd = -1;
  const reset = (i) => {
    start = i;
    clauses = [];
    sigEnd = -1;
    round = 0;
  };
  const bare = (t) => t.replace(/#!?\[[^\]]*\]/g, ' ');
  const fnIn = (head) => /\bfn\s+([\w«»]+)/.exec(head);
  const addFn = (end) => {
    const head = m.slice(start, end);
    const f = fnIn(head);
    if (!f) return;
    const attrs = [...head.matchAll(/#\[\s*(\w+)/g)].map((x) => x[1]);
    if (attrs.includes('test')) return;
    const sig = tidy(bare(m.slice(start, sigEnd < 0 ? end : sigEnd)));
    add({ kind: 'fn', name: f[1], line: lineAt(start + f.index), sig, pub: /\bpub\b/.test(sig), marks: MARKS.filter((x) => attrs.includes(x)), clauses });
  };
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if (c === '(' || c === '[') round++;
    else if (c === ')' || c === ']') round = Math.max(0, round - 1);
    else if (c === ';' && !round) {
      addFn(i);
      reset(i + 1);
    } else if (c === '}') {
      stack.pop();
      reset(i + 1);
    } else if (c === '{') {
      const head = m.slice(start, i);
      const end = closing(m, i);
      const text = tidy(src.slice(i + 1, end));
      if (fnIn(head)) {
        const cl = CLAUSE.exec(head);
        const gp = cl ? null : GHOST_PARAM.exec(head);
        if (cl || gp) {
          const at = start + (cl ?? gp).index + 1;
          if (sigEnd < 0) sigEnd = at;
          clauses.push(cl ? { kind: `${cl[1]}${cl[2]}`, name: cl[3] ?? null, text } : { kind: 'ghost', name: gp[1], text });
          i = end;
          continue;
        }
        // A brace inside its types (a const argument), not its body.
        if (/[<,(]\s*$/.test(head)) {
          i = end;
          continue;
        }
        addFn(i);
        i = end;
        reset(end + 1);
        continue;
      }
      const ghost = /\bghost\s+([\w«»]+)\s*[:=]\s*$/.exec(head);
      if (ghost) {
        add({ kind: 'ghost', name: ghost[1], line: lineAt(start + ghost.index), sig: '', pub: true, marks: [], clauses: [{ kind: 'ghost', name: ghost[1], text }] });
        i = end;
        reset(end + 1);
        continue;
      }
      if (/\b(impl|trait|mod|struct|enum)\b/.test(head) && !/\bmacro_rules\b/.test(head)) {
        stack.push({ name: tidy(bare(head)).replace(/^(pub(\([^)]*\))?|unsafe)\s+/g, '').slice(0, 160) });
        reset(i + 1);
        continue;
      }
      i = end;
      reset(end + 1);
    }
  }
  const crate = [...m.matchAll(/#!\[\s*(total|never_panics|dialect\s*\(\s*\w+\s*\))/g)].map((x) => x[1].replace(/\s/g, ''));
  return { crate, items };
}

/** One contract as text: its marks, its signature and its clauses. */
export const contractText = (it) =>
  [...it.marks.map((x) => `#[${x}]`), it.sig, ...it.clauses.map((c) => `    ${c.kind}${c.name ? ` ${c.name}${c.kind === 'ghost' ? ':' : ''}` : ''} { ${c.text} }`)].filter(Boolean).join('\n');

/** What a changed contract may promise less of: read by the person, never decided here. */
function lessThan(before, after) {
  const has = (it, kind) => it.clauses.filter((c) => c.kind.replace('*', '') === kind).map((c) => c.text);
  const gone = (kind) => has(before, kind).some((t) => !has(after, kind).includes(t));
  const why = [];
  if (['ensures', 'always', 'canceled', 'spec'].some(gone)) why.push('a promise was changed or removed');
  if (has(after, 'requires').some((t) => !has(before, 'requires').includes(t))) why.push('asks more of its callers');
  for (const x of ['total', 'never_panics']) if (before.marks.includes(x) && !after.marks.includes(x)) why.push(`no longer #[${x}]`);
  if (after.marks.includes('partial') && !before.marks.includes('partial')) why.push('now #[partial]');
  if (['total_if', 'panics_only_if'].some((k) => gone(k))) why.push('when it ends or panics was changed');
  if (before.clauses.some((c) => c.kind === 'ghost') && gone('ghost')) why.push('an invariant or a definition was changed');
  return why;
}

/** Contracts now against before: files as { path: text }. Changed and removed first, then new ones, then the rest. */
export function compareContracts(before = {}, after = {}) {
  const all = (files) => new Map(Object.entries(files).flatMap(([f, t]) => readContracts(t, f).items.map((it) => [it.key, it])));
  const crates = (files) => Object.fromEntries(Object.entries(files).map(([f, t]) => [f, readContracts(t, f).crate]));
  const [was, is] = [all(before), all(after)];
  const rows = [];
  for (const [key, it] of is) {
    const old = was.get(key);
    const text = contractText(it);
    const state = !old ? 'new' : contractText(old) === text ? 'same' : 'changed';
    rows.push({ key, kind: it.kind, name: it.name, within: it.within, file: it.file, line: it.line, pub: it.pub, state, text, promises: it.kind === 'ghost' || it.marks.length > 0 || it.clauses.length > 0, ...(state === 'changed' ? { before: contractText(old), less: lessThan(old, it) } : {}) });
  }
  for (const [key, it] of was) {
    if (is.has(key)) continue;
    const promised = it.kind === 'ghost' || it.marks.length > 0 || it.clauses.length > 0;
    if (promised) rows.push({ key, kind: it.kind, name: it.name, within: it.within, file: it.file, line: null, pub: it.pub, state: 'removed', text: '', before: contractText(it), promises: false, less: ['removed, with what it promised'] });
  }
  const rank = (r) => (r.less?.length ? 0 : r.state === 'changed' ? 1 : r.state === 'new' ? 2 : 3);
  rows.sort((a, b) => rank(a) - rank(b) || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  const [c0, c1] = [crates(before), crates(after)];
  const lost = Object.entries(c0).flatMap(([f, marks]) => marks.filter((x) => !x.startsWith('dialect') && f in c1 && !c1[f].includes(x)).map((x) => `${f} no longer has #![${x}] for the whole crate`));
  return { rows, lost, dialect: Object.entries(c1).filter(([, x]) => x.some((v) => v.startsWith('dialect(Rust'))).map(([f]) => f) };
}

// ------------------------------------------------------------ ways around a proof

const isBuild = (f) => /(^|\/)BUILD(\.bazel)?$/.test(f);
const RULES = [
  [/\bproved\s*=(?!=|\s*True\b)/, 'proofs are skipped for this crate and those it uses'],
  [/\bproves_on_build\s*=(?!=|\s*True\b)/, 'its proofs are left out of the build'],
  [/\bunproved\s*=(?!=|\s*\[\s*\])/, 'these modules are left unproved'],
  [/\bunproved_tests\s*=(?!=|\s*\[\s*\])/, 'these test modules are left unproved'],
  [/\baxioms\s*=(?!=|\s*\[\s*\])/, 'these facts are assumed, not proved'],
  [/\b(cc_deps|rust_deps)\s*=(?!=)/, 'calls C or Rust code, whose contracts are assumed'],
  [/["']manual["']/, 'tagged manual, so building everything skips it'],
  [/["'](proved|proves_on_build|unproved|unproved_tests|axioms)["']\s*:/, 'a proof setting is passed on indirectly'],
];

/** The ways to skip a proof found in a project's files ({ path: text }), each { file, line, what, text }. */
export function findShortcuts(files) {
  const out = [];
  const crates = [];
  for (const [file, text] of Object.entries(files)) {
    if (isBuild(file) || file.endsWith('.bzl')) {
      // Comments go; strings stay. A # inside a string is rare in these files, and costs at most a finding's text.
      const code = String(text).replace(/#[^\n]*/g, (m) => ' '.repeat(m.length));
      if (isBuild(file) && /\brattle_(library|binary)\s*\(/.test(code)) crates.push(path.posix.dirname(file));
      for (const [re, what] of RULES) {
        for (const m of code.matchAll(new RegExp(re.source, 'g'))) {
          const line = code.slice(0, m.index).split('\n').length;
          out.push({ file, line, what, text: tidy(String(text).split('\n')[line - 1]).slice(0, 200) });
        }
      }
    }
    if (/(^|\/)\.bazelrc$/.test(file)) {
      String(text).split('\n').forEach((l, i) => {
        if (/^\s*#/.test(l)) return;
        if (/checked=(take|record)|override_module|override_repository|--(deleted_packages|build_tag_filters)/.test(l)) out.push({ file, line: i + 1, what: 'changes what the build checks', text: tidy(l).slice(0, 200) });
        else if (/^\s*(try-)?import\b/.test(l)) out.push({ file, line: i + 1, what: 'reads build settings from another file', text: tidy(l).slice(0, 200) });
      });
    }
    if (/(^|\/)\.bazelignore$/.test(file) && String(text).split('\n').some((l) => l.trim() && !/^\s*#/.test(l))) out.push({ file, line: 1, what: 'hides folders from the build', text: tidy(text).slice(0, 200) });
  }
  // A source file with no rule above it is never built, so never proved.
  const covered = (f) => {
    for (let d = path.posix.dirname(f); ; d = path.posix.dirname(d)) {
      if (Object.keys(files).some((b) => isBuild(b) && path.posix.dirname(b) === d)) return crates.includes(d);
      if (d === '.') return false;
    }
  };
  for (const f of Object.keys(files)) if (f.endsWith('.rt') && !covered(f)) out.push({ file: f, line: 1, what: 'no rattle_library or rattle_binary builds this file', text: '' });
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** The files of a project that this reads. */
export const wanted = (f) => f.endsWith('.rt') || f.endsWith('.bzl') || isBuild(f) || /(^|\/)(MODULE\.bazel|\.bazelrc|\.bazelignore)$/.test(f) || /(^|\/)(specs|lemmas)\/.*\.antt$/.test(f);

/** Whether a folder is a Rattle project: .rt files, and a Bazel rule that builds one. */
export function isRattleProject(dir) {
  if (!dir) return false;
  let list;
  try {
    list = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', '*.rt', 'BUILD', 'BUILD.bazel', '*/BUILD', '*/BUILD.bazel'], { cwd: dir, timeout: 10_000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\0').filter(Boolean);
  } catch {
    // Not a git folder yet: the root is enough to know.
    try {
      list = fs.readdirSync(dir).concat(fs.existsSync(path.join(dir, 'src')) ? fs.readdirSync(path.join(dir, 'src')).map((f) => `src/${f}`) : []);
    } catch {
      return false;
    }
  }
  if (!list.some((f) => f.endsWith('.rt'))) return false;
  return list.filter(isBuild).slice(0, 200).some((f) => {
    try {
      return /\brattle_(library|binary)\b/.test(fs.readFileSync(path.join(dir, f), 'utf8'));
    } catch {
      return false;
    }
  });
}

// ------------------------------------------------------------ running Bazel

/** Where Rattle's own Bazel module is, seen from where Bazel runs. */
const moduleAt = (s) => (s.where === 'docker' ? '/rattle/src/rattle' : path.join(s.home, 'rattle'));

/** The Bazel release Rattle names, so a project gets the same one. */
function bazelVersion(s) {
  try {
    return fs.readFileSync(path.join(s.home, 'rattle', '.bazelversion'), 'utf8').trim().split('\n')[0];
  } catch {
    return '';
  }
}

/**
 * The program and arguments for one Bazel command on `dir`. Last on the line, so a project's own
 * .bazelrc cannot undo them: proofs are checked here (not taken from a file), and Rattle is ours.
 */
export function bazelRun(s, { dir, sub = '.', command, args = [], cache, name, tty = false }) {
  if (!COMMANDS.includes(command)) throw err(400, `bazel ${COMMANDS.join(', ')} only`);
  const own = [`--override_module=rattle=${moduleAt(s)}`, '--define=checked=off', '--lockfile_mode=off', '--symlink_prefix=/', '--color=no', '--curses=no'];
  // What follows a target of `run`, or "--", is for the program: ours go before it.
  const cut = args.indexOf('--');
  const line = cut < 0 ? [...args, ...own] : [...args.slice(0, cut), ...own, ...args.slice(cut)];
  const version = bazelVersion(s);
  if (s.where === 'docker') {
    return {
      cmd: 'docker',
      args: [
        'run', '--rm', '--init', ...(tty ? ['-t'] : []), '--platform', 'linux/amd64', '--name', name,
        '-v', `${VOLUME}:/rattle:ro`, '-v', `${CACHE}:/cache`, '--mount', `type=bind,source=${dir},target=/project,readonly`,
        ...(version ? ['-e', `USE_BAZEL_VERSION=${version}`] : []),
        '-w', path.posix.join('/project', sub), IMAGE, 'bazel', `--output_user_root=/cache/bazel`, `--output_base=/cache/${cache}`, command, ...line,
      ],
      opts: {},
    };
  }
  return { cmd: s.bazel, args: [`--output_base=${path.join(s.cacheDir, cache)}`, '--max_idle_secs=60', command, ...line], opts: { cwd: path.join(dir, sub), env: { ...process.env, ...(version ? { USE_BAZEL_VERSION: version } : {}) } } };
}

const run = (cmd, args, opts = {}) =>
  new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, killSignal: 'SIGTERM', ...opts }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
  });

/** The end of a build's output, without Bazel's progress lines. */
export function buildTail(text, max = 5000) {
  const lines = String(text)
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^(Loading:|Analyzing:|\[[\d,]+ \/ [\d,]+\]|INFO: (Analyzed|Invocation|Elapsed|Found)|Computing main repo|\s*currently loading:|\s*no actions running|Extracting Bazel|Starting local Bazel|\d{4}\/\d\d\/\d\d [\d:]+ Downloading)/.test(l));
  return lines.join('\n').slice(-max);
}

/** Copy one commit's files into `dest` (every file: a .gitattributes cannot hide one). */
export async function exportCommit(repo, sha, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const env = { GIT_INDEX_FILE: `${dest}.index` };
  try {
    await git.run('git', ['read-tree', sha], { cwd: repo, env: { ...process.env, ...env } });
    await git.run('git', ['checkout-index', '-a', '-f', `--prefix=${dest}/`], { cwd: repo, env: { ...process.env, ...env }, timeout: 300_000 });
  } finally {
    fs.rmSync(`${dest}.index`, { force: true });
  }
}

/** The files `wanted` names, at a commit: { path: text }. */
export async function filesAt(repo, sha) {
  const names = (await git.run('git', ['ls-tree', '-r', '-z', '--name-only', sha], { cwd: repo, trim: false })).split('\0').filter((f) => f && wanted(f)).slice(0, 3000);
  if (!names.length) return {};
  const texts = await git.readAt(repo, names.map((f) => `${sha}:${f}`), { max: 2_000_000 });
  return Object.fromEntries(names.map((f) => [f, texts.get?.(`${sha}:${f}`) ?? '']));
}

// ------------------------------------------------------------ what the agent is told

/** For an agent that builds in Rattle. `cli`: the agentmgr command. */
export function rattlePrompt(s, { cli = 'agentmgr' } = {}) {
  const at = (...p) => path.join(s.home, ...p);
  return [
    `This work is in Rattle, Anthropic's Rust-like language with machine-checked proofs. It is not Rust, and its proofs are in AnTT, which is not Lean or Agda. Before you write any, read ${at('skills', 'rattle', 'SKILL.md')} and ${at('rattle', 'docs', 'GUIDE.md')}, and before a proof ${at('skills', 'antt', 'SKILL.md')}. Paths in them start at ${s.home}: read there, never change it.`,
    `The project is a Bazel module of its own: MODULE.bazel has \`bazel_dep(name = "rattle")\` and no path or version for it (Agent Manager supplies it), and each crate has a BUILD.bazel with rattle_library or rattle_binary. Where the skill says \`bazel build\`, \`run\` or \`test\`, use \`${cli} rattle bazel build //...\` (or run, test) from the module's folder${s.where === 'docker' ? '; it runs in Linux, sees your folder read-only and prints what to paste' : ''}. There is no other Rattle compiler here.`,
    'Write the contracts first, plainly: the user reads them instead of the code, so each public function says what it takes, what it returns and how it changes what it is given. A contract can be too weak and still prove: cover every case, then break the body once and see the build refuse it. Put a comment in plain words above each contract.',
    'When you commit, Agent Manager builds that commit with all proofs on. Nothing merges until it passes. It also looks for ways around a proof (proved = False, unproved, axioms, foreign code, manual tags, build settings) and for weaker contracts, and shows them to the user. If you cannot prove something, leave the contract as it should be, and say which goal is open and why.',
    'Rattle is a research preview: say in your brief that this is not for production use, and what is proved and what is not.',
  ].join('\n');
}

/** Sent to the agent when its commit does not pass. */
export function failedMessage(r) {
  const parts = [`The proof check of your commit ${r.head.slice(0, 9)} did not pass, so it cannot merge.`];
  if (!r.build.ok) parts.push(`The build failed:\n\`\`\`\n${r.build.output.slice(-3000)}\n\`\`\``);
  if (r.shortcuts.length) parts.push(`Not proved, or proved on an assumption:\n${r.shortcuts.map((x) => `- ${x.file}:${x.line} ${x.what}`).join('\n')}`);
  parts.push('Fix the cause and commit. Do not weaken a contract or skip a proof to get a pass: if something cannot be proved, or needs one of these, say so and leave it to the user.');
  return parts.join('\n\n');
}

// ------------------------------------------------------------ the check

export class Rattle {
  /** `exec(cmd, args, opts)`: for tests. `patch(id, change)`, `get(id)`, `tell(id, text)`: the manager's. */
  constructor({ config, home, get, patch, tell = () => {}, exec = run, log = () => {} }) {
    Object.assign(this, { config, base: home, get, patch, tell, exec, log });
    this.queue = Promise.resolve();
    this.going = new Map(); // agent id -> { head, promise }
  }

  settings() {
    return { ...rattleSettings(this.config, this.base), cacheDir: path.join(this.base, 'rattle', 'cache') };
  }

  get on() {
    return rattleSettings(this.config, this.base).on;
  }

  /** Whether an agent works in Rattle (never, with the setting off). */
  uses(agent) {
    if (!agent?.workdir || !this.on) return false;
    return agent.language === 'rattle' || agent.intentSpec?.language === 'rattle' || Boolean(agent.rattle) || isRattleProject(agent.workdir);
  }

  /** Whether the compiler can be used: { ok, why }. */
  async ready() {
    const s = this.settings();
    if (!fs.existsSync(path.join(s.home, 'skills', 'rattle', 'SKILL.md'))) return { ok: false, why: `Rattle is not at ${s.home}. Get it with: agentmgr rattle setup` };
    if (s.where === 'here') return fs.existsSync(path.join(s.home, 'rattle', 'build', 'rattle')) ? { ok: true } : { ok: false, why: `Its compiler is not built yet: run ./bootstrap.sh in ${path.join(s.home, 'rattle')} (hours)` };
    if (this.built) return { ok: true };
    const docker = await this.exec('docker', ['volume', 'inspect', VOLUME], { timeout: 10_000 });
    if (docker.error) return { ok: false, why: docker.error.code === 'ENOENT' ? 'Docker is not installed' : /no such volume/i.test(docker.stderr) ? 'Its compiler is not built yet: agentmgr rattle setup' : 'Docker is not running' };
    const has = await this.exec('docker', ['run', '--rm', '--platform', 'linux/amd64', '-v', `${VOLUME}:/rattle:ro`, IMAGE, 'test', '-x', '/rattle/src/rattle/build/rattle'], { timeout: 60_000 });
    if (has.error) return { ok: false, why: 'Its compiler is not built yet: see agentmgr rattle' };
    this.built = true;
    return { ok: true };
  }

  async view() {
    const s = this.settings();
    return { on: s.on, where: s.where, home: s.home, bazel: s.bazel, timeoutMin: s.timeoutMin, ...(s.on ? { ready: await this.ready() } : {}) };
  }

  /** One cache for a project's checks, apart from the one its agents build in. */
  cacheOf(agent, who = 'check') {
    return `${who}-${crypto.createHash('sha256').update(String(agent.sourceDir ?? agent.repo ?? agent.workdir)).digest('hex').slice(0, 12)}`;
  }

  async headOf(agent) {
    return git.run('git', ['rev-parse', 'HEAD'], { cwd: agent.workdir }).catch(() => null);
  }

  /** Build an agent's latest commit with proofs on, and look for ways around them. One at a time. */
  async check(id) {
    const agent = this.get(id);
    if (!agent) throw err(404, 'No such agent');
    if (!this.uses(agent)) throw err(409, this.on ? 'This agent does not work in Rattle' : 'Rattle is off (agentmgr rattle on)');
    const head = await this.headOf(agent);
    if (!head) throw err(409, 'Nothing is committed yet: a commit is what gets checked');
    const going = this.going.get(id);
    if (going?.head === head) return going.promise;
    const can = await this.ready();
    if (!can.ok) throw err(409, can.why);
    this.patch(id, { rattle: { ...this.get(id).rattle, running: { head, at: new Date().toISOString() } } });
    const promise = this.queue.then(() => this.checkCommit(this.get(id) ?? agent, head));
    this.queue = promise.catch(() => {});
    const entry = { head, promise };
    this.going.set(id, entry);
    const done = (result, error = null) => {
      if (this.going.get(id) === entry) this.going.delete(id);
      const now = this.get(id);
      if (now) this.patch(id, { rattle: { ...now.rattle, ...(result ? { result } : {}), error: error && { head, message: tidy(error.message).slice(0, 500) }, running: this.going.get(id) ? now.rattle?.running : null } });
    };
    return promise.then(
      (r) => (done(r), r),
      (e) => {
        done(null, e);
        throw e;
      },
    );
  }

  async checkCommit(agent, head) {
    const s = this.settings();
    const started = Date.now();
    const files = await filesAt(agent.workdir, head);
    const shortcuts = findShortcuts(files);
    const modules = Object.keys(files).filter((f) => /(^|\/)MODULE\.bazel$/.test(f)).map((f) => path.posix.dirname(f)).sort();
    const root = path.join(this.base, 'rattle', 'check');
    fs.mkdirSync(root, { recursive: true });
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(root, 'c-')));
    let ok = false;
    let output = '';
    try {
      if (!Object.keys(files).some((f) => f.endsWith('.rt'))) output = 'There is no .rt file in this commit: nothing is written in Rattle yet.';
      else if (!modules.length) output = 'There is no MODULE.bazel in this commit, so there is nothing to build.';
      else {
        await exportCommit(agent.workdir, head, path.join(dir, 'src'));
        ok = true;
        for (const sub of modules) {
          const name = `agentmgr-rattle-${crypto.randomBytes(5).toString('hex')}`;
          const r = bazelRun(s, { dir: path.join(dir, 'src'), sub, command: 'build', args: ['//...'], cache: this.cacheOf(agent), name });
          const { error, stdout, stderr } = await this.exec(r.cmd, r.args, { ...r.opts, timeout: s.timeoutMin * 60_000 });
          const said = buildTail(`${stdout}\n${stderr}`);
          if (error?.killed && s.where === 'docker') await this.exec('docker', ['rm', '-f', name], { timeout: 30_000 });
          if (error?.code === 'ENOENT') throw err(409, `${r.cmd} was not found`);
          // Docker's own failures (125 to 127) say nothing about the proofs.
          if (s.where === 'docker' && [125, 126, 127].includes(error?.code)) throw err(502, `The Rattle container did not start: ${tidy(said).slice(-300)}`);
          if (error) ok = false;
          output += `${modules.length > 1 ? `${sub}\n` : ''}${error?.killed ? `Stopped after ${s.timeoutMin} minutes (agentmgr rattle --timeout <minutes>).\n` : ''}${said}\n`;
        }
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return { head, at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), ok: ok && !shortcuts.length, build: { ok, output: output.trim().slice(-5000) }, shortcuts: shortcuts.slice(0, 50) };
  }

  /** Whether a commit may merge: { ok } or { ok: false, why }. Always ok for an agent that is not in Rattle. */
  gate(agent, head) {
    if (!this.uses(agent)) return { ok: true };
    const r = agent.rattle?.result;
    if (r?.head !== head) return { ok: false, unchecked: true, why: agent.rattle?.running ? 'Its proofs are being checked now: merge when that is done' : 'The proofs of its latest commit have not been checked yet' };
    if (r.ok || agent.rattle.accepted?.head === head) return { ok: true };
    return { ok: false, why: `${r.build.ok ? `Built, but ${r.shortcuts.length} ${r.shortcuts.length === 1 ? 'part is' : 'parts are'} not fully proved` : 'Its proof check failed'}. See Proofs on the agent's page; there you can take it as it is` };
  }

  /** Before a merge (landing.js, teams.js): throws 409 unless the commit is proved or accepted; starts the check when none ran. */
  async mayMerge(agent, head) {
    if (!this.uses(agent)) return;
    head ??= await this.headOf(agent);
    const g = this.gate(this.get(agent.id) ?? agent, head);
    if (g.ok) return;
    if (g.unchecked && !this.going.has(agent.id) && (await this.headOf(agent)) === head) {
      const can = await this.ready();
      if (!can.ok) throw err(409, `${g.why}. ${can.why}`);
      this.check(agent.id).catch((e) => this.log(`rattle: ${e.message}`));
      throw err(409, 'The proofs of its latest commit are being checked now: merge when that is done');
    }
    throw err(409, g.why);
  }

  /** The person takes a commit as it is. For that commit only: the next one is checked again. */
  accept(id, { note } = {}) {
    const agent = this.get(id);
    const r = agent?.rattle?.result;
    if (!r) throw err(409, 'Its proofs have not been checked yet');
    if (r.ok) throw err(409, 'It passed: there is nothing to accept');
    this.patch(id, { rattle: { ...agent.rattle, accepted: { head: r.head, note: String(note ?? '').trim().slice(0, 1000) || null, at: new Date().toISOString() } } });
    return this.get(id).rattle;
  }

  /** An open pull request at the agent's latest commit is checked once, and the agent hears of a failure (3 times at most). */
  async onPrs(agent) {
    if (!this.uses(agent)) return;
    const open = Object.values(agent.prs ?? {}).filter((p) => p.state === 'OPEN' && p.head);
    if (!open.length || this.going.has(agent.id)) return;
    const head = await this.headOf(agent);
    if (!open.some((p) => p.head === head) || this.get(agent.id)?.rattle?.result?.head === head) return;
    if (!(await this.ready()).ok) return;
    const r = await this.check(agent.id);
    const now = this.get(agent.id)?.rattle;
    if (r.ok || !now || (now.told ?? 0) >= 3) return;
    this.patch(agent.id, { rattle: { ...now, told: (now.told ?? 0) + 1 } });
    this.tell(agent.id, failedMessage(r));
  }

  /** For the agent's page: the last check, whether it may merge, and the contracts against where it branched from. */
  async report(id) {
    const agent = this.get(id);
    if (!agent) throw err(404, 'No such agent');
    if (!this.uses(agent)) throw err(404, this.on ? 'This agent does not work in Rattle' : 'Rattle is off (agentmgr rattle on)');
    const head = await this.headOf(agent);
    const out = { id: agent.id, name: agent.name, head, ready: await this.ready(), running: agent.rattle?.running ?? null, error: agent.rattle?.error ?? null, result: agent.rattle?.result ?? null, accepted: agent.rattle?.accepted ?? null, gate: head ? this.gate(agent, head) : { ok: false, why: 'Nothing is committed yet' } };
    if (!head) return { ...out, contracts: { rows: [], lost: [], dialect: [] }, specs: [] };
    const from = agent.baseRef?.split(' @ ')[1];
    const base = from ? await git.run('git', ['merge-base', from, head], { cwd: agent.workdir }).catch(() => null) : null;
    const [after, before] = await Promise.all([filesAt(agent.workdir, head), base && base !== head ? filesAt(agent.workdir, base) : {}]);
    const rt = (files) => Object.fromEntries(Object.entries(files).filter(([f]) => f.endsWith('.rt')));
    const c = compareContracts(rt(before), rt(after));
    // The definitions the contracts use: a change there changes what every contract means.
    const isSpec = (f) => f.endsWith('.antt');
    const specs = [...new Set([...Object.keys(after), ...Object.keys(before)].filter(isSpec))].map((f) => ({ file: f, state: !(f in after) ? 'removed' : !(f in before) ? 'new' : after[f] === before[f] ? 'same' : 'changed', text: (after[f] ?? '').slice(0, 20_000) }));
    return { ...out, contracts: { ...c, rows: c.rows.slice(0, 300), more: Math.max(0, c.rows.length - 300) }, specs };
  }
}

// ------------------------------------------------------------ getting the compiler (agentmgr rattle setup)

/** Whether Docker here can build and run it: throws with what to change. Rattle needs x86-64 and, to build, 32 GiB. */
export async function dockerFits({ exec = run, force = false } = {}) {
  const r = await exec('docker', ['info', '--format', '{{.MemTotal}} {{.Architecture}} {{.NCPU}}'], { timeout: 15_000 });
  if (r.error) throw err(409, r.error.code === 'ENOENT' ? 'Docker is not installed: https://docs.docker.com/get-docker/' : `Docker is not running: ${tidy(r.stderr).slice(0, 200)}`);
  const [mem, arch, cpus] = r.stdout.trim().split(' ');
  const gb = Number(mem) / 1024 ** 3;
  const problems = [];
  if (!/^(x86_64|amd64)$/.test(arch)) problems.push(`this Docker is ${arch}, and Rattle needs an Intel or AMD computer`);
  // Docker reports a little less than it is given.
  if (gb < 30) problems.push(`Docker has ${Math.round(gb)} GB of memory, and building Rattle needs 32 (Docker Desktop: Settings, Resources)`);
  if (problems.length && !force) throw err(409, `${problems.join('; ')}. --force tries anyway`);
  return { gb, arch, cpus: Number(cpus), problems };
}

/** What the setup container runs: copy the sources into the volume, then Rattle's own bootstrap. */
export const SETUP_SCRIPT = [
  'set -e',
  'export HOME=/rattle/home CARGO_HOME=/rattle/home/.cargo RUSTUP_HOME=/rattle/home/.rustup',
  'mkdir -p "$HOME"',
  'if [ ! -e /rattle/src/.copied ]; then rm -rf /rattle/src; cp -a /from /rattle/src; touch /rattle/src/.copied; fi',
  'cd /rattle/src/antt && rustup target add x86_64-unknown-linux-musl',
  'cd ../rattle && ./bootstrap.sh',
].join('\n');

export const setupArgs = (home) => ['run', '-d', '--init', '--platform', 'linux/amd64', '--name', SETUP, '-v', `${VOLUME}:/rattle`, '--mount', `type=bind,source=${home},target=/from,readonly`, IMAGE, 'bash', '-c', SETUP_SCRIPT];

/** Where the setup is: { state: "none" | "building" | "built" | "failed", since, tail }. */
export async function setupState({ exec = run } = {}) {
  const r = await exec('docker', ['inspect', '-f', '{{.State.Running}} {{.State.ExitCode}} {{.State.StartedAt}}', SETUP], { timeout: 10_000 });
  if (r.error) return { state: 'none' };
  const [running, code, since] = r.stdout.trim().split(' ');
  const logs = await exec('docker', ['logs', '--tail', '12', SETUP], { timeout: 15_000 });
  return { state: running === 'true' ? 'building' : code === '0' ? 'built' : 'failed', since, tail: buildTail(`${logs.stdout}\n${logs.stderr}`, 1500) };
}

/** Get Rattle's sources at a commit into `home` (left alone when they are there). */
export async function fetchSources(home, ref = RATTLE_REF) {
  if (fs.existsSync(path.join(home, 'skills', 'rattle', 'SKILL.md'))) return { there: true };
  if (!/^[\w./-]+$/.test(ref) || ref.startsWith('-')) throw err(400, 'ref: a commit or a branch');
  if (fs.existsSync(home) && fs.readdirSync(home).length) throw err(409, `${home} has other files in it`);
  fs.mkdirSync(path.dirname(home), { recursive: true });
  const tmp = `${home}.part-${process.pid}`;
  try {
    fs.mkdirSync(tmp);
    await git.run('git', ['init', '-q'], { cwd: tmp });
    await git.run('git', ['fetch', '-q', '--depth', '1', RATTLE_REPO, ref], { cwd: tmp, timeout: 30 * 60_000 });
    await git.run('git', ['checkout', '-q', 'FETCH_HEAD'], { cwd: tmp, timeout: 10 * 60_000 });
    fs.rmSync(home, { recursive: true, force: true });
    fs.renameSync(tmp, home);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { there: false };
}

/** The report as Markdown, for the command line. */
export function rattleMarkdown(v, { contracts = true } = {}) {
  const r = v.result;
  const out = [`# Proofs: ${v.name}`, ''];
  if (!v.ready.ok) out.push(`! ${v.ready.why}`, '');
  if (v.running) out.push(`Checking ${v.running.head.slice(0, 9)} now.`, '');
  if (v.error && !v.running) out.push(`! The last check could not run: ${v.error.message}`, '');
  if (r) {
    const taken = v.accepted?.head === r.head;
    out.push(`${r.head.slice(0, 9)}: ${r.ok ? 'every proof passed' : r.build.ok ? 'built, but not fully proved' : 'the build failed'} (${r.seconds} s)${taken ? ', taken by you as it is' : ''}${r.head !== v.head ? '. There is a newer commit, not checked yet' : ''}`, '');
    for (const x of r.shortcuts) out.push(`- ${x.file}:${x.line} ${x.what}${x.text ? `: \`${x.text}\`` : ''}`);
    if (r.shortcuts.length) out.push('');
    if (!r.build.ok) out.push('```', r.build.output, '```', '');
  } else if (!v.running) out.push('Not checked yet: agentmgr rattle check <agent>', '');
  out.push(v.gate.ok ? 'It may merge.' : `Not merged: ${v.gate.why}.`, '');
  if (!contracts) return `${out.join('\n')}\n`;
  const c = v.contracts;
  out.push('## Contracts', '', 'A proof shows that the code does what these say, not that they say what you want.', '');
  for (const l of c.lost) out.push(`- ! ${l}`);
  for (const f of c.dialect) out.push(`- ${f} is in the Rust dialect: without a contract, only memory safety is proved`);
  for (const x of c.rows.filter((x) => x.promises || x.state === 'removed')) out.push(`### ${x.name} (${x.state}${x.less?.length ? `: ${x.less.join(', ')}` : ''})`, x.line ? `${x.file}:${x.line}` : x.file, '```', ...(x.before ? [...x.before.split('\n').map((l) => `- ${l}`), ...x.text.split('\n').filter(Boolean).map((l) => `+ ${l}`)] : [x.text]), '```', '');
  const none = c.rows.filter((x) => !x.promises && x.state !== 'removed' && x.pub);
  if (none.length) out.push(`No contract, so nothing is promised beyond safety: ${none.map((x) => x.name).join(', ')}`, '');
  const specs = v.specs.filter((x) => x.state !== 'same');
  if (specs.length) out.push(`Definitions the contracts use, new or changed: ${specs.map((x) => `${x.file} (${x.state})`).join(', ')}`, '');
  return `${out.join('\n')}\n`;
}
