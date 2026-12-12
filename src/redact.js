// Redaction: secrets kept out of the daemon's log. What it writes (its own `[agentmgr]` lines, a
// failed git or gh call's stderr, an API error's stack) can carry a token: in a remote URL, an
// Authorization header, a query string, a JSON body, or as one of the vault's values. Everything
// the daemon prints goes through redact() (installLogRedaction, from startServer), so a token
// is replaced where it stands and the line around it is kept for debugging.
import { SECRETS } from './secrets.js';

const MASK = '[redacted]';
// Values known to be secret (the vault's, as they are set or read): masked wherever they appear.
const known = new Set();
const MIN_KNOWN = 8; // shorter values would mask ordinary words

/** A value the daemon knows is secret: masked from then on, wherever it is printed. */
export function rememberSecret(value) {
  const v = String(value ?? '');
  if (v.length >= MIN_KNOWN && !v.includes('\n')) known.add(v);
  else for (const line of v.split('\n')) if (line.trim().length >= MIN_KNOWN) known.add(line.trim());
}

export const forgetSecrets = () => known.clear();

const RULES = [
  // Credentials in a URL: https://user:token@host, https://token@github.com
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:'"]+(?::[^\s/@'"]*)?@/gi, `$1${MASK}@`],
  // Authorization headers and their like: "Bearer abc…", "token abc…", "Basic abc…"
  [/\b(Bearer|Basic|token)(\s+)[A-Za-z0-9._~+/=-]{12,}/gi, `$1$2${MASK}`],
  // Query parameters and key=value pairs that name a secret.
  [/([?&;\s]|^)((?:[A-Za-z_]*(?:token|secret|password|passwd|apikey|api_key|access_key|private_key|signature|credential)s?|sig|pwd)=)[^&\s"']+/gim, `$1$2${MASK}`],
  // JSON fields that name a secret: "token": "…", "client_secret":"…"
  [/("[A-Za-z_]*(?:token|secret|password|passwd|apikey|api_key|authorization|credential)[A-Za-z_]*"\s*:\s*")(?:[^"\\]|\\.)+(")/gi, `$1${MASK}$2`],
  // An npm token.
  [/\bnpm_[A-Za-z0-9]{36}\b/g, MASK],
];

// The kinds of key the quality bar looks for (secrets.js), to replace every one in a line.
const KINDS = SECRETS.map(([, re]) => new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`));

/** The text with every secret in it masked. */
export function redact(text) {
  let s = String(text ?? '');
  if (!s) return s;
  for (const v of known) if (s.includes(v)) s = s.split(v).join(MASK);
  for (const re of KINDS) s = s.replace(re, MASK);
  for (const [re, to] of RULES) s = s.replace(re, to);
  return s;
}

/** A console argument made safe: strings and errors redacted, other values as they print. */
function safe(arg) {
  if (typeof arg === 'string') return redact(arg);
  if (arg instanceof Error) return redact(arg.stack || `${arg.name}: ${arg.message}`);
  return arg;
}

const installed = new WeakSet();
/** Every console.log, info, warn and error of this process redacted from now on. */
export function installLogRedaction(con = console) {
  if (installed.has(con)) return;
  installed.add(con);
  for (const k of ['log', 'info', 'warn', 'error']) {
    const orig = con[k].bind(con);
    con[k] = (...args) => orig(...args.map(safe));
  }
}

/**
 * The log line for an API call that failed with the app's own error (a 5xx): where, for whom, and
 * the stack. The path without its query, which can hold a token; redacted when it is printed.
 */
export function failureLine(req, err, status) {
  const agent = req.headers?.['x-agentmgr-agent'];
  return `[agentmgr] ${req.method} ${req.baseUrl ?? ''}${req.path} failed (${status})${agent ? ` for agent ${String(agent).slice(0, 40)}` : ''}: ${err?.stack || err?.message || err}`;
}
