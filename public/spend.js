// Spend dialog: today's cost, the last two weeks, the costliest agents, and the limits.

export function initSpend({ api, esc, toast, $ }) {
  const dlg = $('#spend-dialog');
  const f = $('#spend-form');
  const money = (n) => `$${Number(n ?? 0).toFixed(2)}`;

  function fill(b) {
    $('#spend-today').textContent = b.today.total ? money(b.today.total) : '';
    if (!dlg.open) return;
    f.perAgentUsd.value = b.perAgentUsd ?? '';
    f.perDayUsd.value = b.perDayUsd ?? '';
    const max = Math.max(...b.days.map((d) => d.total), 0.01);
    $('#spend-summary').innerHTML = `
      <p class="spend-big">${money(b.today.total)} <span class="hint">today${b.perDayUsd ? ` of ${money(b.perDayUsd)}` : ''}</span></p>
      ${b.days.length > 1 ? `<div class="spend-bars" title="The last two weeks">${[...b.days].reverse().map((d) => `<span style="height:${Math.max(2, Math.round((d.total / max) * 40))}px" title="${esc(d.day)}: ${money(d.total)}"></span>`).join('')}</div>` : ''}`;
    $('#spend-agents').innerHTML = b.agents.length
      ? `<table class="spend-table"><tr><th>Agent</th><th>Spent</th><th>Today</th><th>Budget</th></tr>${b.agents.map((a) => `<tr class="${a.hit ? 'over' : ''}">
          <td><a href="#${a.id}">${esc(a.name)}</a></td><td>${money(a.cost)}</td><td>${a.today ? money(a.today) : ''}</td>
          <td>${a.limit ? `${money(a.limit)}${a.own ? '' : ' <span class="hint">default</span>'}${a.hit ? ' <span class="tag fail">reached</span>' : ''}` : '—'}</td></tr>`).join('')}</table>`
      : '<p class="hint">No costs recorded yet.</p>';
    $('#spend-note').textContent = b.note;
  }

  const hours = (h) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
  const pct = (r) => (r == null ? '—' : `${Math.round(r * 100)}%`);

  function table(title, rows) {
    if (!rows.length) return '';
    return `<details class="stats-table" ${title === 'By engine and model' ? 'open' : ''}><summary>${title}</summary><table class="spend-table">
      <tr><th></th><th>Agents</th><th>Merged</th><th>Merge rate</th><th>To PR</th><th>Cost / merged</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.key)}</td><td>${r.agents}</td><td>${r.merged}</td><td>${pct(r.mergeRate)}</td><td>${hours(r.medianHoursToPr)}</td><td>${r.costPerMerged == null ? '—' : money(r.costPerMerged)}</td></tr>`).join('')}
    </table></details>`;
  }

  function fillStats(st) {
    const t = st.total;
    const kpi = (label, value, hint = '') => `<div class="kpi"><div class="kpi-v">${value}</div><div class="kpi-l">${label}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
    $('#stats-body').innerHTML = t.agents
      ? `<div class="kpis">
          ${kpi('agents', t.agents, `${t.withPr} opened a PR`)}
          ${kpi('PRs merged', t.merged, `${t.open} open, ${t.closed} closed`)}
          ${kpi('merge rate', pct(t.mergeRate), 'of PRs merged or closed')}
          ${kpi('to first PR', hours(t.medianHoursToPr), 'median')}
          ${kpi('to merge', hours(t.medianHoursToMerge), 'median')}
          ${kpi('per merged PR', t.costPerMerged == null ? '—' : money(t.costPerMerged), `${money(t.cost)} in all`)}
        </div>
        ${table('By engine and model', st.byEngine)}${table('By where they came from', st.bySource)}${table('By project', st.byProject)}`
      : '<p class="hint">No agents in this period.</p>';
  }

  const span = (ms) => {
    const m = Math.round((ms ?? 0) / 60_000);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  };
  const times = (x) => (x == null ? '—' : `×${x}`);
  // What agents needed you for, and what cuts the most of it.
  const WHY = {
    permission: ['permission prompts', 'Say yes to the same prompt a few times and Agent Manager offers a rule that answers it from then on; or a permission mode that asks less (Edit on the agent).'],
    question: ['questions', 'Without you at "Agree, then run" answers questions from what is already decided: the request, the agreed points, the ground rules, your earlier answers.'],
    limit: ['usage limits', 'Agents carry on by themselves after a reset; Usage can hold new work before a limit, or start new agents on another engine.'],
    error: ['errors and crashes', 'Look at the agents that stopped on an error: the inbox has each one.'],
  };
  function whyHtml(why) {
    const rows = Object.entries(why ?? {}).filter(([, ms]) => ms >= 60_000).sort((x, y) => y[1] - x[1]);
    if (!rows.length) return '';
    const [top] = rows[0];
    return `<p class="yt-why"><b>Needed you for</b> ${rows.map(([k, ms]) => `${esc(WHY[k]?.[0] ?? k)} ${span(ms)}`).join(' · ')}.<br><span class="hint">Most of it, ${esc(WHY[top]?.[0] ?? top)}: ${esc(WHY[top]?.[1] ?? '')}</span></p>`;
  }

  // Your time against the agents' and what merged (src/yourtime.js).
  function fillYourTime(y) {
    const t = y.total;
    const kpi = (label, value, hint = '') => `<div class="kpi"><div class="kpi-v">${value}</div><div class="kpi-l">${label}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
    if (!t.you && !t.working && !t.needs) {
      $('#yourtime-body').innerHTML = '<p class="hint">Nothing recorded in this period yet. Your time is counted from now on.</p>';
      return;
    }
    const days = y.byDay.slice(-14);
    const max = Math.max(...days.map((d) => d.working + d.needs), 1);
    const bar = (ms, cls) => (ms ? `<i class="${cls}" style="height:${Math.max(2, Math.round((ms / max) * 40))}px"></i>` : '');
    $('#yourtime-body').innerHTML = `
      <div class="kpis">
        ${kpi('agent hours for each of yours', times(t.leverage), `agents worked ${span(t.working)}`)}
        ${kpi('your time', span(t.you), `${t.stepIns} time${t.stepIns === 1 ? '' : 's'} you stepped in`)}
        ${kpi('of yours per merged PR', t.youPerMerged == null ? '—' : span(t.youPerMerged), `${t.merged} merged`)}
        ${kpi('agents needed you', span(t.needs), 'a prompt, a question, a limit or a crash')}
        ${kpi('agents idle', span(t.waiting), 'finished, or waiting for your next message')}
        ${y.thinkingMs != null ? kpi('thinking', span(y.thinkingMs), 'focus blocks and the system design: time for what only you can do') : ''}
      </div>
      ${whyHtml(t.why)}
      ${days.length > 1 ? `<div class="yt-bars" title="Each day: agents working (green) and needing you (red)">${days.map((d) => `<span title="${esc(d.day)}: agents worked ${span(d.working)}, needed you ${span(d.needs)}; your time ${span(d.you)}, ${d.merged} merged">${bar(d.needs, 'needs')}${bar(d.working, 'working')}</span>`).join('')}</div>` : ''}
      ${y.byProject.length > 1 ? `<details class="stats-table" open><summary>By project</summary><div class="yt-wide"><table class="spend-table">
        <tr><th></th><th>Your time</th><th>Stepped in</th><th>Merged</th><th>Yours / merged</th><th>Agents worked</th><th>Needed you</th><th>×</th></tr>
        ${y.byProject.map((p) => `<tr><td>${esc(p.project ?? 'No project')}</td><td>${span(p.you)}</td><td>${p.stepIns}</td><td>${p.merged}</td><td>${p.youPerMerged == null ? '—' : span(p.youPerMerged)}</td><td>${span(p.working)}</td><td>${span(p.needs)}</td><td>${times(p.leverage)}</td></tr>`).join('')}
      </table></div></details>` : ''}
      <p class="hint">Your time is what you pressed or typed here and on the phone, with actions under 2 minutes apart as one stretch; reading elsewhere isn't seen. Agents' time is from their pulse. To get more done for the same time: cut what they need you for (Without you, allowed rules), and keep more of them working.</p>`;
  }

  async function refresh() {
    try {
      fill(await api('GET', '/budgets'));
      if (dlg.open) {
        const days = $('#stats-days').value;
        const [st, y] = await Promise.all([api('GET', `/stats?days=${days}`), api('GET', `/your-time?days=${days}`)]);
        fillStats(st);
        fillYourTime(y);
      }
    } catch {}
  }
  $('#stats-days').onchange = () => refresh();

  $('#spend-btn').onclick = async () => {
    $('#spend-error').hidden = true;
    dlg.showModal();
    await refresh();
  };
  $('#spend-close').onclick = () => dlg.close();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      fill(await api('PUT', '/budgets', { perAgentUsd: f.perAgentUsd.value || null, perDayUsd: f.perDayUsd.value || null }));
      toast('Limits saved');
    } catch (err) {
      $('#spend-error').hidden = false;
      $('#spend-error').textContent = err.message;
    }
  });
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('a[href^="#"]')) dlg.close();
  });
  refresh();
  setInterval(refresh, 120_000);
  return { refresh };
}
