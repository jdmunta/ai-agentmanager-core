// This computer's name, color and badge in the top bar and the browser tab, to tell one Agent
// Manager from another (src/computer.js), and the window that sets them. Not shown until named.

const ICONS = ['🏠', '🏢', '💻', '🖥️', '🧪', '🚀'];

export const initialsOf = (name) =>
  String(name ?? '')
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0].toUpperCase())
    .join('');

export function initComputer({ api, esc, toast, $ }) {
  const chip = $('#computer-chip');
  const dialog = $('#computer-dialog');
  const form = $('#computer-form');
  let now = null; // as saved
  let draft = null; // as in the open window

  const badge = (c) =>
    `<span class="computer-badge" style="--computer:${esc(c.colors[c.color])}" aria-hidden="true">${c.picture ? `<img src="${esc(c.picture)}" alt="" />` : esc(c.icon || initialsOf(c.name) || '·')}</span>`;

  let waiting = 0;
  /** The browser tab's title: how many agents wait, the computer, the app. */
  function title(n = waiting) {
    waiting = n;
    document.title = `${n ? `(${n}) ` : ''}${now?.name ? `${now.name} · ` : ''}AI Agent Manager`;
  }

  function show(c) {
    now = c;
    const named = Boolean(c?.name);
    chip.hidden = !named;
    document.body.classList.toggle('computer-named', named);
    if (named) {
      document.body.style.setProperty('--computer', c.colors[c.color]);
      chip.innerHTML = `${badge(c)}<span class="computer-name">${esc(c.name)}</span>`;
      chip.title = `This Agent Manager runs on ${c.name} (${c.host}). Change its name, color or picture`;
      chip.setAttribute('aria-label', `This computer: ${c.name}`);
    }
    $('#computer-btn').textContent = named ? `This computer: ${c.name}…` : 'Name this computer…';
    // The name offered when it is added to an iPhone's Home Screen.
    let meta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-title' })));
    meta.content = named ? c.name : 'Agent Manager';
    title();
  }

  async function load() {
    try {
      show(await api('GET', '/computer'));
    } catch {
      $('#computer-btn').hidden = true; // an older daemon
    }
  }

  function draw() {
    const c = { ...draft, name: form.name.value.trim() };
    $('#computer-preview').innerHTML = `${badge(c)}<span class="computer-name">${esc(c.name || c.host)}</span>`;
    $('#computer-colors').innerHTML = Object.entries(c.colors)
      .map(([k, hex]) => `<button type="button" role="radio" data-computer-color="${esc(k)}" aria-checked="${k === c.color}" aria-label="${esc(k)}" title="${esc(k)}" class="${k === c.color ? 'on' : ''}" style="--sw:${esc(hex)}"></button>`)
      .join('');
    $('#computer-icons').innerHTML = [['', initialsOf(c.name) || 'Aa', 'Its initials'], ...ICONS.map((i) => [i, i, i])]
      .map(([v, text, label]) => `<button type="button" role="radio" data-computer-icon="${esc(v)}" aria-checked="${!c.picture && c.icon === v}" aria-label="${esc(label)}" class="${!c.picture && c.icon === v ? 'on' : ''}">${esc(text)}</button>`)
      .join('');
    $('#computer-picture-clear').hidden = !c.picture;
  }

  async function open() {
    $('#computer-error').hidden = true;
    try {
      show(await api('GET', '/computer'));
    } catch (err) {
      return toast(`Error: ${err.message}`, 5000);
    }
    draft = { ...now };
    form.name.value = now.name;
    form.name.placeholder = now.host;
    form.picture.value = '';
    draw();
    dialog.showModal();
  }

  /** The middle of a picture as a 96 × 96 JPEG, small enough to keep and send with the page. */
  async function small(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = Object.assign(new Image(), { src: url });
      await img.decode();
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = Object.assign(document.createElement('canvas'), { width: 96, height: 96 });
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 96, 96);
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 96, 96);
      return canvas.toDataURL('image/jpeg', 0.85);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const fail = (message) => {
    $('#computer-error').textContent = message;
    $('#computer-error').hidden = false;
  };
  form.name.addEventListener('input', draw);
  form.picture.addEventListener('change', async () => {
    const file = form.picture.files[0];
    if (!file) return;
    $('#computer-error').hidden = true;
    try {
      draft = { ...draft, picture: await small(file), icon: '' };
      draw();
    } catch {
      fail("That file can't be shown as a picture. Try a PNG or JPEG.");
    }
  });
  dialog.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    let focus = null;
    if (b.dataset.computerColor) [draft.color, focus] = [b.dataset.computerColor, `[data-computer-color="${b.dataset.computerColor}"]`];
    else if ('computerIcon' in b.dataset) {
      Object.assign(draft, { icon: b.dataset.computerIcon, picture: null });
      focus = `[data-computer-icon="${b.dataset.computerIcon}"]`;
    } else if (b.id === 'computer-picture-clear') {
      draft.picture = null;
      form.picture.value = '';
    } else if (b.dataset.computerName) form.name.value = b.dataset.computerName;
    else if (b.id === 'computer-cancel') return dialog.close();
    else return;
    draw();
    if (focus) dialog.querySelector(focus)?.focus(); // drawn again: the keyboard stays where it was
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const name = form.name.value.trim();
      show(await api('PUT', '/computer', { name, color: draft.color, ...(draft.picture ? { picture: draft.picture } : { picture: null, icon: draft.icon }) }));
      dialog.close();
      toast(name ? `This computer is ${name}` : 'The name is no longer shown');
    } catch (err) {
      fail(err.message);
    }
  });
  chip.onclick = open;
  $('#computer-btn').onclick = open;
  load();
  return { title, open, load };
}
