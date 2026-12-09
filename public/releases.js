// Releases, in Plan: each project's next version (src/releases.js). Plan drafts the notes and the
// version from what merged since the last release; you change them and press Start, which is your
// approval for the rest: the release pull request, its checks (cancelled or failed ones run again),
// merge, tag, GitHub release and your publish command, then npm checked until it is the latest.

const STATE = { planned: 'Planned', opening: 'Opening its pull request…', checks: 'Waiting for the checks…', merging: 'Merging…', tagging: 'Tagging…', publishing: 'Publishing…', verifying: 'Waiting for npm…', waiting: 'Waiting for you', failed: 'Failed', done: 'Released' };

export function initReleases({ api, esc, ago, toast, redraw }) {
  let data = null;
  let busy = null; // the project being planned
  let again = null;

  async function load() {
    try {
      data = await api('GET', '/releases');
    } catch (e) {
      toast?.(e.message, 5000);
    }
    redraw();
    // One under way moves on in the daemon: look again now and then.
    clearTimeout(again);
    if (data?.projects.some((p) => p.release && !['planned', 'waiting', 'failed', 'done'].includes(p.release.state))) again = setTimeout(load, 15_000);
  }

  const link = (url, label) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>` : '');

  function steps(r) {
    const at = data.steps.findIndex(([k]) => k === (['waiting', 'failed'].includes(r.state) ? r.step : r.state));
    return `<ol class="rel-steps">${data.steps
      .map(([k, label], i) => {
        const cls = r.state === 'done' || i < at ? 'passed' : i === at ? (['waiting', 'failed'].includes(r.state) ? 'failed' : 'pending') : '';
        const icon = cls === 'passed' ? '✓' : cls === 'failed' ? '✗' : cls === 'pending' ? '…' : '○';
        const extra =
          k === 'opening' && r.pr ? ` ${link(r.pr.url, `#${r.pr.number}`)}` : k === 'checks' && r.checks?.total ? ` <span class="hint">${r.checks.state === 'running' ? `${r.checks.running} of ${r.checks.total} running` : `${r.checks.total - r.checks.failed.length} of ${r.checks.total} passed`}${Object.keys(r.reruns ?? {}).length ? ` · ${Object.values(r.reruns).reduce((a, b) => a + b, 0)} run again` : ''}</span>` : k === 'tagging' && r.releaseUrl ? ` ${link(r.releaseUrl, r.tag ?? 'release')}` : k === 'verifying' && r.npm ? ` <span class="hint">${esc(r.npm.name)}: latest ${esc(r.npm.latest ?? '…')}${r.state === 'verifying' ? '. If npm asks for your second factor, approve it there' : ''}</span>` : '';
        return `<li class="${cls}"><span class="icon">${icon}</span><span>${esc(label)}${extra}</span></li>`;
      })
      .join('')}</ol>`;
  }

  function settingsHtml(p) {
    const s = p.settings;
    return `<details class="rel-settings"><summary class="hint">Settings: ${s.publish ? `publish with <code>${esc(s.publish)}</code>` : 'nothing published'} · ${esc(s.mergeMethod)}${s.labels.length ? ` · labels ${esc(s.labels.join(', '))}` : ''}</summary>
      <form class="plan-form" data-rel-settings="${esc(p.project)}">
        <label>Publish command <input name="publish" value="${esc(s.publish)}" placeholder="npm publish (empty: GitHub release only)" maxlength="300" /></label>
        <label>Labels on the pull request <input name="labels" value="${esc(s.labels.join(', '))}" placeholder="full-ci" /></label>
        <label>Merge <select name="mergeMethod">${['merge', 'squash', 'rebase'].map((m) => `<option ${m === s.mergeMethod ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        <label>Tag prefix <input name="tagPrefix" value="${esc(s.tagPrefix)}" maxlength="10" size="4" /></label>
        <label>Changelog <input name="changelog" value="${esc(s.changelog)}" placeholder="CHANGELOG.md (empty: none)" /></label>
        <button class="small">Save</button>
      </form></details>`;
  }

  function projectHtml(p) {
    const r = p.release;
    const last = p.last ? `<span class="hint">Last: ${esc(p.last.version)} ${p.last.releaseUrl ? link(p.last.releaseUrl, 'release') : ''} · ${ago(p.last.doneAt)}</span>` : '';
    const head = `<div class="rv-row"><b>${esc(p.name)}</b> ${r ? `<span class="verdict ${r.state === 'done' ? 'complete' : ['failed', 'waiting'].includes(r.state) ? 'not_done' : 'partial'}">${esc(r.version)} · ${esc(STATE[r.state] ?? r.state)}</span>` : last}<span class="spacer"></span>
      ${!r || r.state === 'done' ? `<button class="small" data-rel="plan" data-p="${esc(p.project)}" ${busy ? 'disabled' : ''} title="Read what merged since the last release and draft the notes and the version">${busy === p.project ? 'Planning…' : 'Plan a release'}</button>` : ''}</div>`;
    if (!r) return `<section class="rel">${head}${settingsHtml(p)}</section>`;
    if (r.state === 'planned') {
      return `<section class="rel">${head}
        <form class="plan-form rel-plan" data-rel-plan="${esc(p.project)}">
          <label>Version <input name="version" value="${esc(r.version)}" size="10" required /></label>
          <span class="hint">after ${esc(r.prev ?? 'nothing yet')} · ${esc(r.bump)} · ${r.prs.length} pull request${r.prs.length === 1 ? '' : 's'}, ${r.commits} commit${r.commits === 1 ? '' : 's'}${r.by ? ` · notes by ${esc(r.by)}` : ''}</span>
          <textarea name="notes" rows="8" aria-label="Release notes">${esc(r.notes)}</textarea>
          <div class="rv-row"><button type="submit" class="small">Save</button><span class="spacer"></span>
            <button type="button" class="small ghost" data-rel="cancel" data-p="${esc(p.project)}">Discard</button>
            <button type="button" class="small primary" data-rel="start" data-p="${esc(p.project)}" title="Your approval: open the release pull request, merge it when the checks pass, tag it, make the GitHub release${p.settings.publish ? ` and run ${esc(p.settings.publish)}` : ''}">Start release</button></div>
        </form>
        <p class="hint">Start opens the release pull request on ${esc(r.base)}${p.settings.labels.length ? ` with ${esc(p.settings.labels.join(', '))}` : ''}, runs cancelled or failed checks again (${p.settings.maxReruns} times at most), merges it (${esc(p.settings.mergeMethod)}), tags ${esc(p.settings.tagPrefix)}${esc(r.version)}, makes the GitHub release${p.settings.publish ? ` and runs <code>${esc(p.settings.publish)}</code>` : ''}. Your folders are not touched.</p>
        ${settingsHtml(p)}</section>`;
    }
    const actions = [
      ['waiting', 'failed'].includes(r.state) ? `<button class="small primary" data-rel="retry" data-p="${esc(p.project)}">Retry</button>` : '',
      r.state === 'done' ? `<button class="small ghost" data-rel="cancel" data-p="${esc(p.project)}" title="Clear it from here">Clear</button>` : `<button class="small ghost" data-rel="cancel" data-p="${esc(p.project)}" title="${r.mergedAt ? 'Stop here; nothing is undone' : 'Stop, and close its pull request'}">Cancel</button>`,
    ].join('');
    return `<section class="rel">${head}${steps(r)}
      ${r.error ? `<p class="hint warn">${esc(r.error)}</p>` : ''}
      ${r.log?.length ? `<details><summary class="hint">What happened (${r.log.length})</summary><ul class="rel-log">${r.log.map((l) => `<li><span class="hint">${esc(ago(l.at))}</span> ${esc(l.text)}</li>`).join('')}</ul></details>` : ''}
      <div class="rv-row"><span class="spacer"></span>${actions}</div></section>`;
  }

  function html() {
    if (!data) return '<p class="hint">Loading…</p>';
    if (!data.projects.length) return '<p class="hint">No projects yet. A project appears here once an agent has worked in it, or you add one.</p>';
    return `<p class="hint">From what merged since the last release to the new version on the registry. You approve once, with Start.</p>${data.projects.map(projectHtml).join('')}`;
  }

  const send = async (fn, done) => {
    try {
      await fn();
      if (done) toast?.(done, 3000);
    } catch (e) {
      toast?.(e.message, 6000);
    }
    await load();
  };

  function click(e) {
    const b = e.target.closest('[data-rel]');
    if (!b) return false;
    const p = encodeURIComponent(b.dataset.p);
    const what = b.dataset.rel;
    if (what === 'plan') {
      busy = b.dataset.p;
      redraw(true);
      send(() => api('POST', `/releases/${p}/plan`, {}), 'Planned: check the version and the notes').finally(() => ((busy = null), redraw(true)));
    } else if (what === 'start') send(() => api('POST', `/releases/${p}/start`), 'Release started');
    else if (what === 'retry') send(() => api('POST', `/releases/${p}/retry`), 'Trying again');
    else if (what === 'cancel') send(() => api('DELETE', `/releases/${p}`));
    return true;
  }

  function submit(e) {
    const f = e.target;
    if (f.matches('[data-rel-plan]')) {
      e.preventDefault();
      send(() => api('PUT', `/releases/${encodeURIComponent(f.dataset.relPlan)}`, { version: f.elements.version.value, notes: f.elements.notes.value }), 'Saved');
      return true;
    }
    if (f.matches('[data-rel-settings]')) {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      send(() => api('PUT', `/releases/${encodeURIComponent(f.dataset.relSettings)}/settings`, v), 'Settings saved');
      return true;
    }
    return false;
  }

  return { html, click, submit, load };
}
