// One check in the sandbox (sandbox.js), in a process of its own on Node 24 or newer. Reads the job
// as JSON on stdin; prints one line of JSON: {"sandbox":1, code, tail, ms, setupMs} or {"sandbox":1, error}.
// The machine: Alpine on unkernel, with the project's packages added from Alpine's mirror the first
// time (the only hosts it may reach then) and kept as a snapshot, so later checks start from it in
// a fraction of a second. The folder is mounted read-only at /work and copied to /tmp/w (without
// .git); links to dependency folders outside it are mounted read-only beside it, and its git objects
// (not its config) at /git/objects, read by a repository of the copy's own. The network is refused
// unless the job names hosts it may reach.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const say = (o) => process.stdout.write(`${JSON.stringify({ sandbox: 1, ...o })}\n`);
const read = async () => {
  let s = '';
  for await (const d of process.stdin) s += d;
  return JSON.parse(s);
};
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

async function main() {
  const job = await read();
  const t0 = performance.now();
  const u = await import(pathToFileURL(path.join(job.unkernel, 'dist', 'node.mjs')).href);
  const support = u.checkSupport?.();
  if (support && support.ok === false) return say({ error: `this Node can't run it: ${support.problems.join('; ')}` });
  const version = JSON.parse(fs.readFileSync(path.join(job.unkernel, 'package.json'), 'utf8')).version;
  const key = crypto.createHash('sha256').update(`${version}\n${job.memoryMiB}\n${[...job.packages].sort().join(' ')}`).digest('hex').slice(0, 16);
  fs.mkdirSync(job.snaps, { recursive: true });
  const snapFile = path.join(job.snaps, `${key}.snap`);

  // The network: Alpine's mirror while setting up, then only the hosts named (none by default).
  // Connections are allowed by the name the guest asked for (TLS SNI, HTTP Host or its lookup).
  const hosts = new Set(job.net ?? []);
  let setup = true;
  const name = (i) => (i.name ?? i.dnsName ?? '').toLowerCase();
  const net = u.policyBackend(
    u.directBackend(),
    (i) => (i.port === 53 ? setup || hosts.size > 0 : setup ? /(^|\.)alpinelinux\.org$/.test(name(i)) : hosts.has(name(i))),
    { connectByName: true },
  );
  const distro = await u.fetchDistro('alpine');
  const opts = { distro, net, memoryMiB: job.memoryMiB };

  let vm = null;
  let setupMs = 0;
  if (fs.existsSync(snapFile)) {
    try {
      vm = await u.createKernel({ ...opts, restore: u.decodeSnapshot(fs.readFileSync(snapFile)) });
    } catch {
      fs.rmSync(snapFile, { force: true }); // another build, or a disk that changed: made again
      vm = null;
    }
  }
  if (!vm) {
    vm = await u.createKernel(opts);
    const add = await vm.exec('sh', ['-c', `(grep -q '/community' /etc/apk/repositories || sed -n 's#/main$#/community#p' /etc/apk/repositories | sudo tee -a /etc/apk/repositories >/dev/null) && sudo apk add --update-cache --no-progress ${job.packages.map(q).join(' ')} 2>&1 | tail -5`], { timeout: 900_000 });
    if (add.exitCode !== 0 || /ERROR|unable to select/i.test(add.stdout)) return say({ error: `setting up the machine failed: ${add.stdout.trim().slice(-500)}` });
    const tmp = `${snapFile}.${process.pid}.tmp`;
    // Kept, then started again from it (a machine goes on badly after one taken while it runs).
    await vm.snapshot({ stop: true, commit: (snap) => fs.writeFileSync(tmp, u.encodeSnapshot(snap)) });
    fs.renameSync(tmp, snapFile);
    vm = await u.createKernel({ ...opts, restore: u.decodeSnapshot(fs.readFileSync(snapFile)) });
    setupMs = Math.round(performance.now() - t0);
  }
  setup = false;

  const work = job.cwd ? await vm.mount('/work', u.nodeFs(job.cwd), { readOnly: true }) : null;
  const links = [];
  for (const [i, l] of (job.links ?? []).entries()) links.push({ ...l, at: `/links/${i}`, m: await vm.mount(`/links/${i}`, u.nodeFs(l.target), { readOnly: true }) });
  const copy = [
    'rm -rf /tmp/w && mkdir -p /tmp/w',
    ...(work ? ["cd /work && tar -cf - --exclude=./.git . | tar -xf - -C /tmp/w"] : []),
    ...links.map((l) => `rm -rf /tmp/w/${q(l.name)} && ln -s ${l.at} /tmp/w/${q(l.name)}`),
  ].join(' && ');
  const c = await vm.exec('sh', ['-c', copy], { timeout: 600_000 });
  if (c.exitCode !== 0) return say({ error: `copying the folder in failed: ${(c.stderr || c.stdout).trim().slice(-400)}` });

  // Its git history: a repository of the copy's own that reads the folder's objects (mounted
  // read-only), with its refs, branch and staged changes. Without it if that fails.
  const g = job.cwd && job.git;
  const mounts = [];
  let git = false;
  if (g) {
    try {
      mounts.push(await vm.mount('/git/objects', u.nodeFs(g.objects), { readOnly: true }));
      if (g.meta) mounts.push(await vm.mount('/git/meta', u.nodeFs(g.meta), { readOnly: true }));
      const head = g.branch ? `git symbolic-ref HEAD ${q(g.branch)}` : g.head ? `printf '%s\\n' ${q(g.head)} > .git/HEAD` : 'true';
      const r = await vm.exec('sh', ['-c', [
        'cd /tmp/w && git init -q',
        "echo /git/objects > .git/objects/info/alternates",
        'cat > .git/packed-refs',
        head,
        '{ [ ! -f /git/meta/shallow ] || cp /git/meta/shallow .git/shallow; }',
        `{ { [ -f /git/meta/index ] && cp /git/meta/index .git/index; } || { [ -z ${q(g.head ?? '')} ] || git read-tree HEAD; }; }`,
        // An index this git can't read (a split one, say) is made again from the head.
        `{ git ls-files >/dev/null 2>&1 || { rm -f .git/index && { [ -z ${q(g.head ?? '')} ] || git read-tree HEAD; }; }; }`,
        '{ git update-index -q --refresh >/dev/null 2>&1 || true; }',
      ].join(' && ')], { timeout: 120_000, input: g.refs.map((l) => `${l}\n`).join('') });
      git = r.exitCode === 0;
    } catch {}
    if (!git) await vm.exec('sh', ['-c', 'rm -rf /tmp/w/.git'], { timeout: 60_000 }).catch(() => {});
  }

  const start = performance.now();
  let r;
  let timedOut = false;
  const ac = new AbortController();
  const timer = setTimeout(() => ((timedOut = true), ac.abort()), job.timeoutMs);
  try {
    r = await vm.exec('sh', ['-c', `cd /tmp/w && (${job.command}) 2>&1`], { timeout: job.timeoutMs + 5000, signal: ac.signal, env: { CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', HOME: '/home/user', PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' } });
  } catch (e) {
    r = { stdout: e.message, exitCode: null };
  } finally {
    clearTimeout(timer);
  }
  const ms = Math.round(performance.now() - start);
  await work?.unmount().catch(() => {});
  for (const l of links) await l.m.unmount().catch(() => {});
  for (const m of mounts) await m.unmount().catch(() => {});
  say({ git, code: r.exitCode ?? (r.signal ? 128 + r.signal : null), timedOut, tail: String(r.stdout ?? '').slice(-6000), ms, setupMs });
}

main()
  .catch((e) => say({ error: String(e?.message ?? e).slice(0, 500) }))
  .finally(() => process.exit(0));
