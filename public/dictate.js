// Speak instead of typing: a 🎤 at the corner of the text box you are in (a reply to an agent, a
// new agent's request, a note for its review…). What you say goes in where the cursor is, as you
// speak; press it again (or Esc) to stop. It uses the browser's own speech recognition, which may
// send the audio to the browser's maker to turn it into text. Not offered in code, terminals and
// boxes that type into a page.

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const SKIP = '.xterm, .monaco-editor, .code-area, .clip-box, .rb-edit, #browser-live-keys, [readonly], [disabled], [data-no-dictate]';

/** The box's text with `heard` put between what came before and after the cursor. */
export function insertHeard(before, heard, after) {
  const text = String(heard).trim();
  if (!text) return { value: before + after, caret: before.length };
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const tail = after && !/^\s/.test(after) ? ' ' : '';
  const value = before + lead + text + tail + after;
  return { value, caret: (before + lead + text).length };
}

export function initDictate({ toast }) {
  if (!Recognition) return { supported: false };
  const mic = Object.assign(document.createElement('button'), { type: 'button', className: 'dictate-mic', textContent: '🎤', hidden: true });
  mic.title = 'Speak instead of typing (Esc stops). Your browser may send the audio to its maker to turn it into text.';
  mic.setAttribute('aria-label', 'Speak instead of typing');
  document.body.append(mic);
  let box = null; // the text box the mic belongs to
  let rec = null; // { r, box, before, after }

  const usable = (el) => el instanceof HTMLTextAreaElement && !el.closest(SKIP) && el.offsetParent !== null;
  const place = () => {
    if (!box || !box.isConnected || box.offsetParent === null) return hide();
    // A modal dialog keeps clicks to itself, so the mic goes in the box's dialog.
    const home = box.closest('dialog[open]') ?? document.body;
    if (mic.parentNode !== home) home.append(mic);
    const r = box.getBoundingClientRect();
    mic.hidden = false;
    mic.style.left = `${Math.max(4, r.right - mic.offsetWidth - 4)}px`;
    mic.style.top = `${Math.max(4, r.bottom - mic.offsetHeight - 4)}px`;
  };
  // The page redraws around the box (an agent's update), so follow it while shown.
  let timer = null;
  const hide = () => {
    if (rec) return;
    box = null;
    mic.hidden = true;
    clearInterval(timer);
    timer = null;
  };

  const stop = () => {
    const r = rec?.r;
    rec = null;
    mic.classList.remove('listening');
    mic.textContent = '🎤';
    try {
      r?.stop();
    } catch {}
    if (document.activeElement !== box) hide();
  };

  const start = () => {
    if (!box) return;
    const r = new Recognition();
    r.lang = navigator.language || 'en-US';
    r.interimResults = true;
    r.continuous = true;
    r.maxAlternatives = 1;
    const at = box.selectionStart ?? box.value.length;
    const end = box.selectionEnd ?? at;
    rec = { r, box, before: box.value.slice(0, at), after: box.value.slice(end) };
    const mine = rec;
    r.onresult = (e) => {
      if (rec !== mine) return;
      const heard = [...e.results].map((x) => x[0].transcript).join(' ');
      const { value, caret } = insertHeard(mine.before, heard, mine.after);
      mine.box.value = value;
      mine.box.setSelectionRange?.(caret, caret);
      mine.box.dispatchEvent(new Event('input', { bubbles: true }));
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Microphone blocked: allow it for this page to speak instead of typing', 6000);
      else if (e.error !== 'no-speech' && e.error !== 'aborted') toast(`Couldn't hear that (${e.error})`, 4000);
    };
    r.onend = () => {
      if (rec === mine) stop();
    };
    try {
      r.start();
    } catch {
      rec = null;
      return;
    }
    mic.classList.add('listening');
    mic.textContent = '●';
  };

  // Keep the focus in the box: the mic is pressed, not focused.
  mic.addEventListener('pointerdown', (e) => e.preventDefault());
  mic.addEventListener('mousedown', (e) => e.preventDefault());
  mic.addEventListener('click', () => {
    if (rec) return stop();
    box?.focus();
    start();
  });
  document.addEventListener('focusin', (e) => {
    if (rec && e.target !== rec.box) stop();
    if (!usable(e.target)) return hide();
    box = e.target;
    place();
    timer ??= setInterval(place, 400);
  });
  document.addEventListener('focusout', () => setTimeout(() => {
    if (!usable(document.activeElement)) hide();
  }, 150));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && rec) {
      e.stopPropagation();
      stop();
    }
  }, true);
  const follow = () => box && requestAnimationFrame(place);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', follow);
  document.addEventListener('input', (e) => e.target === box && follow());
  return { supported: true, stop };
}
