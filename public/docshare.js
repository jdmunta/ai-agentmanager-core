// PDF and Google Doc for a document to hand to a team (src/docshare.js): the buttons a dialog puts
// next to its own, their state, and what a press does. `kind` is memo (an agent's id) or review (a
// docs review's id). The PDF opens in its own tab, where a phone can share it.

export function initDocShare({ api, esc, toast, ago }) {
  const known = new Map(); // "kind:ref" -> what the server said last
  const asked = new Set();
  const at = (key) => key.split(':');

  function inner(key) {
    const [kind, ref] = at(key);
    const v = known.get(key);
    const google = v?.busy
      ? '<button type="button" class="small" disabled>Making the Google Doc…</button>'
      : `${v?.url ? `<a class="small doc-btn has" href="${esc(v.url)}" target="_blank" rel="noopener" title="Made ${esc(ago(v.at))}. Private to you until you press Share in Google Docs">Google Doc ↗</a>` : ''}${
          v?.current ? '' : `<button type="button" class="small" data-docshare-google title="${v?.url ? 'It changed since. Makes a new Google Doc; the earlier one stays as it is' : 'Make a formatted Google Doc in your Drive, through the Google Drive connector of your Claude account. Private to you until you share it'}">${v?.url ? 'New Google Doc' : 'Google Doc'}</button>`
        }`;
    return `<a class="small doc-btn" href="/api/doc-share/${kind}/${encodeURIComponent(ref)}/pdf" target="_blank" rel="noopener" title="A formatted PDF, opened in its own tab to save or share">PDF ↗</a>${google}${v?.error && !v.busy ? `<span class="hint error" title="${esc(v.error)}">Google Doc: ${esc(v.error.slice(0, 120))}</span>` : ''}`;
  }

  const draw = (key) => {
    for (const el of document.querySelectorAll('[data-docshare]')) if (el.dataset.docshare === key) el.innerHTML = inner(key);
  };

  async function load(key) {
    const [kind, ref] = at(key);
    asked.add(key);
    try {
      known.set(key, await api('GET', `/doc-share/${kind}/${encodeURIComponent(ref)}`));
      draw(key);
    } catch {
      // Not written yet, or gone: the buttons stay as they are.
    }
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest?.('[data-docshare-google]');
    if (!b) return;
    const key = b.closest('[data-docshare]').dataset.docshare;
    const [kind, ref] = at(key);
    b.disabled = true;
    try {
      known.set(key, await api('POST', `/doc-share/${kind}/${encodeURIComponent(ref)}/google`));
      toast('Making the Google Doc: its link comes here in a minute or two', 5000);
    } catch (err) {
      toast(err.message, 7000);
    }
    draw(key);
  });

  return {
    /** The buttons, for a dialog's HTML. Asks for their state again when `fresh`. */
    html(kind, ref, { fresh = false } = {}) {
      const key = `${kind}:${ref}`;
      if (fresh || !asked.has(key)) load(key);
      return `<span class="doc-buttons docshare" data-docshare="${esc(key)}">${inner(key)}</span>`;
    },
    changed({ kind, ref }) {
      const key = `${kind}:${ref}`;
      if (asked.has(key)) load(key).then(() => known.get(key)?.url && known.get(key).current && toast('The Google Doc is ready', 4000));
    },
  };
}
