// The browser's Back closes what is open over the page (a dialog, Map or Architecture) instead of
// leaving the app. Each one opened adds a history entry; Back goes to the one before and closes
// everything opened after it. One closed by its own Close takes its entry back off when it is the
// last opened (otherwise that entry stays, and a later Back passes over it).

const open = []; // [{ id, close }], oldest first
// Ids go on rising across reloads: an entry left by the page before (a dialog open when it was
// reloaded) has a lower one, so Back to it still closes what this page opened.
let next = Date.now() * 1000;
// The last one opened just closed itself: its entry goes, unless something opens at once (one
// dialog opening another as it closes) and takes the entry over.
let going = null;
let backing = 0; // Backs of our own on the way: they close nothing

const inPage = typeof window !== 'undefined';
// The page's own address changes (an agent picked, a view's hash) keep the entry's place.
if (inPage) {
  const replace = history.replaceState.bind(history);
  history.replaceState = (state, title, url) => replace(state ?? history.state, title, url);
}

/** Something opened over the page; `close` closes it. Returns done(), to call when it closed itself. */
export function overPage(close) {
  const id = next++;
  if (going) {
    clearTimeout(going);
    going = null;
    history.replaceState({ over: id }, '');
  } else history.pushState({ over: id }, '');
  open.push({ id, close });
  return () => {
    const i = open.findIndex((x) => x.id === id);
    if (i < 0) return;
    open.splice(i, 1);
    if (i === open.length && history.state?.over === id)
      going = setTimeout(() => {
        going = null;
        backing++;
        history.back();
      }, 0);
  };
}

if (inPage)
  addEventListener('popstate', (e) => {
    const at = e.state?.over ?? 0;
    if (backing) {
      // Ours. Something opened while it was on the way gets its entry back on top.
      backing--;
      const top = open.at(-1);
      if (top && top.id > at) history.pushState({ over: top.id }, '');
      return;
    }
    while (open.length && open.at(-1).id > at) open.pop().close();
  });

/** What Escape does on a dialog: its cancel (which it can refuse), then close. */
export function cancelDialog(d) {
  if (d.requestClose) return d.requestClose();
  if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close();
}

// Every dialog shown over the page (modal; not one docked beside it) gets an entry.
const watched = new WeakMap();
if (inPage)
  new MutationObserver((changes) => {
    for (const { target: d } of changes) {
      if (d.tagName !== 'DIALOG') continue;
      if (d.open && !watched.has(d) && d.matches(':modal')) watched.set(d, overPage(() => d.open && cancelDialog(d)));
      else if (!d.open && watched.has(d)) {
        const done = watched.get(d);
        watched.delete(d);
        done();
      }
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });
