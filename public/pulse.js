// The pulse strip under an agent in the list: what it was doing over the last hours, oldest at the
// left and now at the right. Working green, waiting for you to say more blue, needing you red and
// striped (so it reads without colour too), off left empty.

const WINDOW_MS = 6 * 3600e3;
const LABEL = { working: 'working', waiting: 'waiting for you', needs: 'needs you', off: 'off' };

/** 95 min -> "1h 35m", 40 s -> "<1m". */
export function spanText(ms) {
  const m = Math.floor(ms / 60e3);
  if (m < 1) return '<1m';
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
}

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** The strip's segments: [{ kind, from, to }] in the window, from the pulse's entries. */
export function pulseSegments(pulse, now, windowMs = WINDOW_MS) {
  const start = now - windowMs;
  const out = [];
  (pulse ?? []).forEach(([at, kind], i) => {
    const from = Math.max(at, start);
    const to = Math.min(pulse[i + 1]?.[0] ?? now, now);
    if (to <= from) return;
    const last = out.at(-1);
    if (last?.kind === kind) last.to = to;
    else out.push({ kind, from, to });
  });
  return out;
}

/** The strip's HTML, or '' when the agent was off the whole time. */
export function pulseStrip(pulse, now = Date.now(), windowMs = WINDOW_MS) {
  const segs = pulseSegments(pulse, now, windowMs);
  if (!segs.some((s) => s.kind !== 'off')) return '';
  const total = {};
  for (const s of segs) total[s.kind] = (total[s.kind] ?? 0) + s.to - s.from;
  const sum = ['working', 'waiting', 'needs'].filter((k) => total[k]).map((k) => `${LABEL[k]} ${spanText(total[k])}`).join(', ');
  const hours = Math.round(windowMs / 3600e3);
  const lead = segs[0].from - (now - windowMs);
  return `<div class="pulse" role="img" aria-label="Last ${hours} hours: ${sum}" title="Last ${hours} hours: ${sum}">${lead > 0 ? `<span class="pulse-seg pulse-off" style="flex-grow:${lead}"></span>` : ''}${segs
    .map((s) => `<span class="pulse-seg pulse-${s.kind}" style="flex-grow:${s.to - s.from}" title="${LABEL[s.kind]} ${clock(s.from)}–${clock(s.to)} (${spanText(s.to - s.from)})"></span>`)
    .join('')}</div>`;
}
