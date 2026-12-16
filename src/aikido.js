// Aikido security scans of an agent's work (https://aikido.dev), from the side panel or the CLI.
// The daemon runs Aikido's own MCP server (npx @aikidosec/mcp) and calls its aikido_scan_paths
// tool on the files the agent changed since it branched (committed, uncommitted and new), 50 at a
// time: SAST, secrets and infrastructure-as-code findings, with no model call. Sign-in is
// Aikido's: a personal access token kept in the vault as AIKIDO_API_KEY, or the one-time browser
// sign-in the server offers on first use (its links are shown), which it then keeps.
// When the agent already has Aikido's MCP server (given to it here, in the repo's .mcp.json, in
// Claude Code's settings for the folder or the user, or through the Aikido plugin), that server
// is used as it is set up there (its command, version and env, a token in it included), and the
// agent is told to use its own Aikido tools in its session.
//   background  the scan runs apart from the agent; the findings show in the side panel, with a
//               message ready to send them to the agent
//   foreground  the agent is told to run the scan itself in its session (Aikido's tools if it has
//               the plugin, else `agentmgr aikido`), fix what it finds and scan again
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as git from './git.js';
import { attachDir } from './attach.js';

export const AIKIDO_PACKAGE = '@aikidosec/mcp@1.0.37';
const BATCH = 50;
const MAX_FILES = 500;
const TIMEOUT_MS = 10 * 60_000;
const err = (status, message) => Object.assign(new Error(message), { status });

/** The files an agent changed since it branched, that are still there (relative to its folder). */
export async function changedFiles(agent) {
  const dir = agent.workdir;
  if (!dir || !fs.existsSync(dir)) throw err(409, 'The agent has no folder to scan yet');
  const base = agent.baseRef?.split(' @ ')[1];
  const run = (args) => git.run('git', args, { cwd: dir }).catch(() => '');
  const names = new Set();
  for (const out of [base ? await run(['diff', '--name-only', base]) : '', await run(['diff', '--name-only', 'HEAD']), await run(['ls-files', '--others', '--exclude-standard'])]) {
    for (const f of String(out).split('\n').map((s) => s.trim()).filter(Boolean)) names.add(f);
  }
  return [...names].filter((f) => {
    try {
      return fs.statSync(path.join(dir, f)).isFile();
    } catch {
      return false;
    }
  });
}

/** Whether an MCP server entry is Aikido's: its package or binary, or a name with "aikido". */
export const isAikido = (name, s = {}) => /aikido/i.test(name) || /@aikidosec\/mcp|aikido-mcp/i.test([s.command, ...(s.args ?? [])].join(' '));

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
// Claude Code expands ${VAR} and ${VAR:-default} in a server's command, args and env.
const expand = (v, env) => String(v).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, k, d) => env[k] ?? d ?? '');

/**
 * Aikido's MCP server as the agent has it set up, the most specific first: given to this agent,
 * the repo's .mcp.json, Claude Code's local settings for the folder, its user settings, the Aikido
 * plugin. { name, source, command, env } for a server it runs (stdio), { name, source, url } for
 * a remote one, or null.
 */
export function aikidoServerFor(agent, { home = os.homedir(), env = process.env } = {}) {
  const claude = readJson(path.join(home, '.claude.json')) ?? {};
  const dirs = [agent.workdir, agent.workdir && fs.existsSync(agent.workdir) ? fs.realpathSync(agent.workdir) : null].filter(Boolean);
  const local = dirs.map((d) => claude.projects?.[d]?.mcpServers).find(Boolean);
  const plugins = readJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'))?.plugins ?? {};
  const pluginServers = Object.entries(plugins)
    .filter(([k]) => /^aikido@/i.test(k))
    .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
    .map((p) => p?.installPath && readJson(path.join(p.installPath, '.mcp.json'))?.mcpServers)
    .find(Boolean);
  const sources = [
    ['given to this agent', readJson(path.join(attachDir(agent.id), 'mcp.json'))?.mcpServers],
    ["the repo's .mcp.json", agent.workdir ? readJson(path.join(agent.workdir, '.mcp.json'))?.mcpServers : null],
    ["Claude Code's settings for this folder", local],
    ["Claude Code's user settings", claude.mcpServers],
    ['the Aikido plugin', pluginServers],
  ];
  for (const [source, servers] of sources) {
    for (const [name, s] of Object.entries(servers ?? {})) {
      if (!s || typeof s !== 'object' || !isAikido(name, s)) continue;
      if (s.url) return { name, source, url: s.url };
      if (!s.command) continue;
      const all = { ...env, ...Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, expand(v, env)])) };
      return { name, source, command: [expand(s.command, env), ...(s.args ?? []).map((a) => expand(a, all))], env: Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, expand(v, env)])) };
    }
  }
  return null;
}

/** One finding, in the shape the panel and the CLI show (Aikido's fields vary by scanner). */
export function finding(i = {}) {
  const pick = (...ks) => ks.map((k) => i[k]).find((v) => v !== undefined && v !== null && v !== '');
  return {
    severity: String(pick('severity', 'severity_label', 'level') ?? 'unknown').toLowerCase(),
    title: String(pick('title', 'rule_name', 'rule', 'message', 'type') ?? 'Finding').slice(0, 300),
    file: pick('file_path', 'file', 'path', 'filename') ?? null,
    line: pick('start_line', 'line', 'line_number', 'startLine') ?? null,
    description: String(pick('description', 'details', 'message') ?? '').slice(0, 1500),
    remediation: String(pick('remediation', 'fix', 'recommendation', 'how_to_fix') ?? '').slice(0, 1500),
    scanner: pick('scanner', 'category', 'kind') ?? null,
  };
}
const RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4, unknown: 5 };
export const bySeverity = (a, b) => (RANK[a.severity] ?? 5) - (RANK[b.severity] ?? 5);

/** The message that sends a scan's findings to the agent to fix. */
export function findingsMessage(r) {
  const list = r.issues
    .slice(0, 30)
    .map((f) => `- [${f.severity}] ${f.title}${f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : ''}${f.remediation ? `: ${f.remediation.split('\n')[0].slice(0, 200)}` : ''}`)
    .join('\n');
  return `An Aikido security scan of your changes found ${r.issues.length} issue${r.issues.length === 1 ? '' : 's'}:\n${list}${r.issues.length > 30 ? `\n…and ${r.issues.length - 30} more` : ''}\nFix them, following the remediation where given, then run the scan again (\`agentmgr aikido\`) to check. If one is a false positive, say why instead of changing the code.`;
}

/** What the agent is told for a scan in its own session. */
export const sessionScanMessage = (bin, server = null) =>
  'Run an Aikido security scan of the files you changed in this work. ' +
  (server && !server.unloaded
    ? `You have Aikido's MCP server (${server.name}, from ${server.source}): call its aikido_scan_paths tool with the changed files (git diff against where you branched, plus new files) and your folder as root, at most 50 files a call. If its tools are not available to you, run \`${bin} aikido\` instead. `
    : `Run \`${bin} aikido\`: it scans your changed files and prints the findings. `) +
  "Fix what it finds, following Aikido's remediation, and scan again; stop after three rounds or once only false positives are left, " +
  'and say for each finding what you did (or why it is a false positive).';

/** A minimal MCP client over stdio: initialize, then call tools. */
export class StdioMcp {
  constructor({ cmd, args, cwd, env, spawnImpl = spawn }) {
    this.proc = spawnImpl(cmd, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.next = 1;
    this.pending = new Map();
    this.stderr = '';
    let buf = '';
    this.proc.stdout.on('data', (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        const p = this.pending.get(msg.id);
        if (!p) continue;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message ?? 'MCP error'));
        else p.resolve(msg.result);
      }
    });
    this.proc.stderr.on('data', (d) => (this.stderr = (this.stderr + d).slice(-4000)));
    const fail = (e) => {
      for (const p of this.pending.values()) p.reject(e);
      this.pending.clear();
    };
    this.proc.on('error', (e) => fail(new Error(`Aikido's MCP server could not start: ${e.message}`)));
    this.proc.on('exit', (code) => fail(new Error(`Aikido's MCP server stopped (exit ${code})${this.stderr.trim() ? `: ${this.stderr.trim().split('\n').at(-1).slice(0, 300)}` : ''}`)));
  }

  request(method, params, timeoutMs = 60_000) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Aikido did not answer ${method} in ${Math.round(timeoutMs / 1000)} s`));
      }, timeoutMs);
      this.pending.set(id, { resolve: (v) => (clearTimeout(t), resolve(v)), reject: (e) => (clearTimeout(t), reject(e)) });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  notify(method, params = {}) {
    this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  async start() {
    await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ai-agentmanager', version: '1' } }, 120_000);
    this.notify('notifications/initialized');
    return this;
  }

  close() {
    try {
      this.proc.stdin.end();
      this.proc.kill();
    } catch {}
  }
}

/**
 * Runs a scan of an agent's changed files. Returns { status, files, scanned, issues, errors, links,
 * skipped, ms } where status is done, clean, signin (Aikido wants a sign-in: `links`) or failed.
 */
export async function scanAgent(agent, { command, apiKey = null, env = process.env, repoName = null, spawnImpl, server = undefined, home } = {}) {
  const t0 = Date.now();
  const files = (await changedFiles(agent)).slice(0, MAX_FILES);
  // The agent's own Aikido server, as it is set up for it; else `command` (config.json), else Aikido's from npm.
  const own = server === undefined ? aikidoServerFor(agent, { home, env }) : server;
  const via = own?.command ? { name: own.name, source: own.source } : null;
  const note = own?.url ? `The agent's Aikido server (${own.name}) is remote (${own.url}); scanned with Aikido's own server here instead` : null;
  if (!files.length) return { status: 'clean', files: 0, scanned: 0, issues: [], errors: null, links: [], skipped: [], ms: 0, via, note: 'No changed files to scan' };
  const [cmd, ...args] = own?.command ?? command ?? ['npx', '-y', AIKIDO_PACKAGE];
  // A token in the server's own env comes first; else the vault's AIKIDO_API_KEY.
  const key = own?.env?.AIKIDO_API_KEY ? {} : apiKey ? { AIKIDO_API_KEY: apiKey } : {};
  const mcp = new StdioMcp({ cmd, args, cwd: agent.workdir, env: { ...env, ...(own?.env ?? {}), ...key }, spawnImpl });
  const issues = [];
  const errors = {};
  const skipped = [];
  let scanned = 0;
  try {
    await mcp.start();
    for (let i = 0; i < files.length; i += BATCH) {
      const r = await mcp.request('tools/call', { name: 'aikido_scan_paths', arguments: { root: agent.workdir, paths: files.slice(i, i + BATCH), ...(repoName ? { repository_name: repoName } : {}) } }, TIMEOUT_MS);
      const text = (r?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        // Not JSON: a sign-in to do (its links), or a failure in words.
        const links = [...new Set(text.match(/https:\/\/[^\s)\]"'<>]+/g) ?? [])];
        if (links.length || /sign[ -]?in|log ?in|authenticat/i.test(text)) return { status: 'signin', files: files.length, scanned, issues: [], errors: null, links, skipped, ms: Date.now() - t0, via, note: text.slice(0, 1500) };
        throw new Error(text.slice(0, 500) || 'Aikido gave no result');
      }
      for (const x of body.issues ?? []) issues.push(finding(x));
      Object.assign(errors, body.errors ?? {});
      skipped.push(...(body.skipped_paths ?? []));
      scanned += body.scanned_files ?? Math.min(BATCH, files.length - i);
    }
  } catch (e) {
    return { status: 'failed', files: files.length, scanned, issues: issues.sort(bySeverity), errors: Object.keys(errors).length ? errors : null, links: [], skipped, ms: Date.now() - t0, via, note: e.message.slice(0, 600) };
  } finally {
    mcp.close();
  }
  return { status: issues.length ? 'done' : 'clean', files: files.length, scanned, issues: issues.sort(bySeverity), errors: Object.keys(errors).length ? errors : null, links: [], skipped, ms: Date.now() - t0, via, ...(note ? { note } : {}) };
}
