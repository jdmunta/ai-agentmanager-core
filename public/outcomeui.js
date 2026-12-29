// Outcome proof and traceability on the page. Outcome (outcome.js on the daemon): the one number the
// work was for, its command and target, agreed here; read before it merges and some days after, and
// shown as achieved, not achieved or unclear. Traceability: the agent's work as one chain, from the
// request to the outcome, each point of what done means with the code, tests and checks behind it.

const VERDICT = { achieved: 'Achieved', not_achieved: 'Not achieved', unclear: 'Unclear' };
const OPS = ['<', '<=', '>', '>=', '='];
const MARK = { met: '✅', not_met: '❌', unverified: '❔', unscored: '⏳' };

/** "12 → 3 (−75%)". */
function changeLine(b, a) {
  if (a?.value === null || a?.value === undefined) return '';
  if (b?.value === null || b?.value === undefined) return String(a.value);
  const pct = b.value !== 0 ? Math.round(((a.value - b.value) / Math.abs(b.value)) * 100) : null;
  return `${b.value} → ${a.value}${pct === null ? '' : ` (${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%)`}`;
}

/** The row in the brief card: the outcome when there is one, else a way to set one. */
export function outcomeRow(a, esc) {
  const o = a.outcome;
  if (!o) return '';
  if (o.status === 'asked') return '<div class="plan-row out-row"><b>Outcome</b> <span class="tag">the agent proposes it</span> <button class="small" data-act="outcome-open">Open</button></div>';
  if (o.status !== 'agreed') return '';
  const tag = o.verdict
    ? `<span class="tag out-${o.verdict}">${VERDICT[o.verdict]}${o.after?.value !== null && o.after?.value !== undefined ? `: ${esc(changeLine(o.baseline, o.after))}` : ''}</span>`
    : `<span class="tag">${o.mergedAt ? `read again ${esc(new Date(Date.parse(o.mergedAt) + o.days * 86_400_000).toLocaleDateString())}` : 'read again once it merges'}</span>`;
  return `<div class="plan-row out-row"><b>Outcome</b> <span class="out-what">${esc(o.what)} ${esc(o.op)} ${esc(String(o.target))}</span> ${tag} <button class="small" data-act="outcome-open">Open</button></div>`;
}

export function initOutcome({ dialog, api, esc, toast, ago, agentOf, upsert }) {
  let st = null; // { id, view, edit, busy, error }

  function form(v) {
    const val = (k, d = '') => esc(String(v?.[k] ?? d));
    return `<form class="out-form" data-out-form>
      <label>What is measured <input name="what" maxlength="200" required placeholder="Checkout errors a day" value="${val('what')}"></label>
      <label>Command that prints the number <input name="command" maxlength="500" required spellcheck="false" placeholder="./scripts/errors-today.sh" value="${val('command')}">
        <span class="hint">Read-only, run from the repository root in a checkout of main; the last number it prints counts.</span></label>
      <div class="out-target"><label>Target <select name="op">${OPS.map((op) => `<option ${(v?.op ?? '<') === op ? 'selected' : ''}>${op}</option>`).join('')}</select></label>
        <input name="target" type="number" step="any" required aria-label="Target number" value="${val('target')}">
        <label>Read again <input name="days" type="number" min="1" max="90" value="${val('days', 7)}"> days after it merges</label></div>
    </form>`;
  }

  function reading(label, r) {
    if (!r) return `<tr><th>${label}</th><td colspan="2" class="hint">Not read yet</td></tr>`;
    return `<tr><th>${label}</th><td><b>${r.value === null ? 'no number' : esc(String(r.value))}</b></td><td class="hint" title="${esc(r.tail ?? '')}">${ago(r.at)}${r.code ? ` · exit ${r.code}` : ''}</td></tr>`;
  }

  function render() {
    if (!st) return;
    const v = st.view;
    const a = agentOf(st.id);
    dialog.querySelector('#out-title').textContent = `Outcome: ${a?.name ?? v?.name ?? ''}`;
    const body = dialog.querySelector('#out-body');
    const actions = dialog.querySelector('#out-actions');
    if (!v) {
      body.innerHTML = `<p class="hint">${st.error ? esc(st.error) : 'Loading…'}</p>`;
      actions.innerHTML = '<button type="button" class="small" data-out="close">Close</button>';
      return;
    }
    const lead = '<p class="hint">One number the work is for, read before it merges and again some days after, by the same command. The result is the number against your target; no model decides it.</p>';
    if (st.edit || v.status === 'none' || v.status === 'asked' || v.status === 'proposed') {
      const note = v.status === 'proposed' ? '<p>The agent proposed this. Change it if you like, then agree; the number is read now as the baseline.</p>' : v.status === 'asked' ? '<p class="hint">The agent proposes one in its spec while it works; or write your own.</p>' : '';
      body.innerHTML = `${lead}${note}${form(st.edit ?? v)}${st.error ? `<p class="error">${esc(st.error)}</p>` : ''}`;
      actions.innerHTML = `${v.status === 'agreed' ? '<button type="button" class="small ghost" data-out="cancel">Cancel</button>' : '<button type="button" class="small ghost" data-out="close">Close</button>'}
        <button type="button" class="small primary" data-out="agree" ${st.busy ? 'disabled' : ''}>${v.status === 'agreed' ? 'Save' : 'Agree and read the baseline'}</button>`;
      return;
    }
    const verdict = v.verdict ? `<p class="out-verdict out-${v.verdict}"><b>${VERDICT[v.verdict]}</b>${v.after?.value !== null && v.after?.value !== undefined ? `: ${esc(changeLine(v.baseline, v.after))} against ${esc(v.op)} ${esc(String(v.target))}` : ': the command gave no number'}</p>` : '';
    const when = v.after ? '' : v.dueAt ? `<p class="hint">Read again on ${esc(new Date(v.dueAt).toLocaleDateString())}, ${v.days} day${v.days === 1 ? '' : 's'} after it merged.</p>` : `<p class="hint">Read again ${v.days} day${v.days === 1 ? '' : 's'} after it merges.</p>`;
    body.innerHTML = `${lead}${verdict}
      <p><b>${esc(v.what)}</b> <span class="tag">${esc(v.op)} ${esc(String(v.target))}</span>${v.from === 'agent' ? ' <span class="hint">(the agent\'s, agreed)</span>' : ''}</p>
      <p><code>${esc(v.command)}</code></p>
      <table class="out-readings">${reading('Before', v.baseline)}${reading('After', v.after)}</table>
      ${v.measuring ? '<p class="hint">Reading now…</p>' : when}`;
    actions.innerHTML = `<button type="button" class="small ghost danger" data-out="remove">Stop measuring</button>
      <button type="button" class="small" data-out="edit">Change</button>
      <button type="button" class="small" data-out="measure" ${v.measuring || st.busy ? 'disabled' : ''} title="${v.mergedAt || v.after ? 'Read the number after it shipped now' : 'Read the baseline again now'}">${v.mergedAt || v.after ? 'Read it now' : 'Read the baseline again'}</button>
      <button type="button" class="small primary" data-out="close">Close</button>`;
  }

  async function load() {
    const id = st.id;
    try {
      const v = await api('GET', `/agents/${id}/outcome`);
      if (st?.id === id) Object.assign(st, { view: v, error: null });
    } catch (err) {
      if (st?.id === id) st.error = err.message;
    }
    render();
    // A reading in progress: look again shortly.
    if (st?.view?.measuring) setTimeout(() => st?.id === id && load(), 1500);
  }

  dialog.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-out]')?.dataset.out;
    if (!act || !st) return;
    const id = st.id;
    if (act === 'close') return dialog.close();
    if (act === 'edit') return (st.edit = { ...st.view }), render();
    if (act === 'cancel') return (st.edit = null), render();
    st.busy = true;
    render();
    try {
      if (act === 'agree') {
        const f = new FormData(dialog.querySelector('[data-out-form]'));
        st.edit = Object.fromEntries(f);
        await api('PUT', `/agents/${id}/outcome`, { what: f.get('what'), command: f.get('command'), op: f.get('op'), target: f.get('target'), days: Number(f.get('days')) || 7 });
        st.edit = null;
        toast('Agreed; reading the baseline');
      } else if (act === 'measure') {
        api('POST', `/agents/${id}/outcome/measure`).catch((err) => toast(err.message, 6000));
      } else if (act === 'remove') {
        await api('DELETE', `/agents/${id}/outcome`);
        toast('No longer measured');
      }
      st.error = null;
      const a = await api('GET', `/agents/${id}`).catch(() => null);
      if (a) upsert(a);
    } catch (err) {
      st.error = err.message;
    }
    if (st?.id !== id) return;
    st.busy = false;
    await load();
  });
  dialog.addEventListener('close', () => !dialog.open && (st = null));

  return {
    open(id) {
      st = { id, view: null, edit: null, busy: false, error: null };
      render();
      if (!dialog.open) dialog.showModal();
      return load();
    },
  };
}

/** The signed work record (src/signedrecord.js) as the last step: what `GET /agents/:id/signed` gives, `post` the comment being read before it is sent. */
export function signedStepHtml(s, { esc, md, post = false, busy = false }) {
  const btn = (act, label, cls = '') => `<button type="button" class="small ${cls}" data-trc="${act}"${busy ? ' disabled' : ''}>${label}</button>`;
  if (!s) return '<p class="hint">Loading…</p>';
  const r = s.latest;
  const intro = '<p class="hint">A record of who asked, which agent did the work, what it was allowed, what was checked and who decided, signed by this computer so others can check nobody changed it.</p>';
  if (!s.enabled && !r) return `${intro}<div class="trc-actions">${btn('signed-on', 'Sign a record for each pull request')}</div><p class="hint">Records stay on this computer until you put one on a pull request.</p>`;
  if (!r) return `${intro}<p>No record yet. ${s.canMake ? '' : 'One is made when the pull request is open.'}</p><div class="trc-actions">${s.canMake ? btn('signed-make', 'Make a record') : ''}${btn('signed-off', 'Turn off', 'ghost')}</div>`;
  const posted = s.posted?.url === r.url ? s.posted : null;
  const state = !r.good
    ? '<p class="trc-gap">This record was changed after it was signed.</p>'
    : r.behind
      ? '<p class="trc-gap">The pull request has newer code than this record.</p>'
      : '';
  if (post && r.comment)
    return `<p>This goes on <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url.replace(/^https:\/\/github\.com\//, ''))}</a>, where everyone who can see the pull request can read it, including your request and name:</p>
      <div class="trc-record">${md(r.markdown)}</div><p class="hint">The signed record is attached below it, with how to verify it.</p>
      <div class="trc-actions">${btn('signed-send', posted ? 'Replace the comment' : 'Post this comment', 'primary')}${btn('signed-back', 'Cancel', 'ghost')}</div>`;
  return `<p>Record ${r.number}: ${r.event === 'merged' ? 'the merge' : 'the pull request'}, commit <code>${esc(r.commit.slice(0, 10))}</code>, signed ${esc(new Date(r.at).toLocaleString())} with key <code>${esc(String(s.keyid).slice(0, 16))}</code>.${posted ? ` Record ${posted.number} is on the pull request.` : ''}</p>${state}
    ${r.good ? `<details class="trc-record"><summary>What it says</summary>${md(r.markdown)}</details>` : ''}
    <div class="trc-actions">${s.canPost && r.good && !r.behind && !(posted?.number === r.number) ? btn('signed-post', 'Put on the pull request…') : ''}${btn('signed-save', 'Save as a file')}${s.enabled && s.canMake ? btn('signed-make', 'Make a new record') : ''}${s.enabled ? btn('signed-off', 'Turn off', 'ghost') : btn('signed-on', 'Turn on')}</div>`;
}

/** The traceability viewer: the chain from the request to the outcome, and the signed record of it. */
export function initTraceability({ dialog, api, esc, toast, agentOf, openOutcome, md, download }) {
  let st = null;
  const files = (list, cls) => list.map((f) => `<code class="${cls}" title="${esc(f)}">${esc(f.split('/').pop())}</code>`).join(' ');

  function render() {
    if (!st) return;
    const c = st.chain;
    const a = agentOf(st.id);
    dialog.querySelector('#trc-title').textContent = `Traceability: ${a?.name ?? c?.name ?? ''}`;
    const body = dialog.querySelector('#trc-body');
    if (!c) {
      body.innerHTML = `<p class="hint">${st.error ? esc(st.error) : 'Loading…'}</p>`;
      return;
    }
    const iss = c.request.issue;
    const step = (n, title, inner, state = '') => `<li class="trc-step ${state}"><div class="trc-n">${n}</div><div class="trc-c"><h3>${title}</h3>${inner}</div></li>`;
    const rows = c.rows.length
      ? `<p class="hint">${c.source === 'agreed' ? 'Agreed with you' : "The scorecard's criteria (none were agreed)"}. ${esc(c.summary)}.</p><ul class="trc-points">${c.rows
          .map(
            (r) => `<li class="${r.gap ? 'gap' : ''}"><div><span title="${esc(r.status)}">${MARK[r.status] ?? ''}</span> <b>${esc(r.id)}</b> ${esc(r.text)}</div>
              ${r.evidence ? `<div class="hint">${esc(r.evidence)}</div>` : ''}
              ${r.code.length || r.tests.length ? `<div class="trc-files">${files(r.code, 'trc-code')} ${files(r.tests, 'trc-test')}</div>` : ''}
              ${r.proof.length ? `<div class="trc-proof">${r.proof.map((p) => `<span>${p.command ? `<code>${esc(p.command)}</code>` : `read: ${esc(p.title)}`}${p.rerun ? ` · ${p.rerun === 'same' ? 'same result again' : 'different result again'}` : ''}</span>`).join('')}</div>` : ''}
              ${r.gap ? `<div class="trc-gap">Gap: ${esc(r.gap)}</div>` : ''}</li>`,
          )
          .join('')}</ul>`
      : '<p class="hint">Nothing agreed as what done means, and no scorecard yet.</p>';
    const o = c.outcome;
    const outcome = !o
      ? '<p class="hint">Not measured. <button type="button" class="small" data-trc="outcome">Set an outcome</button></p>'
      : o.status === 'proposed'
        ? `<p>Proposed: ${esc(o.what)} ${esc(o.op)} ${esc(String(o.target))}. <button type="button" class="small" data-trc="outcome">Review</button></p>`
        : `<p>${esc(o.what)} <span class="tag">${esc(o.op)} ${esc(String(o.target))}</span> ${o.verdict ? `<b class="out-${o.verdict}">${VERDICT[o.verdict]}</b> ${esc(changeLine(o.baseline, o.after))}` : `<span class="hint">before: ${o.baseline?.value ?? '—'}; read again after it merges</span>`} <button type="button" class="small ghost" data-trc="outcome">Open</button></p>`;
    body.innerHTML = `<ol class="trc-chain">
      ${step(1, 'Request', `${iss ? `<p>${iss.url ? `<a href="${esc(iss.url)}" target="_blank" rel="noopener">${esc(iss.key)}</a>` : esc(iss.key)}${iss.title ? ` ${esc(iss.title)}` : ''}</p>` : ''}<p class="trc-intent">${esc(c.request.intent.slice(0, 400))}</p>`)}
      ${step(2, 'What done means', rows, c.rows.some((r) => r.gap) || !c.rows.length ? 'warn' : 'ok')}
      ${step(3, 'Changes', `<p>${c.changes.files} file${c.changes.files === 1 ? '' : 's'} changed, ${c.changes.tests} of them tests.</p>${c.changes.untraced.length ? `<p class="hint">No point names these:</p><div class="trc-files">${files(c.changes.untraced.slice(0, 30), 'trc-code')}${c.changes.untraced.length > 30 ? ` <span class="hint">and ${c.changes.untraced.length - 30} more</span>` : ''}</div>` : ''}`, c.changes.untraced.length ? 'warn' : '')}
      ${step(4, 'Pull request', c.prs.length ? `<ul>${c.prs.map((p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${p.number ? `#${p.number}` : 'PR'}</a> ${esc(p.title ?? '')} ${p.state ? `<span class="tag">${esc(String(p.state).toLowerCase())}</span>` : ''}</li>`).join('')}</ul>` : '<p class="hint">None yet.</p>', c.prs.some((p) => p.state === 'MERGED') ? 'ok' : '')}
      ${step(5, 'Outcome', outcome, o?.verdict === 'achieved' ? 'ok' : o?.verdict === 'not_achieved' ? 'bad' : '')}
      ${step(6, 'Signed record', signedStepHtml(st.signed, { esc, md, post: st.post, busy: st.busy }), !st.signed?.latest ? '' : !st.signed.latest.good ? 'bad' : st.signed.latest.behind ? 'warn' : 'ok')}
    </ol>
    ${c.gaps.length ? `<div class="trc-gaps"><b>Gaps</b><ul>${c.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>` : '<p class="trc-none">No gaps: every step is backed.</p>'}`;
  }

  async function load() {
    const id = st.id;
    try {
      const [c, signed] = await Promise.all([api('GET', `/agents/${id}/traceability`), api('GET', `/agents/${id}/signed`)]);
      if (st?.id === id) Object.assign(st, { chain: c, signed, error: null });
    } catch (err) {
      if (st?.id === id) st.error = err.message;
    }
    render();
  }

  // The signed record's buttons: what each asks of the daemon, and what is said when it is done.
  async function signedAct(act) {
    const cur = st;
    const { id } = cur;
    const r = cur.signed?.latest;
    if (act === 'signed-post' || act === 'signed-back') {
      cur.post = act === 'signed-post';
      return render();
    }
    if (cur.busy) return;
    cur.busy = true;
    render();
    try {
      let said;
      if (act === 'signed-on' || act === 'signed-off') {
        await api('PUT', '/signed', { enabled: act === 'signed-on' });
        if (act === 'signed-on' && cur.signed?.canMake) await api('POST', `/agents/${id}/signed`);
        said = act === 'signed-on' ? 'On: each pull request gets a signed record' : 'Off: no more records are made; the ones there stay';
      } else if (act === 'signed-make') {
        await api('POST', `/agents/${id}/signed`);
      } else if (act === 'signed-save') {
        download(new Blob([`${JSON.stringify(await api('GET', `/signed/${r.number}`))}\n`], { type: 'application/json' }), `signed-record-${r.number}.json`);
      } else if (act === 'signed-send') {
        const done = await api('POST', `/agents/${id}/signed/post`, { number: r.number });
        cur.post = false;
        said = done.edited ? 'The comment on the pull request was replaced' : 'The record is on the pull request';
      }
      if (said) toast(said);
      cur.signed = await api('GET', `/agents/${id}/signed`);
    } catch (err) {
      toast(err.message, 8000);
      await api('GET', `/agents/${id}/signed`).then((s) => (cur.signed = s), () => {});
    }
    cur.busy = false;
    if (st === cur) render();
  }

  dialog.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-trc]')?.dataset.trc;
    if (!act || !st) return;
    if (act === 'close') return dialog.close();
    if (act.startsWith('signed-')) return signedAct(act);
    if (act === 'outcome') {
      const id = st.id;
      dialog.close();
      return openOutcome(id);
    }
    if (act === 'copy') {
      try {
        const { markdown } = await api('GET', `/agents/${st.id}/traceability?format=md`);
        await navigator.clipboard.writeText(markdown);
        toast('Copied as Markdown');
      } catch (err) {
        toast(`Not copied: ${err.message}`, 6000);
      }
    }
  });
  dialog.addEventListener('close', () => !dialog.open && (st = null));

  return {
    open(id) {
      st = { id, chain: null, signed: null, post: false, busy: false, error: null };
      render();
      if (!dialog.open) dialog.showModal();
      return load();
    },
  };
}
