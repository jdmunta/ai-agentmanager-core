// 4D review, in the document dialog (src/fluency.js): the four Ds scored with what showed each, the
// request as written next to the request as it could have been, and how the run could have gone.

export const FOUR_D = [
  ['delegation', 'Delegation', 'Was this the work to hand to an agent, scoped and set up to fit?'],
  ['description', 'Description', 'Did the request say what done looks like, how to go about it and how the agent should behave?'],
  ['discernment', 'Discernment', 'Was what came back checked before it was trusted?'],
  ['diligence', 'Diligence', 'Is what ships verified, reviewed and honest about the AI’s part?'],
];
const MODES = {
  automation: ['Automation', 'The agent carried out a set task'],
  augmentation: ['Augmentation', 'You and the agent thought it through together'],
  agency: ['Agency', 'The agent was set up to act on its own'],
};
const tone = (n, of) => (n / of >= 0.8 ? 'good' : n / of >= 0.55 ? 'mid' : 'bad');
// What the model writes in backticks, as code; everything else escaped.
const inline = (s, esc) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "14/20" for the document's button. */
export const fluencyLine = (d) => `${d.total}/20`;

export function fluencyHtml(doc, a, esc, { auto = false } = {}) {
  const d = doc.data;
  const f = doc.facts ?? {};
  const rows = FOUR_D.map(([k, label, what]) => {
    const s = d.scores[k];
    return `<div class="sc-row fl-row"><span class="sc-label" title="${esc(what)}">${label}</span><span class="sc-bar ${tone(s.score, 5)}"><span style="width:${s.score * 20}%"></span></span><span class="sc-n">${s.score}/5</span><span class="sc-why">${inline(s.saw, esc)}${s.better ? `<span class="fl-better"><b>Next time:</b> ${inline(s.better, esc)}</span>` : ''}</span></div>`;
  }).join('');
  const mode = d.mode ? `<span class="sc-badge" title="${esc(MODES[d.mode][1])}">${MODES[d.mode][0]}</span>` : '';
  const counted = [
    plural(f.messages ?? 0, 'message') + ' after the request',
    f.correctionCount ? plural(f.correctionCount, 'correction') : null,
    f.agreed ? `${f.agreed} points agreed first` : null,
    f.scorecard != null ? `scorecard ${f.scorecard}/100` : null,
  ].filter(Boolean);
  return `<div class="scorecard fl">
    <div class="sc-head">
      <span class="sc-overall ${tone(d.total, 20)}"><b>${d.total}</b><small>/20</small></span>
      <div class="sc-verdict">${mode} ${inline(d.summary, esc)}</div>
    </div>
    <div class="sc-rows">${rows}</div>
    ${d.modeNote ? `<p class="hint">${inline(d.modeNote, esc)}</p>` : ''}
    <p class="hint sc-facts">Counted by the app: ${esc(counted.join(' · '))}</p>
  </div>
  <div class="fl-requests">
    <section class="ha-card"><h4>The request as written</h4><div class="fl-text">${esc(a?.intent ?? '')}</div></section>
    <section class="ha-card human"><h4>As it could have been</h4><div class="fl-text" data-fl-rewrite>${esc(d.rewrite)}</div>
      <p class="fl-acts"><button type="button" class="small" data-fl-act="copy">Copy</button> <button type="button" class="small primary" data-fl-act="new" title="Open New agents with this request, in the same project">New agent with it</button></p></section>
  </div>
  ${d.added.length ? `<h4>What it adds</h4><ul>${d.added.map((x) => `<li>${inline(x, esc)}</li>`).join('')}</ul>` : ''}
  ${d.replay ? `<h4>How it could have gone</h4><p>${inline(d.replay, esc)}</p>` : ''}
  ${d.habits.length ? `<h4>Habits</h4><ul>${d.habits.map((x) => `<li>${inline(x, esc)}</li>`).join('')}</ul>` : ''}
  <p class="fl-foot"><label class="check"><input type="checkbox" data-fl-auto ${auto ? 'checked' : ''} /> Review every finished job this way</label>
  <span class="hint">Scored with the <a href="https://www.anthropic.com/ai-fluency/overview" target="_blank" rel="noopener">AI Fluency framework</a> (the 4Ds) by ${esc(doc.writer ?? 'the writer model')}.</span></p>`;
}
