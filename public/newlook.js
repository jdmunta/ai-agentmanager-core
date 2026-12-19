// The new look: a simpler page beside the current one, off until you turn it on (☰ → Try the new
// look), kept per browser. Five places (Today, Agents, Review, Projects, Results) in place of the
// views' column; what needs you is shown one big question at a time. It draws on what the page
// already has: a card here is the inbox's own card (needCard) with its own buttons and handlers,
// and every other view opens from its own button, so nothing is kept twice and nothing is missing.
// The styles are in newlook.css, under :root[data-look="new"]; with it off, nothing here shows.


const KEY = 'agentmgr.look';
// How many questions show as cards; the rest are rows under them.
const CARDS = 6;
// After the cards change places, a click aimed at what was there a moment ago does nothing.
const SETTLE_MS = 600;
// What can wait: no agent is stopped by it.
const LATER = new Set(['rule', 'auto', 'cloud', 'update', 'reminder', 'close', 'repeat', 'skill', 'skilldrift', 'pagenote', 'conflict']);

const ICON = {
  today: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="m16 17 2 2 4-5"/>',
  agents: '<rect x="4" y="5" width="16" height="12" rx="3"/><path d="M9 21h6M9 11h.01M15 11h.01"/>',
  review: '<circle cx="7" cy="6" r="2.5"/><circle cx="7" cy="18" r="2.5"/><circle cx="17" cy="18" r="2.5"/><path d="M7 8.5v7M17 15.5V10a4 4 0 0 0-4-4h-1"/>',
  projects: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  results: '<path d="M5 20v-7M12 20V5M19 20v-11"/>',
  find: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

/** The five places, with the current design's views each one brings together (button ids; tab:… is a list). */
export const PLACES = {
  today: { label: 'Today', views: ['today-btn', 'glance-btn', 'readfirst-btn', 'decide-btn', 'actions-btn', 'standup-btn'] },
  agents: { label: 'Agents', views: ['board-btn', 'watch-btn', 'assistant-btn', 'ask-btn', 'tab:built'] },
  review: { label: 'Review', views: ['tab:land', 'reviews-btn', 'designs-btn', 'docs-btn', 'prd-btn', 'bugs-btn'] },
  projects: { label: 'Projects', views: ['tab:backlog', 'issues-btn', 'plan-btn', 'ops-btn', 'readiness-btn', 'map-btn', 'arch-btn', 'design-btn'] },
  results: { label: 'Results', views: ['spend-btn', 'value-btn', 'quality-btn', 'worklog-btn'] },
};
// Where a list (a tab beside the agents in the current design) belongs.
const TAB_PLACE = { inbox: 'today', backlog: 'projects', land: 'review', built: 'agents' };
const PLACED = new Set(Object.values(PLACES).flatMap((p) => p.views));

/** What needs you now, and what can wait. */
export function splitNeeds(items) {
  return { now: items.filter((i) => !LATER.has(i.kind)), later: items.filter((i) => LATER.has(i.kind)) };
}

/**
 * The order the cards are shown in: the ones already on screen keep their place and new ones go
 * after them, so a question never slides under your finger because another one came in.
 */
export function steady(keys, before) {
  const here = new Set(keys);
  const kept = before.filter((k) => here.has(k));
  const known = new Set(kept);
  return [...kept, ...keys.filter((k) => !known.has(k))];
}

/** Pull requests merged in the last `days` days, and by project; each counted once. */
export function mergedLately(agents, { days = 7, now = Date.now() } = {}) {
  const seen = new Set();
  const by = new Map();
  const hours = [];
  for (const a of agents)
    for (const p of a.prs ?? []) {
      const at = Date.parse(p.mergedAt);
      if (p.state !== 'MERGED' || p.source === 'mentioned' || seen.has(p.url) || !(at <= now && now - at < days * 86_400_000)) continue;
      seen.add(p.url);
      const name = a.projectInfo?.name ?? 'Other';
      by.set(name, (by.get(name) ?? 0) + 1);
      const opened = Date.parse(p.openedAt);
      if (opened <= at) hours.push((at - opened) / 3_600_000);
    }
  hours.sort((x, y) => x - y);
  const m = hours.length >> 1;
  return {
    total: seen.size,
    projects: [...by].map(([name, n]) => ({ name, n })).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name)),
    medianHours: hours.length ? (hours.length % 2 ? hours[m] : (hours[m - 1] + hours[m]) / 2) : null,
  };
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const word = (n) => WORDS[n] ?? String(n);

export function initNewLook({ $, esc, morph, overPage, ago, agents, statusOf, describe, needs, needCard, groupCards, projects, select, openAgent, selected, showTab, closeViews, sortAgents, redraw }) {
  const root = document.documentElement;
  const bar = Object.assign(document.createElement('header'), { id: 'nl-bar', className: 'nl-bar' });
  const places = Object.assign(document.createElement('nav'), { id: 'nl-places', className: 'nl-places' });
  places.setAttribute('aria-label', 'Places');
  const home = Object.assign(document.createElement('section'), { id: 'nl-home', className: 'nl-home', tabIndex: -1 });
  const sheet = Object.assign(document.createElement('dialog'), { id: 'nl-more', className: 'nl-more' });
  sheet.setAttribute('aria-label', 'More');
  $('.topbar').after(bar, places);
  $('#map-view').before(home);
  document.body.append(sheet);

  let on = root.dataset.look === 'new';
  let place = 'today';
  let mode = 'home'; // 'home' (a place), 'list' (one of the lists, full width) or 'agent'
  let tab = null;
  let leave = null; // takes the history entry of an open agent or list back off
  let order = []; // the cards' keys as shown
  let shownSig = '';
  let settledAt = 0;
  let filter = '';
  let project = '';
  let allClosed = false;
  let allLater = false;
  let details = false; // an open session has the page; its agent's details show when asked for

  const items = () => splitNeeds(needs());

  // ---------------------------------------------------------------- the views' own buttons
  const tabName = (id) => (id.startsWith('tab:') ? id.slice(4) : null);
  const buttonOf = (id) => (tabName(id) ? $(`.side-tab[data-tab="${tabName(id)}"]`) : $(`#${id}`));
  const labelOf = (b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/^[^\p{L}\p{N}]+/u, '').replace(/[…▾\s]+$/u, '').trim();
  const usable = (b) => b && !b.hidden && getComputedStyle(b).display !== 'none';
  function link(id, cls = 'nl-pill') {
    const b = buttonOf(id);
    if (!usable(b)) return '';
    const label = labelOf(b) || b.getAttribute('aria-label');
    if (!label) return '';
    const count = b.querySelector('.badge')?.textContent.trim();
    return `<button type="button" class="${cls}" data-nl-view="${esc(id)}" title="${esc(b.title || '')}">${esc(label)}${count ? ` <b>${esc(count)}</b>` : ''}</button>`;
  }
  const links = (p, title) => `<section><h2>${title}</h2><div class="nl-links">${PLACES[p].views.map((v) => link(v)).join('')}</div></section>`;

  // ---------------------------------------------------------------- pieces
  const dot = (a) => `<i class="nl-dot ${esc(statusOf(a))}" aria-hidden="true"></i>`;
  const STATE = { attention: 'Needs you', working: 'Working', planning: 'Planning', waiting: 'Idle', preparing: 'Getting ready', error: 'Setup failed' };
  const stateOf = (a) => STATE[statusOf(a)] ?? (a.runtime.running ? 'Open' : 'Closed');
  const about = (a) => String(describe(a) || (a.kind === 'assistant' ? 'Finds new work and starts agents for it' : 'General session')).replace(/\s+/g, ' ').slice(0, 160);
  const row = (a) => `<li><button type="button" data-nl-agent="${esc(a.id)}">${dot(a)}<span class="nl-what"><strong>${esc(a.name)}</strong><span>${esc(about(a))}</span></span><span class="nl-side">${esc(stateOf(a))}${a.activeAt ? `<br>${esc(ago(a.activeAt))}` : ''}</span></button></li>`;
  const section = (title, html, extra = '') => (html ? `<section><h2>${title}</h2>${html}${extra}</section>` : '');
  const list = (l) => (l.length ? `<ul class="nl-list">${l.map(row).join('')}</ul>` : '');

  /** How long a card's headline is, for its size. */
  function size(it) {
    if (!it) return 'l';
    const p = it.a.runtime?.prompt;
    const text = it.kind === 'prompt' ? (p?.tool ? '' : p?.question || it.a.runtime.attention) : it.kind === 'question' ? it.q.question : it.kind === 'waiting' ? it.a.runtime.waiting.question || it.a.runtime.waiting.summary : it.kind === 'stuck' ? it.f.title : 'x'.repeat(80);
    const n = String(text ?? '').length;
    return n <= 60 ? 'xl' : n <= 130 ? 'l' : 'm';
  }
  // What a card asks, not only which card it is: the next prompt of the same agent has the same key.
  const asks = (it) => `${it.key}\0${it.kind === 'prompt' ? JSON.stringify(it.a.runtime.prompt ?? it.a.runtime.attention) : ''}`;

  // ---------------------------------------------------------------- the places
  const PAGE = {
    today() {
      const { now, later } = items();
      const byKey = new Map(now.map((i) => [i.key, i]));
      order = steady([...byKey.keys()], order);
      const sorted = order.map((k) => byKey.get(k));
      const cards = sorted.slice(0, CARDS);
      const rest = sorted.slice(CARDS);
      const groups = groupCards(now);
      const sig = [...groups, ...cards.map(asks)].join('\x01');
      if (sig !== shownSig) {
        if (shownSig) settledAt = performance.now();
        shownSig = sig;
      }
      const all = [...agents.values()];
      const busy = all.filter((a) => ['working', 'planning', 'preparing'].includes(statusOf(a)));
      const asking = new Set(now.map((i) => i.a.id));
      const idle = all.filter((a) => a.runtime.running && !busy.includes(a) && !asking.has(a.id));
      const n = now.length;
      const tiles = [...groups.map((h) => `<article class="nl-tile group">${h}</article>`), ...cards.map((it, i) => `<article class="nl-tile${i || groups.length ? '' : ' hero'} ${size(it)}" data-id="${esc(it.key)}">${needCard(it)}</article>`)];
      return `<div class="nl-head"><h1>${n ? `${word(n)} thing${n === 1 ? ' needs' : 's need'} you.` : all.length ? 'All clear.' : 'Start your first agent.'}</h1>
          <p>${busy.length ? `${word(busy.length)} agent${busy.length === 1 ? ' is' : 's are'} working.` : all.length ? 'No agent is working right now.' : 'Describe the work; it plans, builds and opens a pull request.'}</p>
          ${all.length ? '' : '<button type="button" class="nl-pill go" data-nl-view="new-btn">New agent</button>'}</div>
        ${tiles.length ? `<div class="nl-tiles">${tiles.join('')}</div>` : ''}
        ${rest.length ? `<section><h2>${rest.length} more</h2><ul class="nl-list">${rest.map((it) => `<li><button type="button" data-nl-front="${esc(it.key)}"><i class="nl-dot attention" aria-hidden="true"></i><span class="nl-what"><strong>${esc(it.a.name)}</strong></span><span class="nl-side">Show</span></button></li>`).join('')}</ul></section>` : ''}
        ${section('Working now', busy.length ? `<div class="nl-now">${busy.slice(0, 12).map((a) => `<button type="button" data-nl-agent="${esc(a.id)}"><strong>${esc(a.name)}</strong><span>${esc(about(a))}</span><small>${dot(a)}${esc(stateOf(a))}</small></button>`).join('')}</div>` : '')}
        ${section('Open sessions', list(sortAgents(idle).slice(0, 5)), idle.length > 5 ? '<button type="button" class="nl-text" data-nl-place="agents">All agents ›</button>' : '')}
        ${later.length ? section('When you have time', `<div class="nl-later">${(allLater ? later : later.slice(0, 4)).map((it) => `<article class="nl-tile small" data-id="${esc(it.key)}">${needCard(it)}</article>`).join('')}</div>`, later.length > 4 ? `<button type="button" class="nl-text" data-nl-later>${allLater ? 'Show fewer' : `Show all ${later.length} ›`}</button>` : '') : ''}
        ${links('today', 'Your day')}`;
    },

    agents() {
      const q = filter.trim().toLowerCase();
      const all = sortAgents([...agents.values()].filter((a) => (!project || a.projectInfo?.name === project) && (!q || `${a.name} ${a.id} ${a.intent ?? ''} ${a.projectInfo?.name ?? ''}`.toLowerCase().includes(q))));
      const waits = new Set(items().now.map((i) => i.a.id));
      const mine = all.filter((a) => waits.has(a.id));
      const others = all.filter((a) => !waits.has(a.id));
      const busy = others.filter((a) => ['working', 'planning', 'preparing'].includes(statusOf(a)));
      const opened = others.filter((a) => a.runtime.running && !busy.includes(a));
      const closed = others.filter((a) => !a.runtime.running && !busy.includes(a));
      const names = [...new Set([...agents.values()].map((a) => a.projectInfo?.name).filter(Boolean))].sort();
      return `<div class="nl-head"><h1>Agents</h1><div class="nl-links">${PLACES.agents.views.map((v) => link(v)).join('')}</div></div>
        <div class="nl-find"><input id="nl-filter" type="search" placeholder="Filter agents" aria-label="Filter agents" value="${esc(filter)}" autocomplete="off">
          ${names.length > 1 ? `<select id="nl-project" aria-label="Project"><option value="">Every project</option>${names.map((n) => `<option ${n === project ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}</div>
        <div class="nl-dense">${section('Needs you', list(mine))}${section('Working', list(busy))}${section('Open', list(opened))}
        ${section('Closed', list(allClosed || q ? closed : closed.slice(0, 20)), closed.length > 20 && !q ? `<button type="button" class="nl-text" data-nl-closed>${allClosed ? 'Show fewer' : `Show all ${closed.length} ›`}</button>` : '')}
        ${all.length ? '' : '<p class="nl-none">No agent matches.</p>'}</div>`;
    },

    review() {
      const seen = new Set();
      const prs = [];
      for (const a of agents.values())
        for (const p of a.prs ?? []) {
          if (p.state !== 'OPEN' || p.source === 'mentioned' || seen.has(p.url)) continue;
          seen.add(p.url);
          prs.push({ a, p, land: p.land ?? 'waiting' });
        }
      const ready = prs.filter((x) => x.land === 'ready');
      const SAYS = { ready: 'Ready to merge', fix: 'Needs fixes', behind: 'Behind its base', waiting: 'Waiting for checks or review', draft: 'Draft' };
      const rows = (l) => (l.length ? `<ul class="nl-list">${l.map(({ a, p, land }) => `<li><button type="button" data-nl-view="tab:land"><i class="nl-dot ${land === 'ready' ? 'done' : land === 'fix' ? 'error' : ''}" aria-hidden="true"></i><span class="nl-what"><strong>${esc(p.title || a.name)}</strong><span>${esc(a.name)}${p.number ? `, #${esc(p.number)}` : ''}</span></span><span class="nl-side">${SAYS[land] ?? esc(land)}</span></button></li>`).join('')}</ul>` : '');
      return `<div class="nl-head"><h1>${ready.length ? `${word(ready.length)} ready to merge.` : 'Review'}</h1><p>${prs.length ? `${word(prs.length)} open pull request${prs.length === 1 ? '' : 's'} from your agents.` : 'No open pull requests from your agents.'}</p></div>
        ${section('Ready', rows(ready))}${section('In progress', rows(prs.filter((x) => x.land !== 'ready')))}${links('review', 'Read and check')}`;
    },

    projects() {
      const l = projects();
      return `<div class="nl-head"><h1>Projects</h1>${l.length ? '' : '<p>A project shows up here with its first agent.</p>'}</div>
        ${l.length ? `<section><div class="nl-now wrap">${[...l].sort((x, y) => (y.running ?? 0) - (x.running ?? 0) || (y.agents ?? 0) - (x.agents ?? 0)).map((p) => `<button type="button" data-nl-project="${esc(p.name)}"><strong>${esc(p.name)}</strong><span>${p.agents ?? 0} agent${p.agents === 1 ? '' : 's'}</span><small>${p.running ? `<i class="nl-dot working" aria-hidden="true"></i>${p.running} open` : 'None open'}</small></button>`).join('')}</div></section>` : ''}
        ${links('projects', 'Plan and run')}`;
    },

    results() {
      const r = mergedLately(agents.values());
      const top = r.projects[0]?.n ?? 1;
      const h = r.medianHours;
      return `<div class="nl-head"><h1>${r.total ? `${r.total} merged this week.` : 'Nothing merged this week.'}</h1><p>${h == null ? 'Pull requests from your agents, in the last seven days.' : `Half of them within ${h < 1 ? 'an hour' : h < 48 ? `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`} of opening.`}</p></div>
        ${section('By project', r.total ? `<div class="nl-bars">${r.projects.slice(0, 10).map((p) => `<div><span>${esc(p.name)}</span><i style="width:${(p.n / top) * 100}%"></i><b>${p.n}</b></div>`).join('')}</div>` : '')}
        ${links('results', 'Look closer')}`;
    },
  };

  // ---------------------------------------------------------------- drawing
  function drawBar() {
    const n = items().now.length;
    const update = $('#update-btn');
    const offline = $('#conn')?.classList.contains('bad');
    const a = mode === 'agent' ? agents.get(selected()) : null;
    const back = mode === 'home' ? '' : `<button type="button" class="nl-back" data-nl-back>‹ ${PLACES[place].label}</button>`;
    morph(
      bar,
      `${back || '<button type="button" class="nl-brand" data-nl-place="today">Agent Manager</button>'}
       <span class="nl-title">${a ? esc(a.name) : ''}</span>
       ${a && $('#detail').classList.contains('with-term') ? `<button type="button" class="nl-details" data-nl-details aria-pressed="${details}" title="Its brief, documents and actions, above the session">${details ? 'Hide details' : 'Details'}</button>` : ''}
       ${offline ? '<span class="nl-offline" role="status">Reconnecting…</span>' : ''}
       ${update && !update.hidden ? `<button type="button" class="nl-pill go nl-update" data-nl-view="update-btn" title="${esc(update.title)}">${esc(update.textContent)}</button>` : ''}
       <button type="button" class="nl-icon" data-nl-view="go-btn" aria-label="Go to" title="Find a view, an agent or a setting (Ctrl+K or ⌘K)">${svg('find')}</button>
       <button type="button" class="nl-icon" data-nl-view="new-btn" aria-label="New agents" title="New agents">${svg('add')}</button>
       <button type="button" class="nl-icon" data-nl-more aria-label="More" title="Settings and everything else">${svg('more')}</button>`,
    );
    morph(places, Object.entries(PLACES).map(([id, p]) => `<button type="button" data-nl-place="${id}" ${id === place ? `aria-current="${mode === 'home' ? 'page' : 'true'}"` : ''}>${svg(id)}<span>${p.label}</span>${id === 'today' && n ? `<b aria-label="${n} waiting">${n}</b>` : ''}</button>`).join(''));
  }

  function render() {
    if (!on) return;
    // The open agent is gone (deleted, or not in a new list from the daemon).
    if (mode === 'agent' && !selected()) return go(place, { keep: true });
    drawBar();
    if (mode !== 'home') return;
    // An answer being typed stays as it is, like in the inbox.
    if (home.contains(document.activeElement) && document.activeElement.dataset.draft) return;
    morph(home, `<div class="nl-page nl-p-${place}">${PAGE[place]()}</div>`);
  }

  function show(next, { top = false } = {}) {
    mode = next;
    root.dataset.nl = next;
    render();
    if (top) home.scrollTop = 0;
  }

  /** An agent or a list opened over a place: the browser's Back returns to the place. */
  function over() {
    if (leave) return;
    leave = overPage(() => {
      leave = null;
      go(place, { keep: true });
    });
  }

  function go(to, { keep = false } = {}) {
    closeViews();
    const done = leave;
    leave = null;
    if (!keep) {
      order = [];
      shownSig = '';
    }
    place = to;
    tab = null;
    mode = 'home';
    if (selected()) select(null);
    show('home', { top: !keep });
    if (!keep) home.focus({ preventScroll: true });
    done?.();
  }

  // ---------------------------------------------------------------- what the page tells it
  /** Called by the page whenever an agent is picked, from anywhere. */
  function onSelect(id) {
    if (!on) return;
    if (id) {
      over();
      show('agent');
    } else if (mode === 'agent') go(place, { keep: true });
  }
  /** ...and when a list is (showTab). "agents" then an agent in the same breath is only the agent. */
  function onTab(name) {
    if (!on) return;
    if (name !== 'agents') {
      place = TAB_PLACE[name] ?? place;
      tab = name;
      over();
      return show('list');
    }
    if (mode === 'list') setTimeout(() => on && mode === 'list' && tab && go('agents'), 0);
  }

  function openView(id) {
    const t = tabName(id);
    if (t) return showTab(t);
    buttonOf(id)?.click();
  }

  // ---------------------------------------------------------------- more
  function openMore() {
    const rest = [...document.querySelectorAll('#top-nav button[id], #menu [role="menuitem"][id]')].filter((b) => !['top-more-btn', 'newlook-btn'].includes(b.id) && !PLACED.has(b.id) && usable(b));
    const theme = document.documentElement.dataset.theme ?? 'auto';
    const hold = $('#hold-btn');
    sheet.innerHTML = `<div class="nl-sheet-head"><h2>More</h2><button type="button" class="nl-pill" data-nl-close>Close</button></div>
      <div class="nl-all">${rest.map((b) => (b.tagName === 'A' ? `<a href="${esc(b.getAttribute('href'))}" target="_blank" rel="noopener">${esc(labelOf(b))}</a>` : link(b.id, ''))).join('')}${usable(hold) ? `<button type="button" data-nl-view="hold-btn" title="${esc(hold.title)}">${hold.getAttribute('aria-pressed') === 'true' ? 'Hold is on' : 'Hold'}</button>` : ''}</div>
      <h3>Theme</h3><div class="nl-links">${['auto', 'light', 'dark'].map((t) => `<button type="button" class="nl-pill${t === theme ? ' on' : ''}" data-nl-theme="${t}" aria-pressed="${t === theme}">${t[0].toUpperCase()}${t.slice(1)}</button>`).join('')}</div>
      <h3>Design</h3><div class="nl-links"><button type="button" class="nl-pill" data-nl-off>Use the current design</button></div>`;
    sheet.showModal();
  }

  // ---------------------------------------------------------------- clicks
  // The cards just changed places: this click was aimed at the one that was there before.
  home.addEventListener(
    'click',
    (e) => {
      if (e.isTrusted && e.target.closest('.nl-tiles button') && performance.now() - settledAt < SETTLE_MS) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  function onClick(e) {
    const b = e.target.closest('button, a');
    if (!b) return;
    const d = b.dataset;
    if (d.nlPlace) return go(d.nlPlace);
    if (d.nlAgent) return openAgent(d.nlAgent);
    if ('nlBack' in d) return go(place, { keep: true });
    if ('nlMore' in d) return openMore();
    if ('nlDetails' in d) {
      details = !details;
      root.toggleAttribute('data-nl-details', details);
      drawBar();
      // The terminal takes the room it has now.
      return dispatchEvent(new Event('resize'));
    }
    if (d.nlFront) {
      order = [d.nlFront, ...order.filter((k) => k !== d.nlFront)];
      render();
      home.scrollTop = 0;
      return;
    }
    if (d.nlProject) {
      project = d.nlProject;
      filter = '';
      return go('agents');
    }
    if ('nlClosed' in d) return (allClosed = !allClosed), render();
    if ('nlLater' in d) return (allLater = !allLater), render();
    if ('nlClose' in d) return sheet.close();
    if ('nlOff' in d) return sheet.close(), set(false);
    if (d.nlTheme) {
      $(`#menu [data-theme-set="${d.nlTheme}"]`)?.click();
      for (const x of sheet.querySelectorAll('[data-nl-theme]')) x.classList.toggle('on', x === b), x.setAttribute('aria-pressed', String(x === b));
      return;
    }
    if (d.nlView) {
      if (sheet.open) sheet.close();
      // After this click is over: the button may open a menu that closes on the next click.
      const id = d.nlView;
      return setTimeout(() => openView(id));
    }
  }
  for (const el of [bar, places, home, sheet]) el.addEventListener('click', onClick);
  home.addEventListener('input', (e) => {
    if (e.target.id !== 'nl-filter') return;
    filter = e.target.value;
    render();
  });
  home.addEventListener('change', (e) => {
    if (e.target.id !== 'nl-project') return;
    project = e.target.value;
    render();
  });
  // An answer sent with Return leaves its field, so the card can go.
  home.addEventListener('submit', () => document.activeElement?.blur?.());
  home.addEventListener('focusout', () => setTimeout(render));

  // Counts, the update button and the connection light are the current design's own: follow them.
  let queued = false;
  new MutationObserver(() => {
    if (!on || queued) return;
    queued = true;
    setTimeout(() => ((queued = false), render()), 100);
  }).observe($('.topbar'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });

  // A session opened or hidden: Details goes with it.
  new MutationObserver(() => on && mode === 'agent' && drawBar()).observe($('#detail'), { attributes: true, attributeFilter: ['class'] });

  // ---------------------------------------------------------------- on and off
  function set(next) {
    on = next;
    try {
      if (on) localStorage.setItem(KEY, 'new');
      else localStorage.removeItem(KEY);
    } catch {}
    if (on) {
      root.dataset.look = 'new';
      closeViews();
      if (selected()) (over(), show('agent'));
      else show('home', { top: true });
    } else {
      delete root.dataset.look;
      delete root.dataset.nl;
      const done = leave;
      leave = null;
      done?.();
      showTab('agents');
    }
    redraw();
    // The terminal, and the top bar's buttons, fit the room they have now.
    dispatchEvent(new Event('resize'));
  }
  $('#newlook-btn').onclick = () => set(!on);

  if (on) {
    if (selected()) (over(), show('agent'));
    else show('home');
  }

  return {
    render,
    onSelect,
    onTab,
    isOn: () => on,
    /** The agents in the order the Agents place lists them, for next and previous. */
    ids: () => sortAgents([...agents.values()]).map((a) => a.id),
    focusFilter() {
      go('agents');
      $('#nl-filter')?.focus();
    },
  };
}
