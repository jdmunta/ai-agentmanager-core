// Tables copied from a terminal paste as tables. Claude Code draws a table with box lines
// (┌─┬─┐ │ a │ b │ ├─┼─┤), and a markdown one is | a | b | with |---|: as plain text, an email or a
// document lines them up in its own font, and the columns fall apart. When what is copied holds
// a table, the clipboard also gets it as HTML (a real table, the rest as lines of text), which
// Mail, Gmail, Docs and Word paste as a table. The plain text stays as it was, for a terminal or
// an editor. Nothing changes for a copy without a table.

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// A line of the table's frame: box-drawing characters, or a markdown |---|:--:| rule.
const FRAME = /^[\s─━═┌┐└┘├┤┬┴┼╭╮╰╯╞╡╪╤╧╔╗╚╝╠╣╦╩╬║+]+$/;
const RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
// A row: between bars, at the start and the end.
const ROW = /^\s*[│|║].*[│|║]\s*$/;

const isFrame = (l) => FRAME.test(l) && /[─━═]/.test(l);
const isRule = (l) => RULE.test(l) && l.includes('-');
const cellsOf = (l) =>
  l
    .trim()
    .replace(/^[│|║]|[│|║]$/g, '')
    .split(/[│|║]/)
    .map((c) => c.trim());

/**
 * The text in pieces: [{ text }] for lines that aren't a table, [{ head, rows }] for a table
 * (head: its first row's cells when a rule follows it, else null; rows: lists of cells).
 */
export function tablesIn(text) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const out = [];
  let plain = [];
  const flush = () => plain.length && (out.push({ text: plain.join('\n') }), (plain = []));
  for (let i = 0; i < lines.length; ) {
    // A table: frame and row lines in a run, with two rows or more.
    let j = i;
    while (j < lines.length && (isFrame(lines[j]) || isRule(lines[j]) || ROW.test(lines[j]))) j++;
    const block = lines.slice(i, j);
    const rowLines = block.filter((l) => ROW.test(l) && !isRule(l));
    if (rowLines.length < 2) {
      plain.push(lines[i]);
      i++;
      continue;
    }
    flush();
    // Rows between the frame's inner lines. When each row has a line of the frame under it, a row
    // that takes more than one line (a long cell wrapped) is put back together.
    const groups = [[]];
    let inner = 0;
    for (const l of block) {
      if (isFrame(l) || isRule(l)) {
        if (groups.at(-1).length) {
          groups.push([]);
          inner++;
        }
      } else groups.at(-1).push(cellsOf(l));
    }
    const filled = groups.filter((g) => g.length);
    const join = (g) => g[0].map((_, k) => g.map((r) => r[k] ?? '').filter(Boolean).join(' '));
    const rows = inner > 1 ? filled.map(join) : filled.flat();
    // A header: the first row, when a line of the frame comes right after it.
    const firstRow = block.findIndex((l) => ROW.test(l) && !isRule(l));
    const after = block[firstRow + 1];
    const head = after !== undefined && (isFrame(after) || isRule(after)) && rows.length > 1 ? rows[0] : null;
    out.push({ head, rows: head ? rows.slice(1) : rows });
    i = j;
  }
  flush();
  return out;
}

/** HTML for the clipboard when the text holds a table, else null. */
export function tableHtml(text) {
  const parts = tablesIn(text);
  if (!parts.some((p) => p.rows)) return null;
  const cell = (tag, c) => `<${tag} style="border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top">${escHtml(c)}</${tag}>`;
  return parts
    .map((p) => {
      if (!p.rows) {
        const t = p.text.replace(/^\n+|\n+$/g, '');
        return t ? `<div>${t.split('\n').map(escHtml).join('<br>')}</div>` : '';
      }
      const width = Math.max(p.head?.length ?? 0, ...p.rows.map((r) => r.length));
      const pad = (r) => [...r, ...Array(width - r.length).fill('')];
      return `<table style="border-collapse:collapse;margin:6px 0">${p.head ? `<thead><tr>${pad(p.head).map((c) => cell('th', c)).join('')}</tr></thead>` : ''}<tbody>${p.rows.map((r) => `<tr>${pad(r).map((c) => cell('td', c)).join('')}</tr>`).join('')}</tbody></table>`;
    })
    .join('');
}

/**
 * Copying from `el`: with a table in what is copied (`selected()`, the text selected), the
 * clipboard gets the HTML table beside the plain text.
 */
export function richCopy(el, selected) {
  el.addEventListener(
    'copy',
    (e) => {
      const text = selected();
      const html = text && tableHtml(text);
      if (!html || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', text);
      e.clipboardData.setData('text/html', html);
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}

/** Writes `text` to the clipboard, with its tables as HTML beside it where the browser allows. */
export async function writeRich(text) {
  const html = tableHtml(text);
  if (html && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      return;
    } catch {
      // Not allowed, or HTML not taken here: the plain text, as before.
    }
  }
  await navigator.clipboard.writeText(text);
}
