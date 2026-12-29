// The sandbox: checks Agent Manager runs by itself (a stack's parts, an agent's proof commands, the
// night watch, outcome reads, Test the tests) run in a throwaway Linux machine instead of on this
// computer. The machine is unkernel (a real Linux kernel compiled to WebAssembly, Alpine inside),
// in a process of its own (sandbox-runner.mjs) on Node 24 or newer. The folder is mounted read-only
// and copied in, so a check can't change it, see the rest of this computer (your home folder, its
// keychain, other projects), or reach the network unless you name the hosts it may. Off until
// turned on; set up with `agentmgr sandbox checks setup` (unkernel and Node 24 installed into
// ~/.agentmanager/sandbox, nothing global). Slower than running here (about 10 to 20 times for
// work that computes), so it is for the checks, not an agent's own work. Not a hardened boundary
// against code written to break out of it; a careless or nosy check is what it keeps in.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from './config.js';
import { runCheck } from './standards.js';

// The build of unkernel set up and tried (a bare `npm install unkernel` gives an empty placeholder).
export const UNKERNEL_VERSION = '0.3.0-261202-b033dc7';
// The checks that can run in it, and the ones that do once it is on: the commands an agent or a
// model wrote (its proof, the night watch running them again, an outcome's read) and a stack's parts.
// Test the tests runs a command once per small break, so it stays here unless you add it.
export const KINDS = ['stack', 'proof', 'nightwatch', 'outcome', 'mutate', 'practice'];
export const DEFAULT_FOR = ['stack', 'proof', 'nightwatch', 'outcome'];
const KIND_WORDS = { stack: "a stack's parts", proof: "an agent's proof commands", nightwatch: 'the night watch', outcome: "an outcome's read", mutate: 'Test the tests', practice: 'scoring practice' };
const RUNNER = fileURLToPath(new URL('./sandbox-runner.mjs', import.meta.url));
const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export const sandboxDir = () => path.join(paths.home, 'sandbox');

/** config.sandbox, checked: { on, for, net (hosts a check may reach), memoryMiB, packages }. */
export function sandboxSettings(config = {}) {
  const s = config.sandbox ?? {};
  const list = (v, ok) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().toLowerCase()).filter(ok))] : null);
  return {
    on: s.on === true,
    for: list(s.for, (k) => KINDS.includes(k)) ?? DEFAULT_FOR,
    net: list(s.net, (h) => HOST.test(h)) ?? [],
    memoryMiB: Math.min(Math.max(Number(s.memoryMiB) || 2048, 512), 8192),
    // Alpine packages beyond the ones found from the project's files (apk names).
    packages: list(s.packages, (p) => /^[a-z0-9][a-z0-9+._-]{0,60}$/.test(p)) ?? [],
  };
}

/** The Alpine packages a project's checks need, from its files: Node, Python, Go, Rust, git. */
export function packagesFor(dir, extra = []) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const out = ['git'];
  if (has('package.json')) out.push('nodejs', 'npm');
  if (has('pnpm-lock.yaml')) out.push('pnpm');
  if (has('yarn.lock')) out.push('yarn');
  if (has('pyproject.toml') || has('setup.py') || has('requirements.txt')) out.push('python3', 'py3-pip', 'py3-pytest');
  if (has('go.mod')) out.push('go');
  if (has('Cargo.toml')) out.push('cargo');
  if (has('Makefile')) out.push('make');
  return [...new Set([...out, ...extra])].sort();
}

const major = (v) => Number(String(v).replace(/^v/, '').split('.')[0]) || 0;

/** The Node that runs the machine: this one if it is 24 or newer, else the one set up beside it. */
export function sandboxNode(dir = sandboxDir()) {
  if (major(process.versions.node) >= 24) return process.execPath;
  const own = path.join(dir, 'node_modules', '.bin', 'node');
  return fs.existsSync(own) ? own : null;
}

/** Where unkernel is, if set up (its package.json), and which build. */
export function unkernelAt(dir = sandboxDir()) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', 'unkernel', 'package.json'), 'utf8'));
    return pkg.version && pkg.version !== '0.0.0' ? { dir: path.join(dir, 'node_modules', 'unkernel'), version: pkg.version } : null;
  } catch {
    return null;
  }
}

/** What the sandbox is, for Settings and `agentmgr sandbox`: on, set up, and what's missing. */
export function sandboxStatus(config = {}, dir = sandboxDir()) {
  const s = sandboxSettings(config);
  const unk = unkernelAt(dir);
  const node = sandboxNode(dir);
  let nodeVersion = null;
  if (node === process.execPath) nodeVersion = process.version;
  else if (node) {
    try {
      nodeVersion = execFileSync(node, ['--version'], { encoding: 'utf8', timeout: 20_000 }).trim();
    } catch {}
  }
  const problems = [];
  if (!unk) problems.push('unkernel is not set up');
  if (!node || major(nodeVersion) < 24) problems.push('it needs Node 24 or newer');
  let snapshots = 0;
  try {
    snapshots = fs.readdirSync(path.join(dir, 'snaps')).filter((f) => f.endsWith('.snap')).length;
  } catch {}
  return { ...s, ready: !problems.length, problems, unkernel: unk?.version ?? null, node: nodeVersion, dir, snapshots, kinds: KINDS.map((k) => ({ kind: k, words: KIND_WORDS[k], on: s.for.includes(k) })), setup: 'agentmgr sandbox checks setup' };
}

/**
 * Set it up: unkernel (the build tried) and, when this Node is older than 24, Node 24, installed
 * with npm into ~/.agentmanager/sandbox (nothing global). `npm` can be a stand-in for tests.
 */
export function setupSandbox({ dir = sandboxDir(), npm = 'npm', log = () => {}, run = defaultRun } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const pkg = path.join(dir, 'package.json');
  if (!fs.existsSync(pkg)) fs.writeFileSync(pkg, JSON.stringify({ name: 'agentmgr-sandbox', private: true, description: 'unkernel for Agent Manager checks (agentmgr sandbox)' }, null, 1));
  const wants = [`unkernel@${UNKERNEL_VERSION}`, ...(major(process.versions.node) >= 24 ? [] : ['node@24'])];
  log(`npm install ${wants.join(' ')} (into ${dir})`);
  return run(npm, ['install', '--no-audit', '--no-fund', '--save-exact', '--loglevel=error', ...wants], { cwd: dir });
}

function defaultRun(cmd, args, { cwd }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} exited with ${code}`))));
  });
}

/** The top-level links in a folder to somewhere outside it (a stack check's dependency folders). */
function outsideLinks(cwd) {
  const out = [];
  let real;
  try {
    real = fs.realpathSync(cwd);
  } catch {
    return out;
  }
  for (const name of fs.readdirSync(cwd)) {
    try {
      if (!fs.lstatSync(path.join(cwd, name)).isSymbolicLink()) continue;
      const target = fs.realpathSync(path.join(cwd, name));
      if (!target.startsWith(real + path.sep) && fs.statSync(target).isDirectory()) out.push({ name, target });
    } catch {}
  }
  return out;
}

/**
 * The folder's git history, for a check that asks git about it: only its objects are mounted
 * (read-only) and the copy gets a repository of its own that reads them (git's alternates), with the
 * folder's branch, refs and staged changes (its index, copied). Only when the folder is a
 * repository's top; never its config (remotes and their tokens stay here). Null when it isn't one
 * or git can't say.
 */
export function gitFor(cwd) {
  const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const quiet = (...a) => {
    try {
      return git(...a);
    } catch {
      return '';
    }
  };
  try {
    if (fs.realpathSync(git('rev-parse', '--show-toplevel')) !== fs.realpathSync(cwd)) return null;
    const dir = fs.realpathSync(git('rev-parse', '--absolute-git-dir'));
    const common = fs.realpathSync(path.resolve(cwd, git('rev-parse', '--git-common-dir')));
    const refs = quiet('for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/tags', 'refs/remotes').split('\n').filter(Boolean).slice(0, 5000);
    const file = (f) => (fs.existsSync(f) ? f : null);
    return { objects: path.join(common, 'objects'), index: file(path.join(dir, 'index')), shallow: file(path.join(common, 'shallow')), head: quiet('rev-parse', '--verify', '-q', 'HEAD') || null, branch: quiet('symbolic-ref', '-q', 'HEAD') || null, refs };
  } catch {
    return null;
  }
}

// One machine at a time: each takes about a gigabyte while it runs.
let queue = Promise.resolve();

/**
 * Run one command in the sandbox: { ok, code, ms, tail, sandbox: 'unkernel' }, as runCheck does.
 * Never falls back to running here: a check that can't start says why.
 */
export function runSandboxed(command, { cwd, timeoutMs = 600_000, config = {}, dir = sandboxDir(), runner = RUNNER, node = null } = {}) {
  const s = sandboxSettings(config);
  const started = Date.now();
  const failed = (why) => ({ ok: false, code: null, ms: Date.now() - started, tail: `The sandbox could not run it: ${why}`, sandbox: 'unkernel' });
  const unk = unkernelAt(dir);
  const bin = node ?? sandboxNode(dir);
  if (!unk || !bin) return Promise.resolve(failed(`${!unk ? 'unkernel is not set up' : 'it needs Node 24 or newer'}. Set it up with: agentmgr sandbox checks setup (or turn the sandbox off in Settings)`));
  // Never your home folder or the whole disk (an outcome's read falls back to home when the
  // agent's folder is gone): the check then starts in an empty folder.
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  const folder = cwd && real(cwd) && ![real(os.homedir()), '/'].includes(real(cwd)) ? cwd : null;
  const job = {
    unkernel: unk.dir,
    cwd: folder,
    command,
    packages: folder ? packagesFor(folder, s.packages) : packagesFor(os.tmpdir(), s.packages),
    net: s.net,
    memoryMiB: s.memoryMiB,
    links: folder ? outsideLinks(folder) : [],
    git: folder ? gitFor(folder) : null,
    snaps: path.join(dir, 'snaps'),
    cache: path.join(dir, 'cache'),
    timeoutMs,
  };
  const go = () =>
    new Promise((resolve) => {
      // The index and shallow list, copied to a folder of their own: the rest of .git isn't mounted.
      let meta = null;
      if (job.git) {
        try {
          meta = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-sandbox-git-'));
          if (job.git.index) fs.copyFileSync(job.git.index, path.join(meta, 'index'));
          if (job.git.shallow) fs.copyFileSync(job.git.shallow, path.join(meta, 'shallow'));
          job.git.meta = meta;
        } catch {
          job.git = null;
        }
      }
      const resolveDone = resolve;
      resolve = (r) => {
        if (meta) fs.rmSync(meta, { recursive: true, force: true });
        resolveDone(r);
      };
      let out = '';
      let err = '';
      let timedOut = false;
      const child = spawn(bin, [runner], { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: process.env.HOME, UNKERNEL_CACHE_DIR: job.cache } });
      // Booting and setting up a new machine (packages from Alpine's mirror) is not the check's time.
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs + 120_000);
      child.stdout.on('data', (d) => (out = (out + d).slice(-20_000)));
      child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
      child.on('error', (e) => (clearTimeout(timer), resolve(failed(e.message))));
      child.on('close', () => {
        clearTimeout(timer);
        if (timedOut) return resolve({ ...failed(`stopped after ${Math.round(timeoutMs / 1000)} seconds`), tail: `(stopped after ${Math.round(timeoutMs / 1000)} seconds, in the sandbox)` });
        const line = out.trim().split('\n').reverse().find((l) => l.startsWith('{"sandbox":'));
        let r;
        try {
          r = JSON.parse(line);
        } catch {
          return resolve(failed((err || out).trim().slice(-600) || 'it stopped without a result'));
        }
        if (r.error) return resolve(failed(r.error));
        const tail = String(r.tail ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
        resolve({ ok: r.code === 0 && !r.timedOut, code: r.timedOut ? null : r.code, ms: r.ms ?? Date.now() - started, tail: r.timedOut ? `${tail}\n(stopped after ${Math.round(timeoutMs / 1000)} seconds)`.trim() : tail.slice(-1500), sandbox: 'unkernel', ...(r.setupMs ? { setupMs: r.setupMs } : {}) });
      });
      child.stdin.end(JSON.stringify(job));
    });
  const p = queue.then(go, go);
  queue = p.catch(() => {});
  return p;
}

/** The run(command, { cwd, timeoutMs }) a feature is given: in the sandbox when it is on for `kind`. */
export function checkRunner(kind, { config, run = runCheck, sandboxed = runSandboxed } = {}) {
  return (command, opts = {}) => {
    const s = sandboxSettings(config);
    return s.on && s.for.includes(kind) ? sandboxed(command, { ...opts, config }) : run(command, opts);
  };
}

/** The settings changed from Settings: on, which checks, the hosts they may reach. */
export function patchSandbox(config, body = {}) {
  const cur = config.sandbox ?? {};
  const next = { ...cur };
  if (body.on !== undefined) next.on = Boolean(body.on);
  if (body.for !== undefined) next.for = sandboxSettings({ sandbox: { for: body.for } }).for;
  if (body.net !== undefined) {
    const raw = Array.isArray(body.net) ? body.net : String(body.net).split(/[\s,]+/);
    const bad = raw.map((h) => String(h).trim().toLowerCase()).filter((h) => h && !HOST.test(h));
    if (bad.length) throw Object.assign(new Error(`Not a host name: ${bad.join(', ')}`), { status: 400 });
    next.net = sandboxSettings({ sandbox: { net: raw } }).net;
  }
  config.sandbox = next;
  return next;
}
