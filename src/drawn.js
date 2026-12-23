// Mermaid diagrams drawn as pictures, for documents that leave the app: the design page an agent
// publishes, the PDF and the Google Doc. None of those can be relied on to run Mermaid, and code is
// not a diagram. Drawn by this computer's Chrome with the Mermaid that comes with the app, with no
// network; the source is an agent's, so Mermaid runs in its strict mode, on an empty page.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { quoteLabels } from '../public/diagram.js';
import { launch } from './look.js';

const require = createRequire(import.meta.url);
const library = () => fs.readFileSync(path.join(path.dirname(require.resolve('mermaid')), 'mermaid.min.js'), 'utf8');

const TIMEOUT_MS = 60_000;
const MAX_DIAGRAMS = 20;
const KEEP = 60;
export const FENCE = /^```[ \t]*mermaid[^\n]*\n([\s\S]*?)^```[ \t]*$/gim;

// The documents' own colors (docshare.js), so a diagram belongs to its page.
const LOOK = {
  startOnLoad: false,
  suppressErrorRendering: true,
  securityLevel: 'strict',
  theme: 'base',
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  themeCSS: '.edgeLabel rect, .edgeLabel .background { fill: #fff !important; opacity: 1 !important; }',
  themeVariables: { fontFamily: 'Helvetica, Arial, sans-serif', fontSize: '15px', primaryColor: '#e8f0f8', primaryBorderColor: '#1f4e79', primaryTextColor: '#1d2733', lineColor: '#46525f', secondaryColor: '#e6f2ea', tertiaryColor: '#f6f8fa', noteBkgColor: '#fdf1d8', noteBorderColor: '#8a5a00', edgeLabelBackground: '#ffffff' },
};

/** The Mermaid blocks of a Markdown text, in order. */
export const mermaidBlocks = (markdown) => [...String(markdown ?? '').matchAll(FENCE)].map((m) => m[1].trim());

const drawn = new Map(); // source hash -> picture, the latest KEEP
const keyOf = (src) => crypto.createHash('sha1').update(src).digest('hex');

/** A flowchart drawn left to right as one drawn top to bottom, or null: a long row is too small to read on a page. */
export function upright(src) {
  const m = /^(\s*(?:%%[^\n]*\n\s*)*(?:flowchart|graph)\s+)(?:LR|RL)\b/i.exec(src);
  return m ? `${m[1]}TB${src.slice(m[0].length)}` : null;
}
const PAGE = { width: 640, height: 620 };
const shrink = (b) => Math.min(1, PAGE.width / b.width, PAGE.height / b.height);

/** Runs in the page: one diagram on it, at its natural size; → its size, or why it can't be drawn. */
async function drawHere(sources, i) {
  let why = '';
  for (const [n, src] of sources.entries()) {
    try {
      const { svg } = await window.mermaid.render(`m${i}-${n}`, src);
      document.body.innerHTML = `<div id="shot" style="position:absolute;left:0;top:0;background:#fff;padding:8px">${svg}</div>`;
      const el = document.querySelector('#shot svg');
      const box = el.viewBox.baseVal;
      const width = Math.ceil(box?.width || el.getBoundingClientRect().width);
      const height = Math.ceil(box?.height || el.getBoundingClientRect().height);
      el.setAttribute('width', width);
      el.setAttribute('height', height);
      el.style.maxWidth = 'none';
      return { width: width + 16, height: height + 16 };
    } catch (e) {
      why ||= String(e?.message ?? e);
    }
  }
  return { error: why.split('\n').slice(0, 6).join('\n').slice(0, 500) };
}

/** Each source as { png (a Buffer, twice its size), width, height }, or { error } when it is not valid Mermaid. Throws without a Chrome. */
export async function drawMermaid(sources, { config = {} } = {}) {
  const todo = [...new Set(sources)].slice(0, MAX_DIAGRAMS).filter((s) => !drawn.has(keyOf(s)));
  if (todo.length) {
    const { cdp, close } = await launch(config);
    let timer;
    const work = async () => {
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      const send = (m, p) => cdp.send(m, p, sessionId);
      const run = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? 'Mermaid did not start');
        return r.result?.value;
      };
      await send('Network.enable');
      await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
      await run(`${library()}\n;window.mermaid.initialize(${JSON.stringify(LOOK)});0`);
      for (const [i, src] of todo.entries()) {
        // Labels with brackets and no quotes, which agents often write, drawn quoted (public/diagram.js).
        const draw = (s, n) => run(`(${drawHere})(${JSON.stringify([...new Set([s, quoteLabels(s)])])}, "${i}${n}")`);
        let box = await draw(src, 'a');
        const tall = !box.error && shrink(box) < 0.7 ? upright(src) : null;
        if (tall) {
          const other = await draw(tall, 'b');
          // The one that is larger on a page; the first is drawn again when it wins.
          box = !other.error && shrink(other) > shrink(box) ? other : await draw(src, 'c');
        }
        if (box.error) {
          drawn.set(keyOf(src), { error: box.error });
          continue;
        }
        const clip = { x: 0, y: 0, width: Math.min(box.width, 4000), height: Math.min(box.height, 4000), scale: 2 };
        const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
        drawn.set(keyOf(src), { png: Buffer.from(data, 'base64'), width: clip.width, height: clip.height });
      }
    };
    try {
      await Promise.race([work(), new Promise((_, no) => (timer = setTimeout(() => no(new Error('Chrome took too long to draw the diagrams')), TIMEOUT_MS)))]);
    } finally {
      clearTimeout(timer);
      close();
    }
  }
  const out = sources.map((s) => drawn.get(keyOf(s)) ?? { error: `Only the first ${MAX_DIAGRAMS} diagrams are drawn` });
  for (const k of [...drawn.keys()].slice(0, Math.max(0, drawn.size - KEEP))) drawn.delete(k);
  return out;
}
