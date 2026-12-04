// Share an agent's work, read-only: one page with what it was asked, its brief, the conversation
// and its changes, for a teammate, a reviewer or a client who has no Agent Manager. It is served by
// a small server of its own on this computer (never Agent Manager's port, so nothing else is
// reachable through the link) and made public by Share's link (share.js): the same secret key, the
// same set time, stopped the same way. The page is drawn again on each visit, so it follows the
// agent while the link lasts. No scripts run on it, and what looks like a key or token, or the value
// of a secret in the vault, is hidden before it leaves.
import http from 'node:http';
import { Marked } from 'marked';
import { SECRETS } from './secrets.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// The brief as Markdown, with any HTML in it shown as text, links only to web pages and mail, and
// images as their words (the page loads nothing from elsewhere).
const md = new Marked({
  gfm: true,
  async: false,
  renderer: {
    html: ({ text }) => esc(text),
    image: ({ text }) => esc(text),
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens);
      return /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}" rel="noopener noreferrer">${inner}</a>` : inner;
    },
  },
});
export const briefHtml = (markdown) => md.parse(String(markdown ?? ''));
export const MAX_ENTRIES = 160; // the end of the conversation
export const MAX_DIFF = 300_000; // characters of the diff

/** `text` with keys and tokens hidden: the known kinds (secrets.js), and each of `values` (the vault's). */
export function redact(text, values = []) {
  let t = String(text ?? '');
  for (const v of values) if (v && String(v).length >= 6) t = t.split(String(v)).join('[hidden: a secret]');
  for (const [kind, re] of SECRETS) t = t.replace(new RegExp(re.source, 'g'), `[hidden: ${kind}]`);
  return t;
}

/**
 * What the page shows, from the agent's record, its brief, its conversation ({ who, at, text }) and
 * its changes (review.js): every text redacted. → { name, project, intent, status, … }
 */
export function workSnapshot({ agent, project = null, brief = '', said = [], changes = null, secrets = [], now = new Date() }) {
  const r = (t) => redact(t, secrets);
  const prs = Object.values(agent.prs ?? {}).filter((p) => p.url && p.source !== 'mentioned');
  let diff = r(changes?.diff ?? '');
  const cut = diff.length > MAX_DIFF;
  if (cut) diff = diff.slice(0, MAX_DIFF);
  return {
    name: agent.name,
    project,
    intent: r(agent.intent),
    status: agent.status ?? null,
    branch: changes?.branch ?? agent.branch ?? null,
    base: changes?.base?.ref ?? null,
    prs: prs.map((p) => ({ url: p.url, number: p.number ?? null, state: p.state ?? null, title: r(p.title ?? '') })),
    brief: r(brief),
    said: said.slice(-MAX_ENTRIES).map((e) => ({ who: e.who, at: e.at ?? null, text: r(e.text) })),
    earlier: Math.max(0, said.length - MAX_ENTRIES),
    commits: (changes?.commits ?? []).map((c) => ({ sha: c.sha, subject: r(c.subject), at: c.at })),
    files: (changes?.files ?? []).map((f) => ({ path: f.path, status: f.status, added: f.added, removed: f.removed })),
    diff,
    diffCut: cut || Boolean(changes?.truncated),
    at: now.toISOString(),
  };
}

const WHO = { you: 'Asked', agent: 'Agent', action: 'Did' };
const STATE = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', untracked: 'A' };

const diffHtml = (diff) =>
  diff
    .replace(/^\n+|\n+$/g, '')
    .split('\n')
    .map((l) => {
      const c = l.startsWith('diff --git') ? 'f' : l.startsWith('@@') ? 'h' : l.startsWith('+') && !l.startsWith('+++') ? 'a' : l.startsWith('-') && !l.startsWith('---') ? 'd' : '';
      return `<span${c ? ` class="${c}"` : ''}>${esc(l) || ' '}</span>`;
    })
    .join('');

/** The page itself: standalone HTML, styles inline, no scripts. */
export function workPage(s) {
  const when = (iso) => (iso ? new Date(iso).toUTCString().replace(/:\d\d GMT$/, ' UTC') : '');
  const pr = s.prs.length ? s.prs.map((p) => `<a href="${esc(p.url)}" rel="noopener noreferrer">${esc(p.number ? `#${p.number}` : 'Pull request')}</a>${p.state ? ` <span class="muted">${esc(p.state.toLowerCase())}</span>` : ''}`).join(' · ') : '';
  const added = s.files.reduce((n, f) => n + (f.added ?? 0), 0);
  const removed = s.files.reduce((n, f) => n + (f.removed ?? 0), 0);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(s.name)} · the work</title>
<style>
:root{--bg:#fbfaf7;--fg:#1d1d1b;--muted:#6b6a65;--line:#e4e1d8;--card:#fff;--add:#e6f4ea;--addf:#1a5e2c;--del:#fbe9e7;--delf:#8a2a1c;--hunk:#5a4fb0;--acc:#2f5bd3}
@media (prefers-color-scheme:dark){:root{--bg:#161614;--fg:#ecebe6;--muted:#a3a19a;--line:#33322e;--card:#1e1e1b;--add:#16301e;--addf:#8fd6a2;--del:#3a1d19;--delf:#f2a596;--hunk:#a99ef0;--acc:#86a8ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:980px;margin:0 auto;padding:24px 16px 64px}h1{font-size:1.5rem;margin:0 0 4px;overflow-wrap:anywhere}h2{font-size:1.05rem;margin:32px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}
a{color:var(--acc)}.muted{color:var(--muted)}.meta{color:var(--muted);font-size:.9rem;margin:0 0 6px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.text{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}
.said{list-style:none;padding:0;margin:0;display:grid;gap:8px}.said li{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px 12px}
.said .who{font-size:.78rem;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}.said li.you{border-left:3px solid var(--acc)}.said li.action{font-size:.88rem;color:var(--muted);padding:4px 12px}
.files{list-style:none;padding:0;margin:0;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}.files li{overflow-wrap:anywhere}.files b{display:inline-block;width:1.4em;color:var(--muted)}
.n-a{color:var(--addf)}.n-d{color:var(--delf)}
pre.diff{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 0;overflow-x:auto;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;margin:0}
pre.diff{white-space:pre}pre.diff span{display:block;padding:0 12px;min-width:max-content}
pre.diff .f:first-child{margin-top:0}.md>:first-child{margin-top:0}.md>:last-child{margin-bottom:0}.md h1,.md h2,.md h3{font-size:1rem;margin:14px 0 6px;border:0;padding:0}.md pre{overflow-x:auto;background:var(--bg);border-radius:6px;padding:8px 10px;font-size:12px}.md code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em}.md ul,.md ol{padding-left:22px}.md li{overflow-wrap:anywhere}.md table{border-collapse:collapse;display:block;overflow-x:auto}.md td,.md th{border:1px solid var(--line);padding:4px 8px}
pre.diff .a{background:var(--add);color:var(--addf)}pre.diff .d{background:var(--del);color:var(--delf)}pre.diff .h{color:var(--hunk)}pre.diff .f{font-weight:700;margin-top:10px}
footer{margin-top:40px;color:var(--muted);font-size:.85rem}
</style></head><body><main>
<p class="meta">${esc(s.project ?? '')}${s.branch ? `${s.project ? ' · ' : ''}<code>${esc(s.branch)}</code>${s.base ? ` from <code>${esc(s.base)}</code>` : ''}` : ''}</p>
<h1>${esc(s.name)}</h1>
<p class="meta">${s.status ? `${esc(s.status)} · ` : ''}as of ${esc(when(s.at))}${pr ? ` · ${pr}` : ''}</p>
<h2>What it was asked</h2><div class="card"><p class="text">${esc(s.intent || '(nothing written)')}</p></div>
${s.brief.trim() ? `<h2>The brief</h2><div class="card md">${briefHtml(s.brief.trim())}</div>` : ''}
<h2>Changes</h2>
${s.files.length ? `<p class="meta">${s.files.length} file${s.files.length === 1 ? '' : 's'} · <span class="n-a">+${added}</span> <span class="n-d">−${removed}</span>${s.commits.length ? ` · ${s.commits.length} commit${s.commits.length === 1 ? '' : 's'}` : ''}</p>
<ul class="files">${s.files.map((f) => `<li><b>${STATE[f.status] ?? '·'}</b>${esc(f.path)} <span class="n-a">${f.added != null ? `+${f.added}` : ''}</span> <span class="n-d">${f.removed ? `−${f.removed}` : ''}</span></li>`).join('')}</ul>
${s.commits.length ? `<h2>Commits</h2><ul class="files">${s.commits.map((c) => `<li><b></b><code>${esc(c.sha)}</code> ${esc(c.subject)}</li>`).join('')}</ul>` : ''}
<h2>The diff</h2><pre class="diff">${diffHtml(s.diff)}</pre>${s.diffCut ? '<p class="meta">The diff is longer than this; the rest is not shown.</p>' : ''}` : '<p class="muted">No changes yet.</p>'}
<h2>The conversation</h2>
${s.earlier ? `<p class="meta">The last ${s.said.length} entries; ${s.earlier} earlier ones are not shown.</p>` : ''}
${s.said.length ? `<ul class="said">${s.said.map((e) => `<li class="${esc(e.who)}"><div class="who">${esc(WHO[e.who] ?? e.who)}${e.at ? ` · ${esc(when(e.at))}` : ''}</div><p class="text">${esc(e.text)}</p></li>`).join('')}</ul>` : '<p class="muted">Nothing said yet.</p>'}
<footer>Shared read-only from AI Agent Manager. This page follows the agent while the link lasts; reload for the latest. Keys and tokens are hidden.</footer>
</main></body></html>`;
}

/**
 * A server on 127.0.0.1 (a free port) that draws the page from `snapshot()` on each visit; anything
 * but the page itself is refused. → http.Server, listening.
 */
export function servePage(snapshot) {
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (!['GET', 'HEAD'].includes(req.method) || u.pathname !== '/') return res.writeHead(404, { 'content-type': 'text/plain' }).end('Not here.\n');
    try {
      const html = workPage(await snapshot());
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : html);
    } catch {
      // Why stays here (the agent was deleted, or its work is now kept private): the visitor is a stranger.
      res.writeHead(503, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end("The work can't be shown right now.\n");
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
