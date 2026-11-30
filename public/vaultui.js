// ☰ → Secrets: what is kept (src/vault.js), which agents and projects may read each, when it was
// last read; add one, or remove one. Never shows a value.

export function initVault({ api, esc, ago, toast, onChange = () => {} }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'vault-dialog' });
  document.body.append(dialog);

  const render = (r) => {
    const row = (s) => `<li>
      <div><code>${esc(s.name)}</code> ${s.hasValue ? '' : '<span class="tag">no value</span>'}</div>
      <div class="hint">${s.agents.length ? `${s.agents.length} agent${s.agents.length === 1 ? '' : 's'}` : 'no agents'}${s.projects.length ? ` · ${s.projects.length} project${s.projects.length === 1 ? '' : 's'}` : ''} · ${s.usedAt ? `last read ${esc(ago(s.usedAt))}` : 'never read'}</div>
      <button type="button" class="small" data-vault-rm="${esc(s.name)}">Remove</button>
    </li>`;
    dialog.innerHTML = `<form method="dialog" class="vault-form">
      <button type="button" class="dialog-x" data-vault-close aria-label="Close" title="Close">×</button>
      <h2>Secrets</h2>
      <p class="hint">Keys and tokens agents asked for by name and you gave. Kept in ${esc(r.kept)}, never in a repository or a chat; an agent reads one only when you allowed it, inside its commands, on this computer.</p>
      ${r.secrets.length ? `<ul class="vault-list">${r.secrets.map(row).join('')}</ul>` : '<p class="hint">None yet. When an agent needs one, it asks in the inbox.</p>'}
      <h3>Add one</h3>
      <div class="vault-add"><input name="name" placeholder="NAME_LIKE_THIS" autocomplete="off" autocapitalize="characters" spellcheck="false"><input name="value" type="password" placeholder="Value" autocomplete="off"><button type="button" class="small" data-vault-add>Keep</button></div>
      <p class="hint">Allow it for an agent or a project from that agent's ask, or with <code>agentmgr secret allow NAME &lt;agent&gt; [--project]</code>.</p>
    </form>`;
  };

  const open = async () => {
    try {
      render(await api('GET', '/vault'));
      if (!dialog.open) dialog.showModal();
    } catch (e) {
      toast(e.message, 5000);
    }
  };

  dialog.addEventListener('click', async (e) => {
    if (e.target.closest('[data-vault-close]')) return dialog.close();
    const rm = e.target.closest('[data-vault-rm]')?.dataset.vaultRm;
    try {
      if (rm) {
        await api('DELETE', `/vault/${encodeURIComponent(rm)}`);
        toast(`${rm} removed`);
      } else if (e.target.closest('[data-vault-add]')) {
        const f = dialog.querySelector('form');
        await api('PUT', `/vault/${encodeURIComponent(f.name.value.trim())}`, { value: f.value.value });
        toast(`${f.name.value.trim()} kept`);
      } else return;
      onChange();
      open();
    } catch (err) {
      toast(err.message, 5000);
    }
  });

  return { open };
}
