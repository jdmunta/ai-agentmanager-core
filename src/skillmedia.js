// Skills from what you show: photos and screen recordings turned into a skill. You give pictures of
// a procedure (screenshots of each step, a photo of a whiteboard or a device's screen, a recording
// of you doing it) and a line on what they show. Frames are taken from a video with ffmpeg (evenly
// through it, at most 30), an iPhone's HEIC photos are converted, and a read-only Claude Code looks
// at them in order and writes the skill: its name, when to use it, the steps, what to check and
// what goes wrong. It may keep a few of the pictures as reference, in the skill's own folder.
// What comes back is a draft: you read it, then add it (yours or a project's, through skills.js,
// so the skill policy, pull requests and history apply), give it to an agent that is working, or
// start a new agent with it. Nothing is added by an agent; it can make a draft, not keep one.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';
import { secretsIn } from './secrets.js';
import { parseProposal, skillSlug, skillText } from './skills.js';

const err = (status, message) => Object.assign(new Error(message), { status });
export const IMAGE = /\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?)$/i;
export const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i;
const READABLE = /\.(png|jpe?g|gif|webp)$/i; // what Claude Code's Read shows as a picture
const MAX_FILES = 20;
const MAX_FRAMES = 30; // pictures the model looks at, in all
const MAX_REFS = 6; // kept in the skill as reference
const MAX_DRAFTS = 50;
const MAX_BYTES = 1024 * 1024 * 1024;

/** The kind of a file by its name: 'image', 'video' or null. */
export const mediaKind = (name) => (VIDEO.test(name) ? 'video' : IMAGE.test(name) ? 'image' : null);

/** When to take frames from a video of `duration` seconds: `count` moments evenly through it, not the very start or end. */
export function frameTimes(duration, count) {
  const d = Number(duration);
  const n = Math.max(1, Math.floor(count));
  if (!Number.isFinite(d) || d <= 0) return [0];
  if (d < n * 0.5) return frameTimes(d, Math.max(1, Math.floor(d / 0.5))); // no closer than half a second
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * d * 100) / n) / 100);
}

/** How many frames each video gets, out of what is left after the photos. */
export function frameBudget(images, videos, max = MAX_FRAMES) {
  if (!videos) return 0;
  return Math.max(2, Math.floor(Math.max(0, max - images) / videos));
}

// 75.25 -> "01m15.2s": to a tenth, so two frames in one second have names of their own.
export const stamp = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}m${(Math.floor((t % 60) * 10) / 10).toFixed(1).padStart(4, '0')}s`;

/** The prompt: the pictures in order, what the person said about them, and the skill to write. */
export function mediaPrompt({ frames, note, name, project }) {
  return [
    'You are writing an Agent Skill (a SKILL.md that Claude Code agents follow) from pictures of someone doing a task: photos, screenshots, and frames taken in order from a screen recording.',
    `The pictures are files in the current folder. Open each one with Read, in this order:`,
    ...frames.map((f) => `- ${f.file}: ${f.what}`),
    note ? `\nWhat the person says they show:\n${String(note).slice(0, 4000)}` : '\nThe person gave no description: work out what is being done from the pictures.',
    name ? `\nThey want it called: ${name}` : '',
    project ? `\nIt is for the project: ${project}` : '',
    '',
    'Write the procedure so an agent can repeat it: the steps in order, with exactly what was clicked, typed, run or chosen (menu names, button labels, commands, file names, settings as they appear), what to check after each step and what the result looks like when it worked, and what can go wrong. Where the agent works in a terminal or with code, give the commands. Where it is done in an app or a web page, say which, and how to get there.',
    'Only what the pictures show or the person said: do not invent steps. When something is unreadable or missing between two pictures, say so in the steps ("not shown: …") rather than guess.',
    'Never copy a password, token, key, account number, email address or other personal detail seen in a picture: write a placeholder like <API key> instead.',
    'Some pictures may be worth keeping beside the skill, for the agent to compare against (a screen as it should look, a diagram). Name up to 6 of them, one a line: "Reference: <file> — <what it shows>". The skill can then point to them as reference/<file>.',
    '',
    'Answer in exactly this form and nothing else:',
    'Name: <short-kebab-case-name>',
    'When to use: <one line: the tasks it is for, so an agent knows when to pick it up>',
    'Reference: <file> — <what it shows>   (0 to 6 lines)',
    'then the skill itself in Markdown: a "# Title", a line on what it does, "## Steps" (numbered), "## Check" (how to know it worked), and "## Watch out" (what goes wrong).',
    'If the pictures do not show a procedure worth repeating, answer only: Name: none',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

/** The model's answer: the skill ({ folder, description, body, references }) or null when there is none. */
export function parseDraft(text, frameFiles = []) {
  const refs = [];
  const kept = [];
  for (const line of String(text ?? '').replace(/^\s*```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/, '$1').split('\n')) {
    const m = line.match(/^\s*(?:[-*]\s+)?\**reference\**\s*:\s*`?([^`\s—–-][^`\s]*)`?\s*(?:[—–-]+\s*(.*))?$/i);
    if (m) {
      const file = path.basename(m[1]);
      if (frameFiles.includes(file) && !refs.some((r) => r.file === file) && refs.length < MAX_REFS) refs.push({ file, what: (m[2] ?? '').trim().slice(0, 200) });
      continue;
    }
    kept.push(line);
  }
  const p = parseProposal(kept.join('\n'));
  if (!p || /^none$/i.test(p.folder)) return null;
  return { folder: p.folder, description: p.description, body: p.body, references: refs };
}

const run = (bin, args, timeout = 120_000) =>
  new Promise((resolve, reject) =>
    execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (e, stdout, stderr) => (e ? reject(Object.assign(e, { stderr: String(stderr ?? '') })) : resolve(String(stdout)))),
  );

export class SkillDrafts {
  /**
   * @param skills  the Skills of skills.js (where a draft is added)
   * @param look    (prompt, dir) => the model's text: read-only, in the folder of the draft's pictures
   * @param give    (agentRef, skillDir) => attach a skill folder to an agent (manager.addExtras)
   */
  constructor({ store, skills, look, give = null, onChange = () => {}, log = () => {}, now = () => new Date().toISOString(), dir = path.join(paths.home, 'skill-drafts'), ffmpeg = process.env.AGENTMGR_FFMPEG_BIN || 'ffmpeg', ffprobe = process.env.AGENTMGR_FFPROBE_BIN || 'ffprobe' }) {
    Object.assign(this, { store, skills, look, giveTo: give, onChange, log, now, dir, ffmpeg, ffprobe });
    this.store.data.skillDrafts ??= [];
    // One being read when the app stopped is not being read now.
    for (const d of this.list_()) if (d.status === 'reading') Object.assign(d, { status: 'failed', error: 'Stopped when the app restarted: read it again' });
  }

  list_() {
    return this.store.data.skillDrafts;
  }

  folderOf(id) {
    if (!/^[a-f0-9]{8}$/.test(String(id))) throw err(404, 'No such draft');
    return path.join(this.dir, id);
  }

  get(id) {
    const d = this.list_().find((x) => x.id === id);
    if (!d) throw err(404, 'No such draft');
    return d;
  }

  /** A draft as shown: its pictures, the skill, and what to know before adding it to a place. */
  view(d, { full = false } = {}) {
    const v = { id: d.id, status: d.status, name: d.name, note: d.note, place: d.place, at: d.at, error: d.error ?? null, media: d.media, frames: d.frames.map((f) => f.file), skill: d.skill, added: d.added ?? null, given: d.given ?? [], by: d.by ?? null };
    if (d.skill) {
      v.secrets = [...new Set(secretsIn(`${d.skill.description ?? ''}\n${d.skill.body}`))];
      v.folder = path.join(this.folderOf(d.id), 'skill', d.skill.folder);
      if (full) {
        try {
          v.check = this.skills.checkProposal(d.skill, d.place || 'personal');
        } catch {}
      }
    }
    return v;
  }

  list() {
    return this.list_().filter((d) => d.status !== 'dismissed').map((d) => this.view(d)).reverse();
  }

  one(id) {
    return this.view(this.get(id), { full: true });
  }

  /** A picture of a draft, to show: one of its frames (never a path of the caller's choosing). */
  frame(id, file) {
    const d = this.get(id);
    if (!d.frames.some((f) => f.file === file)) throw err(404, 'No such picture');
    return path.join(this.folderOf(id), 'frames', file);
  }

  /**
   * A new draft from files on this computer (uploaded first by the page or the CLI): read in the
   * background. `place` is where it would go ('personal' or 'project:<key>'), for the model and the add.
   */
  create({ files = [], note = '', name = '', place = 'personal', by = null } = {}) {
    const list = (Array.isArray(files) ? files : [files]).map(String).filter(Boolean);
    if (!list.length) throw err(400, 'Give at least one photo or video');
    if (list.length > MAX_FILES) throw err(400, `At most ${MAX_FILES} files at once`);
    let bytes = 0;
    for (const f of list) {
      if (!mediaKind(f)) throw err(400, `Not a photo or a video: ${path.basename(f)}`);
      let st;
      try {
        st = fs.statSync(f);
      } catch {
        throw err(400, `No such file: ${f}`);
      }
      if (!st.isFile()) throw err(400, `Not a file: ${f}`);
      bytes += st.size;
    }
    if (bytes > MAX_BYTES) throw err(400, 'Too much at once: at most 1 GB in all');
    const id = crypto.randomBytes(4).toString('hex');
    const dir = this.folderOf(id);
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
    const media = list.map((f, i) => {
      const file = `${String(i + 1).padStart(2, '0')}-${path.basename(f).replace(/^[\d-]+T[\d-]+Z?-[a-f0-9]{6}-/, '').replace(/[^\w.-]+/g, '-').slice(-80)}`;
      fs.copyFileSync(f, path.join(dir, 'media', file));
      return { file, kind: mediaKind(f) };
    });
    const d = { id, status: 'reading', name: String(name ?? '').trim().slice(0, 80) || null, note: String(note ?? '').trim().slice(0, 4000), place: String(place || 'personal'), at: this.now(), media, frames: [], skill: null, by };
    this.list_().push(d);
    this.trim();
    this.store.save();
    this.onChange(d.id);
    this.read(d);
    return this.view(d);
  }

  /** Read it again: new frames and a new skill (after a failure, or for another try). */
  again(id) {
    const d = this.get(id);
    if (d.status === 'reading') throw err(409, 'It is being read now');
    Object.assign(d, { status: 'reading', error: null, skill: null });
    this.store.save();
    this.onChange(d.id);
    this.read(d);
    return this.view(d);
  }

  /** Old drafts go, with their files, beyond the last 50. */
  trim() {
    const all = this.list_();
    while (all.length > MAX_DRAFTS) {
      const old = all.shift();
      fs.rmSync(this.folderOf(old.id), { recursive: true, force: true });
    }
  }

  /** The pictures the model looks at: photos as they are (HEIC converted), frames from each video. */
  async frames(d) {
    const dir = this.folderOf(d.id);
    const out = path.join(dir, 'frames');
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const images = d.media.filter((m) => m.kind === 'image');
    const videos = d.media.filter((m) => m.kind === 'video');
    const per = frameBudget(images.length, videos.length);
    const frames = [];
    for (const m of d.media) {
      const src = path.join(dir, 'media', m.file);
      const base = m.file.replace(/\.[^.]+$/, '');
      if (m.kind === 'image') {
        if (READABLE.test(m.file)) {
          fs.copyFileSync(src, path.join(out, m.file));
          frames.push({ file: m.file, what: `photo ${m.file.slice(3)}` });
          continue;
        }
        // HEIC and the like: a JPEG, with sips on a Mac, else ffmpeg.
        const file = `${base}.jpg`;
        try {
          if (process.platform === 'darwin') await run('sips', ['-s', 'format', 'jpeg', '-Z', '2000', src, '--out', path.join(out, file)]);
          else await run(this.ffmpeg, ['-v', 'error', '-y', '-i', src, '-frames:v', '1', path.join(out, file)]);
          frames.push({ file, what: `photo ${m.file.slice(3)}` });
        } catch (e) {
          this.log(`skill draft ${d.id}: could not convert ${m.file}: ${e.message}`);
        }
        continue;
      }
      let duration;
      try {
        duration = Number((await run(this.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', src])).trim());
      } catch (e) {
        throw err(400, e.code === 'ENOENT' ? 'Frames are taken from a video with ffmpeg, which is not on this computer (on a Mac: brew install ffmpeg). Photos work without it.' : `Could not read ${m.file.slice(3)} as a video`);
      }
      let last = null; // a frame the same as the one before (the screen did not change) is left out
      for (const t of frameTimes(duration, per)) {
        const file = `${base}-${stamp(t)}.jpg`;
        try {
          await run(this.ffmpeg, ['-v', 'error', '-y', '-ss', String(t), '-i', src, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '4', path.join(out, file)]);
          if (!fs.existsSync(path.join(out, file))) continue;
          const hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(out, file))).digest('hex');
          if (hash === last) {
            fs.rmSync(path.join(out, file), { force: true });
            continue;
          }
          last = hash;
          frames.push({ file, what: `${m.file.slice(3)} at ${stamp(t).replace('m', ':').replace('s', '')}` });
        } catch (e) {
          this.log(`skill draft ${d.id}: no frame at ${t}s of ${m.file}: ${e.message}`);
        }
      }
    }
    if (!frames.length) throw err(400, 'No picture could be read from what was given');
    return frames.slice(0, MAX_FRAMES + MAX_FILES);
  }

  async read(d) {
    try {
      d.frames = await this.frames(d);
      const text = await this.look(mediaPrompt({ frames: d.frames, note: d.note, name: d.name, project: d.place.startsWith('project:') ? d.place.slice(8) : null }), path.join(this.folderOf(d.id), 'frames'));
      const skill = parseDraft(text, d.frames.map((f) => f.file));
      if (!skill) throw err(422, 'The pictures did not show a procedure to keep as a skill. Add a line on what they show and read it again');
      if (d.name) {
        const slug = skillSlug(d.name);
        if (slug) skill.folder = slug;
      }
      d.skill = skill;
      this.writeSkill(d);
      d.status = 'ready';
      d.error = null;
    } catch (e) {
      d.status = 'failed';
      d.error = String(e.message ?? e).slice(0, 500);
      this.log(`skill draft ${d.id}: ${d.error}`);
    }
    this.store.save();
    this.onChange(d.id);
  }

  /** The draft as a skill folder of its own (SKILL.md and its reference pictures): what an agent is given. */
  writeSkill(d) {
    const root = path.join(this.folderOf(d.id), 'skill');
    fs.rmSync(root, { recursive: true, force: true });
    const dir = path.join(root, d.skill.folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), skillText(d.skill));
    for (const f of this.refFiles(d)) {
      fs.mkdirSync(path.join(dir, path.dirname(f.name)), { recursive: true });
      fs.copyFileSync(f.from, path.join(dir, f.name));
    }
    return dir;
  }

  refFiles(d) {
    return (d.skill?.references ?? []).map((r) => ({ name: `reference/${r.file}`, from: path.join(this.folderOf(d.id), 'frames', r.file) })).filter((f) => fs.existsSync(f.from));
  }

  /** Your changes to the draft before it is used: its name, when to use it, the steps. */
  edit(id, { folder, description, body } = {}) {
    const d = this.get(id);
    if (!d.skill) throw err(409, 'There is no skill in this draft yet');
    if (folder != null) {
      const slug = skillSlug(folder);
      if (!slug) throw err(400, 'A skill needs a name of letters, digits, dots and dashes');
      d.skill.folder = slug;
    }
    if (description != null) d.skill.description = String(description).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (body != null) {
      if (!String(body).trim()) throw err(400, 'The skill has no steps');
      d.skill.body = String(body).trim().slice(0, 20_000);
    }
    this.writeSkill(d);
    this.store.save();
    this.onChange(d.id);
    return this.one(id);
  }

  /** Add it to a place (yours or a project's), through the skill policy: in place or as a pull request. */
  async add(id, { place, replace = false, references = true, by = null } = {}) {
    const d = this.get(id);
    if (d.status !== 'ready' && d.status !== 'added') throw err(409, d.status === 'reading' ? 'It is still being read' : 'There is no skill in this draft to add');
    const to = String(place || d.place || 'personal');
    const r = await this.skills.add({ place: to, folder: d.skill.folder, description: d.skill.description, body: d.skill.body, replace, files: references ? this.refFiles(d) : [], by });
    d.place = to;
    d.status = 'added';
    d.added = { id: r.id, place: r.place, via: r.via, pr: r.pr ?? null, at: this.now() };
    this.store.save();
    this.onChange(d.id);
    return { ...r, draft: this.view(d) };
  }

  /** Give it to an agent that is working (or stopped): it is told at once where the skill is. */
  async give(id, agent) {
    const d = this.get(id);
    if (!d.skill) throw err(409, 'There is no skill in this draft yet');
    if (!this.giveTo) throw err(400, 'Agents cannot be given skills here');
    const dir = this.writeSkill(d);
    const r = await this.giveTo(agent, dir);
    d.given = [...(d.given ?? []), { agent: String(agent), at: this.now() }].slice(-20);
    this.store.save();
    this.onChange(d.id);
    return { ...r, draft: this.view(d) };
  }

  /** Put it away, with its pictures. */
  dismiss(id) {
    const d = this.get(id);
    d.status = 'dismissed';
    fs.rmSync(this.folderOf(d.id), { recursive: true, force: true });
    this.store.data.skillDrafts = this.list_().filter((x) => x.id !== id);
    this.store.save();
    this.onChange(id);
    return { ok: true };
  }
}
