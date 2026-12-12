// Production readiness (src/readiness.js): each project against your organization's list. The
// projects and where each stands; a project's result item by item (what the app checked, what the
// agent showed in the repository with the file and line, what a person signed off), with Sign off,
// Skip (with the reason) and Give to an agent; the project's own items; and your organization's list
// to edit. Copy or download a result as Markdown.

import { expandButton, expandable } from './expand.js';

const VERDICT_CLASS = { ready: 'rec-ok', exceptions: 'rec-warn', 'not-ready': 'rec-bad' };
const MARK = { pass: '✓', fail: '✗', unverified: '?', waiting: '✍', na: '–', skipped: '⏭' };
const HOW = { app: 'checked by the app', agent: 'checked in the repository', person: 'signed off by a person' };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function initReadiness({ api, $, esc, ago, toast }) {
  const dialog = $('#readiness-dialog');
  const body = $('#readiness-body');
  let data = null;
  let view = 'list'; // 'list' | 'template' | a project key
  let project = null; // the open project's view
  let template = null;
  let editing = null; // { key, what: 'signoff' | 'skip' }

  async function load() {
    try {
      data = await api('GET', '/readiness');
      if (view === 'template') template = await api('GET', '/readiness/template');
      else if (view !== 'list') project = await api('GET', `/readiness/${encodeURIComponent(view)}`);
    } catch (e) {
      toast?.(e.message, 5000);
      if (view !== 'list' && view !== 'template') view = 'list';
    }
    render();
  }

  const lastRun = (p) => p.runs.find((x) => x.result) ?? null;
  const openLine = (r) => [r.must && plural(r.must, 'required item') + ' open', r.should && plural(r.should, 'exception')].filter(Boolean).join(' · ') || 'everything passed';

  function listHtml() {
    const intro = `<p class="hint">Each project against ${data.custom ? 'your organization’s list' : 'the default list (edit it for your organization: <b>Your list</b>)'}. The app checks what it already knows (CI, security alerts, health URLs, bugs), an agent reads the repository and shows the file and line each item rests on (the app opens the file to make sure), and a person signs off the rest.</p>`;
    if (!data.projects.length) return `${intro}<p class="hint issues-empty">No projects yet: add one first.</p>`;
    return `${intro}<div class="issues-scroll"><table class="issues today-table"><tbody>${data.projects
      .map((p) => {
        const state = p.running ? '<span class="hint">checking now…</span>' : p.verdict ? `<span class="${VERDICT_CLASS[p.verdict]}">${esc(data.verdicts[p.verdict])}</span> <span class="hint">${esc(openLine({ must: p.open, should: p.should }))}</span>` : '<span class="hint">not checked</span>';
        return `<tr data-ready="${esc(p.key)}"><td><button class="link today-title" data-ready-act="open">${esc(p.name)}</button>${p.at ? `<div class="hint">checked ${ago(p.at)}</div>` : ''}<div>${state}</div></td>
          <td class="prd-acts">${p.running ? '' : `<button class="small" data-ready-act="run">${p.verdict ? 'Check again' : 'Check now'}</button>`}</td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  }

  function templateHtml() {
    if (!template) return '<p class="hint">Loading…</p>';
    const checks = Object.entries(template.checks).map(([k, label]) => `<code>[app:${esc(k)}]</code> ${esc(label)}`).join(' · ');
    return `<form class="hunt-form alerts-body" data-ready-template>
      <h3>Your organization’s list</h3>
      <p class="hint">${template.custom ? `Kept in <code>${esc(template.file)}</code>: you can edit it there too, or share it with your teams.` : 'This is the default list. Change it for your organization and save: it is kept in <code>' + esc(template.file) + '</code>.'} A <b>## Area</b> heading, then one item a line. No mark: an agent checks it in the repository. <code>[person]</code>: someone signs it off. <code>[should]</code>: worth having, not blocking. The app’s own checks: ${checks}, <code>[app:file:path]</code> a file in the repository.</p>
      ${template.problems.length ? `<p class="error">${template.problems.map(esc).join('<br>')}</p>` : ''}
      <textarea name="text" rows="22" spellcheck="false">${esc(template.text)}</textarea>
      <p class="hint">${plural(template.areas.reduce((s, a) => s + a.items.length, 0), 'item')} in ${plural(template.areas.length, 'area')} (at most ${template.max}).</p>
      <div class="dialog-actions">${template.custom ? '<button type="button" class="ghost" data-ready-act="reset" title="Back to the default list">Use the default</button>' : ''}<span class="spacer"></span><button type="button" class="ghost" data-ready-act="back">Cancel</button><button type="submit" class="primary">Save the list</button></div>
    </form>`;
  }

  function evidenceHtml(e) {
    return `<div class="prr-evidence"><code>${esc(e.file)}${e.line ? `:${e.line}` : ''}</code>${e.found ? '' : ' <span class="error" title="The app opened the file and did not find this line in it">not found as quoted</span>'}${e.quote ? `<blockquote class="prd-quote">${esc(e.quote)}</blockquote>` : ''}</div>`;
  }

  function editHtml(i) {
    if (editing?.key !== i.key) return '';
    if (editing.what === 'signoff')
      return `<form class="prr-edit row" data-ready-signoff="${esc(i.key)}"><input name="note" placeholder="What it rests on: who, where, when" autocomplete="off" /><input name="link" placeholder="A link (optional)" autocomplete="off" /><button class="small primary">Sign off</button><button type="button" class="small ghost" data-ready-act="unedit">Cancel</button></form>`;
    return `<form class="prr-edit row" data-ready-skip="${esc(i.key)}"><input name="reason" required placeholder="Why it doesn’t apply to this project" autocomplete="off" /><button class="small primary">Skip it</button><button type="button" class="small ghost" data-ready-act="unedit">Cancel</button></form>`;
  }

  function itemHtml(i, p) {
    const acts = [];
    if (i.outcome === 'skipped') acts.push('<button class="small ghost" data-ready-act="unskip">Don’t skip</button>');
    else {
      if (i.how === 'person') acts.push(p.signoffs?.[i.key] ? '<button class="small ghost" data-ready-act="unsign">Remove sign-off</button>' : '<button class="small" data-ready-act="sign">Sign off…</button>');
      if (i.outcome !== 'pass') {
        if (i.how !== 'person') acts.push('<button class="small" data-ready-act="fix" title="Add it to the backlog for an agent">Give to an agent</button>');
        acts.push('<button class="small ghost" data-ready-act="skip">Skip…</button>');
      }
    }
    const link = i.link ? ` <a href="${esc(i.link)}" target="_blank" rel="noopener">link</a>` : '';
    return `<li class="prd-item prr-${esc(i.outcome)}" data-item="${esc(i.key)}">
      <div><span class="prr-mark" title="${esc(data.outcomes[i.outcome])}">${MARK[i.outcome]}</span> <b>${esc(i.text)}</b>${i.level === 'should' ? ' <span class="sc-badge">should</span>' : ''}${i.own ? ' <span class="sc-badge">this project</span>' : ''}</div>
      <p class="hint">${esc(data.outcomes[i.outcome])} · ${esc(HOW[i.how])}${i.detail ? `: ${esc(i.detail)}` : ''}${link}</p>
      ${(i.evidence ?? []).map(evidenceHtml).join('')}
      ${i.fix && i.outcome !== 'pass' && i.outcome !== 'skipped' ? `<p class="hint"><b>To do:</b> ${esc(i.fix)}</p>` : ''}
      ${acts.length ? `<div class="prd-acts">${acts.join(' ')}</div>` : ''}${editHtml(i)}</li>`;
  }

  function projectHtml(p) {
    const run = lastRun(p);
    const acts = `<div class="prd-bar"><button class="small" data-ready-act="back">← All projects</button>${p.running ? '' : `<button class="small" data-ready-act="run">${run ? 'Check again' : 'Check now'}</button>`}${run ? '<button class="small" data-ready-act="copy">Copy</button><button class="small" data-ready-act="download">Download .md</button>' : ''}</div>`;
    const own = `<details class="prr-own"><summary>This project’s own items${p.extra?.trim() ? '' : ' <span class="hint">(none)</span>'}</summary><form data-ready-extra class="hunt-form"><p class="hint">Added to your organization’s list for this project only, in the same form (a ## heading, then one item a line, with the same marks).</p><textarea name="extra" rows="5" spellcheck="false" placeholder="## Payments&#10;- Card numbers never reach our logs&#10;- [person] PCI review signed off">${esc(p.extra ?? '')}</textarea><div class="dialog-actions"><button class="small primary">Save</button></div></form></details>`;
    if (!run) return `${acts}<h3>${esc(p.name)}</h3><p class="hint">${p.running ? 'Checking: the agent is reading the repository. The result comes here in a few minutes.' : p.runs[0]?.error ? esc(p.runs[0].error) : `Not checked yet: ${plural(p.items, 'item')} to check.${p.hasRepo ? '' : ' There is no copy of its repository on this computer, so the agent can’t check its items.'}`}</p>${own}`;
    const res = run.result;
    const since = res.since && (res.since.passed.length || res.since.broke.length) ? `<p class="hint">Since the check before: ${[res.since.passed.length && `${res.since.passed.length} now passing`, res.since.broke.length && `${res.since.broke.length} no longer passing (${res.since.broke.map(esc).join('; ')})`].filter(Boolean).join(', ')}.</p>` : '';
    const areas = [...new Set(res.items.map((i) => i.area))];
    return `${acts}<h3>${esc(p.name)}</h3>
      <p class="hint">checked ${ago(run.doneAt)}${p.running ? ' · <b>checking again now</b>' : ''}</p>
      <p class="prd-counts"><span class="${VERDICT_CLASS[res.verdict]}">${esc(data.verdicts[res.verdict])}</span> · ${res.counts.pass} of ${plural(res.total, 'item')} passed · ${esc(openLine(res))}</p>
      ${res.summary ? `<p>${esc(res.summary)}</p>` : ''}${run.error ? `<p class="error">${esc(run.error)}</p>` : ''}${since}
      ${areas.map((a) => `<h4>${esc(a)}</h4><ul class="prd-list">${res.items.filter((i) => i.area === a).map((i) => itemHtml(i, p)).join('')}</ul>`).join('')}
      ${own}
      <p class="hint">The verdict is the app’s, from the items: <b>Ready</b> when every item passed or was skipped with a reason, <b>with exceptions</b> when only <i>should</i> items are open. An agent’s “met” counts only when its evidence is in the file as quoted.</p>`;
  }

  function draw() {
    if (!dialog.open) return;
    if (!data) {
      body.innerHTML = '<p class="hint">Loading…</p>';
      return;
    }
    const p = !['list', 'template'].includes(view) && project?.key === view ? project : null;
    body.innerHTML = `
      <div class="issues-head">
        <h2>Production readiness</h2>
        <span class="spacer"></span>
        ${view === 'template' ? '' : '<button class="small" data-ready-act="template" title="Your organization’s readiness list: add, change or remove items">Your list</button>'}
        <button class="small" data-ready-act="refresh" title="Look again">↻</button>
        ${expandButton(dialog)}
        <button class="small head-close" data-ready-act="close" title="Close (Esc)">Close</button>
      </div>
      ${view === 'template' ? templateHtml() : p ? projectHtml(p) : view === 'list' ? listHtml() : '<p class="hint">Loading…</p>'}`;
  }
  const render = draw;
  expandable(dialog, draw);

  const projectPath = () => `/readiness/${encodeURIComponent(view)}`;
  async function change(b) {
    project = await api('PUT', projectPath(), b);
    editing = null;
    render();
  }

  async function act(what, el) {
    const key = el?.closest('[data-ready]')?.dataset.ready ?? view;
    const item = el?.closest('[data-item]')?.dataset.item;
    try {
      if (what === 'close') return dialog.close();
      if (what === 'refresh') return load();
      if (what === 'back') return (view = 'list'), (editing = null), load();
      if (what === 'template') return (view = 'template'), (template = null), render(), load();
      if (what === 'open') return (view = key), (project = null), (editing = null), render(), load();
      if (what === 'run') {
        await api('POST', `/readiness/${encodeURIComponent(key)}/run`, {});
        toast?.('Checking. An agent reads the repository; the result comes here in a few minutes.', 5000);
        view = key;
        return load();
      }
      if (what === 'reset') {
        template = await api('PUT', '/readiness/template', { reset: true });
        toast?.('Back to the default list', 3000);
        return render();
      }
      if (what === 'sign' || what === 'skip') return (editing = { key: item, what: what === 'sign' ? 'signoff' : 'skip' }), render();
      if (what === 'unedit') return (editing = null), render();
      if (what === 'unsign') return change({ signoff: { key: item, remove: true } });
      if (what === 'unskip') return change({ skip: { [item]: null } });
      if (what === 'fix') {
        const got = await api('POST', `${projectPath()}/fix`, { key: item });
        return toast?.(`Added to the backlog: ${got.title}`, 5000);
      }
      if (what === 'copy' || what === 'download') {
        const { markdown } = await api('GET', `${projectPath()}/markdown`);
        if (what === 'copy') return navigator.clipboard.writeText(markdown).then(() => toast?.('Copied', 2000), () => toast?.('Couldn’t copy', 3000));
        const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' })), download: `readiness-${String(project?.name ?? 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md` });
        link.click();
        return setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (e) {
      toast?.(e.message, 6000);
    }
  }

  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ready-act]');
    if (b) act(b.dataset.readyAct, b);
  });
  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const fd = new FormData(f);
    try {
      if (f.matches('[data-ready-template]')) {
        template = await api('PUT', '/readiness/template', { text: fd.get('text') });
        toast?.('Saved your list. Check a project again to use it.', 4000);
        view = 'list';
        return load();
      }
      if (f.matches('[data-ready-extra]')) return await change({ extra: fd.get('extra') }), toast?.('Saved this project’s items', 3000);
      if (f.dataset.readySignoff) return await change({ signoff: { key: f.dataset.readySignoff, note: fd.get('note'), link: fd.get('link') } });
      if (f.dataset.readySkip) return await change({ skip: { [f.dataset.readySkip]: fd.get('reason') } });
    } catch (err) {
      toast?.(err.message, 6000);
    }
  });

  /** Open the list, or (`key`) a project's result. */
  async function open(key = null) {
    if (dialog.open && !key) return dialog.close();
    view = key ?? 'list';
    project = null;
    if (!dialog.open) dialog.showModal();
    render();
    load();
  }

  let later = null;
  function changed() {
    clearTimeout(later);
    if (dialog.open) later = setTimeout(load, 300);
  }

  return { open, changed, load };
}
