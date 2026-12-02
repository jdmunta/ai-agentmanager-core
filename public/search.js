// Search every agent: a word or phrase in what each agent was asked, said and did, and in its
// task, brief, documents, pull requests and reviews, closed agents too. A result opens the agent;
// one from its conversation also finds the words in its terminal.

const when = (s) => (s ? new Date(s).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** The snippet with the terms marked, escaped. */
export function marked(esc, text, terms) {
  const words = terms.filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return esc(text);
  // Split first and escape each part, so a term can't land inside an escaped character.
  return String(text)
    .split(new RegExp(`(${words.join('|')})`, 'gi'))
    .map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)))
    .join('');
}

export function initSearch({ api, $, esc, toast, openAgent, findInTerminal }) {
  const dialog = $('#search-dialog');
  const body = $('#search-body');
  let result = null;
  let typed = '';
  let busy = false;
  let timer = null;
  let asked = 0;

  async function run() {
    const q = typed.trim();
    const mine = ++asked;
    if (q.length < 2) {
      result = null;
      return render();
    }
    busy = true;
    render();
    try {
      const r = await api('GET', `/search?q=${encodeURIComponent(q)}`);
      if (mine === asked) result = r;
    } catch (e) {
      if (mine === asked) toast?.(e.message, 5000);
    } finally {
      if (mine === asked) {
        busy = false;
        render();
      }
    }
  }

  function hit(a, h, i) {
    const label = `${h.label}${h.at ? ` · ${when(h.at)}` : ''}`;
    return `<li><button class="search-hit" data-search-open="${esc(a.id)}" data-search-hit="${i}" data-search-where="${esc(h.where)}" title="${h.where === 'conversation' ? 'Open the agent and find this in its terminal' : 'Open the agent'}">
        <span class="search-where">${esc(label)}</span>
        <span class="search-snippet">${marked(esc, h.snippet, result.terms)}</span>
      </button></li>`;
  }

  function group(a) {
    const more = a.total > a.hits.length ? `<p class="hint search-more">${a.total - a.hits.length} more in this agent</p>` : '';
    return `<section class="search-agent">
        <header>
          <button class="link" data-search-open="${esc(a.id)}" title="Open the agent">${esc(a.name)}</button>
          ${a.project ? `<span class="hint">${esc(a.project)}</span>` : ''}
          ${a.closed ? '<span class="hint">closed</span>' : ''}
          <span class="spacer"></span>
          <span class="hint">${a.total} found</span>
        </header>
        <ul>${a.hits.map((h, i) => hit(a, h, i)).join('')}</ul>
        ${more}
      </section>`;
  }

  function render() {
    if (!dialog.open) return;
    const list = !result
      ? `<p class="hint issues-empty">Type at least two letters. Every word must match; "quote" a phrase. Searched: what each agent was asked, said and did in its sessions, and its task, brief, documents, pull requests and reviews, for closed agents too.</p>`
      : result.agents.length
        ? `<p class="hint search-count">${result.total} found in ${result.agents.length + (result.more ?? 0)} ${result.agents.length + (result.more ?? 0) === 1 ? 'agent' : 'agents'}${result.more ? `; the ${result.agents.length} with the newest shown` : ''}</p><div class="search-list">${result.agents.map(group).join('')}</div>`
        : `<p class="hint issues-empty">Nothing found for ${esc(result.q)}.</p>`;
    body.querySelector('.search-results').innerHTML = busy && !result ? '<p class="hint">Searching…</p>' : list;
    body.querySelector('.search-busy').hidden = !busy;
  }

  body.innerHTML = `
    <div class="issues-head">
      <h2>Search agents</h2>
      <input type="search" class="search-input" data-search="input" placeholder="Words or a &quot;phrase&quot;" aria-label="Search every agent's work" autocomplete="off" autocapitalize="none" spellcheck="false" />
      <span class="hint search-busy" hidden>Searching…</span>
      <span class="spacer"></span>
      <button class="small head-close" data-search="close" title="Close (Esc)">Close</button>
    </div>
    <div class="search-results"></div>`;
  const input = body.querySelector('[data-search="input"]');

  input.addEventListener('input', () => {
    typed = input.value;
    clearTimeout(timer);
    timer = setTimeout(run, 250);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timer);
      run();
    }
  });

  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-search="close"]')) return dialog.close();
    const o = e.target.closest('[data-search-open]');
    if (!o) return;
    const id = o.dataset.searchOpen;
    const inTerminal = o.dataset.searchWhere === 'conversation';
    // The longest term is the one most likely to be found as typed in the terminal.
    const word = [...(result?.terms ?? [])].sort((x, y) => y.length - x.length)[0];
    dialog.close();
    openAgent(id);
    if (inTerminal && word) findInTerminal?.(id, word);
  });

  /** Open, with `q` searched already when given. */
  function open(q = null) {
    if (!dialog.open) dialog.showModal();
    if (q != null) {
      input.value = typed = q;
      run();
    }
    render();
    input.focus();
    input.select();
  }

  return { open, isOpen: () => dialog.open };
}
