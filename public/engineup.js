// The engines in About: each engine command's version (Claude Code, Codex…), whether a newer one is
// out, and Update, which runs the engine's own update the way it was installed (Homebrew, npm or
// its installer) on the computer. Agents already running keep their version until restarted.

export function initEngineUpdates({ api, esc, toast, $, restart }) {
  const box = $('#about-engines');
  let rows = [];
  let timer = null;

  const line = (r) => {
    const job = r.job;
    const version = r.current ? `<b>${esc(r.current)}</b>` : '<span class="hint">version unknown</span>';
    let state = '';
    let action = '';
    if (job?.step === 'install') state = `<span class="hint">Updating… <code>${esc(job.command)}</code></span>`;
    else if (job?.step === 'failed') state = `<span class="error">Update failed: ${esc(job.error)}</span>`;
    else if (job?.step === 'done') {
      state = job.to && job.to !== job.from ? `<span class="ok">Updated ${esc(job.from ?? '')} → ${esc(job.to)}</span>` : `<span class="hint">No newer version${r.via ? ` from ${esc(r.via)}` : ''} yet</span>`;
      if (r.stale.length) {
        state += `<span class="hint"> · ${r.stale.length} running agent${r.stale.length === 1 ? '' : 's'} still on the old version until restarted (${esc(r.stale.map((a) => a.name).join(', ').slice(0, 160))})</span>`;
        action = '<button type="button" class="small" data-eng-restart>Restart Agent Manager</button>';
      }
    } else if (r.newer) state = `<span class="warn">${esc(r.latest)} is out</span>`;
    else if (r.latest) state = '<span class="hint">newest</span>';
    if (!action && r.canUpdate && job?.step !== 'install' && (r.newer || job?.step === 'failed')) {
      action = `<button type="button" class="small primary" data-eng-update="${esc(r.id)}" title="Runs ${esc(r.command)} on this computer">Update</button>`;
    }
    const how = r.canUpdate ? `<span class="hint">via ${esc(r.via)}</span>` : '<span class="hint">update it the way you installed it</span>';
    return `<li><span class="eng-name">${esc(r.label)}</span> ${version} ${state} ${how} ${action}</li>`;
  };

  const draw = () => {
    box.innerHTML = rows.length
      ? `<h3>Engines</h3><ul class="eng-list">${rows.map(line).join('')}</ul>
         <p class="hint">New agents start on an updated engine; running ones keep theirs until they or Agent Manager restart. <button type="button" class="link" data-eng-refresh>Check again</button></p>`
      : '';
  };

  const load = async (fresh = false) => {
    try {
      rows = await api('GET', `/engines/versions${fresh ? '?fresh=1' : ''}`);
    } catch {
      rows = []; // an older daemon has no versions
    }
    draw();
    const busy = rows.some((r) => r.job?.step === 'install');
    clearTimeout(timer);
    if (busy && box.closest('dialog')?.open) timer = setTimeout(() => load(), 2000);
  };

  box.addEventListener('click', async (e) => {
    const id = e.target.closest('[data-eng-update]')?.dataset.engUpdate;
    if (id) {
      try {
        const r = await api('POST', `/engines/${encodeURIComponent(id)}/update`);
        toast(`Updating: ${r.command}`);
      } catch (err) {
        toast(err.message, 6000);
      }
      return load();
    }
    if (e.target.closest('[data-eng-restart]')) return restart();
    if (e.target.closest('[data-eng-refresh]')) {
      box.querySelector('[data-eng-refresh]').textContent = 'Checking…';
      return load(true);
    }
  });

  return { load };
}
