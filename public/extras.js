// Skills and MCP servers given to one agent (src/attach.js): what it has, and adding more while it
// works. A skill is told to it at once; an MCP server loads when its session restarts (resumed).

export function initExtras({ api, esc, toast, $, getAgent, upsert }) {
  const dlg = $('#attach-dialog');
  const f = $('#attach-form');
  let agentId = null;

  function render() {
    const a = getAgent(agentId);
    if (!a) return;
    const has = a.attached ?? { skills: [], servers: [] };
    const claude = (a.engine ?? 'claude') === 'claude';
    $('#attach-title').textContent = `Skills and MCP servers: ${a.name}`;
    $('#attach-list').innerHTML =
      [
        ...(has.skills ?? []).map((s) => `<li><span class="tag">skill</span> <b>${esc(s.name)}</b> <span class="hint">${esc(s.description ?? '')} · from ${esc(s.source ?? '')}</span> <button type="button" class="link" data-detach="skill" data-name="${esc(s.name)}">Remove</button></li>`),
        ...(has.servers ?? []).map((s) => `<li><span class="tag">MCP</span> <b>${esc(s.name)}</b> <span class="hint">${esc(s.target ?? '')}</span> <button type="button" class="link" data-detach="mcp" data-name="${esc(s.name)}">Remove</button></li>`),
      ].join('') || '<li class="hint">None of its own yet: it has what Claude Code has in its folder (see MCP tools).</li>';
    f.mcp.disabled = !claude;
    f.mcp.placeholder = claude ? '~/Shared/mcp/jira.json' : 'MCP servers can be attached to Claude Code agents only';
    $('#attach-restart-row').hidden = !claude;
  }

  function open(id) {
    agentId = id;
    f.reset();
    $('#attach-error').hidden = true;
    render();
    dlg.showModal();
  }

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button.primary');
    btn.disabled = true;
    try {
      const r = await api('POST', `/agents/${agentId}/extras`, { skills: f.skills.value || undefined, mcp: f.mcp.value || undefined, restart: f.restart.checked });
      const a = getAgent(agentId);
      if (a) upsert({ ...a, attached: r.attached });
      f.skills.value = '';
      f.mcp.value = '';
      render();
      toast(r.restarted ? 'Attached; its session restarted with them' : r.restartNeeded ? 'Attached; the MCP servers load when its session next starts' : r.told ? 'Attached; told the agent about the skills' : 'Attached; it gets them when it starts');
    } catch (err) {
      $('#attach-error').hidden = false;
      $('#attach-error').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
  $('#attach-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-detach]');
    if (!b) return;
    try {
      const r = await api('DELETE', `/agents/${agentId}/extras/${b.dataset.detach}/${encodeURIComponent(b.dataset.name)}`);
      const a = getAgent(agentId);
      if (a) upsert({ ...a, attached: r.attached });
      render();
      toast('Removed; from its next start');
    } catch (err) {
      toast(`Error: ${err.message}`, 5000);
    }
  });
  $('#attach-cancel').onclick = () => dlg.close();
  return { open };
}
