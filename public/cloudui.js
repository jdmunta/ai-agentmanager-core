// ☰ → Cloud runs (src/cloud.js): agents on GitHub Actions, so work goes on while this computer is
// off. Per project: set up (the token as a repository secret, the workflow in a pull request to
// merge); start a run; follow runs, read their briefs, open their pull requests, continue here.

export function initCloud({ api, esc, ago, toast, projects }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'cloud-dialog' });
  document.body.append(dialog);
  let runs = [];
  let status = null; // the chosen project's setup

  const word = { queued: 'Queued', in_progress: 'Running', collecting: 'Finishing', completed: 'Finished', failed: 'Failed', cancelled: 'Cancelled', waiting: 'Waiting', requested: 'Queued', pending: 'Queued' };
  const runRow = (r) => `<li>
    <div><b>${esc(word[r.status] ?? r.status)}</b>${r.outcome ? ` · ${esc(r.outcome)}` : ''} <span class="hint">${esc(r.slug)} · ${esc(ago(r.at))}</span></div>
    <div class="cloud-intent">${esc(r.intent.length > 200 ? `${r.intent.slice(0, 200)}…` : r.intent)}</div>
    <div class="cloud-links">${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">The run</a>` : ''}${r.pr ? ` · <a href="${esc(r.pr)}" target="_blank" rel="noopener">Pull request</a>` : ''}${r.result && !r.pr ? ` · <span class="hint">${esc(r.result)}</span>` : ''}</div>
    ${r.brief ? `<details><summary>Its brief</summary><pre class="proof-out">${esc(r.brief)}</pre></details>` : ''}
    ${['completed', 'failed'].includes(r.status) && !r.continuedBy ? `<button type="button" class="small" data-cloud-continue="${esc(r.id)}">Continue here</button>` : ''}
  </li>`;

  const render = () => {
    const list = projects();
    dialog.innerHTML = `<form method="dialog" class="cloud-form">
      <button type="button" class="dialog-x" data-cloud-close aria-label="Close" title="Close">×</button>
      <h2>Cloud runs</h2>
      <p class="hint">An agent on GitHub's machines (GitHub Actions), so the work goes on while this computer is off. Its result comes back as a branch and a pull request, with its brief; <b>Continue here</b> starts an agent on it. Runs use the repository's Actions minutes.</p>
      <label>Project <select name="project"><option value="">Choose…</option>${list.map((p) => `<option value="${esc(p.shortcut)}">${esc(p.name)} (${esc(p.shortcut)})</option>`).join('')}</select></label>
      <div class="cloud-status hint">${status ? (status.error ? esc(status.error) : status.ready ? `${esc(status.slug)}: ready.` : `${esc(status.slug)}: ${status.workflow ? '' : status.setupPr ? `merge <a href="${esc(status.setupPr)}" target="_blank" rel="noopener">the setup pull request</a> to turn it on. ` : 'not set up. '}${status.secret === false ? 'The Claude token secret is missing. ' : ''}<button type="button" class="small" data-cloud-setup>${status.setupPr ? 'Set up again' : 'Set up'}</button>`) : ''}</div>
      <label>Request <textarea name="intent" rows="3" placeholder="What the agent should do"></textarea></label>
      <div class="dialog-actions"><button type="button" class="small primary" data-cloud-run ${status?.ready ? '' : 'disabled'}>Start in the cloud</button></div>
      <h3>Runs</h3>
      ${runs.length ? `<ul class="cloud-runs">${runs.map(runRow).join('')}</ul>` : '<p class="hint">None yet.</p>'}
    </form>`;
  };

  const load = async () => {
    try {
      runs = await api('GET', '/cloud/runs');
    } catch {
      runs = [];
    }
    return runs;
  };

  dialog.addEventListener('change', async (e) => {
    if (e.target.name !== 'project') return;
    const sc = e.target.value;
    status = null;
    render();
    dialog.querySelector('[name=project]').value = sc;
    if (!sc) return;
    status = await api('GET', `/cloud/status/${encodeURIComponent(sc)}`).catch((err) => ({ error: err.message }));
    const keep = dialog.querySelector('[name=intent]').value;
    render();
    dialog.querySelector('[name=project]').value = sc;
    dialog.querySelector('[name=intent]').value = keep;
  });

  dialog.addEventListener('click', async (e) => {
    if (e.target.closest('[data-cloud-close]')) return dialog.close();
    const f = dialog.querySelector('form');
    const sc = f.project.value;
    const btn = e.target.closest('button');
    try {
      if (e.target.closest('[data-cloud-setup]')) {
        btn.disabled = true;
        btn.textContent = 'Setting up…';
        status = await api('POST', `/cloud/setup/${encodeURIComponent(sc)}`);
        toast(status.workflow ? 'Ready for cloud runs' : 'Token set; merge the setup pull request to turn cloud runs on', 6000);
      } else if (e.target.closest('[data-cloud-run]')) {
        btn.disabled = true;
        const r = await api('POST', '/cloud/runs', { project: sc, intent: f.intent.value });
        toast(`Started in the cloud (${r.slug})`);
        f.intent.value = '';
        await load();
      } else if (e.target.closest('[data-cloud-continue]')) {
        const a = await api('POST', `/cloud/runs/${e.target.closest('[data-cloud-continue]').dataset.cloudContinue}/continue`);
        toast(`${a.name} continues it here`);
        await load();
      } else return;
    } catch (err) {
      toast(err.message, 6000);
    }
    render();
    dialog.querySelector('[name=project]').value = sc;
  });

  return {
    load,
    runs: () => runs,
    async open() {
      status = null;
      await load();
      render();
      dialog.showModal();
    },
  };
}
