// PRD review (src/prdreview.js): a PRD checked against the work done, as a checklist with the
// evidence for each item. The reviews, a form for a new one (the PRD pasted or dropped), and the
// result of one: what the code does otherwise than the PRD expects and where the PRD contradicts
// itself first, then the gaps, the findings from first principles (requirements, design, code), each with its PRD quote, the code that shows it (found in the file
// or not), its tests, what is missing and how to check it; the PRD lines no item checks; and what
// PRDs often leave unsaid. Copy or download it as Markdown, close the gaps with an agent, check again.

import { expandButton, expandable } from './expand.js';

const MARK = { met: '✅', differs: '≠', partial: '🟡', missing: '❌', unclear: '❔', not_code: '➖', not_shown: '⚠️' };
const GAPS = ['differs', 'missing', 'partial', 'not_shown'];
const SHOW = [
  ['differs', 'Inconsistencies'],
  ['gaps', 'Gaps'],
  ['fundamentals', 'Fundamentals'],
  ['all', 'All'],
  ['met', 'Met'],
  ['unchecked', 'PRD lines unchecked'],
];
const fixable = (res) => (res.fundamentals ?? []).filter((f) => f.layer !== 'requirements' && f.shown && f.severity !== 'low');
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function initPrdReview({ api, $, esc, ago, toast, openAgent }) {
  const dialog = $('#prd-dialog');
  const body = $('#prd-body');
  let data = null;
  let projects = [];
  let view = 'list'; // 'list' | 'new' | a review id
  let shown = null; // the tab; null: the inconsistencies when there are any, else the gaps
  let sure = null; // a review whose Delete was pressed once
  let draft = { prd: '', prdName: '', design: '' }; // the PRD (and design doc) of the form, kept while it is open

  async function load() {
    try {
      data = await api('GET', '/prd-reviews');
    } catch (e) {
      toast?.(e.message, 5000);
    }
    render();
  }

  const lastResult = (r) => r.runs.find((x) => x.result) ?? null;
  const countsLine = (c, unchecked = 0) =>
    [c.differs && `${c.differs} differ${c.differs === 1 ? 's' : ''} from the PRD`, c.missing && `${c.missing} missing`, c.partial && `${c.partial} partial`, c.not_shown && `${c.not_shown} not shown`, `${c.met} met`, c.unclear && `${c.unclear} unclear`, unchecked && `${unchecked} PRD lines unchecked`].filter(Boolean).join(' · ');

  function listHtml() {
    if (!data.reviews.length) return '<p class="hint issues-empty">No PRD reviews yet. <b>New review</b>: paste a PRD, pick the project and branch, and an agent checks each requirement against the code, with the evidence.</p>';
    return `<div class="issues-scroll"><table class="issues today-table"><tbody>${data.reviews
      .map((r) => {
        const run = r.runs[0];
        const last = lastResult(r);
        const state = r.running ? '<span class="hint">checking now…</span>' : last ? `<span class="${last.result.counts.missing + last.result.counts.not_shown ? 'rec-bad' : 'rec-ok'}">${esc(countsLine(last.result.counts, last.result.unchecked.length))}</span>` : run?.error ? `<span class="error">${esc(run.error)}</span>` : '<span class="hint">not run</span>';
        return `<tr data-prd="${esc(r.id)}"><td><button class="link today-title" data-prd-act="open">${esc(r.title)}</button><div class="hint">@${esc(r.project)}${r.ref ? ` at ${esc(r.ref)}` : ''} · ${plural(Math.round(r.prdChars / 6), 'word')}${last ? ` · checked ${ago(last.doneAt)}` : ''}</div><div>${state}</div></td>
          <td class="prd-acts">${r.running ? `<button class="small" data-prd-act="agent" data-agent="${esc(run.agentId)}">Watch</button>` : `<button class="small" data-prd-act="run">${last ? 'Check again' : 'Check now'}</button>`} <button class="small ghost" data-prd-act="delete">${sure === r.id ? 'Delete it?' : 'Delete'}</button></td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  }

  function formHtml() {
    const p = projects[0]?.shortcut ?? '';
    return `<form class="hunt-form alerts-body" data-prd-form>
      <h3>New PRD review</h3>
      <p class="hint">An agent, in a checkout of the project at the branch you name, changes nothing. It turns every statement of the PRD into a checklist item, quoting the PRD, and looks for each in the code: the files and lines that do it and the tests that check it. What the code does otherwise than the PRD expects (another threshold, name, receiver) and where the PRD contradicts itself come first. It also checks the requirements, design and code from first principles, and what PRDs often leave unsaid (metrics, logs, alerts, dashboards, error and empty states, permissions). The app then checks every quote is in the PRD and every piece of evidence is in its file, and lists the PRD lines no item covers.</p>
      <div class="row three">
        <label>Project <select name="project" required>${projects.map((x) => `<option value="${esc(x.shortcut)}" ${x.shortcut === p ? 'selected' : ''}>${esc(x.name ?? x.shortcut)}</option>`).join('')}</select></label>
        <label>Branch, tag or commit <span class="hint">(empty: its base branch)</span><input name="ref" placeholder="main, release/2.4, feature/monitoring" autocomplete="off" /></label>
        <label>Cost limit ($) <input name="maxUsd" type="number" min="0.5" max="100" step="0.5" value="3" /></label>
      </div>
      <label>Where the work is <span class="hint">(optional: pull requests, folders, in your words)</span><input name="hint" placeholder="the monitoring page is under web/monitoring, PRs #412 and #418" autocomplete="off" /></label>
      <label>The PRD <span class="hint">(paste it, or drop a PDF, Word, Markdown, text or HTML file here)</span>
        <textarea name="prd" rows="10" required placeholder="# Monitoring page&#10;&#10;- The page shows request rate, error rate and p95 latency per service&#10;- Errors over 2% raise an alert…">${esc(draft.prd)}</textarea></label>
      <div class="row prd-link"><input name="link" placeholder="Or from a link: a Jira issue (ABC-123) or a Confluence page" autocomplete="off" /> <button type="button" class="small" data-prd-act="link" title="Read it from your Atlassian site, with the token in Settings → Jira">Read it</button></div>
      <div class="row"><input type="file" name="file" accept=".pdf,.docx,.doc,.rtf,.odt,.md,.markdown,.txt,.html,.htm,text/*" /> <span class="hint" data-prd-name>${esc(draft.prdName)}</span></div>
      <details ${draft.design ? 'open' : ''}><summary>Design or architecture doc <span class="hint">(optional: the design is checked against it, and from first principles)</span></summary>
        <textarea name="design" rows="6" placeholder="Paste the design doc, if there is one">${esc(draft.design)}</textarea>
        <div class="row"><input type="file" name="designFile" accept=".pdf,.docx,.doc,.rtf,.odt,.md,.markdown,.txt,.html,.htm,text/*" /> <span class="hint" data-prd-design-name></span></div></details>
      <label>Name <span class="hint">(optional: the PRD's title)</span><input name="title" autocomplete="off" /></label>
      <div class="dialog-actions"><button type="button" class="ghost" data-prd-act="cancel">Cancel</button><button type="submit" class="primary">Check it</button></div>
    </form>`;
  }

  function itemHtml(x) {
    const ev = x.evidence
      .map((e) => `<li class="${e.found ? 'met' : 'not_met'}"><span class="sc-mark">${e.found ? '✓' : '✗'}</span><code>${esc(e.file)}${e.line ? `:${e.line}` : ''}</code>${e.found ? '' : ' <span class="error">not in the file as quoted</span>'}${e.what ? ` <span class="hint">${esc(e.what)}</span>` : ''}${e.snippet ? `<pre class="sc-tail">${esc(e.snippet)}</pre>` : ''}</li>`)
      .join('');
    return `<li class="prd-item prd-${x.status}">
      <div><span class="prd-mark">${MARK[x.status]}</span><b>${esc(x.id)}</b> <span class="sc-badge">${esc(data.statuses[x.status])}</span>${x.claimed ? ` <span class="hint" title="The app found none of its evidence in the files">the agent said ${esc(data.statuses[x.claimed].toLowerCase())}</span>` : ''} <span class="hint">${esc(data.kinds[x.kind] ?? '')}</span> ${esc(x.requirement)}</div>
      ${x.quote ? `<blockquote class="prd-quote">${x.section ? `<span class="hint">${esc(x.section)}:</span> ` : ''}“${esc(x.quote)}”${x.quoted === false ? ' <span class="error">not found in the PRD as quoted</span>' : ''}</blockquote>` : ''}
      ${x.status === 'differs' ? `<div class="prd-vs"><div><span class="hint">The PRD expects</span> ${esc(x.expected)}</div><div><span class="hint">The code does</span> ${esc(x.actual)}</div></div>` : ''}
      ${x.gap ? `<p><b>Missing:</b> ${esc(x.gap)}</p>` : ''}
      ${ev ? `<ul class="sc-crit prd-ev">${ev}</ul>` : ''}
      ${x.tests.length ? `<p class="hint"><b>Tests:</b> ${x.tests.map((t) => `${esc(t.name)}${t.file ? ` <code>${esc(t.file)}</code>` : ''}`).join('; ')}</p>` : ''}
      ${x.check ? `<p class="hint"><b>To check:</b> ${esc(x.check)}</p>` : ''}
    </li>`;
  }

  function resultHtml(r) {
    const last = lastResult(r);
    const run = r.runs[0];
    const head = `<p class="hint">@${esc(r.project)}${r.ref ? ` at ${esc(r.ref)}` : ''}${last?.result.headSha ? ` (${esc(last.result.headSha.slice(0, 9))})` : ''}${last ? ` · checked ${ago(last.doneAt)}` : ''}</p>`;
    const acts = `<div class="prd-bar"><button class="small" data-prd-act="back">← All reviews</button>${r.running ? `<button class="small" data-prd-act="agent" data-agent="${esc(run.agentId)}">Watch the review</button>` : `<button class="small" data-prd-act="run">Check again</button>`}${last ? `<button class="small" data-prd-act="copy">Copy</button><button class="small" data-prd-act="download">Download .md</button>` : ''}${last && (GAPS.some((s) => last.result.counts[s] + last.result.impliedCounts[s]) || fixable(last.result).length) ? '<button class="small primary" data-prd-act="fix" title="Start an agent on the missing and partial items, with their PRD quotes">Fix the gaps</button>' : ''}</div>`;
    if (!last) return `${acts}<h3>${esc(r.title)}</h3>${head}<p class="hint">${r.running ? 'The agent is reading the PRD and the code. The checklist comes here when it is done.' : run?.error ? esc(run.error) : 'Not checked yet.'}</p>`;
    const res = last.result;
    const show = shown ?? (res.counts.differs + res.impliedCounts.differs || res.conflicts?.length ? 'differs' : 'gaps');
    const pick = (list) => (show === 'differs' ? list.filter((x) => x.status === 'differs') : show === 'gaps' ? list.filter((x) => GAPS.includes(x.status)).sort((a, b) => GAPS.indexOf(a.status) - GAPS.indexOf(b.status)) : show === 'met' ? list.filter((x) => x.status === 'met') : list);
    const conflicts = ['differs', 'gaps', 'all'].includes(show) ? (res.conflicts ?? []) : [];
    const since = last.since && (last.since.better.length || last.since.worse.length) ? `<p class="hint">Since the check before: ${[last.since.better.length && `${last.since.better.length} better (${last.since.better.map((x) => esc(x.id)).join(', ')})`, last.since.worse.length && `${last.since.worse.length} worse (${last.since.worse.map((x) => esc(x.id)).join(', ')})`].filter(Boolean).join(', ')}</p>` : '';
    const items = ['unchecked', 'fundamentals'].includes(show) ? [] : pick(res.items);
    const implied = ['unchecked', 'fundamentals'].includes(show) ? [] : pick(res.implied);
    const unchecked = ['unchecked', 'all', 'gaps'].includes(show) ? res.unchecked : [];
    const fund = ['fundamentals', 'all'].includes(show) ? (res.fundamentals ?? []) : [];
    const fundHtml = (f) => `<li class="prd-item prd-sev-${f.severity}"><div><b>${esc(f.id)}</b> <span class="sc-badge">${esc(data.severities[f.severity])}</span> <span class="hint">${esc(f.principle)}</span>${f.shown ? '' : ' <span class="error" title="Its quote was not found in the PRD or design doc, nor its code in the files">not shown</span>'}</div><p>${esc(f.finding)}</p>${f.quote ? `<blockquote class="prd-quote">“${esc(f.quote)}”${f.quoted === false ? ' <span class="error">not found as quoted</span>' : ''}</blockquote>` : ''}${f.evidence.length ? `<ul class="sc-crit prd-ev">${f.evidence.map((e) => `<li class="${e.found ? 'met' : 'not_met'}"><span class="sc-mark">${e.found ? '✓' : '✗'}</span><code>${esc(e.file)}${e.line ? `:${e.line}` : ''}</code>${e.what ? ` <span class="hint">${esc(e.what)}</span>` : ''}${e.snippet ? `<pre class="sc-tail">${esc(e.snippet)}</pre>` : ''}</li>`).join('')}</ul>` : ''}${f.suggestion ? `<p class="hint"><b>To do:</b> ${esc(f.suggestion)}</p>` : ''}</li>`;
    const fundSection = fund.length
      ? `<h4>From first principles</h4><p class="hint">Beyond what the PRD lists: whether the requirements are sound, the design holds and the code is right at its edges. Requirements ones are for the PRD’s author; <b>Fix the gaps</b> takes the design and code ones that the code shows, high and medium.</p>${Object.entries(data.layers)
          .map(([k, label]) => {
            const list = fund.filter((f) => f.layer === k);
            return list.length ? `<h5>${esc(label)}</h5><ul class="prd-list">${list.map(fundHtml).join('')}</ul>` : '';
          })
          .join('')}`
      : show === 'fundamentals'
        ? '<p class="hint">Nothing found against first principles.</p>'
        : '';
    return `${acts}<h3>${esc(r.title)}</h3>${head}
      <p class="prd-counts">${esc(countsLine(res.counts, res.unchecked.length))}${res.fundamentals?.length ? ` · <button class="link" data-prd-show="fundamentals">${plural(res.fundamentals.length, 'first-principles finding')}${res.fundamentals.some((f) => f.severity === 'high') ? `, ${res.fundamentals.filter((f) => f.severity === 'high').length} high` : ''}</button>` : ''}</p>
      ${res.summary ? `<p>${esc(res.summary)}</p>` : ''}${since}
      <div class="chips prd-tabs" role="tablist">${SHOW.map(([k, label]) => `<button class="chip ${k === show ? 'active' : ''}" data-prd-show="${k}">${label}</button>`).join('')}</div>
      ${conflicts.length ? `<h4>Where the PRD contradicts itself</h4><ul class="prd-list">${conflicts.map((k) => `<li class="prd-item prd-differs-item"><div><span class="prd-mark">↯</span>${esc(k.what)}</div>${k.quotes.map((q, i) => `<blockquote class="prd-quote">“${esc(q)}”${k.found[i] ? '' : ' <span class="error">not found in the PRD as quoted</span>'}</blockquote>`).join('')}</li>`).join('')}</ul>` : ''}
      ${items.length ? `<h4>From the PRD</h4><ul class="prd-list">${items.map(itemHtml).join('')}</ul>` : !['unchecked', 'fundamentals'].includes(show) ? `<p class="hint">${show === 'differs' ? (conflicts.length ? 'The code does nothing otherwise than the PRD says.' : 'No inconsistencies: where the code does what the PRD asks, it does it as the PRD says.') : show === 'gaps' ? 'No gaps among the PRD’s own items.' : 'None.'}</p>` : ''}
      ${unchecked.length ? `<h4>PRD lines no item checks</h4><p class="hint">Lines of the PRD that state something and that no checklist item quotes. Read them: one may be a requirement the agent passed over.</p><ul class="prd-unchecked">${unchecked.map((l) => `<li>${l.heading ? `<span class="hint">${esc(l.heading)}:</span> ` : ''}${esc(l.text)}</li>`).join('')}</ul>` : show === 'unchecked' ? '<p class="hint">Every line of the PRD that states something is covered by an item.</p>' : ''}
      ${fundSection}
      ${implied.length ? `<h4>Usually expected, not in the PRD</h4><p class="hint">What work like this tends to need though the PRD doesn't say it: for you to decide whether it should have.</p><ul class="prd-list">${implied.map(itemHtml).join('')}</ul>` : ''}
      <p class="hint">The app checked every quote against the PRD and every piece of evidence against its file at that commit. An item the agent called met, or said differs, with no evidence found is <b>Not shown</b>; a contradiction in the PRD is listed only when both of its quotes are in the PRD. Whether the code found really does what the PRD means is the agent's reading: open the ones that matter.</p>`;
  }

  function draw() {
    if (!dialog.open) return;
    if (!data) {
      body.innerHTML = '<p class="hint">Loading…</p>';
      return;
    }
    const r = !['list', 'new'].includes(view) ? data.reviews.find((x) => x.id === view) : null;
    if (!['list', 'new'].includes(view) && !r) view = 'list';
    body.innerHTML = `
      <div class="issues-head">
        <h2>PRD review</h2>
        <span class="spacer"></span>
        ${view === 'new' ? '' : '<button class="small primary" data-prd-act="new">New review</button>'}
        <button class="small" data-prd-act="refresh" title="Look again">↻</button>
        ${expandButton(dialog)}
        <button class="small head-close" data-prd-act="close" title="Close (Esc)">Close</button>
      </div>
      ${data.running && view === 'list' ? `<p class="hunt-running">Checking now: <button class="link" data-prd-act="agent" data-agent="${esc(data.running.id)}">${esc(data.running.name)}</button>. The checklist comes in when it's done.</p>` : ''}
      ${view === 'new' ? formHtml() : r ? resultHtml(r) : listHtml()}`;
  }
  const render = draw;
  expandable(dialog, draw);

  async function act(what, el) {
    const id = el?.closest('[data-prd]')?.dataset.prd ?? (['list', 'new'].includes(view) ? null : view);
    try {
      if (what === 'close') return dialog.close();
      if (what === 'refresh') return load();
      if (what === 'new') return (view = 'new'), (draft = { prd: '', prdName: '', design: '' }), render();
      if (what === 'cancel' || what === 'back') return (view = 'list'), render();
      if (what === 'open') return (view = id), (shown = null), render();
      if (what === 'agent') return dialog.close(), openAgent(el.dataset.agent);
      if (what === 'link') {
        const form = body.querySelector('[data-prd-form]');
        const url = form.link.value.trim();
        if (!url) return form.link.focus();
        el.disabled = true;
        el.textContent = 'Reading…';
        try {
          const got = await api('POST', '/prd-reviews/link', { url });
          draft = { ...draft, prd: got.text, prdName: got.from };
          form.prd.value = got.text;
          form.querySelector('[data-prd-name]').textContent = `${got.viaIssue ? `${got.viaIssue}'s PRD page` : 'Read from'} ${got.from} · ${Math.round(got.text.length / 6)} words`;
          if (!form.title.value) form.title.value = got.title;
        } finally {
          el.disabled = false;
          el.textContent = 'Read it';
        }
        return;
      }
      if (what === 'run') {
        const r = await api('POST', `/prd-reviews/${id}/run`, {});
        toast?.(`${r.agent.name} is checking it. The checklist comes here when it's done.`, 5000);
        return load();
      }
      if (what === 'delete') {
        if (sure !== id) return (sure = id), render();
        sure = null;
        await api('DELETE', `/prd-reviews/${id}`);
        return load();
      }
      if (what === 'copy' || what === 'download') {
        const { markdown } = await api('GET', `/prd-reviews/${id}/markdown`);
        if (what === 'copy') return navigator.clipboard.writeText(markdown).then(() => toast?.('Copied', 2000), () => toast?.('Couldn’t copy', 3000));
        const r = data.reviews.find((x) => x.id === id);
        const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' })), download: `prd-review-${(r?.title ?? 'prd').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md` });
        link.click();
        return setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
      if (what === 'fix') {
        const r = await api('POST', `/prd-reviews/${id}/fix`, {});
        return toast?.(`${r.agent.name} is closing the gaps.`, 5000, { label: 'Open', run: () => (dialog.close(), openAgent(r.agent.id)) });
      }
    } catch (e) {
      toast?.(e.message, 6000);
    }
  }

  body.addEventListener('click', (e) => {
    const s = e.target.closest('[data-prd-show]');
    if (s) return (shown = s.dataset.prdShow), render();
    const b = e.target.closest('[data-prd-act]');
    if (b) act(b.dataset.prdAct, b);
  });

  /** A file's text: as it is for text, Markdown and HTML; read by the app for a PDF or Word file. */
  async function textOf(file) {
    if (/\.(md|markdown|txt|html?)$/i.test(file.name) || file.type.startsWith('text/')) return file.text();
    const res = await fetch(`/api/prd-reviews/text?name=${encodeURIComponent(file.name)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data.text;
  }

  /** Into the form: the PRD, or (`design`) the design doc. */
  async function readFile(file, { design = false } = {}) {
    if (!file) return;
    const form = body.querySelector('[data-prd-form]');
    const label = form?.querySelector(design ? '[data-prd-design-name]' : '[data-prd-name]');
    if (label) label.textContent = `Reading ${file.name}…`;
    let text;
    try {
      text = await textOf(file);
    } catch (err) {
      if (label) label.textContent = '';
      return toast?.(`${file.name}: ${err.message}`, 7000);
    }
    if (design) draft.design = text;
    else draft = { ...draft, prd: text, prdName: file.name };
    if (!form) return;
    if (label) label.textContent = `${file.name} · ${Math.round(text.length / 6)} words`;
    if (design) {
      form.design.value = text;
      form.querySelector('details').open = true;
      return;
    }
    form.prd.value = text;
    if (!form.title.value) form.title.value = text.match(/^#\s+(.+)$/m)?.[1] ?? file.name.replace(/\.[^.]+$/, '');
  }
  body.addEventListener('change', (e) => {
    if (e.target.name === 'file') readFile(e.target.files?.[0]);
    if (e.target.name === 'designFile') readFile(e.target.files?.[0], { design: true });
  });
  body.addEventListener('dragover', (e) => {
    if (body.querySelector('[data-prd-form]')) e.preventDefault();
  });
  body.addEventListener('drop', (e) => {
    if (!body.querySelector('[data-prd-form]') || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    // Dropped on the design doc's part: the design doc; anywhere else: the PRD.
    readFile(e.dataTransfer.files[0], { design: Boolean(e.target.closest('details')) });
  });
  body.addEventListener('input', (e) => {
    if (e.target.name === 'prd') draft.prd = e.target.value;
    if (e.target.name === 'design') draft.design = e.target.value;
  });
  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const r = await api('POST', '/prd-reviews', { project: fd.get('project'), ref: fd.get('ref'), hint: fd.get('hint'), maxUsd: Number(fd.get('maxUsd')), prd: fd.get('prd'), prdName: draft.prdName, design: fd.get('design') ?? '', title: fd.get('title') });
      toast?.(`${r.agent.name} is checking ${r.review.title}. The checklist comes here when it's done.`, 6000, { label: 'Watch', run: () => (dialog.close(), openAgent(r.agent.id)) });
      view = r.review.id;
      shown = null;
      draft = { prd: '', prdName: '', design: '' };
      load();
    } catch (err) {
      toast?.(err.message, 6000);
    }
  });

  async function open() {
    if (dialog.open) return dialog.close();
    dialog.showModal();
    render();
    projects = await api('GET', '/projects').catch(() => []);
    load();
  }

  let again = null;
  function changed() {
    clearTimeout(again);
    again = setTimeout(load, dialog.open ? 1500 : 20_000);
  }

  return { open, changed, load };
}
