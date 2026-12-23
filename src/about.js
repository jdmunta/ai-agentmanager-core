// What the About box and "agentmgr about" show: the release, who makes it, where to get help,
// and how this daemon runs. Nothing here leaves the machine; the update check is a separate,
// user-triggered request to the npm registry.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => {
  try {
    return fs.readFileSync(path.join(root, f), 'utf8');
  } catch {
    return '';
  }
};
const pkg = JSON.parse(read('package.json'));
const startedAt = new Date().toISOString();

/** The date in a changelog heading like "## 1.0.0 (2026-10-25)", or null. */
export function releaseDate(changelog, version) {
  const esc = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return changelog.match(new RegExp(`^##\\s+v?${esc}\\s+\\((\\d{4}-\\d{2}-\\d{2})\\)`, 'm'))?.[1] ?? null;
}

const authorName = (a) => (typeof a === 'string' ? a.replace(/\s*[<(].*$/, '') : a?.name) || null;
const repoUrl = (r) => String((typeof r === 'string' ? r : r?.url) ?? '').replace(/^git\+/, '').replace(/\.git$/, '') || null;

export function about({ port, config = {} } = {}) {
  return {
    product: 'AI Agent Manager',
    package: pkg.name,
    command: Object.keys(pkg.bin ?? {})[0] ?? null,
    version: pkg.version,
    releaseDate: releaseDate(read('CHANGELOG.md'), pkg.version),
    author: authorName(pkg.author),
    license: pkg.license,
    links: {
      repository: repoUrl(pkg.repository),
      issues: pkg.bugs?.url ?? null,
      releases: repoUrl(pkg.repository) ? `${repoUrl(pkg.repository)}/releases` : null,
      npm: `https://www.npmjs.com/package/${pkg.name}`,
    },
    daemon: {
      pid: process.pid,
      port: port ?? null,
      home: config.home ?? null,
      startedAt,
      node: process.version,
      platform: `${os.type()} ${os.release()} (${process.arch})`,
      claudeBin: config.claudeBin ?? null,
    },
  };
}

/** The version npm itself names: it has your proxy, certificates and registry (.npmrc), as the install does. */
const npmView = (name, timeoutMs) =>
  new Promise((resolve, reject) =>
    execFile('npm', ['view', `${name}@latest`, 'version', '--prefer-online'], { timeout: timeoutMs, env: process.env }, (e, out) => (e ? reject(e) : resolve(out.trim()))),
  );

/**
 * The newest version on npm: asked directly, then through the npm command when that gets no answer
 * (an office network often lets out only what goes through its proxy, which npm knows and we don't).
 */
export async function latestRelease({ fetchImpl = fetch, timeoutMs = 15_000, view = npmView, viewTimeoutMs = 30_000 } = {}) {
  let version;
  try {
    const res = await fetchImpl(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`npm answered ${res.status}`);
    ({ version } = await res.json());
  } catch (e) {
    version = await view(pkg.name, viewTimeoutMs).catch(() => null);
    if (!/^\d+\.\d+\.\d+/.test(version ?? '')) {
      const why = e.name === 'TimeoutError' ? `npm did not answer in ${Math.round(timeoutMs / 1000)} seconds` : /^npm answered/.test(e.message) ? e.message : `npm can't be reached (${e.cause?.code ?? e.message})`;
      throw Object.assign(new Error(`${why}, and the npm command got no version either. Check this computer's network or VPN.`), { status: 502 });
    }
  }
  return { current: pkg.version, latest: version, newer: newerThan(version, pkg.version) };
}

/** True when semver `a` is newer than `b` (pre-releases count as older than the release). */
export function newerThan(a, b) {
  const parse = (v) => String(v).split('-')[0].split('.').map(Number);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return String(b).includes('-') && !String(a).includes('-');
}
