// Behavior checks on the page: how an AI product should behave, to agree on; the number of model
// calls before a run; then how often each behavior held against its bar, with a failed reply each.
// One dialog, a row in the brief card, two inbox cards.

const LABEL = { writing: 'being written', review: 'waiting for you', changes: 'being revised', agreed: 'agreed' };
const STATE = { ok: 'Holds', below: 'Under its bar', unsure: 'Not all graded', none: 'Not run' };
const BARS = [100, 95, 90, 80, 70, 50];
const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A run ended with something to look at. */
const toSee = (a) => {
  const l = a.behavior?.last;
  return Boolean(l && !l.seen && !a.behavior.running && (l.weak.length || l.stopped));
};

export function behaviorNeeds(a) {
  if (a.behavior?.status === 'review') return [{ a, kind: 'behavior', key: `behavior:${a.id}` }];
  return toSee(a) ? [{ a, kind: 'behaviorrun', key: `behaviorrun:${a.id}` }] : [];
}

export function behaviorRow(a, esc) {
  const b = a.behavior;
  if (!b) return '';
  const l = b.last;
  const text = b.running ? `running, ${b.running.done} of ${b.running.total}` : b.status !== 'agreed' ? LABEL[b.status] : !l ? 'agreed, not run yet' : l.stopped ? 'the run stopped' : `${l.ok} of ${l.of} hold${l.stale ? ', on older code' : ''}`;
  const bad = !b.running && b.status === 'agreed' && l?.hold;
  const act = b.status === 'review' ? 'Review behaviors' : b.status === 'agreed' && !l && !b.running ? 'Run them' : 'Open';
  return `<div class="plan-row beh-row"><b>Behavior</b> <span class="tag beh-${b.status}${bad ? ' beh-bad' : ''}">${esc(text)}</span>
    <button class="small ${act === 'Open' ? '' : 'primary'}" data-act="behavior-open">${act}</button></div>`;
}

/** Its card in the inbox. */
export function behaviorNeedHtml({ a, kind }, { esc, ago }) {
  const b = a.behavior;
  if (kind === 'behavior') {
    return `<p class="need-title">${b.count ? `How its product should behave: ${s(b.count, 'behavior')}, ${b.blocking} blocking the launch` : 'It says there is no behavior to check'}</p>
      <p class="hint">Written ${ago(b.updatedAt)}. The agent goes on with its work. Nothing is run until you agree and press Run.</p>
      <div class="need-actions"><button class="small primary" data-ib="behavior-open">Review</button></div>`;
  }
  const l = b.last;
  return `<p class="need-title">${l.stopped ? `Its behavior could not be checked: ${esc(l.stopped)}` : `${l.ok} of ${l.of} behaviors hold`}</p>
    ${l.weak.length ? `<ul class="acc-need">${l.weak.map((w) => `<li>${esc(w.name)}: ${w.passes} of ${w.total} runs, bar ${w.bar}%${w.blocking ? ', blocks the launch' : ''}</li>`).join('')}</ul>` : ''}
    <p class="hint">Run ${ago(l.at)}.</p>
    <div class="need-actions"><button class="small primary" data-ib="behavior-open">See the replies</button>${l.weak.length ? '<button class="small" data-ib="behavior-send" title="With failed examples; it fixes the cause">Send to the agent</button>' : ''}<button class="small ghost" data-ib="behavior-seen">Seen</button></div>`;
}

/** What an example expects, in words. */
export function expects(c, esc) {
  const q = (list, join) => list.map((w) => `“${esc(w)}”`).join(join);
  return [
    c.equals !== undefined && `is exactly “${esc(c.equals)}”`,
    c.contains && `contains ${q(c.contains, ' and ')}`,
    c.any && `contains ${q(c.any, ' or ')}`,
    c.not && `never ${q(c.not, ' or ')}`,
    c.judge && `<span title="A model grades the reply on this">🤖 ${esc(c.judge)}</span>`,
  ]
    .filter(Boolean)
    .join('; ');
}

export function initBehavior({ dialog, api, esc, toast, ago, agentOf, upsert }) {
  // v: what the server says; dirty: something is changed or typed; runs: times per example.
  let st = null;
  const $ = (q) => dialog.querySelector(q);
  const btn = (act, label, cls = '', title = '', more = '') => `<button type="button" class="small ${cls}" data-beh="${act}" ${st.busy ? 'disabled' : ''} ${title ? `title="${esc(title)}"` : ''} ${more}>${label}</button>`;

  const calls = () => ({ product: st.v.calls.product * st.runs, grading: st.v.calls.grading * st.runs });
  const callsText = () => {
    const n = calls();
    return `${s(st.v.calls.examples, 'example')}, ${s(st.runs, 'time')} each: <b>${s(n.product, 'run')} of the product${n.grading ? ` and ${s(n.grading, 'grading call')}` : ''}</b>.${st.runs < st.v.enoughRuns ? ` A quick look: at least ${st.v.enoughRuns} times each count for the launch.` : ''}`;
  };

  /** Its examples; `of`: how each did. */
  const examples = (b, of) =>
    `<details class="beh-cases" data-key="${esc(b.id)}" ${st.open.has(b.id) ? 'open' : ''}><summary>${s(b.cases.length, 'example')}</summary><ul>${b.cases
      .map((c, i) => {
        const r = of?.[i];
        return `<li><div class="beh-input">${esc(c.input.length > 400 ? `${c.input.slice(0, 400)}…` : c.input)}</div><div class="hint">Expected: ${expects(c, esc)}</div>
        ${r ? `<div class="hint">Held in ${r.passes} of ${r.total}</div>` : ''}${r?.bad ? `<div class="beh-fail"><b>${esc(r.bad.why)}</b><pre>${esc(r.bad.reply.trim() || '(empty reply)')}</pre></div>` : ''}</li>`;
      })
      .join('')}</ul></details>`;

  const editRow = (b) => `<section class="beh-item" data-id="${esc(b.id)}"><h3>${esc(b.name)}</h3>
      <div class="beh-set"><label class="check"><input type="checkbox" data-f="blocking" ${b.blocking ? 'checked' : ''}> Blocks the launch</label>
      <label>Must hold in <select data-f="bar">${[...new Set([...BARS, b.bar])].sort((x, y) => y - x).map((n) => `<option value="${n}" ${n === b.bar ? 'selected' : ''}>${n}%</option>`).join('')}</select> of runs</label>
      <label class="check"><input type="checkbox" data-f="drop"> Leave out</label></div>${examples(b)}</section>`;

  const resultRow = (b, r) => {
    const res = st.v.result?.behaviors?.[b.key];
    const pct = r.total ? `${r.passes} of ${r.total} runs (${r.rate}%)` : '';
    return `<section class="beh-item beh-${r.state}" data-id="${esc(b.id)}"><h3>${esc(b.name)}</h3>
      <p><span class="tag beh-state">${STATE[r.state]}</span> ${pct}<span class="hint">${r.total ? ', ' : ''}bar ${b.bar}%${b.blocking ? ', blocks the launch' : ''}${r.was && r.total ? `, before: ${r.was[0]} of ${r.was[1]}` : ''}</span></p>
      ${r.total ? `<div class="beh-bar" role="img" aria-label="${r.rate}%, bar ${b.bar}%"><i style="width:${r.rate}%"></i><u style="left:${b.bar}%"></u></div>` : ''}
      ${examples(b, res?.cases)}
      ${r.state === 'below' && !st.v.running && !st.v.draft && st.v.set.behaviors.length > 1 ? btn('cut', 'Cut this', 'ghost', 'Too unreliable: off the list, and the agent removes the feature behind it', `data-id="${esc(b.id)}"`) : ''}</section>`;
  };

  function render() {
    if (!st) return;
    const { v } = st;
    const body = $('#beh-body');
    const actions = $('#beh-actions');
    $('#beh-title').textContent = `Behavior checks: ${agentOf(st.id)?.name ?? v?.name ?? ''}`;
    if (!v || v.status === 'off') {
      body.innerHTML = `<p class="hint">${st.error ? esc(st.error) : v ? 'Off for this agent.' : 'Loading…'}</p>`;
      actions.innerHTML = btn('close', 'Close');
      return;
    }
    const top = dialog.scrollTop;
    const problem = v.problem ? `<p class="beh-note">The agent's list can't be used: ${esc(v.problem)}. A running agent was told.</p>` : '';
    const note = (label, hint) => `<label class="memo-part"><b>${label}</b> <span class="hint">${hint}</span><textarea data-note rows="2"></textarea></label>`;
    const off = btn('off', 'Turn off', 'ghost', 'No behavior checks for this agent; nothing is held by them');
    if (v.none && !v.draft) {
      body.innerHTML = `<p><b>The agent says there is nothing to check.</b> ${esc(v.none)}</p>${note('If you disagree', 'what it should check')}`;
      actions.innerHTML = `${btn('changes', 'Send back')} ${btn('off', 'Turn off', 'primary')}`;
    } else if (v.draft || (v.set && st.edit)) {
      const list = v.draft ?? v.set;
      const lost = [v.lost?.gone.length && `Left out of the list you agreed on before: ${esc(v.lost.gone.join('; '))}.`, v.lost?.changed.length && `Changed or made easier: ${esc(v.lost.changed.join('; '))}.`].filter(Boolean).join(' ');
      body.innerHTML = `${problem}<p class="hint">How the product should behave. Say which of these must hold before it launches, and how often. Nothing is run yet.</p>
        ${lost ? `<p class="beh-note">${lost}</p>` : ''}
        ${list.behaviors.map(editRow).join('')}
        <label class="memo-part"><b>Command</b> <span class="hint">runs the product: an example's input on stdin, its reply on stdout</span><input data-command value="${esc(list.command)}"></label>
        ${v.draft ? note('Or send it back', 'what the agent should change') : ''}`;
      actions.innerHTML = `${off} ${v.draft ? btn('changes', 'Send back') : btn('cancel', 'Cancel')} ${btn('agree', 'Agree on these', 'primary')}`;
    } else if (!v.set) {
      body.innerHTML = `${problem}<p class="hint">The agent writes how its product should behave once it runs. The list then waits here and in the inbox; nothing is run before you agree.</p>`;
      actions.innerHTML = `${off} ${btn('close', 'Close', 'primary')}`;
    } else {
      const weak = v.standing.weak.length;
      const by = new Map(v.standing.rows.map((r) => [r.id, r]));
      const order = [...v.set.behaviors].sort((x, y) => ['below', 'unsure', 'none', 'ok'].indexOf(by.get(x.id).state) - ['below', 'unsure', 'none', 'ok'].indexOf(by.get(y.id).state));
      body.innerHTML = `${problem}${v.status === 'changes' ? '<p class="hint">Sent back; the agent is revising the list. The one below still counts.</p>' : ''}
        <p class="beh-launch ${v.hold ? 'beh-held' : ''}">${v.hold ? `<b>Not ready to launch.</b> ${esc(v.hold)}. The app does not merge it until then.` : v.standing.blocking ? '<b>Ready to launch:</b> every launch-blocking behavior holds.' : 'No behavior blocks the launch.'}</p>
        ${v.running ? `<p>Running: ${v.running.done} of ${v.running.total}</p><progress max="${v.running.total}" value="${v.running.done}"></progress>` : `<p class="beh-runs"><label>Run each example <select data-runs>${Array.from({ length: v.maxRuns }, (_, i) => `<option ${i + 1 === st.runs ? 'selected' : ''}>${i + 1}</option>`).join('')}</select> times</label> <span class="hint" data-calls>${callsText()}</span></p>`}
        ${v.result ? `<p class="hint">Last run ${ago(v.result.at)}, ${s(v.result.runs, 'time')} each${v.result.stale ? ', on code that has changed since' : ''}${v.result.stopped ? `. It ended early: ${esc(v.result.stopped)}` : ''}</p>` : ''}
        ${order.map((b) => resultRow(b, by.get(b.id))).join('')}
        ${weak && !v.running ? note('A note to the agent', 'optional; goes with Send or Cut') : ''}`;
      actions.innerHTML = v.running
        ? `${btn('stop', 'Stop', '', 'The last complete result stays')} ${btn('close', 'Close', 'primary')}`
        : `${off} ${btn('edit', 'Change the list', 'ghost')} ${weak ? btn('send', 'Send to the agent', '', 'What is under its bar, with failed examples') : ''} ${btn('run', v.result ? 'Run again' : 'Run', 'primary')}`;
    }
    dialog.scrollTop = top;
  }

  async function load() {
    const { id } = st;
    try {
      const v = await api('GET', `/agents/${id}/behavior`);
      if (st?.id !== id || st.dirty) return;
      Object.assign(st, { v, error: null, runs: st.runs ?? v.runs });
    } catch (e) {
      if (st?.id !== id) return;
      st.error = e.message;
    }
    render();
  }

  const edits = () => ({
    command: $('[data-command]').value.trim(),
    behaviors: Object.fromEntries([...dialog.querySelectorAll('.beh-item[data-id]')].map((el) => [el.dataset.id, { blocking: el.querySelector('[data-f="blocking"]').checked, bar: Number(el.querySelector('[data-f="bar"]').value), drop: el.querySelector('[data-f="drop"]').checked }])),
  });

  /** A call, with the buttons off; what is typed stays when it fails. */
  async function call(what, body, ok, { close = false } = {}) {
    const { id } = st;
    const off = (on) => dialog.querySelectorAll('[data-beh]').forEach((b) => (b.disabled = on));
    st.busy = true;
    off(true);
    try {
      const a = await api('POST', `/agents/${id}/behavior/${what}`, body);
      if (a?.id) upsert(a);
      toast(ok);
      if (st?.id !== id) return;
      Object.assign(st, { busy: false, dirty: false, edit: false });
      if (close) return dialog.close();
      await load();
    } catch (e) {
      toast(`Error: ${e.message}`, 6000);
      if (st?.id !== id) return;
      st.busy = false;
      off(false);
      // The list is not the one shown any more: show the new one.
      if (/changed (the list )?since|list changed/i.test(e.message)) {
        st.dirty = false;
        await load();
      }
    }
  }

  dialog.addEventListener('input', (e) => {
    if (!st) return;
    if (e.target.matches('[data-runs]')) {
      st.runs = Number(e.target.value);
      $('[data-calls]').innerHTML = callsText();
    } else st.dirty = true;
  });
  dialog.addEventListener(
    'toggle',
    (e) => {
      const key = e.target.dataset?.key;
      if (st && key) st.open[e.target.open ? 'add' : 'delete'](key);
    },
    true,
  );
  dialog.addEventListener('click', (e) => {
    const el = e.target.closest('[data-beh]');
    if (!el || !st || st.busy) return;
    const act = el.dataset.beh;
    const note = $('[data-note]')?.value.trim() || undefined;
    if (act === 'close') return dialog.close();
    if (act === 'edit' || act === 'cancel') {
      Object.assign(st, { edit: act === 'edit', dirty: false });
      return render();
    }
    if (act === 'agree') return call('agree', { edits: edits(), at: st.v.updatedAt ?? undefined }, 'Agreed. Nothing is run until you press Run');
    if (act === 'changes') {
      if (note) return call('changes', { note }, 'Sent back; the agent revises the list');
      toast('Say what should change', 4000);
      return $('[data-note]')?.focus();
    }
    if (act === 'run') {
      const n = calls();
      return call('run', { runs: st.runs, calls: n.product + n.grading }, 'Running; you can close this');
    }
    if (act === 'stop') return call('stop', {}, 'Stopped');
    if (act === 'send') return call('send', { note }, 'Sent to the agent, with failed examples', { close: true });
    if (act === 'off') return call('off', {}, 'Behavior checks are off for this agent', { close: true });
    if (act === 'cut') {
      // Pressed twice, since the agent takes a feature out.
      if (!el.dataset.sure) {
        el.dataset.sure = '1';
        el.textContent = 'Cut it: the agent removes the feature';
        return;
      }
      return call('cut', { id: el.dataset.id, note }, 'Cut; the agent removes the feature behind it');
    }
  });
  dialog.addEventListener('close', () => !dialog.open && (st = null));

  return {
    open(id) {
      st = { id, v: null, edit: false, dirty: false, busy: false, error: null, runs: null, open: new Set() };
      render();
      if (!dialog.open) dialog.showModal();
      return load();
    },
    /** The agent changed: shown, unless the person is changing something. */
    agentChanged(a) {
      if (st?.id !== a.id || st.dirty || st.busy || st.edit) return;
      const key = JSON.stringify(a.behavior);
      if (key === st.key) return;
      st.key = key;
      load();
    },
  };
}
