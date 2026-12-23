// Publishing an agent's documents to Google Drive: one folder per agent, one Google Doc per document.
// It goes through the Google Drive connector of the person's Claude account (a headless Claude call
// that may use only the two Drive tools below), so AI Agent Manager holds no Google credentials.
// Each document is given as a file the tool uploads itself (Claude Code's file references), so it
// arrives exactly as written, with its diagrams as pictures; the text is in the prompt as well, for
// a Claude Code that can't. The connector can create files but not change their content: publishing again creates new
// versions and moves the earlier ones to the trash.
import { marked } from 'marked';
import { FENCE } from './drawn.js';

export const DRIVE_TOOLS = ['mcp__claude_ai_Google_Drive__create_file', 'mcp__claude_ai_Google_Drive__trash_file'];
export const DRIVE_PROMPT_START = 'Publish documents to Google Drive';

export const docUrl = (id) => `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit`;
export const folderUrl = (id) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

/** What gets published, in folder order: the agent's files, then any documents written for it. */
export const DRIVE_DOCS = [
  ['brief', 'Brief'],
  ['intent', 'Intent'],
  ['spec', 'Spec'],
  ['plan', 'Plan'],
  ['designdoc', 'Design doc'],
  ['benchmark', 'Benchmark'],
  ['analysis', 'Analysis'],
  ['design', 'Design'],
  ['flow', 'Flow'],
  ['proposal', 'Proposal'],
  ['estimate', 'Human time estimate'],
  ['documentation', 'Documentation'],
  ['diagrams', 'Diagrams'],
  ['walkthrough', 'Change walkthrough'],
  ['scorecard', 'Review scorecard'],
  ['humanai', 'Human vs AI'],
];

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A document as HTML that Google Drive converts to a Google Doc: Mermaid as its `pictures` (drawn.js), else as code, with a pointer to where it's drawn. */
export function driveHtml(title, markdown, { designPage, pictures = [] } = {}) {
  let n = 0;
  let left = 0;
  const text = String(markdown ?? '').replace(FENCE, (all) => {
    const p = pictures[n++];
    if (!p?.png) return left++, all;
    const k = Math.min(1, 620 / p.width);
    return `\n<p><img alt="Diagram" src="data:image/png;base64,${p.png.toString('base64')}" width="${Math.round(p.width * k)}" height="${Math.round(p.height * k)}"></p>\n\n`;
  });
  const body = marked.parse(text, { async: false });
  const drawn = left
    ? `<p><i>Diagrams are in Mermaid below; see them drawn in AI Agent Manager${designPage ? ` or on the <a href="${escHtml(designPage)}">design page</a>` : ''}.</i></p>`
    : '';
  return `<html><head><meta charset="utf-8"><title>${escHtml(title)}</title></head><body>${drawn}${body}</body></html>`;
}

/** The instructions for the headless call that does the publishing. */
export function drivePrompt({ folderTitle, folderId, docs, trash }) {
  return [
    `${DRIVE_PROMPT_START} with your Google Drive tools. Do exactly this, without asking:`,
    folderId
      ? `1. Folder: use the existing folder with id "${folderId}". Only if creating a file in it fails because it is gone, create a new folder as below and use that.`
      : '1. Folder: create one with create_file: no content, mime type application/vnd.google-apps.folder,',
    `   title "${folderTitle}".`,
    '2. For each <document> below, call create_file once: parentId = the folder id, title = its title attribute,',
    ...(docs.some((d) => d.file)
      ? [
          '   contentMimeType "text/html", base64Content = its file attribute exactly as given (a file reference: the tool uploads that file itself).',
          '   Only if create_file does not take file references or refuses it: textContent = the HTML inside the tag, exactly as given, instead.',
        ]
      : ['   contentMimeType "text/html", textContent = the HTML inside the tag exactly as given. Do not edit, shorten or reformat it.']),
    trash.length
      ? `3. Then, for each earlier version below whose document you created again in step 2, move it to the trash with trash_file:\n${trash.map((t) => `   - ${t.key}: ${t.id}`).join('\n')}`
      : '3. There are no earlier versions to trash.',
    '4. Reply with only this JSON, no prose and no code fence:',
    '   {"folderId": "<folder id>", "files": [{"key": "<key attribute>", "id": "<new file id>"}], "trashed": ["<id>"], "errors": ["<what failed and why>"]}',
    '',
    ...docs.map((d) => `<document key="${d.key}" title="${escHtml(d.title)}"${d.file ? ` file="${escHtml(d.file)}"` : ''}>\n${d.html}\n</document>`),
  ].join('\n');
}

const ID = /^[\w-]{6,200}$/;

/** The reply, checked: only ids that look like Drive ids, only for documents that were sent. */
export function parseDrive(reply, keys) {
  const m = String(reply ?? '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`No result from the Google Drive publish: ${String(reply ?? '').trim().slice(0, 200)}`);
  const data = JSON.parse(m[0]);
  const folderId = ID.test(data.folderId ?? '') ? data.folderId : null;
  const files = {};
  for (const f of Array.isArray(data.files) ? data.files : []) if (keys.includes(f?.key) && ID.test(f?.id ?? '')) files[f.key] = f.id;
  const strings = (a) => (Array.isArray(a) ? a.map(String).filter(Boolean).slice(0, 50) : []);
  return { folderId, files, trashed: strings(data.trashed).filter((id) => ID.test(id)), errors: strings(data.errors).map((e) => e.slice(0, 300)) };
}

// Reading a Google Docs or Drive file someone links (Docs review, PRD review): the same connector,
// a headless call that may use only the two Drive tools that read. The text is taken from what the
// read tool returned (stream-json), not retyped by the model; its reply is the fallback.
export const DRIVE_READ_TOOLS = ['mcp__claude_ai_Google_Drive__get_file_metadata', 'mcp__claude_ai_Google_Drive__read_file_content'];
export const DRIVE_READ_START = 'Read a Google Drive file';

/** The file id in a Google Docs, Sheets, Slides or Drive link; null when it is not one. */
export function driveFileId(link) {
  let u;
  try {
    u = new URL(String(link ?? '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !/^(docs|drive)\.google\.com$/.test(u.hostname)) return null;
  const id = u.pathname.match(/\/(?:document|spreadsheets|presentation|file|forms)\/(?:u\/\d+\/)?d\/([\w-]+)/)?.[1] ?? u.searchParams.get('id');
  return id && ID.test(id) ? id : null;
}

/** The instructions for the headless call that reads one file. */
export function driveReadPrompt(id) {
  return [
    `${DRIVE_READ_START} with your Google Drive tools. Do exactly this, without asking:`,
    `1. Call get_file_metadata for the file with id "${id}", for its title.`,
    `2. Call read_file_content for the same id.`,
    '3. Reply with the title on the first line, a line with only ---, then the whole text read_file_content gave, exactly',
    '   as it gave it: not summarized, shortened or reformatted.',
    'If the file cannot be read, reply with one line: ERROR: and why (not found, no access, the connector is not linked).',
  ].join('\n');
}

/** A tool result's text: a string, text blocks, or JSON with the content in a field. */
function resultText(content) {
  const s = typeof content === 'string' ? content : Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
  if (!/^\s*\{/.test(s)) return s;
  try {
    const o = JSON.parse(s);
    for (const k of ['content', 'text', 'body', 'fileContent', 'markdown']) if (typeof o?.[k] === 'string') return o[k];
    return s;
  } catch {
    return s;
  }
}

/** The file's { title, text } from the call's stream-json output (or its plain reply). */
export function driveReadFrom(stdout) {
  const tools = new Map();
  let read = '';
  let title = '';
  let reply = '';
  for (const line of String(stdout ?? '').split('\n')) {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    for (const b of Array.isArray(ev?.message?.content) ? ev.message.content : []) {
      if (b?.type === 'tool_use') tools.set(b.id, String(b.name ?? ''));
      if (b?.type === 'tool_result' && !b.is_error) {
        const name = tools.get(b.tool_use_id) ?? '';
        const t = resultText(b.content);
        if (/read_file_content$/.test(name) && t.trim()) read = t;
        if (/get_file_metadata$/.test(name)) {
          try {
            const m = JSON.parse(t);
            title = String(m.title ?? m.name ?? '');
          } catch {}
        }
      }
    }
    if (ev?.type === 'result' && typeof ev.result === 'string') reply = ev.result;
  }
  if (!reply && !read && !tools.size) reply = String(stdout ?? '');
  const bad = reply.trim().match(/^ERROR:\s*(.+)/);
  if (bad && !read) throw Object.assign(new Error(`Google Drive: ${bad[1].slice(0, 300)}`), { status: 400 });
  const [head, ...rest] = reply.split(/^---\s*$/m);
  const fromReply = rest.join('---').trim();
  const text = (read.trim().length >= fromReply.length * 0.9 ? read : fromReply).trim();
  if (!text) throw Object.assign(new Error('Google Drive returned no text for that file (is the Google Drive connector linked to your Claude account, and can it open the file?)'), { status: 400 });
  return { title: (title || (rest.length ? head.trim().split('\n')[0] : '')).slice(0, 200), text };
}
