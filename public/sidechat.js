// Ask on the side (src/sidechat.js): a quick conversation about an agent with an AI buddy while the
// agent keeps working. When the talk changes what the agent should do, the buddy drafts a message;
// you read it, edit it, and Send to agent queues it for the session.
// Design discussion is the same panel in design mode: options to refine, then Settle on this writes
// the agent's DESIGN.md, and Build it starts the agent on it.

export function initSideChat({ api, $, esc, md, toast }) {
  const dialog = $('#side-dialog');
  const list = $('#side-thread');
  const form = $('#side-form');
  const hand = $('#side-handoff');
  let agentId = null;
  let opening = 0;
  let busy = false;
  let mode = 'ask';
  let thread = null;
  const PLACEHOLDER = {
    ask: 'Why did it pick this approach? Is there a simpler way? (Enter to ask)',
    design: 'What are we building, and what matters? Or reply to the options: rule one out, add a constraint, ask about a trade-off (Enter to send)',
  };
  const setMode = (m) => {
    mode = m;
    for (const b of dialog.querySelectorAll('[data-side-mode]')) b.classList.toggle('on', b.dataset.sideMode === m);
    $('#side-title').textContent = m === 'design' ? 'Design discussion' : 'Ask on the side';
    form.text.placeholder = PLACEHOLDER[m];
    form.ask.textContent = m === 'design' ? 'Send' : 'Ask';
    if (thread) draw(thread);
  };

  const draw = (t) => {
    thread = t;
    $('#side-agent').textContent = t.name;
    const proposed = t.turns.some((x) => x.design);
    $('#side-settle-open').hidden = !(mode === 'design' && proposed);
    const done = t.settled;
    $('#side-settled').hidden = !done;
    $('#side-settled').innerHTML = done ? `Settled on <b>${esc(done.name)}</b>: written to the agent's DESIGN.md (Design doc on the agent).${done.built ? ' The agent was told to build it.' : ' <button type="button" class="small" id="side-build">Build it</button>'}` : '';
    list.innerHTML = t.turns.length
      ? t.turns
          .map((x) =>
            x.role === 'you'
              ? `<div class="side-turn you"><div class="side-who">You</div><div>${esc(x.text)}</div></div>`
              : x.role === 'sent'
                ? `<div class="side-turn sent"><div class="side-who">Sent to ${esc(t.name)}</div><div>${esc(x.text)}</div></div>`
                : x.role === 'aikido'
                  ? aikidoTurn(x)
                : x.role === 'models'
                  ? modelsTurn(x)
                : x.role === 'settled'
                  ? `<div class="side-turn sent"><div class="side-who">Settled</div><div>${esc(x.text)}</div></div>`
                : `<div class="side-turn buddy"><div class="side-who">${x.design ? 'Design partner' : 'Buddy'}</div><div class="md">${md(x.text)}</div>${x.handoff ? '<div class="hint">This could change what the agent does: a message for it is ready below.</div>' : ''}</div>`,
          )
          .join('')
      : mode === 'design'
        ? '<p class="hint">Work out the design before code: say what should be built and what matters. You get two or three options with their trade-offs, risks and effort, and a recommendation; refine them until one is right, then Settle on this. Nothing is built until you say so.</p>'
        : '<p class="hint">Ask anything about what this agent is doing: why it chose an approach, what a change does, whether there is a simpler way. It keeps working meanwhile, and nothing you say here reaches it until you send it.</p>';
    list.scrollTop = list.scrollHeight;
    watch(t);
    $('#side-draft').disabled = busy || !t.turns.some((x) => x.role === 'you');
    $('#side-clear').hidden = !t.turns.length;
  };
  // An Aikido scan in the thread: running, its findings (worst first), or the sign-in it needs.
  const aikidoTurn = (x) => {
    const head = `<div class="side-who">Aikido scan${x.mode === 'wait' ? '' : ' · in the background'}</div>`;
    if (x.status === 'running') return `<div class="side-turn aikido">${head}<div>Scanning the changed files…</div></div>`;
    const links = (x.links ?? []).map((l) => `<a href="${esc(l)}" target="_blank" rel="noopener">${esc(l.replace(/^https:\/\//, '').slice(0, 60))}…</a>`).join('<br>');
    const list = (x.issues ?? [])
      .slice(0, 50)
      .map((f) => `<li><span class="sev sev-${esc(f.severity)}">${esc(f.severity)}</span> ${esc(f.title)}${f.file ? ` <code>${esc(f.file)}${f.line ? `:${esc(f.line)}` : ''}</code>` : ''}${f.remediation ? `<div class="hint">${esc(f.remediation.split('\n')[0])}</div>` : ''}</li>`)
      .join('');
    return `<div class="side-turn aikido ${esc(x.status)}">${head}<div>${esc(x.text ?? '')}</div>${links ? `<div>${links}</div>` : ''}${list ? `<ul class="side-findings">${list}</ul>` : ''}${x.handoff ? '<div class="hint">A message with these findings is ready below, to send to the agent.</div>' : ''}</div>`;
  };
  // A models scan: the models and their prices, and the suggestions, as a report; tasks from it.
  const modelsTurn = (x) => {
    const head = '<div class="side-who">Models scan</div>';
    if (x.status === 'running') return `<div class="side-turn models">${head}<div>Reading the code, then checking prices on the providers' pages… (a few minutes)</div></div>`;
    const changes = (x.advice ?? []).filter((a) => a.verdict !== 'keep').length;
    return `<div class="side-turn models ${esc(x.status)}">${head}<div>${esc(x.text ?? '')}</div>${x.report ? `<details class="side-report" open><summary>Report</summary><div class="md">${md(x.report)}</div><button type="button" class="small ghost" data-models-copy="${esc(x.id)}">Copy report</button></details>` : ''}${changes ? `<div class="side-row"><button type="button" class="small" data-models-tasks="${esc(x.id)}" title="One backlog task for each suggestion; each checks the cheaper option on real inputs before switching">Turn into backlog tasks</button></div><div class="hint">Or send the suggestions to the agent: the message is ready below.</div>` : ''}</div>`;
  };
  // While a scan runs in the background, the thread is read again every few seconds.
  let poll = null;
  const watch = (t) => {
    clearTimeout(poll);
    if (!t.turns.some((x) => (x.role === 'aikido' || x.role === 'models') && x.status === 'running')) return;
    const id = t.agent;
    poll = setTimeout(async () => {
      if (id !== agentId || !dialog.open) return;
      const next = await api('GET', `/agents/${id}/side`).catch(() => null);
      if (id !== agentId) return;
      if (!next) return watch(t); // not reached this time (a restart, a lost connection): tried again
      const was = t.turns.find((x) => (x.role === 'aikido' || x.role === 'models') && x.status === 'running');
      draw(next);
      const now = next.turns.find((x) => x.id === was?.id);
      if (now && now.status !== 'running' && now.handoff) offer(now.handoff);
      watch(next);
    }, 3000);
  };
  const offer = (text) => {
    hand.hidden = !text;
    form.handoff.value = text ?? '';
  };
  const setBusy = (on, what = '') => {
    busy = on;
    form.ask.disabled = on;
    $('#side-status').textContent = on ? what : '';
  };

  /** Opens the panel; `design`: in design mode, and `start` is sent as the first message (Discuss the design first). */
  async function open(a, { design = false, start = '' } = {}) {
    const mine = ++opening;
    try {
      const t = await api('GET', `/agents/${a.id}/side`);
      if (mine !== opening) return; // another one was opened meanwhile
      // Set together with showModal below: a "close" event can come long after the panel closed.
      agentId = a.id;
      offer(null);
      $('#side-settle').hidden = true;
      form.text.value = '';
      setBusy(false);
      thread = t;
      setMode(design ? 'design' : t.mode ?? 'ask');
      draw(t);
      // A message drafted at the end of the last talk, not sent yet, is offered again.
      const last = t.turns.at(-1);
      if (last?.role === 'buddy' && last.handoff) offer(last.handoff);
      if (!dialog.open) dialog.showModal();
      form.text.focus();
      if (start) {
        form.text.value = start;
        form.requestSubmit();
      }
    } catch (err) {
      toast(`Error: ${err.message}`, 5000);
    }
  }
  dialog.addEventListener('click', (e) => {
    const m = e.target.closest('[data-side-mode]');
    if (m) return setMode(m.dataset.sideMode);
    if (e.target.closest('#side-build')) buildIt();
    const scan = e.target.closest('[data-aikido]');
    if (scan) aikido(scan.dataset.aikido);
    const tasks = e.target.closest('[data-models-tasks]');
    if (tasks) modelsTasks(tasks);
    const copy = e.target.closest('[data-models-copy]');
    if (copy) {
      const turn = thread?.turns.find((x) => x.id === copy.dataset.modelsCopy);
      navigator.clipboard?.writeText(turn?.report ?? '').then(() => toast('Report copied as Markdown', 3000), () => toast('Could not copy', 4000));
    }
  });
  $('#side-models').onclick = async () => {
    try {
      draw(await api('POST', `/agents/${agentId}/models-scan`, {}));
      toast("Scanning the models this repository uses; prices are checked on the providers' pages", 5000);
    } catch (err) {
      toast(err.message, 7000);
    }
  };
  async function modelsTasks(b) {
    b.disabled = true;
    try {
      const r = await api('POST', `/agents/${agentId}/models-scan/tasks`, { turn: b.dataset.modelsTasks });
      draw(r);
      toast(`${r.added} task${r.added === 1 ? '' : 's'} added to the backlog`, 5000);
    } catch (err) {
      toast(err.message, 7000);
      b.disabled = false;
    }
  }
  // Opening the menu says which Aikido server the scan uses: the agent's own, if it has one.
  dialog.querySelector('.side-aikido').addEventListener('toggle', async (e) => {
    if (!e.target.open || !agentId) return;
    const note = dialog.querySelector('[data-aikido-note]');
    note.textContent = '';
    try {
      const r = await api('GET', `/agents/${agentId}/aikido`);
      note.textContent = r.server && !r.server.remote
        ? `Uses the agent's own Aikido server: ${r.server.name}, from ${r.server.source}.`
        : r.vaultKey
          ? "Uses Aikido's server with the AIKIDO_API_KEY from the vault."
          : "Uses Aikido's server; it asks you to sign in the first time (or keep AIKIDO_API_KEY in the vault).";
    } catch {}
  });
  async function aikido(how) {
    dialog.querySelector('.side-aikido').open = false;
    try {
      draw(await api('POST', `/agents/${agentId}/aikido`, { mode: how }));
      toast(how === 'foreground' ? 'The agent will run the Aikido scan in its session and fix what it finds' : 'Scanning the changed files with Aikido; the findings show here', 5000);
    } catch (err) {
      toast(err.message, 7000);
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = form.text.value.trim();
    if (!text || busy) return;
    const id = agentId;
    setBusy(true, mode === 'design' ? 'Thinking it through… (a minute or so)' : 'Thinking… (the agent keeps working)');
    // Shown at once; the thread from the daemon replaces it when the answer comes.
    list.insertAdjacentHTML('beforeend', `<div class="side-turn you pending"><div class="side-who">You</div><div>${esc(text)}</div></div>`);
    list.scrollTop = list.scrollHeight;
    form.text.value = '';
    try {
      const t = await api('POST', `/agents/${id}/side`, { text, mode });
      if (id !== agentId) return;
      draw(t);
      const last = t.turns.at(-1);
      offer(last?.handoff ?? (hand.hidden ? null : form.handoff.value));
    } catch (err) {
      if (id !== agentId) return;
      form.text.value = text;
      toast(err.message, 6000);
      draw(await api('GET', `/agents/${id}/side`).catch(() => ({ name: '', turns: [] })));
    } finally {
      if (id === agentId) setBusy(false);
    }
  });
  // Enter asks, Shift+Enter is a new line.
  form.text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  $('#side-draft').onclick = async () => {
    setBusy(true, 'Writing a message from this conversation…');
    try {
      const r = await api('POST', `/agents/${agentId}/side/draft`);
      if (!r.message) toast('Nothing here changes what the agent does', 4000);
      offer(r.message ?? '');
      if (r.message) form.handoff.focus();
    } catch (err) {
      toast(err.message, 6000);
    } finally {
      setBusy(false);
    }
  };
  $('#side-send').onclick = async () => {
    const text = form.handoff.value.trim();
    if (!text) return;
    try {
      draw(await api('POST', `/agents/${agentId}/side/send`, { text }));
      offer(null);
      toast('Sent: typed into its session when it is idle', 4000);
    } catch (err) {
      toast(err.message, 6000);
    }
  };
  $('#side-dismiss').onclick = () => offer(null);
  // Settle on this: pick the option (the last ones proposed), add a note, write the design, build it.
  $('#side-settle-open').onclick = () => {
    const last = [...(thread?.turns ?? [])].reverse().find((x) => x.design)?.design;
    const opts = last?.options ?? [];
    form.choice.innerHTML = [...opts.map((o, i) => `<option value="${esc(`${String.fromCharCode(65 + i)}. ${o.name}`)}">${esc(`${String.fromCharCode(65 + i)}. ${o.name}`)}</option>`), '<option value="">What the discussion settled on</option>'].join('');
    const rec = opts.findIndex((o) => last?.recommendation?.toLowerCase().includes(o.name.toLowerCase()));
    form.choice.selectedIndex = rec >= 0 ? rec : 0;
    form.note.value = '';
    $('#side-settle').hidden = false;
  };
  $('#side-settle-cancel').onclick = () => ($('#side-settle').hidden = true);
  $('#side-settle-go').onclick = async () => {
    const id = agentId;
    setBusy(true, 'Writing the design… (a minute or so)');
    $('#side-settle-go').disabled = true;
    try {
      const t = await api('POST', `/agents/${id}/side/settle`, { choice: form.choice.value, note: form.note.value, build: form.build.checked });
      if (id !== agentId) return;
      $('#side-settle').hidden = true;
      draw(t);
      toast(t.settled.built ? 'Design written; the agent is building it' : 'Design written to the agent\'s DESIGN.md', 5000);
    } catch (err) {
      toast(err.message, 7000);
    } finally {
      $('#side-settle-go').disabled = false;
      if (id === agentId) setBusy(false);
    }
  };
  async function buildIt() {
    try {
      draw(await api('POST', `/agents/${agentId}/side/build`));
      toast('The agent is building the settled design', 4000);
    } catch (err) {
      toast(err.message, 6000);
    }
  }
  $('#side-clear').onclick = async () => {
    if (!confirm('Clear this side conversation?')) return;
    draw(await api('DELETE', `/agents/${agentId}/side`));
    offer(null);
  };
  $('#side-chat-close').onclick = () => dialog.close(); // not #side-close: that is the split pane's ✕
  dialog.addEventListener('close', () => {
    if (dialog.open) return; // the event of an earlier close, after it was opened again
    agentId = null;
    clearTimeout(poll);
  });

  return { open };
}
