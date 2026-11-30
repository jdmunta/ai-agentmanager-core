// Network limits per project: the hosts its agents' shell commands may reach. Claude Code agents
// run their commands in Claude Code's own sandbox (sandbox.network.allowedDomains, macOS and
// Linux), with this computer's Agent Manager and the agent's own lane of ports always reachable
// (its `agentmgr` commands and its dev server). A host not on the list asks the person (in the
// inbox, like any permission prompt), or with "strict" is refused. Other engines aren't limited.

const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/i;
const err = (status, message) => Object.assign(new Error(message), { status });

/** { allow: [hosts], strict } from the API or the CLI; null (no limits) when the list is empty. */
export function cleanNetwork(v) {
  if (v === null || v === false || v === 'off') return null;
  const allow = [...new Set((Array.isArray(v?.allow) ? v.allow : String(v?.allow ?? '').split(/[\s,]+/)).map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean))];
  const bad = allow.find((h) => !HOST.test(h));
  if (bad) throw err(400, `Not a host: ${bad} (like github.com, *.npmjs.org or api.example.com:8443)`);
  if (allow.length > 100) throw err(400, 'At most 100 hosts');
  return allow.length ? { allow, strict: Boolean(v?.strict) } : null;
}

/** Claude Code's sandbox settings for a project's limits, or null when it has none. */
export function sandboxFor(network, { port, lane = null } = {}) {
  if (!network?.allow?.length) return null;
  const own = [port && `127.0.0.1:${port}`, port && `localhost:${port}`];
  const lanePorts = lane ? Array.from({ length: lane.last - lane.first + 1 }, (_, i) => lane.first + i).flatMap((p) => [`localhost:${p}`, `127.0.0.1:${p}`]) : [];
  return { enabled: true, network: { allowedDomains: [...new Set([...network.allow, ...own.filter(Boolean), ...lanePorts])], allowLocalBinding: true, ...(network.strict ? { strictAllowlist: true } : {}) } };
}
