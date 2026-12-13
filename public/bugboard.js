// The bugs dashboard (src/bugboard.js), shown in the Jira window: the open bugs by priority, age,
// status, assignee and component, created against resolved over 8 weeks, each bug with the agent on
// it or "Fix with an agent", Copy as Markdown, and the same made as a filter and dashboard in Jira.

const bar = (n, max) => `<span class="bb-bar"><span style="width:${max ? Math.max(2, Math.round((n / max) * 100)) : 0}%"></span></span>`;

export function bugBoardView({ api, esc, ago, toast, dialog, body, onBack, openAgent }) {
  let active = false;
  let data = null;
  let problem = null;
  let busy = null;
  let editing = false;
  let projects = [];

  async function load(fresh = false) {
    busy = 'Reading Jira…';
    draw();
    try {
      [data, projects] = await Promise.all([api('GET', `/bugboard${fresh ? '?fresh=1' : ''}`), api('GET', '/projects').catch(() => [])]);
      problem = null;
    } catch (e) {
      problem = e.message;
    }
    busy = null;
    draw();
  }

  const table = (title, pairs, limit = 6) => {
    const max = Math.max(0, ...pairs.map((p) => p[1]));
    return `<div class="bb-part"><h4>${esc(title)}</h4>${pairs.length ? pairs.slice(0, limit).map(([k, n]) => `<div class="bb-row"><span class="bb-k">${esc(k)}</span>${bar(n, max)}<span class="bb-n">${n}</span></div>`).join('') : '<p class="hint">None</p>'}${pairs.length > limit ? `<p class="hint">and ${pairs.length - limit} more</p>` : ''}</div>`;
  };

  function draw() {
    if (!active || !dialog.open) return;
    const head = `<div class="issues-head"><button class="small" data-bb="back">← Jira</button><h2>Bugs</h2>${data?.scope ? `<span class="hint"><code>${esc(data.scope)}</code></span>` : ''}<span class="spacer"></span>
      <button class="small" data-bb="scope" title="Which bugs: a JQL clause such as project = WEB">Scope</button>
      <button class="small" data-bb="copy" ${data ? '' : 'disabled'} title="Copy as Markdown, to paste into Slack, a doc or a ticket">Copy</button>
      <button class="small" data-bb="jira" ${data && !busy ? '' : 'disabled'} title="Make the same in Jira: a saved filter and a dashboard, private to you until you share it there">${data?.inJira ? 'Update in Jira' : 'Make it in Jira'}</button>
      <button class="small" data-bb="refresh" ${busy ? 'disabled' : ''} title="Read Jira again now">↻</button>
      <button class="small head-close" data-bb="close" title="Close (Esc)">Close</button></div>`;
    const scopeBox = editing ? `<form class="bb-scope" data-bb-scope><label>Which bugs <span class="hint">a JQL clause, e.g. <code>project = WEB</code> or <code>project in (WEB, API) AND labels = customer</code>; empty for every bug you can see</span><input name="scope" value="${esc(data?.scope ?? '')}" spellcheck="false" autocapitalize="none" /></label><label>"Fix with an agent" goes to <select name="project"><option value="">Pick each time</option>${projects.map((p) => `<option value="${esc(p.shortcut)}" ${data?.project === p.shortcut ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label><div class="bb-actions"><button type="button" class="small" data-bb="scope-cancel">Cancel</button><button class="small primary">Save</button></div></form>` : '';
    if (problem && !data) return (body.innerHTML = `${head}${scopeBox}<div class="issues-scroll"><p class="hint warn">${esc(problem)}</p>${/Settings → Jira/.test(problem) ? '<p class="hint">Settings → Jira takes your site, email and API token; the dashboard reads Jira with them and changes nothing there unless you press Make it in Jira.</p>' : ''}</div>`);
    if (!data) return (body.innerHTML = `${head}<p class="hint">${esc(busy ?? 'Loading…')}</p>`);
    const s = data.stats;
    const created = data.trend.reduce((n, r) => n + r.created, 0);
    const resolved = data.trend.reduce((n, r) => n + r.resolved, 0);
    const tmax = Math.max(1, ...data.trend.flatMap((r) => [r.created, r.resolved]));
    const fixTo = data.project || projects[0]?.shortcut || '';
    body.innerHTML = `${head}${scopeBox}
      <div class="issues-scroll bb-scroll">
        ${busy ? `<p class="hint">${esc(busy)}</p>` : ''}
        <div class="bb-tiles">
          <div class="bb-tile"><b>${s.open}</b><span>open${data.cut ? ' (first 300)' : ''}</span></div>
          <div class="bb-tile"><b>${s.unassigned}</b><span>unassigned</span></div>
          <div class="bb-tile"><b>${data.withAgent}</b><span>with an agent</span></div>
          <div class="bb-tile ${resolved >= created ? 'ok' : 'warn'}"><b>${created} / ${resolved}</b><span>created / resolved, 8 weeks</span></div>
        </div>
        ${data.inJira ? `<p class="hint">In Jira: <a href="${esc(data.inJira.dashboardUrl)}" target="_blank" rel="noopener">dashboard</a> · <a href="${esc(data.inJira.filterUrl)}" target="_blank" rel="noopener">filter</a> (${esc(data.inJira.name)}), made ${esc(ago(data.inJira.at))}</p>` : ''}
        <div class="bb-grid">
          ${table('By priority', s.byPriority, 8)}
          ${table('By age', s.byAge, 4)}
          ${table('By status', s.byStatus)}
          ${table('By assignee', s.byAssignee)}
          ${table('By component', s.byComponent)}
          <div class="bb-part"><h4>Created and resolved, by week</h4>${data.trend.map((r) => `<div class="bb-row" title="Week of ${esc(r.week)}: ${r.created} created, ${r.resolved} resolved"><span class="bb-k">${esc(r.week.slice(5))}</span><span class="bb-pair">${bar(r.created, tmax).replace('bb-bar', 'bb-bar bb-created')}${bar(r.resolved, tmax).replace('bb-bar', 'bb-bar bb-resolved')}</span><span class="bb-n">${r.created}/${r.resolved}</span></div>`).join('')}<p class="hint"><span class="bb-key bb-created"></span> created <span class="bb-key bb-resolved"></span> resolved</p></div>
        </div>
        <h4>Open bugs</h4>
        <div class="bb-bugs">${data.bugs
          .slice(0, 100)
          .map(
            (b) => `<div class="bb-bug" data-bug="${esc(b.key)}"><div><a href="${esc(b.url)}" target="_blank" rel="noopener"><b>${esc(b.key)}</b></a> ${esc(b.summary)}</div>
              <div class="hint">${esc(b.priority ?? '')} · ${esc(b.status ?? '')} · ${b.days != null ? `${b.days} day${b.days === 1 ? '' : 's'}` : ''} · ${esc(b.assignee ?? 'Unassigned')}${b.components.length ? ` · ${b.components.map(esc).join(', ')}` : ''}</div>
              <div class="bb-actions">${b.agent ? `<button class="link" data-bb-agent="${esc(b.agent.id)}">${esc(b.agent.name)}</button> <span class="hint">${esc(b.agent.status ?? '')}${b.agent.pr ? ` · <a href="${esc(b.agent.pr.url)}" target="_blank" rel="noopener">PR ${b.agent.pr.state === 'MERGED' ? 'merged' : 'open'}</a>` : ''}</span>` : `<button class="small" data-bb-fix="backlog" title="To the backlog in ${esc(fixTo || 'a project')}: an agent picks it up when there is room" ${fixTo ? '' : 'disabled'}>Fix with an agent</button><button class="small ghost" data-bb-fix="start" title="An agent starts on it now" ${fixTo ? '' : 'disabled'}>Start now</button>`}</div></div>`,
          )
          .join('') || '<p class="hint">No open bugs. 🎉</p>'}${data.bugs.length > 100 ? `<p class="hint">and ${data.bugs.length - 100} more in Jira</p>` : ''}</div>
        <p class="hint">Read ${esc(ago(data.at))} from ${esc(data.site)}: <code>${esc(data.queries.open)}</code>. Read only: nothing changes in Jira unless you press Make it in Jira.</p>
      </div>`;
  }

  body.addEventListener('click', async (e) => {
    if (!active) return;
    const b = e.target.closest('[data-bb]')?.dataset.bb;
    if (b === 'close') return dialog.close();
    if (b === 'back') {
      active = false;
      return onBack();
    }
    if (b === 'refresh') return load(true);
    if (b === 'scope' || b === 'scope-cancel') {
      editing = b === 'scope';
      return draw();
    }
    if (b === 'copy') {
      try {
        const { markdown } = await api('GET', '/bugboard/markdown');
        await navigator.clipboard.writeText(markdown);
        toast('Copied as Markdown', 3000);
      } catch (err) {
        toast(err.message, 5000);
      }
      return;
    }
    if (b === 'jira') {
      if (!confirm(data.inJira ? 'Update the filter and dashboard in Jira with this scope?' : 'Make a saved filter and a dashboard for these bugs in your Jira site? They are private to you until you share them in Jira.')) return;
      busy = 'Making it in Jira…';
      draw();
      try {
        const r = await api('POST', '/bugboard/jira', {});
        toast(`${r.made ? 'Made' : 'Updated'} in Jira. ${r.next}${r.notes.length ? ` Not added: ${r.notes.join('; ')}` : ''}`, 12000, { label: 'Open', run: () => window.open(r.dashboardUrl, '_blank', 'noopener') });
      } catch (err) {
        toast(err.message, 8000);
      }
      busy = null;
      return load();
    }
    const agent = e.target.closest('[data-bb-agent]');
    if (agent) {
      dialog.close();
      return openAgent?.(agent.dataset.bbAgent);
    }
    const fix = e.target.closest('[data-bb-fix]');
    if (fix) {
      const key = fix.closest('[data-bug]').dataset.bug;
      fix.disabled = true;
      try {
        const r = await api('POST', '/bugboard/fix', { key, start: fix.dataset.bbFix === 'start', project: data.project || projects[0]?.shortcut });
        toast(r.message, 5000);
        await load();
      } catch (err) {
        toast(err.message, 6000);
        fix.disabled = false;
      }
    }
  });
  body.addEventListener('submit', async (e) => {
    if (!active || !e.target.matches('[data-bb-scope]')) return;
    e.preventDefault();
    try {
      await api('PUT', '/bugboard/settings', { scope: e.target.scope.value, project: e.target.project.value });
      editing = false;
      data = null;
      await load(true);
    } catch (err) {
      toast(err.message, 6000);
    }
  });

  return {
    get active() {
      return active;
    },
    show() {
      active = true;
      editing = false;
      load();
    },
    hide() {
      active = false;
    },
    draw,
  };
}
