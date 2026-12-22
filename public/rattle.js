// Rattle on the page (src/rattle.js on the server): the Proofs row on an agent's page, with the last
// check, the ways around a proof it found, and the contracts to read, those that changed first.

const short = (sha) => String(sha ?? '').slice(0, 9);

/** One line on where its proofs stand, and whether that is good. */
export function proofLine(r) {
  if (r?.running) return { text: `Checking ${short(r.running.head)}`, ok: null };
  const x = r?.result;
  if (r?.error) return { text: 'The check could not run', ok: false };
  if (!x) return { text: 'Not checked yet', ok: null };
  if (x.ok) return { text: 'Every proof passed', ok: true };
  if (r.accepted?.head === x.head) return { text: 'Taken by you as it is', ok: null };
  return { text: x.build.ok ? 'Not fully proved' : 'The build failed', ok: false };
}

/** The row in the brief card; what it holds is filled in when it is opened. */
export function rattleRow(a, esc, { open = false, detail = null } = {}) {
  const uses = a.rattle || a.language === 'rattle' || a.intentSpec?.language === 'rattle';
  if (!uses) return '';
  const l = proofLine(a.rattle);
  const r = a.rattle?.result;
  return `<details class="plan-row intent-row rattle-row" data-rattle-box ${open ? 'open' : ''}>
    <summary><b>Proofs</b> <span class="tag ${l.ok === true ? 'intent-shown' : l.ok === false ? 'intent-violated' : ''}">${esc(l.text)}</span> <span class="hint">Rattle${r ? ` · ${esc(short(r.head))}` : ''}</span></summary>
    ${detail ? detailHtml(detail, a, esc) : '<p class="hint">Reading its contracts…</p>'}
  </details>`;
}

function contract(x, esc) {
  const lines = (t, sign, cls) => t.split('\n').filter(Boolean).map((l) => `<span class="${cls}">${sign}${esc(l)}</span>`).join('\n');
  const body = x.before ? `${lines(x.before, '- ', 'del')}${x.text ? `\n${lines(x.text, '+ ', 'add')}` : ''}` : esc(x.text);
  return `<li><p><code>${esc(x.name)}</code> ${x.state === 'same' ? '' : `<span class="tag">${esc(x.state)}</span>`} <span class="hint">${esc(x.file)}${x.line ? `:${x.line}` : ''}</span></p>
    ${x.less?.length ? `<p class="intent-bad">Read this one: ${esc(x.less.join(', '))}</p>` : ''}
    <pre class="rattle-contract">${body}</pre></li>`;
}

function detailHtml(v, a, esc) {
  if (!v.gate) return `<p class="intent-bad">${esc(v.error)}</p>`;
  const r = v.result;
  const c = v.contracts;
  const promised = c.rows.filter((x) => x.promises || x.state === 'removed');
  const differs = promised.filter((x) => x.state !== 'same');
  const same = promised.filter((x) => x.state === 'same');
  const none = c.rows.filter((x) => !x.promises && x.state !== 'removed' && x.pub);
  const specs = v.specs.filter((x) => x.state !== 'same');
  const taken = r && v.accepted?.head === r.head;
  return `${v.ready.ok ? '' : `<p class="intent-bad">${esc(v.ready.why)}</p>`}
    ${v.error && !v.running ? `<p class="intent-bad">The last check could not run: ${esc(v.error.message)}</p>` : ''}
    <p>${v.gate.ok ? 'It may merge.' : `<b>Not merged:</b> ${esc(v.gate.why)}.`}${taken ? ` You took this commit as it is${v.accepted.note ? `: ${esc(v.accepted.note)}` : ''}.` : ''}</p>
    <div class="need-actions"><button class="small" data-act="rattle-check" ${v.running || !v.head ? 'disabled' : ''} title="Build its latest commit with all proofs on, and look for ways around them">${v.running ? 'Checking…' : r?.head === v.head ? 'Check again' : 'Check proofs'}</button></div>
    ${r?.shortcuts.length ? `<p><b>Not proved, or proved on an assumption</b></p><ul>${r.shortcuts.map((x) => `<li>${esc(x.what)} <span class="hint">${esc(x.file)}:${x.line}</span>${x.text ? ` <code>${esc(x.text)}</code>` : ''}</li>`).join('')}</ul>` : ''}
    ${r && !r.build.ok ? `<details><summary>What the build said</summary><pre class="rattle-contract">${esc(r.build.output)}</pre></details>` : ''}
    ${r && !r.ok && !taken ? `<div class="intent-accept"><textarea rows="2" data-rattle-note placeholder="Why it is fine as it is (for the record)"></textarea>
      <div class="need-actions"><button class="small" data-act="rattle-accept" title="Let this commit merge though it is not fully proved; the next one is checked again">Take ${esc(short(r.head))} as it is</button></div></div>` : ''}
    <p><b>Contracts</b> <span class="hint">A proof shows that the code does what these say, not that they say what you want.</span></p>
    ${c.lost.map((x) => `<p class="intent-bad">${esc(x)}</p>`).join('')}
    ${c.dialect.map((f) => `<p class="hint">${esc(f)} is in the Rust dialect: without a contract, only memory safety is proved.</p>`).join('')}
    ${differs.length ? `<ul class="rattle-contracts">${differs.map((x) => contract(x, esc)).join('')}</ul>` : `<p class="hint">${promised.length ? 'None changed on this branch.' : 'None written yet.'}</p>`}
    ${same.length ? `<details><summary>${same.length} unchanged</summary><ul class="rattle-contracts">${same.map((x) => contract(x, esc)).join('')}</ul></details>` : ''}
    ${c.more ? `<p class="hint">And ${c.more} more in the files.</p>` : ''}
    ${none.length ? `<p class="hint">No contract, so nothing is promised beyond safety: ${none.map((x) => `<code>${esc(x.name)}</code>`).join(', ')}</p>` : ''}
    ${specs.length ? `<details><summary>${specs.length} ${specs.length === 1 ? 'file' : 'files'} of definitions the contracts use, new or changed</summary>${specs.map((x) => `<p><code>${esc(x.file)}</code> <span class="tag">${esc(x.state)}</span></p><pre class="rattle-contract">${esc(x.text)}</pre>`).join('')}</details>` : ''}`;
}
