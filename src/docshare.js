// A memo and a docs review as documents to hand to a team: a designed PDF, and a Google Doc.
//
// Both come from the same parts (`memoDoc`, `docReviewDoc`: a title, a line of facts, blocks), laid
// out by `docHtml`: with a style sheet for the PDF, which this computer's Chrome prints with no
// scripts and no network, and with the styles on each element for Google Docs, whose import keeps
// those. The Google Doc is made through the Google Drive connector of your Claude account (drive.js)
// only when the person asks; it is private to them until they share it in Google Docs. Publishing
// again makes a new document and leaves the earlier one, as its link may be with others.
//
// What agents and reviewed docs say is text here: HTML in it is shown, not run, pictures are left
// out, and only web and mail links are links.
//
// An agent's design doc (DESIGN.md) is a third: its Mermaid diagrams are drawn here (drawn.js) and
// go in as pictures. The same page, `designPage`, is what the agent publishes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Marked } from 'marked';
import { briefDir, readSpecDoc } from './brief.js';
import { drawMermaid } from './drawn.js';
import { launch } from './look.js';
import { SECTIONS as MEMO_SECTIONS, memoWaits, timeText } from './memo.js';
import { AREAS, KINDS, SEVERITIES, VERDICTS } from './docreview.js';
import { LENSES } from './lenses.js';
import { mustBeShareable } from './private.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const now = () => new Date().toISOString();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const day = (at) => (at ? new Date(at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "kitchen-timer" as "Kitchen timer"; a name written as words stays as it is. */
export function readable(name) {
  const s = String(name ?? '').trim();
  const words = /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(s) ? s.replace(/-/g, ' ') : s;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ------------------------------------------------------------------ what is in each document

const TITLE = Object.fromEntries(MEMO_SECTIONS.map((s) => [s.key, s.title]));
const CHOICE = { continue: 'Continue', change: 'Change', stop: 'Stop' };

/** The memo, and what its prototype showed, from the agent. */
export function memoDoc(agent) {
  const m = agent.memo?.memo;
  if (!m) throw fail(409, 'The agent has not written its memo yet');
  const draft = memoWaits(agent);
  const blocks = [];
  if (m.what) blocks.push({ lead: m.what });
  if (m.who) blocks.push({ h: TITLE.who }, { md: m.who });
  if (m.done.length || m.not.length) blocks.push({ columns: [['done', 'good'], ['not', 'out']].filter(([k]) => m[k].length).map(([k, tone]) => ({ title: TITLE[k], list: m[k], tone })) });
  if (m.proof.length) blocks.push({ h: TITLE.proof }, { list: m.proof });
  if (m.features.length) blocks.push({ h: TITLE.features }, { list: m.features, ordered: true });
  if (m.custom) blocks.push({ h: TITLE.custom }, { md: m.custom });
  if (draft && m.questions?.length) blocks.push({ h: 'Open questions' }, { list: m.questions, ordered: true });
  const p = agent.prototype;
  const r = p?.report;
  if (r) {
    blocks.push({ part: 'What the prototype showed', sub: `Built in up to ${timeText(p.minutes)}${p.rounds > 1 ? `, round ${p.rounds}` : ''}` });
    const said = p.status === 'building' ? null : p.decision;
    if (said) blocks.push({ banner: `Decision: ${CHOICE[said.choice]}`, text: said.note ?? '', tone: said.choice === 'stop' ? 'bad' : 'good' });
    else if (r.recommend) blocks.push({ banner: `Recommendation: ${CHOICE[r.recommend]}`, text: r.why, tone: r.recommend === 'stop' ? 'bad' : 'warn' });
    for (const [h, md] of [['What works', r.works], ['Try it', r.tryIt], ['What was cut', r.cut], ['What we learned', r.learned]]) if (md) blocks.push({ h }, { md });
  }
  return { kind: 'Memo', title: readable(agent.memo.title || agent.name), facts: [draft ? 'Draft, not agreed yet' : `Agreed ${day(agent.memo.agreedAt)}`], blocks };
}

const VERDICT_TONE = { ready: 'good', revise: 'warn', rethink: 'bad' };
const SEVERITY_TONE = { high: 'bad', medium: 'warn', low: 'quiet' };

/** A docs review's latest result. */
export function docReviewDoc(r) {
  const run = r.runs.find((x) => x.result);
  if (!run) throw fail(409, 'It has not been reviewed yet');
  const res = run.result;
  const c = res.counts;
  const tag = (k) => ({ text: SEVERITIES[k], tone: SEVERITY_TONE[k] });
  const blocks = [{ banner: VERDICTS[res.verdict], text: res.summary, tone: VERDICT_TONE[res.verdict] }];
  blocks.push({ numbers: [[c.high, 'high'], [c.medium, 'medium'], [c.low, 'low'], [res.missing.length, 'left out'], [res.questions.length, res.questions.length === 1 ? 'question' : 'questions']] });
  if (res.contradictions.length) blocks.push({ h: 'Where it contradicts itself' }, ...res.contradictions.map((x) => ({ item: { text: x.what, quotes: x.quotes.map((q) => ({ q })) } })));
  if (res.findings.length) {
    blocks.push({ h: 'Findings' });
    for (const f of res.findings) blocks.push({ item: { id: f.id, tag: tag(f.severity), about: [AREAS[f.area], f.lens && LENSES[f.lens]?.label].filter(Boolean).join(', '), quotes: f.quote ? [{ q: f.quote, missing: f.quoted === false }] : [], text: f.issue, instead: f.suggestion } });
  }
  if (res.missing.length) blocks.push({ h: 'What it leaves out' }, ...['high', 'medium', 'low'].flatMap((k) => res.missing.filter((m) => m.severity === k)).map((m) => ({ item: { tag: tag(m.severity), about: m.what, text: m.why } })));
  if (res.questions.length) blocks.push({ h: 'Questions for the author' }, { list: res.questions, ordered: true, plain: true });
  if (res.strengths.length) blocks.push({ h: 'What works' }, { list: res.strengths, plain: true });
  blocks.push({ note: 'Written by an AI reviewer. Each quote was checked against the document; whether a finding is right is for its readers to judge.' });
  const link = r.source?.from && /^https:\/\//.test(r.source.from) ? { text: 'The document reviewed', url: r.source.from } : null;
  return { kind: 'Document review', title: r.title, facts: [KINDS[res.kind]?.label ?? res.kind, `Reviewed ${day(run.doneAt)}`], link, blocks };
}

/** Markdown as blocks: its level 1 and 2 headings, its Mermaid diagrams, and the rest as it is. */
export function markdownBlocks(markdown) {
  const blocks = [];
  let rest = '';
  const flush = () => {
    if (rest.trim()) blocks.push({ md: rest });
    rest = '';
  };
  for (const t of text.lexer(String(markdown ?? ''))) {
    if (t.type === 'heading' && t.depth <= 2) flush(), blocks.push({ h: t.text.replace(/[`*]/g, '') });
    else if (t.type === 'code' && /^mermaid\b/i.test(t.lang ?? '')) flush(), blocks.push({ diagram: t.text.trim() });
    else rest += t.raw;
  }
  flush();
  return blocks;
}

/** An agent's design doc. */
export function designDoc(agent, read = (id) => readSpecDoc(id, 'designdoc')) {
  const d = read(agent.id);
  if (!d?.markdown?.trim()) throw fail(409, 'The agent has not written its design doc yet');
  const title = /^#[ \t]+(?:(?:technical )?design(?: doc)?[ \t]*:[ \t]*)?(.+)$/im.exec(d.markdown);
  const body = title ? d.markdown.replace(title[0], '') : d.markdown;
  return { kind: 'Technical design', title: readable(title?.[1] ?? agent.name), facts: [`Updated ${day(d.updatedAt)}`], blocks: markdownBlocks(body) };
}

/** The document with its diagrams drawn: { doc, errors: ["Diagram 2: …"] }. A diagram that is not valid stays as code. */
export async function withPictures(doc, { config = {}, draw = drawMermaid } = {}) {
  const at = doc.blocks.filter((b) => b.diagram);
  if (!at.length) return { doc, errors: [] };
  const pictures = await draw(at.map((b) => b.diagram), { config });
  const of = new Map(at.map((b, i) => [b, pictures[i]]));
  return { doc: { ...doc, blocks: doc.blocks.map((b) => (of.get(b)?.png ? { ...b, picture: of.get(b) } : b)) }, errors: pictures.flatMap((p, i) => (p.error ? [`Diagram ${i + 1}: ${p.error}`] : [])) };
}

// ------------------------------------------------------------------ how it looks

const INK = '#1d2733';
const SOFT = '#5b6675';
const BLUE = '#1f4e79';
const TONES = { good: ['#e6f2ea', '#1e6b3a'], warn: ['#fdf1d8', '#8a5a00'], bad: ['#fbe6e4', '#a3271c'], out: ['#eef1f5', '#46525f'], quiet: ['#eef1f5', '#46525f'] };

const PRINT_CSS = `
@page { size: letter; margin: 15mm 20mm 17mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0 auto; max-width: 176mm; color: ${INK}; font: 10.5pt/1.45 'Avenir Next', 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif; overflow-wrap: anywhere; }
.kind { margin: 0 0 3pt; color: ${BLUE}; font-weight: 600; font-size: 10.5pt; }
h1 { margin: 0; font-size: 25pt; line-height: 1.15; font-weight: 700; letter-spacing: -.012em; text-wrap: balance; }
.facts { margin: 5pt 0 12pt; padding-bottom: 9pt; border-bottom: 2.5pt solid ${BLUE}; color: ${SOFT}; font-size: 9.5pt; }
.lead { font-size: 12.5pt; line-height: 1.45; margin: 0; }
.lead p { margin: 0 0 7pt; }
h2 { margin: 12pt 0 3pt; font-size: 12.5pt; line-height: 1.3; color: ${BLUE}; font-weight: 700; break-after: avoid; }
p { margin: 0 0 6pt; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 6pt; padding-left: 15pt; }
li { margin: 0 0 2.5pt; break-inside: avoid; }
li::marker { color: ${BLUE}; }
a { color: ${BLUE}; }
code { font: .9em ui-monospace, Menlo, Consolas, monospace; background: #eef1f5; padding: 0 2.5pt; border-radius: 2pt; }
pre { margin: 0 0 7pt; padding: 7pt 9pt; background: #eef1f5; border-radius: 3pt; white-space: pre-wrap; break-inside: avoid; }
pre code { padding: 0; background: none; }
table.data { border-collapse: collapse; margin: 0 0 8pt; font-size: 9.5pt; }
table.data th, table.data td { border: .75pt solid #cfd6df; padding: 3pt 6pt; text-align: left; vertical-align: top; }
table.cols { width: 100%; border-collapse: separate; border-spacing: 0; margin: 10pt 0 3pt; }
table.cols td { vertical-align: top; padding: 9pt 11pt 6pt; border-left: 6pt solid #fff; }
table.cols td:first-child { border-left: 0; }
.coltitle { margin: 0 0 5pt; font-weight: 700; font-size: 11.5pt; }
.part { margin: 25pt 0 8pt; padding-top: 12pt; border-top: 2.5pt solid ${BLUE}; font-size: 17pt; line-height: 1.2; color: ${INK}; break-after: avoid; }
.sub { margin: -5pt 0 9pt; color: ${SOFT}; font-size: 9.5pt; }
.banner { margin: 2pt 0 11pt; padding: 9pt 12pt; break-inside: avoid; }
.banner p { margin: 3pt 0 0; color: ${INK}; }
.says { font-size: 14pt; font-weight: 700; line-height: 1.3; }
table.nums { border-collapse: collapse; margin: 0 0 4pt; }
table.nums td { padding: 0 20pt 0 0; color: ${SOFT}; font-size: 9.5pt; }
.num { color: ${INK}; font-size: 16pt; font-weight: 700; font-variant-numeric: tabular-nums; }
.item { margin: 0 0 8pt; break-inside: avoid; }
.item + .item { padding-top: 9pt; border-top: .75pt solid #dfe4ea; }
.item p { margin: 0 0 4pt; }
.tag { padding: 1pt 5pt; border-radius: 2.5pt; font-size: 8.5pt; font-weight: 700; }
.quote { margin: 4pt 0 5pt; padding: 1pt 0 1pt 9pt; border-left: 2pt solid #b9c4d1; color: ${SOFT}; font-style: italic; }
.nofind { color: ${TONES.bad[1]}; font-style: normal; font-size: 9pt; }
.diagram { margin: 6pt 0 10pt; text-align: center; break-inside: avoid; }
.diagram img { max-width: 100%; max-height: 165mm; height: auto; }
.note { margin-top: 18pt; color: ${SOFT}; font-size: 8.5pt; }
.top { margin: 0 0 14pt; padding: 8pt 11pt; background: ${TONES.warn[0]}; }
@media screen { body { padding: 24px 16px 48px; } }
@media print { .top { display: none; } }`;

// Google Docs keeps the styles on an element (not all: no radius, no break rules).
const GOOGLE = {
  kind: `color:${BLUE};font-size:11pt;font-weight:bold;margin:0`,
  h1: `color:${INK};font-size:24pt;font-weight:bold;margin:0 0 4pt`,
  facts: `color:${SOFT};font-size:10pt;margin:0 0 10pt`,
  lead: 'font-size:13pt;margin:0 0 8pt',
  h2: `color:${BLUE};font-size:13pt;font-weight:bold;margin:16pt 0 4pt`,
  part: `color:${INK};font-size:18pt;font-weight:bold;margin:26pt 0 6pt`,
  sub: `color:${SOFT};font-size:10pt;margin:0 0 8pt`,
  cols: 'width:100%;border-collapse:collapse',
  coltitle: 'font-weight:bold;font-size:12pt;margin:0 0 4pt',
  banner: 'width:100%;border-collapse:collapse',
  says: 'font-size:14pt;font-weight:bold;margin:0',
  nums: 'border-collapse:collapse',
  num: `color:${INK};font-size:16pt;font-weight:bold`,
  numcell: `border:0;padding:2pt 18pt 2pt 0;color:${SOFT};font-size:10pt`,
  tag: 'font-size:9pt;font-weight:bold',
  quote: `color:${SOFT};font-style:italic;margin:2pt 0 4pt 18pt`,
  nofind: `color:${TONES.bad[1]};font-size:9pt`,
  note: `color:${SOFT};font-size:9pt;margin:18pt 0 0`,
};

const safeLink = (href) => (/^(https?:|mailto:)/i.test(String(href ?? '').trim()) ? String(href).trim() : null);
const text = new Marked({
  gfm: true,
  renderer: {
    html: ({ text: t }) => esc(t),
    image: ({ text: t }) => esc(t),
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens);
      const url = safeLink(href);
      return url ? `<a href="${esc(url)}">${inner}</a>` : inner;
    },
    // A heading inside a part is under the part's own heading.
    heading({ tokens }) {
      return `<p><b>${this.parser.parseInline(tokens)}</b></p>\n`;
    },
    checkbox: ({ checked }) => (checked ? '☑ ' : '☐ '),
  },
});
const md = (s) => text.parse(String(s ?? ''), { async: false }).replace(/<table>/g, '<table class="data">');
const inline = (s) => text.parseInline(String(s ?? ''), { async: false });

/** The document as one HTML page: for print, or (`google`) for Google Docs to import. `top`: a line shown on screen only. */
export function docHtml(doc, { google = false, top = '' } = {}) {
  const at = (name, extra = '') => (google ? (GOOGLE[name] || extra ? ` style="${[GOOGLE[name], extra].filter(Boolean).join(';')}"` : '') : ` class="${name}"${extra ? ` style="${extra}"` : ''}`);
  const head = (n, s) => `<h${n}${google ? ` style="${GOOGLE[`h${n}`]}"` : ''}>${esc(s)}</h${n}>`;
  const tone = (t, fill = 'background') => `${fill}:${TONES[t][0]};color:${TONES[t][1]}`;
  const list = (b) => {
    const tag = b.ordered ? 'ol' : 'ul';
    return `<${tag}>${b.list.map((l) => `<li>${b.plain ? esc(l) : inline(l)}</li>`).join('')}</${tag}>`;
  };
  const cell = 'border:0;padding:9pt 11pt;vertical-align:top;background-color:';
  const block = (b) => {
    if (b.lead) return `<div${at('lead')}>${google ? md(b.lead).replace(/<p>/g, `<p style="${GOOGLE.lead}">`) : md(b.lead)}</div>`;
    if (b.h) return head(2, b.h);
    if (b.md) return md(b.md);
    if (b.diagram) {
      const p = b.picture;
      if (!p) return google ? '<p><i>(Diagram: see the PDF of this document.)</i></p>' : `<pre><code>${esc(b.diagram)}</code></pre>`;
      const k = google ? Math.min(1, 620 / p.width) : 1;
      return `<p${google ? ' style="text-align:center;margin:4pt 0 8pt"' : ' class="diagram"'}><img alt="Diagram" src="data:image/png;base64,${p.png.toString('base64')}" width="${Math.round(p.width * k)}" height="${Math.round(p.height * k)}"></p>`;
    }
    if (b.list) return list(b);
    if (b.columns) return `<table${at('cols')}><tr>${b.columns.map((c) => `<td${google ? ` style="${cell}${TONES[c.tone][0]}"` : ` style="background:${TONES[c.tone][0]};width:${100 / b.columns.length}%"`}><p${at('coltitle', `color:${TONES[c.tone][1]}`)}>${esc(c.title)}</p>${list(c)}</td>`).join('')}</tr></table>`;
    if (b.part) return `<h1${at('part')}>${esc(b.part)}</h1>${b.sub ? `<p${at('sub')}>${esc(b.sub)}</p>` : ''}`;
    if (b.banner) {
      const inside = `<p${at('says', `color:${TONES[b.tone][1]}`)}>${esc(b.banner)}</p>${b.text ? `<p>${inline(b.text)}</p>` : ''}`;
      return google ? `<table${at('banner')}><tr><td style="${cell}${TONES[b.tone][0]}">${inside}</td></tr></table>` : `<div class="banner" style="background:${TONES[b.tone][0]}">${inside}</div>`;
    }
    if (b.numbers) return `<table${at('nums')}><tr>${b.numbers.map(([n, label]) => `<td${google ? ` style="${GOOGLE.numcell}"` : ''}><span${at('num')}>${Number(n)}</span> ${esc(label)}</td>`).join('')}</tr></table>`;
    if (b.item) {
      const i = b.item;
      const line = [i.id && `<b>${esc(i.id)}</b>`, i.tag && `<span${at('tag', tone(i.tag.tone, google ? 'background-color' : 'background'))}>${google ? '&nbsp;' : ''}${esc(i.tag.text)}${google ? '&nbsp;' : ''}</span>`, i.about && `<b>${esc(i.about)}</b>`].filter(Boolean).join(' &nbsp;');
      const quotes = i.quotes ?? [];
      const said = i.text ? `<p>${inline(i.text)}</p>` : '';
      const quoted = quotes.map((q) => `<p${at('quote')}>“${esc(q.q)}”${q.missing ? ` <span${at('nofind')}>(not found in the document as quoted)</span>` : ''}</p>`).join('');
      return `<div${at('item')}>${line ? `<p>${line}</p>${quoted}${said}` : said + quoted}${i.instead ? `<p><b>Write instead:</b> ${inline(i.instead)}</p>` : ''}</div>`;
    }
    return b.note ? `<p${at('note')}>${esc(b.note)}</p>` : '';
  };
  const facts = [...doc.facts.map(esc), doc.link && `<a href="${esc(doc.link.url)}">${esc(doc.link.text)}</a>`].filter(Boolean).join(google ? ' | ' : ' &nbsp;|&nbsp; ');
  // Google Docs makes an empty line of the space between blocks, and sets paragraphs tight against a table.
  const body = doc.blocks.map(block).join(google ? '' : '\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(`${doc.kind}: ${doc.title}`)}</title>${google ? '' : `<style>${PRINT_CSS}</style>`}</head>
<body${google ? ` style="color:${INK};font-family:Arial;font-size:11pt"` : ''}>${top && !google ? `<p class="top">${esc(top)}</p>` : ''}<p${at('kind')}>${esc(doc.kind)}</p>${head(1, doc.title)}<p${at('facts')}>${facts}</p>${google ? body.replace(/<p>/g, '<p style="margin:0 0 6pt">') : body}</body></html>`;
}

/** Whether a page may do anything but show itself: no scripts, no requests. */
export const DOC_CSP = "sandbox allow-modals; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const PDF_TIMEOUT_MS = 45_000;

/** The document as a PDF (a Buffer), printed by this computer's Chrome with scripts off; `foot`: the line at the bottom of each page. */
export async function docPdf(html, { foot = '', config = {} } = {}) {
  const { cdp, close } = await launch(config);
  let timer;
  const print = async () => {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => cdp.send(m, p, sessionId);
    await send('Emulation.setScriptExecutionDisabled', { value: true });
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    const { frameTree } = await send('Page.getFrameTree');
    await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    const small = `font:7.5pt Helvetica,Arial,sans-serif;color:${SOFT};width:100%;margin:0 20mm;display:flex;justify-content:space-between`;
    const { data } = await send('Page.printToPDF', {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="${small}"><span>${esc(foot)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
      generateTaggedPDF: true,
    });
    return Buffer.from(data, 'base64');
  };
  try {
    return await Promise.race([print(), new Promise((_, no) => (timer = setTimeout(() => no(new Error('Chrome took too long to make the PDF')), PDF_TIMEOUT_MS)))]);
  } finally {
    clearTimeout(timer);
    close();
  }
}

export const fileName = (doc) => `${`${doc.kind} ${doc.title}`.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '')}.pdf`;

const FOLDER = 'Memos and reviews (AI Agent Manager)';
const KEEP = 200;

export class DocShares {
  /** `reviewOf(id)`: a docs review's view; `publish({ folderTitle, folderId, title, html })` makes the Google Doc; `pdf` for tests. */
  constructor({ manager, store, reviewOf, publish = (d) => manager.publishDriveDoc(d), pdf = docPdf, draw = drawMermaid, design = undefined, dirOf = briefDir, config = {}, onChange = () => {}, log = () => {} }) {
    Object.assign(this, { manager, store, reviewOf, publish, pdf, draw, design, dirOf, config, onChange, log });
    this.busy = new Set();
  }

  get saved() {
    return (this.store.data.docShares ??= { folderId: null, docs: {} });
  }

  /** { key, doc, agent } of what is shared: `kind` is memo (an agent's) or review (a docs review's). */
  source(kind, ref) {
    if (kind === 'memo') {
      const agent = this.manager.mustGet(ref);
      return { key: `memo:${agent.id}`, doc: memoDoc(agent), agent };
    }
    if (kind === 'design') {
      const agent = this.manager.mustGet(ref);
      return { key: `design:${agent.id}`, doc: designDoc(agent, this.design), agent };
    }
    if (kind === 'review') {
      const r = this.reviewOf(ref);
      return { key: `review:${r.id}`, doc: docReviewDoc(r), agent: null };
    }
    throw fail(404, `No document of kind ${kind}`);
  }

  print(doc) {
    return crypto.createHash('sha1').update(JSON.stringify(doc)).digest('hex').slice(0, 12);
  }

  /** Its Google Doc: the link, whether it still says what the document says now, or why it was not made. */
  view(kind, ref) {
    const { key, doc } = this.source(kind, ref);
    const s = this.saved.docs[key];
    return { kind, ref, busy: this.busy.has(key), url: s?.url ?? null, at: s?.at ?? null, current: Boolean(s?.url) && s.print === this.print(doc), error: s?.error ?? null };
  }

  /** The PDF, or the same page as HTML to print yourself when Chrome can't make one: { name, pdf } or { name, html }. */
  async file(kind, ref) {
    let { doc } = this.source(kind, ref);
    const name = fileName(doc);
    try {
      doc = (await withPictures(doc, this)).doc;
      return { name, pdf: await this.pdf(docHtml(doc), { foot: `${doc.kind}: ${doc.title}`, config: this.config }) };
    } catch (e) {
      this.log(`PDF of ${name}: ${e.message}`);
      return { name, why: e.message, html: docHtml(doc, { top: `The PDF could not be made here (${e.message}). Print this page and choose Save as PDF.` }) };
    }
  }

  /**
   * The agent's design doc as one page with its diagrams drawn, written beside it for the agent to
   * publish: { path, diagrams, errors }. `errors` are diagrams that are not valid, for the agent to fix.
   */
  async designPage(ref) {
    const { doc, agent } = this.source('design', ref);
    const got = await withPictures(doc, this);
    const file = path.join(fs.realpathSync(this.dirOf(agent.id)), 'DESIGN.html');
    fs.writeFileSync(file, docHtml(got.doc));
    return { path: file, diagrams: doc.blocks.filter((b) => b.diagram).length, errors: got.errors };
  }

  /** Make a Google Doc of it: returns at once, the link comes with onChange. Asked again: a new one, the earlier stays. */
  google(kind, ref) {
    const { key, doc, agent } = this.source(kind, ref);
    if (agent) mustBeShareable(agent, `Publishing the ${doc.kind.toLowerCase()}`);
    if (this.busy.has(key)) return this.view(kind, ref);
    this.busy.add(key);
    const print = this.print(doc);
    const title = `${doc.kind}: ${doc.title}`;
    this.done = (async () => {
      const { docs } = this.saved;
      const seen = await withPictures(doc, this).then((r) => r.doc, () => doc); // no Chrome: without the pictures
      try {
        const r = await this.publish({ folderTitle: FOLDER, folderId: this.saved.folderId, title, html: docHtml(seen, { google: true }), light: docHtml(doc, { google: true }) });
        this.saved.folderId = r.folderId ?? this.saved.folderId;
        docs[key] = { url: r.url, at: now(), print, error: null };
      } catch (e) {
        this.log(`Google Doc of ${key}: ${e.message}`);
        docs[key] = { ...docs[key], error: e.message };
      }
      for (const k of Object.keys(docs).slice(0, Math.max(0, Object.keys(docs).length - KEEP))) delete docs[k];
      this.busy.delete(key);
      this.store.save();
      this.onChange({ kind, ref: agent?.id ?? ref });
    })();
    return this.view(kind, ref);
  }
}
