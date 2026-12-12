// The vault: secrets an agent needs (an API key, a token, a password), given by the person, never pasted into
// a chat or written into a repository. An agent asks for one by name (`agentmgr secret request
// NAME --why …`); the ask waits in the inbox, where the person types the value (when it isn't
// kept yet) and allows it for that agent or its whole project. The agent then reads it with
// `$(agentmgr secret get NAME)` inside a command, and agents started later get it in their
// environment. Values are kept in the macOS keychain (service "agentmgr"), or elsewhere in a file
// only this user can read; the names, who may read them and when they were last read are kept in
// vault.json.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';
import { rememberSecret } from './redact.js';

const SERVICE = 'agentmgr';
export const NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
const err = (status, message) => Object.assign(new Error(message), { status });

export function checkName(name) {
  const n = String(name ?? '').trim();
  if (!NAME_RE.test(n)) throw err(400, 'A secret is named like an environment variable: capitals, digits and _, starting with a letter (API_KEY)');
  return n;
}

/** The macOS keychain: values never on disk in the clear, nor on a command line (read from stdin). */
export function keychainStore(run = execFileSync) {
  const quote = (s) => `"${String(s).replace(/["\\]/g, '\\$&')}"`;
  return {
    kind: 'the macOS keychain',
    get(name) {
      try {
        return run('security', ['find-generic-password', '-s', SERVICE, '-a', name, '-w'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().replace(/\n$/, '');
      } catch {
        return null;
      }
    },
    set(name, value) {
      run('security', ['-i'], { input: `add-generic-password -U -s ${SERVICE} -a ${quote(name)} -w ${quote(value)}\n`, stdio: ['pipe', 'ignore', 'pipe'] });
    },
    remove(name) {
      try {
        run('security', ['delete-generic-password', '-s', SERVICE, '-a', name], { stdio: 'ignore' });
      } catch {}
    },
  };
}

/** A file only this user can read (Linux and others). */
export function fileStore(file = path.join(paths.home, 'secret-values.json')) {
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return {};
    }
  };
  const write = (data) => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    kind: `a file only you can read (${file})`,
    get: (name) => read()[name] ?? null,
    set: (name, value) => write({ ...read(), [name]: value }),
    remove: (name) => {
      const d = read();
      delete d[name];
      write(d);
    },
  };
}

export const defaultStore = () => (process.platform === 'darwin' && !process.env.AGENTMGR_SECRETS_FILE ? keychainStore() : fileStore(process.env.AGENTMGR_SECRETS_FILE || undefined));

export const secretPrompt = () =>
  'When you need a credential (an API key, a token, a password, a connection string), never ask the person to paste it into this chat and never ' +
  'write one into a file: run `agentmgr secret request NAME --why "<what it is for>"` with an environment-variable name (STRIPE_TEST_KEY), then ' +
  'go on with what you can do without it. When it is allowed you will be told; use it inside a command as `$(agentmgr secret get NAME)` ' +
  '(e.g. `STRIPE_KEY="$(agentmgr secret get STRIPE_TEST_KEY)" npm test`), never print or echo it, and never commit it.';

/** Names, grants and the last time each was read; values live in the store. */
export class Vault {
  constructor({ file = path.join(paths.home, 'vault.json'), store = defaultStore(), log = () => {} } = {}) {
    this.file = file;
    this.store = store;
    this.log = log;
    this.data = this.load();
  }

  load() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { secrets: d.secrets ?? {} };
    } catch {
      return { secrets: {} };
    }
  }

  save() {
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  entry(name) {
    return (this.data.secrets[name] ??= { agents: [], projects: [], at: new Date().toISOString(), usedAt: null, hasValue: false });
  }

  /** For Settings: every secret with who may read it; never the values. */
  list() {
    return Object.entries(this.data.secrets).map(([name, s]) => ({ name, ...s })).sort((a, b) => a.name.localeCompare(b.name));
  }

  set(name, value) {
    const n = checkName(name);
    const v = String(value ?? '');
    if (!v) throw err(400, 'The value is empty');
    if (v.length > 16_384) throw err(400, 'That value is too long for a secret');
    this.store.set(n, v);
    rememberSecret(v);
    Object.assign(this.entry(n), { hasValue: true, setAt: new Date().toISOString() });
    this.save();
    return this.list().find((s) => s.name === n);
  }

  remove(name) {
    const n = checkName(name);
    this.store.remove(n);
    delete this.data.secrets[n];
    this.save();
    return { removed: n };
  }

  /** Allow it for one agent (`agent`: its id) or a whole project (`project`: the project's key). */
  grant(name, { agent = null, project = null }) {
    const n = checkName(name);
    const e = this.entry(n);
    if (!e.hasValue) throw err(409, `${n} has no value yet: give it first`);
    if (agent && !e.agents.includes(agent)) e.agents.push(agent);
    if (project && !e.projects.includes(project)) e.projects.push(project);
    this.save();
    return { name: n, ...e };
  }

  revoke(name, { agent = null, project = null }) {
    const e = this.data.secrets[checkName(name)];
    if (!e) return null;
    if (agent) e.agents = e.agents.filter((x) => x !== agent);
    if (project) e.projects = e.projects.filter((x) => x !== project);
    this.save();
    return { name, ...e };
  }

  allowed(name, agentId, projectKey) {
    const e = this.data.secrets[name];
    return Boolean(e?.hasValue && (e.agents.includes(agentId) || (projectKey && e.projects.includes(projectKey))));
  }

  /** Its value for an agent allowed to read it; the read is noted. */
  read(name, agentId, projectKey) {
    const n = checkName(name);
    if (!this.allowed(n, agentId, projectKey)) throw err(403, `${n} is not allowed for this agent: ask with agentmgr secret request ${n}`);
    const v = this.store.get(n);
    if (v === null) throw err(404, `${n} has no value kept any more`);
    rememberSecret(v);
    this.data.secrets[n].usedAt = new Date().toISOString();
    this.save();
    this.log(`secret ${n} read by agent ${agentId}`);
    return v;
  }

  /** The environment an agent starts with: every secret allowed for it. */
  envFor(agentId, projectKey) {
    const env = {};
    for (const [n, e] of Object.entries(this.data.secrets)) {
      if (!e.hasValue || !(e.agents.includes(agentId) || (projectKey && e.projects.includes(projectKey)))) continue;
      const v = this.store.get(n);
      if (v !== null) (env[n] = v), rememberSecret(v);
    }
    return env;
  }
}
