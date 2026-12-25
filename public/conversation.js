// The Conversation tab (src/conversation.js): the agent's session as messages instead of terminal
// text, over the terminal, which stays connected underneath. The reply box, the answers to what it
// waits on and the tabs work as they do there. Off until chosen; the choice is kept on this device.

const KEY = 'agentmgr.conversation';
const time = (s) => (s ? new Date(s).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '');
const day = (s) => (s ? new Date(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Steps in a row, in words: "Edited 2 files, ran 3 commands, read 5 files". */
export function stepsSummary(steps) {
  const of = (k) => steps.filter((s) => s.kind === k);
  const files = new Set(of('edit').map((s) => s.file ?? s.text)).size;
  const parts = [
    files ? `edited ${plural(files, 'file')}` : '',
    of('run').length ? `ran ${plural(of('run').length, 'command')}` : '',
    of('read').length ? `looked at ${plural(of('read').length, 'thing')}` : '',
    of('agent').length ? `used ${plural(of('agent').length, 'subagent')}` : '',
    of('other').length ? plural(of('other').length, 'other step') : '',
  ].filter(Boolean);
  const s = parts.join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

/** The items as what is shown: steps in a row folded into one block, a line where the day changes. */
export function blocksOf(items) {
  const out = [];
  let on = null;
  for (const i of items) {
    const d = day(i.at);
    if (d && d !== on) {
      out.push({ k: 'day', id: `day-${i.id}`, text: d });
      on = d;
    }
    const last = out.at(-1);
    if (i.k !== 'step') out.push(i);
    else if (last?.k === 'steps') last.steps.push(i);
    else out.push({ k: 'steps', id: `steps-${i.id}`, steps: [i] });
  }
  return out;
}

export function initConversation({ api, $, esc, md, toast, agentOf, shown, resume, stop, openTerminal }) {
  const pane = $('#convo');
  const list = $('#convo-list');
  const foot = $('#convo-foot');
  const latest = $('#convo-latest');
  let on = false;
  try {
    on = localStorage.getItem(KEY) === 'on';
  } catch {}
  let id = null; // whose conversation is drawn
  let older = []; // the earlier pages, joined
  let tail = []; // the newest page, read again as it grows
  let place = {}; // { from, seen, before }
  let sent = []; // just sent, not in the transcript yet: { text, at, had }
  let busy = false;
  let again = null;
  let pinned = true; // at the newest message, and kept there
  let turn = 0;
  const drawn = new Map(); // block id -> { html, el }

  // What an agent writes is not trusted with loading things: pictures become links, links open apart.
  const rich = (text) => {
    const t = document.createElement('template');
    t.innerHTML = md(text);
    for (const img of t.content.querySelectorAll('img, video, audio, iframe')) {
      const a = document.createElement('a');
      const src = img.getAttribute('src') ?? '';
      a.textContent = img.getAttribute('alt') || src || 'picture';
      if (/^https?:/i.test(src)) a.href = src;
      img.replaceWith(a);
    }
    for (const a of t.content.querySelectorAll('a[href]')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    return t.innerHTML;
  };
  const who = (label, i, copy = false) => `<div class="convo-who"><span>${esc(label)}</span>${i.at ? `<time>${esc(time(i.at))}</time>` : ''}${copy ? '<button type="button" class="convo-copy" data-convo-copy title="Copy this message">Copy</button>' : ''}</div>`;
  const step = (s) =>
    `<li class="${s.failed ? 'failed' : ''}">${s.detail && s.detail !== s.text || s.out ? `<details data-k="${esc(s.id)}"><summary>${esc(s.text)}${s.failed ? ' <b>failed</b>' : ''}</summary>${s.detail ? `<pre>${esc(s.detail)}</pre>` : ''}${s.out ? `<pre class="out">${esc(s.out)}</pre>` : ''}</details>` : `<span${s.file ? ` title="${esc(s.file)}"` : ''}>${esc(s.text)}</span>${s.failed ? ' <b>failed</b>' : ''}`}</li>`;
  function html(b, name) {
    if (b.k === 'day') return `<div class="convo-day">${esc(b.text)}</div>`;
    if (b.k === 'note') return `<div class="convo-day">${esc(b.text)}</div>`;
    if (b.k === 'steps') {
      const failed = b.steps.filter((s) => s.failed).length;
      return `<details class="convo-steps" data-k="all"><summary>${esc(stepsSummary(b.steps))}${failed ? ` <b>${failed} failed</b>` : ''}</summary><ul>${b.steps.map(step).join('')}</ul></details>`;
    }
    if (b.k === 'ask')
      return `<div class="convo-msg ask">${who(`${name} asked`, b)}${b.questions.map((q) => `<p>${esc(q.question)}</p>${q.options.length ? `<ul>${q.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}`).join('')}${b.answer ? `<p class="convo-answer">${esc(b.answer)}</p>` : ''}</div>`;
    if (b.k === 'plan') return `<div class="convo-msg plan">${who(`${name}'s plan${b.approved === true ? ', approved' : b.approved === false ? ', not approved' : ''}`, b, true)}<div class="md">${rich(b.text)}</div></div>`;
    if (b.k === 'agent') return `<div class="convo-msg agent">${who(name, b, true)}<div class="md">${rich(b.text)}</div></div>`;
    const pictures = b.images ? `<p class="convo-hint">${plural(b.images, 'picture')} attached</p>` : '';
    return `<div class="convo-msg ${b.k === 'app' ? 'app' : 'you'}${b.pending ? ' pending' : ''}">${who(b.pending ? 'You, just sent' : b.k === 'app' ? 'Agent Manager' : 'You', b)}<div class="convo-text">${esc(b.text)}</div>${pictures}</div>`;
  }

  /** Only what changed is drawn again: what is unfolded, selected or scrolled to stays. */
  function draw() {
    const a = agentOf(id);
    const name = $('.term-tab[data-kind="claude"]')?.textContent || 'Agent';
    // A message just sent is there now, or was typed into a menu and never will be.
    sent = sent.filter((s) => Date.now() - s.at < 120_000 && !tail.some((i) => i.k === 'you' && !s.had.has(i.id) && same(i.text, s.text)));
    const blocks = blocksOf([...older, ...tail]);
    for (const s of sent) blocks.push({ k: 'you', id: `sent-${s.at}`, text: s.text, pending: true });
    let at = list.firstElementChild;
    const keep = new Set();
    for (const b of blocks) {
      keep.add(b.id);
      const h = html(b, name);
      let d = drawn.get(b.id);
      if (!d) drawn.set(b.id, (d = { html: null, el: document.createElement('div') }));
      if (d.html !== h) {
        const open = new Set([...d.el.querySelectorAll('details[open]')].map((x) => x.dataset.k));
        d.el.innerHTML = h;
        d.html = h;
        d.el._block = b;
        for (const x of d.el.querySelectorAll('details')) if (open.has(x.dataset.k)) x.open = true;
      }
      if (d.el === at) at = at.nextElementSibling;
      else list.insertBefore(d.el, at);
    }
    for (const [k, d] of drawn) {
      if (keep.has(k)) continue;
      d.el.remove();
      drawn.delete(k);
    }
    $('#convo-earlier').hidden = !place.before;
    $('#convo-empty').hidden = blocks.length > 0 || !place.read;
    $('#convo-empty').textContent = a?.runtime?.running ? 'Nothing said yet.' : 'No conversation is kept for this agent.';
    footer(a);
    if (pinned) bottom();
  }
  const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const same = (x, y) => flat(x) === flat(y);

  /** What it is doing now, under the last message. */
  function footer(a) {
    if (!a) return;
    const rt = a.runtime ?? {};
    const last = [...tail].reverse().find((i) => i.k === 'step');
    const p = rt.attention;
    let h = '';
    if (!rt.running && a.status !== 'preparing') h = '<span>This session is closed.</span> <button type="button" class="small primary" data-convo="resume">Resume session</button>';
    else if (p && rt.prompt?.choices?.length) h = '<span>Waiting for your answer, below.</span>';
    else if (p) h = `<span>Waiting for you: ${esc(p)}</span> <button type="button" class="small" data-convo="terminal">Answer in the terminal</button>`;
    else if (rt.limited) h = `<span>${esc(rt.limited.text ?? 'Stopped at a usage limit')}</span>`;
    else if (rt.busy) h = `<span class="convo-working">Working${last && tail.at(-1) === last ? `: ${esc(last.text)}` : '…'}</span> <button type="button" class="small" data-convo="stop" title="Stop what it is doing (Escape)">Stop</button>`;
    else if (rt.waiting) h = `<span>${esc(typeof rt.waiting === 'string' ? rt.waiting : (rt.waiting.text ?? 'Waiting for you'))}</span>`;
    if (a.outbox) h += ` <span class="convo-hint">${plural(a.outbox, 'message')} from Agent Manager waiting to be sent</span>`;
    if (foot.dataset.html !== h) {
      foot.dataset.html = h;
      foot.innerHTML = h;
    }
    foot.hidden = !h;
  }

  const bottom = () => {
    pane.scrollTop = pane.scrollHeight;
    latest.hidden = true;
  };
  pane.addEventListener('scroll', () => {
    pinned = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 60;
    latest.hidden = pinned;
    if (pane.scrollTop < 200 && place.before && !busy) earlier();
  });
  // The keyboard came up, the box grew, the window changed: still at the newest message.
  new ResizeObserver(() => pinned && bottom()).observe(pane);
  latest.onclick = () => ((pinned = true), bottom());

  async function load() {
    const mine = id;
    const t = ++turn;
    try {
      const q = place.from ? `?from=${encodeURIComponent(place.from)}&seen=${encodeURIComponent(place.seen)}` : '';
      const r = await api('GET', `/agents/${mine}/conversation${q}`);
      if (mine !== id || t !== turn) return;
      if (!r.same) {
        if (r.reset || !place.from) {
          older = [];
          place = { before: r.before ?? null };
        }
        tail = r.items;
        Object.assign(place, { from: r.from, seen: r.seen, read: true });
      }
      draw();
      // A short page leaves nothing to scroll: the one before it too.
      if (place.before && pane.scrollHeight <= pane.clientHeight + 200) earlier();
    } catch (err) {
      if (mine !== id) return;
      foot.hidden = false;
      foot.dataset.html = '';
      foot.textContent = `Not read: ${err.message}`;
    } finally {
      if (mine === id) next();
    }
  }
  /** While it works, looked at every 2 seconds; else when the agent changes (agentChanged). */
  function next() {
    clearTimeout(again);
    if (!shown() || !on) return;
    if (agentOf(id)?.runtime?.busy || sent.length) again = setTimeout(() => (document.hidden ? next() : load()), 2000);
  }
  async function earlier() {
    if (busy || !place.before) return;
    busy = true;
    const mine = id;
    const was = place.before;
    try {
      const r = await api('GET', `/agents/${mine}/conversation?before=${encodeURIComponent(was)}`);
      if (mine !== id || place.before !== was) return;
      const height = pane.scrollHeight;
      const top = pane.scrollTop;
      older = [...r.items, ...older];
      place.before = r.before;
      draw();
      // What was in view stays in view.
      if (!pinned) pane.scrollTop = top + pane.scrollHeight - height;
    } catch (err) {
      if (mine === id) toast(`Not read: ${err.message}`, 5000);
    } finally {
      busy = false;
    }
    if (mine === id && place.before && pane.scrollHeight <= pane.clientHeight + 200) earlier();
  }
  $('#convo-earlier').onclick = earlier;

  pane.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-convo-copy]');
    if (copy) {
      const text = copy.closest('#convo-list > div')?._block?.text ?? '';
      try {
        await navigator.clipboard.writeText(text);
        toast('Message copied');
      } catch {
        toast('Could not copy', 4000);
      }
      return;
    }
    const act = e.target.closest('[data-convo]')?.dataset.convo;
    if (act === 'resume') resume(id);
    else if (act === 'stop') stop(id);
    else if (act === 'terminal') openTerminal();
  });

  return {
    on: () => on,
    /** Conversation or terminal; `keep`: remembered on this device. */
    set(v, { keep = true } = {}) {
      on = v;
      if (!keep) return;
      try {
        localStorage.setItem(KEY, v ? 'on' : 'off');
      } catch {}
    },
    /** Draw `agentId`'s conversation (nothing to do when it is already there). */
    show(agentId) {
      if (id === agentId) return footer(agentOf(id));
      clearTimeout(again);
      id = agentId;
      older = [];
      tail = [];
      place = {};
      sent = [];
      pinned = true;
      busy = false;
      drawn.clear();
      list.textContent = '';
      foot.hidden = true;
      $('#convo-earlier').hidden = true;
      $('#convo-empty').hidden = false;
      $('#convo-empty').textContent = 'Reading the conversation…';
      load();
    },
    hide() {
      clearTimeout(again);
      id = null;
    },
    /** Shown at once; the transcript's own copy replaces it. */
    sent(text) {
      const one = { text, at: Date.now(), had: new Set(tail.filter((i) => i.k === 'you').map((i) => i.id)) };
      sent.push(one);
      pinned = true;
      draw();
      next();
      return () => {
        sent = sent.filter((s) => s !== one);
        draw();
      };
    },
    agentChanged(a) {
      if (id !== a.id || !shown()) return;
      footer(a);
      clearTimeout(again);
      again = setTimeout(load, 600);
    },
  };
}
