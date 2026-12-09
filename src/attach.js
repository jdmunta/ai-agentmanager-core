// Skills and MCP servers given to one agent (or a backlog item, or every agent of a big task), on
// top of what Claude Code already has here: when it starts, or while it works.
//   skills - a SKILL.md, a skill's folder, or a folder of skills someone shared (a team drive, a
//            checkout of their repository). Each is copied for the agent, so it works from the
//            version it was given. Claude Code loads them as a plugin of the agent's own
//            (--plugin-dir); every engine is also told where they are, so one attached while it
//            works is read at once.
//   mcp    - a JSON file of MCP servers ({"mcpServers": {...}}, as in .mcp.json), or that JSON
//            itself. Claude Code gets them with --mcp-config; one added while it works takes a
//            restart of its session (resumed, so nothing is lost).
// The same skills can be read as text for a report the app writes (the performance review).
import fs from 'node:fs';
import path from 'node:path';
import { expandHome, paths } from './config.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const SKIP = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'target']);
const MAX_FILES = 400;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SKILLS = 30;
const TEXT = /\.(md|mdx|txt|markdown|json|ya?ml|csv|html?)$/i;
/** Engines that take a plugin folder and an MCP config (Claude Code). */
export const ATTACH_ENGINES = new Set(['claude']);

export const attachDir = (agentId) => path.join(paths.home, 'attached', agentId);

const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'skill';

/** A SKILL.md's name and description, from its front matter. */
export function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text));
  const field = (k) => m?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '') ?? null;
  return { name: field('name'), description: field('description') };
}

/** Files under a folder, skipping build output and VCS folders; refuses a folder that is too big. */
function filesUnder(dir) {
  const out = [];
  let bytes = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        out.push(p);
        bytes += fs.statSync(p).size;
        if (out.length > MAX_FILES || bytes > MAX_BYTES) throw err(400, `${dir} is too big for a skill (over ${MAX_FILES} files or ${MAX_BYTES >> 20} MB)`);
      }
    }
  };
  walk(dir);
  return out;
}

/**
 * The skills at a place: a SKILL.md (or any Markdown file, as one skill), a folder with a SKILL.md,
 * or a folder of such folders. Each: { name, description, source, dir | file }.
 */
export function skillsAt(source) {
  const raw = String(source ?? '').trim();
  if (!raw) return [];
  if (/^(https?:|git@)/.test(raw)) throw err(400, `${raw}: give a file or folder on this computer (add a repository's skills with Skills… first)`);
  const p = path.resolve(expandHome(raw));
  if (!fs.existsSync(p)) throw err(400, `No skill at ${p}`);
  const one = (dir, file) => {
    const text = fs.readFileSync(file, 'utf8');
    const fm = frontMatter(text);
    const name = slug(fm.name ?? (path.basename(file).toLowerCase() === 'skill.md' ? path.basename(dir) : path.basename(file, path.extname(file))));
    return { name, description: fm.description ?? text.replace(/^---[\s\S]*?---/, '').trim().split('\n')[0].replace(/^#+\s*/, '').slice(0, 200), source: p };
  };
  if (fs.statSync(p).isFile()) {
    if (!/\.(md|mdx|markdown)$/i.test(p)) throw err(400, `${p}: a skill is a SKILL.md or a folder with one`);
    // A SKILL.md in a folder brings the folder (its scripts and templates); any other file stands alone.
    return [path.basename(p).toLowerCase() === 'skill.md' ? { ...one(path.dirname(p), p), dir: path.dirname(p) } : { ...one(path.dirname(p), p), file: p }];
  }
  const own = path.join(p, 'SKILL.md');
  if (fs.existsSync(own)) return [{ ...one(p, own), dir: p }];
  const found = [];
  const look = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory() || SKIP.has(e.name) || (e.name.startsWith('.') && e.name !== '.claude')) continue;
      const sub = path.join(d, e.name);
      if (fs.existsSync(path.join(sub, 'SKILL.md'))) found.push({ ...one(sub, path.join(sub, 'SKILL.md')), dir: sub });
      else if (depth < 3) look(sub, depth + 1);
    }
  };
  look(p, 0);
  if (!found.length) throw err(400, `No SKILL.md in ${p} or its folders`);
  return found.slice(0, MAX_SKILLS);
}

/** MCP servers from a JSON file or JSON text: { name: { command, args, env } | { type, url } }. */
export function serversFrom(source) {
  const raw = String(source ?? '').trim();
  if (!raw) return {};
  let text = raw;
  if (!raw.startsWith('{')) {
    const p = path.resolve(expandHome(raw));
    if (!fs.existsSync(p)) throw err(400, `No MCP config at ${p}`);
    text = fs.readFileSync(p, 'utf8');
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw err(400, `MCP config isn't JSON: ${e.message}`);
  }
  const servers = json?.mcpServers && typeof json.mcpServers === 'object' ? json.mcpServers : json;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) throw err(400, 'MCP config: expected {"mcpServers": {"name": {...}}}');
  for (const [name, s] of Object.entries(servers)) {
    if (!/^[\w.-]{1,64}$/.test(name)) throw err(400, `MCP server name "${name}": letters, digits, ".", "_" and "-" only`);
    if (!s || typeof s !== 'object' || (!s.command && !s.url)) throw err(400, `MCP server "${name}" needs a "command" or a "url"`);
  }
  if (!Object.keys(servers).length) throw err(400, 'No MCP servers in that config');
  return servers;
}

const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).trim().startsWith('{') ? [String(v)] : String(v).split(/\n|,(?=\s*[~/.])/)).map((x) => (typeof x === 'string' ? x.trim() : JSON.stringify(x))).filter(Boolean);

/** Read what is asked to be attached (paths, JSON), checking it can be: { skills, servers, sources }. */
export function readAttach({ skills, mcp } = {}, engineId = 'claude') {
  const skillSources = list(skills);
  const mcpSources = list(mcp);
  if (mcpSources.length && !ATTACH_ENGINES.has(engineId)) throw err(400, 'MCP servers can be attached to Claude Code agents only');
  const found = skillSources.flatMap(skillsAt);
  const servers = Object.assign({}, ...mcpSources.map(serversFrom));
  return { skills: found, servers, sources: { skills: skillSources, mcp: mcpSources } };
}

/**
 * Write the agent's attached skills (a plugin folder) and MCP servers (a config file), adding to
 * what it has. Returns what it has now: { skills: [{ name, description, source }], servers: [{ name }] }.
 */
export function writeAttach(agentId, { skills = [], servers = {} }, had = null) {
  const root = attachDir(agentId);
  const plugin = path.join(root, 'plugin');
  fs.mkdirSync(path.join(plugin, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'attached', version: '1.0.0', description: 'Skills attached to this agent by Agent Manager' }, null, 2));
  const kept = [...(had?.skills ?? [])];
  for (const s of skills) {
    const dest = path.join(plugin, 'skills', s.name);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    if (s.dir) for (const f of filesUnder(s.dir)) {
      const to = path.join(dest, path.relative(s.dir, f));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(f, to);
    }
    else fs.copyFileSync(s.file, path.join(dest, 'SKILL.md'));
    // A Markdown file without front matter: given one, so Claude Code knows when to use it.
    const md = path.join(dest, 'SKILL.md');
    const text = fs.readFileSync(md, 'utf8');
    if (!frontMatter(text).name) fs.writeFileSync(md, `---\nname: ${s.name}\ndescription: ${String(s.description || s.name).replace(/\n/g, ' ')}\n---\n\n${text}`);
    const i = kept.findIndex((k) => k.name === s.name);
    const row = { name: s.name, description: s.description ?? '', source: s.source };
    if (i >= 0) kept[i] = row;
    else kept.push(row);
  }
  const file = path.join(root, 'mcp.json');
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers ?? {} : {};
  const all = { ...prev, ...servers };
  if (Object.keys(all).length) fs.writeFileSync(file, JSON.stringify({ mcpServers: all }, null, 2), { mode: 0o600 });
  return { skills: kept, servers: Object.keys(all).map((name) => ({ name, target: all[name].url ?? all[name].command })) };
}

/** Take one off: a skill or a server by name. */
export function detach(agentId, had, kind, name) {
  const root = attachDir(agentId);
  if (kind === 'skill') {
    if (!had?.skills?.some((s) => s.name === name)) throw err(404, `No skill "${name}" attached`);
    fs.rmSync(path.join(root, 'plugin', 'skills', name), { recursive: true, force: true });
    return { ...had, skills: had.skills.filter((s) => s.name !== name) };
  }
  if (kind === 'mcp') {
    const file = path.join(root, 'mcp.json');
    const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers ?? {} : {};
    if (!all[name]) throw err(404, `No MCP server "${name}" attached`);
    delete all[name];
    if (Object.keys(all).length) fs.writeFileSync(file, JSON.stringify({ mcpServers: all }, null, 2), { mode: 0o600 });
    else fs.rmSync(file, { force: true });
    return { ...had, servers: (had?.servers ?? []).filter((s) => s.name !== name) };
  }
  throw err(400, 'kind is "skill" or "mcp"');
}

/** What its engine is started with: the plugin folder and the MCP config (Claude Code). */
export function attachArgs(agent, engineId) {
  if (!agent.attached || !ATTACH_ENGINES.has(engineId)) return [];
  const root = attachDir(agent.id);
  const args = [];
  if (agent.attached.skills?.length && fs.existsSync(path.join(root, 'plugin'))) args.push('--plugin-dir', path.join(root, 'plugin'));
  if (agent.attached.servers?.length && fs.existsSync(path.join(root, 'mcp.json'))) args.push('--mcp-config', path.join(root, 'mcp.json'));
  return args;
}

/** Where the attached skills are, for its instructions (every engine) or a message while it works. */
export function skillsPrompt(agent, skills = agent.attached?.skills ?? []) {
  if (!skills.length) return null;
  const dir = path.join(attachDir(agent.id), 'plugin', 'skills');
  return [
    'Skills were attached for this task. Before the work each one is for, read its SKILL.md and follow it (its other files are next to it):',
    ...skills.map((s) => `- ${s.name}: ${s.description || 'see its SKILL.md'} (${path.join(dir, s.name, 'SKILL.md')})`),
  ].join('\n');
}

/**
 * Skills as text, for a report written by a model with no tools (the performance review): each
 * skill's SKILL.md and its other text files (templates, examples), up to `max` characters in all.
 */
export function skillText(sources, max = 40_000) {
  const parts = [];
  let left = max;
  for (const s of list(sources).flatMap(skillsAt)) {
    const files = s.dir ? filesUnder(s.dir).filter((f) => TEXT.test(f)).sort((a, b) => (path.basename(b) === 'SKILL.md') - (path.basename(a) === 'SKILL.md')) : [s.file];
    for (const f of files) {
      if (left <= 0) break;
      const text = fs.readFileSync(f, 'utf8').slice(0, left);
      left -= text.length;
      parts.push(`<skill name="${s.name}" file="${s.dir ? path.relative(s.dir, f) : path.basename(f)}">\n${text}\n</skill>`);
    }
  }
  return parts.join('\n');
}
