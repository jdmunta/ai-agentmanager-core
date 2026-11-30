// Ready worktrees for one project (src/ready.js): the setup command each new agent's worktree
// gets before the agent starts, and one worktree kept checked out and set up ahead.

export function initReady({ api, esc, ago, toast }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'ready-dialog' });
  document.body.append(dialog);
  let shortcut = null;

  const stateLine = (p) => {
    if (!p.spare) return '';
    const r = p.ready ?? { state: 'none' };
    if (r.state === 'ready') return `<p class="hint">One is ready (from ${esc(r.base ?? 'the base')}, made ${esc(ago(r.since))}): the next agent starts in it.</p>`;
    if (r.state === 'making') return '<p class="hint">Making one ready now…</p>';
    return "<p class=\"hint\">None ready yet: one is made after this project's next agent gets its worktree (not while on hold).</p>";
  };

  const render = (p) => {
    dialog.innerHTML = `
      <form method="dialog" class="ready-form">
        <button type="button" class="dialog-x" data-ready-close aria-label="Close" title="Close">×</button>
        <h2>Ready worktrees · ${esc(p.name)}</h2>
        <p class="hint">So its agents start on the work, not on installs. Files your checkout's <code>.worktreeinclude</code> names (gitignore patterns, like <code>.env</code>) are copied into each new worktree when git ignores them, and <code>node_modules</code> is cloned from your checkout when the lockfile matches (copy-on-write: instant, no extra disk).</p>
        <label>Setup command <input name="setup" value="${esc(p.setup ?? '')}" placeholder="npm ci" autocomplete="off" spellcheck="false" data-no-dictate></label>
        <p class="hint">Runs in each new worktree before its agent starts, on this computer with your rights. Its output goes to the agent's setup log; if it fails, the agent starts anyway and is told.</p>
        <label class="check"><input type="checkbox" name="spare" ${p.spare ? 'checked' : ''}> Keep one worktree ready for the next agent</label>
        <p class="hint">Checked out, copied and set up ahead, so the next agent starts in seconds. It is moved to the latest base when taken, and set up again only if a lockfile changed. Takes the disk space of one more worktree.</p>
        ${stateLine(p)}
        <h3>Network</h3>
        <label>Hosts its agents' commands may reach <input name="network" value="${esc((p.network?.allow ?? []).join(', '))}" placeholder="github.com, registry.npmjs.org, *.pypi.org" autocomplete="off" spellcheck="false" data-no-dictate></label>
        <label class="check"><input type="checkbox" name="strict" ${p.network?.strict ? 'checked' : ''}> Refuse any other host (otherwise the agent asks you, in the inbox)</label>
        <p class="hint">Empty: no limits. With a list, Claude Code agents run their shell commands in Claude Code's sandbox (macOS and Linux); Agent Manager and the agent's own ports stay reachable. Other engines aren't limited.</p>
        <div class="actions"><button class="primary" value="save">Save</button></div>
      </form>`;
  };

  const open = async (sc) => {
    shortcut = sc;
    const p = (await api('GET', '/projects')).find((x) => x.shortcut === sc);
    if (!p) return toast(`No project "${sc}"`);
    render(p);
    dialog.showModal();
  };

  dialog.addEventListener('click', (e) => e.target.closest('[data-ready-close]') && dialog.close());
  dialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const p = await api('PATCH', `/projects/${encodeURIComponent(shortcut)}`, { setup: f.setup.value.trim(), spare: f.spare.checked, network: { allow: f.network.value, strict: f.strict.checked } });
      dialog.close();
      toast(p.setup || p.spare ? `${p.name}: new worktrees are made ready${p.spare ? ', and one is kept ready' : ''}` : `${p.name}: no setup command`);
    } catch (err) {
      toast(err.message, 5000);
    }
  });

  return { open };
}
