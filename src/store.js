import fs from 'node:fs';
import path from 'node:path';
import { jobFailed } from './health.js';

/** The state file's format. Bump it with a migration below whenever saved fields change shape. */
export const STATE_VERSION = 1;

/** MIGRATIONS[n] turns version n data into version n + 1. */
const MIGRATIONS = {};

const RETRY_MS = 10_000;
// Stores with a write waiting: made as the process exits.
const waiting = new Set();
process.on('exit', () => {
  for (const store of waiting) {
    try {
      store.saveNow();
    } catch (err) {
      console.error(`[agentmgr] could not save ${store.file} on exit: ${err.message}`);
    }
  }
});

/**
 * JSON-file persistence for agent records. Writes are atomic (tmp + rename)
 * so a crash mid-write never loses the session IDs.
 *
 * Upgrades: older files are copied to `<file>.v<N>.bak` and migrated one version at a time.
 * A file from a newer AI Agent Manager is refused rather than overwritten (downgrades would lose
 * fields). The file as it was at startup is kept as `<file>.bak`, the two before it as `.bak.1` and
 * `.bak.2`.
 *
 * Saving: the changes made in one turn of the event loop (a pass over every agent, a request that
 * patches several fields) are written once, at the end of it, not once each; a write still waiting
 * when the process exits is made then.
 */
export class Store {
  constructor(file) {
    this.file = file;
    this.data = { version: STATE_VERSION, agents: {} };
    this.load();
  }

  load() {
    let raw;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw new Error(`Cannot read ${this.file}: ${err.message}`);
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Cannot read ${this.file}: ${err.message}. The copy from the last start is ${this.file}.bak`);
    }
    const version = Number(parsed.version ?? 1);
    if (version > STATE_VERSION) {
      throw new Error(`${this.file} was written by a newer AI Agent Manager (state version ${version}; this one reads up to ${STATE_VERSION}). Upgrade AI Agent Manager, or restore a backup.`);
    }
    if (version < STATE_VERSION) {
      fs.copyFileSync(this.file, `${this.file}.v${version}.bak`);
      for (let v = version; v < STATE_VERSION; v++) parsed = { ...MIGRATIONS[v](parsed), version: v + 1 };
    }
    try {
      // The copy from the start before goes back one, unless this start found the same file.
      const bak = `${this.file}.bak`;
      let prev = null;
      try {
        prev = fs.readFileSync(bak, 'utf8');
      } catch {}
      if (prev !== null && prev !== raw) {
        if (fs.existsSync(`${bak}.1`)) fs.renameSync(`${bak}.1`, `${bak}.2`);
        fs.renameSync(bak, `${bak}.1`);
      }
      fs.writeFileSync(bak, raw);
    } catch (err) {
      console.error(`[agentmgr] could not keep a copy of ${this.file}: ${err.message}`);
    }
    this.data = { agents: {}, ...parsed, version: STATE_VERSION };
  }

  /** Written at the end of this turn of the event loop, with whatever else changes in it. */
  save() {
    if (this.pending) return;
    waiting.add(this);
    this.pending = setImmediate(() => {
      try {
        this.saveNow();
      } catch (err) {
        // A full disk, say: said, and tried again in a while (the changes are still in memory).
        jobFailed('saving state', err);
        waiting.add(this);
        this.pending = setTimeout(() => ((this.pending = null), this.save()), RETRY_MS);
      }
    });
  }

  /** Written now (and a write waiting is no longer needed). */
  saveNow() {
    clearImmediate(this.pending);
    clearTimeout(this.pending);
    this.pending = null;
    waiting.delete(this);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    // fsync before the rename so a crash or power loss can't leave an empty or partial file.
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(this.data, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.file);
  }

  list() {
    return Object.values(this.data.agents).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  get(id) {
    return this.data.agents[id];
  }

  /** Find by exact id, then unique id prefix, then unique name. */
  resolve(ref) {
    if (this.data.agents[ref]) return this.data.agents[ref];
    const all = this.list();
    const byPrefix = all.filter((a) => a.id.startsWith(ref));
    if (byPrefix.length === 1) return byPrefix[0];
    const byName = all.filter((a) => a.name === ref);
    if (byName.length === 1) return byName[0];
    return undefined;
  }

  put(agent) {
    this.data.agents[agent.id] = agent;
    this.save();
    return agent;
  }

  patch(id, fields) {
    const agent = this.data.agents[id];
    if (!agent) return undefined;
    Object.assign(agent, fields, { updatedAt: new Date().toISOString() });
    this.save();
    return agent;
  }

  remove(id) {
    delete this.data.agents[id];
    this.save();
  }
}
