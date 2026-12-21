// Split screen, like editor groups in VS Code: the area beside the agents list splits right or
// down into groups, each showing one agent's session (its Claude session or a shell). The main
// group is the usual panel (the agent's details and terminal); the others are terminals.
// Keys: Cmd+\ or Ctrl+Shift+\ splits, Ctrl+Shift+1…6 focuses a group, Ctrl+Shift+X closes one.
// Load a session into a group by dragging an agent onto it (onto its right or bottom edge to split
// there), with the group's picker, or by clicking an agent in the list while that group is active.
// The layout and what each group shows are kept per browser.

import { termFont, pinchFont } from './termfont.js';
import { touchScroll } from './touchscroll.js';
import { richCopy } from './termcopy.js';

const SAVED = 'agentmgr.groups';
const MAX_GROUPS = 6;
// What a terminal answers to the program's queries (cursor position, colors, focus): never typing.
const REPLY = /^(\x1b\[[\d;?>]*[IOcRnt]|\x1b\][\d;]*[^\x07\x1b]*(\x07|\x1b\\))+$/;
const EDGE = 0.25; // a drop this close to a group's right or bottom edge splits it
const isShell = (k) => /^shell(:\d+)?$/.test(k ?? '');

// One session, several views (the main panel, groups, another window): the view you type in or
// click sets the session's size; the others show it at that size, the font scaled to fit, until
// you type in or click one of them (a view made much smaller says so). `v` is { xterm, follow }.

/** This view sent the session a size (it leads): kept briefly, so its own size coming back is not taken for another view's. */
export function sentSize(v, cols, rows) {
  const t = Date.now();
  v.sentSizes = [...(v.sentSizes ?? []).filter((x) => t - x.at < 3000), { cols, rows, at: t }];
}

/** Another view resized the session: show it at that size. */
export function followSize(v, cols, rows, box) {
  if (!(cols > 0 && rows > 0)) return;
  // Its own last size is what the session took in the end: another view's older one crossed it on
  // the way and was followed for a moment. It leads again, or larger text would still be shrunk to fit.
  const mine = v.sentSizes?.at(-1);
  if (v.follow && mine?.cols === cols && mine.rows === rows && Date.now() - mine.at < 3000) {
    // Resized while it still follows, so nothing is sent: two views can't answer each other forever.
    if (cols !== v.xterm.cols || rows !== v.xterm.rows) v.xterm.resize(cols, rows);
    return ownFont(v);
  }
  if (cols === v.xterm.cols && rows === v.xterm.rows) return;
  // A size this view sent a moment ago, coming back after it fitted again: not another view's.
  if (!v.follow && (v.sentSizes ?? []).some((x) => x.cols === cols && x.rows === rows && Date.now() - x.at < 3000)) return;
  v.follow = true;
  v.xterm.resize(cols, rows);
  fitSoon(v, box);
}

/**
 * Fit a following view once xterm has taken a new size or font in, which takes it some frames:
 * measured too early, the view would stay at the full size and no longer fit, with nothing to
 * correct it. Fitting again is harmless once it does.
 */
function fitSoon(v, box) {
  const again = () => scaleToFit(v, box);
  requestAnimationFrame(again);
  for (const ms of [120, 400, 1000]) setTimeout(again, ms);
}

/** While following: the font that fits the session's size into the panel. */
export function scaleToFit(v, box) {
  const screen = box.querySelector('.xterm-screen');
  if (!v.follow || !screen?.offsetWidth || !box.clientWidth) return;
  const f = v.xterm.options.fontSize;
  const ratio = Math.min(box.clientWidth / screen.offsetWidth, box.clientHeight / screen.offsetHeight);
  const next = Math.max(6, Math.min(termFont(), Math.floor(f * ratio * 10) / 10));
  if (Math.abs(next - f) > 0.05) v.xterm.options.fontSize = next;
  box.classList.toggle('shrunk', next < termFont() * 0.8);
}

/** A view on its own size again (it leads, or shows another session): its own font, no note. */
export function ownFont(v) {
  v.follow = false;
  v.xterm.options.fontSize = termFont();
  v.xterm.element?.parentElement?.classList.remove('shrunk');
}

/** The text size was changed in the menu. */
export function newFont(v, fit, box) {
  v.xterm.options.fontSize = termFont();
  if (v.follow) fitSoon(v, box);
  else fit();
}

/** This view sets the size again: its own font, fitted to its panel, sent to the session. */
export function leadSize(v, fit, send) {
  if (!v.follow) return;
  ownFont(v);
  try {
    fit();
  } catch {}
  sentSize(v, v.xterm.cols, v.xterm.rows);
  send({ t: 'r', cols: v.xterm.cols, rows: v.xterm.rows });
}

export function initGroups({ $, esc, agents, Terminal, FitAddon, openStream, api, upsert, toast, statusOf, pillText, engineLabel, dragged, openInMain, refitMain, mainActive, focusMain }) {
  const root = $('#groups');
  const detail = $('#detail');
  // A layout is a tree: { leaf: id } or { dir: 'row' | 'col', a, b, size } (the first part's share, %).
  let tree = { leaf: 'main' };
  let active = 'main';
  const panes = new Map(); // group id -> { el, xterm, fit, conn, agentId, kind, replaying, exited }
  let seq = 1;

  const save = () => {
    try {
      const shows = Object.fromEntries([...panes].map(([id, p]) => [id, { agentId: p.agentId, kind: p.kind }]));
      localStorage.setItem(SAVED, JSON.stringify({ tree, active, shows }));
    } catch {}
  };
  const leaves = (n = tree) => (n.leaf ? [n.leaf] : [...leaves(n.a), ...leaves(n.b)]);
  const narrow = () => matchMedia('(max-width: 760px)').matches;

  // ------------------------------------------------------------------ panes

  function makePane(id, show = {}) {
    const el = document.createElement('section');
    el.className = 'gpane';
    el.dataset.group = id;
    el.innerHTML = `
      <div class="gbar">
        <span class="pill gpill" hidden></span>
        <button class="link gname" data-g="main" title="Open in the main panel, with its details"></button>
        <select class="gkind" aria-label="Session" hidden></select>
        <span class="spacer"></span>
        <select class="gpick" aria-label="Open a session in this group" title="Open a session in this group"></select>
        <button class="ghost small" data-g="right" title="Split right (Cmd+\\ on a Mac, or Ctrl+Shift+\\)">◫</button>
        <button class="ghost small" data-g="down" title="Split down (Cmd+Shift+\\ on a Mac, or Ctrl+Alt+Shift+\\)">⬓</button>
        <button class="ghost small" data-g="close" title="Close this group; the agent keeps running (Ctrl+Shift+X)">✕</button>
      </div>
      <div class="gbody">
        <div class="gterm"></div>
        <div class="gempty"><p>Drag an agent here from the list, pick one above, or click one in the list while this group is active.</p><p class="hint">Drop on a group's right or bottom edge to split it there.</p></div>
        <div class="goverlay" hidden><span class="gover-msg"></span> <button class="small primary" data-g="resume"></button></div>
      </div>`;
    const xterm = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: termFont(),
      scrollback: 10000,
      theme: { background: '#0f1117' },
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    xterm.loadAddon(fit);
    const p = { el, xterm, fit, conn: null, agentId: null, kind: 'claude', replaying: false, exited: false, opened: false, follow: false };
    xterm.onData((d) => {
      if (p.replaying || REPLY.test(d)) return;
      lead(p);
      p.conn?.send({ t: 'i', d });
    });
    xterm.onResize(({ cols, rows }) => !p.follow && (sentSize(p, cols, rows), p.conn?.send({ t: 'r', cols, rows })));
    new ResizeObserver(() => (p.follow ? scaleToFit(p, el.querySelector('.gterm')) : refit(p))).observe(el.querySelector('.gterm'));
    panes.set(id, p);
    if (show.agentId) load(id, show.agentId, show.kind);
    return p;
  }

  const lead = (p) => leadSize(p, () => p.fit.fit(), (m) => p.conn?.send(m));
  window.addEventListener('agentmgr-termfont', () => {
    for (const p of panes.values()) if (p.opened) newFont(p, () => refit(p), p.el.querySelector('.gterm'));
  });

  function refit(p) {
    if (!p.opened || !p.agentId || !p.el.isConnected || p.follow) return;
    try {
      p.fit.fit();
    } catch {}
  }

  /** Show an agent's session (or one of its shells) in a group. */
  function load(id, agentId, kind = 'claude') {
    if (id === 'main') return openInMain(agentId, kind);
    const p = panes.get(id);
    if (!p) return;
    if (p.agentId === agentId && p.kind === kind && p.conn) return p.xterm.focus();
    disconnect(p);
    p.agentId = agentId;
    p.kind = kind;
    p.exited = false;
    p.failed = false;
    if (agents.get(agentId)) connect(p);
    renderPane(id);
    save();
  }

  function connect(p) {
    if (!p.el.isConnected) return;
    if (!p.opened) {
      p.xterm.open(p.el.querySelector('.gterm'));
      richCopy(p.el.querySelector('.gterm'), () => p.xterm?.getSelection());
      touchScroll(p.el.querySelector('.gterm'), p.xterm);
      pinchFont(p.el.querySelector('.gterm'));
      p.opened = true;
    }
    p.failed = false;
    ownFont(p);
    p.xterm.reset();
    const conn = openStream(
      { agentId: p.agentId, kind: p.kind },
      {
        onOpen: () => {
          refit(p);
          p.conn?.send({ t: 'r', cols: p.xterm.cols, rows: p.xterm.rows });
        },
        onMessage: (msg) => {
          if (p.conn !== conn) return;
          if (msg.t === 'o') return p.xterm.write(msg.d);
          if (msg.t === 'hello') {
            p.xterm.reset();
            p.replaying = true;
            p.xterm.write(msg.backlog ?? '', () => (p.replaying = false));
          } else if (msg.t === 'size') followSize(p, msg.cols, msg.rows, p.el.querySelector('.gterm'));
          else if (msg.t === 'error') toast(`Terminal unavailable: ${msg.error}`, 5000);
          else if (msg.t === 'exit') {
            if (isShell(p.kind)) p.exited = true;
            else p.xterm.write(`\r\n\x1b[2m[session exited with code ${msg.code}; session kept]\x1b[0m\r\n`);
            renderPane(groupOf(p));
          }
        },
        onClose: (ev) => {
          if (p.conn !== conn) return;
          p.conn = null;
          p.failed = true;
          if (ev.code === 1008) toast(`Terminal unavailable: ${ev.reason}`, 5000);
        },
      },
    );
    p.conn = conn;
  }

  function disconnect(p) {
    const c = p.conn;
    p.conn = null;
    c?.close();
  }

  const groupOf = (p) => [...panes].find(([, x]) => x === p)?.[0];

  /** Open sessions first (needing you, working, waiting), then the rest, most recent first. */
  function pickList() {
    const rank = (a) => (a.runtime?.attention ? 0 : a.runtime?.running && a.runtime?.busy ? 1 : a.runtime?.running ? 2 : 3);
    return [...agents.values()]
      .filter((a) => a.kind !== 'assistant' && a.workdir)
      .sort((x, y) => rank(x) - rank(y) || String(y.activeAt ?? y.createdAt ?? '').localeCompare(String(x.activeAt ?? x.createdAt ?? '')));
  }

  function renderPane(id) {
    const p = panes.get(id);
    if (!p) return;
    const el = p.el;
    const a = p.agentId && agents.get(p.agentId);
    el.classList.toggle('active', id === active);
    el.classList.toggle('empty', !a);
    const st = a ? statusOf(a) : null;
    el.classList.toggle('attention', st === 'attention');
    const pill = el.querySelector('.gpill');
    pill.hidden = !a;
    if (a) {
      pill.className = `pill gpill ${st}`;
      pill.textContent = pillText(st);
    }
    const name = el.querySelector('.gname');
    const label = a ? `${a.name}${isShell(p.kind) ? ` · shell ${p.kind.split(':')[1] ?? 1}` : ''}` : 'Empty group';
    if (name.textContent !== label) name.textContent = label;
    name.disabled = !a;
    el.querySelector('.gempty').hidden = Boolean(a);
    el.querySelector('.gterm').hidden = !a;

    // The session: the agent's own (named after its engine) or one of its shells.
    const kindSel = el.querySelector('.gkind');
    kindSel.hidden = !a;
    if (a && document.activeElement !== kindSel) {
      const shells = new Set(a.runtime?.shells ?? []);
      if (isShell(p.kind)) shells.add(Number(p.kind.split(':')[1] ?? 1));
      const opts = [['claude', engineLabel(a.engine)], ...[...shells].sort((x, y) => x - y).map((n) => [`shell:${n}`, `Shell ${n}`]), ['shell:new', '+ New shell']];
      const html = opts.map(([k, l]) => `<option value="${k}" ${k === p.kind ? 'selected' : ''}>${esc(l)}</option>`).join('');
      if (kindSel.dataset.html !== html) {
        kindSel.innerHTML = html;
        kindSel.dataset.html = html;
      }
      kindSel.value = p.kind;
    }

    const pick = el.querySelector('.gpick');
    if (document.activeElement !== pick) {
      const html = `<option value="">${a ? 'Open another…' : 'Open a session…'}</option>${pickList()
        .map((x) => `<option value="${x.id}">${esc(x.runtime?.running ? '● ' : '')}${esc(x.name)}${x.runtime?.attention ? ' (needs input)' : ''}</option>`)
        .join('')}`;
      if (pick.dataset.html !== html) {
        pick.innerHTML = html;
        pick.dataset.html = html;
      }
      pick.value = '';
    }

    // A closed session or an exited shell: start it again from here.
    const shell = isShell(p.kind);
    const closed = a && (shell ? p.exited : !a.runtime?.running && a.status !== 'preparing');
    el.querySelector('.goverlay').hidden = !closed;
    if (closed) {
      el.querySelector('.gover-msg').textContent = shell ? 'The shell has exited.' : "This agent's session is closed.";
      el.querySelector('[data-g="resume"]').textContent = shell ? 'Start a new shell' : 'Resume session';
    }
    // The agent's state arrived after the group was restored: connect now.
    if (a && !p.conn && !p.failed && !closed) connect(p);
  }

  // ------------------------------------------------------------------ layout

  function nodeEl(n) {
    if (n.leaf) {
      if (n.leaf === 'main') {
        detail.classList.toggle('gactive', active === 'main');
        return detail;
      }
      const p = panes.get(n.leaf) ?? makePane(n.leaf);
      return p.el;
    }
    const box = document.createElement('div');
    box.className = `gsplit g${n.dir}`;
    const a = nodeEl(n.a);
    const b = nodeEl(n.b);
    a.style.flex = `0 0 calc(${n.size}% - 3px)`;
    b.style.flex = '1 1 0';
    const bar = document.createElement('div');
    bar.className = `gsplitter g${n.dir}`;
    bar.setAttribute('role', 'separator');
    bar.title = 'Drag to resize; double-click to even out';
    bar.addEventListener('pointerdown', (e) => resizeFrom(e, bar, box, n, a));
    bar.addEventListener('dblclick', () => {
      n.size = 50;
      a.style.flex = `0 0 calc(50% - 3px)`;
      save();
      refitAll();
    });
    box.append(a, bar, b);
    return box;
  }

  function resizeFrom(e, bar, box, n, first) {
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing', n.dir === 'row' ? 'cols' : 'rows');
    const move = (ev) => {
      const r = box.getBoundingClientRect();
      const at = n.dir === 'row' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
      n.size = Math.round(Math.min(85, Math.max(15, at * 100)));
      first.style.flex = `0 0 calc(${n.size}% - 3px)`;
    };
    const up = () => {
      document.body.classList.remove('resizing', 'cols', 'rows');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      save();
      refitAll();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  }

  function refitAll() {
    requestAnimationFrame(() => {
      refitMain();
      for (const p of panes.values()) refit(p);
    });
  }

  /** Rebuild the layout (only when its shape changes; groups and their terminals are moved, not redrawn). */
  function layout() {
    const one = narrow() || !tree.dir;
    const top = one ? detail : nodeEl(tree);
    if (one) detail.classList.remove('gactive');
    root.classList.toggle('split', !one);
    if (root.firstElementChild !== top || root.children.length !== 1) root.replaceChildren(top);
    if (one) detail.style.removeProperty('flex');
    for (const id of panes.keys()) renderPane(id);
    refitAll();
  }

  function replace(n, id, next) {
    if (n.leaf) return n.leaf === id ? next : n;
    return { ...n, a: replace(n.a, id, next), b: replace(n.b, id, next) };
  }

  /** Split a group: a new group to its right ('row') or below it ('col'), active, showing `show` if given. */
  function split(id = active, dir = 'row', show) {
    if (leaves().length >= MAX_GROUPS) return toast(`At most ${MAX_GROUPS} groups`, 3000);
    if (narrow()) return toast('Widen the window to split the screen', 3000);
    const gid = `g${seq++}`;
    while (panes.has(`g${seq}`)) seq++;
    tree = replace(tree, id, { dir, a: { leaf: id }, b: { leaf: gid }, size: 50 });
    makePane(gid);
    active = gid;
    layout();
    if (show) load(gid, show.agentId, show.kind);
    else panes.get(gid).el.querySelector('.gpick').focus();
    save();
    return gid;
  }

  function close(id) {
    if (id === 'main') return;
    const p = panes.get(id);
    if (!p) return;
    const drop = (n) => {
      if (n.leaf) return n;
      if (n.a.leaf === id) return n.b;
      if (n.b.leaf === id) return n.a;
      return { ...n, a: drop(n.a), b: drop(n.b) };
    };
    tree = drop(tree);
    disconnect(p);
    p.xterm.dispose();
    p.el.remove();
    panes.delete(id);
    if (active === id) {
      active = 'main';
      mainActive();
    }
    layout();
    save();
  }

  function activate(id) {
    if (id === 'main') mainActive();
    else if (panes.get(id)) lead(panes.get(id));
    if (active === id) return;
    active = id;
    detail.classList.toggle('gactive', id === 'main' && Boolean(tree.dir) && !narrow());
    for (const gid of panes.keys()) panes.get(gid).el.classList.toggle('active', gid === id);
    save();
  }

  // ------------------------------------------------------------------ events

  root.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.gpane');
    activate(g ? g.dataset.group : e.target.closest('#detail') ? 'main' : active);
  }, true);
  root.addEventListener('focusin', (e) => {
    const g = e.target.closest('.gpane');
    if (g) activate(g.dataset.group);
    else if (e.target.closest('#detail')) activate('main');
  });

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-g]');
    const g = b?.closest('.gpane');
    if (!g) return;
    const id = g.dataset.group;
    const p = panes.get(id);
    switch (b.dataset.g) {
      case 'right':
        return split(id, 'row');
      case 'down':
        return split(id, 'col');
      case 'close':
        return close(id);
      case 'main': {
        if (!p.agentId) return;
        const { agentId, kind } = p;
        close(id);
        return openInMain(agentId, kind);
      }
      case 'resume':
        if (isShell(p.kind)) {
          p.exited = false;
          disconnect(p);
          connect(p);
          return renderPane(id);
        }
        try {
          upsert(await api('POST', `/agents/${p.agentId}/start`, {}));
          if (!p.conn) connect(p);
          p.xterm.focus();
        } catch (err) {
          toast(`Error: ${err.message}`, 5000);
        }
    }
  });

  root.addEventListener('change', async (e) => {
    const g = e.target.closest('.gpane');
    if (!g) return;
    const id = g.dataset.group;
    const p = panes.get(id);
    if (e.target.classList.contains('gpick') && e.target.value) {
      const agentId = e.target.value;
      e.target.blur();
      return load(id, agentId, 'claude');
    }
    if (e.target.classList.contains('gkind')) {
      let kind = e.target.value;
      e.target.blur();
      if (kind === 'shell:new') {
        try {
          kind = `shell:${(await api('POST', `/agents/${p.agentId}/shell/new`)).n}`;
        } catch (err) {
          renderPane(id);
          return toast(`Error: ${err.message}`, 5000);
        }
      }
      load(id, p.agentId, kind);
    }
  });

  // Dragging an agent from the list: onto a group to show it there, onto its right or bottom edge to split.
  const zoneOf = (e) => {
    const target = e.target.closest?.('.gpane, #detail');
    if (!target || !root.contains(target)) return null;
    const r = target.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const id = target.classList.contains('gpane') ? target.dataset.group : 'main';
    const zone = narrow() ? 'here' : x > 1 - EDGE && x - (1 - EDGE) >= y - (1 - EDGE) ? 'right' : y > 1 - EDGE ? 'down' : 'here';
    return { id, zone, target };
  };
  const clearDrop = () => root.querySelectorAll('[data-gdrop]').forEach((el) => el.removeAttribute('data-gdrop'));
  root.addEventListener('dragover', (e) => {
    const agentId = dragged();
    const z = agentId && zoneOf(e);
    if (!z) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (z.target.dataset.gdrop !== z.zone) {
      clearDrop();
      z.target.dataset.gdrop = z.zone;
    }
  });
  root.addEventListener('dragleave', (e) => {
    if (!root.contains(e.relatedTarget)) clearDrop();
  });
  root.addEventListener('drop', (e) => {
    const agentId = dragged();
    const z = agentId && zoneOf(e);
    clearDrop();
    if (!z) return;
    e.preventDefault();
    if (z.zone === 'here') {
      activate(z.id);
      return load(z.id, agentId, 'claude');
    }
    split(z.id, z.zone === 'right' ? 'row' : 'col', { agentId, kind: 'claude' });
  });
  document.addEventListener('dragend', clearDrop);

  // Keys, taken before a focused terminal gets them (plain Ctrl+\ stays the terminal's: it's "quit").
  //   Cmd+\ (Mac) or Ctrl+Shift+\: split right; with Shift (Mac) or Alt: split down.
  //   Ctrl+Shift+1…6: focus group 1…6 (left to right, top to bottom). Ctrl+Shift+X: close the active group.
  document.addEventListener('keydown', (e) => {
    const mac = e.metaKey && !e.ctrlKey;
    const ctrl = e.ctrlKey && e.shiftKey && !e.metaKey;
    let act = null;
    if (e.code === 'Backslash' && mac && !e.altKey) act = () => split(active, e.shiftKey ? 'col' : 'row');
    else if (e.code === 'Backslash' && ctrl) act = () => split(active, e.altKey ? 'col' : 'row');
    else if (ctrl && !e.altKey && /^Digit[1-6]$/.test(e.code)) act = () => focusGroup(Number(e.code.slice(5)));
    else if (ctrl && !e.altKey && e.code === 'KeyX' && active !== 'main' && tree.dir) act = () => close(active);
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  }, true);

  function focusGroup(n) {
    if (!tree.dir || narrow()) return;
    const id = leaves()[n - 1];
    if (!id) return;
    activate(id);
    if (id === 'main') return focusMain();
    const p = panes.get(id);
    if (p.opened) p.xterm.focus();
    else p.el.querySelector('.gpick').focus();
  }
  matchMedia('(max-width: 760px)').addEventListener('change', () => layout());

  // Restore the last layout.
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED) ?? 'null');
    if (saved?.tree) {
      const ids = leaves(saved.tree);
      if (ids.includes('main') && ids.length <= MAX_GROUPS) {
        tree = saved.tree;
        for (const id of ids) if (id !== 'main') makePane(id, saved.shows?.[id]);
        active = ids.includes(saved.active) ? saved.active : 'main';
        seq = Math.max(1, ...ids.map((x) => Number(x.slice(1)) || 0)) + 1;
      }
    }
  } catch {}
  layout();

  return {
    /** Agents changed: names, states and pickers in each group. */
    render() {
      for (const id of panes.keys()) renderPane(id);
    },
    /** The group a click in the list opens into, when it isn't the main one. */
    count: () => panes.size,
    activeSplit: () => (active !== 'main' && panes.has(active) && tree.dir && !narrow() ? active : null),
    load,
    split: (dir) => split(active, dir),
    removed(agentId) {
      for (const [id, p] of panes) if (p.agentId === agentId) close(id);
    },
  };
}
