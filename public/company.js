// For a company, in Settings: its model gateway (src/gateway.js), AI Agent Manager as an MCP server
// (src/mcpserver.js) and outgoing webhooks (src/outhooks.js). Each acts at once through its own
// button. Keys and secrets go into the vault, never into config.json, and are never shown back.

export function initCompany({ api, $, esc, toast }) {
  const box = $('#company-body');
  let gw = null;
  let mcp = null;
  let hooks = null;
  let token = null; // a new MCP token, shown once
  let problem = null;

  let loading = 0; // a late answer from an earlier opening doesn't overwrite a newer one
  async function load() {
    const n = ++loading;
    try {
      const got = await Promise.all([api('GET', '/gateway'), api('GET', '/mcp-server'), api('GET', '/webhooks/out')]);
      if (n !== loading) return;
      [gw, mcp, hooks] = got;
      problem = null;
    } catch (e) {
      if (n !== loading) return;
      problem = e.message;
    }
    draw();
  }

  const val = (name) => box.querySelector(`[name="${name}"]`)?.value.trim() ?? '';
  // A secret's value typed here goes into the vault under its name (PUT /vault/:name), then is cleared.
  async function storeSecret(nameField, valueField) {
    const name = val(nameField);
    const value = box.querySelector(`[name="${valueField}"]`)?.value ?? '';
    if (!value) return;
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(name)) throw new Error('Name the secret in capitals, like ACME_LLM_KEY, to keep its value in the vault');
    await api('PUT', `/vault/${encodeURIComponent(name)}`, { value });
    box.querySelector(`[name="${valueField}"]`).value = '';
  }

  function gatewayHtml() {
    const c = gw?.claude;
    const on = gw?.enabled;
    const p = c?.provider ?? 'anthropic';
    const keyNote = (name, there) => (name ? ` · key <code>${esc(name)}</code> ${there ? '<span class="ok">in the vault</span>' : '<span class="warn">not in the vault</span>'}` : '');
    return `<div class="company-part" data-company="gateway">
      <h4>Model gateway</h4>
      <p class="hint">${on ? `<b>On</b>: ${c ? `Claude Code through ${esc(c.provider)}${c.baseUrl ? ` at <code>${esc(c.baseUrl)}</code>` : ''}${keyNote(c.keySecret, c.keyThere)}` : ''}${gw.codex ? `${c ? '; ' : ''}Codex through <code>${esc(gw.codex.baseUrl)}</code>${keyNote(gw.codex.keySecret, gw.codex.keyThere)}` : ''}. Sets ${gw.vars.map((v) => `<code>${esc(v)}</code>`).join(', ')}.` : 'Off: agents use Claude Code and Codex as they are set up here.'} Every agent and the app's own model calls go through it, from when it is set.</p>
      <div class="company-grid">
        <label>Kind <select name="gwProvider"><option value="anthropic" ${p === 'anthropic' ? 'selected' : ''}>A gateway speaking Anthropic's API</option><option value="bedrock" ${p === 'bedrock' ? 'selected' : ''}>Amazon Bedrock</option><option value="vertex" ${p === 'vertex' ? 'selected' : ''}>Google Vertex AI</option></select></label>
        <label>Address <input name="gwUrl" value="${esc(c?.baseUrl ?? '')}" placeholder="https://llm.acme.internal/anthropic" autocapitalize="none" spellcheck="false" /></label>
        <label>Key's name in the vault <input name="gwKeyName" value="${esc(c?.keySecret ?? '')}" placeholder="ACME_LLM_KEY" autocapitalize="characters" spellcheck="false" /></label>
        <label>Key <span class="hint">(only to set or change it)</span><input name="gwKey" type="password" autocomplete="new-password" /></label>
        <label>Region <span class="hint">(Bedrock, Vertex)</span><input name="gwRegion" value="${esc(c?.region ?? '')}" placeholder="us-west-2" /></label>
        <label>Project <span class="hint">(Vertex)</span><input name="gwProject" value="${esc(c?.project ?? '')}" /></label>
        <label>Models <span class="hint">opus=…, sonnet=…, haiku=…</span><input name="gwModels" value="${esc(Object.entries(c?.models ?? {}).map(([k, v]) => `${k}=${v}`).join(', '))}" placeholder="sonnet=acme-claude-sonnet" spellcheck="false" /></label>
        <label>Headers <span class="hint">Name: value, one a line; value secret:NAME from the vault</span><textarea name="gwHeaders" rows="2" spellcheck="false">${esc(Object.entries(c?.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n'))}</textarea></label>
      </div>
      <div class="company-actions"><button type="button" class="small primary" data-gw="save">${on ? 'Save gateway' : 'Use this gateway'}</button>${on ? '<button type="button" class="small" data-gw="test" title="A one-word answer through the gateway">Test</button><button type="button" class="small ghost" data-gw="off">Turn off</button>' : ''}<span class="hint" data-gw-result></span></div>
    </div>`;
  }

  function mcpHtml() {
    const cmd = token ? `claude mcp add --transport http agentmanager ${mcp.url} --header "Authorization: Bearer ${token}"` : '';
    return `<div class="company-part" data-company="mcp">
      <h4>MCP server</h4>
      <p class="hint">Your company's AI assistant, an IDE or other agents see and start agents here: ${(mcp?.tools ?? []).map((t) => `<code>${esc(t)}</code>`).join(', ')}. Decisions stay with you. On this computer a client runs <code>agentmgr mcp-server</code>; over HTTP it needs a token. HTTP: ${mcp?.enabled ? `<b>on</b> at <code>${esc(mcp.url)}</code>` : 'off'}.</p>
      ${token ? `<div class="company-token"><p><b>Token, shown once:</b> <code data-mcp-token>${esc(token)}</code> <button type="button" class="small" data-mcp="copy">Copy</button></p><p class="hint">For Claude Code: <code>${esc(cmd)}</code> <button type="button" class="small ghost" data-mcp="copy-cmd">Copy</button></p></div>` : ''}
      <div class="company-actions"><button type="button" class="small ${mcp?.enabled ? '' : 'primary'}" data-mcp="token" title="${mcp?.enabled ? 'A new token: the old one stops working' : 'Turn on the HTTP address and make a token'}">${mcp?.enabled ? 'New token' : 'Turn on with a token'}</button>${mcp?.enabled ? '<button type="button" class="small ghost" data-mcp="off">Turn off</button>' : ''}</div>
    </div>`;
  }

  function hooksHtml() {
    const list = hooks?.hooks ?? [];
    const last = (id) => hooks.recent.find((r) => r.hook === id);
    return `<div class="company-part" data-company="hooks">
      <h4>Outgoing webhooks</h4>
      <p class="hint">What happens here, posted to your systems as it happens, signed with the secret you name. Events: ${['agent.pr', 'agent.merge', 'agent.attention', 'agent.created', 'skill.*', '*'].map((e) => `<code>${e}</code>`).join(', ')}…${hooks?.allowedHosts?.length ? ` Only to ${hooks.allowedHosts.map(esc).join(', ')}.` : ''}</p>
      ${list.length ? `<ul class="company-hooks">${list
        .map((h) => {
          const l = last(h.id);
          return `<li data-hook="${esc(h.id)}"><div><b>${esc(h.name)}</b> <code>${esc(h.url)}</code></div><div class="hint">${h.events.map(esc).join(', ')} · ${h.secret ? `signed with <code>${esc(h.secret)}</code>${h.secretThere ? '' : ' <span class="warn">not in the vault</span>'}` : '<span class="warn">not signed</span>'}${l ? ` · last: ${esc(l.event)} ${l.error ? `<span class="warn">${esc(l.error)}</span>` : `<span class="ok">HTTP ${l.status}</span>`}` : ''}</div>
            <div class="company-actions"><label class="check"><input type="checkbox" data-hook-on ${h.enabled ? 'checked' : ''} /> On</label><button type="button" class="small" data-hook-act="test">Test</button><button type="button" class="small ghost" data-hook-act="rm">Remove</button></div></li>`;
        })
        .join('')}</ul>` : ''}
      <div class="company-grid">
        <label>Address <input name="hookUrl" placeholder="https://hooks.acme.internal/agentmanager" autocapitalize="none" spellcheck="false" /></label>
        <label>Events <input name="hookEvents" value="agent.pr, agent.merge, agent.attention" spellcheck="false" /></label>
        <label>Secret's name in the vault <input name="hookSecretName" placeholder="ACME_HOOK_SECRET" autocapitalize="characters" spellcheck="false" /></label>
        <label>Secret <span class="hint">(only to set or change it)</span><input name="hookSecret" type="password" autocomplete="new-password" /></label>
      </div>
      <div class="company-actions"><button type="button" class="small primary" data-hook-add>Add webhook</button></div>
    </div>`;
  }

  function draw() {
    if (problem) return (box.innerHTML = `<p class="hint warn">${esc(problem)}</p>`);
    if (!gw) return (box.innerHTML = '<p class="hint">Loading…</p>');
    box.innerHTML = gatewayHtml() + mcpHtml() + hooksHtml();
  }

  const act = async (fn) => {
    try {
      await fn();
    } catch (e) {
      toast(e.message, 7000);
    }
  };

  box.addEventListener('click', (e) => {
    const t = e.target;
    const gwAct = t.closest('[data-gw]')?.dataset.gw;
    if (gwAct === 'save')
      return act(async () => {
        await storeSecret('gwKeyName', 'gwKey');
        const headers = Object.fromEntries(val('gwHeaders').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const i = l.indexOf(':');
          if (i < 1) throw new Error(`A header is "Name: value": ${l}`);
          return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
        }));
        const models = Object.fromEntries(val('gwModels').split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split('=').map((y) => y.trim())));
        const claude = { provider: val('gwProvider'), baseUrl: val('gwUrl') || undefined, keySecret: val('gwKeyName') || undefined, headers, models, region: val('gwRegion') || undefined, project: val('gwProject') || undefined };
        // The Codex part, if one was set from the CLI, is kept.
        gw = await api('PUT', '/gateway', { claude, codex: gw?.codex ? { baseUrl: gw.codex.baseUrl, keySecret: gw.codex.keySecret } : null });
        toast(gw.missing?.length ? `Saved, but not in the vault: ${gw.missing.join(', ')}` : 'Saved: agents started from now on use the gateway', 5000);
        draw();
      });
    if (gwAct === 'off')
      return act(async () => {
        gw = await api('PUT', '/gateway', { off: true });
        toast('The model gateway is off', 3000);
        draw();
      });
    if (gwAct === 'test') {
      const out = box.querySelector('[data-gw-result]');
      out.textContent = 'Asking through the gateway…';
      return act(async () => {
        const r = await api('POST', '/gateway/test', {});
        out.innerHTML = r.ok ? `<span class="ok">Works: "${esc(r.answer)}" in ${(r.ms / 1000).toFixed(1)}s</span>` : `<span class="warn">Answered, but not as asked: ${esc(r.answer || '(nothing)')}</span>`;
      }).catch(() => (out.textContent = ''));
    }
    const mcpAct = t.closest('[data-mcp]')?.dataset.mcp;
    if (mcpAct === 'token') {
      if (mcp?.enabled && !confirm('Make a new token? The one in use now stops working.')) return;
      return act(async () => {
        token = (await api('POST', '/mcp-server/token', {})).token;
        mcp = await api('GET', '/mcp-server');
        draw();
      });
    }
    if (mcpAct === 'off')
      return act(async () => {
        await api('DELETE', '/mcp-server/token');
        token = null;
        mcp = await api('GET', '/mcp-server');
        draw();
      });
    if (mcpAct === 'copy' || mcpAct === 'copy-cmd') {
      const text = mcpAct === 'copy' ? token : `claude mcp add --transport http agentmanager ${mcp.url} --header "Authorization: Bearer ${token}"`;
      return navigator.clipboard?.writeText(text).then(() => toast('Copied', 2000), () => toast('Select it and copy', 3000));
    }
    if (t.closest('[data-hook-add]'))
      return act(async () => {
        await storeSecret('hookSecretName', 'hookSecret');
        await api('POST', '/webhooks/out', { url: val('hookUrl'), events: val('hookEvents'), secret: val('hookSecretName') || null });
        hooks = await api('GET', '/webhooks/out');
        draw();
      });
    const hookAct = t.closest('[data-hook-act]')?.dataset.hookAct;
    const id = t.closest('[data-hook]')?.dataset.hook;
    if (hookAct === 'test')
      return act(async () => {
        const r = await api('POST', `/webhooks/out/${id}/test`, {});
        toast(r.error ? `Not delivered: ${r.error}` : `Delivered: HTTP ${r.status}`, 5000);
        hooks = await api('GET', '/webhooks/out');
        draw();
      });
    if (hookAct === 'rm') {
      if (!confirm('Remove this webhook?')) return;
      return act(async () => {
        await api('DELETE', `/webhooks/out/${id}`);
        hooks = await api('GET', '/webhooks/out');
        draw();
      });
    }
  });
  box.addEventListener('change', (e) => {
    if (!e.target.matches('[data-hook-on]')) return;
    const id = e.target.closest('[data-hook]').dataset.hook;
    act(async () => {
      await api('PATCH', `/webhooks/out/${id}`, { enabled: e.target.checked });
      hooks = await api('GET', '/webhooks/out');
    });
  });

  // Closed: the token is gone from the page at once, and so is the rest: the next opening shows
  // "Loading…" until it has what is set now, never a form from before that a reload would replace.
  return {
    load,
    forget() {
      token = null;
      gw = mcp = hooks = null;
      problem = null;
      draw();
    },
  };
}
