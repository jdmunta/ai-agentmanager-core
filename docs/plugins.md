# Plugins

A plugin extends AI Agent Manager from a separate package, without changing its code: add policies that can refuse actions, listen to what happens (for an audit trail), serve extra API routes, add an agent engine, or (on the hub) add a sign-in method.

## Loading

**Daemon:** list modules in `~/.agentmanager/config.json`, or in `$AGENTMGR_PLUGINS` (comma separated):

```json
{ "plugins": ["@acme/agentmanager-policy", "./plugins/audit.js"] }
```

Package names are resolved from AI Agent Manager's install; paths are relative to `~/.agentmanager` (`~` works too).

**Hub:** `AGENTMGR_HUB_PLUGINS=@acme/agentmanager-sso,./plugins/hub-audit.js` (paths relative to the hub's state folder).

If a listed plugin fails to load, the daemon or hub doesn't start. A policy that is silently missing is worse than no start.

## Writing one

```js
// audit-and-policy.js
export const name = 'acme'; // routes are served under /api/ext/acme

export default function register(api) {
  // Refuse an action by returning { allow: false, reason }. Anything else allows it.
  api.policy((action, details) => {
    if (action === 'agent.create' && details.input.permissionMode === 'bypassPermissions') {
      return { allow: false, reason: 'bypassPermissions is not allowed on company machines' };
    }
    if (action === 'agent.create' && details.input.repo && !details.input.repo.includes('github.com/acme/')) {
      return { allow: false, reason: 'Only acme repositories' };
    }
  });

  // Hear what happened. Listeners never block or break the action.
  api.on((event, payload) => fs.appendFileSync('/var/log/agentmanager-audit.jsonl', JSON.stringify({ event, ...payload }) + '\n'));

  // Extra endpoints, behind the same sign-in and request checks as the rest of the API.
  api.routes((router) => router.get('/status', (req, res) => res.json({ ok: true })));
}
```

The API object also has `api.name`, `api.config` (the daemon's config) and `api.log(message)`.

Policies are synchronous so every code path can call them. Keep them fast; do slow lookups ahead of time (on load or on a timer) and check against the result.

## Daemon actions (policies)

| Action | When | `details` |
| --- | --- | --- |
| `agent.create` | Before an agent is created (UI, CLI, backlog, races, hub, imports) | `input`: kind, intent, name, repo, dir, worktree, base, permissionMode, model, project, priority, engine, imported |
| `agent.start` | Before an agent's engine is launched or resumed (including after a restart) | `agent`, `fresh` |
| `agent.message` | Before a message is typed into an agent (`tell`, inbox replies) | `agent`, `text`, `source` |
| `agent.remove` | Before an agent is deleted | `agent`, `deleteWorkspace` |
| `mcp.run` | Before an MCP tool runs in a folder's MCP session (the MCP panel's **Run**, `agentmgr mcp run`); running it in an agent's session goes through `agent.message` | `agent` (or null for the home folder), `dir`, `tool`, `input`, `where` (`direct`: called with the JSON arguments in `input`; `workspace`: through a one-off Claude Code call) |
| `agent.commit` | Before Commit in the review screen commits an agent's worktree | `agent`, `message` |
| `agent.pr` | Before the review screen pushes an agent's branch and opens a pull request | `agent`, `title`, `draft` |
| `agent.merge` | Before Merge (or auto-merge) in the Land tab merges an agent's pull request | `agent`, `url`, `method`, `auto` |
| `terminal.open` | Before a live terminal is attached (browser, CLI `attach`, hub) | `agent`, `kind` (`claude` or `shell:N`); for **Open Terminal** (a shell on the machine, not tied to an agent) `agent` is null and `kind` is `machine` |
| `agent.files` | Before the studio changes a file in an agent's folder | `agent`, `op` (`write`, `create`, `rename` or `delete`), `path`, and `to` for a rename |
| `hub.action` | Before an action the hub asked for, after this machine's own `hub.allow` check | `action`, `agent` |
| `skill.add` | Before a skill an agent proposed is added (inbox, `agentmgr skills accept`) | `id`, `folder`, `replace`, `from` (the agent), `place`, `project`, `via` (`direct` or `pr`) |
| `skill.install` | Before skills are installed from a repository | `repo`, `names`, `place`, `project`, `via` |
| `skill.update` | Before a skill is replaced with its repository's current version | `id`, `repo`, `place`, `project`, `via` |
| `skill.remove` | Before a skill is removed | `id`, `place`, `project`, `via` |
| `skill.fix` | Before renamed paths are fixed in a skill | `id`, `fixed` (`[{ ref, to }]`), `place`, `project`, `via` |

`agent` is a summary: id, name, kind, engine, intent, repo, workdir, branch, permissionMode, model, project, status.

## Daemon events (listeners)

`agent.created`, `agent.starting`, `agent.stopping`, `agent.message`, `agent.removed`, `agent.commit` (with `sha`), `agent.pr` (with `url`), `agent.merge`, `hub.action`, `mcp.run`, each with the same `agent` summary and an `at` timestamp.

`agent.attention` (with `kind`: `needsInput`, `question`, `blocked`, `stuck`, `conflict`, `review`, `error`, `waiting`, … and `what`) when an agent needs the person, whether or not Slack alerts are on. `mcp.call` (with `tool`, `ok` and the argument names) for each tool called on AI Agent Manager's own MCP server over HTTP. The same events go to [outgoing webhooks](../README.md#outgoing-webhooks).

Skills: `skill.added`, `skill.replaced`, `skill.installed`, `skill.updated`, `skill.removed`, `skill.fixed`, `skill.drift.dismissed` and `skill.proposal.dismissed`. Each is the entry written to the skills history: `action`, `id` (or `ids`), `place`, `via` (`direct` or `pr`), `pr` (the pull request's address), `from` (the agent that proposed it), `by` (`{ person, from }`: the person's git name and email, and the device), and `at`. The same history is at `GET /api/skills/history` and `agentmgr skills history`.

An organization that wants a skill policy people can't change for themselves enforces it with a plugin. For example, only skills from its own repositories, and no changes to people's own skills:

```js
export default function register(api) {
  api.policy((action, d) => {
    if (action === 'skill.install' && !String(d.repo).startsWith('https://github.com/acme/')) return { allow: false, reason: 'Skills come from github.com/acme only' };
    if (action.startsWith('skill.') && d.place === 'personal') return { allow: false, reason: 'Skills are kept in projects, under review' };
  });
  api.on((event, e) => event.startsWith('skill.') && sendToAuditLog(e));
}
```

## Engines

`api.engine(def)` adds an agent engine; `def` has the same shape as the built-in adapters in `src/engines/` (see [engines.md](engines.md)). Built-in engines can't be replaced.

## Hub

| Hook | Use |
| --- | --- |
| `api.authenticate((req) => identity \| null)` | A sign-in method next to the access token and Google, for example SSO through a proxy that sets a verified header, or your own API keys. The identity (`{ user, email?, roles? }`) is `req.user` in routes and `details.user` in policies. Browser writes still need the `x-agentmgr` header. |
| `api.signIn((router, kit) => …, { label })` | A browser sign-in such as SSO with OIDC or SAML. Its routes are served **without** sign-in at `/api/auth/ext/<name>`, and the login page shows a button labelled `label` that opens its `GET /`. In the callback, `kit.signIn(req, res, { email, name?, roles? })` starts the hub's own 30-day session for that person, and `kit.back(res, error?)` returns to the hub page, showing the error if there is one. `kit.hubUrl(req)` gives the hub's public address (for the redirect URI). `kit.audit(line)` writes to the hub's audit log. `kit.allowed(req)` and `kit.failed(req)` use the hub's sign-in rate limit. |
| `api.policy` with `hub.request` | Before every signed-in API request: `{ method, path, auth, user }`. `auth` is `bearer` (admin token), `session` (a browser signed in with the token, Google or a plugin's `signIn`) or `plugin` (`authenticate`). For a session signed in with Google or a plugin's `signIn`, `user` is `{ user, email, name, roles, via }`; with the access token, it's null. |
| `api.policy` with `hub.terminal` | Before a browser terminal to a machine opens: `{ runner, user }`, with `user` as for `hub.request`. |
| `api.on` | `hub.request` for every signed-in write. |
| `api.machineRules((machine) => ({ rules, version }) \| null)` | Policies for the machines on this hub, called with `{ id, name }` when one connects. Each machine keeps and checks them itself. `rules`: `{ watch, repos, onlyRepos, modes, engines, models }`, every part optional (`src/orgrules.js` has the shape; `cleanRules` checks one). Returns `{ push(), machines() }`: `push()` sends them again after a change, `machines()` lists each machine with what it reports in `rules` (`version`, `outside`, `refused`, `unsupported`; null from a version that doesn't know policies). One plugin can set them. |
| `api.page({ label, url, show })` | A page of the plugin linked in the hub's top bar, at `/api/ext/<name>/<url>`. `show({ auth, user })` says who sees the link; the route itself still needs its own check (a `hub.request` policy). |
| `api.routes` | Served under `/api/ext/<name>` after sign-in and policies. |

## What plugins can't do

Plugins add checks and features; they can't loosen the built-in ones. A machine's own `hub.allow`, the local-only routes, the request checks in `server.js`, and remote access sign-in all apply first.
