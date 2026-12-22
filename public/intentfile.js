// Intent files on the page (intentspec.js on the server). In New agents: an attached intent file is
// checked as soon as it uploads, and summed up. On an agent's page:
// each id with where it stands, and the way to take the rest as it is so the work may merge.

const STATE = { shown: 'Shown', estimated: 'Estimate only', unrecorded: 'No recorded run', violated: 'Violated', not_shown: 'Not shown', accepted: 'Accepted by you' };
const KINDS = ['capability', 'objective', 'invariant', 'cost'];
const plural = (n, k) => `${n} ${n === 1 ? k : `${k.replace(/y$/, 'ie')}s`}`;
const DECISION = { promote: 'Promote', promote_with_approval: 'Promote, with your approval', hold: 'Hold', reject_all: 'Reject all' };

/** What your l2 decided for an intent file (l2design.js on the server), as a line. */
export function l2Summary(r) {
  if (!r) return '';
  if (r.pending) return 'l2 has still to run on it';
  if (!r.ok) return `l2 could not run on it: ${r.error}`;
  return `${DECISION[r.decision] ?? r.decision}${r.selected ? `: ${r.selected.id} ${r.selected.name}` : ''}; ${r.frontier.length} on the frontier${r.rejected.length ? `, ${r.rejected.length} rejected` : ''}`;
}

/** l2's result as HTML: the line, and what it kept and rejected. */
function l2Html(r, esc) {
  if (!r) return '';
  if (r.pending || !r.ok) return `<p class="${r.ok === false ? 'intent-bad' : 'hint'}" data-l2-line><b>l2</b> ${esc(l2Summary(r).replace(/^l2 /, ''))}</p>`;
  const others = r.frontier.filter((f) => f.id !== r.selected?.id);
  return `<p data-l2-line><b>l2</b> ${esc(l2Summary(r))}</p>
    ${r.selected?.thesis ? `<p class="hint">${esc(r.selected.thesis)}</p>` : ''}
    ${others.length ? `<p class="hint">Also kept: ${others.map((f) => `${esc(f.id)} ${esc(f.name)}${f.owns.length ? ` (best on ${esc(f.owns.join(', '))})` : ''}`).join('; ')}</p>` : ''}
    ${r.rejected.length ? `<p class="hint">Rejected: ${r.rejected.map((f) => `${esc(f.id)} breaks ${esc(f.breaks.join(', '))}`).join('; ')}</p>` : ''}`;
}

/** "5 of 13 required shown, 1 violated". */
export function intentLine(s) {
  const c = s.counts;
  return [`${c.shown} of ${c.required} required shown`, c.accepted ? `${c.accepted} accepted by you` : '', c.violated ? `${c.violated} violated` : ''].filter(Boolean).join(', ');
}

/** The row in the brief card, and its ids when opened. `open`: shown opened. */
export function intentRow(a, esc, { open = false } = {}) {
  const s = a.intentSpec;
  if (!s?.rows) return '';
  const missing = s.rows.filter((r) => r.required && r.state !== 'shown' && r.state !== 'accepted');
  const bad = s.counts.violated || missing.length;
  const rows = s.rows
    .map(
      (r) => `<tr class="st-${r.state}"><td><code>${esc(r.id)}</code><div class="hint">${esc(r.kind)}${r.required ? '' : ', soft'}</div></td><td>${esc(r.text)}</td>
        <td><span class="tag intent-${r.state}">${STATE[r.state]}</span>${r.method !== 'none' ? `<div class="hint">${esc(r.method)}</div>` : ''}</td>
        <td>${r.result ? esc(r.result) : ''}${r.command ? `<div class="hint"><code>${esc(r.command)}</code> exit ${esc(r.exit)}</div>` : ''}</td></tr>`,
    )
    .join('');
  return `<details class="plan-row intent-row" data-intent-box ${open ? 'open' : ''}>
    <summary><b>Intent</b> <span class="tag ${bad ? 'intent-violated' : 'intent-shown'}">${esc(intentLine(s))}</span> <span class="hint">${esc(s.file)}${s.chosen ? ` · ${esc(s.chosen.language)}` : ''}${s.unattended ? '' : ' · only you merge it'}</span></summary>
    <p class="hint">${esc(s.goal)}${s.chosen ? `. Built in ${esc(s.chosen.language)}: ${esc(s.chosen.why)}.` : ''} Shown means a run in its proof that exited 0, which you can run again.</p>
    <div class="table-wrap"><table class="intent-table"><thead><tr><th>Id</th><th>What</th><th>Where it stands</th><th>Found</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${s.accepted ? `<p class="hint">You accepted ${esc(s.accepted.ids.join(', '))} as they are${s.accepted.note ? `: ${esc(s.accepted.note)}` : ''}.</p>` : ''}
    ${missing.length
      ? `<div class="intent-accept"><p><b>Not merged until shown or accepted:</b> ${missing.map((r) => `<code>${esc(r.id)}</code>`).join(', ')}</p>
        <textarea rows="2" data-intent-note placeholder="Why it is fine as it is (for the record and the agent)"></textarea>
        <div class="need-actions"><button class="small" data-act="intent-accept" title="Take these ids as they are, so the work may merge; the agent is told">Accept ${missing.length > 1 ? 'them' : 'it'} as ${missing.length > 1 ? 'they are' : 'it is'}</button></div></div>`
      : ''}
    ${s.warnings?.length ? s.warnings.map((w) => `<p class="hint">Note: ${esc(w)}</p>`).join('') : ''}
    ${s.l2 ? `<div class="intent-l2">${l2Html(s.l2, esc)}${s.l2.ok ? '<p class="hint">The agent was told to start from this design; its full record is L2-DESIGN.md next to its brief.</p>' : ''}</div>` : ''}
  </details>`;
}

/** New agents: the attached intent file, checked. */
export function initIntentForm({ api, $, esc }) {
  const box = $('#new-intent');
  let found = null; // the spec, or { error, problems }
  let seq = 0;
  function draw() {
    if (!found) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    if (found.error) {
      box.innerHTML = `<p class="intent-bad"><b>${esc(found.error.split(': ')[0])}</b></p><ul>${(found.problems ?? []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul><p class="hint">Fix the file and attach it again, or remove it.</p>`;
      return;
    }
    const l2 = found.l2Setting ?? { on: false, command: null };
    const l2Box = `<div class="intent-l2">
      <label title="Your l2 (Software Design Plane L2) searches architectures for the file before the agent starts; the agent starts from the one it picks"><input type="checkbox" data-l2-on ${l2.on ? 'checked' : ''}> Run l2 on it first</label>
      ${l2.on ? `<span class="hint">program: <input type="text" data-l2-command size="28" placeholder="l2 on the PATH" value="${esc(l2.command ?? '')}" aria-label="The l2 program"></span>` : ''}
      ${l2.on ? (checking ? '<p class="hint">Running l2…</p>' : l2Html(found.l2, esc)) : ''}
      ${l2.on && found.l2 && !found.l2.ok ? '<p class="hint">The agent will not start while l2 cannot run on the file: fix it, set where l2 is, or turn this off.</p>' : ''}
    </div>`;
    const s = found;
    const counts = KINDS.map((k) => [k, s.elements.filter((e) => e.kind === k).length]).filter(([, n]) => n).map(([k, n]) => plural(n, k)).join(', ');
    box.innerHTML = `<p><b>Intent file</b> ${esc(s.file)}: ${esc(s.goal)}</p>
      <p class="hint">${s.elements.length} ids, ${s.elements.filter((e) => e.required).length} required (${esc(counts)}). The agent shows each one with a run you can repeat; the work merges once every required id is shown or you accept it as it is.${s.unattended ? '' : ' Only you merge it: the file says so.'}</p>
      ${s.warnings.map((w) => `<p class="hint intent-warn">⚠ ${esc(w)}</p>`).join('')}
      ${l2Box}`;
  }
  let last = [];
  let checking = false;
  // Run l2 first: your setting, for every intent file (l2design.js); the file is checked again with it.
  box.addEventListener('change', async (e) => {
    const on = e.target.closest('[data-l2-on]');
    const cmd = e.target.closest('[data-l2-command]');
    if (!on && !cmd) return;
    try {
      await api('PUT', '/intent/l2', on ? { on: on.checked } : { command: cmd.value.trim() || null });
    } catch (err) {
      if (found) found = { ...found, l2: { ok: false, error: err.message } };
      return draw();
    }
    await check(last);
  });
  /** Check the attached YAML files again (after one is added or removed). */
  async function check(paths) {
    last = paths;
    const yaml = paths.filter((p) => /\.ya?ml$/i.test(p));
    const n = ++seq;
    if (!yaml.length) {
      found = null;
      return draw();
    }
    if (found?.l2Setting?.on) {
      checking = true;
      draw();
    }
    let r;
    try {
      r = await api('POST', '/intent/check', { attachments: yaml });
    } catch (err) {
      r = { error: err.message, problems: err.body?.problems ?? [] };
    }
    if (n !== seq) return; // a later check is on its way
    checking = false;
    found = r.none ? null : r;
    draw();
  }
  return {
    check,
    /** Whether the request may go: not with an intent file that breaks the schema, or one your l2 cannot run on. */
    blocker: () =>
      found?.error ? 'The intent file does not follow the schema: fix it or remove it'
      : found?.l2Setting?.on && found.l2 && !found.l2.ok ? 'l2 could not run on the intent file: fix it, set where l2 is, or turn off "Run l2 first"'
      : checking ? 'l2 is still running on the intent file' : null,
    clear() {
      found = null;
      checking = false;
      last = [];
      seq++;
      draw();
    },
  };
}
