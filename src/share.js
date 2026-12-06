// Share what an agent built: a public link to one of its local pages (its dev server), for a
// teammate or a client to open. Made with Tailscale Funnel when this computer has it (an
// https://<computer>.<tailnet>.ts.net:10000 address, on the port Funnel allows that nothing else
// here uses), else with a Cloudflare quick tunnel (`cloudflared tunnel --url`: no account, a random
// https://….trycloudflare.com address). Either way the tunnel reaches a gate here, not the page: the
// link carries a secret key, the gate lets that browser in (a cookie) and passes it through to the
// page, and anyone without the key gets nothing, even knowing the address. Only the person makes
// one, for a set time (30 minutes to a day); it stops when that time is up, when they stop it, or
// when Agent Manager stops (the tunnel is a process of ours, so nothing is left behind).
// A page's link carries a 💬 Note button (pagenotes.js): people it is shared with point at a part
// and write what should change; the notes wait in your inbox until you send them to the agent.
// A live link can be posted on the agent's pull request (the person's click, never by itself), so
// reviewers try the change instead of only reading it; when the link ends, the comment is edited
// to say so.
import { execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { MAX_PER_LINK, NOTE_HEADER, NOTES_JS, NOTES_POST, WIDGET_JS, cleanNote, relayPage } from './pagenotes.js';

export const DURATIONS = [30, 120, 480, 1440]; // minutes
export const FUNNEL_PORT = 10000; // one of the ports Funnel allows (443, 8443, 10000); the other two are often taken
const START_TIMEOUT_MS = 45_000;
const COOKIE = 'agentmgr_share';
const err = (status, message) => Object.assign(new Error(message), { status });

const onPath = (name, extra = []) => {
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin', ...extra];
  return dirs.map((d) => d && path.join(d, name)).find((p) => p && fs.existsSync(p)) ?? null;
};

/** cloudflared: config "cloudflaredBin", else on PATH or in Homebrew's folders. */
export function findCloudflared(config = {}) {
  if (config.cloudflaredBin) return fs.existsSync(config.cloudflaredBin) ? config.cloudflaredBin : null;
  if (process.env.AGENTMGR_CLOUDFLARED_BIN) return process.env.AGENTMGR_CLOUDFLARED_BIN;
  return onPath('cloudflared');
}

/** tailscale: config "tailscaleBin", else on PATH or inside the Mac app. */
export function findTailscale(config = {}) {
  if (config.tailscaleBin) return fs.existsSync(config.tailscaleBin) ? config.tailscaleBin : null;
  if (process.env.AGENTMGR_TAILSCALE_BIN) return process.env.AGENTMGR_TAILSCALE_BIN;
  return onPath('tailscale') ?? (fs.existsSync('/Applications/Tailscale.app/Contents/MacOS/Tailscale') ? '/Applications/Tailscale.app/Contents/MacOS/Tailscale' : null);
}

/** The public address in cloudflared's output, once the tunnel is up. */
export const tunnelUrl = (text) => /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(text))?.[0] ?? null;
/** The public address in `tailscale funnel`'s output. */
export const funnelUrl = (text) => /https:\/\/[a-z0-9.-]+\.ts\.net(?::\d+)?/.exec(String(text))?.[0] ?? null;

/**
 * Whether Funnel can make a link here: Tailscale up, Funnel allowed on `port` for this computer, and
 * nothing of yours already served on that port. `status`/`serve`: the JSON of `tailscale status` and
 * `tailscale serve status`. → { ok, host, why }
 */
export function funnelReady(status, serve, port = FUNNEL_PORT) {
  if (!status || status.BackendState !== 'Running') return { ok: false, why: 'Tailscale is not running' };
  const caps = Object.keys(status.Self?.CapMap ?? {});
  if (!caps.includes('funnel')) return { ok: false, why: 'Funnel is not turned on for this computer in your tailnet' };
  const ports = caps.map((c) => /funnel-ports\?ports=([\d,]+)/.exec(c)?.[1]).find(Boolean);
  if (ports && !ports.split(',').includes(String(port))) return { ok: false, why: `Funnel does not allow port ${port} here` };
  const host = String(status.Self?.DNSName ?? '').replace(/\.$/, '');
  if (!host) return { ok: false, why: 'This computer has no Tailscale name' };
  if (serve?.TCP?.[String(port)] || Object.keys(serve?.Web ?? {}).some((k) => k.endsWith(`:${port}`))) return { ok: false, why: `Tailscale already serves something on port ${port}` };
  return { ok: true, host };
}

const cookieOf = (req) => Object.fromEntries(String(req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]));
const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// The page never sees the key.
const withoutKey = (cookie) => String(cookie ?? '').split(/;\s*/).filter((c) => c && !c.startsWith(`${COOKIE}=`)).join('; ');

/**
 * The gate in front of the page: `?k=<key>` once (then a cookie), passed through to localhost:<port>
 * with the page's own Host; anything else is refused. WebSockets too (a dev server's live reload).
 */
export function openGate({ port, key, minutes, onNote = null }) {
  let notes = 0;
  const allowed = (req) => same(cookieOf(req)[COOKIE], key);
  const headersFor = (req) => {
    const h = { ...req.headers, host: `localhost:${port}` };
    const c = withoutKey(h.cookie);
    if (c) h.cookie = c;
    else delete h.cookie;
    return h;
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.searchParams.has('k')) {
      if (!same(u.searchParams.get('k'), key)) return res.writeHead(404, { 'content-type': 'text/plain' }).end('This link has ended or is not complete.\n');
      u.searchParams.delete('k');
      res.writeHead(302, { location: u.pathname + (u.search || ''), 'set-cookie': `${COOKIE}=${key}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${minutes * 60}`, 'cache-control': 'no-store' });
      return res.end();
    }
    if (!allowed(req)) return res.writeHead(404, { 'content-type': 'text/plain' }).end('This link has ended or is not complete.\n');
    if (onNote && u.pathname === NOTES_JS) return res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(WIDGET_JS);
    if (onNote && u.pathname === NOTES_POST) return takeNote(req, res);
    // A page gets the 💬 Note button: asked for unencoded, so it can be added to the HTML.
    const page = Boolean(onNote) && req.method === 'GET' && /text\/html/.test(String(req.headers.accept ?? ''));
    const headers = headersFor(req);
    if (page) headers['accept-encoding'] = 'identity';
    const up = http.request({ host: 'localhost', port, method: req.method, path: req.url, headers }, (r) => {
      if (page) return relayPage(r, res);
      res.writeHead(r.statusCode, r.rawHeaders);
      r.pipe(res);
    });
    up.on('error', (e) => (res.headersSent ? res.destroy() : res.writeHead(502, { 'content-type': 'text/plain' }).end(`The page is not answering (${e.code ?? e.message}): is its server still running?\n`)));
    req.pipe(up);
  });
  const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
  function takeNote(req, res) {
    // Only the button's own request: a page elsewhere can't send this header without asking first.
    if (req.method !== 'POST' || req.headers[NOTE_HEADER] !== '1' || !/application\/json/.test(String(req.headers['content-type'] ?? ''))) return json(res, 400, { error: 'Not a note' });
    if (notes >= MAX_PER_LINK) return json(res, 429, { error: `This link takes at most ${MAX_PER_LINK} notes` });
    let body = '';
    let big = false;
    req.on('data', (c) => {
      body += c;
      if (body.length > 16_384) big = true;
    });
    req.on('end', () => {
      if (big) return json(res, 413, { error: 'That note is too long' });
      try {
        onNote(cleanNote(JSON.parse(body)));
        notes++;
        json(res, 201, { ok: true, left: MAX_PER_LINK - notes });
      } catch (e) {
        json(res, e.status ?? 400, { error: e.status ? e.message : 'Not a note' });
      }
    });
  }
  server.on('upgrade', (req, sock, head) => {
    if (!allowed(req)) return sock.end('HTTP/1.1 404 Not Found\r\n\r\n');
    const up = net.connect(port, 'localhost', () => {
      const h = headersFor(req);
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
      if (head?.length) up.write(head);
      up.pipe(sock).pipe(up);
    });
    up.on('error', () => sock.destroy());
    sock.on('error', () => up.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/** The repository and number of a pull request link: { host, slug, number }, or null. */
export function prParts(url) {
  const m = /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(String(url ?? ''));
  return m ? { host: m[1], slug: m[2], number: Number(m[3]) } : null;
}

/** The comment's id, from the link `gh pr comment` prints (…/pull/5#issuecomment-123). */
export const commentId = (text) => Number(/#issuecomment-(\d+)/.exec(String(text ?? ''))?.[1]) || null;

const when = (iso) => new Date(iso).toUTCString().replace(/:\d\d GMT$/, ' UTC');

/** What is posted on the pull request. */
export function previewComment(s) {
  const work = s.kind === 'work';
  return [
    work ? `**How this change was made:** ${s.url}` : `**Live preview of this change:** ${s.url}`,
    '',
    `${work ? `What${s.agentName ? ` ${s.agentName}` : ' the agent'} was asked, its brief, the conversation and the changes, read-only` : `It opens the app as it runs now${s.agentName ? ` in ${s.agentName}` : ''}`}, until ${when(s.until)} or until it is stopped. Anyone with the whole link can open it, so don't pass it on.`,
    '',
    '<sub>Shared from AI Agent Manager.</sub>',
  ].join('\n');
}

/** What the comment says once the link has ended. */
export const endedComment = (s) => `~~${s.kind === 'work' ? 'How this change was made' : 'Live preview of this change'}~~: it ended ${when(new Date().toISOString())}.\n\n<sub>Shared from AI Agent Manager.</sub>`;

const ghRun = (args) =>
  new Promise((resolve, reject) =>
    execFile(process.env.AGENTMGR_GH_BIN || 'gh', args, { timeout: 60_000 }, (e, out, errOut) => (e ? reject(new Error(String(errOut || e.message).trim().split('\n').pop())) : resolve(String(out)))),
  );

const runJson = (bin, args) =>
  new Promise((resolve) => execFile(bin, args, { timeout: 10_000 }, (e, out) => {
    try {
      resolve(e ? null : JSON.parse(out));
    } catch {
      resolve(null);
    }
  }));

export class Shares {
  /**
   * `spawnTunnel(args, via)`: start the tunnel process (tests); `tailscaleState()`: { status, serve },
   * the JSON of `tailscale status` and `tailscale serve status` (tests).
   */
  constructor({ config = {}, log = () => {}, spawnTunnel = null, tailscaleState = null, pidFile = null, gh = ghRun, onNote = null } = {}) {
    this.config = config;
    this.onNote = onNote; // (share, note): a note from a page link's 💬 Note button (pagenotes.js)
    this.gh = gh; // `gh` with these arguments: its output (tests)
    this.edits = new Set(); // comments being edited to say a link ended
    this.log = log;
    this.spawnTunnel = spawnTunnel;
    this.tailscaleState = tailscaleState;
    this.live = new Map(); // id → { id, agentId, agentName, port, url, via, at, until, proc, gate, timer }
    // The tunnels' process ids, so ones left by an Agent Manager that didn't stop cleanly are ended.
    this.pidFile = pidFile;
    this.reap();
  }

  /** End tunnels a previous run left behind (it was killed before it could stop them). */
  reap() {
    if (!this.pidFile) return;
    let pids = [];
    try {
      pids = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'));
    } catch {}
    for (const { pid, via } of pids) {
      try {
        const cmd = String(execFileSync('ps', ['-o', 'command=', '-p', String(pid)]));
        if (/\bfunnel --https=|\btunnel --no-autoupdate --url http:\/\/127\.0\.0\.1:/.test(cmd)) {
          process.kill(pid, via === 'tailscale' ? 'SIGINT' : 'SIGTERM');
          this.log(`share: ended a ${via} tunnel left from before (pid ${pid})`);
        }
      } catch {} // gone already
    }
    this.savePids();
  }

  savePids() {
    if (!this.pidFile) return;
    try {
      fs.writeFileSync(this.pidFile, JSON.stringify([...this.live.values()].filter((s) => s.proc.pid).map((s) => ({ pid: s.proc.pid, via: s.via }))));
    } catch {}
  }

  view(s) {
    const { proc, timer, gate, key, posted, page, ...rest } = s;
    return { ...rest, posted: (posted ?? []).map((p) => p.pr) };
  }

  list(agentId = null) {
    return [...this.live.values()].filter((s) => !agentId || s.agentId === agentId).map((s) => this.view(s));
  }

  get funnelPort() {
    return Number(this.config.share?.funnelPort) || FUNNEL_PORT;
  }

  /** Funnel when it is ready here and not in use by another link of ours; else why not. */
  async funnel() {
    const want = this.config.share?.via ?? 'auto';
    if (want === 'cloudflared') return { ok: false, why: 'set to Cloudflare' };
    if ([...this.live.values()].some((s) => s.via === 'tailscale')) return { ok: false, why: 'the Tailscale address is in use by another link (one at a time)' };
    let state = null;
    if (this.tailscaleState) state = await this.tailscaleState();
    else {
      const bin = findTailscale(this.config);
      if (bin) state = { status: await runJson(bin, ['status', '--json']), serve: await runJson(bin, ['serve', 'status', '--json']) };
    }
    if (!state) return { ok: false, why: 'Tailscale is not installed' };
    return funnelReady(state.status, state.serve, this.funnelPort);
  }

  /**
   * Make a link to `port` on this computer for `minutes`; resolves once the link works. `page`: a
   * server of ours to link to instead (workshare.js: the agent's work, read-only), closed when the
   * link ends, whether it is made or not.
   */
  async create({ agentId = null, agentName = null, port, minutes = 120, page = null }) {
    try {
      return await this.make({ agentId, agentName, port: page ? page.address().port : port, minutes, page });
    } catch (e) {
      page?.close();
      throw e;
    }
  }

  async make({ agentId, agentName, port, minutes, page }) {
    const p = Number(port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw err(400, 'Which port? A number like 3000');
    const mins = DURATIONS.includes(Number(minutes)) ? Number(minutes) : 120;
    const already = !page && [...this.live.values()].find((s) => s.port === p && !s.page);
    if (already) return this.view(already);
    const fun = await this.funnel();
    const via = fun.ok ? 'tailscale' : 'cloudflared';
    if (!fun.ok && this.config.share?.via === 'tailscale') throw err(409, `Tailscale Funnel can't make the link: ${fun.why}`);
    const bin = via === 'tailscale' ? findTailscale(this.config) : findCloudflared(this.config);
    if (!this.spawnTunnel && !bin) throw err(501, `Sharing needs Tailscale with Funnel, or cloudflared (brew install cloudflared)${fun.why ? `. Tailscale: ${fun.why}` : ''}`);

    const key = crypto.randomBytes(18).toString('base64url');
    // A page of the agent's gets the 💬 Note button, unless turned off ("share": { "notes": false }).
    const notes = !page && agentId && this.onNote && this.config.share?.notes !== false;
    const ref = {};
    const gate = await openGate({ port: p, key, minutes: mins, onNote: notes ? (note) => this.onNote(ref.s, note) : null });
    const local = `http://127.0.0.1:${gate.address().port}`;
    const args = via === 'tailscale' ? ['funnel', `--https=${this.funnelPort}`, local] : ['tunnel', '--no-autoupdate', '--url', local];
    const proc = this.spawnTunnel ? this.spawnTunnel(args, via) : spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let base;
    try {
      base = await new Promise((resolve, reject) => {
        let text = '';
        const name = via === 'tailscale' ? 'Tailscale Funnel' : 'cloudflared';
        const timer = setTimeout(() => (proc.kill(), reject(err(504, `No link from ${name} after ${START_TIMEOUT_MS / 1000} s: ${text.trim().split('\n').pop() ?? ''}`))), START_TIMEOUT_MS);
        const take = (d) => {
          text += d;
          // cloudflared prints the address before the tunnel is connected (until then it answers
          // 404); Funnel prints it once it serves.
          const u = via === 'tailscale' ? funnelUrl(text) : tunnelUrl(text);
          if (u && (via === 'tailscale' || /Registered tunnel connection/i.test(text))) {
            clearTimeout(timer);
            resolve(u.replace(/\/$/, ''));
          }
        };
        proc.stdout?.on('data', take);
        proc.stderr?.on('data', take);
        proc.once('exit', (code) => (clearTimeout(timer), reject(err(502, `${name} stopped (exit ${code}): ${text.trim().split('\n').pop() ?? ''}`))));
      });
    } catch (e) {
      gate.close();
      throw e;
    }
    const id = crypto.randomBytes(4).toString('hex');
    const at = Date.now();
    const s = { id, agentId, agentName, port: p, url: `${base}/?k=${key}`, via, at: new Date(at).toISOString(), until: new Date(at + mins * 60_000).toISOString(), proc, gate, key, page, kind: page ? 'work' : 'page', notes: Boolean(notes) };
    ref.s = s;
    s.timer = setTimeout(() => this.stop(id, 'its time was up'), mins * 60_000);
    s.timer.unref?.();
    proc.once('exit', () => {
      if (this.live.get(id)?.proc === proc) this.end(id, `${via} stopped`);
    });
    this.live.set(id, s);
    this.savePids();
    this.log(`share: ${base} (${via}) → ${page ? 'the work, read-only' : `localhost:${p}`} for ${mins} min${agentName ? ` (${agentName})` : ''}`);
    return this.view(s);
  }

  /** Post a live link on a pull request, once per pull request. */
  async post(id, prUrl) {
    const s = this.live.get(id);
    if (!s) throw err(404, 'No such link (it may have ended already)');
    const pr = prParts(prUrl);
    if (!pr) throw err(400, 'Not a pull request link');
    s.posted ??= [];
    if (s.posted.some((p) => p.pr === prUrl)) return this.view(s);
    const out = await this.gh(['pr', 'comment', prUrl, '--body', previewComment(s)]);
    s.posted.push({ pr: prUrl, comment: commentId(out) });
    this.log(`share: posted on ${prUrl}`);
    return this.view(s);
  }

  /** Each comment a link was posted in, edited to say it ended (the link in it no longer works anyway). */
  unpost(s) {
    for (const p of s.posted ?? []) {
      const pr = prParts(p.pr);
      if (!pr || !p.comment) continue;
      const host = pr.host === 'github.com' ? [] : ['--hostname', pr.host];
      const job = this.gh(['api', ...host, '-X', 'PATCH', `repos/${pr.slug}/issues/comments/${p.comment}`, '-f', `body=${endedComment(s)}`])
        .catch((e) => this.log(`share: couldn't mark the preview on ${p.pr} as ended: ${e.message}`))
        .finally(() => this.edits.delete(job));
      this.edits.add(job);
    }
  }

  end(id, why) {
    const s = this.live.get(id);
    if (!s) return null;
    clearTimeout(s.timer);
    this.live.delete(id);
    s.gate?.close();
    s.gate?.closeAllConnections?.();
    s.page?.close();
    s.page?.closeAllConnections?.();
    this.savePids();
    this.unpost(s);
    this.log(`share: ${s.url.replace(/\/\?k=.*/, '')} stopped (${why})`);
    return this.view(s);
  }

  stop(id, why = 'stopped') {
    const s = this.live.get(id);
    if (!s) throw err(404, 'No such link (it may have ended already)');
    this.end(id, why);
    // `tailscale funnel` ends (and takes its address down) on Ctrl+C, not on a plain kill.
    const force = setTimeout(() => {
      try {
        s.proc.kill('SIGKILL');
      } catch {}
    }, 5000);
    force.unref?.();
    s.proc.once?.('exit', () => clearTimeout(force));
    try {
      s.proc.kill(s.via === 'tailscale' ? 'SIGINT' : 'SIGTERM');
    } catch {}
    return { stopped: id };
  }

  /** Stop every link; resolves once the pull request comments say so (at most `waitMs`). */
  close(waitMs = 8000) {
    for (const id of [...this.live.keys()]) this.stop(id, 'Agent Manager stopped');
    if (!this.edits.size) return Promise.resolve();
    return Promise.race([Promise.allSettled([...this.edits]), new Promise((r) => setTimeout(r, waitMs).unref?.())]);
  }
}
