// Adapt: what is new in working with AI agents, compared once a week with what is here, and at most
// three suggestions (src/adapt.js). The window: on or off, Check now, what waits for an answer, what is
// covered already, and what you answered. The same suggestions are cards in the inbox.
import { expandButton, expandable } from './expand.js';

const KIND = { use: 'Use it differently', change: 'Change Agent Manager' };
const SIZE = { small: 'Small change', medium: 'Medium change', large: 'Large change' };
const ANSWER = { yes: 'Yes', no: 'No', later: 'Later' };

/** One suggestion, for the window and the inbox card. `draft`: the note as typed so far. */
export function suggestionHtml(s, esc, { draft = '', key = `adapt:${s.id}` } = {}) {
  const change = s.kind === 'change';
  return `<p class="need-title">${esc(s.title)}</p>
    <p class="hint"><span class="tag">${KIND[s.kind]}</span>${change && s.size ? ` <span class="tag">${SIZE[s.size]}</span>` : ''}</p>
    <p class="adapt-why">${esc(s.why)}</p>
    <details class="adapt-how" data-adapt-how="${esc(s.id)}"><summary>${change ? 'What would change' : 'How'}</summary><p>${esc(s.how)}</p></details>
    <p class="hint">Because of: <a href="${esc(s.trend.url)}" target="_blank" rel="noopener noreferrer">${esc(s.trend.title)} ↗</a>${s.trend.date ? ` <span>${esc(s.trend.date)}</span>` : ''}</p>
    <input class="adapt-note" data-draft="${esc(key)}:note" value="${esc(draft)}" maxlength="1000" aria-label="A note with your answer" placeholder="${change ? 'Optional: what to do differently, or why not' : 'Optional: why, or why not'}">
    <div class="need-actions"><button type="button" class="small primary" data-ib="adapt-yes" data-adapt-id="${esc(s.id)}" title="${change ? 'Queues it in the backlog for an agent. Its pull request is merged only by you' : 'Marks it as taken up'}">${change ? 'Build it' : 'Got it'}</button><button type="button" class="small" data-ib="adapt-later" data-adapt-id="${esc(s.id)}" title="Asks again in a month">Later</button><button type="button" class="small" data-ib="adapt-no" data-adapt-id="${esc(s.id)}" title="Not suggested again; your reason is given to the next check">No</button></div>`;
}

export function initAdapt({ api, esc, ago, toast, onChange = () => {} }) {
  const dialog = Object.assign(document.createElement('dialog'), { id: 'adapt-dialog', className: 'issues-dialog adapt-dialog' });
  dialog.setAttribute('aria-label', 'Adapt');
  const body = document.createElement('div');
  body.id = 'adapt-body';
  dialog.append(body);
  document.body.append(dialog);
  let data = null;
  const drafts = new Map();
  const unfolded = new Set();

  async function load() {
    try {
      data = await api('GET', '/adapt');
    } catch {
      return;
    }
    onChange(data);
    if (dialog.open) render();
  }

  const day = (iso) => new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

  function render() {
    if (!data) return;
    const typing = document.activeElement?.matches?.('#adapt-body .adapt-note') ? [document.activeElement.dataset.draft, document.activeElement.selectionStart] : null;
    const d = data;
    const full = d.open.length >= 3;
    const status = d.checking
      ? 'Checking: a web search, then a comparison with the code. A few minutes.'
      : `${d.at ? `Checked ${ago(d.at)}: ${d.read} trend${d.read === 1 ? '' : 's'} read, ${d.found || 'nothing'} suggested.` : 'Not checked yet.'}${d.enabled && d.nextAt ? ` Next ${full ? 'once you answer one of these' : day(d.nextAt)}.` : ''}`;
    body.innerHTML = `<div class="issues-head"><h2>Adapt</h2><span class="spacer"></span>
        <button type="button" class="small" data-adapt="check" ${d.checking || full ? 'disabled' : ''} title="${full ? 'Answer one of the suggestions first' : 'Look now: two calls on your own Claude plan'}">${d.checking ? 'Checking…' : 'Check now'}</button>
        ${expandButton(dialog)}<button type="button" class="small head-close" data-adapt="close" title="Close (Esc)">Close</button></div>
      <p class="hint">Looks for what is new in working with AI agents, compares it with what Agent Manager already does, and suggests at most three things worth your time. Nothing is built or merged without your yes.</p>
      <label class="adapt-on"><input type="checkbox" data-adapt-on ${d.enabled ? 'checked' : ''}> <span>Check once a week <span class="hint">(two calls on your own Claude plan; the web search is given nothing about you or your projects)</span></span></label>
      <p class="hint">${esc(status)}</p>
      ${d.error ? `<p class="error">The last check failed: ${esc(d.error)}</p>` : ''}
      <div class="issues-scroll">
        ${d.open.map((s) => `<div class="need adapt-item" data-adapt-item="${esc(s.id)}">${suggestionHtml(s, esc, { draft: drafts.get(s.id) ?? '' })}</div>`).join('') || (d.at && !d.checking ? '<p class="hint issues-empty">Nothing waits for your answer.</p>' : '')}
        ${d.covered.length ? `<h3>Here already</h3><ul class="adapt-list">${d.covered.map((c) => `<li><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.title)} ↗</a> <span class="hint">${esc(c.by)}</span></li>`).join('')}</ul>` : ''}
        ${d.decided.length ? `<h3>Answered</h3><ul class="adapt-list">${d.decided.map((s) => `<li><span class="tag">${ANSWER[s.state] ?? ''}${s.state === 'later' ? `, ${esc(day(s.until))}` : ''}</span> ${esc(s.title)}${s.note ? ` <span class="hint">${esc(s.note)}</span>` : ''}</li>`).join('')}</ul>` : ''}
        ${d.project ? '' : '<p class="hint">Changes to Agent Manager itself are suggested only when its repository is one of your projects.</p>'}
      </div>`;
    for (const el of body.querySelectorAll('[data-adapt-how]')) el.open = unfolded.has(el.dataset.adaptHow);
    if (typing) {
      const el = body.querySelector(`[data-draft="${CSS.escape(typing[0])}"]`);
      el?.focus();
      el?.setSelectionRange(typing[1], typing[1]);
    }
  }

  /** The person's answer, from here or the inbox; resolves to whether it was taken. */
  async function answer(id, choice, note) {
    const s = data?.open.find((x) => x.id === id);
    try {
      data = await api('POST', `/adapt/${id}/answer`, { answer: choice, note: note || undefined });
    } catch (e) {
      toast(e.message, 6000);
      return false;
    }
    drafts.delete(id);
    toast(choice === 'later' ? 'Asked again in a month' : choice === 'no' ? "Won't be suggested again" : s?.kind === 'change' ? 'Queued in the backlog; you merge its pull request' : 'Noted');
    onChange(data);
    if (dialog.open) render();
    return true;
  }

  body.addEventListener('input', (e) => {
    const id = e.target.closest('[data-adapt-item]')?.dataset.adaptItem;
    if (id && e.target.matches('.adapt-note')) drafts.set(id, e.target.value);
  });
  body.addEventListener('toggle', (e) => {
    const id = e.target.dataset?.adaptHow;
    if (id) unfolded[e.target.open ? 'add' : 'delete'](id);
  }, true);
  body.addEventListener('change', async (e) => {
    if (e.target.dataset.adaptOn === undefined) return;
    try {
      data = await api('PUT', '/adapt', { enabled: e.target.checked });
    } catch (err) {
      toast(err.message, 6000);
    }
    render();
  });
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.adapt === 'close') return dialog.close();
    if (b.dataset.adapt === 'check') {
      try {
        data = await api('POST', '/adapt/check');
      } catch (err) {
        toast(err.message, 6000);
      }
      return render();
    }
    if (b.dataset.adaptId) {
      const item = b.closest('[data-adapt-item]');
      for (const x of item.querySelectorAll('button')) x.disabled = true;
      if (!(await answer(b.dataset.adaptId, b.dataset.ib.slice('adapt-'.length), drafts.get(b.dataset.adaptId)))) render();
    }
  });
  expandable(dialog, () => render());
  load();

  return {
    open() {
      if (!dialog.open) dialog.showModal();
      render();
      load();
    },
    changed: load,
    answer,
  };
}
