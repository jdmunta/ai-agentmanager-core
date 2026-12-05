// The text of a document someone drops in (a PRD, a design doc), read on this computer with what it
// already has, no package added and nothing sent anywhere:
//   PDF   macOS: PDFKit, through osascript; elsewhere: pdftotext (poppler), when installed
//   Word  macOS: textutil (.docx, .doc, .rtf, .odt); elsewhere: a .docx's own text, through unzip
//   text, Markdown, HTML: as they are (HTML is made text by whoever reads it)
// A scanned PDF has no text to read: that is said, rather than an empty document.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TEXT = /\.(md|markdown|txt|text|html?|csv)$/i;
const WORD = /\.(docx|doc|rtf|odt)$/i;
const MAX_BYTES = 20 * 1024 * 1024;

const run = (cmd, args, { timeout = 30_000 } = {}) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout))),
  );

// PDFKit's text of every page, one after the other.
const PDFKIT = `ObjC.import('PDFKit');
function run(argv) {
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!doc || doc.isNil()) throw new Error('not a PDF');
  const out = [];
  for (let i = 0; i < doc.pageCount; i++) out.push(ObjC.unwrap(doc.pageAtIndex(i).string) || '');
  return out.join('\\n\\n');
}`;

/** A .docx's paragraphs, from its word/document.xml. */
export function docxXmlText(xml) {
  return String(xml ?? '')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const clean = (s) =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** The text of a document. `name` gives its kind; `bytes` is its content. Throws with what to do instead. */
export async function documentText(name, bytes, { platform = process.platform, exec = run } = {}) {
  const base = path.basename(String(name || 'document'));
  if (!bytes?.length) throw Object.assign(new Error('The file is empty'), { status: 400 });
  if (bytes.length > MAX_BYTES) throw Object.assign(new Error('The file is over 20 MB'), { status: 400 });
  if (TEXT.test(base)) return bytes.toString('utf8');
  const pdf = /\.pdf$/i.test(base) || bytes.subarray(0, 5).toString('latin1') === '%PDF-';
  if (!pdf && !WORD.test(base)) throw Object.assign(new Error('A PDF, Word, text, Markdown or HTML file, please'), { status: 400 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-doc-'));
  const file = path.join(dir, pdf ? 'doc.pdf' : `doc${path.extname(base).toLowerCase()}`);
  try {
    fs.writeFileSync(file, bytes);
    let text;
    try {
      if (pdf) text = platform === 'darwin' ? await exec('osascript', ['-l', 'JavaScript', '-e', PDFKIT, file]) : await exec('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-']);
      else if (platform === 'darwin') text = await exec('textutil', ['-convert', 'txt', '-stdout', file]);
      else if (/\.docx$/i.test(base)) text = docxXmlText(await exec('unzip', ['-p', file, 'word/document.xml']));
      else throw Object.assign(new Error('Only a .docx can be read here (not .doc, .rtf or .odt): save it as .docx, or paste its text'), { status: 400 });
    } catch (err) {
      if (err.status) throw err;
      const missing = err.code === 'ENOENT';
      throw Object.assign(new Error(missing ? `This computer can't read ${pdf ? 'PDFs' : 'Word files'} (${pdf ? 'pdftotext' : 'unzip'} is not installed): paste its text` : `Couldn't read ${base}: ${String(err.stderr || err.message).trim().split('\n').pop().slice(0, 200)}`), { status: 400 });
    }
    text = clean(text);
    if (!text) throw Object.assign(new Error(pdf ? `${base} has no text in it (a scanned PDF?): paste its text` : `${base} has no text in it`), { status: 400 });
    return text;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
