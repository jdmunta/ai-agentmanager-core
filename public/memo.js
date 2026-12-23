// Memo first on the page: the agent's one-page memo to edit and agree on, then its prototype to
// decide on (continue, change, stop). One dialog for both; a row in the brief card; two inbox cards.

const PARTS = [
  { key: 'what', title: 'What and why', rows: 3 },
  { key: 'who', title: 'Who it is for', hint: 'a real person or role', rows: 2 },
  { key: 'not', title: 'What it is not', hint: 'one per line; building one of these counts as not met', list: true, rows: 3 },
  { key: 'done', title: 'Done looks like', hint: 'one per line; the work is checked against these', list: true, rows: 3 },
  { key: 'proof', title: 'Smallest proof', hint: 'one per line; all the prototype has to show', list: true, rows: 3 },
  { key: 'features', title: 'Core features', hint: 'one per line, most important first', list: true, rows: 3 },
  { key: 'custom', title: 'Is custom code needed', rows: 2 },
];
const MEMO_LABEL = { writing: 'being written', review: 'waiting for you', changes: 'being revised', agreed: 'agreed' };
const PROTO_LABEL = { building: 'being built', review: 'waiting for your decision', continue: 'continued', stop: 'stopped' };
const CHOICE = { continue: 'Continue', change: 'Change', stop: 'Stop' };

/** "2 h left", "40 min left" or "time is up". */
export function timeLeft(p, t = Date.now()) {
  const min = Math.ceil((Date.parse(p.dueAt) - t) / 60_000);
  if (p.timeUpAt || !(min > 0)) return 'time is up';
  return min >= 2880 ? `${Math.floor(min / 1440)} days left` : min >= 120 ? `${Math.floor(min / 60)} h left` : `${min} min left`;
}

/** The prototype is the person's to look at: built, or out of time. */
const toDecide = (a) => a.prototype?.status === 'review' || (a.prototype?.status === 'building' && Boolean(a.prototype.timeUpAt));

export function memoNeeds(a) {
  if (a.memo?.status === 'review') return [{ a, kind: 'memo', key: `memo:${a.id}` }];
  return toDecide(a) ? [{ a, kind: 'prototype', key: `prototype:${a.id}` }] : [];
}

export function memoRow(a, esc) {
  const m = a.memo;
  if (!m) return '';
  const p = a.prototype;
  const proto = p && p.status !== 'memo' ? ` <b>Prototype</b> <span class="tag memo-${p.status}">${esc(PROTO_LABEL[p.status])}${p.status === 'building' ? `, ${esc(timeLeft(p))}` : ''}</span>` : '';
  const act = m.status === 'review' ? 'Review memo' : toDecide(a) ? 'See it and decide' : 'Open';
  return `<div class="plan-row memo-row"><b>Memo</b> <span class="tag memo-${m.status}">${MEMO_LABEL[m.status]}</span>${proto}
    <button class="small ${act === 'Open' ? '' : 'primary'}" data-act="memo-open">${act}</button></div>`;
}

const list = (lines, esc) => `<ul class="acc-need">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;

/** Its card in the inbox. */
export function memoNeedHtml({ a, kind }, { esc, ago }) {
  if (kind === 'memo') {
    const { memo } = a.memo;
    const ready = memo.what && memo.who && memo.done.length && (!a.prototype || memo.proof.length) && !memo.questions.length;
    return `<p class="need-title">${esc(memo.what.slice(0, 300) || 'Its memo')}</p>
      ${memo.who ? `<p><b>For</b> ${esc(memo.who.slice(0, 200))}</p>` : ''}
      ${memo.not.length ? `<p><b>It is not</b></p>${list(memo.not, esc)}` : ''}
      ${memo.questions.length ? `<p><b>It asks you</b></p>${list(memo.questions, esc)}` : ''}
      <p class="hint">Written ${ago(a.memo.updatedAt)}. The agent builds nothing until you agree.</p>
      <div class="need-actions"><button class="small primary" data-ib="memo-open">Review memo</button>${ready ? '<button class="small" data-ib="memo-agree">Agree as written</button>' : ''}</div>`;
  }
  const p = a.prototype;
  const r = p.status === 'review' ? p.report : null;
  return `<p class="need-title">${r ? 'Its prototype is ready to see' : 'The time for its prototype is up'}</p>
    ${r?.recommend ? `<p>The agent recommends: <b>${CHOICE[r.recommend]}</b>${r.why ? `. ${esc(r.why.slice(0, 300))}` : ''}</p>` : ''}
    <p class="hint">${r ? `Written ${ago(p.reportAt)}. ` : ''}No pull request is opened or merged by the app until you decide.</p>
    <div class="need-actions"><button class="small primary" data-ib="memo-open">See it and decide</button></div>`;
}

export function initMemo({ dialog, docShare, api, esc, md, toast, ago, agentOf, upsert }) {
  // v: what the server says; edit: the memo's fields are open; dirty: something is typed.
  let st = null;
  const $ = (s) => dialog.querySelector(s);
  const btn = (act, label, cls = '', title = '') => `<button type="button" class="small ${cls}" data-memo="${act}" ${st.busy ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>${label}</button>`;

  const fields = (memo) =>
    PARTS.filter((p) => p.key !== 'proof' || st.v.prototype || memo.proof.length)
      .map(
        (p) => `<label class="memo-part"><b>${p.title}</b>${p.hint ? ` <span class="hint">${p.hint}</span>` : ''}
        <textarea data-part="${p.key}" rows="${p.rows}">${esc(p.list ? memo[p.key].join('\n') : memo[p.key])}</textarea></label>`,
      )
      .join('');

  const shown = (memo) =>
    PARTS.filter((p) => memo[p.key].length)
      .map((p) => `<p class="memo-head"><b>${p.title}</b></p>${p.list ? list(memo[p.key], esc) : `<div class="memo-text">${md(memo[p.key])}</div>`}`)
      .join('');

  function prototypeHtml(p) {
    if (!p || p.status === 'memo') return '';
    const r = p.report;
    const a = agentOf(st.id);
    const part = (title, body) => (body ? `<p class="memo-head"><b>${title}</b></p><div class="memo-text">${md(body)}</div>` : '');
    const head =
      p.status === 'building'
        ? p.timeUpAt
          ? 'The time is up. A running agent was told to stop building and write down what it has. You can decide now, or give it more time.'
          : `Being built: only the smallest proof, ${esc(timeLeft(p))}. You can decide before it is finished.`
        : p.status === 'review'
          ? `Ready ${ago(p.reportAt)}. The agent builds nothing more until you decide.`
          : p.status === 'stop'
            ? 'You stopped here. Its branch and files are kept; you can still continue it or ask for a change.'
            : 'You continued it: the agent builds it properly.';
    return `<section class="memo-proto"><h3>Prototype${p.rounds > 1 ? `, round ${p.rounds}` : ''}</h3><p class="hint">${head}</p>
      ${a?.specDocs?.demo ? `<p><a href="/api/agents/${esc(st.id)}/demo" target="_blank" rel="noopener">Open its demo page ↗</a></p>` : ''}
      ${r ? part('What works', r.works) + part('Try it', r.tryIt) + part('Cut', r.cut) + part('Learned', r.learned) : ''}
      ${r?.recommend ? `<p><b>The agent recommends: ${CHOICE[r.recommend]}.</b> ${esc(r.why)}</p>` : ''}
      ${p.decision ? `<p class="hint">You decided ${ago(p.decision.at)}: ${CHOICE[p.decision.choice]}${p.decision.note ? `. ${esc(p.decision.note)}` : ''}</p>` : ''}</section>`;
  }

  function render() {
    if (!st) return;
    const { v } = st;
    $('#memo-title').textContent = `Memo: ${agentOf(st.id)?.name ?? v?.name ?? ''}`;
    if (!v) {
      $('#memo-body').innerHTML = `<p class="hint">${st.error ? esc(st.error) : 'Loading…'}</p>`;
      $('#memo-actions').innerHTML = btn('close', 'Close');
      return;
    }
    const waiting = v.wait;
    // To hand to others: what is saved, not what is being typed.
    const share = v.memo ? `<p class="memo-share"><span class="hint">Share it:</span> ${docShare.html('memo', st.id, { fresh: st.shared !== v })}</p>` : '';
    st.shared = v;
    if (st.edit && v.memo) {
      const q = v.memo.questions;
      $('#memo-body').innerHTML = `<p class="hint">${waiting ? 'The agent wrote this and builds nothing until you agree. Change what is not right.' : 'Change the memo. The agent is told, and its work is checked against the new one.'}</p>
        ${waiting && q.length ? `<div class="memo-asks"><b>It asks you</b>${list(q, esc)}<p class="hint">Put the answers in the parts below, or send it back with them.</p></div>` : ''}
        ${fields(v.memo)}
        ${share}${share && waiting ? '<p class="hint">A draft, as the agent wrote it: your edits are in it once you agree.</p>' : ''}
        ${waiting ? '<label class="memo-part"><b>Or send it back</b> <span class="hint">what the agent should change</span><textarea data-note rows="2"></textarea></label>' : ''}`;
      $('#memo-actions').innerHTML = `${waiting ? btn('skip', 'Skip', 'ghost', 'No memo and no prototype: the agent goes ahead with the task as asked') : ''}
        ${waiting ? btn('changes', 'Send back') : btn('cancel', 'Cancel')}
        ${btn('agree', waiting ? (v.prototype ? 'Agree and build the prototype' : 'Agree and start') : 'Agree on this', 'primary')}`;
      return;
    }
    if (waiting) {
      $('#memo-body').innerHTML = `<p class="hint">${v.status === 'changes' ? 'Sent back. The agent is revising its memo.' : 'The agent is writing its memo.'} It builds nothing until you agree; the memo appears here and in the inbox.</p>`;
      $('#memo-actions').innerHTML = `${btn('skip', 'Skip', 'ghost')} ${btn('close', 'Close')}`;
      return;
    }
    const p = v.prototype;
    const open = ['building', 'review', 'stop'].includes(p?.status);
    $('#memo-body').innerHTML = `${share}${prototypeHtml(p)}
      ${open ? '<label class="memo-part"><b>Your note</b> <span class="hint">needed for Change; the agent gets it</span><textarea data-note rows="2"></textarea></label>' : ''}
      ${v.memo ? `<details class="memo-agreed" ${p && p.status !== 'memo' ? '' : 'open'}><summary>The memo, agreed ${ago(v.agreedAt)}</summary>${shown(v.memo)}</details>` : '<p class="hint">This agent has no memo.</p>'}`;
    $('#memo-actions').innerHTML = `${v.memo ? btn('edit', 'Change the memo', 'ghost') : ''}
      ${p?.status === 'building' ? btn('extend', '1 more hour') : ''}
      ${open ? `${p.status === 'stop' ? '' : btn('stop', 'Stop', '', 'Go no further: its session is closed; the branch and files are kept')}${btn('change', 'Change', '', 'Another round, with your note')}${btn('continue', 'Continue', 'primary', 'Build it properly, to what done looks like')}` : btn('close', 'Close', 'primary')}`;
  }

  async function load() {
    const { id } = st;
    try {
      const v = await api('GET', `/agents/${id}/memo`);
      if (st?.id !== id || st.dirty) return;
      const note = $('[data-note]')?.value;
      Object.assign(st, { v, error: null, edit: v.wait ? v.status === 'review' : st.edit });
      render();
      if (note && $('[data-note]')) $('[data-note]').value = note;
    } catch (e) {
      if (st?.id !== id) return;
      st.error = e.message;
      render();
    }
  }

  const read = () => Object.fromEntries([...dialog.querySelectorAll('[data-part]')].map((el) => [el.dataset.part, PARTS.find((p) => p.key === el.dataset.part).list ? el.value.split('\n').map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean) : el.value.trim()]));

  /** A call, with the buttons off; what is typed stays when it fails. */
  async function run(url, body, ok, { close = false } = {}) {
    const { id } = st;
    st.busy = true;
    for (const b of dialog.querySelectorAll('[data-memo]')) b.disabled = true;
    try {
      const a = await api('POST', `/agents/${id}/${url}`, body);
      if (a?.id) upsert(a);
      toast(ok);
      if (st?.id !== id) return;
      Object.assign(st, { busy: false, dirty: false, edit: false });
      if (close) return dialog.close();
      dialog.querySelectorAll('[data-note]').forEach((el) => (el.value = ''));
      await load();
    } catch (e) {
      toast(`Error: ${e.message}`, 5000);
      if (st?.id !== id) return;
      st.busy = false;
      for (const b of dialog.querySelectorAll('[data-memo]')) b.disabled = false;
    }
  }

  dialog.addEventListener('input', () => st && (st.dirty = true));
  dialog.addEventListener('click', (e) => {
    const act = e.target.closest('[data-memo]')?.dataset.memo;
    if (!act || !st || st.busy) return;
    const el = $('[data-note]');
    const note = el?.value.trim() || undefined;
    const need = (what) => {
      toast(what, 4000);
      el?.focus();
    };
    if (act === 'close') return dialog.close();
    if (act === 'edit' || act === 'cancel') {
      Object.assign(st, { edit: act === 'edit', dirty: false });
      return render();
    }
    if (act === 'agree') return run('memo/agree', { memo: { ...read(), questions: [] } }, st.v.wait ? 'Agreed; the agent goes ahead' : 'Agreed; the work is checked against this', { close: st.v.wait });
    if (act === 'changes') return note ? run('memo/changes', { note }, 'Sent back; the agent revises its memo') : need('Say what should change');
    if (act === 'skip') return run('memo/skip', {}, 'No memo; the agent goes ahead with the task as asked', { close: true });
    if (act === 'extend') return run('prototype/extend', { time: '1h' }, 'One more hour');
    if (act === 'change' && !note) return need('Say what the next prototype should change');
    return run('prototype/decide', { choice: act, note }, { continue: 'Continued; the agent builds it properly', change: 'Another round; the agent has your note', stop: 'Stopped; its branch and files are kept' }[act], { close: true });
  });
  dialog.addEventListener('close', () => !dialog.open && (st = null));

  return {
    open(id) {
      st = { id, v: null, edit: false, dirty: false, busy: false, error: null };
      render();
      if (!dialog.open) dialog.showModal();
      return load();
    },
    /** The agent changed: shown, unless the person is typing. */
    agentChanged(a) {
      if (st?.id !== a.id || st.dirty || st.busy || st.edit === true && !st.v?.wait) return;
      const key = JSON.stringify([a.memo?.updatedAt, a.memo?.status, a.prototype, a.specDocs?.demo]);
      if (key !== st.key) {
        st.key = key;
        load();
      }
    },
  };
}
