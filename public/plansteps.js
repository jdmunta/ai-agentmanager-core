// An agent's plan as steps (from its PLAN.md, see src/issues.js planStepList): a bar with one part
// per step, done green, the one it is on now marked, the rest to do; open it for the list.

/** The step it is on: the first not done, while it works; -1 when all are done or it isn't running. */
export function stepNow(steps, working) {
  const i = steps.findIndex((s) => !s.done);
  return working ? i : -1;
}

/** The steps' HTML for an agent view (a.planSteps), or ''. */
export function planStepsHtml(a, esc, { open = false } = {}) {
  const steps = a?.planSteps;
  if (!steps?.length) return '';
  const done = steps.filter((s) => s.done).length;
  const now = stepNow(steps, Boolean(a.runtime?.running));
  const state = (s, i) => (s.done ? 'done' : i === now ? 'now' : 'todo');
  const said = `${done} of ${steps.length} steps done${now >= 0 ? `; now: ${steps[now].text}` : ''}`;
  return `<details class="plan-steps" data-plan-steps ${open ? 'open' : ''}><summary aria-label="${esc(`Plan: ${said}`)}">
      <span class="steps-bar" aria-hidden="true">${steps.map((s, i) => `<span class="steps-seg ${state(s, i)}" title="${esc(`${i + 1}. ${s.text}`)}"></span>`).join('')}</span>
      <span class="steps-said"><b>${done}/${steps.length}</b>${now >= 0 ? ` <span class="hint">Now: ${esc(steps[now].text)}</span>` : done === steps.length ? ' <span class="hint">All steps done</span>' : ''}</span></summary>
    <ol class="steps-list">${steps.map((s, i) => `<li class="${state(s, i)}"><span class="steps-dot" aria-hidden="true">${s.done ? '✓' : i + 1}</span><span>${esc(s.text)}</span>${i === now ? ' <span class="hint">now</span>' : ''}</li>`).join('')}</ol>
  </details>`;
}
