// Ask on the side (src/sidechat.js): a quick conversation about an agent with an AI buddy while the
// agent keeps working. When the talk changes what the agent should do, the buddy drafts a message;
// you read it, edit it, and Send to agent queues it for the session.

export function initSideChat({ api, $, esc, md, toast }) {
  const dialog = $('#side-dialog');
  const list = $('#side-thread');
  const form = $('#side-form');
  const hand = $('#side-handoff');
  let agentId = null;
  let busy = false;

  const draw = (t) => {
    $('#side-agent').textContent = t.name;
    list.innerHTML = t.turns.length
      ? t.turns
          .map((x) =>
            x.role === 'you'
              ? `<div class="side-turn you"><div class="side-who">You</div><div>${esc(x.text)}</div></div>`
              : x.role === 'sent'
                ? `<div class="side-turn sent"><div class="side-who">Sent to ${esc(t.name)}</div><div>${esc(x.text)}</div></div>`
                : `<div class="side-turn buddy"><div class="side-who">Buddy</div><div class="md">${md(x.text)}</div>${x.handoff ? '<div class="hint">This could change what the agent does: a message for it is ready below.</div>' : ''}</div>`,
          )
          .join('')
      : '<p class="hint">Ask anything about what this agent is doing: why it chose an approach, what a change does, whether there is a simpler way. It keeps working meanwhile, and nothing you say here reaches it until you send it.</p>';
    list.scrollTop = list.scrollHeight;
    $('#side-draft').disabled = busy || !t.turns.some((x) => x.role === 'you');
    $('#side-clear').hidden = !t.turns.length;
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

  async function open(a) {
    agentId = a.id;
    offer(null);
    form.text.value = '';
    setBusy(false);
    try {
      const t = await api('GET', `/agents/${a.id}/side`);
      draw(t);
      // A message drafted at the end of the last talk, not sent yet, is offered again.
      const last = t.turns.at(-1);
      if (last?.role === 'buddy' && last.handoff) offer(last.handoff);
      dialog.showModal();
      form.text.focus();
    } catch (err) {
      toast(`Error: ${err.message}`, 5000);
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = form.text.value.trim();
    if (!text || busy) return;
    const id = agentId;
    setBusy(true, 'Thinking… (the agent keeps working)');
    // Shown at once; the thread from the daemon replaces it when the answer comes.
    list.insertAdjacentHTML('beforeend', `<div class="side-turn you pending"><div class="side-who">You</div><div>${esc(text)}</div></div>`);
    list.scrollTop = list.scrollHeight;
    form.text.value = '';
    try {
      const t = await api('POST', `/agents/${id}/side`, { text });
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
  $('#side-clear').onclick = async () => {
    if (!confirm('Clear this side conversation?')) return;
    draw(await api('DELETE', `/agents/${agentId}/side`));
    offer(null);
  };
  $('#side-close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => (agentId = null));

  return { open };
}
