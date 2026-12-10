// Only the tests a change touches: of a repository's test files, those that reach a changed file,
// and the command that runs just those. A test reaches a file when it is the file (a changed test),
// imports it directly or through other files (JavaScript and TypeScript imports and requires,
// Python imports, Go packages), names it by its path (a test that starts bin/cli.js), or is named
// after it (FooTest.java for Foo.java, foo_spec.rb for foo.rb). Review rounds tell the agent this
// command to run while it fixes; the night watch runs a merged change's recorded test command with
// only these; a flaky fix's repeated runs are only its own tests after one whole run.
//
// When the change reaches everything anyway (package manifests and lock files, test and build
// configuration, CI, conftest.py) or the command can't be told which files to run (a script that
// runs several steps, a runner this doesn't know), the whole command is kept and the reason given.
// Imports built at run time aren't seen, so this is for speed while working, not the last word:
// the whole suite still runs before a pull request where it ran before. Off with
// "testPick": { "enabled": false }; "testPick": { "commands": { "<project>": "node --test {files}" } }
// gives the command for a project where it can't be worked out.
import fs from 'node:fs';
import path from 'node:path';
import { run } from './git.js';

const CODE = /\.(m?[jt]sx?|c[jt]s|mts|py|go|java|kt|rb|rs|cs|php|swift|scala)$/;
// Files no test runs: docs, licences, images. Any other file (styles, pages, data) counts like code.
const DOCS = /\.(md|mdx|markdown|rst|txt|adoc|png|jpe?g|gif|svg|webp|ico|pdf)$|(^|\/)(LICEN[CS]E|NOTICE|AUTHORS|CHANGELOG|CODEOWNERS)[^/]*$|^docs?\//i;
const FOLLOWED = /\.(m?[jt]sx?|c[jt]s|mts|py|go)$/;
const JS = /\.(m?[jt]sx?|c[jt]s|mts)$/;
const NAMED_TEST = /(^|\/)__tests__\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_(test|spec)\.(py|go|rb)$|(Tests?|Spec|IT)\.(java|kt|scala|cs|swift)$/;
const TEST_DIR = /(^|\/)(tests?|spec)\//;
const NOT_A_TEST = /(^|\/)(fixtures?|helpers?|utils?|support|mocks?|__mocks__|data|snapshots?|__snapshots__)(\/|$)|(^|\/)(setup|helpers?|utils?|conftest)[^/]*$/i;
// Changes that reach every test.
const WIDE = [
  /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.json|deno\.lock)$/,
  /(^|\/)(jest|vitest|vite|babel|webpack|rollup|esbuild|playwright|karma|ava|mocha)\.config\.[^/]+$|(^|\/)\.(babelrc|mocharc|swcrc)[^/]*$|(^|\/)tsconfig[^/]*\.json$/,
  /(^|\/)(pytest\.ini|tox\.ini|setup\.cfg|setup\.py|pyproject\.toml|requirements[^/]*\.txt|poetry\.lock|uv\.lock|Pipfile(\.lock)?|conftest\.py)$/,
  /(^|\/)(go\.mod|go\.sum|Cargo\.toml|Cargo\.lock|Gemfile(\.lock)?|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|Makefile|\.env[^/]*)$/,
  /^\.github\//,
  /(^|\/)(setupTests|jest\.setup|vitest\.setup|test-setup|global-setup)\.[^/]+$/,
];
const MAX_FILES = 20_000;
const MAX_READ = 2 * 1024 * 1024; // of each file, from its start
const MAX_TOTAL = 128 * 1024 * 1024;

export const pickSettings = (config = {}) => ({ enabled: config.testPick?.enabled !== false, commands: config.testPick?.commands ?? {} });

/** The command template set for a project ({ key, name, shortcut } as manager.projectInfo gives), or null. */
export function templateFor(settings, info = {}) {
  const c = settings.commands ?? {};
  for (const k of [info.shortcut, info.name, info.key]) if (k && typeof c[k] === 'string' && c[k].trim()) return c[k].trim();
  return null;
}

/** A test file, given whether the repository names its tests (foo.test.js) or keeps them in test/. */
export function isTest(file, named = true) {
  if (!CODE.test(file)) return false;
  if (NAMED_TEST.test(file)) return true;
  return !named && TEST_DIR.test(file) && !NOT_A_TEST.test(file);
}

/** The changed file that makes every test worth running, or null. */
export const wideChange = (files) => files.find((f) => WIDE.some((re) => re.test(f))) ?? null;

/** What a file uses: the specifiers it imports, requires or names as a path, as written. */
export function usesOf(file, text) {
  const out = new Set();
  const add = (s) => s && s.length < 300 && out.add(s);
  if (JS.test(file)) {
    for (const m of text.matchAll(/(?:^|[^\w$.])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|[^\w$.])import\s*['"]([^'"]+)['"]|(?:^|[^\w$.])(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1] ?? m[2] ?? m[3]);
  } else if (file.endsWith('.py')) {
    for (const m of text.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\s+\(?([\w\s,*]+)\)?|^\s*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm)) {
      if (m[1] !== undefined) {
        add(`py:${m[1]}`);
        for (const n of m[2].split(',').map((x) => x.trim().split(/\s+/)[0]).filter((x) => x && x !== '*')) add(`py:${m[1]}${m[1].endsWith('.') ? '' : '.'}${n}`);
      } else for (const n of m[3].split(',')) add(`py:${n.trim()}`);
    }
  } else if (file.endsWith('.go')) {
    const block = text.match(/^import\s*\(([\s\S]*?)\)/m)?.[1] ?? '';
    for (const m of `${block}\n${text}`.matchAll(/^\s*(?:import\s+)?(?:[\w.]+\s+)?"([^"]+)"/gm)) add(`go:${m[1]}`);
  }
  // A path named in a string: a test that runs bin/cli.js, or reads it.
  for (const m of text.matchAll(/['"`]((?:\.{0,2}\/)?[\w@.-]+(?:\/[\w@.-]+)*\.(?:m?[jt]sx?|c[jt]s|py|go|rb|css|scss|html?|json|ya?ml|sql|graphql|proto|vue|svelte))['"`]/g)) add(`path:${m[1]}`);
  return [...out];
}

/** The repository's files a specifier names, from `file`: `has(p)` says whether p is a file. */
export function resolveUse(file, spec, { has, byBase, goModule = null, pyBySuffix = new Map() }) {
  const dir = path.posix.dirname(file);
  if (spec.startsWith('py:')) {
    const name = spec.slice(3);
    const dots = name.match(/^\.*/)[0].length;
    const rest = name.slice(dots).replace(/\./g, '/');
    if (!rest) return [];
    if (dots) {
      const p = path.posix.join(dir, ...Array(dots - 1).fill('..'), rest);
      return [`${p}.py`, `${p}/__init__.py`].filter(has).slice(0, 1);
    }
    // Absolute: wherever the package sits (the top, src/, or a folder of its own).
    return [...(pyBySuffix.get(`${rest}.py`) ?? []), ...(pyBySuffix.get(`${rest}/__init__.py`) ?? [])];
  }
  if (spec.startsWith('go:')) {
    const imp = spec.slice(3);
    if (!goModule || !(imp === goModule || imp.startsWith(`${goModule}/`))) return [];
    return [`go-pkg:${imp.slice(goModule.length).replace(/^\//, '') || '.'}`];
  }
  if (spec.startsWith('path:')) {
    const p = spec.slice(5);
    const tries = [path.posix.normalize(path.posix.join(dir, p)), path.posix.normalize(p.replace(/^\.\//, ''))];
    const hit = tries.find(has);
    if (hit) return [hit];
    const same = byBase.get(path.posix.basename(p)) ?? [];
    return same.length === 1 ? same : [];
  }
  if (!spec.startsWith('.') && !spec.startsWith('/')) return [];
  const p = path.posix.normalize(spec.startsWith('/') ? spec.slice(1) : path.posix.join(dir, spec));
  const stem = p.replace(/\.(m?js|cjs|jsx)$/, '');
  const exts = ['.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];
  for (const c of [p, ...exts.map((e) => stem + e), ...exts.map((e) => `${p}/index${e}`)]) if (has(c)) return [c];
  return [];
}

const testStem = (f) =>
  path.posix
    .basename(f)
    .replace(/\.[^.]+$/, '')
    .replace(/^test_|[._-](test|spec)$|_(test|spec)$|(Tests?|Spec|IT)$/, '')
    .toLowerCase();

/**
 * The tests that reach `changed`, from the files in `files` (paths from the same folder),
 * read with `read(path)`. → { tests, total, all, why, unreached }: `all` when every test should
 * run (the reason in `why`), `unreached` the changed code no test was seen reaching.
 */
export function pickFrom(files, changed, read) {
  const list = files.slice(0, MAX_FILES);
  const known = new Set(list);
  const named = list.some((f) => NAMED_TEST.test(f) && CODE.test(f));
  const tests = list.filter((f) => isTest(f, named));
  const base = { total: tests.length, unreached: [] };
  const wide = wideChange(changed);
  if (wide) return { ...base, tests, all: true, why: `${wide} changed, which every test depends on` };
  const code = changed.filter((f) => CODE.test(f) || !DOCS.test(f));
  if (!code.length) return { ...base, tests: [], all: false, why: changed.length ? 'Only docs changed' : 'Nothing changed' };
  if (!tests.length) return { ...base, tests: [], all: true, why: 'No test files found here' };
  if (files.length > MAX_FILES) return { ...base, tests, all: true, why: `Too many files to follow (${files.length})` };
  const has = (p) => known.has(p) || changed.includes(p);
  const byBase = new Map();
  for (const f of list) byBase.set(path.posix.basename(f), [...(byBase.get(path.posix.basename(f)) ?? []), f]);
  const goModule = known.has('go.mod') ? (read('go.mod') ?? '').match(/^module\s+(\S+)/m)?.[1] ?? null : null;
  // Each Python file under every ending of its path: shop/price.py is found from "shop.price".
  const pyBySuffix = new Map();
  for (const f of list) {
    if (!f.endsWith('.py')) continue;
    const parts = f.split('/');
    for (let i = 0; i < parts.length; i++) {
      const k = parts.slice(i).join('/');
      pyBySuffix.set(k, [...(pyBySuffix.get(k) ?? []), f]);
    }
  }
  // Who uses each file (and each Go package): the edges walked back from what changed.
  const usedBy = new Map();
  const edge = (to, from) => usedBy.set(to, (usedBy.get(to) ?? new Set()).add(from));
  for (const f of list) {
    if (!CODE.test(f)) continue;
    if (f.endsWith('.go')) {
      // A Go package is its folder: its files use each other.
      edge(f, `go-pkg:${path.posix.dirname(f)}`);
      edge(`go-pkg:${path.posix.dirname(f)}`, f);
    }
    const text = read(f);
    if (!text) continue;
    for (const spec of usesOf(f, text)) for (const to of resolveUse(f, spec, { has, byBase, goModule, pyBySuffix })) if (to !== f) edge(to, f);
  }
  // From each changed file back to the tests that use it, directly or not.
  const reach = (from) => {
    const found = new Set();
    const queue = [from, ...(from.endsWith('.go') ? [`go-pkg:${path.posix.dirname(from)}`] : [])];
    const seen = new Set(queue);
    while (queue.length) {
      const f = queue.shift();
      if (known.has(f) && isTest(f, named)) found.add(f);
      for (const by of usedBy.get(f) ?? []) if (!seen.has(by)) seen.add(by), queue.push(by);
    }
    // Named after it, in the same language, for languages whose imports aren't followed.
    if (!FOLLOWED.test(from) && !isTest(from, named)) for (const t of tests) if (path.posix.extname(t) === path.posix.extname(from) && testStem(t) === testStem(from)) found.add(t);
    return found;
  };
  const picked = new Set();
  const unreached = [];
  for (const c of code) {
    const found = reach(c);
    if (!found.size && !isTest(c, named)) unreached.push(c);
    for (const t of found) picked.add(t);
  }
  const sorted = [...picked].sort();
  return { tests: sorted, total: tests.length, all: false, why: sorted.length ? null : 'No test reaches what changed', unreached: unreached.slice(0, 20) };
}

const q = (s) => (/^[\w./@:=+,-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`);
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean);
const flagLike = (w) => w.startsWith('-');

/**
 * `command` narrowed to `tests`, or null when it can't be: `template` (with {files}) wins; else
 * npm/pnpm/yarn test through package.json's script, node --test, jest, vitest, mocha, pytest, go test.
 */
export function narrowCommand(command, tests, { template = null, readJson = () => null } = {}) {
  if (!tests.length) return null;
  const files = tests.map(q).join(' ');
  if (template) return template.includes('{files}') ? template.replace('{files}', files) : `${template} ${files}`;
  const cmd = String(command ?? '').trim();
  if (!cmd || /&&|\|\||[;|<>`$]/.test(cmd)) return null;
  const w = words(cmd);
  const pm = w[0];
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(pm) && (w[1] === 'test' || w[1] === 't' || (w[1] === 'run' && w[2] === 'test')) && w.length <= (w[1] === 'run' ? 3 : 2)) {
    const script = readJson('package.json')?.scripts?.test;
    if (!script || /&&|\|\||[;|<>`$]/.test(script)) return null;
    const runner = words(script).find((x) => !/=/.test(x) && !['npx', 'cross-env'].includes(x));
    if (['jest', 'vitest'].includes(runner) && !words(script).some((x, i) => i > 0 && !flagLike(x) && !/=/.test(x) && !['jest', 'vitest', 'run', 'npx', 'cross-env'].includes(x))) return `${pm} ${pm === 'npm' ? 'test --' : 'test'} ${files}`;
    // Otherwise the script's own command, narrowed and run as it is (node --test, mocha, pytest…);
    // a runner installed in the project is found through npx, as the script found it in node_modules/.bin.
    const inner = narrowCommand(script, tests);
    return inner?.replace(/^((?:[A-Za-z_]\w*=\S*\s+)*)(jest|vitest|mocha)\b/, '$1npx $2') ?? null;
  }
  // Leading VAR=value words stay as they are.
  const env = [];
  while (w.length && /^[A-Za-z_]\w*=/.test(w[0])) env.push(w.shift());
  const pre = env.length ? `${env.join(' ')} ` : '';
  const at = (name) => w.indexOf(name);
  if (w[0] === 'node' && w.includes('--test')) return `${pre}${w.filter((x, i) => i === 0 || flagLike(x)).join(' ')} ${files}`;
  const npx = w[0] === 'npx' ? 1 : 0;
  if (['jest', 'vitest'].includes(w[npx])) return `${pre}${w.filter((x, i) => i <= npx || flagLike(x) || (w[npx] === 'vitest' && x === 'run' && i === npx + 1)).join(' ')} ${files}`;
  if (w[npx] === 'mocha') return `${pre}${w.filter((x, i) => i <= npx || flagLike(x)).join(' ')} ${files}`;
  const py = at('pytest') >= 0 ? at('pytest') : w[0]?.startsWith('python') && w[1] === '-m' && w[2] === 'pytest' ? 2 : -1;
  if (py >= 0) {
    // Options that take a value keep it: -k expr, -m marker, -c file, -p plugin.
    const kept = [];
    for (let i = py + 1; i < w.length; i++) {
      if (flagLike(w[i])) {
        kept.push(w[i]);
        if (/^-[kmcp]$|^--(rootdir|confcutdir|maxfail|deselect|ignore)$/.test(w[i]) && w[i + 1]) kept.push(w[++i]);
      }
    }
    return `${pre}${w.slice(0, py + 1).join(' ')}${kept.length ? ` ${kept.join(' ')}` : ''} ${files}`;
  }
  if (w[0] === 'go' && w[1] === 'test') {
    const pkgs = [...new Set(tests.filter((t) => t.endsWith('.go')).map((t) => `./${path.posix.dirname(t)}`.replace(/^\.\/\.$/, '.')))];
    if (!pkgs.length) return null;
    return `${pre}go test ${w.slice(2).filter(flagLike).join(' ')} ${pkgs.join(' ')}`.replace(/\s+/g, ' ').trim();
  }
  return null;
}

/** The files under `dir` (tracked and new), paths from it. */
async function filesIn(dir) {
  const out = await run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: dir, timeout: 60_000 });
  return out.split('\n').filter((f) => f && !f.endsWith('/'));
}

/** What changed in `dir` since `base` (commits and the working tree), as paths from `dir` like the files listed. */
export async function changedSince(dir, base) {
  const [diff, added] = await Promise.all([run('git', ['diff', '--name-only', '--relative', '--no-renames', base], { cwd: dir, timeout: 60_000 }), run('git', ['ls-files', '--others', '--exclude-standard'], { cwd: dir, timeout: 60_000 }).catch(() => '')]);
  // A folder (another repository inside this one) is not a file.
  return [...new Set([...diff.split('\n'), ...added.split('\n')].filter((f) => f && !f.endsWith('/')))];
}

/**
 * The tests in `dir` that reach the change (`changed`, or what changed since `base`) and the
 * command for them. → { command, full, narrowed, tests, total, changed, all, why, unreached }:
 * `command` is the one to run (`full` when it couldn't be narrowed, null when nothing needs one).
 */
export async function testsFor(dir, { base = null, changed = null, command = null, template = null } = {}) {
  const files = await filesIn(dir);
  const ch = (changed ?? (base ? await changedSince(dir, base) : [])).map((f) => f.replace(/^\.\//, ''));
  // Read ahead, a few at a time, so a big repository doesn't hold the daemon up; past MAX_TOTAL, not followed.
  const texts = new Map();
  const wanted = files.filter((f) => CODE.test(f) || f === 'go.mod' || f === 'package.json').slice(0, MAX_FILES);
  let total = 0;
  const readOne = async (f) => {
    const fh = await fs.promises.open(path.join(dir, f), 'r').catch(() => null);
    if (!fh) return;
    try {
      const buf = Buffer.alloc(Math.min((await fh.stat()).size, MAX_READ));
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      total += bytesRead;
      texts.set(f, buf.subarray(0, bytesRead).toString('utf8'));
    } finally {
      await fh.close();
    }
  };
  for (let i = 0; i < wanted.length && total <= MAX_TOTAL; i += 32) await Promise.all(wanted.slice(i, i + 32).map(readOne));
  const tooBig = total > MAX_TOTAL;
  const read = (f) => texts.get(f) ?? null;
  // Too big to follow: every test, as for a change that reaches them all.
  const p = tooBig ? { ...pickFrom(files, ['package.json'], read), why: `Too much code to follow (over ${MAX_TOTAL >> 20} MB)` } : pickFrom(files, ch, read);
  const readJson = (f) => {
    try {
      return JSON.parse(read(f));
    } catch {
      return null;
    }
  };
  const out = { full: command, changed: ch, ...p };
  if (p.all || !command) return { ...out, command, narrowed: false };
  if (!p.tests.length) return { ...out, command: p.why === 'No test reaches what changed' ? command : null, narrowed: false };
  const narrowed = narrowCommand(command, p.tests, { template, readJson });
  if (!narrowed) return { ...out, command, narrowed: false, why: `"${command}" can't be told which files to run: set "testPick": { "commands": { "<project>": "<command> {files}" } } in config.json` };
  return { ...out, command: narrowed, narrowed: true };
}

/** "3 of 120 test files" and why, for messages and the CLI. */
export function pickLine(r) {
  if (r.narrowed) return `${r.tests.length} of ${r.total} test file${r.total === 1 ? '' : 's'}, those that reach the ${r.changed.length} changed file${r.changed.length === 1 ? '' : 's'}`;
  return r.why ?? 'the whole suite';
}
