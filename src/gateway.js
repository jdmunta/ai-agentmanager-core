// A company's model gateway: every model call goes through it, not a personal plan. Enterprises
// route model traffic through their own gateway (LiteLLM, an internal proxy, Amazon Bedrock, Google
// Vertex AI, Azure) for logging, cost and data rules. Set once in config.json ("modelGateway"), it is
// put in the daemon's own environment, so everything the daemon starts inherits it: agents, the
// app's own one-shot calls (reviews, readiness, skill drafts), MCP sessions, terminals.
//   claude: Claude Code's variables. provider "anthropic" (a gateway that speaks Anthropic's API,
//           by ANTHROPIC_BASE_URL), "bedrock" or "vertex" (optionally through a gateway's address).
//   codex:  OPENAI_BASE_URL and OPENAI_API_KEY for the Codex CLI.
// Keys are never written in config.json: each names a secret in the vault (agentmgr secret set).
// Header values may be "secret:<NAME>" too. Every value read from the vault is masked in logs.
import { rememberSecret } from './redact.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const PROVIDERS = ['anthropic', 'bedrock', 'vertex'];
const HEADER = /^[A-Za-z0-9-]{1,64}$/;
const SECRET = /^[A-Z_][A-Z0-9_]{0,63}$/;
const MODEL_KEYS = { opus: 'ANTHROPIC_DEFAULT_OPUS_MODEL', sonnet: 'ANTHROPIC_DEFAULT_SONNET_MODEL', haiku: 'ANTHROPIC_DEFAULT_HAIKU_MODEL' };

/** Every variable a gateway may set: cleared when it is turned off or changed. */
export const GATEWAY_VARS = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_CUSTOM_HEADERS',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'ANTHROPIC_BEDROCK_BASE_URL',
  'ANTHROPIC_VERTEX_BASE_URL',
  'AWS_REGION',
  'AWS_PROFILE',
  'CLOUD_ML_REGION',
  'ANTHROPIC_VERTEX_PROJECT_ID',
  ...Object.values(MODEL_KEYS),
  'OPENAI_BASE_URL',
  'OPENAI_API_KEY',
];

/** An address a gateway may have: https, or http on this computer. */
export function gatewayUrl(u) {
  let url;
  try {
    url = new URL(String(u ?? '').trim());
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password) return null; // a key goes in the vault, not the address
  return url.href.replace(/\/$/, '');
}

/** The setting, checked: { enabled, claude, codex }. Throws a 400 on what can't be used. */
export function gatewaySettings(raw = {}) {
  const g = raw ?? {};
  const out = { enabled: g.enabled !== false && Boolean(g.claude || g.codex), claude: null, codex: null };
  if (g.claude) {
    const c = g.claude;
    const provider = c.provider ?? 'anthropic';
    if (!PROVIDERS.includes(provider)) throw err(400, `provider is one of ${PROVIDERS.join(', ')}`);
    const baseUrl = c.baseUrl ? gatewayUrl(c.baseUrl) : null;
    if (c.baseUrl && !baseUrl) throw err(400, 'The gateway address must be https (or http on this computer), with no name or key in it');
    if (provider === 'anthropic' && !baseUrl) throw err(400, 'An Anthropic-API gateway needs its address (baseUrl)');
    if (c.keySecret && !SECRET.test(c.keySecret)) throw err(400, 'keySecret names a secret in the vault, like ACME_LLM_KEY');
    const headers = {};
    for (const [k, v] of Object.entries(c.headers ?? {})) {
      if (!HEADER.test(k)) throw err(400, `Not a header name: ${k}`);
      const val = String(v ?? '');
      if (/[\r\n]/.test(val)) throw err(400, `A header value is one line: ${k}`);
      if (val.startsWith('secret:') && !SECRET.test(val.slice(7))) throw err(400, `${k}: secret:<NAME> names a secret in the vault`);
      headers[k] = val;
    }
    const models = {};
    for (const [k, v] of Object.entries(c.models ?? {})) {
      if (!MODEL_KEYS[k]) throw err(400, `models are named ${Object.keys(MODEL_KEYS).join(', ')}`);
      if (String(v).trim()) models[k] = String(v).trim();
    }
    out.claude = {
      provider,
      baseUrl,
      keySecret: c.keySecret || null,
      auth: c.auth === 'x-api-key' ? 'x-api-key' : 'bearer',
      headers,
      region: c.region ? String(c.region).trim() : null,
      project: c.project ? String(c.project).trim() : null,
      profile: c.profile ? String(c.profile).trim() : null,
      models,
    };
    if (provider === 'bedrock' && !out.claude.region) throw err(400, 'Bedrock needs its region');
    if (provider === 'vertex' && (!out.claude.region || !out.claude.project)) throw err(400, 'Vertex AI needs its region and project');
  }
  if (g.codex) {
    const baseUrl = gatewayUrl(g.codex.baseUrl);
    if (!baseUrl) throw err(400, "The Codex gateway's address must be https (or http on this computer)");
    if (g.codex.keySecret && !SECRET.test(g.codex.keySecret)) throw err(400, 'keySecret names a secret in the vault, like ACME_LLM_KEY');
    out.codex = { baseUrl, keySecret: g.codex.keySecret || null };
  }
  return out;
}

/**
 * The variables for a setting: { env, missing } where `missing` names the vault secrets that are not
 * there. `secret(name)` reads the vault.
 */
export function gatewayEnv(s, secret = () => null) {
  const env = {};
  const missing = [];
  if (!s?.enabled) return { env, missing };
  const read = (name) => {
    const v = secret(name);
    if (v == null || v === '') {
      missing.push(name);
      return null;
    }
    rememberSecret(v);
    return String(v);
  };
  const c = s.claude;
  if (c) {
    if (c.provider === 'anthropic') env.ANTHROPIC_BASE_URL = c.baseUrl;
    if (c.provider === 'bedrock') {
      env.CLAUDE_CODE_USE_BEDROCK = '1';
      env.AWS_REGION = c.region;
      if (c.profile) env.AWS_PROFILE = c.profile;
      if (c.baseUrl) env.ANTHROPIC_BEDROCK_BASE_URL = c.baseUrl;
    }
    if (c.provider === 'vertex') {
      env.CLAUDE_CODE_USE_VERTEX = '1';
      env.CLOUD_ML_REGION = c.region;
      env.ANTHROPIC_VERTEX_PROJECT_ID = c.project;
      if (c.baseUrl) env.ANTHROPIC_VERTEX_BASE_URL = c.baseUrl;
    }
    if (c.keySecret) {
      const key = read(c.keySecret);
      if (key) env[c.auth === 'x-api-key' ? 'ANTHROPIC_API_KEY' : 'ANTHROPIC_AUTH_TOKEN'] = key;
    }
    const lines = Object.entries(c.headers).map(([k, v]) => {
      const val = v.startsWith('secret:') ? read(v.slice(7)) : v;
      return val == null ? null : `${k}: ${val}`;
    });
    if (lines.filter(Boolean).length) env.ANTHROPIC_CUSTOM_HEADERS = lines.filter(Boolean).join('\n');
    for (const [k, v] of Object.entries(c.models)) env[MODEL_KEYS[k]] = v;
  }
  if (s.codex) {
    env.OPENAI_BASE_URL = s.codex.baseUrl;
    if (s.codex.keySecret) {
      const key = read(s.codex.keySecret);
      if (key) env.OPENAI_API_KEY = key;
    }
  }
  return { env, missing };
}

// What was set the last time, so a change or turning it off takes back what is no longer wanted.
let applied = {};

/**
 * Put the gateway in `target` (the daemon's environment): set what it wants, take back what an
 * earlier setting set. What was there before any gateway (the person's own shell) is restored.
 */
export function applyGateway(s, secret, target = process.env) {
  const { env, missing } = gatewayEnv(s, secret);
  for (const [k, before] of Object.entries(applied)) {
    if (k in env) continue;
    if (before === undefined) delete target[k];
    else target[k] = before;
  }
  const next = {};
  for (const [k, v] of Object.entries(env)) {
    next[k] = k in applied ? applied[k] : target[k];
    target[k] = v;
  }
  applied = next;
  return { vars: Object.keys(env), missing };
}

/** The setting as shown: no key, only whether each secret is there. */
export function gatewayView(s, secret = () => null) {
  const has = (name) => Boolean(name && secret(name));
  if (!s?.enabled) return { enabled: false, claude: null, codex: null, vars: [] };
  const { env, missing } = gatewayEnv(s, secret);
  return {
    enabled: true,
    claude: s.claude && { ...s.claude, keyThere: s.claude.keySecret ? has(s.claude.keySecret) : null },
    codex: s.codex && { ...s.codex, keyThere: s.codex.keySecret ? has(s.codex.keySecret) : null },
    vars: Object.keys(env),
    missing,
  };
}
