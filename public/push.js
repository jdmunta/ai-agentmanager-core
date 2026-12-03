// Notifications on this device (☰ → Notifications on this device…): turns Web Push on for the
// browser it is pressed in, a phone above all (on an iPhone, the app added to the home screen), and
// lists every device that has it, with a test and a way to remove each. The daemon encrypts each
// alert for the device alone (webpush.js); which alerts go out is set in Alerts on the computer.

const bytes = (b64u) => Uint8Array.from(atob(b64u.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);

/** Why this browser can't take notifications from the page, or null when it can. */
export function cantPush({ secure = window.isSecureContext, host = location.hostname, ua = navigator.userAgent, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, hasPush = 'PushManager' in window && 'serviceWorker' in navigator } = {}) {
  if (!secure) return 'Notifications need this page over https: open Agent Manager on this device through remote access (its https address), then come back here.';
  // Remote access's own address on the Wi-Fi has a self-signed certificate, which push doesn't take.
  if (/^\d+\.\d+\.\d+\.\d+$|\.local$/.test(host) && !host.startsWith('127.')) return "This address's certificate is self-signed, and phones only take notifications from a site with a real one. Open Agent Manager at its Tailscale address (…ts.net) instead, then come back here.";
  if (/iPhone|iPad/.test(ua) && !standalone) return 'On an iPhone or iPad: tap Share → Add to Home Screen, open Agent Manager from the home screen, then come back here (☰ → Notifications on this device).';
  if (!hasPush) return "This browser can't take notifications from a web page.";
  return null;
}

export function initPush({ api, esc, toast, ago, $, onOpen }) {
  const dialog = $('#push-dialog');
  const body = $('#push-body');
  let state = null; // { publicKey, devices, alertsOn }
  let mine = null; // this browser's subscription endpoint, when it has one
  let busy = false;

  // A tap on a notification while this page is open: the service worker asks it to go there.
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.agentmgr !== 'open') return;
    const [id, view] = new URL(e.data.url, location.href).hash.slice(1).split('/');
    if (id) onOpen?.(id, view);
  });

  async function subscription() {
    const reg = await navigator.serviceWorker?.getRegistration('/');
    return (await reg?.pushManager.getSubscription()) ?? null;
  }

  function render() {
    if (!dialog.open) return;
    const why = cantPush();
    const denied = !why && Notification.permission === 'denied';
    const on = mine && state?.devices.some((d) => d.endpoint === mine);
    const here = why
      ? `<p class="hint">${esc(why)}</p>`
      : denied
        ? '<p class="error">Notifications are blocked for Agent Manager on this device. Allow them in the browser\'s site settings (on an iPhone: Settings → Notifications → Agent Manager), then come back.</p>'
        : on
          ? '<p>✓ <b>On for this device.</b></p><p><button type="button" data-push="test-here">Send a test</button> <button type="button" class="ghost" data-push="off">Turn off here</button></p>'
          : `<p><button type="button" class="primary" data-push="on"${busy ? ' disabled' : ''}>${busy ? 'Turning on…' : 'Turn on for this device'}</button></p>`;
    const off = state?.devices.length && !state.alertsOn ? '<p class="error">Alerts are off on the computer: ☰ → Alerts → <b>Alerts on</b>.</p>' : '';
    const list = state?.devices.length
      ? `<ul class="push-devices">${state.devices
          .map(
            (d) => `<li><span><b>${esc(d.name)}</b>${d.endpoint === mine ? ' <span class="hint">(this one)</span>' : ''}<br><span class="hint">added ${esc(ago(d.at))}${d.lastOk ? ` · last sent ${esc(ago(d.lastOk))}` : ''}</span>${d.lastError ? `<br><span class="error">${esc(d.lastError)}</span>` : ''}</span>
              <span class="push-acts"><button type="button" class="ghost small" data-push="test" data-id="${esc(d.id)}">Test</button><button type="button" class="ghost small danger" data-push="remove" data-id="${esc(d.id)}">Remove</button></span></li>`,
          )
          .join('')}</ul>`
      : '<p class="hint">No device has them yet.</p>';
    body.innerHTML = `<h2>Notifications on this device</h2>
      <p class="hint">An alert on this phone or computer when an agent needs you, like an app's. Each one is encrypted on your computer for this device alone: Apple, Google or Mozilla carry it without being able to read it, with no ntfy and no account. Which alerts are sent is set in <b>Alerts</b> on the computer.</p>
      ${here}${off}
      <h3>Devices</h3>${list}
      <div class="dialog-actions"><span class="spacer"></span><button type="button" class="ghost" data-push="close">Close</button></div>`;
  }

  async function load() {
    try {
      state = await api('GET', '/push');
      mine = (await subscription().catch(() => null))?.endpoint ?? null;
    } catch (e) {
      toast(e.message, 5000);
    }
    render();
  }

  async function turnOn() {
    // Asked first, straight from the tap: Safari only asks in answer to one.
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return render();
    busy = true;
    render();
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const key = bytes((state ?? (await api('GET', '/push'))).publicKey);
      let sub = await reg.pushManager.getSubscription();
      // One made for another key (a reinstalled Agent Manager) can't be used: make a new one.
      if (sub && !same(sub.options?.applicationServerKey, key)) await sub.unsubscribe().then(() => (sub = null));
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const r = await api('POST', '/push/devices', { subscription: sub.toJSON() });
      toast(`Notifications on for ${r.device.name}`);
    } catch (e) {
      toast(`Couldn't turn them on: ${e.message}`, 6000);
    } finally {
      busy = false;
      await load();
    }
  }

  async function turnOff() {
    const sub = await subscription().catch(() => null);
    const dev = state?.devices.find((d) => d.endpoint === sub?.endpoint);
    await sub?.unsubscribe().catch(() => {});
    if (dev) await api('DELETE', `/push/devices/${dev.id}`).catch(() => {});
    toast('Notifications off for this device');
    await load();
  }

  async function test(id) {
    try {
      const r = await api('POST', `/push/devices/${id}/test`);
      toast(r.failed?.length ? r.failed[0] : 'Test sent', 5000);
    } catch (e) {
      toast(e.message, 6000);
    }
    await load();
  }

  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-push]');
    if (!b) return;
    const act = b.dataset.push;
    if (act === 'close') return dialog.close();
    if (act === 'on') return turnOn();
    if (act === 'off') return turnOff();
    if (act === 'test-here') return test(state.devices.find((d) => d.endpoint === mine)?.id);
    if (act === 'test') return test(b.dataset.id);
    if (act === 'remove') {
      if (b.dataset.id === state.devices.find((d) => d.endpoint === mine)?.id) return turnOff();
      await api('DELETE', `/push/devices/${b.dataset.id}`).catch((err) => toast(err.message, 5000));
      return load();
    }
  });

  function open() {
    if (!dialog.open) dialog.showModal();
    render();
    load();
  }

  return { open };
}
