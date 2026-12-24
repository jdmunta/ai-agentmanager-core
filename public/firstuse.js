// First use on the page: what an agent built, tried by another agent as someone who has never seen
// it. A row in the brief card, a card in the inbox, and one dialog with what happened: did they get
// the main thing done, where they got stuck, and what came out (src/firstuse.js).

const VERDICT = {
  works: ['ok', 'They could use it'],
  hard: ['hard', 'They got there, with trouble'],
  stuck: ['stuck', 'They got stuck'],
  needs: ['stuck', 'It needs something only you have'],
  none: ['ok', 'Nothing here for a person to use'],
  failed: ['hard', 'It could not be tried'],
};
const SHORT = { works: 'worked', hard: 'worked, with trouble', stuck: 'got stuck', needs: 'needs something from you', none: 'nothing to use', failed: 'could not be tried' };
const SEVERITY = { stuck: 'Got stuck', slow: 'Cost them time', confusing: 'Confusing' };
const MARK = { ok: '✓', hard: '~', stuck: '✗' };

/** One agent building one thing: what can be tried. */
const eligible = (a) => a.kind === 'task' && a.workdir && !a.team && !a.builds && !a.reviewing && !a.hunting && !a.fixing && !a.raceId && a.isolation !== 'container';

/** The same rule as src/firstuse.js toLookAt. */
export function firstUseNeeds(a) {
  const l = a.firstUse?.last;
  const see = l && !l.seen && !a.firstUse.running && !['works', 'none'].includes(l.verdict);
  return see ? [{ a, kind: 'firstuse', key: `firstuse:${a.id}` }] : [];
}

/** Shown once it is on for the agent or was tried, and offered when the agent says it is done. */
export function firstUseRow(a, esc) {
  const fu = a.firstUse;
  const used = fu && (fu.auto || fu.running || fu.last);
  if (!used && !(a.brief?.status === 'done' && eligible(a))) return '';
  const l = fu?.last;
  const text = fu?.running ? 'being tried now' : l ? `${SHORT[l.verdict]}${l.verdict === 'works' && l.problems.length ? `, ${l.problems.length} small remark${l.problems.length === 1 ? '' : 's'}` : ''}${l.stale ? ', on older code' : ''}` : fu?.auto ? 'when it is done' : 'not tried';
  const cls = !fu?.running && l ? VERDICT[l.verdict][0] : 'none';
  return `<div class="plan-row fu-row"><b>First use</b> <span class="tag fu-${cls}">${esc(text)}</span>
    <button class="small" data-act="firstuse-open" title="Another agent tries it from a clean copy, as someone who has never seen it">${used ? 'Open' : 'Try it as a new user'}</button></div>`;
}

/** Its card in the inbox. */
export function firstUseNeedHtml({ a }, { esc, ago }) {
  const l = a.firstUse.last;
  const top = l.problems.slice(0, 3);
  return `<p class="need-title">${esc(`Tried as a new user: ${VERDICT[l.verdict][1].replace(/^They/, 'they')}`)}</p>
    ${l.summary ? `<p>${esc(l.summary.length > 300 ? `${l.summary.slice(0, 300)}…` : l.summary)}</p>` : ''}
    ${top.length ? `<ul class="acc-need">${top.map((p) => `<li>${esc(p.title)}</li>`).join('')}${l.problems.length > top.length ? `<li>and ${l.problems.length - top.length} more</li>` : ''}</ul>` : ''}
    <p class="hint">Tried ${ago(l.at)}${l.stale ? ', on code that has changed since' : ''}.</p>
    <div class="need-actions"><button class="small primary" data-ib="firstuse-open">See what happened</button>${l.problems.length || l.needs.length ? '<button class="small" data-ib="firstuse-send" title="What stood in the way; it fixes the cause">Send to the agent</button>' : ''}<button class="small ghost" data-ib="firstuse-seen">Seen</button></div>`;
}

export function initFirstUse({ dialog, api, esc, toast, ago, agentOf, upsert, openAgent }) {
  let st = null; // { id, v, busy, error, key }
  const $ = (q) => dialog.querySelector(q);
  const btn = (act, label, cls = '', title = '') => `<button type="button" class="small ${cls}" data-fu="${act}" ${st.busy ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''}>${label}</button>`;
  const field = (p, k, label, pre) => (p[k] ? `<div class="fu-field"><span class="hint">${label}</span>${pre ? `<pre>${esc(p[k])}</pre>` : `<span>${esc(p[k])}</span>`}</div>` : '');

  const problem = (p) => `<section class="beh-item"><h3>${esc(p.title)}</h3>
    <p><span class="tag fu-${p.severity === 'stuck' ? 'stuck' : p.severity === 'slow' ? 'hard' : 'none'}">${SEVERITY[p.severity]}</span> <span class="hint">${esc(p.where ?? '')}</span></p>
    ${field(p, 'tried', 'Tried', true)}${field(p, 'got', 'Got', true)}${field(p, 'expected', 'Expected')}${field(p, 'fix', 'Their idea')}</section>`;

  const result = (l) => `<p class="beh-launch fu-says fu-says-${VERDICT[l.verdict][0]}"><b>${VERDICT[l.verdict][1]}.</b> ${esc(l.summary)}</p>
    <p class="hint">Tried ${ago(l.at)}${l.stale ? ', on code that has changed since' : ''}${l.task ? `. They set out to: ${esc(l.task)}` : ''}${l.accepted ? '. You said it is fine as it is' : l.sentAt ? '. Sent to the agent' : ''}</p>
    ${l.needs.length ? `<p><b>Needs:</b> ${esc(l.needs.join('; '))}</p>` : ''}
    ${l.problems.map(problem).join('')}
    ${l.steps.length ? `<details class="beh-cases"><summary>What they did (${l.steps.length} step${l.steps.length === 1 ? '' : 's'})</summary><ul>${l.steps.map((s) => `<li><span class="fu-mark fu-${s.result}" aria-label="${s.result === 'ok' ? 'worked' : s.result === 'hard' ? 'with trouble' : 'did not work'}">${MARK[s.result]}</span> ${esc(s.did)}${s.note ? `<div class="hint">${esc(s.note)}</div>` : ''}</li>`).join('')}</ul></details>` : ''}
    ${l.evidence ? `<details class="beh-cases" ${l.verdict === 'works' ? 'open' : ''}><summary>What came out</summary><div class="beh-fail"><pre>${esc(l.evidence)}</pre></div></details>` : ''}`;

  function render() {
    if (!st) return;
    const { v } = st;
    $('#fu-title').textContent = `First use: ${agentOf(st.id)?.name ?? v?.name ?? ''}`;
    const body = $('#fu-body');
    const actions = $('#fu-actions');
    if (!v) {
      body.innerHTML = `<p class="hint">${st.error ? esc(st.error) : 'Loading…'}</p>`;
      actions.innerHTML = btn('close', 'Close');
      return;
    }
    // What is typed and opened stays when it is drawn again.
    const kept = { task: $('[data-task]')?.value ?? '', note: $('[data-note]')?.value ?? '', open: [...body.querySelectorAll('details')].map((d) => d.open), top: dialog.scrollTop, at: st.shown };
    const l = v.last;
    const fixable = l && (l.problems.length || l.needs.length);
    body.innerHTML = `${l ? result(l) : `<p>Another agent tries what this one built, as someone who has never seen it: from a clean copy, with only what the product tells its users. It installs it, runs it, does the main thing it is for, and says where it got stuck.</p>`}
      ${v.running ? `<p class="beh-note"><b>Being tried now</b> by ${esc(v.running.name)}, since ${ago(v.running.at)}${v.running.task ? `, to: ${esc(v.running.task)}` : ''}. What it asks for permission to do waits in your inbox.</p>`
        : !v.can ? '<p class="beh-note">It can\'t be tried here: it has no folder yet, or it is built in a container and trying it would run it on this computer.</p>'
        : `${fixable ? '<label class="memo-part"><b>A note to the agent</b> <span class="hint">optional; goes with Send to the agent</span><textarea data-note rows="2"></textarea></label>' : ''}
        <label class="memo-part"><b>What to get done with it</b> <span class="hint">optional; without it, the main thing it is for</span><textarea data-task rows="1" maxlength="500"></textarea></label>`}
      <label class="fu-auto"><input type="checkbox" data-auto ${v.auto ? 'checked' : ''}><span>Try it by itself when the agent says it is done <span class="hint">(at most ${v.maxAuto} times)</span></span></label>
      <p class="hint">It runs on this computer in a session you can watch, with the agent's permission mode and a limit of $${v.maxUsd} each time.${v.hold ? ` The app does not merge this by itself: ${esc(v.hold[0].toLowerCase() + v.hold.slice(1))}. You still can.` : ''}</p>`;
    if ($('[data-task]')) $('[data-task]').value = kept.task;
    if ($('[data-note]')) $('[data-note]').value = kept.note;
    if (kept.at === (l?.at ?? null)) body.querySelectorAll('details').forEach((d, i) => kept.open[i] !== undefined && (d.open = kept.open[i]));
    st.shown = l?.at ?? null;
    const held = l && v.hold && !v.running && !l.stale && ['stuck', 'needs', 'failed'].includes(l.verdict);
    actions.innerHTML = v.running
      ? `${btn('stop', 'Stop')} ${btn('watch', 'Watch it')} ${btn('close', 'Close', 'primary')}`
      : `${v.tester ? btn('watch', 'Their session', 'ghost', 'The terminal of the one who tried it') : ''} ${held ? btn('accept', 'Fine as it is', 'ghost', 'Nothing is held by it any more') : ''} ${v.can ? btn('run', l ? 'Try again' : 'Try it', fixable ? '' : 'primary') : ''} ${fixable ? btn('send', 'Send to the agent', 'primary', 'What stood in the way; it fixes the cause') : ''}`;
    dialog.scrollTop = kept.top;
  }

  async function load() {
    const { id } = st;
    try {
      const v = await api('GET', `/agents/${id}/firstuse`);
      if (st?.id !== id) return;
      Object.assign(st, { v, error: null });
    } catch (e) {
      if (st?.id !== id) return;
      st.error = e.message;
    }
    render();
  }

  async function call(what, body, ok, { close = false } = {}) {
    const { id } = st;
    const off = (on) => dialog.querySelectorAll('[data-fu], [data-auto]').forEach((b) => (b.disabled = on));
    st.busy = true;
    off(true);
    try {
      const a = await api('POST', `/agents/${id}/firstuse/${what}`, body);
      if (a?.id) upsert(a);
      toast(ok);
      if (st?.id !== id) return;
      st.busy = false;
      if (close) return dialog.close();
      await load();
    } catch (e) {
      toast(`Error: ${e.message}`, 6000);
      if (st?.id !== id) return;
      st.busy = false;
      off(false);
      if (what === 'auto') $('[data-auto]').checked = !body.on;
    }
  }

  dialog.addEventListener('change', (e) => {
    if (st && !st.busy && e.target.matches('[data-auto]')) call('auto', { on: e.target.checked }, e.target.checked ? 'It is tried when the agent says it is done' : 'Only when you ask');
  });
  dialog.addEventListener('click', (e) => {
    const act = e.target.closest('[data-fu]')?.dataset.fu;
    if (!act || !st || st.busy) return;
    if (act === 'close') return dialog.close();
    if (act === 'watch') {
      const id = st.v.running?.testerId ?? st.v.tester;
      dialog.close();
      return openAgent(id);
    }
    if (act === 'run') return call('run', { task: $('[data-task]')?.value.trim() || undefined }, 'Being tried; you can close this');
    if (act === 'stop') return call('stop', {}, 'Stopped');
    if (act === 'accept') return call('seen', { accept: true }, 'Fine as it is; nothing is held by it');
    if (act === 'send') return call('send', { note: $('[data-note]')?.value.trim() || undefined }, 'Sent to the agent', { close: true });
  });
  dialog.addEventListener('close', () => !dialog.open && (st = null));

  return {
    open(id) {
      st = { id, v: null, busy: false, error: null, key: JSON.stringify(agentOf(id)?.firstUse), shown: undefined };
      $('#fu-body').innerHTML = '';
      render();
      if (!dialog.open) dialog.showModal();
      return load();
    },
    agentChanged(a) {
      if (st?.id !== a.id || st.busy) return;
      const key = JSON.stringify(a.firstUse);
      if (key === st.key) return;
      st.key = key;
      load();
    },
  };
}
