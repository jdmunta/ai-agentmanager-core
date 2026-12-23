// Docs review (src/docreview.js): a document reviewed on its own (a PRD, a design doc or RFC, a spec,
// a runbook). The reviews, a form for a new one (pasted, attached, or read from a Google Docs or
// Drive link, a Confluence page or a Jira issue), and the result: the verdict, where the doc
// contradicts itself, the findings with their quote from the doc (checked by the app) and what to
// write instead, what it leaves out, questions for its author and what works. Copy or download it as
// Markdown, review again after changing the doc.

import { expandButton, expandable } from './expand.js';

const SHOW = [
  ['findings', 'Findings'],
  ['missing', 'Left out'],
  ['questions', 'Questions'],
  ['strengths', 'What works'],
];
const VERDICT_CLASS = { ready: 'rec-ok', revise: 'rec-warn', rethink: 'rec-bad' };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const ACCEPT = '.pdf,.docx,.doc,.rtf,.odt,.md,.markdown,.txt,.html,.htm,text/*';

export function initDocReview({ docShare, api, $, esc, ago, toast }) {
  const dialog = $('#docreview-dialog');
  const body = $('#docreview-body');
  let data = null;
  let view = 'list'; // 'list' | 'new' | a review id
  let shown = 'findings';
  let sure = null; // a review whose Delete was pressed once
  let draft = { text: '', name: '', from: '' }; // the doc of the form, kept while it is open
  let sharedRun = null; // the result whose PDF and Google Doc were asked about
  let again = null; // a review whose doc is being replaced before Review again

  async function load() {
    try {
      data = await api('GET', '/doc-reviews');
    } catch (e) {
      toast?.(e.message, 5000);
    }
    render();
  }

  const lastResult = (r) => r.runs.find((x) => x.result) ?? null;
  const countsLine = (c) => [c.high && `${c.high} high`, c.medium && `${c.medium} medium`, c.low && `${c.low} low`].filter(Boolean).join(' · ') || 'no findings';

  function listHtml() {
    if (!data.reviews.length) return '<p class="hint issues-empty">No docs reviews yet. <b>New review</b>: paste a doc, attach its file or give a Google Docs or Drive link, and get what would mislead its readers or stall the work, each with its quote from the doc and what to write instead.</p>';
    return `<div class="issues-scroll"><table class="issues today-table"><tbody>${data.reviews
      .map((r) => {
        const last = lastResult(r);
        const state = r.running ? '<span class="hint">reviewing now…</span>' : last ? `<span class="${VERDICT_CLASS[last.result.verdict]}">${esc(data.verdicts[last.result.verdict])}</span> <span class="hint">${esc(countsLine(last.result.counts))}</span>` : r.runs[0]?.error ? `<span class="error">${esc(r.runs[0].error)}</span>` : '<span class="hint">not reviewed</span>';
        return `<tr data-doc="${esc(r.id)}"><td><button class="link today-title" data-doc-act="open">${esc(r.title)}</button><div class="hint">${esc(data.kinds[last?.result.kind ?? r.kind] ?? '')} · ${plural(Math.round(r.chars / 6), 'word')}${last ? ` · reviewed ${ago(last.doneAt)}` : ''}</div><div>${state}</div></td>
          <td class="prd-acts">${r.running ? '' : `<button class="small" data-doc-act="run">${last ? 'Review again' : 'Review now'}</button>`} <button class="small ghost" data-doc-act="delete">${sure === r.id ? 'Delete it?' : 'Delete'}</button></td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  }

  function formHtml() {
    const r = again ? data.reviews.find((x) => x.id === again) : null;
    return `<form class="hunt-form alerts-body" data-doc-form>
      <h3>${r ? `Review again: ${esc(r.title)}` : 'New docs review'}</h3>
      ${r ? '<p class="hint">Give the doc as it is now: paste it, attach it or read the link again. Empty keeps the doc as it was reviewed.</p>' : '<p class="hint">The doc is reviewed on its own, before anyone builds or decides from it: against what a doc of its kind needs and from first principles (clear, complete, correct, consistent, measurable, feasible, in scope). Every finding quotes the doc and says what to write instead; the app checks every quote is really in the doc.</p>'}
      <label>The doc <span class="hint">(paste it, attach a file, or drop one here)</span>
        <textarea name="text" rows="10" ${r ? '' : 'required'} placeholder="# Checkout redesign&#10;&#10;## Problem&#10;…">${esc(draft.text)}</textarea></label>
      <div class="row"><input type="file" name="file" accept="${ACCEPT}" title="Attach the doc: PDF, Word, Markdown, text or HTML" /> <span class="hint" data-doc-name>${esc(draft.from || draft.name)}</span></div>
      <div class="row prd-link"><input name="link" placeholder="Or a link: Google Docs or Drive, a Confluence page, a Jira issue (ABC-123)" autocomplete="off" /> <button type="button" class="small" data-doc-act="link" title="A Google link is read through the Google Drive connector of your Claude account; Confluence and Jira from your Atlassian site, with the token in Settings → Jira">Read it</button></div>
      ${r ? '' : `<div class="row three">
        <label>Kind <select name="kind">${Object.entries(data.kinds).map(([k, label]) => `<option value="${esc(k)}">${esc(label)}</option>`).join('')}</select></label>
        <label>Its readers <span class="hint">(optional)</span><input name="audience" placeholder="the platform team, who will build it" autocomplete="off" /></label>
        <label>Name <span class="hint">(optional: its title)</span><input name="title" autocomplete="off" /></label>
      </div>
      <label>Look hardest at <span class="hint">(optional)</span><input name="focus" placeholder="the rollout and the success metrics" autocomplete="off" /></label>
      <div class="snippet-row lens-row"><span>Think it through</span>${Object.entries(data.lenses).map(([k, label]) => `<label class="check snippet-chip"><input type="checkbox" name="lens" value="${esc(k)}" /> ${esc(label)}</label>`).join('')}</div>`}
      <div class="dialog-actions"><button type="button" class="ghost" data-doc-act="cancel">Cancel</button><button type="submit" class="primary">Review it</button></div>
    </form>`;
  }

  const quoteHtml = (q, found) => `<blockquote class="prd-quote">“${esc(q)}”${found === false ? ' <span class="error" title="The app did not find this in the doc: read the finding with care">not found in the doc as quoted</span>' : ''}</blockquote>`;

  function resultHtml(r) {
    const last = lastResult(r);
    const run = r.runs[0];
    const head = `<p class="hint">${r.source?.from ? `<a href="${esc(r.source.from)}" target="_blank" rel="noopener">${esc(r.source.from)}</a> · ` : r.source?.name ? `${esc(r.source.name)} · ` : ''}${plural(Math.round(r.chars / 6), 'word')}${r.lenses?.length ? ` · ${r.lenses.map((k) => esc(data.lenses[k])).join(', ')}` : ''}${last ? ` · reviewed ${ago(last.doneAt)}` : ''}${r.running && last ? ' · <b>reviewing again now</b>' : ''}</p>`;
    const acts = `<div class="prd-bar"><button class="small" data-doc-act="back">← All reviews</button>${r.running ? '' : '<button class="small" data-doc-act="run">Review again</button><button class="small" data-doc-act="newer" title="Paste, attach or read the changed doc, then review it">Changed doc…</button>'}${last ? '<button class="small" data-doc-act="copy">Copy</button><button class="small" data-doc-act="download">Download .md</button>' : ''}${last ? docShare.html('review', r.id, { fresh: sharedRun !== last.doneAt }) : ''}</div>`;
    sharedRun = last?.doneAt;
    if (!last) return `${acts}<h3>${esc(r.title)}</h3>${head}<p class="hint">${r.running ? 'Reading the doc. The review comes here when it is done, in a minute or two.' : run?.error ? esc(run.error) : 'Not reviewed yet.'}</p>`;
    const res = last.result;
    const since = res.since;
    const sinceHtml = since && (since.fixed.length || since.added) ? `<p class="hint">Since the review before: ${[since.fixed.length && `${since.fixed.length} gone`, since.added && `${since.added} new`, since.kept && `${since.kept} still there`].filter(Boolean).join(', ')}.</p>` : '';
    const findings = res.findings.map((f) => `<li class="prd-item prd-sev-${f.severity}"><div><b>${esc(f.id)}</b> <span class="sc-badge">${esc(data.severities[f.severity])}</span> <span class="hint">${esc(data.areas[f.area] ?? '')}${f.lens ? ` · ${esc(data.lenses[f.lens])}` : ''}</span></div>${f.quote ? quoteHtml(f.quote, f.quoted) : ''}<p>${esc(f.issue)}</p>${f.suggestion ? `<p class="hint"><b>Write instead:</b> ${esc(f.suggestion)}</p>` : ''}</li>`).join('');
    const tab = {
      findings: findings ? `<ul class="prd-list">${findings}</ul>` : '<p class="hint">No findings: nothing in the doc would mislead its readers.</p>',
      missing: res.missing.length ? `<ul class="prd-list">${res.missing.map((m) => `<li class="prd-item prd-sev-${m.severity}"><div><b>${esc(m.what)}</b> <span class="sc-badge">${esc(data.severities[m.severity])}</span></div>${m.why ? `<p class="hint">${esc(m.why)}</p>` : ''}</li>`).join('')}</ul>` : '<p class="hint">Nothing a doc of its kind needs is left out.</p>',
      questions: res.questions.length ? `<ol>${res.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>` : '<p class="hint">No open questions.</p>',
      strengths: res.strengths.length ? `<ul>${res.strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : '<p class="hint">None named.</p>',
    }[shown];
    const count = { findings: res.findings.length, missing: res.missing.length, questions: res.questions.length, strengths: res.strengths.length };
    return `${acts}<h3>${esc(r.title)}</h3>${head}
      <p class="prd-counts"><span class="${VERDICT_CLASS[res.verdict]}">${esc(data.verdicts[res.verdict])}</span> · ${esc(data.kinds[res.kind] ?? res.kind)} · ${esc(countsLine(res.counts))}${res.counts.notFound ? ` · <span class="error">${res.counts.notFound} quote${res.counts.notFound === 1 ? '' : 's'} not found in the doc</span>` : ''}</p>
      ${res.summary ? `<p>${esc(res.summary)}</p>` : ''}${sinceHtml}
      ${res.contradictions.length ? `<h4>Where it contradicts itself</h4><ul class="prd-list">${res.contradictions.map((c) => `<li class="prd-item prd-differs-item"><div><span class="prd-mark">↯</span>${esc(c.what)}</div>${c.quotes.map((q) => quoteHtml(q, true)).join('')}</li>`).join('')}</ul>` : ''}
      <div class="chips prd-tabs" role="tablist">${SHOW.map(([k, label]) => `<button class="chip ${k === shown ? 'active' : ''}" data-doc-show="${k}">${label} ${count[k] ? `<span class="hint">${count[k]}</span>` : ''}</button>`).join('')}</div>
      ${tab}
      <p class="hint">The app checked every quote against the doc: a finding marked <b>not found</b> may pin on the doc what it doesn't say, and a contradiction is shown only when both statements are in it. Whether a finding is right is the reviewer's reading.</p>`;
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
        <h2>Docs review</h2>
        <span class="spacer"></span>
        ${view === 'new' ? '' : '<button class="small primary" data-doc-act="new">New review</button>'}
        <button class="small" data-doc-act="refresh" title="Look again">↻</button>
        ${expandButton(dialog)}
        <button class="small head-close" data-doc-act="close" title="Close (Esc)">Close</button>
      </div>
      ${view === 'new' ? formHtml() : r ? resultHtml(r) : listHtml()}`;
  }
  const render = draw;
  expandable(dialog, draw);

  function setDoc(text, { name = '', from = '', title = '' } = {}) {
    draft = { text, name, from };
    const form = body.querySelector('[data-doc-form]');
    if (!form) return;
    form.text.value = text;
    form.querySelector('[data-doc-name]').textContent = `${from ? `Read from ${from}` : name} · ${plural(Math.round(text.length / 6), 'word')}`;
    // The Changed doc form has no name field: the review keeps its own.
    const field = form.elements.namedItem('title');
    if (field && !field.value) field.value = title || text.match(/^#\s+(.+)$/m)?.[1] || name.replace(/\.[^.]+$/, '');
  }

  async function act(what, el) {
    const id = el?.closest('[data-doc]')?.dataset.doc ?? (['list', 'new'].includes(view) ? null : view);
    try {
      if (what === 'close') return dialog.close();
      if (what === 'refresh') return load();
      if (what === 'new') return (view = 'new'), (again = null), (draft = { text: '', name: '', from: '' }), render();
      if (what === 'newer') return (again = id), (view = 'new'), (draft = { text: '', name: '', from: '' }), render();
      if (what === 'cancel') return (view = again ?? 'list'), (again = null), render();
      if (what === 'back') return (view = 'list'), render();
      if (what === 'open') return (view = id), (shown = 'findings'), render();
      if (what === 'link') {
        const form = body.querySelector('[data-doc-form]');
        const url = form.link.value.trim();
        if (!url) return form.link.focus();
        el.disabled = true;
        el.textContent = 'Reading…';
        try {
          const got = await api('POST', '/doc-reviews/link', { url });
          setDoc(got.text, { from: got.from, title: got.title });
        } finally {
          el.disabled = false;
          el.textContent = 'Read it';
        }
        return;
      }
      if (what === 'run') {
        await api('POST', `/doc-reviews/${id}/run`, {});
        view = id;
        return load();
      }
      if (what === 'delete') {
        if (sure !== id) return (sure = id), render();
        sure = null;
        await api('DELETE', `/doc-reviews/${id}`);
        return load();
      }
      if (what === 'copy' || what === 'download') {
        const { markdown } = await api('GET', `/doc-reviews/${id}/markdown`);
        if (what === 'copy') return navigator.clipboard.writeText(markdown).then(() => toast?.('Copied', 2000), () => toast?.('Couldn’t copy', 3000));
        const r = data.reviews.find((x) => x.id === id);
        const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' })), download: `docs-review-${(r?.title ?? 'doc').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md` });
        link.click();
        return setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (e) {
      toast?.(e.message, 6000);
    }
  }

  body.addEventListener('click', (e) => {
    const s = e.target.closest('[data-doc-show]');
    if (s) return (shown = s.dataset.docShow), render();
    const b = e.target.closest('[data-doc-act]');
    if (b) act(b.dataset.docAct, b);
  });

  /** A file's text: as it is for text, Markdown and HTML; read by the app for a PDF or Word file. */
  async function fileText(file) {
    if (/\.(md|markdown|txt|html?)$/i.test(file.name) || file.type.startsWith('text/')) return file.text();
    const res = await fetch(`/api/doc-reviews/text?name=${encodeURIComponent(file.name)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' }, body: file });
    const got = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(got.error || `HTTP ${res.status}`);
    return got.text;
  }

  async function readFile(file) {
    if (!file) return;
    const label = body.querySelector('[data-doc-name]');
    if (label) label.textContent = `Reading ${file.name}…`;
    try {
      setDoc(await fileText(file), { name: file.name });
    } catch (err) {
      if (label) label.textContent = '';
      toast?.(`${file.name}: ${err.message}`, 7000);
    }
  }
  body.addEventListener('change', (e) => {
    if (e.target.name === 'file') readFile(e.target.files?.[0]);
  });
  body.addEventListener('dragover', (e) => {
    if (body.querySelector('[data-doc-form]')) e.preventDefault();
  });
  body.addEventListener('drop', (e) => {
    if (!body.querySelector('[data-doc-form]') || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    readFile(e.dataTransfer.files[0]);
  });
  body.addEventListener('input', (e) => {
    if (e.target.name === 'text') draft.text = e.target.value;
  });
  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const text = String(fd.get('text') ?? '');
    // Typed over what was read: no longer that file or link.
    const same = text.trim() === draft.text.trim() && (draft.name || draft.from);
    const doc = text.trim() ? { text, name: same ? draft.name : '', from: same ? draft.from : '' } : {};
    try {
      const r = again
        ? await api('POST', `/doc-reviews/${again}/run`, doc)
        : await api('POST', '/doc-reviews', { ...doc, kind: fd.get('kind'), audience: fd.get('audience'), focus: fd.get('focus'), title: fd.get('title'), lenses: fd.getAll('lens') });
      toast?.(`Reviewing ${r.title}. It comes here when it's done.`, 5000);
      view = r.id;
      again = null;
      shown = 'findings';
      draft = { text: '', name: '', from: '' };
      load();
    } catch (err) {
      toast?.(err.message, 6000);
    }
  });

  async function open() {
    if (dialog.open) return dialog.close();
    dialog.showModal();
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
