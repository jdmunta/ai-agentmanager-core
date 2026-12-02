// Hold (top bar): one press stops what the app does by itself (hold.js in the daemon): nothing
// starts, lands or is sent for you until you release it. Running agents keep working. A banner
// says so on every view, here and on the phone.
export function initHold({ api, $, ago, toast }) {
  const btn = $('#hold-btn');
  const banner = $('#hold-banner');
  let hold = { on: false, at: null };

  function draw() {
    btn.classList.toggle('on', hold.on);
    btn.innerHTML = hold.on ? '▶<span class="lbl"> Release</span>' : '⏸<span class="lbl"> Hold</span>';
    btn.setAttribute('aria-label', hold.on ? 'Release' : 'Hold');
    btn.title = hold.on
      ? 'Release: what was held goes on where it was'
      : 'Hold: nothing starts, lands or is sent for you by itself until you release it (the backlog, the landing train, autopilot, playbooks, triggers, answers for agents). Running agents keep working.';
    btn.setAttribute('aria-pressed', String(hold.on));
    banner.hidden = !hold.on;
    document.body.classList.toggle('held', hold.on);
    if (hold.on) {
      banner.innerHTML = `<b>On hold${hold.at ? `, set ${ago(hold.at)}` : ''}.</b> <span>Nothing starts, lands or is sent for you by itself: the backlog, the landing train, autopilot, schedules, triggers and answers for agents wait. Running agents keep working; what you do by hand still works.</span> <button type="button" class="small" data-hold-release>Release</button>`;
    }
  }

  async function set(on) {
    try {
      hold = await api('PUT', '/hold', { on });
      draw();
      toast(on ? 'On hold: nothing goes on by itself' : 'Released: what was held goes on');
    } catch (err) {
      toast(`Error: ${err.message}`, 6000);
    }
  }

  btn.onclick = () => set(!hold.on);
  banner.addEventListener('click', (e) => e.target.closest('[data-hold-release]') && set(false));

  return {
    set: (v) => {
      if (!v) return;
      hold = v;
      draw();
    },
  };
}
