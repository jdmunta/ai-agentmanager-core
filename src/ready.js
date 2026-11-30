// Ready worktrees: a new agent's worktree comes with what a fresh checkout lacks, so the agent
// starts on the work instead of on installs.
//   - The files your checkout's .worktreeinclude names (gitignore patterns: .env, local config),
//     when git ignores them, copied from your checkout.
//   - node_modules cloned from your checkout (copy-on-write: APFS on macOS, reflinks on Linux;
//     never a slow full copy) when the lockfile and package.json are the same.
//   - The project's setup command (`npm ci`, `uv sync`, a script), run in the new worktree.
//   - One worktree kept ready per project (off unless turned on): checked out, copied and set up
//     ahead, then handed to the next agent, moved to the latest base and set up again only if
//     its lockfiles changed.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as git from './git.js';

export const DEPS = [{ dir: 'node_modules', manifest: 'package.json', locks: ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb'] }];
// What a setup command reads that, changed, means it has to run again.
export const LOCKS = [...DEPS.flatMap((d) => [d.manifest, ...d.locks]), 'uv.lock', 'poetry.lock', 'requirements.txt', 'Pipfile.lock', 'Gemfile.lock', 'go.sum', 'Cargo.lock', 'composer.lock'];
const SETUP_TIMEOUT_MS = 20 * 60_000;
const TAIL = 4000;

const sha = (file) => {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
};
/** What the lockfiles in `dir` say, for "did they change": { file: sha }. */
export const lockPrint = (dir) => Object.fromEntries(LOCKS.map((f) => [f, sha(path.join(dir, f))]).filter(([, v]) => v));
export const samePrint = (a = {}, b = {}) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

const exec = (cmd, args, opts = {}) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 120_000, maxBuffer: 16 * 1024 * 1024, ...opts }, (e, out) => (e ? reject(e) : resolve(String(out)))));

/** Copy-on-write copy of a folder; false when this file system can't (no full copy then). */
export async function cloneDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const args = process.platform === 'darwin' ? ['-cR', src, dest] : ['-R', '--reflink=always', src, dest];
  try {
    await exec('cp', args);
    return true;
  } catch {
    fs.rmSync(dest, { recursive: true, force: true });
    return false;
  }
}

/** Paths (relative, folders end with "/") the checkout's .worktreeinclude names that git ignores. */
export async function includedPaths(checkout, includeFile = path.join(checkout, '.worktreeinclude')) {
  if (!fs.existsSync(includeFile)) return [];
  const list = async (...args) => (await git.run('git', ['ls-files', '--others', '--ignored', '--directory', '-z', ...args], { cwd: checkout, trim: false })).split('\0').filter(Boolean);
  const [named, ignored] = await Promise.all([list(`--exclude-from=${includeFile}`), list('--exclude-standard')]);
  const ignoredSet = new Set(ignored);
  const under = (p) => p.split('/').some((_, i, parts) => i < parts.length - 1 && ignoredSet.has(`${parts.slice(0, i + 1).join('/')}/`));
  return named.filter((p) => ignoredSet.has(p) || under(p));
}

/** Copy what .worktreeinclude names from `checkout` into `workdir`. */
async function copyIncluded(checkout, workdir) {
  const own = path.join(workdir, '.worktreeinclude');
  const paths = await includedPaths(checkout, fs.existsSync(own) ? own : undefined).catch(() => []);
  const copied = [];
  for (const rel of paths) {
    const from = path.join(checkout, rel);
    const to = path.join(workdir, rel);
    if (fs.existsSync(to)) continue;
    try {
      if (rel.endsWith('/')) {
        if (!(await cloneDir(from.replace(/\/$/, ''), to.replace(/\/$/, '')))) fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
      } else {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
      }
      copied.push(rel);
    } catch {}
  }
  return copied;
}

/** Clone dependency folders from `checkout` when what they were installed from is the same. */
async function cloneDeps(checkout, workdir) {
  const cloned = [];
  for (const d of DEPS) {
    const from = path.join(checkout, d.dir);
    const to = path.join(workdir, d.dir);
    if (!fs.existsSync(from) || fs.existsSync(to)) continue;
    const locks = d.locks.filter((f) => fs.existsSync(path.join(checkout, f)) || fs.existsSync(path.join(workdir, f)));
    const same = (f) => sha(path.join(checkout, f)) === sha(path.join(workdir, f));
    if (!locks.length || !same(d.manifest) || !locks.every(same)) continue;
    if (await cloneDir(from, to)) cloned.push(d.dir);
  }
  return cloned;
}

/** Run the project's setup command in `workdir`: { command, ok, code, ms, tail, log }. */
export function runSetup(command, workdir, { signal, log, env = {} } = {}) {
  const started = Date.now();
  return new Promise((resolve) => {
    let tail = '';
    const out = log ? fs.createWriteStream(log, { flags: 'a' }) : null;
    out?.write(`$ ${command}\n`);
    const child = spawn('/bin/sh', ['-c', command], { cwd: workdir, env: { ...process.env, AGENTMGR_SETUP: '1', ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const take = (b) => {
      out?.write(b);
      tail = (tail + b.toString()).slice(-TAIL);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const kill = () => {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {}
    };
    const timer = setTimeout(() => {
      tail += `\n(stopped after ${SETUP_TIMEOUT_MS / 60_000} minutes)`;
      kill();
    }, SETUP_TIMEOUT_MS);
    signal?.addEventListener('abort', kill, { once: true });
    const done = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', kill);
      out?.end(`\n(exit ${code})\n`);
      resolve({ command, ok: code === 0, code, ms: Date.now() - started, tail: tail.trim(), log: log ?? null });
    };
    child.on('error', (e) => {
      tail += `\n${e.message}`;
      done(127);
    });
    child.on('close', (code, sig) => done(code ?? (sig ? 128 : 1)));
  });
}

/**
 * Make a fresh worktree ready: copies from `checkout` (your own checkout of the project, or null
 * for a shared clone, which has none), then the setup command. What was done, for the agent's detail.
 */
export async function makeReady({ workdir, checkout, setup, signal, progress = () => {}, log }) {
  const out = { copied: [], cloned: [], setup: null, at: new Date().toISOString() };
  if (checkout && fs.existsSync(checkout)) {
    progress({ phase: 'Copying local files' });
    out.copied = await copyIncluded(checkout, workdir);
    out.cloned = await cloneDeps(checkout, workdir);
  }
  if (setup) {
    signal?.throwIfAborted();
    progress({ phase: `Setting up: ${setup}` });
    out.setup = await runSetup(setup, workdir, { signal, log });
    signal?.throwIfAborted();
  }
  out.locks = lockPrint(workdir);
  return out;
}

/** Whether a project gets anything made ready (otherwise its worktrees are left as they are). */
export const readyWanted = (entry) => Boolean(entry && (entry.setup || entry.spare));

/** A one-line summary of what was made ready, or null. */
export function readySummary(r) {
  if (!r) return null;
  const parts = [];
  if (r.spare) parts.push('started in the worktree kept ready');
  if (r.copied?.length) parts.push(`copied ${r.copied.join(', ')}`);
  if (r.cloned?.length) parts.push(`cloned ${r.cloned.join(', ')} from your checkout`);
  if (r.setup) parts.push(r.setup.ok ? `ran ${r.setup.command} (${Math.round(r.setup.ms / 1000)} s)` : `${r.setup.command} failed (exit ${r.setup.code})`);
  return parts.length ? parts.join('; ') : null;
}

/** For the agent's instructions: what is in its worktree already, or what failed. */
export function readyPrompt(r) {
  if (r.setup && !r.setup.ok) {
    return `This worktree was prepared for you, but the project's setup command \`${r.setup.command}\` failed (exit ${r.setup.code})${r.setup.log ? `; its output is in ${r.setup.log}` : ''}. Fix what it needs, or run it again, before relying on installed dependencies.`;
  }
  const deps = r.cloned?.length || r.setup?.ok;
  return `This worktree was prepared for you before you started (${r.summary}).${deps ? " Dependencies are installed: don't install them again unless you change what they come from." : ''}`;
}
