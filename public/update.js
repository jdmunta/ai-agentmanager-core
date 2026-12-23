// Updating from the app: a button in the top bar when a newer release is out, and "Update and
// restart" in About. The daemon installs it (git checkout of the release tag, or npm install -g)
// and restarts onto it; this page shows each step, waits for it to come back and reloads. Or
// "Install now, restart later": agents keep running, and the top bar offers "Restart to use …"
// for when they are at a good point. It works the same from a phone over remote access: the
// install runs on the computer.

export function initUpdate({ api, esc, toast, $ }) {
  let state = null;

  function show(s) {
    state = s;
    const btn = $('#update-btn');
    const ready = s?.newer && !s.blocker && !s.updating;
    const pending = !ready && !s?.updating && s?.pending;
    btn.hidden = !ready && !pending;
    btn.disabled = false;
    if (ready) {
      btn.textContent = `Update to ${s.latest}`;
      btn.title = `Version ${s.latest} is out (you have ${s.current}). Install it and restart now, or install now and restart later.`;
    } else if (pending) {
      btn.textContent = `Restart to use ${s.pending.to}`;
      btn.title = `${s.pending.to} is installed; this is still ${s.pending.from} until a restart. Running agents resume after it.${s.auto ? ` It restarts by itself once no agent is working${s.waitingFor ? ` (now ${s.waitingFor})` : ''}.` : ''}`;
    }
    $('#about-auto').checked = s?.check !== false;
    $('#about-install').hidden = !ready;
    // An update started from another page or device: follow it here too.
    if (s?.updating && s.progress?.step === 'install' && !run) {
      run = { phase: 'install', later: s.progress.restartAfter === false, to: s.progress.to, from: s.progress.from, startedAt: Date.parse(s.progress.startedAt), progress: s.progress };
      api('GET', '/about').then((a) => {
        run.pid = a.daemon.pid;
        draw();
        if (!dialog.open) dialog.showModal();
        follow();
      }, () => (run = null));
    }
  }

  async function load() {
    try {
      show(await api('GET', '/update'));
    } catch {
      // An older daemon has no /update.
    }
  }

  // The update window: asks first, then follows the install on the daemon step by step (what npm
  // is doing, how long it has taken), the restart, and the page's reload; an error stays on screen
  // with the command to run by hand.
  const dialog = $('#update-dialog');
  let run = null; // { to, from, pid, phase: 'ask' | 'install' | 'installed' | 'restart' | 'failed' | 'late', later, progress, startedAt, error, manual }
  let ticking = null;

  // Past the time a restart takes even with a stuck old daemon (it is stopped after 2 minutes).
  const LATE = '<p class="error">The daemon has not come back yet. Run <code>agentmgr restart</code> in a terminal (it stops one stuck shutting down; agents resume), and see <code>~/.agentmanager/daemon.log</code> for what happened.</p>';
  const took = (since) => {
    const s = Math.max(0, Math.round((Date.now() - since) / 1000));
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  };

  // Agents in the middle of a turn: a restart now interrupts them, so the window says who and asks
  // "Restart anyway" (the daemon refuses a restart without it while one works).
  const names = (w) => (w.length <= 3 ? w.map((a) => a.name).join(', ') : `${w.slice(0, 3).map((a) => a.name).join(', ')} and ${w.length - 3} more`);
  const workingNote = (w) =>
    w?.length
      ? `<p class="error">⚠ ${esc(names(w))} ${w.length === 1 ? 'is' : 'are'} working right now. Restarting interrupts ${w.length === 1 ? 'its' : 'their'} current step; ${w.length === 1 ? 'it resumes its' : 'they resume their'} session after, but may need telling to carry on.</p>`
      : '';
  /** Who is working now, into `run`; redrawn when it changed. */
  async function lookWorking() {
    try {
      const s = await api('GET', '/update');
      if (run) run.working = s.working ?? [];
    } catch {
      // An older daemon: nothing to say.
    }
    draw();
  }

  function draw() {
    if (!run) return;
    if (run.kind === 'restart') return drawRestart();
    const { phase, progress: p } = run;
    $('#update-title').textContent = phase === 'ask' ? `Update to ${run.to}?` : phase === 'failed' ? `Update to ${run.to} failed` : phase === 'installed' ? `${run.to} is installed` : run.later ? `Installing ${run.to}` : `Updating to ${run.to}`;
    const body = $('#update-body');
    const actions = $('#update-actions');
    if (phase === 'ask') {
      body.innerHTML = `<p>Version ${esc(run.to)} is out (you have ${esc(run.from)}).</p>
        <p class="hint"><b>Update and restart</b>: running agents are closed and resume on the new version. It usually takes a minute or two, and longer when the update spans several releases or many agents are open.</p>
        <p class="hint"><b>Install now, restart later</b>: agents keep working on ${esc(run.from)}. When they are at a good point, <b>Restart to use ${esc(run.to)}</b> in the top bar takes seconds.</p>
        ${workingNote(run.working)}`;
      actions.innerHTML = `<button type="button" class="ghost" data-up="cancel">Cancel</button><button type="button" ${run.working?.length ? 'class="primary" ' : ''}data-up="later">Install now, restart later</button><button type="button" class="${run.working?.length ? 'danger' : 'primary'}" data-up="go">Update and restart${run.working?.length ? ' anyway' : ''}</button>`;
      return;
    }
    if (phase === 'installed') {
      body.innerHTML = `<p>✓ ${esc(run.to)} is installed${run.progress?.installedAt && run.startedAt ? ` (${esc(took(run.startedAt))})` : ''}.</p>
        <p class="hint">Agents keep working on ${esc(run.from)}. Restart when they are at a good point: <b>Restart to use ${esc(run.to)}</b> in the top bar, or <b>Restart</b> in About, or <code>agentmgr restart</code>. They resume after it.</p>`;
      actions.innerHTML = '<button type="button" class="ghost" data-up="cancel">Close</button><button type="button" class="primary" data-up="restart-now">Restart now</button>';
      return;
    }
    if (phase === 'failed') {
      body.innerHTML = `<p class="error">${esc(run.error)}</p>
        ${run.manual ? `<p class="hint">Nothing was changed. You can also install it in a terminal:</p><p><code>${esc(run.manual)}</code></p>` : '<p class="hint">Nothing was restarted.</p>'}`;
      actions.innerHTML = '<button type="button" class="ghost" data-up="cancel">Close</button><button type="button" class="primary" data-up="go">Try again</button>';
      return;
    }
    const installing = phase === 'install';
    const fetched = p?.fetched ? `${p.fetched} package${p.fetched === 1 ? '' : 's'} fetched` : '';
    const detail = [fetched, p?.detail].filter(Boolean).join(' · ');
    const step = (state, label, hint = '') => `<li class="${state}"><span>${state === 'done' ? '✓' : state === 'now' ? '●' : '○'}</span><span>${label}</span>${hint ? `<span class="hint">${hint}</span>` : ''}</li>`;
    body.innerHTML = `<div class="update-bar"><span></span></div>
      <ul class="update-steps">
        ${step(installing ? 'now' : 'done', `Install ${esc(run.to)}${p?.kind === 'git' ? ' (git checkout)' : ' (npm)'}`, installing ? `${took(run.startedAt)}${detail ? ` · ${esc(detail)}` : ''}` : '')}
        ${run.later ? step('', 'Restart later, when you choose', 'Agents keep working meanwhile') : `${step(installing ? '' : 'now', 'Restart the daemon', installing ? 'Agents close and resume on the new version' : `${took(run.restartAt)} · ${run.closing ? `the old daemon is ${esc(run.closing)}` : `closing agents, starting ${esc(run.to)}, resuming them`}`)}
        ${step('', 'Reload this page')}`}
      </ul>
      ${phase === 'late' ? LATE : run.later ? '<p class="hint">Closing this does not stop the install.</p>' : '<p class="hint">Keep this page open; it reloads by itself. Closing it does not stop the update.</p>'}`;
    actions.innerHTML = '<button type="button" class="ghost" data-up="cancel">Hide</button>';
  }

  // Restart without an update: asks, then waits for a new daemon and reloads.
  function drawRestart() {
    const body = $('#update-body');
    const actions = $('#update-actions');
    $('#update-title').textContent = run.phase === 'ask' ? 'Restart Agent Manager?' : run.phase === 'failed' ? "Couldn't restart" : 'Restarting';
    if (run.phase === 'ask') {
      body.innerHTML = `${state?.pending ? `<p>${esc(state.pending.to)} is installed; this restart moves onto it from ${esc(state.pending.from)}.</p>` : ''}<p>The daemon saves everything, closes the running agents and starts again; they resume their sessions.</p>
        <p class="hint">Use it after updating an engine or changing settings that need a restart. It usually takes under a minute, longer with many agents open.</p>
        ${workingNote(run.working)}`;
      actions.innerHTML = `<button type="button" class="ghost" data-up="cancel">Cancel</button><button type="button" class="${run.working?.length ? 'danger' : 'primary'}" data-up="restart-go">${run.working?.length ? 'Restart anyway' : 'Restart'}</button>`;
      return;
    }
    if (run.phase === 'failed') {
      body.innerHTML = `<p class="error">${esc(run.error)}</p><p class="hint">You can also run <code>agentmgr restart</code> in a terminal.</p>`;
      actions.innerHTML = '<button type="button" class="ghost" data-up="cancel">Close</button>';
      return;
    }
    body.innerHTML = `<div class="update-bar"><span></span></div>
      <p>${esc(took(run.restartAt))} · ${run.closing ? `the old daemon is ${esc(run.closing)}` : 'closing agents, starting again, resuming them'}</p>
      ${run.phase === 'late' ? LATE : '<p class="hint">Keep this page open; it reloads by itself.</p>'}`;
    actions.innerHTML = '<button type="button" class="ghost" data-up="cancel">Hide</button>';
  }

  function restart() {
    if (run && run.phase !== 'ask' && run.phase !== 'failed') {
      if (!dialog.open) dialog.showModal();
      return;
    }
    run = { kind: 'restart', phase: 'ask', working: [] };
    draw();
    if (!dialog.open) dialog.showModal();
    lookWorking();
  }

  async function startRestart() {
    try {
      const pid = (await api('GET', '/about')).daemon.pid;
      await api('POST', '/restart', { force: Boolean(run.working?.length) });
      Object.assign(run, { phase: 'restart', pid, restartAt: Date.now() });
      draw();
      follow();
    } catch (err) {
      // An agent started working since the window opened: ask again, naming it.
      if (/working/.test(err.message)) return Object.assign(run, { kind: 'restart', phase: 'ask' }), lookWorking();
      Object.assign(run, { phase: 'failed', error: err.message });
      draw();
    }
  }

  /** Follow an update that is running on the daemon until this page reloads on the new version. */
  function follow() {
    clearInterval(ticking);
    let busy = false;
    ticking = setInterval(async () => {
      if (!run || busy) return;
      busy = true;
      try {
        if (run.phase === 'install') {
          const s = await api('GET', '/update');
          const p = s.progress;
          if (p) run.progress = p;
          if (p?.step === 'failed') Object.assign(run, { phase: 'failed', error: p.error, manual: p.manual });
          else if (p?.step === 'installed') {
            Object.assign(run, { phase: 'installed' });
            clearInterval(ticking);
            show(s);
          } else if (p?.step === 'restart' || (!s.updating && !p)) Object.assign(run, { phase: 'restart', restartAt: Date.now() });
        } else if (run.phase === 'restart' || run.phase === 'late') {
          if (Date.now() - run.restartAt > 4 * 60_000) run.phase = 'late';
          const a = await api('GET', '/about');
          if (a.daemon.pid !== run.pid) return location.reload();
          run.closing = a.closing ?? null;
        }
      } catch {
        // No answer: it is restarting.
        if (run.phase === 'install') Object.assign(run, { phase: 'restart', restartAt: Date.now() });
        if (run) run.closing = null;
      } finally {
        busy = false;
      }
      if (run.phase === 'failed') {
        clearInterval(ticking);
        $('#update-btn').disabled = $('#about-install').disabled = false;
      }
      draw();
    }, 1000);
  }

  async function start(later = false) {
    Object.assign(run, { phase: 'install', later, startedAt: Date.now(), progress: null, error: null });
    $('#update-btn').disabled = $('#about-install').disabled = true;
    draw();
    try {
      run.pid = (await api('GET', '/about')).daemon.pid;
      const r = await api('POST', '/update', { restart: !later, force: !later && Boolean(run.working?.length) });
      if (r.upToDate) {
        dialog.close();
        $('#update-btn').disabled = $('#about-install').disabled = false;
        toast(`${r.current} is the newest release`);
        return load();
      }
      run.to = r.to;
      follow();
    } catch (err) {
      $('#update-btn').disabled = $('#about-install').disabled = false;
      if (!later && /working/.test(err.message)) return Object.assign(run, { phase: 'ask' }), lookWorking();
      Object.assign(run, { phase: 'failed', error: err.message, manual: null });
      draw();
    }
  }

  function install() {
    if (!state?.newer && state?.pending && !state.updating) return restart();
    if (!state?.newer) return;
    if (!run || run.kind === 'restart' || run.phase === 'ask' || run.phase === 'failed') run = { phase: 'ask', to: state.latest, from: state.current, working: [] };
    draw();
    if (!dialog.open) dialog.showModal();
    if (run.phase === 'ask') lookWorking();
  }

  dialog.addEventListener('click', (e) => {
    const act = e.target.closest('[data-up]')?.dataset.up;
    if (act === 'cancel') dialog.close();
    else if (act === 'go') start(false);
    else if (act === 'later') start(true);
    else if (act === 'restart-go') startRestart();
    else if (act === 'restart-now') {
      run = { kind: 'restart', phase: 'ask', working: [] };
      startRestart();
    }
  });

  /** "Check for updates" in About: the daemon's check, and whether it can update itself. */
  async function check() {
    const s = await api('POST', '/update/check');
    show(s);
    if (!s.newer) return `You have the newest release (${esc(s.current)}).`;
    if (s.blocker) return `Version ${esc(s.latest)} is out. ${esc(s.blocker)}.`;
    return `Version ${esc(s.latest)} is out (you have ${esc(s.current)}). <b>Update and restart</b> installs it; running agents resume.`;
  }

  /** The newer release an earlier check found, if it can be installed from here. */
  const known = () => (state?.newer && !state.blocker && !state.updating ? state : null);

  $('#update-btn').onclick = install;
  $('#about-install').onclick = install;
  $('#about-restart').onclick = restart;
  $('#about-auto').onchange = async (e) => {
    try {
      show(await api('PUT', '/update', { check: e.target.checked }));
    } catch (err) {
      toast(`Error: ${err.message}`, 5000);
    }
  };
  load();
  // The daemon checks twice a day; look at what it found now and then.
  setInterval(load, 30 * 60_000);
  return { load, check, restart, known };
}
