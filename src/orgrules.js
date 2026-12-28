// Policies from the hub: what agents on this machine may use, set once by the hub's admin for every
// machine that joined it (allowed repositories, permission modes, engines and models). The hub only
// hands them over (a "rules" frame, see hublink.js); this machine keeps them in org-rules.json and
// checks them itself, so they hold while the hub can't be reached. They only ever refuse: nothing a
// machine doesn't allow (hub.allow) is opened by them. Off until an admin sets one. A hub gets its
// policies from a plugin (api.machineRules in plugins.js); the core hub alone has none.
//
//   { "watch": false,                                   true: only count what would be refused
//     "repos": ["github.com/acme/*"],                   an agent's repository, where it was cloned from
//     "onlyRepos": false,                               true: agents in no repository are refused too
//     "modes": ["default", "acceptEdits", "plan"],
//     "engines": ["claude", "codex", "local"],          "local": every model served on the machine
//     "models": { "claude": ["sonnet", "claude-opus-*"] } }   per engine; an engine not named takes any
//
// A part that isn't there allows everything. Imported by the hub too, so node built-ins only.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MODES = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'];
const MODE_LABEL = { default: 'Ask', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto', bypassPermissions: 'Bypass permissions' };
const KEYS = ['watch', 'repos', 'onlyRepos', 'modes', 'engines', 'models'];
const KINDS = ['repos', 'engines', 'modes', 'models'];
// Launch flags in this machine's config that skip prompts or pick a mode or model whatever the agent says.
const BYPASS_FLAG = /^--(dangerously[\w-]*|allow-dangerously[\w-]*|yolo)(=|$)/;
const MODE_FLAG = /^(--(permission-mode|mode|permission-profile|sandbox|ask-for-approval|full-auto)(=|$)|-[as]$)/;
const MODE_SETTING = /\b(approval_policy|sandbox_mode|defaultMode|permission-mode)\b/;
const MODEL_FLAG = /^(--model(=|$)|-m$)/;

const err = (status, message) => Object.assign(new Error(message), { status });

/** A repository's address as "host/owner/repo" in lower case, or null for a folder or anything else. */
export function repoKey(url) {
  const raw = String(url ?? '').trim();
  if (!raw || /^file:/i.test(raw) || /^[/.~]/.test(raw)) return null;
  let host;
  let rest;
  const u = raw.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i);
  const scp = !u && raw.match(/^(?:[^@/\s]+@)?([^/:\s]+):(?!\/\/)(.+)$/);
  const bare = !u && !scp && raw.match(/^([\w-]+(?:\.[\w-]+)+)\/(.+)$/);
  if (u || scp || bare) [, host, rest] = u || scp || bare;
  else return null;
  const parts = rest.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/i, '').split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '..' || p === '.' || /%/.test(p))) return null;
  return [host, ...parts].join('/').toLowerCase();
}

/** Where a repository is, for the policies: its key; as it is written when that can't be read; null for a folder. */
function repoOf(url) {
  const raw = String(url ?? '').trim();
  if (!raw || /^file:/i.test(raw) || /^[/.~]/.test(raw)) return null;
  return repoKey(raw) ?? raw.replace(/\/\/[^@/]*@/, '//').slice(0, 200);
}

/** Whether `value` matches a pattern in which * stands for anything. */
export function matches(pattern, value) {
  const re = String(pattern).toLowerCase().split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${re}$`).test(String(value).toLowerCase());
}

const words = (v, what, { max = 100, test = /^\S{1,200}$/ } = {}) => {
  if (!Array.isArray(v)) throw err(400, `${what} is a list`);
  const out = [...new Set(v.map((x) => String(x ?? '').trim()).filter(Boolean))];
  if (out.length > max) throw err(400, `${what}: at most ${max}`);
  for (const x of out) if (!test.test(x)) throw err(400, `${what}: "${x.slice(0, 80)}" is not valid`);
  return out;
};

/** "https://github.com/Acme/", "github.com/acme" or "github.com/acme/*" → "github.com/acme/*". */
function repoPattern(raw) {
  let p = String(raw).trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?/, '');
  p = p.replace(/^[^@/\s]+@([^:/]+):/, '$1/').replace(/\/+$/, '').replace(/\.git$/, '');
  if (!/^[a-z0-9*][a-z0-9.*-]*(\/[a-z0-9._*~-]+)*$/.test(p)) throw err(400, `Repositories: "${String(raw).slice(0, 80)}" should look like github.com/acme/* or github.com/acme/web`);
  // A host, or an owner on it: everything there.
  if (!p.includes('*') && p.split('/').length < 3) p += '/*';
  return p;
}

/** Checks and tidies policies; throws a 400 naming the first bad part. null when they set nothing. */
export function cleanRules(input) {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw err(400, 'Policies are an object');
  const unknown = Object.keys(input).find((k) => !KEYS.includes(k));
  if (unknown) throw err(400, `No policy "${unknown.slice(0, 40)}": there are ${KEYS.join(', ')}`);
  const out = {};
  if (input.repos != null) {
    const repos = [...new Set(words(input.repos, 'Repositories', { max: 200, test: /^.{1,200}$/ }).map(repoPattern))];
    if (repos.length) Object.assign(out, { repos, onlyRepos: input.onlyRepos === true });
  }
  if (input.modes != null) {
    const modes = words(input.modes, 'Permission modes');
    const bad = modes.find((m) => !MODES.includes(m));
    if (bad) throw err(400, `No permission mode "${bad.slice(0, 40)}": there are ${MODES.join(', ')}`);
    if (!modes.length) throw err(400, 'Allow at least one permission mode');
    out.modes = MODES.filter((m) => modes.includes(m));
  }
  if (input.engines != null) {
    out.engines = words(input.engines, 'Engines', { test: /^[a-z0-9][\w.-]{0,39}$/i }).map((e) => e.toLowerCase());
    if (!out.engines.length) throw err(400, 'Allow at least one engine');
  }
  if (input.models != null) {
    if (typeof input.models !== 'object' || Array.isArray(input.models)) throw err(400, 'Models are a list per engine: { "claude": ["sonnet"] }');
    const models = {};
    for (const [engine, list] of Object.entries(input.models)) {
      if (!/^[a-z0-9][\w.-]{0,39}$/i.test(engine)) throw err(400, `Models: "${engine.slice(0, 40)}" is not an engine`);
      const names = words(list, `Models for ${engine}`);
      if (names.length) models[engine.toLowerCase()] = names;
    }
    if (Object.keys(models).length) out.models = models;
  }
  if (!Object.keys(out).length) return null;
  return { watch: input.watch === true, ...out };
}

/** The policies in words, one line each, for the page and the CLI. */
export function describeRules(rules) {
  if (!rules) return [];
  return [
    rules.repos && `Repositories: ${rules.repos.join(', ')}${rules.onlyRepos ? '; nothing outside a repository' : ''}`,
    rules.modes && `Permission modes: ${rules.modes.map((m) => MODE_LABEL[m]).join(', ')}`,
    rules.engines && `Engines: ${rules.engines.join(', ')}`,
    ...Object.entries(rules.models ?? {}).map(([e, l]) => `Models for ${e}: ${l.join(', ')}`),
  ].filter(Boolean);
}

/** The models list for an engine, or null when it takes any. Local engines share "local". */
const modelsFor = (rules, engine) => rules.models?.[engine] ?? (engine.startsWith('local-') ? rules.models?.local : null) ?? null;
const engineAllowed = (rules, engine) => !rules.engines || rules.engines.includes(engine) || (engine.startsWith('local-') && rules.engines.includes('local'));
// "opus[1m]" is opus with a longer context.
const modelAllowed = (list, model) => [model, model.replace(/\[[^\]]*\]$/, '')].some((m) => list.some((p) => matches(p, m)));

/**
 * What goes against the policies: [{ kind, why }]. `a`: { engine, mode, model, repo (its address or null),
 * args (this machine's launch flags) }.
 */
export function against(rules, a) {
  if (!rules) return [];
  const out = [];
  if (rules.repos) {
    if (a.repo) {
      if (!rules.repos.some((p) => matches(p, a.repo))) out.push({ kind: 'repos', why: `Agents may not work in ${a.repo}; allowed: ${rules.repos.join(', ')}` });
    } else if (rules.onlyRepos) out.push({ kind: 'repos', why: `Agents only work in ${rules.repos.join(', ')}, and this isn't in a repository with a known address` });
  }
  if (!engineAllowed(rules, a.engine)) out.push({ kind: 'engines', why: `The engine ${a.engine} is not allowed; use ${rules.engines.join(', ')}` });
  if (rules.modes) {
    if (!rules.modes.includes(a.mode ?? 'default')) out.push({ kind: 'modes', why: `The permission mode ${MODE_LABEL[a.mode ?? 'default'] ?? a.mode} is not allowed; use ${rules.modes.map((m) => MODE_LABEL[m]).join(', ')}` });
    const flag = (a.args ?? []).find((x) => MODE_FLAG.test(x) || MODE_SETTING.test(x) || (BYPASS_FLAG.test(x) && !rules.modes.includes('bypassPermissions')));
    if (flag) out.push({ kind: 'modes', why: `config.json here starts ${a.engine} with ${String(flag).split('=')[0]}, which would get around the allowed permission modes; take it out` });
  }
  const list = modelsFor(rules, a.engine);
  if (list) {
    if (!a.model) out.push({ kind: 'models', why: `Pick a model for ${a.engine}: ${list.join(', ')}` });
    else if (!modelAllowed(list, a.model)) out.push({ kind: 'models', why: `The model ${a.model} is not allowed; use ${list.join(', ')}` });
    if ((a.args ?? []).some((x) => MODEL_FLAG.test(x))) out.push({ kind: 'models', why: `config.json here starts ${a.engine} with a model of its own; take it out` });
  }
  return out;
}

/** The address a folder's repository was cloned from (its "origin", else its first remote), or null. */
export function folderRemote(dir) {
  if (!dir) return null;
  const folder = String(dir).replace(/^~(?=\/|$)/, os.homedir());
  const git = (...args) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim();
  try {
    const names = git('remote').split('\n').filter(Boolean);
    return names.length ? git('remote', 'get-url', names.includes('origin') ? 'origin' : names[0]) : null;
  } catch {
    return null;
  }
}

/** Where an agent's work was cloned from. A clone of a folder is followed to that folder's own remote. */
function sourceOf(repo, dir) {
  let at = String(repo ?? '').trim() || folderRemote(dir);
  for (let i = 0; i < 3 && at; i++) {
    const known = repoOf(at);
    if (known) return known;
    at = folderRemote(at.replace(/^file:\/\//i, ''));
  }
  return null;
}

/** This machine's copy of the hub's policies, and the checks agents go through. */
export class OrgRules {
  constructor({ file, now = () => new Date().toISOString(), log = () => {} }) {
    this.file = file;
    this.now = now;
    this.log = log;
    this.broken = null;
    this.data = null; // { rules, version, hub, hubName, at, unsupported }
    this.counts = {}; // refused (or, when watching, let through) since they were set, by kind
    this.lastAt = null;
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.data.rules = cleanRules(this.data.rules);
    } catch (e) {
      // There were policies and they can't be read: refuse rather than run without them.
      if (e.code !== 'ENOENT') this.broken = `The policies from your hub can't be read (${path.basename(file)}): reconnect to the hub to get them again`;
    }
  }

  /** The policies in force here, or null. */
  get rules() {
    return this.data?.rules ?? null;
  }

  /** Policies the hub handed over; null takes them away. Parts this version doesn't know are reported back, the rest hold. */
  set({ rules, version = null, hub = null, hubName = null }) {
    let known = rules;
    let unsupported = [];
    if (rules && typeof rules === 'object' && !Array.isArray(rules)) {
      unsupported = Object.keys(rules).filter((k) => !KEYS.includes(k)).map((k) => k.slice(0, 40)).slice(0, 10);
      known = Object.fromEntries(Object.entries(rules).filter(([k]) => KEYS.includes(k)));
    }
    const clean = cleanRules(known);
    const same = !this.broken && JSON.stringify([clean, version, hub]) === JSON.stringify([this.rules, this.data?.version ?? null, this.data?.hub ?? null]);
    if (same) return false;
    if (!clean && !unsupported.length) return this.clear();
    this.data = { rules: clean, version, hub, hubName, at: this.now(), unsupported };
    this.write();
    this.broken = null;
    this.counts = {};
    this.lastAt = null;
    this.log(`policies ${version ?? ''} from the hub: ${describeRules(clean).join(' · ') || 'none this version knows'}${clean?.watch ? ' (only watching)' : ''}`);
    return true;
  }

  write() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  clear() {
    const had = Boolean(this.data || this.broken);
    fs.rmSync(this.file, { force: true });
    this.data = this.broken = null;
    this.counts = {};
    this.lastAt = null;
    if (had) this.log('policies from the hub taken away');
    return had;
  }

  /** Refuses with a 403 (or, when watching, only counts). */
  enforce(found) {
    if (this.broken) throw err(403, this.broken);
    if (!found.length) return;
    for (const { kind } of found) this.counts[kind] = (this.counts[kind] ?? 0) + 1;
    this.lastAt = this.now();
    if (this.rules.watch) return this.log(`would be refused by your hub's policies: ${found.map((f) => f.why).join('; ')}`);
    throw err(403, `${found.map((f) => f.why).join('. ')}. (Policy from ${this.data.hubName ? `the hub ${this.data.hubName}` : 'your hub'})`);
  }

  /** A mode and model for an agent that names none, so leaving them empty works under policies that limit them. */
  defaults({ engine, modes, mode, model, fallbackMode }) {
    const r = this.rules;
    if (!r || r.watch) return { mode, model };
    if (!mode && r.modes) mode = r.modes.includes(fallbackMode ?? 'default') ? fallbackMode ?? 'default' : r.modes.find((m) => modes.includes(m)) ?? fallbackMode;
    // Pinned, so the engine's own settings on this machine can't choose another.
    if (!model) model = modelsFor(r, engine)?.find((m) => !m.includes('*')) ?? model;
    return { mode, model };
  }

  /** Checks an agent about to be created, started or changed. `agent` has the record's own field names. */
  check(agent, { args = [] } = {}) {
    if (!this.rules && !this.broken) return;
    const noRepo = ['general', 'assistant'].includes(agent.kind);
    const remote = !this.rules?.repos || noRepo ? null : sourceOf(agent.repo, agent.workdir ?? agent.dir ?? agent.requestedDir);
    this.enforce(against(this.rules, { engine: agent.engine ?? 'claude', mode: agent.permissionMode, model: agent.model, repo: remote, args }));
  }

  /**
   * Claude Code settings that keep a running session within the policies: no switching to a mode
   * (Shift+Tab, a prompt's "switch to auto mode") or a model (/model) they don't allow. null: none.
   */
  claudeSettings(engine) {
    const r = this.rules;
    if (!r || r.watch || !['claude', 'local-claude'].includes(engine)) return null;
    const out = {};
    if (r.modes && !r.modes.includes('auto')) out.disableAutoMode = 'disable';
    if (r.modes && !r.modes.includes('bypassPermissions')) out.permissions = { disableBypassPermissionsMode: 'disable' };
    // It takes names and the start of names; a * anywhere else can't be said, and is checked at the start only.
    const list = engine === 'claude' ? r.models?.claude?.map((m) => m.replace(/-?\*$/, '')) : null;
    if (list?.every((m) => m && !m.includes('*'))) out.availableModels = list;
    return Object.keys(out).length ? out : null;
  }

  /** A cloud run: Claude Code on GitHub's machines, on its default model, with its own permissions. */
  checkCloud(slug) {
    if (!this.rules && !this.broken) return;
    const found = against({ ...this.rules, modes: undefined, models: undefined }, { engine: 'claude', repo: `github.com/${slug}`.toLowerCase() });
    if (this.rules?.modes && !this.rules.modes.includes('bypassPermissions')) found.push({ kind: 'modes', why: 'Cloud runs work without permission prompts, which is not allowed' });
    if (this.rules?.models?.claude) found.push({ kind: 'models', why: "Cloud runs use Claude Code's default model, and only some models are allowed" });
    this.enforce(found);
  }

  /** The app's own calls to a model (summaries, the AI judge): the engine must be allowed; the model becomes an allowed one. */
  helper(engine, model) {
    if (this.broken) throw err(403, this.broken);
    const r = this.rules;
    if (!r || r.watch) return model;
    if (!engineAllowed(r, engine)) throw err(403, `The engine ${engine} is not allowed by your hub's policies`);
    const list = modelsFor(r, engine);
    if (!list || (model && modelAllowed(list, model))) return model;
    const use = list.find((m) => !m.includes('*'));
    if (!use) throw err(403, `The model ${model ?? '(default)'} is not allowed by your hub's policies, and they name no model to use instead`);
    return use;
  }

  /** How many running agents go against the policies: they are left alone until their next start. */
  outside(agents) {
    if (!this.rules) return 0;
    return agents.filter((a) => {
      const noRepo = ['general', 'assistant'].includes(a.kind);
      const repo = noRepo ? null : repoOf(a.repo) ?? repoOf(a.git?.remote);
      return against(this.rules, { engine: a.engine ?? 'claude', mode: a.permissionMode, model: a.model, repo }).length > 0;
    }).length;
  }

  /** What the hub is told: which policies hold here, and counts. Never which repository or agent. */
  report(running = []) {
    if (!this.data && !this.broken) return { version: null };
    return { version: this.broken ? null : this.data.version, outside: this.outside(running), refused: { ...this.counts }, lastAt: this.lastAt, unsupported: this.data?.unsupported ?? [] };
  }

  /** For this machine's own page and CLI. */
  view() {
    if (this.broken) return { broken: this.broken, lines: [] };
    if (!this.rules) return null;
    return { hubName: this.data.hubName, version: this.data.version, at: this.data.at, watch: this.rules.watch, rules: this.rules, lines: describeRules(this.rules) };
  }
}

/** A machine's report, trimmed by the hub (a misbehaving machine can't push arbitrary fields). */
export function cleanReport(r) {
  if (!r || typeof r !== 'object') return null;
  const n = (v) => Math.max(0, Math.min(1e6, Math.floor(Number(v) || 0)));
  return {
    version: r.version == null ? null : String(r.version).slice(0, 40),
    outside: n(r.outside),
    refused: Object.fromEntries(KINDS.map((k) => [k, n(r.refused?.[k])]).filter(([, v]) => v)),
    lastAt: typeof r.lastAt === 'string' && !Number.isNaN(Date.parse(r.lastAt)) ? r.lastAt.slice(0, 40) : null,
    unsupported: (Array.isArray(r.unsupported) ? r.unsupported : []).map((x) => String(x).slice(0, 40)).slice(0, 10),
  };
}
