// Snippets in New agent: your saved text (where to deploy, where the code is kept, how to add an AI
// assistant), ticked to add it to the end of each request. Those set for every agent or for the
// chosen project come ticked; Manage adds, changes and removes them (snippets.js on the server).

const WHEN = [
  ['pick', 'Only when I tick it'],
  ['always', 'Every new agent'],
  ['projects', 'The agents of these projects'],
];

export function initSnippets({ api, $, esc, toast }) {
  const slot = $('#new-snippets');
  const form = $('#new-form');
  let list = [];
  let touched = false; // ticked or unticked by you: the project no longer changes them
  let timer = null;
  let editing = null; // a snippet's id, 'new', or null

  const where = () => new URLSearchParams(Object.entries({ project: form.project.value.trim(), repo: form.repo.value.trim(), dir: form.dir.value.trim() }).filter(([, v]) => v)).toString();

  const ticks = () => [...slot.querySelectorAll('input[data-snippet]:checked')].map((i) => i.dataset.snippet);

  let latest = null; // the newest load: an older one answering late changes nothing
  function load() {
    const run = (async () => {
      let r = null;
      let failed = null;
      try {
        r = await api('GET', `/snippets?${where()}`);
      } catch (err) {
        failed = err;
      }
      if (latest !== run) return latest;
      if (failed) {
        list = [];
        slot.innerHTML = '';
        throw failed;
      }
      // Read now, not before asking: what you ticked meanwhile counts.
      const was = new Set(ticks());
      const gone = list.filter((s) => was.has(s.id) && !r.list.some((x) => x.id === s.id)).map((s) => s.name);
      list = r.list.map((s) => ({ ...s, ticked: touched ? was.has(s.id) : s.on }));
      render(r.project);
      return gone;
    })();
    latest = run;
    return run;
  }
  const refresh = () => load().catch(() => {}); // without them New agent works as before; chosen() says when it matters

  function render(project = null) {
    if (!list.length) {
      slot.innerHTML = `<div class="snippet-row"><span class="hint">Text you add to many requests (where to deploy, where the code lives)?</span> <button type="button" class="link" data-snip="manage">Save it as a snippet</button></div>`;
      return;
    }
    slot.innerHTML = `<div class="snippet-row"><span>Add to each request</span>
      ${list.map((s) => `<label class="check snippet-chip" title="${esc(s.text.slice(0, 400))}${s.when === 'always' ? '\n\n(Every new agent)' : s.when === 'projects' ? `\n\n(For ${s.projects.join(', ')})` : ''}"><input type="checkbox" data-snippet="${esc(s.id)}" ${s.ticked ? 'checked' : ''} /> ${esc(s.name)}</label>`).join('')}
      <button type="button" class="link" data-snip="manage">Manage</button>
      ${project && list.some((s) => s.on && s.when === 'projects') ? `<span class="hint">ticked for ${esc(project)}</span>` : ''}</div>`;
  }

  /**
   * The ticked snippets' ids, for POST /agents; undefined when there are none (the server adds the
   * defaults). Looked up again first: the list may still be loading, or one may have been deleted
   * elsewhere. Then nothing is created without you knowing: an error names it, and it is off the list.
   */
  async function chosen() {
    clearTimeout(timer);
    const gone = await load();
    if (gone.length) {
      const one = gone.length === 1;
      throw new Error(`${one ? 'The snippet' : 'The snippets'} ${gone.map((n) => `"${n}"`).join(', ')} ${one ? 'was' : 'were'} deleted, so nothing was added. Press the button again to go on without ${one ? 'it' : 'them'}.`);
    }
    return list.length ? ticks() : undefined;
  }

  // The editor: a dialog of its own over New agent.
  const box = document.createElement('dialog');
  box.id = 'snippets-dialog';
  document.body.append(box);
  function renderBox() {
    const s = editing && editing !== 'new' ? list.find((x) => x.id === editing) : null;
    box.innerHTML = `<form method="dialog" class="snippets-form">
      <h2>Snippets</h2>
      <p class="hint">Text you keep adding to requests, saved once. Ticked in New agent, it goes at the end of each request under its name, so the agent and you see it as part of what was asked.</p>
      ${editing
        ? `<label>Name <input name="snippetName" maxlength="60" required value="${esc(s?.name ?? '')}" placeholder="Deploy" /></label>
          <label>Text <textarea name="text" rows="6" maxlength="4000" required placeholder="Deploy to Railway: the web service is in the shop project, production environment. Use its CLI, never the dashboard.">${esc(s?.text ?? '')}</textarea></label>
          <label>Added by itself to <select name="when">${WHEN.map(([k, l]) => `<option value="${k}" ${(s?.when ?? 'pick') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="snippet-projects" ${(s?.when ?? 'pick') === 'projects' ? '' : 'hidden'}>Projects <span class="hint">shortcuts or names, comma-separated</span><input name="projects" value="${esc((s?.projects ?? []).join(', '))}" placeholder="shop, api" /></label>
          <p class="error" hidden></p>
          <div class="actions"><button type="button" data-snip="cancel">Cancel</button>${s ? '<button type="button" class="danger" data-snip="delete">Delete</button>' : ''}<button type="submit" class="primary">Save</button></div>`
        : `${list.length ? `<ul class="snippet-list">${list.map((x) => `<li><b>${esc(x.name)}</b> <span class="hint">${x.when === 'always' ? 'every new agent' : x.when === 'projects' ? `for ${esc(x.projects.join(', '))}` : 'when ticked'}</span><div class="snippet-text">${esc(x.text)}</div><button type="button" class="small" data-snip-edit="${esc(x.id)}">Change</button></li>`).join('')}</ul>` : '<p class="hint">None yet.</p>'}
          <div class="actions"><button type="button" data-snip="close">Close</button><button type="button" class="primary" data-snip="new">Add a snippet</button></div>`}
    </form>`;
  }

  slot.addEventListener('change', (e) => {
    if (e.target.matches('input[data-snippet]')) touched = true;
  });
  slot.addEventListener('click', (e) => {
    if (e.target.closest('[data-snip="manage"]')) {
      editing = list.length ? null : 'new';
      renderBox();
      box.showModal();
    }
  });
  box.addEventListener('change', (e) => {
    if (e.target.name === 'when') box.querySelector('.snippet-projects').hidden = e.target.value !== 'projects';
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-snip]')?.dataset.snip;
    const ed = e.target.closest('[data-snip-edit]')?.dataset.snipEdit;
    if (ed || b === 'new') {
      editing = ed ?? 'new';
      return renderBox();
    }
    if (b === 'close') return box.close();
    if (b === 'cancel') {
      editing = null;
      return renderBox();
    }
    if (b === 'delete') {
      try {
        await api('DELETE', `/snippets/${editing}`);
        editing = null;
        await refresh();
        renderBox();
      } catch (err) {
        toast?.(err.message, 5000);
      }
    }
  });
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = { name: f.get('snippetName'), text: f.get('text'), when: f.get('when'), projects: String(f.get('projects') ?? '') };
    try {
      await (editing === 'new' ? api('POST', '/snippets', body) : api('PUT', `/snippets/${editing}`, body));
      editing = null;
      await refresh();
      renderBox();
    } catch (err) {
      const p = box.querySelector('.error');
      p.textContent = err.message;
      p.hidden = false;
    }
  });
  for (const name of ['project', 'repo', 'dir']) {
    form[name].addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 300);
    });
  }

  return {
    /** New agent opened: the snippets, ticked for what is in the form now. */
    open() {
      touched = false;
      list = [];
      slot.innerHTML = ''; // not last time's ticks while they load
      return refresh();
    },
    chosen,
  };
}
