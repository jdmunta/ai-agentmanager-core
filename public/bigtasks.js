// Big tasks (top of the Backlog tab, under Goals): one large piece of work in a project, planned into
// a graph of tasks that many agents do at once, each landed on one shared branch, then integrated.
// The graph is shown in waves: a task sits one wave after the last task it waits for.

const STATUS = { planning: 'planning…', review: 'plan ready', running: 'in progress', checking: 'checking the whole…', done: 'done', stopped: 'stopped', error: "couldn't plan" };
const TASK = { waiting: 'waiting', running: 'agent working', merged: 'merged', failed: 'needs you', split: 'split', cancelled: 'left out' };

/** Each task's wave: 0 for one that waits for nothing, else one more than the latest it waits for. */
export function wavesOf(tasks) {
  const by = new Map(tasks.map((t) => [t.id, t]));
  const memo = new Map();
  const wave = (t, seen = new Set()) => {
    if (memo.has(t.id)) return memo.get(t.id);
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    const w = Math.max(-1, ...t.dependsOn.map((d) => by.get(d)).filter(Boolean).map((d) => wave(d, seen))) + 1;
    memo.set(t.id, w);
    return w;
  };
  const waves = [];
  for (const t of tasks) if (t.status !== 'split') (waves[wave(t)] ??= []).push(t);
  return waves.filter(Boolean);
}

export function initBigTasks({ api, esc, toast, $, getProjects, rerender }) {
  let list = [];
  const open = new Set();

  const chip = (b, t, reviewing) => {
    const actions = [
      !reviewing && ['waiting', 'running', 'failed'].includes(t.status) && t.kind !== 'integrate' && (t.depth ?? 0) < 2 ? `<button class="link" data-big-act="split" data-task="${esc(t.id)}" title="Plan it again as smaller tasks">Split</button>` : '',
      t.status === 'failed' ? `<button class="link" data-big-act="retry" data-task="${esc(t.id)}">Try again</button>` : '',
    ].join(' ');
    return `<li class="big-task ${esc(t.status)}${t.kind === 'integrate' ? ' integrate' : ''}" title="${esc(t.title)}">
      ${reviewing ? `<label><input type="checkbox" data-big-keep="${esc(t.id)}" checked> ` : ''}<b>${esc(t.id)}</b> ${esc(t.title.split('\n')[0].slice(0, 120))}${reviewing ? '</label>' : ''}
      <div class="hint">${esc(TASK[t.status] ?? t.status)}${t.dependsOn.length ? ` · after ${esc(t.dependsOn.join(', '))}` : ''}${t.owns?.length ? ` · owns ${esc(t.owns.slice(0, 3).join(', '))}${t.owns.length > 3 ? '…' : ''}` : ''}${t.agentId ? ` · <a href="#${esc(t.agentId)}">${esc(t.agentName ?? t.agentId)}</a>` : ''}${t.minutes != null ? ` · ${t.minutes} min` : ''}${t.cost ? ` · $${Number(t.cost).toFixed(2)}` : ''}</div>
      ${t.provides ? `<div class="hint">provides: ${esc(t.provides.slice(0, 200))}</div>` : ''}
      ${t.note ? `<div class="${t.status === 'failed' ? 'fail' : 'hint'}">${esc(t.note)}</div>` : ''}
      ${actions.trim() ? `<div>${actions}</div>` : ''}
    </li>`;
  };

  function card(b) {
    const isOpen = open.has(b.id) || b.status === 'review' || b.status === 'error';
    const pct = b.progress.total ? Math.round((b.progress.merged / b.progress.total) * 100) : 0;
    const reviewing = b.status === 'review';
    const failed = b.tasks.filter((t) => t.status === 'failed').length;
    const body = [];
    if (b.status === 'error') body.push(`<p class="error">${esc(b.error ?? '')}</p>`);
    if (reviewing) body.push(`<p class="hint">The plan: one agent per task; a task starts when those it waits for are merged. Untick what you don't want, then start.${b.note ? ` ${esc(b.note)}` : ''}</p>`);
    if (b.tasks.length) {
      body.push(
        `<div class="big-waves">${wavesOf(b.tasks)
          .map((w, i) => `<div class="big-wave"><p class="goal-h">${i ? `Wave ${i + 1}` : 'Start at once'}</p><ul>${w.map((t) => chip(b, t, reviewing)).join('')}</ul></div>`)
          .join('')}</div>`,
      );
    }
    const last = b.checks?.at(-1);
    if (last) body.push(`<p class="hint">Check against the request ${last.met === false ? `found more to do (${last.tasks} task${last.tasks === 1 ? '' : 's'} added)` : last.met ? 'says it is met' : ''}${last.reason ? `: ${esc(last.reason)}` : ''}</p>`);
    if (b.pr?.url) body.push(`<p>Pull request: <a href="${esc(b.pr.url)}" target="_blank" rel="noopener">${esc(b.pr.url)}</a></p>`);
    const actions = [
      reviewing ? `<button class="small primary" data-big-act="approve">Start</button>` : '',
      ['error', 'review'].includes(b.status) ? '<button class="small ghost" data-big-act="replan">Plan again</button>' : '',
      b.progress.merged && !b.pr ? `<button class="small ${b.status === 'done' ? 'primary' : 'ghost'}" data-big-act="pr" title="Push ${esc(b.branch)} and open its pull request">Open pull request</button>` : '',
      b.tasks.length ? '<button class="small ghost" data-big-act="copy" title="The request and the tasks as Markdown">Copy summary</button>' : '',
      ['running', 'checking', 'planning'].includes(b.status) ? '<button class="small ghost" data-big-act="stop" title="No new agents; those working go on">Stop</button>' : '',
      ['done', 'stopped', 'error', 'review'].includes(b.status) ? '<button class="small ghost" data-big-act="remove" title="Its branch is kept">Remove</button>' : '',
    ].join('');
    return `<li class="goal big ${esc(b.status)}" data-big="${esc(b.id)}">
      <button class="goal-head" data-big-act="toggle" aria-expanded="${isOpen}">
        <span class="caret">${isOpen ? '▾' : '▸'}</span><span class="goal-title">🧩 ${esc(b.title)}</span>
        <span class="pill ${b.status === 'done' ? 'done' : b.status === 'error' ? 'error' : failed ? 'attention' : 'working'}">${STATUS[b.status] ?? esc(b.status)}</span>
      </button>
      <div class="goal-meta"><span class="shortcut">${esc(b.project)}</span> <code class="hint">${esc(b.branch)}</code>
        ${b.progress.total ? `<span class="goal-bar" title="${pct}% merged"><span style="width:${pct}%"></span></span><span>${b.progress.merged} of ${b.progress.total} merged · up to ${b.parallel} at once${failed ? ` · <span class="fail">${failed} need${failed === 1 ? 's' : ''} you</span>` : ''}</span>` : ''}</div>
      ${isOpen ? `<div class="goal-body">${body.join('')}${actions ? `<div class="need-actions">${actions}</div>` : ''}</div>` : ''}
    </li>`;
  }

  function html() {
    const shown = list.filter((b) => b.status !== 'done' || Date.now() - Date.parse(b.doneAt ?? 0) < 7 * 86_400_000);
    return `<div class="goals bigs">
      <div class="goals-head"><b>Big tasks</b><span class="hint">many agents at once on one shared branch</span><span class="spacer"></span><button class="link" data-big-act="new">+ Big task</button></div>
      ${shown.length ? `<ul class="goal-cards">${shown.map(card).join('')}</ul>` : ''}
    </div>`;
  }

  const dlg = $('#big-dialog');
  const f = $('#big-form');
  function openNew() {
    const projects = getProjects();
    f.project.innerHTML = projects.map((p) => `<option value="${esc(p.shortcut)}">${esc(p.shortcut)} · ${esc(p.name)}</option>`).join('');
    $('#big-error').hidden = !!projects.length;
    $('#big-error').textContent = projects.length ? '' : 'No projects yet: start an agent in a repo or folder first, or add one with agentmgr project add.';
    dlg.showModal();
    f.text.focus();
  }
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button.primary');
    btn.disabled = true;
    try {
      const b = await api('POST', '/big', { text: f.text.value, project: f.project.value, parallel: Number(f.parallel.value), check: f.check.value, review: f.review.checked, priority: Number(f.priority.value), skills: f.skills.value || undefined, mcp: f.mcp.value || undefined });
      list = [b, ...list.filter((x) => x.id !== b.id)];
      open.add(b.id);
      dlg.close();
      f.text.value = '';
      toast(f.review.checked ? 'Planning it; the graph shows here for you to start' : 'Planning it; agents start as their tasks are ready');
      rerender();
    } catch (err) {
      $('#big-error').hidden = false;
      $('#big-error').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
  $('#big-cancel').onclick = () => dlg.close();

  async function onClick(e) {
    const el = e.target.closest('[data-big-act]');
    if (!el) return false;
    e.preventDefault();
    const act = el.dataset.bigAct;
    if (act === 'new') return openNew(), true;
    const id = el.closest('[data-big]')?.dataset.big;
    const b = list.find((x) => x.id === id);
    if (!b) return true;
    const run = async (fn, msg) => {
      try {
        const v = await fn();
        if (v?.id === id) list = list.map((x) => (x.id === id ? v : x));
        if (msg) toast(typeof msg === 'function' ? msg(v) : msg);
      } catch (err) {
        toast(`Error: ${err.message}`, 5000);
      }
      rerender();
    };
    const task = el.dataset.task;
    switch (act) {
      case 'toggle':
        open.has(id) ? open.delete(id) : open.add(id);
        return rerender(), true;
      case 'approve': {
        const skip = [...el.closest('[data-big]').querySelectorAll('[data-big-keep]')].filter((x) => !x.checked).map((x) => x.dataset.bigKeep);
        return run(() => api('POST', `/big/${id}/approve`, { skip }), 'Started: agents begin with the tasks that wait for nothing'), true;
      }
      case 'replan':
        return run(() => api('POST', `/big/${id}/replan`), 'Planning it again'), true;
      case 'split':
        el.disabled = true;
        return run(() => api('POST', `/big/${id}/tasks/${encodeURIComponent(task)}/split`), `Split ${task}`), true;
      case 'retry':
        return run(() => api('POST', `/big/${id}/tasks/${encodeURIComponent(task)}/retry`), `Trying ${task} again`), true;
      case 'pr':
        if (!confirm(`Push ${b.branch} and open its pull request?`)) return true;
        el.disabled = true;
        return run(() => api('POST', `/big/${id}/pr`), 'Pull request opened'), true;
      case 'stop':
        if (!confirm('Stop this big task? No new agents start; those working go on as backlog items.')) return true;
        return run(() => api('POST', `/big/${id}/stop`), 'Stopped'), true;
      case 'remove':
        await run(() => api('DELETE', `/big/${id}`));
        list = list.filter((x) => x.id !== id);
        return rerender(), true;
      case 'copy':
        try {
          await navigator.clipboard.writeText((await api('GET', `/big/${id}/summary`)).markdown);
          toast('Summary copied (Markdown)');
        } catch (err) {
          toast(`Couldn't copy: ${err.message}`, 4000);
        }
        return true;
    }
    return true;
  }

  return {
    set(next) {
      list = next ?? [];
    },
    html,
    onClick,
    count: () => list.filter((b) => b.status === 'review' || b.tasks.some((t) => t.status === 'failed')).length,
  };
}
