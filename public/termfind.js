// Find in a terminal: a word in what the agent wrote, however far back, highlighted and scrolled to,
// with the next and the one before. Its whole scrollback is searched, ignoring case; a line the
// terminal wrapped is searched as one.

/**
 * Where `q` is in the rows of a terminal: [{ row, col, len }], top to bottom. `rows` are
 * [{ text, wrapped }] (wrapped: the row goes on from the one above), each `cols` wide but the last.
 */
export function matchesIn(rows, cols, q) {
  const needle = String(q ?? '').toLowerCase();
  if (!needle) return [];
  const out = [];
  for (let i = 0; i < rows.length; ) {
    // A line as written: this row and the rows wrapped from it.
    let j = i + 1;
    while (j < rows.length && rows[j].wrapped) j++;
    const text = rows
      .slice(i, j)
      .map((r, k) => (k < j - i - 1 ? r.text.padEnd(cols).slice(0, cols) : r.text))
      .join('')
      .toLowerCase();
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
      out.push({ row: i + Math.floor(at / cols), col: at % cols, len: needle.length });
    }
    i = j;
  }
  return out;
}

/** The rows of an xterm's buffer, for matchesIn. */
function rowsOf(xterm) {
  const buf = xterm.buffer.active;
  const rows = [];
  for (let y = 0; y < buf.length; y++) {
    const line = buf.getLine(y);
    rows.push({ text: line?.translateToString(true) ?? '', wrapped: !!line?.isWrapped });
  }
  return rows;
}

/**
 * The find bar of a terminal. `xterm()` gives the terminal; the bar (`bar`) has an input, a count
 * and ↑ ↓ ✕ buttons. Returns { open, close }.
 */
export function termFind(bar, xterm) {
  const input = bar.querySelector('input');
  const count = bar.querySelector('.term-find-n');
  let hits = [];
  let at = -1;
  const show = () => {
    const t = xterm();
    if (!t) return;
    count.textContent = input.value ? (hits.length ? `${at + 1} of ${hits.length}` : 'None') : '';
    if (at < 0) return t.clearSelection();
    const h = hits[at];
    t.select(h.col, h.row, h.len);
    // In the middle of the screen when it can be.
    t.scrollToLine(Math.max(0, h.row - Math.floor(t.rows / 2)));
  };
  const search = (from) => {
    const t = xterm();
    if (!t) return;
    hits = matchesIn(rowsOf(t), t.cols, input.value);
    // The last one at or above where it was: the newest output is usually what is looked for.
    at = hits.length ? hits.findLastIndex((h) => h.row <= from) : -1;
    if (hits.length && at < 0) at = hits.length - 1;
    show();
  };
  const step = (d) => {
    if (!hits.length) return search(Infinity);
    at = (at + d + hits.length) % hits.length;
    show();
  };
  input.addEventListener('input', () => search(Infinity));
  bar.addEventListener('submit', (e) => e.preventDefault());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && !e.isComposing) {
      // Enter: the one before (up, to older output); Shift+Enter: the next.
      e.preventDefault();
      step(e.shiftKey ? 1 : -1);
    }
  });
  bar.querySelector('[data-find="prev"]').addEventListener('click', () => step(-1));
  bar.querySelector('[data-find="next"]').addEventListener('click', () => step(1));
  bar.querySelector('[data-find="close"]').addEventListener('click', () => close());
  function open() {
    bar.hidden = false;
    input.focus();
    input.select();
    if (input.value) search(Infinity);
  }
  function close() {
    bar.hidden = true;
    hits = [];
    at = -1;
    count.textContent = '';
    const t = xterm();
    t?.clearSelection();
    t?.focus();
  }
  return { open, close };
}
