// In Alerts: start and talk to agents from Slack (src/slackbot.js). The tokens of a Slack app in
// Socket Mode, the Slack people allowed, the default project, on or off, and whether it is connected.

export function initSlackbot({ api, esc, toast, box }) {
  const render = (v) => {
    box.innerHTML = `<legend>Start and talk to agents from Slack</legend>
      <p class="hint">Mention the app with a request (<code>@Agent Manager cc: fix the login bug</code>) to start an agent; reply in its thread to talk to it, and its questions and its finish come back there. Make a Slack app with Socket Mode on, an app-level token (<code>connections:write</code>), a bot with <code>app_mentions:read</code>, <code>chat:write</code>, <code>channels:history</code>, <code>groups:history</code>, <code>im:history</code>, and the events <code>app_mention</code>, <code>message.channels</code>, <code>message.groups</code>, <code>message.im</code>. Nothing here has to be reachable from the internet.</p>
      <label>App-level token <input name="sbApp" placeholder="${esc(v.appToken ?? 'xapp-…')}" autocomplete="off" spellcheck="false"></label>
      <label>Bot token <input name="sbBot" placeholder="${esc(v.botToken ?? 'xoxb-…')}" autocomplete="off" spellcheck="false"></label>
      <label>Slack people allowed <input name="sbUsers" value="${esc(v.users.join(', '))}" placeholder="U01ABCDEF (member IDs)" autocomplete="off" spellcheck="false"></label>
      <label>Default project <input name="sbProject" value="${esc(v.project ?? '')}" placeholder="a shortcut, like cc" autocomplete="off" spellcheck="false"></label>
      <p class="hint">${v.enabled ? (v.connected ? `On · connected to ${esc(v.team ?? 'Slack')}` : `On · not connected${v.error ? `: ${esc(v.error)}` : ''}`) : 'Off'}${v.threads ? ` · ${v.threads} agent thread${v.threads === 1 ? '' : 's'}` : ''}</p>
      <div class="dialog-actions"><button type="button" class="small" data-sb="save">${v.enabled ? 'Save' : 'Save and turn on'}</button>${v.enabled ? '<button type="button" class="small" data-sb="off">Turn off</button>' : ''}</div>`;
  };
  const load = async () => {
    try {
      render(await api('GET', '/slackbot'));
    } catch {
      box.hidden = true;
    }
  };
  box.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-sb]')?.dataset.sb;
    if (!act) return;
    const f = box.closest('form');
    const val = (n) => f.elements[n].value.trim();
    const body = act === 'off' ? { enabled: false } : { ...(val('sbApp') ? { appToken: val('sbApp') } : {}), ...(val('sbBot') ? { botToken: val('sbBot') } : {}), users: val('sbUsers'), project: val('sbProject'), enabled: true };
    try {
      render(await api('PUT', '/slackbot', body));
      toast(act === 'off' ? 'Slack off' : 'Slack on: mention the app in a channel it is in');
    } catch (err) {
      toast(err.message, 6000);
    }
  });
  return { load };
}
