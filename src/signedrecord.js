// Signed work records: for each pull request, who asked, which agent did the work, what it was
// allowed to do, what was checked and who decided, signed by this computer's own key, so somebody
// else can check that this computer said it and that nobody changed it since.
//
// The form is one others read too: an in-toto statement (about the pull request's commit) in a DSSE
// envelope, signed with Ed25519. What it says about the work is ours (PREDICATE, versioned).
//
// What a signature shows: the holder of the key wrote exactly this. Not that the work is good, nor
// that what the agent reported is true: each check says who vouches for it (`by`: the agent wrote it,
// or the app ran it). Agents run as the same user as the app, so on this computer the key is kept
// from other people, not from a program determined to act as you.
//
// Records are kept in one log per computer, each holding the hash of the one before, so a record
// changed or taken out of the middle shows. Off until you turn it on; nothing is sent anywhere until
// you put a record on a pull request.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redact } from './redact.js';

export const STATEMENT = 'https://in-toto.io/Statement/v1';
export const PREDICATE = 'https://github.com/jdmunta/ai-agentmanager-core/signed-work-record/v1';
export const PAYLOAD_TYPE = 'application/vnd.in-toto+json';
const KEY_NAME = 'agentmgr-signing-key'; // not a name the vault takes, so an agent can never ask for it there
const MAX_BYTES = 30_000; // of the statement: with the envelope and the summary it fits a GitHub comment
const MAX_ITEMS = 25;

const fail = (status, message) => Object.assign(new Error(message), { status });
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const SPKI = Buffer.from('302a300506032b6570032100', 'hex'); // an Ed25519 public key's DER, before its 32 bytes

// ------------------------------------------------------ keys and envelopes (no state, so anyone can verify)

/** "ed25519:<base64url>" as a public key; throws on anything else. */
export function readKey(text) {
  const raw = /^ed25519:([A-Za-z0-9_-]{43})=?$/.exec(String(text ?? '').trim())?.[1];
  if (!raw) throw fail(400, 'A key looks like ed25519: and 43 letters and digits (agentmgr signed key prints it)');
  const bytes = Buffer.from(raw, 'base64url');
  // One spelling per key: its last letter carries unused bits.
  return { text: `ed25519:${bytes.toString('base64url')}`, id: sha256(bytes), key: crypto.createPublicKey({ key: Buffer.concat([SPKI, bytes]), format: 'der', type: 'spki' }) };
}

const publicText = (privateKey) => `ed25519:${crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).subarray(SPKI.length).toString('base64url')}`;
export const shortKey = (id) => String(id ?? '').slice(0, 16);

/** What DSSE signs: the type and the payload with their lengths, so neither can pass for the other. */
export const pae = (type, body) => Buffer.concat([Buffer.from(`DSSEv1 ${Buffer.byteLength(type)} ${type} ${body.length} `), body]);

export function sign(statement, privateKey) {
  const body = Buffer.from(JSON.stringify(statement));
  return { payloadType: PAYLOAD_TYPE, payload: body.toString('base64'), signatures: [{ keyid: readKey(publicText(privateKey)).id, sig: crypto.sign(null, pae(PAYLOAD_TYPE, body), privateKey).toString('base64') }] };
}

/**
 * An envelope opened: { good, why, keyid, key, statement, body }. The key is the one the record names
 * for itself, so `good` only says the holder of that key wrote it: whose key it is, is the reader's
 * to know (trust()).
 */
export function openEnvelope(env) {
  const bad = (why) => ({ good: false, why, keyid: null, key: null, statement: null, body: null });
  if (env?.payloadType !== PAYLOAD_TYPE || typeof env.payload !== 'string' || !Array.isArray(env.signatures)) return bad('It is not a signed work record');
  const body = Buffer.from(env.payload, 'base64');
  let statement;
  let key;
  try {
    statement = JSON.parse(body.toString('utf8'));
  } catch {
    return bad('Its contents cannot be read');
  }
  if (statement?._type !== STATEMENT || statement.predicateType !== PREDICATE || !statement.predicate) return bad('It is signed, but is not a work record of a kind known here');
  try {
    key = readKey(statement.predicate.signer?.key);
  } catch {
    return bad('It names no key that can be read');
  }
  const sig = env.signatures.find((s) => s?.keyid === key.id)?.sig;
  const good = typeof sig === 'string' && crypto.verify(null, pae(PAYLOAD_TYPE, body), key.key, Buffer.from(sig, 'base64'));
  if (!good) return bad('The signature does not fit: it was changed after it was signed, or signed with another key');
  return { good: true, why: null, keyid: key.id, key: key.text, statement, body };
}

/**
 * The verdict on one record. `trusted`: [{ name, key }]. `commit` and `pr`: what it is checked
 * against, when known. `ok` only for a good signature, by a trusted key, about that commit and pull request.
 */
export function verify(env, { trusted = [], commit = null, pr = null } = {}) {
  const o = openEnvelope(env);
  if (!o.good) return { ok: false, signature: 'bad', problems: [o.why], keyid: null, by: null, statement: null };
  const by = trusted.find((t) => {
    try {
      return readKey(t.key).id === o.keyid;
    } catch {
      return false;
    }
  });
  const about = o.statement.predicate.pullRequest ?? {};
  const problems = [];
  if (!by) problems.push(`The signature is good, but its key (${shortKey(o.keyid)}) is not one you trust`);
  const its = o.statement.subject?.[0]?.digest?.gitCommit ?? null;
  if (commit && its !== commit) problems.push(`It is about commit ${String(its).slice(0, 10)}, not ${commit.slice(0, 10)}: the code changed after it was made`);
  if (pr && about.url !== pr) problems.push(`It is about another pull request: ${about.url ?? 'none named'}`);
  return { ok: !problems.length, signature: 'good', problems, keyid: o.keyid, by: by?.name ?? null, statement: o.statement };
}

/** Every envelope in a text: a file with one, or a pull request's comment. */
export function envelopesIn(text) {
  const out = [];
  const take = (s) => {
    try {
      const j = JSON.parse(s);
      if (j?.payloadType === PAYLOAD_TYPE) out.push(j);
    } catch {}
  };
  const t = String(text ?? '');
  take(t);
  if (!out.length) for (const m of t.matchAll(/^```json\s*\n(\{[^\n]*\})\s*\n```/gm)) take(m[1]);
  return out;
}

/** The log checked from its first record: each signed by one of `keys`, numbered in order, holding the hash of the one before. */
export function checkLog(envelopes, keys) {
  const trusted = keys.map((key) => ({ name: 'this computer', key }));
  let previous = null;
  for (const [i, env] of envelopes.entries()) {
    const n = i + 1;
    const v = env ? verify(env, { trusted }) : { ok: false, problems: ['It cannot be read'] };
    if (!v.ok) return { ok: false, count: envelopes.length, at: n, why: v.problems[0] };
    const log = v.statement.predicate.log ?? {};
    if (log.number !== n || log.previous !== previous) return { ok: false, count: envelopes.length, at: n, why: 'It does not follow the one before: a record was removed, added or moved' };
    previous = sha256(Buffer.from(env.payload, 'base64'));
  }
  return { ok: true, count: envelopes.length, at: null, why: null };
}

// ------------------------------------------------------ what a record says

/** Text made safe to hand over: secrets masked, this computer's folders not named, one line. */
export function tidy(text, max, { workdir = null, home = os.homedir() } = {}) {
  let s = redact(String(text ?? ''));
  if (workdir) s = s.split(workdir).join('.');
  if (home && home.length > 1) s = s.split(home).join('~');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const RERUN = { same: 'the app ran it again: same result', differs: 'the app ran it again: a different result' };

/**
 * The predicate from what the app knows (`f`, gathered in server.js). `max`: the longest text kept.
 * What isn't known is null, never guessed.
 */
export function predicateOf(f, max = 400) {
  const t = (s, n = max) => (s === null || s === undefined || s === '' ? null : tidy(s, Math.min(n, max), { workdir: f.agent.workdir, home: f.home }));
  const some = (list) => (list ?? []).slice(0, MAX_ITEMS);
  const a = f.agent;
  const checks = [
    ...some(f.proof).map((p) => ({ what: t(p.title, 200), command: t(p.command, 300), exit: p.exit ?? null, by: 'agent', again: RERUN[p.rerun] ?? null })),
    ...some(f.bar?.results).map((r) => ({ what: t(r.name, 200), command: t(r.command, 300), exit: r.code ?? null, passed: Boolean(r.ok), by: 'app', onThisCode: f.bar.onThisCode })),
  ];
  const acc = a.acceptance;
  return {
    event: f.event, // "pull request" or "merged"
    at: f.at,
    app: { name: 'AI Agent Manager', version: f.version },
    agent: { id: a.id, name: t(a.name, 80), engine: a.engine ?? 'claude', model: a.model ?? null, startedAt: a.createdAt ?? null },
    request: { for: t(f.person, 80), text: t(a.intent), ticket: f.issue?.key ?? null },
    allowed: {
      permissionMode: a.permissionMode ?? null,
      withoutThePerson: a.autonomy?.level ?? 'ask',
      container: a.isolation === 'container',
      networkLimited: Boolean(f.networkLimited),
      companyPolicies: f.policies ?? null, // { version, watch } or null when there are none
    },
    done: {
      agreed: acc?.status === 'agreed',
      points: some(f.rows).map((r) => ({ id: r.id, text: t(r.text, 300), status: r.status })),
      scorecard: f.scorecard ?? null, // { overall, recommendation, onThisCode }
    },
    checks,
    notDone: some(a.brief?.results?.notDone).map((x) => t(x, 200)),
    decisions: some(f.decisions).map((d) => ({ at: d.at, what: t(d.title, 160), decision: t(d.decision, 200), by: d.by })),
    pullRequest: { url: f.pr.url, state: f.pr.state ?? null, base: f.pr.baseRefName ?? null, checks: f.pr.checks?.state ?? null, review: f.pr.review ?? null, mergedAt: f.pr.mergedAt ?? null, mergedBy: f.event === 'merged' ? f.mergedBy : null },
    changes: f.changes ?? null, // { files, tests } between the base and this commit
  };
}

/** The statement about `f`'s commit; texts are cut shorter until it is small enough to hand over. */
export function statementOf(f, extra = {}) {
  let out;
  for (const max of [400, 200, 100, 50, 24]) {
    out = { _type: STATEMENT, subject: [{ name: f.repo ?? f.pr.url, digest: { gitCommit: f.commit } }], predicateType: PREDICATE, predicate: { ...predicateOf(f, max), ...extra } };
    if (Buffer.byteLength(JSON.stringify(out)) <= MAX_BYTES) break;
  }
  return out;
}

const day = (iso) => (iso ? `${String(iso).slice(0, 16).replace('T', ' ')} UTC` : '');
// Text from a request or an agent, shown on GitHub: it mentions nobody, and is not read as markup.
const escaped = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/@/g, '@\u200b').replace(/([\\`*_[\]|#~])/g, '\\$1');
const LEVEL = { ask: 'asks the person', run: 'runs on its own to finished work', pr: 'runs on its own to a pull request', merge: 'runs on its own to the merge' };
const POINT = { met: '✅', not_met: '❌', unverified: '❔', unscored: '⏳' };

/** A record in words, for a page or a pull request; `terminal`: as it is, for reading where no markup is. */
export function recordMarkdown(statement, { terminal = false } = {}) {
  // Control characters could redraw a terminal; they have no place in a record from somebody else.
  const plain = terminal ? (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ') : escaped;
  const p = statement.predicate;
  const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const out = [
    `**${plain(p.agent.name)}** (${plain(p.agent.engine)}${p.agent.model ? `, ${plain(p.agent.model)}` : ', its default model'}) worked for ${p.request.for ? `**${plain(p.request.for)}**` : 'a person not named'} on commit \`${statement.subject[0].digest.gitCommit.slice(0, 10)}\`. Recorded ${day(p.at)}.`,
    '',
    `- **Asked:** ${plain(p.request.text ?? 'nothing in words')}${p.request.ticket ? ` (${plain(p.request.ticket)})` : ''}`,
    `- **Allowed:** permission mode ${plain(p.allowed.permissionMode ?? 'default')}; ${LEVEL[p.allowed.withoutThePerson] ?? plain(p.allowed.withoutThePerson)}${p.allowed.container ? '; in a container' : ''}${p.allowed.networkLimited ? '; limited network' : ''}${p.allowed.companyPolicies ? `; company policies${p.allowed.companyPolicies.watch ? ' (watched, not enforced)' : ''}` : ''}`,
  ];
  if (p.changes) out.push(`- **Changed:** ${n(p.changes.files, 'file')}, ${p.changes.tests} of them tests`);
  if (p.event === 'merged') out.push(`- **Merged:** ${day(p.pullRequest.mergedAt) || 'time not known'}, by ${plain(p.pullRequest.mergedBy)}`);
  out.push('', `**What done means** ${p.done.agreed ? '(agreed with the person)' : '(not agreed with the person)'}`, '');
  out.push(...(p.done.points.length ? p.done.points.map((r) => `- ${POINT[r.status] ?? '❔'} ${plain(r.id)} ${plain(r.text)}`) : ['- No points recorded']));
  const sc = p.done.scorecard;
  if (sc) out.push(`- Review scorecard: ${sc.overall ?? 'no score'} of 100${sc.onThisCode ? '' : ' (on earlier code, or not known to be on this commit)'}`);
  out.push('', '**Checks**', '');
  for (const c of p.checks) {
    const what = c.command ? `\`${(terminal ? plain(c.command) : c.command.replace(/`/g, "'"))}\`` : plain(c.what);
    out.push(c.by === 'app' ? `- ${c.passed ? '✅' : '❌'} ${what}: the app ran it${c.onThisCode ? '' : ', on earlier code, or not known to be on this commit'}` : `- ${what}: reported by the agent${c.exit === null ? '' : ` (exit ${c.exit})`}${c.again ? `; ${c.again}` : ''}`);
  }
  if (!p.checks.length) out.push('- None recorded');
  if (p.pullRequest.checks) out.push(`- The pull request's own checks: ${plain(p.pullRequest.checks)}`);
  for (const x of p.notDone) out.push(`- Not done: ${plain(x)}`);
  out.push('', '**Decisions**', '');
  out.push(...(p.decisions.length ? p.decisions.map((d) => `- ${day(d.at)}: ${plain(d.what)}: ${plain(d.decision)} (${plain(d.by)})`) : ['- None recorded']));
  return `${out.join('\n')}\n`;
}

/** The pull request's comment: the record in words, and the signed record itself to verify. */
export function recordComment(env, url) {
  const o = openEnvelope(env);
  return [
    '### Signed work record',
    '',
    recordMarkdown(o.statement),
    '<details><summary>The signed record</summary>',
    '',
    '```json',
    JSON.stringify(env),
    '```',
    '',
    '</details>',
    '',
    `<sub>Signed with key \`${o.key}\`. Get that key from its owner another way than this page, then check: \`npx ai-agentmanager signed verify ${url} --key <key>\`. The words above are for reading; only the signed record counts.</sub>`,
    '',
  ].join('\n');
}

// ------------------------------------------------------ this computer's key and records

export function signedSettings(config = {}) {
  const c = config.signedRecords ?? {};
  return { enabled: c.enabled === true, trusted: (Array.isArray(c.trusted) ? c.trusted : []).filter((t) => t?.name && t?.key).map((t) => ({ name: String(t.name), key: String(t.key) })) };
}

/** The public keys this computer signed with, newest last. Read by the CLI too, which verifies without the daemon. */
export function ownKeys(dir) {
  try {
    const k = JSON.parse(fs.readFileSync(path.join(dir, 'keys.json'), 'utf8')).keys;
    return Array.isArray(k) ? k : [];
  } catch {
    return [];
  }
}

export class SignedRecords {
  /**
   * `facts(agent, pr)` gathers what is known; `holds(agent, sha)`: whether its folder has had that commit; `keep` is the vault's store (the keychain); `gh(args, opts)`
   * runs gh; `patch(id, fields)` keeps fields on an agent; `save(settings)` writes config.json.
   */
  constructor({ dir, config, keep, facts, holds, agentOf, prsOf, patch, gh, save = () => {}, check = () => {}, onChange = () => {}, log = () => {} }) {
    Object.assign(this, { dir, config, keep, facts, holds, agentOf, prsOf, patch, gh, save, check, onChange, log });
    this.file = path.join(dir, 'log.jsonl');
    this.queue = Promise.resolve();
    this.busy = new Set();
  }

  get settings() {
    return signedSettings(this.config);
  }

  // The lines as they are in the file: null for one that can't be read, so a damaged log is seen, not skipped.
  envelopes() {
    let st;
    try {
      st = fs.statSync(this.file);
    } catch {
      this.cache = null;
      return [];
    }
    const stamp = `${st.mtimeMs}|${st.size}`;
    if (this.cache?.stamp !== stamp) {
      const list = fs
        .readFileSync(this.file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        });
      this.cache = { stamp, list, index: list.map((env, i) => this.entry(env, i)).filter(Boolean) };
    }
    return this.cache.list;
  }

  entry(env, i) {
    try {
      const s = JSON.parse(Buffer.from(env.payload, 'base64').toString('utf8'));
      const p = s.predicate;
      return { number: i + 1, at: p.at, event: p.event, agentId: p.agent.id, agentName: p.agent.name, url: p.pullRequest.url, commit: s.subject[0].digest.gitCommit };
    } catch {
      return null;
    }
  }

  list(agentId = null) {
    this.envelopes();
    const all = this.cache?.index ?? [];
    return (agentId ? all.filter((r) => r.agentId === agentId) : all).slice().reverse();
  }

  get(number) {
    const env = this.envelopes()[Number(number) - 1];
    if (!env) throw fail(404, `No record ${number}`);
    return env;
  }

  // ---- the key

  privateKey() {
    const der = this.keep.get(KEY_NAME);
    if (!der) throw fail(409, `This computer's signing key could not be read from ${this.keep.kind}. Unlock it and try again, or make a new key: agentmgr signed new-key`);
    return crypto.createPrivateKey({ key: Buffer.from(der, 'base64'), format: 'der', type: 'pkcs8' });
  }

  /** A new key; records signed with the ones before stay good, since those public keys are kept. */
  newKey() {
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    const text = publicText(privateKey);
    const keys = [...ownKeys(this.dir), { key: text, id: readKey(text).id, at: new Date().toISOString() }];
    this.keep.set(KEY_NAME, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'));
    this.write('keys.json', JSON.stringify({ keys }, null, 1));
    this.log(`signed records: new key ${shortKey(readKey(text).id)}`);
    this.onChange();
    return this.view();
  }

  write(name, text) {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const file = path.join(this.dir, name);
    fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }

  set({ enabled }) {
    if (typeof enabled !== 'boolean') throw fail(400, 'enabled is true or false');
    if (enabled && !ownKeys(this.dir).length) this.newKey();
    this.keepSettings({ enabled });
    return this.view();
  }

  keepSettings(patch) {
    this.config.signedRecords = { ...this.config.signedRecords, ...patch };
    this.save(patch);
    this.onChange();
  }

  /** A key of somebody else's (or another computer of yours) you take as theirs, under a name. */
  trust({ name, key }) {
    const n = String(name ?? '').trim().slice(0, 60);
    if (!n) throw fail(400, 'Say whose key it is');
    const k = readKey(key);
    const others = this.settings.trusted.filter((t) => t.name !== n && t.key !== k.text);
    this.keepSettings({ trusted: [...others, { name: n, key: k.text }] });
    return this.view();
  }

  untrust(name) {
    const { trusted } = this.settings;
    if (!trusted.some((t) => t.name === name)) throw fail(404, `No trusted key named "${name}"`);
    this.keepSettings({ trusted: trusted.filter((t) => t.name !== name) });
    return this.view();
  }

  view() {
    const keys = ownKeys(this.dir);
    return { ...this.settings, key: keys.at(-1)?.key ?? null, keyid: keys.at(-1)?.id ?? null, keys: keys.length, count: this.envelopes().length };
  }

  checkLog() {
    const r = checkLog(this.envelopes(), ownKeys(this.dir).map((k) => k.key));
    // The newest ones cut off leave a log that still adds up: the count kept beside it says so.
    let kept = null;
    try {
      kept = JSON.parse(fs.readFileSync(path.join(this.dir, 'count.json'), 'utf8')).count;
    } catch {}
    if (r.ok && Number.isInteger(kept) && kept > r.count) return { ...r, ok: false, at: r.count + 1, why: `${kept} records were made and ${r.count} are here: the newest are missing` };
    return r;
  }

  // ---- making records

  /** One after the other, so each holds the hash of the one before. */
  make(agentId, url = null, event = null) {
    const p = this.queue.then(() => this.make_(agentId, url, event));
    this.queue = p.catch(() => {});
    return p;
  }

  async make_(agentId, url, event) {
    if (!this.settings.enabled) throw fail(409, 'Signed work records are off: turn them on first');
    const agent = this.agentOf(agentId);
    const prs = this.prsOf(agent).filter((p) => p.head);
    const pr = url ? prs.find((p) => p.url === url) : (prs.find((p) => p.state === 'OPEN') ?? prs.at(-1));
    if (!pr) throw fail(409, 'A record is about a pull request: this agent has none yet');
    const before = this.list(agent.id).find((r) => r.url === pr.url && r.commit === pr.head);
    // A link in its request or its session is not yet its work: its folder has to have held the commit.
    if (!before && !(await this.holds(agent, pr.head))) throw fail(409, "The pull request's latest commit was never in this agent's folder, so there is nothing to vouch for");
    const f = await this.facts(agent, pr);
    f.event = event ?? (pr.state === 'MERGED' ? 'merged' : 'pull request');
    f.mergedBy = f.event === 'merged' ? this.mergedBy(agent, pr.url) : null;
    const last = before && openEnvelope(this.get(before.number)).statement?.predicate;
    // Once merged, the base holds the change: what was counted before the merge stands.
    if (f.event === 'merged') f.changes = last?.changes ?? null;
    const same = (p) => JSON.stringify({ ...p, at: undefined, log: undefined, signer: undefined, app: undefined });
    if (last && same(last) === same(statementOf(f).predicate)) return { ...before, made: false };
    const privateKey = this.privateKey();
    const all = this.envelopes();
    if (all.at(-1) === null) throw fail(409, 'The log of records is damaged at its end (agentmgr signed check): nothing is added to it');
    const previous = all.length ? sha256(Buffer.from(all.at(-1).payload, 'base64')) : null;
    const env = sign(statementOf(f, { signer: { key: publicText(privateKey) }, log: { number: all.length + 1, previous } }), privateKey);
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(this.file, `${JSON.stringify(env)}\n`, { mode: 0o600 });
    this.write('count.json', JSON.stringify({ count: all.length + 1 }));
    this.log(`signed records: ${all.length + 1} for ${agent.name} (${f.event}, ${pr.url})`);
    this.onChange(agent);
    return { ...this.list(agent.id)[0], made: true };
  }

  /** Who merged, noted as it happens here; a merge made elsewhere is said to be that. */
  noteMerge(agent, url, { person, auto }) {
    if (!this.settings.enabled) return;
    const by = person ? 'the person, in Agent Manager' : 'Agent Manager by itself, as the person had set it';
    this.patch(agent.id, { mergedHere: { ...agent.mergedHere, [url]: auto ? `GitHub when its checks passed, as asked by ${by}` : by } });
  }

  mergedBy(agent, url) {
    return agent.mergedHere?.[url] ?? 'somebody outside Agent Manager';
  }

  /** The agent's pull requests were looked at: one record for each new commit, and one when it merges. */
  async seen(agent) {
    if (!this.settings.enabled) return;
    for (const pr of this.prsOf(agent)) {
      if (!pr.head || !['OPEN', 'MERGED'].includes(pr.state)) continue;
      const had = this.list(agent.id).filter((r) => r.url === pr.url);
      // One that merged before any record was made is history: only what was followed is closed off.
      if (pr.state === 'MERGED' ? !had.length || had.some((r) => r.event === 'merged') : had.some((r) => r.commit === pr.head)) continue;
      if (this.busy.has(pr.url)) continue;
      this.busy.add(pr.url);
      try {
        await this.make(agent.id, pr.url);
      } catch (e) {
        this.log(`signed records: none for ${pr.url}: ${e.message}`);
      } finally {
        this.busy.delete(pr.url);
      }
    }
  }

  of(agentId) {
    const agent = this.agentOf(agentId);
    const records = this.list(agent.id);
    const latest = records[0] ?? null;
    const prs = this.prsOf(agent);
    const env = latest && this.get(latest.number);
    const o = env && openEnvelope(env);
    return {
      ...this.view(),
      records,
      latest: latest && {
        ...latest,
        good: o.good,
        markdown: o.good ? recordMarkdown(o.statement) : null,
        comment: o.good ? recordComment(env, latest.url) : null,
        behind: prs.some((p) => p.url === latest.url && p.head && p.head !== latest.commit),
      },
      canMake: prs.some((p) => p.head),
      canPost: prs.some((p) => p.state === 'OPEN' && p.head && /^https:\/\/github\.com\//.test(p.url)),
      posted: agent.signedPost ?? null,
    };
  }

  /** The person's: the record `number` they read, as a comment on its pull request; put there again, the same comment is replaced. */
  async post(agentId, number) {
    const agent = this.agentOf(agentId);
    const r = this.list(agent.id).find((x) => x.number === Number(number));
    if (!r) throw fail(404, 'No such record of this agent');
    const pr = this.prsOf(agent).find((p) => p.url === r.url);
    if (pr?.state !== 'OPEN') throw fail(409, 'That pull request is not open');
    if (pr.head !== r.commit) throw fail(409, 'The pull request has newer code than this record: make a new one first');
    const repo = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/\d+$/.exec(r.url)?.[1];
    if (!repo) throw fail(409, 'Records can be put on pull requests on GitHub');
    const env = this.get(r.number);
    if (!openEnvelope(env).good) throw fail(409, 'This record was changed after it was signed (agentmgr signed check)');
    const body = recordComment(env, r.url);
    if (body.length > 65_000) throw fail(409, 'This record is too long for a comment on GitHub: save it as a file instead');
    this.check(agent, r.url);
    const old = agent.signedPost?.url === r.url ? agent.signedPost.comment : null;
    let comment = null;
    if (old) {
      try {
        await this.gh(['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${old}`, '-f', `body=${body}`]);
        comment = old;
      } catch {} // gone: a new one below
    }
    if (!comment) {
      try {
        comment = /#issuecomment-(\d+)/.exec(String(await this.gh(['pr', 'comment', r.url, '--body', body])))?.[1] ?? null;
      } catch (e) {
        throw fail(502, `The record was not put on the pull request: ${String(e.message).split('\n').pop().slice(0, 200)}`);
      }
    }
    this.patch(agent.id, { signedPost: { url: r.url, comment, number: r.number, at: new Date().toISOString() } });
    return { url: comment ? `${r.url}#issuecomment-${comment}` : r.url, edited: Boolean(old) && comment === old, number: r.number };
  }
}
