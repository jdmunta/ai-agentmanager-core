// What you call this computer, to tell one Agent Manager from another (home, office) when you have
// several open: a name, a color and a badge (its initials, an icon or a small picture). Nothing
// shows until you name it. Kept in ~/.agentmanager/computer.json; the name also goes in the alerts
// you set up (Slack, your devices, ntfy) and in the browser tab.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths } from './config.js';

const err = (status, message) => Object.assign(new Error(message), { status });
export const COLORS = { blue: '#0a67b0', green: '#0a6f57', orange: '#b04a08', purple: '#7d35cf', red: '#b3264e', gray: '#3a4250' };
const MAX_NAME = 24;
const MAX_PICTURE = 60_000; // the page sends 96 × 96; far more is not that
const EMPTY = { name: '', color: 'blue', icon: '', picture: null };

const graphemes = (s) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment);

/** `patch` checked and put on `cur`; an icon replaces a picture and a picture an icon. */
export function changed(cur, patch = {}) {
  const next = { ...EMPTY, ...cur };
  if ('name' in patch) {
    next.name = String(patch.name ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
    if (graphemes(next.name).length > MAX_NAME) throw err(400, `A name is at most ${MAX_NAME} characters`);
  }
  if ('color' in patch) {
    if (!Object.hasOwn(COLORS, patch.color)) throw err(400, `color is one of ${Object.keys(COLORS).join(', ')}`);
    next.color = patch.color;
  }
  if ('icon' in patch) {
    next.icon = String(patch.icon ?? '').trim();
    if (graphemes(next.icon).length > 2 || next.icon.length > 32) throw err(400, 'An icon is one emoji, or one or two letters');
    if (next.icon) next.picture = null;
  }
  if ('picture' in patch) {
    next.picture = patch.picture || null;
    if (next.picture !== null && (typeof next.picture !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(next.picture))) throw err(400, 'A picture is a PNG, JPEG or WebP');
    if (next.picture?.length > MAX_PICTURE) throw err(413, 'The picture is too large');
    if (next.picture) next.icon = '';
  }
  return next;
}

export class Computer {
  constructor({ file = path.join(paths.home, 'computer.json') } = {}) {
    this.file = file;
    this.data = { ...EMPTY };
    try {
      this.data = changed(EMPTY, JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      // Not named yet, or a file that can't be read: as if not named.
    }
  }

  get name() {
    return this.data.name;
  }

  view() {
    return { ...this.data, hex: COLORS[this.data.color], colors: COLORS, host: os.hostname().replace(/\.local$/i, '') };
  }

  change(patch) {
    const next = changed(this.data, patch);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.data = next;
    return this.view();
  }

  /** The web app's manifest under this computer's name, so two on one Home Screen differ. */
  manifest(base) {
    return this.name ? { ...base, name: `${this.name} · ${base.name}`, short_name: this.name } : base;
  }
}
