// 🎙 Talk: a conversation with one agent, out loud. You speak; what you said goes to the daemon
// (src/talk.js), which answers a question with where the agent is, answers its waiting prompt on
// "yes" or "no", interrupts it on "stop", or sends it the rest; the answer is read aloud, then it
// listens again until you hang up (or say "bye"). Uses the browser's own speech recognition and
// voices, which work on the iPhone.
import { canSpeak, play, stop as stopSpeaking } from '/speak.js';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const BYE = /^(bye|goodbye|hang up|that's all|that is all|end call|stop talking)\b/i;

export function initTalk({ api, esc, toast, nameOf }) {
  const panel = Object.assign(document.createElement('div'), { className: 'talk-panel', hidden: true });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Talking with an agent');
  document.body.append(panel);
  let call = null; // { id, rec, lines: [{ who, text }], state }

  const draw = (interim = '') => {
    if (!call) return void (panel.hidden = true);
    panel.hidden = false;
    const word = { listening: '● Listening…', thinking: 'Sending…', speaking: '🔊 Answering…' }[call.state] ?? '';
    panel.innerHTML = `<div class="talk-head"><b>🎙 ${esc(nameOf(call.id))}</b> <span class="hint">${word}</span><button type="button" class="small" data-talk="end">Hang up</button></div>
      <div class="talk-lines">${call.lines.slice(-6).map((l) => `<p class="talk-${l.who}">${esc(l.text)}</p>`).join('')}${interim ? `<p class="talk-me hint">${esc(interim)}</p>` : ''}</div>
      <p class="hint">Ask “what are you doing?”, say “yes” or “no” to what it waits on, “stop”, or tell it what to do. “Bye” hangs up.</p>`;
    panel.querySelector('.talk-lines').scrollTop = 1e6;
  };

  const end = () => {
    if (!call) return;
    const c = call;
    call = null;
    try {
      c.rec?.abort();
    } catch {}
    stopSpeaking?.();
    draw();
  };

  const listen = () => {
    if (!call) return;
    const c = call;
    const rec = new Recognition();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    c.rec = rec;
    c.state = 'listening';
    let heard = '';
    rec.onresult = (e) => {
      const r = [...e.results];
      heard = r.map((x) => x[0].transcript).join(' ').trim();
      if (r.at(-1)?.isFinal) return;
      draw(heard);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        toast('Microphone blocked: allow it for this page to talk', 6000);
        end();
      }
    };
    rec.onend = () => {
      if (call !== c) return;
      if (!heard) return listen(); // silence: keep listening
      if (BYE.test(heard)) return end();
      send(heard);
    };
    try {
      rec.start();
    } catch {
      setTimeout(listen, 300);
    }
    draw();
  };

  const send = async (text) => {
    const c = call;
    c.lines.push({ who: 'me', text });
    c.state = 'thinking';
    draw();
    let say;
    try {
      say = (await api('POST', `/agents/${c.id}/talk`, { text })).say;
    } catch (err) {
      say = `That didn't work: ${err.message}`;
    }
    if (call !== c) return;
    c.lines.push({ who: 'agent', text: say });
    c.state = 'speaking';
    draw();
    // Listen again once the answer has been read (not while: it would hear itself).
    if (!canSpeak() || !play('talk', [say], { onEnd: () => call === c && listen() })) listen();
  };

  panel.addEventListener('click', (e) => e.target.closest('[data-talk="end"]') && end());

  return {
    supported: Boolean(Recognition),
    start(id) {
      if (!Recognition) return toast("This browser can't listen: use Safari on the iPhone, or Chrome", 5000);
      end();
      call = { id, rec: null, lines: [], state: 'listening' };
      listen();
    },
    end,
  };
}
