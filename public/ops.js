// Ops: keeping the product up (src/ops.js). What each check saw last (the app's URLs, CI on the
// default branch, security alerts, dependencies, stale pull requests, Jira and reviews), what it
// found, open first, with Fix (into the project's backlog, for an agent) and Dismiss, and the
// URLs of each project's deployed app.

import { expandable } from './expand.js';

const SEV = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

export function initOps({ api, $, esc, ago, toast }) {
  const dialog = $('#ops-dialog');
  const body = $('#ops-body');
  let data = null;
  let busy = false;
  let showResolved = false;

  async function load({ quiet = false } = {}) {
    try {
      data = await api('GET', '/ops');
    } catch (e) {
      if (!quiet) toast?.(e.message, 5000);
    }
    badge();
    if (dialog.open) draw();
  }

  /** On the button: open findings that are critical or high. */
  function badge() {
    const el = $('#ops-count');
    if (!el || !data) return;
    const n = data.findings.filter((f) => f.status === 'open' && ['critical', 'high'].includes(f.severity)).length;
    el.textContent = n ? String(n) : '';
    el.title = n ? `${n} serious finding${n === 1 ? '' : 's'} open` : '';
  }

  const typing = () => body.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);

  function finding(f) {
    const links = (f.links ?? []).slice(1, 6).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">${i + 2}</a>`).join(' ');
    return `<li class="ops-f ops-${esc(f.severity)} ${f.status !== 'open' ? 'ops-closed' : ''}">
      <div class="rv-row"><span class="ops-sev">${esc(SEV[f.severity] ?? f.severity)}</span><b>${esc(f.title)}</b><span class="spacer"></span><span class="hint">${f.status === 'open' ? `since ${esc(ago(f.firstAt))}` : f.status === 'resolved' ? `resolved ${esc(ago(f.resolvedAt))}` : 'dismissed'}</span></div>
      ${f.detail ? `<p class="hint">${esc(f.detail)}</p>` : ''}
      <div class="rv-row">${f.url ? `<a class="small" href="${esc(f.url)}" target="_blank" rel="noopener">Open</a>` : ''}${links ? ` <span class="hint">more: ${links}</span>` : ''}<span class="spacer"></span>
        ${f.status === 'open' && f.project && !f.task && !['jira', 'reviews'].includes(f.kind) ? `<button class="small primary" data-ops="fix" data-key="${esc(f.key)}" title="Into the project's backlog, for an agent">Fix</button>` : f.task ? '<span class="hint">in the backlog</span>' : ''}
        ${f.status === 'open' ? `<button class="small ghost" data-ops="dismiss" data-key="${esc(f.key)}" title="Not a problem: quiet until it is resolved and found again">Dismiss</button>` : ''}</div></li>`;
  }

  function draw() {
    if (typing()) return;
    if (!data) {
      body.innerHTML = '<p class="hint">Loading…</p>';
      return;
    }
    const open = data.findings.filter((f) => f.status === 'open');
    const rest = data.findings.filter((f) => f.status !== 'open');
    const mon = data.monitors
      .map((m) => `<li class="${!m.on ? 'ops-off' : m.status ? (m.status.ok ? 'ops-ok' : 'ops-bad') : ''}" title="${esc(m.status ? `${m.status.text} (${ago(m.status.at)})` : m.on ? 'Not run yet' : 'Off')}"><span class="icon">${!m.on ? '–' : m.status ? (m.status.ok ? '✓' : '✗') : '○'}</span>${esc(m.label)}<span class="hint">${esc(m.on ? (m.status?.text ?? 'not run yet') : 'off')}</span></li>`)
      .join('');
    const urls = data.projects
      .map((p) => `<form class="ops-urls" data-ops-urls="${esc(p.key)}"><label><b>${esc(p.name)}</b> <span class="hint">URLs of the deployed app, one a line (optional: a status to expect after a space)</span>
          <textarea name="urls" rows="${Math.max(1, Math.min(4, p.urls.length || 1))}" placeholder="https://app.example.com/health">${esc(p.urls.map((u) => `${u.url}${u.expect && u.expect !== 200 ? ` ${u.expect}` : ''}`).join('\n'))}</textarea></label>
          ${p.urls.length ? `<ul class="ops-health">${p.urls.map((u) => `<li class="${u.ok === false ? 'ops-bad' : u.ok ? 'ops-ok' : ''}">${u.ok === false ? '✗' : u.ok ? '✓' : '○'} <code>${esc(u.url)}</code> <span class="hint">${u.at ? `${u.status ?? 'no answer'} · ${u.ms} ms · ${esc(ago(u.at))}${u.why ? ` · ${esc(u.why)}` : ''}` : 'not checked yet'}</span></li>`).join('')}</ul>` : ''}
          <button class="small">Save</button></form>`)
      .join('');
    body.innerHTML = `<header class="issues-head"><h3>Ops <span class="hint">${data.enabled ? `${open.length} open` : 'off'}</span></h3><span class="spacer"></span>
        <button class="small" data-ops="run" ${busy || !data.enabled ? 'disabled' : ''} title="Run every check now">${busy ? 'Checking…' : 'Check now'}</button>
        <button class="small ghost" data-ops="close" aria-label="Close">✕</button></header>
      <div class="issues-scroll">
        <p class="hint">Checks that run by themselves and only read: your app, CI on the default branch, security alerts, dependencies, stale pull requests, Jira and reviews. New findings go to your alerts; serious ones are in Today.</p>
        <label class="ops-check"><input type="checkbox" data-ops-set="enabled" ${data.enabled ? 'checked' : ''} /> On</label>
        <label class="ops-check"><input type="checkbox" data-ops-set="autoTask" ${data.autoTask ? 'checked' : ''} /> Put the app down, CI failing and security alerts in the project's backlog by themselves</label>
        <ul class="ops-mon">${mon}</ul>
        <h4>Found</h4>
        ${open.length ? `<ul class="ops-list">${open.map(finding).join('')}</ul>` : '<p class="hint">Nothing open.</p>'}
        ${rest.length ? `<p><button class="small ghost" data-ops="resolved">${showResolved ? 'Hide' : 'Show'} resolved and dismissed (${rest.length})</button></p>${showResolved ? `<ul class="ops-list">${rest.map(finding).join('')}</ul>` : ''}` : ''}
        <h4>Your deployed apps</h4>
        ${urls || '<p class="hint">No projects yet.</p>'}
      </div>`;
  }

  const send = async (fn, done) => {
    try {
      data = await fn();
      if (done) toast?.(done, 2500);
    } catch (e) {
      toast?.(e.message, 6000);
    }
    badge();
    draw();
  };

  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ops]');
    if (!b) return;
    const what = b.dataset.ops;
    if (what === 'close') return dialog.close();
    if (what === 'resolved') {
      showResolved = !showResolved;
      return draw();
    }
    if (what === 'run') {
      busy = true;
      draw();
      await send(() => api('POST', '/ops/run'), 'Checked');
      busy = false;
      return draw();
    }
    if (what === 'fix') return send(() => api('POST', '/ops/fix', { key: b.dataset.key }), "In the project's backlog: an agent picks it up");
    if (what === 'dismiss') return send(() => api('POST', '/ops/dismiss', { key: b.dataset.key }));
  });

  body.addEventListener('change', (e) => {
    const k = e.target.dataset?.opsSet;
    if (k) send(() => api('PUT', '/ops', { [k]: e.target.checked }));
  });

  body.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-ops-urls]');
    if (!f) return;
    e.preventDefault();
    const urls = f.elements.urls.value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [url, expect] = l.split(/\s+/);
        return expect ? { url, expect: Number(expect) } : { url };
      });
    document.activeElement?.blur();
    send(() => api('PUT', '/ops', { project: f.dataset.opsUrls, urls }), 'Saved: checked every 5 minutes');
  });
  body.addEventListener('focusout', () => setTimeout(() => !typing() && dialog.open && draw(), 0));

  function open() {
    if (dialog.open) return dialog.close();
    dialog.showModal();
    draw();
    load();
  }

  expandable(dialog, draw);
  load({ quiet: true });
  return { open, changed: () => load({ quiet: true }), isOpen: () => dialog.open };
}
