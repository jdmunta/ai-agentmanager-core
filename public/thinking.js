// Time for thinking (src/systemdesign.js, src/drift.js, src/focus.js):
//   - System design: each project's design, written by you; Critique from a sparring partner; the
//     work a change asks for, proposed, to add to the backlog in one go; earlier versions.
//   - Focus: a block of time when only what needs your judgement reaches you.
//   - Judgement and chores: what needs you, split in two.

export const JUDGEMENT = new Set(['question', 'waiting', 'plan', 'memo', 'prototype', 'behavior', 'behaviorrun', 'firstuse', 'acceptance', 'idea', 'secret', 'design', 'team', 'adapt']);
export const needClass = (kind) => (JUDGEMENT.has(kind) ? 'judgement' : 'chore');

export function initDesign({ api, esc, ago, toast, md, projects }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'design-dialog' });
  document.body.append(dialog);
  let doc = null;
  let sc = null;
  let typed = 0; // ms of writing since the last save: active while you type, up to a minute after each key
  let lastKey = 0;
  let dirty = false;
  let answers = []; // your decisions on this project not in the design yet (src/decisions.js)
  const YOURS = new Set(['answer', 'tradeoff', 'manual']);
  const lineFor = (d) => `- ${d.title.replace(/\s+/g, ' ').replace(/[?.:]+$/, '')}: ${d.decision.replace(/\s+/g, ' ')}`.slice(0, 300);
  // Already in the design: its words are there (as added from here, or written by you).
  const inDesign = (d, text) => text.includes(d.decision.replace(/\s+/g, ' ').slice(0, 60));

  const render = () => {
    const list = projects();
    const p = doc?.proposal;
    dialog.innerHTML = `<form method="dialog" class="design-form">
      <button type="button" class="dialog-x" data-design="close" aria-label="Close" title="Close"></button>
      <h2>System design</h2>
      <p class="hint">Yours to write: the goals, the parts and what each may use, the constraints, the decisions. Every agent of the project follows it, the drift check holds their changes to it, and a change you make here becomes proposed work. AI only challenges it.</p>
      <label>Project <select name="project"><option value="">Choose…</option>${list.map((x) => `<option value="${esc(x.shortcut)}"${x.shortcut === sc ? ' selected' : ''}>${esc(x.name)} (${esc(x.shortcut)})</option>`).join('')}</select></label>
      ${doc ? `<div class="design-grid">
        <div class="design-edit">
          <textarea name="markdown" spellcheck="true" rows="22">${esc(doc.markdown ?? doc.template)}</textarea>
          <div class="dialog-actions"><span class="hint">${doc.updatedAt ? `Saved ${esc(ago(doc.updatedAt))} · ${doc.versions} earlier version${doc.versions === 1 ? '' : 's'}` : 'Not saved yet: a starting outline'}</span><span class="spacer"></span><button type="button" class="small" data-design="critique">Critique</button><button type="button" class="small primary" data-design="save">Save</button></div>
        </div>
        <div class="design-side">
          ${p ? `<section class="design-proposal"><h3>Work this change asks for</h3>${p.pending ? '<p class="hint">Working out the work… (the rules-based list below until then)</p>' : `<p class="hint">${p.by === 'ai' ? 'Proposed by AI from what you changed.' : 'One item per line you added to Parts, Constraints or Decisions.'}</p>`}
            ${p.items.length ? `<ul>${p.items.map((it, i) => `<li><label class="check"><input type="checkbox" data-pick="${i}" checked> <b>${esc(it.title)}</b></label><p class="hint">${esc(it.intent)}</p></li>`).join('')}</ul><div class="dialog-actions"><button type="button" class="small primary" data-design="take">Add to the backlog</button><button type="button" class="small" data-design="drop">Not now</button></div>` : '<p class="hint">Nothing to do for this change.</p><button type="button" class="small" data-design="drop">OK</button>'}</section>` : ''}
          <section class="design-critique"><h3>Critique</h3>${doc.critique ? `<div class="md">${md(doc.critique.markdown)}</div><p class="hint">${esc(ago(doc.critique.at))}${doc.critique.version !== doc.updatedAt ? ' · on an earlier version' : ''}</p>` : '<p class="hint">Risks, alternatives not considered, open questions and contradictions, from a sparring partner: <b>Critique</b>.</p>'}</section>
          ${answers.length ? `<section class="design-answers"><h3>From your answers</h3><p class="hint">What you decided for this project's agents. Add one to Decisions and every agent follows it from then on.</p><ul>${answers.map((d) => `<li><span>${esc(d.title)}: <b>${esc(d.decision)}</b> <span class="hint">${esc(ago(d.at))}${d.agentName ? ` · ${esc(d.agentName)}` : ''}</span></span> <button type="button" class="small" data-add-decision="${esc(d.id)}">Add to Decisions</button></li>`).join('')}</ul></section>` : ''}
          ${doc.parts?.length ? `<section><h3>Parts</h3><ul class="design-parts">${doc.parts.map((x) => `<li><b>${esc(x.name)}</b>${x.code.length ? ` <code>${esc(x.code.join(' '))}</code>` : ''}${x.uses.length ? ` <span class="hint">uses ${esc(x.uses.join(', '))}</span>` : ''}${x.never.length ? ` <span class="hint">never ${esc(x.never.join(', '))}</span>` : ''}</li>`).join('')}</ul><p class="hint">With <code>Code:</code> paths, agents' changes are checked against <code>Uses:</code> and <code>Never uses:</code>.</p></section>` : ''}
          ${doc.history?.length ? `<details><summary>Earlier versions (${doc.history.length})</summary><ul class="design-versions">${doc.history.map((v) => `<li><button type="button" class="link" data-version="${v.i}">${esc(new Date(v.at).toLocaleString())}</button></li>`).join('')}</ul></details>` : ''}
        </div>
      </div>` : ''}
    </form>`;
  };

  const load = async (shortcut) => {
    sc = shortcut;
    doc = sc ? await api('GET', `/systems/${encodeURIComponent(sc)}`) : null;
    const all = doc ? ((await api('GET', `/decisions?project=${encodeURIComponent(doc.key)}`).catch(() => null))?.items ?? []) : [];
    const text = doc?.markdown ?? '';
    answers = all.filter((d) => YOURS.has(d.kind) && !d.superseded && d.decision && !inDesign(d, text)).slice(0, 8);
    typed = 0;
    dirty = false;
    render();
  };

  dialog.addEventListener('change', (e) => e.target.name === 'project' && load(e.target.value).catch((err) => toast(err.message, 5000)));
  dialog.addEventListener('input', (e) => {
    if (e.target.name !== 'markdown') return;
    const t = Date.now();
    typed += Math.min(t - lastKey, 60_000);
    lastKey = t;
    dirty = true;
  });
  dialog.addEventListener('cancel', (e) => {
    if (dirty && !confirmLeave()) e.preventDefault();
  });
  const confirmLeave = () => {
    toast('Unsaved changes: Save first, or press × again to leave them', 5000);
    dirty = false;
    return false;
  };

  dialog.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-design]')?.dataset.design;
    const ver = e.target.closest('[data-version]')?.dataset.version;
    const f = dialog.querySelector('form');
    try {
      if (act === 'close') {
        if (dirty) return confirmLeave();
        return dialog.close();
      }
      const add = e.target.closest('[data-add-decision]')?.dataset.addDecision;
      if (add) {
        const d = answers.find((x) => x.id === add);
        const ta = f.markdown;
        const line = lineFor(d);
        // At the end of ## Decisions (made when there is none).
        const m = /^##\s*Decisions\s*$/im.exec(ta.value);
        if (!m) ta.value = `${ta.value.replace(/\s*$/, '')}\n\n## Decisions\n${line}\n`;
        else {
          const rest = ta.value.slice(m.index + m[0].length);
          const next = /^##\s/m.exec(rest);
          const at = m.index + m[0].length + (next ? next.index : rest.length);
          const before = ta.value.slice(0, at).replace(/\s*$/, '');
          ta.value = `${before}\n${line}\n${next ? `\n${ta.value.slice(at)}` : ''}`;
        }
        answers = answers.filter((x) => x.id !== add);
        dirty = true;
        e.target.closest('li')?.remove();
        return toast('Added to Decisions: Save to make it part of the design', 4000);
      }
      if (ver !== undefined) {
        const v = await api('GET', `/systems/${encodeURIComponent(sc)}/versions/${ver}`);
        f.markdown.value = v.markdown;
        dirty = true;
        return toast(`The version of ${new Date(v.at).toLocaleString()} is in the editor: Save to make it the design again`, 6000);
      }
      if (act === 'save') {
        doc = { ...(await api('PUT', `/systems/${encodeURIComponent(sc)}`, { markdown: f.markdown.value, thinkingMs: typed })), history: doc.history };
        typed = 0;
        dirty = false;
        toast(doc.proposal ? 'Saved: see the work this change asks for' : 'Saved');
        doc = await api('GET', `/systems/${encodeURIComponent(sc)}`);
        // The AI's proposal comes a little later: look again.
        if (doc.proposal?.pending) setTimeout(() => dialog.open && sc && api('GET', `/systems/${encodeURIComponent(sc)}`).then((d) => ((doc = d), render())), 20_000);
      } else if (act === 'critique') {
        const btn = e.target.closest('button');
        btn.disabled = true;
        btn.textContent = 'Thinking…';
        await api('POST', `/systems/${encodeURIComponent(sc)}/critique`);
        doc = await api('GET', `/systems/${encodeURIComponent(sc)}`);
      } else if (act === 'take' || act === 'drop') {
        const picks = act === 'take' ? [...dialog.querySelectorAll('[data-pick]:checked')].map((x) => Number(x.dataset.pick)) : [];
        const added = await api('POST', `/systems/${encodeURIComponent(sc)}/proposal`, { picks });
        toast(added.length ? `${added.length} added to the backlog` : 'Cleared');
        doc = await api('GET', `/systems/${encodeURIComponent(sc)}`);
      } else return;
    } catch (err) {
      toast(err.message, 6000);
    }
    const keep = dirty ? f.markdown.value : null;
    render();
    if (keep !== null) dialog.querySelector('[name=markdown]').value = keep;
  });

  return {
    async open(shortcut = null) {
      await load(shortcut ?? sc ?? null).catch((err) => toast(err.message, 5000));
      dialog.showModal();
    },
  };
}

export function initFocus({ api, esc, toast, $, onChange = () => {} }) {
  let state = { on: false };
  const btn = $('#focus-btn');
  const bar = $('#focus-bar');
  const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const draw = () => {
    btn.hidden = !state.on; // in the top bar only while on: the view buttons need the room
    btn.classList.toggle('on', state.on);
    btn.setAttribute('aria-pressed', String(state.on));
    // Short in the top bar: the view buttons need the room.
    btn.textContent = state.on ? `◐ ${time(state.until)}` : '◐';
    btn.title = state.on ? `Focus until ${time(state.until)}: only what needs your judgement reaches you. Click to end it.` : 'Focus: for a while, only what needs your judgement reaches you; chores and alerts wait for the end';
    bar.hidden = !state.on;
    if (state.on) bar.innerHTML = `<span>◐ <b>Focus${state.why ? `: ${esc(state.why)}` : ''}</b> until ${esc(time(state.until))}. Only what needs your judgement shows; ${state.held ? `${state.held} alert${state.held === 1 ? '' : 's'} held` : 'alerts are held'} for when it ends.</span><button type="button" class="small" data-focus="stop">End now</button>`;
  };
  const load = async () => {
    try {
      state = await api('GET', '/focus');
    } catch {}
    draw();
    onChange(state);
  };
  const set = async (body) => {
    try {
      state = body ? await api('POST', '/focus', body) : await api('DELETE', '/focus');
      toast(state.on ? `Focus until ${time(state.until)}` : `Focus ended${state.minutesToday ? ` · ${state.minutesToday} min of thinking today` : ''}`);
    } catch (err) {
      toast(err.message, 5000);
    }
    draw();
    onChange(state);
  };
  const menu = Object.assign(document.createElement('div'), { className: 'focus-menu', hidden: true });
  menu.innerHTML = [[30, '30 min'], [60, '1 hour'], [90, '1 h 30'], [120, '2 hours']].map(([m, t]) => `<button type="button" data-focus-min="${m}">${t}</button>`).join('');
  menu.classList.add('focus-menu-fixed');
  document.body.append(menu);
  btn.onclick = () => set(null);
  // ☰ → Focus…: how long.
  $('#focus-menu-btn').addEventListener('click', () => {
    if (state.on) return set(null);
    menu.hidden = !menu.hidden;
  });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !e.target.closest('#focus-menu-btn')) menu.hidden = true;
  });
  menu.addEventListener('click', (e) => {
    const m = e.target.closest('[data-focus-min]')?.dataset.focusMin;
    if (!m) return;
    menu.hidden = true;
    set({ minutes: Number(m) });
  });
  bar.addEventListener('click', (e) => e.target.closest('[data-focus="stop"]') && set(null));
  load();
  setInterval(load, 60_000);
  return { state: () => state, load };
}
