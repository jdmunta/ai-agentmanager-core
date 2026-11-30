// Share what an agent built: a public link to one of its local pages (its dev server), for a
// teammate or a client to open, made with a Cloudflare quick tunnel (`cloudflared tunnel --url`:
// no account, a random https://….trycloudflare.com address). Only the person makes one, for a set
// time (30 minutes to a day); it stops when that time is up, when they stop it, or when Agent
// Manager stops. Anyone with the link can open the page while it lasts.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DURATIONS = [30, 120, 480, 1440]; // minutes
const START_TIMEOUT_MS = 45_000;
const err = (status, message) => Object.assign(new Error(message), { status });

/** cloudflared: config "cloudflaredBin", else on PATH or in Homebrew's folders. */
export function findCloudflared(config = {}) {
  if (config.cloudflaredBin) return fs.existsSync(config.cloudflaredBin) ? config.cloudflaredBin : null;
  if (process.env.AGENTMGR_CLOUDFLARED_BIN) return process.env.AGENTMGR_CLOUDFLARED_BIN;
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin'];
  return dirs.map((d) => d && path.join(d, 'cloudflared')).find((p) => p && fs.existsSync(p)) ?? null;
}

/** The public address in cloudflared's output, once the tunnel is up. */
export const tunnelUrl = (text) => /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(text))?.[0] ?? null;

export class Shares {
  constructor({ config = {}, log = () => {}, spawnTunnel = null } = {}) {
    this.config = config;
    this.log = log;
    this.spawnTunnel = spawnTunnel;
    this.live = new Map(); // id → { id, agentId, agentName, port, url, at, until, proc, timer }
  }

  view(s) {
    const { proc, timer, ...rest } = s;
    return rest;
  }

  list(agentId = null) {
    return [...this.live.values()].filter((s) => !agentId || s.agentId === agentId).map((s) => this.view(s));
  }

  /** Make a link to `port` on this computer for `minutes`; resolves once the link works. */
  async create({ agentId = null, agentName = null, port, minutes = 120 }) {
    const p = Number(port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw err(400, 'Which port? A number like 3000');
    const mins = DURATIONS.includes(Number(minutes)) ? Number(minutes) : 120;
    const already = [...this.live.values()].find((s) => s.port === p);
    if (already) return this.view(already);
    const bin = findCloudflared(this.config);
    if (!this.spawnTunnel && !bin) throw err(501, 'Sharing needs cloudflared (brew install cloudflared), which makes the public link');
    const target = `http://localhost:${p}`;
    const args = ['tunnel', '--no-autoupdate', '--url', target, '--http-host-header', `localhost:${p}`];
    const proc = this.spawnTunnel ? this.spawnTunnel(args) : spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const url = await new Promise((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => (proc.kill(), reject(err(504, `No link from cloudflared after ${START_TIMEOUT_MS / 1000} s: ${text.trim().split('\n').pop() ?? ''}`))), START_TIMEOUT_MS);
      // The address is printed before the tunnel is connected: until then it answers 404.
      const take = (d) => {
        text += d;
        const u = tunnelUrl(text);
        if (u && /Registered tunnel connection/i.test(text)) {
          clearTimeout(timer);
          resolve(u);
        }
      };
      proc.stdout?.on('data', take);
      proc.stderr?.on('data', take);
      proc.once('exit', (code) => (clearTimeout(timer), reject(err(502, `cloudflared stopped (exit ${code}): ${text.trim().split('\n').pop() ?? ''}`))));
    });
    const id = crypto.randomBytes(4).toString('hex');
    const at = Date.now();
    const s = { id, agentId, agentName, port: p, url, at: new Date(at).toISOString(), until: new Date(at + mins * 60_000).toISOString(), proc };
    s.timer = setTimeout(() => this.stop(id, 'its time was up'), mins * 60_000);
    s.timer.unref?.();
    proc.once('exit', () => {
      if (this.live.get(id)?.proc === proc) this.end(id, 'cloudflared stopped');
    });
    this.live.set(id, s);
    this.log(`share: ${url} → ${target} for ${mins} min${agentName ? ` (${agentName})` : ''}`);
    return this.view(s);
  }

  end(id, why) {
    const s = this.live.get(id);
    if (!s) return null;
    clearTimeout(s.timer);
    this.live.delete(id);
    this.log(`share: ${s.url} stopped (${why})`);
    return this.view(s);
  }

  stop(id, why = 'stopped') {
    const s = this.live.get(id);
    if (!s) throw err(404, 'No such link (it may have ended already)');
    this.end(id, why);
    try {
      s.proc.kill();
    } catch {}
    return { stopped: id };
  }

  close() {
    for (const id of [...this.live.keys()]) this.stop(id, 'Agent Manager stopped');
  }
}
