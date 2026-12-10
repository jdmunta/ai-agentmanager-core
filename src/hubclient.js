// Calling the hub's API as its admin, from the CLI or from this machine's daemon (a big task's parts
// on other machines, bigtasks.js). The token is $AGENTMGR_HUB_TOKEN, else the one kept with
// `agentmgr secret set AGENTMGR_HUB_TOKEN` (the daemon passes it in), else the hub's own on this
// machine. The address is $AGENTMGR_HUB_URL, else the hub this machine joined, else this machine.
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';

export async function localHubToken() {
  const { hubStateFile } = await import('./hub.js');
  try {
    return JSON.parse(fs.readFileSync(hubStateFile(), 'utf8')).token ?? null;
  } catch {
    return null;
  }
}

/** The hub this machine joined, or null. */
export function joinedHub() {
  try {
    return JSON.parse(fs.readFileSync(path.join(paths.home, 'hub-link.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** The hub's address and token, or a reason there is none. */
export async function hubAccess({ url, token } = {}) {
  const at = (url || process.env.AGENTMGR_HUB_URL || joinedHub()?.url || 'http://127.0.0.1:4720').replace(/\/$/, '');
  const tok = process.env.AGENTMGR_HUB_TOKEN || token || (await localHubToken());
  return { url: at, token: tok || null };
}

/** One call to the hub's API; throws with the hub's own words. */
export async function hubApi({ url, token, timeoutMs } = {}, method, route, body) {
  const a = await hubAccess({ url, token });
  if (!a.token) throw new Error('Set AGENTMGR_HUB_TOKEN to the hub\'s token (shown by "agentmgr hub token" where the hub runs)');
  const res = await fetch(`${a.url}/api${route}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${a.token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
  }).catch((e) => {
    throw new Error(`Cannot reach the hub at ${a.url} (${e.cause?.code ?? e.message}). Start one with "agentmgr hub serve" or pass --url`);
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error(`The hub at ${a.url} did not accept the token`);
  if (!res.ok) throw new Error(data.error || `${method} ${route} failed with HTTP ${res.status}`);
  return data;
}
