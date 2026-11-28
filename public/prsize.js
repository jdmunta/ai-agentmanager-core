// The size and risk bar of a pull request (Land and Reviews): how big it is, as a bar that grows
// with its lines changed (log scale, full at 3000), split into where those lines are: under a
// high-risk path (red, striped so it reads without colour), other code, tests, docs and the rest.

const ORDER = [
  ['risk', 'high risk'],
  ['code', 'code'],
  ['tests', 'tests'],
  ['docs', 'docs'],
  ['other', 'lock files and the like'],
];

/** 40 -> "small", 300 -> "medium", 900 -> "large", 2000 -> "very large". */
export function sizeWord(lines) {
  return lines < 100 ? 'small' : lines < 500 ? 'medium' : lines < 1500 ? 'large' : 'very large';
}

/** The bar's HTML for a pull request with `size` and `parts` (see src/prsize.js), or ''. */
export function sizeBar(pr, esc) {
  const s = pr?.size;
  const p = pr?.parts;
  if (!s || !p) return '';
  const lines = s.add + s.del;
  const fill = lines ? Math.max(8, Math.min(100, (100 * Math.log10(lines + 1)) / Math.log10(3001))) : 0;
  const riskWord = p.guessed ? 'may be high risk' : 'high risk';
  const parts = ORDER.filter(([k]) => p[k]).map(([k, label]) => `${p[k]} ${k === 'risk' ? riskWord : label}`);
  const risky = p.riskPaths.length ? `\n${p.guessed ? 'Usually needs a careful look' : 'Under a high-risk path'}: ${p.riskPaths.slice(0, 6).join(', ')}${p.riskPaths.length > 6 ? ` and ${p.riskPaths.length - 6} more` : ''}` : '';
  const said = `${sizeWord(lines)}: +${s.add} −${s.del} in ${s.files} file${s.files === 1 ? '' : 's'}${parts.length ? `; ${parts.join(', ')}` : ''}`;
  const segs = ORDER.filter(([k]) => p[k])
    .map(([k]) => `<span class="size-seg size-${k}${k === 'risk' && p.guessed ? ' guessed' : ''}" style="flex-grow:${p[k]}"></span>`)
    .join('');
  return `<span class="size-bar" role="img" aria-label="${esc(`Size ${said}`)}" title="${esc(`${said[0].toUpperCase()}${said.slice(1)}${risky}`)}"><span class="size-track"><span class="size-fill" style="width:${fill.toFixed(0)}%">${segs}</span></span><span class="size-text">+${s.add} −${s.del}${p.risk ? ` <b class="size-flag${p.guessed ? ' guessed' : ''}">${p.guessed ? '⚠?' : '⚠'} ${p.riskPaths.length}</b>` : ''}</span></span>`;
}
