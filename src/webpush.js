// Notifications on your own devices with Web Push, instead of a public relay (ntfy): a phone or
// computer turns it on from the page (on an iPhone, from the app added to the home screen), and its
// browser gives a push address at its vendor (Apple, Google, Mozilla, Microsoft). Each alert is
// encrypted here for that device alone (RFC 8291) and signed with this computer's own key (VAPID,
// RFC 8292): the push service carries it without being able to read it. Nothing else is needed: no
// account, no app, no server of your own.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { paths } from './config.js';

const FILE = path.join(paths.home, 'webpush.json');
const err = (status, message) => Object.assign(new Error(message), { status });
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s ?? ''), 'base64url');
// Who to tell about a misbehaving sender, as the push services ask (an https URL or mailto:).
const SUBJECT = 'https://github.com/jdmunta/ai-agentmanager-core';
const MAX_DEVICES = 20;
// The browsers' push services: an address anywhere else is not a device's, so nothing is sent to it.
const SERVICES = /^https:\/\/([\w-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)(:443)?\//;

/**
 * The body of one push message, encrypted for one device (RFC 8291, aes128gcm): `p256dh` and `auth`
 * are the device's keys from its subscription. `salt` and `ecdh` are for tests.
 */
export function encrypt(payload, p256dh, auth, { salt = crypto.randomBytes(16), ecdh = null } = {}) {
  const ua = unb64u(p256dh);
  const secret = unb64u(auth);
  if (ua.length !== 65 || ua[0] !== 4) throw err(400, 'The device key is not a P-256 public key');
  if (secret.length !== 16) throw err(400, 'The device auth secret is not 16 bytes');
  const me = ecdh ?? crypto.createECDH('prime256v1');
  if (!ecdh) me.generateKeys();
  const asPublic = me.getPublicKey();
  const shared = me.computeSecret(ua);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPublic]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // One record: the message, then the delimiter that says it is the last.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** A new VAPID key pair: the public key as the browser wants it (raw, base64url), the private one as a JWK. */
export function newVapid() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])), privateJwk: privateKey.export({ format: 'jwk' }) };
}

/** The Authorization header for one push service: a JWT for its origin, signed with this computer's key. */
export function vapidAuth(endpoint, vapid, { now = Date.now(), subject = SUBJECT } = {}) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const key = crypto.createPrivateKey({ key: vapid.privateJwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/** A name for a device from its browser, for the list ("iPhone", "Mac · Chrome"). */
export function deviceName(ua = '') {
  const os = /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(ua)?.[0]?.replace('Macintosh', 'Mac');
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  if (os === 'iPhone' || os === 'iPad') return os;
  return [os, browser].filter(Boolean).join(' · ') || 'A browser';
}

export class WebPush {
  constructor({ file = FILE, fetch: send = (...a) => fetch(...a), allow = SERVICES } = {}) {
    this.file = file;
    this.send = send;
    this.allow = allow;
    this.data = null;
  }

  load() {
    if (this.data) return this.data;
    let d = {};
    try {
      d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {}
    this.data = { vapid: d.vapid ?? null, devices: Array.isArray(d.devices) ? d.devices : [] };
    return this.data;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 }); // holds the signing key
    fs.renameSync(tmp, this.file);
  }

  /** This computer's public key, made the first time it is asked for. */
  publicKey() {
    const d = this.load();
    if (!d.vapid) {
      d.vapid = newVapid();
      this.save();
    }
    return d.vapid.publicKey;
  }

  count() {
    return this.load().devices.length;
  }

  /** The devices, without their keys (the address alone can't send: a push needs this computer's key). */
  list() {
    return this.load().devices.map(({ id, name, endpoint, at, lastOk, lastError }) => ({ id, name, endpoint, service: new URL(endpoint).host, at, lastOk: lastOk ?? null, lastError: lastError ?? null }));
  }

  /** Add a device from the browser's subscription (`PushSubscription.toJSON()`); the same one again is updated. */
  add(sub, { name = null, ua = '' } = {}) {
    const endpoint = String(sub?.endpoint ?? '');
    if (!this.allow.test(endpoint)) throw err(400, "That isn't a browser's push address (Apple, Google, Mozilla or Microsoft)");
    const keys = { p256dh: String(sub?.keys?.p256dh ?? ''), auth: String(sub?.keys?.auth ?? '') };
    encrypt('', keys.p256dh, keys.auth); // throws on keys that can't be used
    const d = this.load();
    const old = d.devices.find((x) => x.endpoint === endpoint);
    if (!old && d.devices.length >= MAX_DEVICES) throw err(409, `At most ${MAX_DEVICES} devices; remove one first`);
    const dev = { id: old?.id ?? crypto.randomBytes(6).toString('hex'), name: String(name || old?.name || deviceName(ua)).slice(0, 60), endpoint, keys, at: old?.at ?? new Date().toISOString() };
    d.devices = [...d.devices.filter((x) => x.endpoint !== endpoint), dev];
    this.save();
    return this.list().find((x) => x.id === dev.id);
  }

  remove(id) {
    const d = this.load();
    const before = d.devices.length;
    d.devices = d.devices.filter((x) => x.id !== id);
    if (d.devices.length === before) throw err(404, 'No such device');
    this.save();
    return { removed: id };
  }

  /** Push one message to one device. A device that unsubscribed (404, 410) is removed. */
  async push(dev, msg, { urgent = false, ttl = 24 * 3600 } = {}) {
    const res = await this.send(dev.endpoint, {
      method: 'POST',
      headers: {
        authorization: vapidAuth(dev.endpoint, this.load().vapid),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(ttl),
        urgency: urgent ? 'high' : 'normal',
      },
      body: encrypt(JSON.stringify(msg), dev.keys.p256dh, dev.keys.auth),
    });
    const d = this.load();
    if (res.status === 404 || res.status === 410) {
      d.devices = d.devices.filter((x) => x.id !== dev.id);
      this.save();
      throw new Error(`${dev.name} no longer takes notifications (removed)`);
    }
    if (!res.ok) {
      const why = `${dev.name}: push service answered HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`.trim();
      Object.assign(d.devices.find((x) => x.id === dev.id) ?? {}, { lastError: why });
      this.save();
      throw new Error(why);
    }
    Object.assign(d.devices.find((x) => x.id === dev.id) ?? {}, { lastOk: new Date().toISOString(), lastError: null });
    this.save();
  }

  /**
   * An alert to every device (or one: `only`): `{ title, body, url, tag }`, `url` a path on this
   * page ("/#<agent>/term") that a tap opens. Rejects with what failed when every device failed.
   */
  async sendAll(msg, { urgent = false, only = null } = {}) {
    if (!this.load().vapid) this.publicKey();
    const devices = this.load().devices.filter((x) => !only || x.id === only);
    if (only && !devices.length) throw err(404, 'No such device');
    const results = await Promise.allSettled(devices.map((dev) => this.push(dev, msg, { urgent })));
    const failed = results.filter((r) => r.status === 'rejected').map((r) => r.reason.message);
    if (failed.length && failed.length === results.length) throw new Error(failed.join('; '));
    return { sent: results.length - failed.length, failed };
  }
}
