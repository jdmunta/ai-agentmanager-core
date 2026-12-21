// Ways of thinking in New agent: critical thinking, systems thinking and thinking differently, ticked
// to put them in each new agent's instructions. Those in "lenses" in config.json come ticked
// (lenses.js on the server). Think in an agent's Brief applies them to one already running.

export function initLenses({ api, $, esc }) {
  const slot = $('#new-lenses');
  let list = [];

  async function load() {
    // Not the ones from last time while these load: a tick on them would be lost when they are drawn again.
    list = [];
    slot.innerHTML = '';
    try {
      list = (await api('GET', '/lenses')).list;
    } catch {
      list = [];
    }
    slot.innerHTML = list.length
      ? `<div class="snippet-row lens-row"><span>Think it through</span>
        ${list.map((l) => `<label class="check snippet-chip" title="${esc(l.title)}"><input type="checkbox" data-lens="${esc(l.key)}" ${l.on ? 'checked' : ''} /> ${esc(l.short)}</label>`).join('')}</div>`
      : '';
  }

  return {
    /** New agent opened: the lenses, ticked as set in config. */
    open: load,
    /** The ticked lenses' keys, for POST /agents; undefined when they could not be loaded (the server uses config). */
    chosen() {
      if (!list.length) return undefined;
      return [...slot.querySelectorAll('input[data-lens]:checked')].map((i) => i.dataset.lens);
    },
  };
}
