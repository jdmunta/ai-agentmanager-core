// By the connection light, a chip when something in the background is wrong: GitHub rate limiting,
// unreachable or signed out (so pull request states shown are old), or background jobs that failed
// (refreshing an agent, a checkpoint, a handoff...). Pressed, a window says what, since when, and
// the last error. Nothing shown while all is well. (src/health.js)

const GH = {
  limited: 'GitHub is rate limiting',
  auth: 'GitHub: sign in needed',
  down: 'GitHub unreachable',
  missing: 'gh is not installed',
};
const GH_FIX = {
  limited: 'gh calls wait, a minute at first and doubling up to 30, and go again by themselves.',
  auth: 'Run gh auth login on this computer.',
  down: 'Checked again on the next refresh; nothing to do if your network is back.',
  missing: 'Pull requests need the GitHub CLI: brew install gh, then gh auth login.',
};

/** The chip's words, or null when nothing needs saying. Exported for tests. */
export function backgroundChip(bg) {
  if (!bg) return null;
  const gh = bg.github?.state && bg.github.state !== 'ok' && bg.github.state !== 'missing' ? GH[bg.github.state] : null;
  const n = bg.jobs?.length ?? 0;
  if (gh) return { text: n ? `${gh} · ${n} more` : gh, level: bg.github.state === 'down' || bg.github.state === 'limited' ? 'warn' : 'bad' };
  if (n) return { text: `⚠ ${n} background problem${n === 1 ? '' : 's'}`, level: 'warn' };
  return null;
}

export function initBackground({ api, $, esc, ago }) {
  const chip = $('#bg-chip');
  const dialog = $('#bg-dialog');
  const body = $('#bg-body');
  let bg = null;
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const when = (ms) => (ms ? ago(new Date(ms).toISOString()) : 'never');

  function drawChip() {
    const c = backgroundChip(bg);
    chip.hidden = !c;
    if (!c) return;
    chip.textContent = c.text;
    chip.className = `bg-chip ${c.level}`;
    chip.title = 'What is wrong in the background, and since when';
  }

  function draw() {
    const g = bg?.github;
    const ghHtml = !g
      ? ''
      : g.state === 'ok'
        ? `<p>GitHub answers${g.lastOk ? `; last call ${esc(when(g.lastOk))}` : ''}.</p>`
        : `<p><b>${esc(GH[g.state] ?? g.state)}</b>, first seen ${esc(when(g.since))}.${g.waiting && g.until ? ` gh calls wait until ${esc(clock(g.until))}.` : ''}</p>
           <p class="hint">${esc(GH_FIX[g.state] ?? '')} ${g.lastOk ? `Pull request states shown are from the last call that worked, ${esc(when(g.lastOk))}.` : 'No gh call has worked since the daemon started, so pull request states shown are from before.'}</p>
           ${g.error ? `<pre class="bg-error">${esc(g.error)}</pre>` : ''}`;
    const jobs = bg?.jobs ?? [];
    body.innerHTML = `
      <div class="issues-head"><h2>Background</h2><span class="hint">What runs without you, and what went wrong</span><span class="spacer"></span><button class="small head-close" data-bg="close" title="Close (Esc)">Close</button></div>
      <div class="issues-scroll">
        <h3>GitHub</h3>${ghHtml}
        <h3>Background jobs</h3>
        ${jobs.length
          ? `<ul class="bg-jobs">${jobs.map((j) => `<li data-bg-job="${esc(j.area)}"><b>${esc(j.area)}</b> failed ${j.count === 1 ? 'once' : `${j.count} times`}, last ${esc(when(j.last))}<pre class="bg-error">${esc(j.message)}</pre></li>`).join('')}</ul>
             <p class="hint">Kept for an hour after the last failure. The daemon's log has each one too.</p>`
          : '<p class="hint">Nothing failed in the last hour.</p>'}
      </div>`;
  }

  async function load() {
    try {
      bg = await api('GET', '/background');
    } catch {}
    drawChip();
    if (dialog.open) draw();
  }

  chip.onclick = () => {
    dialog.showModal();
    draw();
    load();
  };
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-bg="close"]')) dialog.close();
  });
  // A job is let go an hour after it last failed: read again now and then while some are shown.
  setInterval(() => bg?.jobs?.length && load(), 5 * 60_000);

  return {
    /** From the events stream (its snapshot, and each change). */
    set(next) {
      bg = next ?? null;
      drawChip();
      if (dialog.open) draw();
    },
    load,
  };
}
