// AI Agent Manager as an MCP server: a company's own AI assistant, an IDE, or another team's agents
// can see the agents here, start one, tell one something, add to the backlog, and see what needs
// the person. Two ways in:
//   stdio:  `agentmgr mcp-server`, started by the client as a program on this computer.
//   HTTP:   POST /mcp on the daemon (MCP's streamable HTTP, JSON replies), with a bearer token made
//           by `agentmgr mcp-server --new-token`; off until then.
// Each tool calls the daemon's own API as a caller that is not the person (the x-agentmgr-agent
// header), so every check that keeps a decision with the person still applies: an MCP client can't
// approve a permission prompt, change how far an agent goes alone, add skills, merge or release.
// Policies (plugins.js) apply too, and each tool run is heard as mcp.run.

export const MCP_CALLER = 'mcp-client';
const PROTOCOL = '2025-06-18';

const text = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const brief = (a) => ({
  id: a.id,
  name: a.name,
  project: a.projectInfo?.shortcut ?? a.projectInfo?.name ?? null,
  status: a.status,
  task: String(a.intent ?? '').slice(0, 300),
  needsYou: a.runtime?.attention ?? a.runtime?.waiting?.question ?? null,
  busy: Boolean(a.runtime?.busy),
  branch: a.branch ?? null,
  pullRequests: Object.values(a.prs ?? {}).map((p) => ({ url: p.url, state: p.state, checks: p.checks?.state ?? null })),
  summary: a.brief?.summary ? String(a.brief.summary).slice(0, 600) : null,
});

/**
 * The tools. `call(method, route, body)` is the daemon's API; each tool's `run(args, call)` returns
 * what the client is told.
 */
export const TOOLS = [
  {
    name: 'list_projects',
    description: 'The projects AI Agent Manager knows: each one\'s shortcut (to start agents in it), name, and repository or folder.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: async (_, call) => (await call('GET', '/projects')).map((p) => ({ shortcut: p.shortcut ?? null, name: p.name ?? p.key, repo: p.repo ?? null, dir: p.dir ?? null })),
  },
  {
    name: 'list_agents',
    description: 'The coding agents here: what each is doing, whether it needs the person, and its pull requests. Filter by project shortcut or status.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: 'A project shortcut' }, status: { type: 'string', description: 'running, done, error, …' } } },
    annotations: { readOnlyHint: true },
    run: async (a, call) =>
      (await call('GET', '/agents'))
        .filter((x) => x.kind !== 'assistant')
        .map(brief)
        .filter((x) => (!a.project || x.project === a.project) && (!a.status || x.status === a.status)),
  },
  {
    name: 'get_agent',
    description: 'One agent in full: its task, status, what it is waiting on, its branch and pull requests, and its brief (results, checks, what is left).',
    inputSchema: { type: 'object', properties: { agent: { type: 'string', description: "The agent's id or name" } }, required: ['agent'] },
    annotations: { readOnlyHint: true },
    run: async (a, call) => {
      const x = await call('GET', `/agents/${encodeURIComponent(a.agent)}`);
      return { ...brief(x), brief: x.brief ?? null };
    },
  },
  {
    name: 'needs_attention',
    description: 'What is waiting on the person: questions, prompts, plans and results to review. Read only: answering is for the person, in AI Agent Manager.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: async (_, call) => {
      const items = await call('GET', '/inbox');
      return (Array.isArray(items) ? items : (items.items ?? [])).slice(0, 50).map((i) => ({ kind: i.kind, agent: i.agentName ?? null, agentId: i.agentId ?? null, project: i.project ?? null, what: String(i.title ?? i.kind).slice(0, 400), at: i.at ?? null }));
    },
  },
  {
    name: 'start_agent',
    description: 'Start a coding agent on a task in a project. It works in its own branch and worktree and asks the person before anything risky, by the permission settings the person chose.',
    inputSchema: { type: 'object', properties: { task: { type: 'string', description: 'What to do, as you would tell a developer' }, project: { type: 'string', description: 'A project shortcut (list_projects)' }, name: { type: 'string', description: 'A short name (optional)' } }, required: ['task', 'project'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (a, call) => {
      const [x] = await call('POST', '/agents', { intent: String(a.task), project: String(a.project), name: a.name ? String(a.name) : undefined });
      return { started: brief(x) };
    },
  },
  {
    name: 'tell_agent',
    description: "Send a message to an agent, as if typed in its session: more detail, a correction, an answer to what it asked. Doesn't answer permission prompts.",
    inputSchema: { type: 'object', properties: { agent: { type: 'string', description: "The agent's id or name" }, message: { type: 'string' } }, required: ['agent', 'message'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (a, call) => (await call('POST', `/agents/${encodeURIComponent(a.agent)}/tell`, { text: String(a.message) }), 'Sent.'),
  },
  {
    name: 'add_to_backlog',
    description: 'Add a task to the backlog, for an agent to pick up when there is room (by priority).',
    inputSchema: { type: 'object', properties: { task: { type: 'string' }, project: { type: 'string', description: 'A project shortcut' }, priority: { type: 'integer', minimum: 0, maximum: 3, description: '0 urgent … 3 low; 2 by default' } }, required: ['task', 'project'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (a, call) => {
      const [it] = await call('POST', '/backlog', { item: String(a.task), project: String(a.project), priority: a.priority ?? undefined });
      return { added: { id: it.id, title: it.title, priority: it.priority, status: it.status } };
    },
  },
];

const fail = (code, message) => Object.assign(new Error(message), { code });

/** The JSON-RPC methods of an MCP server over `call`; `heard(tool, args, ok)` for mcp.run. */
export function mcpHandler({ call, version = '0', heard = () => {} }) {
  return async (method, p = {}) => {
    if (method === 'initialize') return { protocolVersion: p.protocolVersion ?? PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'ai-agentmanager', title: 'AI Agent Manager', version }, instructions: 'Coding agents managed by AI Agent Manager. list_projects and list_agents first; start_agent needs a project shortcut. Decisions (permission prompts, merges, releases) stay with the person.' };
    if (method === 'ping' || method.startsWith('notifications/')) return {};
    if (method === 'tools/list') return { tools: TOOLS.map(({ run, ...t }) => t) };
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === p.name);
      if (!tool) throw fail(-32602, `Unknown tool ${p.name}`);
      const args = p.arguments ?? {};
      for (const k of tool.inputSchema.required ?? []) if (args[k] == null || String(args[k]).trim() === '') return { ...text(`${k} is required`), isError: true };
      try {
        const r = text(await tool.run(args, call));
        heard(tool.name, args, true);
        return r;
      } catch (e) {
        heard(tool.name, args, false);
        return { ...text(e.message || String(e)), isError: true };
      }
    }
    throw fail(-32601, `Method not found: ${method}`);
  };
}

/** One JSON-RPC message (or a batch) answered: the reply, or null for notifications. */
export async function answer(handle, msg) {
  if (Array.isArray(msg)) {
    const out = (await Promise.all(msg.map((m) => answer(handle, m)))).filter(Boolean);
    return out.length ? out : null;
  }
  if (!msg || typeof msg !== 'object' || !msg.method) return msg?.id != null ? { jsonrpc: '2.0', id: msg.id, error: { code: -32600, message: 'Invalid request' } } : null;
  try {
    const result = await handle(msg.method, msg.params ?? {});
    return msg.id == null ? null : { jsonrpc: '2.0', id: msg.id, result: result ?? {} };
  } catch (e) {
    return msg.id == null ? null : { jsonrpc: '2.0', id: msg.id, error: { code: e.code ?? -32603, message: e.message } };
  }
}

/** The daemon's API, as a caller that is not the person. */
export function apiCaller(base, fetchImpl = fetch) {
  return async (method, route, body) => {
    const res = await fetchImpl(`${base}/api${route}`, { method, headers: { 'content-type': 'application/json', 'x-agentmgr': '1', 'x-agentmgr-agent': MCP_CALLER }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  };
}

/** Newline-delimited JSON-RPC on stdin and stdout: nothing else goes to stdout. */
export function serveStdio(handle, { input = process.stdin, output = process.stdout } = {}) {
  let buf = '';
  input.setEncoding?.('utf8');
  input.on('data', async (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
        continue;
      }
      const reply = await answer(handle, msg);
      if (reply) output.write(JSON.stringify(reply) + '\n');
    }
  });
}
