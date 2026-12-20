// Specialists in New agents: the roles to tick (ready-made and yours), a model for each when wanted,
// and how many agents that makes (specialists.js on the server runs them). And the suggestion line.
import { suggestSetup } from '/suggest.js';

const MIN = 2;
const MAX = 5;

export function initSpecialists({ api, $, esc, toast, morph, openBig, changed }) {
  const form = $('#new-form');
  const slot = $('#new-specialists');
  const hint = $('#new-suggest');
  let roles = [];
  const on = new Set();
  const models = {};
  const mine = new Map(); // written here, not saved until the team starts: key → { name, focus }

  const all = () => [...roles.filter((r) => !mine.has(r.key)), ...[...mine].map(([key, r]) => ({ key, label: r.name, hint: r.focus, own: true, fresh: true }))];

  function draw() {
    const list = all();
    const picked = list.filter((r) => on.has(r.key));
    const n = picked.length;
    morph(slot, `
      <div class="spec-roles" role="group" aria-label="Specialists">
        ${list.map((r) => `<label class="spec-role ${on.has(r.key) ? 'on' : ''}" data-id="role-${esc(r.key)}"><input type="checkbox" data-spec="${esc(r.key)}" ${on.has(r.key) ? 'checked' : ''} ${!on.has(r.key) && n >= MAX ? 'disabled' : ''} /><span><b>${esc(r.label)}</b><span class="hint">${esc(r.hint)}</span></span>${r.own ? `<button type="button" class="link" data-spec-forget="${esc(r.key)}" aria-label="Remove ${esc(r.label)}" title="Remove this role of yours">✕</button>` : ''}</label>`).join('')}
      </div>
      <details class="guess-row" data-id="spec-own">
        <summary>Write a role of your own</summary>
        <div class="row"><label>Name <input data-spec-name maxlength="40" placeholder="Billing rules" /></label></div>
        <label>What it looks at <textarea data-spec-focus rows="2" maxlength="600" placeholder="Taxes, rounding, refunds and what the invoices must show"></textarea></label>
        <div class="actions"><button type="button" class="small" data-spec-add>Add it</button></div>
      </details>
      ${n ? `<details class="guess-row" data-id="spec-models">
        <summary>Models <span class="hint">(optional; each uses the model above)</span></summary>
        <div class="spec-models">${picked.map((r) => `<label data-id="model-${esc(r.key)}">${esc(r.label)} <input data-spec-model="${esc(r.key)}" value="${esc(models[r.key] ?? '')}" placeholder="same as above" autocapitalize="none" spellcheck="false" /></label>`).join('')}</div>
      </details>` : ''}
      <p class="spec-count ${n < MIN ? 'hint' : ''}" aria-live="polite">${n < MIN ? `Pick ${MIN} to ${MAX}.` : `<b>${n} specialists + 1 lead = ${n + 1} agents.</b> <span class="hint">Expect several times the tokens of one agent.</span>`}</p>`);
  }

  slot.addEventListener('change', (e) => {
    const k = e.target.dataset.spec;
    if (k) {
      if (e.target.checked) on.add(k);
      else on.delete(k);
      draw();
      changed();
    }
  });
  slot.addEventListener('input', (e) => {
    const k = e.target.dataset.specModel;
    if (k) models[k] = e.target.value;
  });
  function addOwn() {
    const name = slot.querySelector('[data-spec-name]');
    const focus = slot.querySelector('[data-spec-focus]');
    const label = name.value.trim();
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
    if (!key || focus.value.trim().length < 8) return toast('Give the role a name and say what it looks at', 4000);
    if (all().some((r) => r.key === key)) return toast(`There is already a role named ${label}`, 4000);
    mine.set(key, { name: label, focus: focus.value.trim() });
    if (on.size < MAX) on.add(key);
    name.value = focus.value = '';
    draw();
    changed();
  }
  slot.addEventListener('click', async (e) => {
    if (e.target.closest('[data-spec-add]')) return addOwn();
    const k = e.target.closest('[data-spec-forget]')?.dataset.specForget;
    if (!k) return;
    e.preventDefault();
    try {
      if (!mine.delete(k)) {
        await api('DELETE', `/team-roles/${encodeURIComponent(k)}`);
        roles = roles.filter((r) => r.key !== k);
      }
      on.delete(k);
      draw();
      changed();
    } catch (err) {
      toast(err.message, 5000);
    }
  });
  // Enter in a role's name adds it; it does not start the team.
  slot.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-spec-name], [data-spec-model]')) return;
    e.preventDefault();
    if (e.target.matches('[data-spec-name]')) addOwn();
  });

  // ---- the suggestion
  let off = false; // put away for this opening of the form
  function suggest() {
    const when = form.when.value;
    const s = off || !['now', 'backlog'].includes(when) ? null : suggestSetup(form.intents.value);
    // Several lines as several agents: each is its own small request.
    const many = form.split.value !== 'one' && form.intents.value.trim().includes('\n') && s?.setup !== 'big';
    hint.hidden = !s || many;
    if (hint.hidden) return;
    const what = { one: '<b>one agent</b>', specialists: '<b>specialists</b>', big: 'a <b>big task</b>' }[s.setup];
    morph(hint, `<span>Suggested: ${what}, because ${esc(s.why)}.</span>${s.setup === 'one' ? '' : ` <button type="button" class="small" data-suggest="${s.setup}">${s.setup === 'big' ? 'Open as a big task' : 'Use specialists'}</button>`} <button type="button" class="link" data-suggest="off" aria-label="Hide the suggestion">Hide</button>`);
  }
  hint.addEventListener('click', (e) => {
    const a = e.target.closest('[data-suggest]')?.dataset.suggest;
    if (a === 'off') off = true;
    if (a === 'big') return openBig(form.intents.value);
    if (a === 'specialists') {
      on.clear();
      for (const k of suggestSetup(form.intents.value).roles) on.add(k);
      const r = form.querySelector('input[name="when"][value="specialists"]');
      r.checked = true;
      r.dispatchEvent(new Event('change', { bubbles: true }));
      draw();
      changed();
    }
    suggest();
  });
  form.addEventListener('input', suggest);
  form.addEventListener('change', suggest);

  return {
    async open() {
      off = false;
      on.clear();
      mine.clear();
      for (const k of Object.keys(models)) delete models[k];
      slot.querySelector('.spec-roles')?.remove();
      slot.__html = null;
      suggest();
      try {
        roles = await api('GET', '/team-roles');
      } catch {
        roles = [];
      }
      draw();
    },
    count: () => on.size,
    /** For POST /teams. */
    chosen() {
      if (on.size < MIN) throw new Error(`Pick ${MIN} to ${MAX} specialists`);
      return all().filter((r) => on.has(r.key)).map((r) => ({ ...(r.fresh ? mine.get(r.key) : { key: r.key }), ...(models[r.key]?.trim() ? { model: models[r.key].trim() } : {}) }));
    },
  };
}
