// The simple view of an agent's page (☰ → Agent page): the same pieces renderDetail draws (app.js),
// with fewer in view. Up to four buttons, what it found first, and the rest in groups that open when
// wanted. Nothing is drawn twice: every button is moved, not copied, so it keeps its action, its
// state and its title, and one added to the page later is still shown.

const KEY = 'agentmgr.agentpage';
const MAIN = 4;

/**
 * The buttons that stay at the top (data-act names), always in this order so none moves about:
 * the session first, then only what this agent has waiting for you.
 */
export function mainActs(a) {
  const changed = Boolean(a.git?.dirtyFiles || Object.keys(a.changed ?? {}).length || a.prs?.some((p) => p.state === 'OPEN'));
  return [
    a.status === 'error' && !a.workdir && 'start',
    a.status === 'preparing' && !a.runtime?.running && 'plan',
    'terminal',
    a.questions?.some((q) => !q.answer) && 'questions',
    a.aiReview?.verdict && !a.aiReview.seen && 'overview',
    changed && 'changes',
    a.conflicts?.length > 0 && 'overlaps',
    'side',
  ].filter(Boolean);
}

const MENU = [
  ['Its work', ['changes', 'overview', 'questions', 'overlaps', 'timeline', 'trace', 'outcome-open', 'design-map']],
  ['Look deeper', ['side', 'debug', 'security', 'reverse']],
  ['Session', ['terminal', 'plan', 'start', 'stop', 'shell', 'fresh', 'fork', 'desktop', 'cloud-move']],
  ['Set up', ['edit', 'attach', 'mcp', 'keep', 'refresh']],
];

/**
 * Put the page's pieces in the simple view's order. `page` holds what renderDetail drew;
 * `open` has the groups the person opened.
 */
export function arrangeDetail(page, a, { open, esc }) {
  const doc = page.ownerDocument;
  const el = (html) => {
    const d = doc.createElement('div');
    d.innerHTML = html;
    return d.firstElementChild;
  };
  const fold = (id, title, note, nodes) => {
    const kids = nodes.filter(Boolean);
    if (!kids.length) return null;
    const f = el(`<details class="sp-fold" data-id="fold-${id}" ${open.has(id) ? 'open' : ''}><summary data-sp-fold="${id}"><b>${title}</b><span>${esc(note)}</span></summary><div class="sp-fold-body"></div></details>`);
    f.lastElementChild.append(...kids);
    return f;
  };

  // ---- the buttons at the top: four at most, and More in groups
  const actions = page.querySelector('.d-actions');
  const more = actions?.querySelector('.d-more');
  const menu = more?.querySelector('.menu');
  if (menu) {
    const all = new Map([...actions.querySelectorAll('button[data-act]')].filter((b) => b.dataset.act !== 'more').map((b) => [b.dataset.act, b]));
    const main = mainActs(a).filter((act) => all.has(act) && !all.get(act).disabled).slice(0, MAIN);
    const top = main.map((act) => all.get(act));
    const rest = new Map([...all].filter(([act]) => !main.includes(act)));
    for (const b of rest.values()) b.classList.remove('primary');
    menu.textContent = '';
    const group = (title, buttons) => {
      if (!buttons.length) return;
      for (const b of buttons) b.setAttribute('role', 'menuitem');
      const g = el(`<div class="sp-group" role="group" aria-label="${title}"><span class="sp-group-name">${title}</span></div>`);
      g.append(...buttons);
      menu.append(g);
    };
    const take = (act) => {
      const b = rest.get(act);
      rest.delete(act);
      return b;
    };
    const del = take('delete');
    const groups = MENU.map(([title, acts]) => [title, acts.map(take).filter(Boolean)]);
    groups.at(-1)[1].push(...rest.values(), ...(del ? [del] : []));
    for (const [title, buttons] of groups) group(title, buttons);
    actions.prepend(...top);
  }

  // ---- the brief: what was found first; what could be asked for in groups
  const brief = page.querySelector('.brief');
  const folds = [];
  if (brief) {
    const head = brief.querySelector(':scope > h3');
    const asks = [...(head?.querySelectorAll('.brief-actions > button') ?? [])];
    const rows = [...brief.querySelectorAll(':scope > .plan-row')];
    const offers = rows.filter((r) => !r.querySelector('b')).map((r) => r.firstElementChild);
    for (const r of rows) if (!r.querySelector('b')) r.remove();
    const share = brief.querySelector(':scope > .share-row');
    const results = brief.querySelector(':scope > .results');
    const docs = share ? [...share.querySelectorAll('.doc-buttons > *')] : [];
    // Written, or being written: shown. The others can be written.
    const ready = docs.filter((b) => b.classList.contains('has') || (b.disabled && b.dataset.doc));
    const could = docs.filter((b) => !ready.includes(b));
    share?.remove();
    if (results) head ? head.after(results) : brief.prepend(results);
    if (ready.length) {
      const row = el('<div class="brief-grid sp-docs"><section class="wide"><h4>Documents</h4><div class="sp-chips"></div></section></div>');
      row.querySelector('.sp-chips').append(...ready);
      brief.append(row);
    }
    const chips = (nodes) => {
      const c = el('<div class="sp-chips"></div>');
      c.append(...nodes);
      return nodes.length ? c : null;
    };
    for (const b of [...asks, ...could, ...offers]) b.classList.remove('primary', 'ghost');
    folds.push(
      fold('views', 'Get another view', 'Explained, thought through or reviewed by AI', [chips(asks)]),
      fold('docs', 'Write a document', 'For reviewers and stakeholders', [chips(could)]),
      fold('rules', 'Change how it works', 'On its own, or checking with you first', [chips(offers)]),
    );
  }

  // ---- the cards under it: its pull requests when there are some, the rest in groups
  const grid = page.querySelector(':scope > .grid');
  if (grid) {
    const cards = new Map();
    for (const c of [...grid.children]) cards.set(c.querySelector('h3')?.firstChild?.textContent.trim() ?? '', c);
    const card = (name) => {
      const c = cards.get(name);
      cards.delete(name);
      return c;
    };
    const inGrid = (nodes) => {
      const l = nodes.filter(Boolean);
      const g = el('<div class="grid"></div>');
      g.append(...l);
      return l.length ? g : null;
    };
    const prs = card('Pull requests');
    const bugs = card('Bugs');
    const notes = card('Notes');
    // With the group open they all stay in it: a card does not move away while a note is typed in it.
    const links = [];
    for (const [c, has] of [[prs, a.prs?.length], [bugs, a.bugs?.length], [notes, a.notes?.trim()]]) if (c && (!has || open.has('links'))) links.push(c);
    folds.push(fold('links', 'Add a link or note', 'A pull request, a bug, or something to remember', [inGrid(links)]));
    const shown = [prs, bugs, notes].filter((c) => c && !links.includes(c));
    folds.push(fold('session', 'Session and workspace', [a.git?.branch, a.model].filter(Boolean).join(', ') || 'Folder, branch, tokens and history', [inGrid([card('Session'), card('Workspace'), ...cards.values()])]));
    grid.append(...shown);
    if (!shown.length) grid.remove();
  }
  const list = folds.filter(Boolean);
  if (list.length) {
    const box = el('<div class="sp-folds"></div>');
    box.append(...list);
    page.append(box);
  }
}

/** The choice (kept in this browser), the groups opened, and the page in the order chosen. */
export function initSimplePage({ $, esc, redraw }) {
  const open = new Set(); // the same groups for the next agent
  const tpl = document.createElement('template');
  let on = false;
  try {
    on = localStorage.getItem(KEY) === 'simple';
  } catch {}
  let last = { key: '', html: '' };
  const mark = () => {
    for (const b of document.querySelectorAll('[data-agentpage-set]')) {
      const mine = (b.dataset.agentpageSet === 'simple') === on;
      b.classList.toggle('on', mine);
      b.setAttribute('aria-pressed', String(mine));
    }
  };
  function set(next) {
    on = next;
    try {
      if (on) localStorage.setItem(KEY, 'simple');
      else localStorage.removeItem(KEY);
    } catch {}
    mark();
    redraw();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-agentpage-set]');
    if (b) set(b.dataset.agentpageSet === 'simple');
  });
  $('#detail-body').addEventListener('click', (e) => {
    const s = e.target.closest('[data-sp-fold]');
    if (!s) return;
    // Opened here rather than by the browser, so it stays open when the page is drawn again.
    e.preventDefault();
    const id = s.dataset.spFold;
    if (!open.delete(id)) open.add(id);
    redraw();
  });
  mark();
  return {
    /** renderDetail's page, as it is or in the simple view's order. */
    page(html, a) {
      if (!on) return html;
      const key = `${a.id}|${[...open]}|${html}`;
      if (last.key !== key) {
        tpl.innerHTML = '<div></div>';
        const root = tpl.content.firstChild;
        root.innerHTML = html;
        arrangeDetail(root, a, { open, esc });
        last = { key, html: root.innerHTML };
        tpl.innerHTML = '';
      }
      return last.html;
    },
  };
}
