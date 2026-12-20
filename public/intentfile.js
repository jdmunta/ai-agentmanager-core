// Intent files on the page (intentspec.js on the server). In New agents: an attached intent file is
// checked as soon as it uploads, summed up, and the language is picked beside it. On an agent's page:
// each id with where it stands, and the way to take the rest as it is so the work may merge.

const STATE = { shown: 'Shown', estimated: 'Estimate only', unrecorded: 'No recorded run', violated: 'Violated', not_shown: 'Not shown', accepted: 'Accepted by you' };
const KINDS = ['capability', 'objective', 'invariant', 'cost'];
const plural = (n, k) => `${n} ${n === 1 ? k : `${k.replace(/y$/, 'ie')}s`}`;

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
  </details>`;
}

/** New agents: the attached intent file, checked, and the language. */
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
    const s = found;
    const counts = KINDS.map((k) => [k, s.elements.filter((e) => e.kind === k).length]).filter(([, n]) => n).map(([k, n]) => plural(n, k)).join(', ');
    const lang = box.querySelector('select')?.value ?? '';
    box.innerHTML = `<p><b>Intent file</b> ${esc(s.file)}: ${esc(s.goal)}</p>
      <p class="hint">${s.elements.length} ids, ${s.elements.filter((e) => e.required).length} required (${esc(counts)}). The agent shows each one with a run you can repeat; the work merges once every required id is shown or you accept it as it is.${s.unattended ? '' : ' Only you merge it: the file says so.'}</p>
      ${s.warnings.map((w) => `<p class="hint intent-warn">⚠ ${esc(w)}</p>`).join('')}
      <label class="intent-lang">Language <select name="language">
        <option value="">Rust (the default)</option><option value="rust">Rust</option><option value="go">Go</option><option value="typescript">TypeScript</option>
      </select><span class="hint">for a new project; one already in a language keeps it</span></label>`;
    box.querySelector('select').value = lang;
  }
  return {
    /** Check the attached YAML files again (after one is added or removed). */
    async check(paths) {
      const yaml = paths.filter((p) => /\.ya?ml$/i.test(p));
      const n = ++seq;
      if (!yaml.length) {
        found = null;
        return draw();
      }
      let r;
      try {
        r = await api('POST', '/intent/check', { attachments: yaml });
      } catch (err) {
        r = { error: err.message, problems: err.body?.problems ?? [] };
      }
      if (n !== seq) return; // a later check is on its way
      found = r.none ? null : r;
      draw();
    },
    /** Whether the request may go: not with an intent file that breaks the schema. */
    blocker: () => (found?.error ? 'The intent file does not follow the schema: fix it or remove it' : null),
    language: () => (found && !found.error ? box.querySelector('select')?.value || undefined : undefined),
    clear() {
      found = null;
      seq++;
      draw();
    },
  };
}
