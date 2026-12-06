// 🔗 Share on an agent's terminal bar: a public link to one of its pages (src/share.js), or to its
// work read-only (src/workshare.js), for a teammate or a client, for a set time; the links made so
// far, to copy, stop or post on its pull request.

export function initShare({ api, esc, toast }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'share-dialog' });
  document.body.append(dialog);
  let agentId = null;

  const render = (ports, links) => {
    const mins = [[30, '30 minutes'], [120, '2 hours'], [480, '8 hours'], [1440, '1 day']];
    dialog.innerHTML = `<form method="dialog" class="share-form">
      <button type="button" class="dialog-x" data-share-close aria-label="Close" title="Close"></button>
      <h2>Share a link</h2>
      <p class="hint">A public address to this agent's work or one of its pages (Tailscale Funnel when this computer has it, else a Cloudflare quick tunnel). The link carries a secret key: <b>anyone with the whole link can open it</b>, nobody without it, until it ends; it ends at the time you pick, when you stop it, or when Agent Manager stops.</p>
      ${links.length ? `<ul class="share-list">${links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.url)}</a> <span class="hint">${l.kind === 'work' ? 'the work, read-only' : `port ${l.port}`} · ${l.via === 'tailscale' ? 'Tailscale' : 'Cloudflare'} · until ${esc(new Date(l.until).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</span> <button type="button" class="small" data-share-copy="${esc(l.url)}">Copy</button> <button type="button" class="small" data-share-stop="${esc(l.id)}">Stop</button>${l.posted?.length ? ` <span class="hint">posted on <a href="${esc(l.posted[0])}" target="_blank" rel="noopener">the pull request</a></span>` : l.openPr ? ` <button type="button" class="small" data-share-post="${esc(l.id)}" title="A comment on ${esc(l.openPr)} with this link, so reviewers ${l.kind === 'work' ? 'see how the change was made' : 'try the change'}. Everyone who can see the pull request can open the page (on a public repository, anyone); when the link ends, the comment says so">Post on the PR</button>` : ''}</li>`).join('')}</ul>` : ''}
      <h3>The work, read-only</h3>
      <p class="hint">One page with what the agent was asked, its brief, the conversation and its changes, kept up to date while the link lasts. Nothing on it can be changed, and keys, tokens and your vault's secrets are hidden.</p>
      <div class="share-new">
        <label>For <select name="workMinutes">${mins.map(([m, t]) => `<option value="${m}"${m === 120 ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <button type="button" class="small primary" data-share-work>Share the work</button>
      </div>
      <h3>A page it runs</h3>
      <div class="share-new">
        <label>Page <select name="port">${ports.map((p) => `<option value="${p.port}">${esc(p.url)}${p.name ? ` · ${esc(p.name)}` : ''}</option>`).join('')}<option value="">Another port…</option></select></label>
        <input name="other" type="number" min="1" max="65535" placeholder="3000" hidden>
        <label>For <select name="minutes">${mins.map(([m, t]) => `<option value="${m}"${m === 120 ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <button type="button" class="small primary" data-share-make>Make a link</button>
      </div>
      <p class="hint">The page carries a <b>💬 Note</b> button: whoever opens it can point at a part and write what should change. Notes wait in your inbox; the agent gets them only when you send them.</p>
      ${ports.length ? '' : '<p class="hint">Nothing of this agent listens on a port yet: start its dev server, or type a port.</p>'}
    </form>`;
    const f = dialog.querySelector('form');
    const other = () => (f.other.hidden = f.port.value !== '');
    f.port.onchange = other;
    other();
  };

  const load = async () => {
    const [{ listening }, links] = await Promise.all([api('GET', `/agents/${agentId}/preview`), api('GET', `/shares?agent=${encodeURIComponent(agentId)}`)]);
    render(listening, links);
  };

  dialog.addEventListener('click', async (e) => {
    if (e.target.closest('[data-share-close]')) return dialog.close();
    const copy = e.target.closest('[data-share-copy]')?.dataset.shareCopy;
    if (copy) return navigator.clipboard?.writeText(copy).then(() => toast('Link copied'), () => toast(copy, 8000));
    const stop = e.target.closest('[data-share-stop]')?.dataset.shareStop;
    try {
      const post = e.target.closest('[data-share-post]')?.dataset.sharePost;
      if (stop) {
        await api('DELETE', `/shares/${stop}`);
        toast('Link stopped');
      } else if (post) {
        e.target.closest('button').disabled = true;
        await api('POST', `/shares/${post}/post`, {});
        toast('Posted on the pull request. When the link ends, the comment says so.', 5000);
      } else if (e.target.closest('[data-share-make], [data-share-work]')) {
        const f = dialog.querySelector('form');
        const btn = e.target.closest('button');
        const work = 'shareWork' in btn.dataset;
        btn.disabled = true;
        btn.textContent = 'Making the link…';
        const s = work
          ? await api('POST', `/agents/${agentId}/share/work`, { minutes: Number(f.workMinutes.value) })
          : await api('POST', `/agents/${agentId}/share`, { port: Number(f.port.value || f.other.value), minutes: Number(f.minutes.value) });
        navigator.clipboard?.writeText(s.url).catch(() => {});
        toast(`Link made and copied: ${s.url}`, 6000);
      } else return;
      await load();
    } catch (err) {
      toast(err.message, 6000);
      load().catch(() => {});
    }
  });

  return {
    async open(id) {
      agentId = id;
      try {
        await load();
        dialog.showModal();
      } catch (e) {
        toast(e.message, 5000);
      }
    },
  };
}
