// Stack, in Review changes: an agent's big change opened as a few small pull requests, each on the
// one below (src/stack.js). Plan (a model proposes the parts), move files between parts, check each
// part with your test command, open; once open, the parts with their pull requests, and Land in order.

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The section's HTML. `a`: the agent; `ui`: { busy, command, replace, anyway }. */
export function stackHtml(a, { esc, openPr = null, files = 0, hasRemote = true, uncommitted = false, ui = {} }) {
  const s = a?.stack;
  const busy = ui.busy ? 'disabled' : '';
  if (!s) {
    if (files < 2) return '';
    const why = !hasRemote ? 'No origin remote' : uncommitted ? 'Commit first' : '';
    const u = a.preReview?.scope?.usecases ?? [];
    const many = u.length > 1 ? `<p class="scope-warn">⚠ <b>${plural(u.length, 'use case')} in one change:</b> ${u.map((x) => esc(x.title)).join('; ')}. Split it so each is reviewed and can be reverted on its own: the plan follows these.</p>` : '';
    return `<section class="rv-stack">${many}<div class="rv-row"><span class="hint"><b>Stack:</b> a big change reads sooner as a few small pull requests, each on the one below.</span><span class="spacer"></span>
      <button type="button" class="small" data-stk="plan" ${why || busy ? 'disabled' : ''} title="${esc(why || 'A model proposes the parts; you can move files, check each part, then open them')}">${ui.busy === 'plan' ? 'Planning…' : 'Split into a stack…'}</button></div></section>`;
  }
  const state = (url) => Object.values(a.prs ?? {}).find((p) => p.url === url)?.state ?? null;
  if (s.state === 'opened') {
    const open = s.parts.filter((p) => state(p.url) === 'OPEN').length;
    return `<section class="rv-stack"><h4>Open as a stack <span class="hint">${plural(s.parts.length, 'pull request')}, merged bottom first${s.replaced ? ' · replaced the one of the whole change' : ''}</span></h4>
      <ol class="stk-parts">${s.parts.map((p) => `<li><a href="${esc(p.url ?? '#')}" target="_blank" rel="noopener">${esc(p.title)}</a> <span class="hint">${esc((state(p.url) ?? 'open').toLowerCase())} · ${plural(p.files.length, 'file')}</span></li>`).join('')}</ol>
      ${s.error ? `<p class="hint warn">${esc(s.error)}</p>` : ''}
      <p class="hint">What the agent commits from now on (its fixes from review) goes to the part each file belongs to, as new commits; nothing is force-pushed. A part never merges before the one below it, and moves onto ${esc(s.target ?? 'the base branch')} once that one has merged.</p>
      <div class="rv-row"><span class="spacer"></span><button type="button" class="small" data-stk="update" ${busy}>Update now</button><button type="button" class="small primary" data-stk="land" ${open && !ui.busy ? '' : 'disabled'} title="Every open part on the landing train: each merges after the one below">Land in order</button></div></section>`;
  }
  const n = s.parts.length;
  const result = (i) => s.checks?.head === s.head ? s.checks.results.find((r) => r.part === i + 1) : null;
  const failed = s.parts.some((_, i) => result(i) && !result(i).ok);
  const parts = s.parts
    .map((p, i) => {
      const r = result(i);
      return `<li class="stk-part" data-stk-part="${i}">
        <div class="rv-row"><b>${i + 1}.</b><input type="text" data-stk-title="${i}" value="${esc(p.title)}" maxlength="100" aria-label="Title of part ${i + 1}" />${r ? `<span class="${r.ok ? 'stk-ok' : 'stk-bad'}">${r.ok ? '✓ tests pass' : '✗ tests fail'}</span>${r.sandbox ? ' <span class="hint" title="Run in the sandbox: a throwaway Linux machine with the folder read-only and no network">in the sandbox</span>' : ''}` : ''}</div>
        ${p.why ? `<p class="hint">${esc(p.why)}</p>` : ''}
        <ul class="stk-files">${p.files.map((f) => `<li><code>${esc(f)}</code><select data-stk-file="${esc(f)}" aria-label="Part for ${esc(f)}" ${busy}>${s.parts.map((_, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>Part ${j + 1}</option>`).join('')}${n < 5 ? `<option value="${n}">A new part</option>` : ''}</select></li>`).join('')}</ul>
        ${r && !r.ok ? `<details><summary class="hint">What failed</summary><pre class="stk-tail">${esc(r.tail)}</pre></details>` : ''}
      </li>`;
    })
    .join('');
  return `<section class="rv-stack"><h4>${s.state === 'whole' ? "It doesn't split well" : 'Stack, planned'} <span class="hint">${s.by ? `by ${esc(s.by)}` : ''}</span></h4>
    ${s.note ? `<p class="hint">${esc(s.note)}</p>` : ''}
    ${s.unplaced?.length ? `<p class="hint warn">The model left out ${esc(s.unplaced.join(', '))}: put in the last part.</p>` : ''}
    <ol class="stk-list">${parts}</ol>
    <div class="rv-row"><input type="text" data-stk-cmd value="${esc(ui.command ?? s.checks?.command ?? '')}" placeholder="Your test command, e.g. npm test" aria-label="Test command" />
      <button type="button" class="small" data-stk="check" ${n < 2 || busy ? 'disabled' : ''} title="Runs it on each part with only the parts below it, in a checkout of its own">${ui.busy === 'check' ? 'Checking…' : 'Check each part'}</button></div>
    <div class="rv-row">${openPr ? `<label class="check"><input type="checkbox" data-stk-replace ${ui.replace ? 'checked' : ''} /> Replace the open pull request of the whole change</label>` : ''}
      ${failed ? `<label class="check"><input type="checkbox" data-stk-anyway ${ui.anyway ? 'checked' : ''} /> Open anyway</label>` : ''}
      <span class="spacer"></span><button type="button" class="small ghost" data-stk="discard" ${busy}>Drop</button><button type="button" class="small" data-stk="plan" ${busy}>${ui.busy === 'plan' ? 'Planning…' : failed ? 'Plan again, with what failed' : 'Plan again'}</button>
      <button type="button" class="small primary" data-stk="open" ${n < 2 || busy || (openPr && !ui.replace) ? 'disabled' : ''} title="${openPr && !ui.replace ? 'Tick Replace first' : 'Push each part to a branch of its own and open its pull request on the one below'}">${ui.busy === 'open' ? 'Opening…' : `Open ${plural(n, 'pull request')}`}</button></div>
  </section>`;
}

/** The parts with one file moved to part `to` (a new part when `to` is past the end). */
export function moveFile(parts, file, to) {
  const next = parts.map((p) => ({ title: p.title, why: p.why, files: p.files.filter((f) => f !== file) }));
  if (to >= next.length) next.push({ title: `Part ${next.length + 1}`, why: '', files: [] });
  next[to].files.push(file);
  return next.filter((p) => p.files.length);
}
