import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command, Option } from 'commander';
import WebSocket from 'ws';
import { HOST, PORT, expandHome, loadConfig, paths } from './config.js';
import { api, BASE, closingNote, ensureDaemon, health, isRunning, waitOrEnd } from './client.js';
import { about, latestRelease } from './about.js';
import { issuesMarkdown } from './issues.js';
import { designsMarkdown } from './designs.js';
import { VERDICT_LABEL } from './reviews.js';

const tty = process.stdout.isTTY;
const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const dim = c('2');
const bold = c('1');
const green = c('32');
const yellow = c('33');
const red = c('31');
const cyan = c('36');

const STATUS_COLOR = { running: green, preparing: yellow, stopped: dim, exited: yellow, error: red };

function statusLabel(a) {
  const color = STATUS_COLOR[a.status] ?? ((s) => s);
  if (a.runtime?.planning) {
    if (a.runtime.attention) return red('needs input');
    return cyan(a.workdir && a.status !== 'preparing' ? 'planning (repo ready)' : 'planning');
  }
  if (a.status === 'preparing' && a.progress) {
    const p = a.progress;
    return color(p.step ? `${p.phase.toLowerCase()} ${p.percent}%` : p.phase.toLowerCase());
  }
  if (a.status === 'running') {
    if (a.runtime?.attention) return red('needs input');
    return color(a.runtime?.busy ? 'working' : 'waiting');
  }
  return color(a.status);
}

function fmtTokens(n) {
  if (!n) return '';
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)}M`;
}

function truncate(s, n) {
  s = String(s ?? '').replace(/\s+/g, ' ');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function table(rows, headers) {
  const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => strip(r[i]).length)));
  const line = (cells) => cells.map((cell, i) => String(cell) + ' '.repeat(widths[i] - strip(cell).length)).join('  ');
  console.log(bold(line(headers)));
  for (const r of rows) console.log(line(r));
}

async function daemon() {
  await ensureDaemon();
}

/** A memo or a docs review as a PDF file, or as a Google Doc (waits for its link). */
async function shareDoc(kind, id, { pdf, google }) {
  const at = `/doc-share/${kind}/${encodeURIComponent(id)}`;
  if (pdf) {
    const res = await fetch(`${BASE}/api${at}/pdf`, { headers: { 'x-agentmgr': '1' } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    const why = res.headers.get('x-agentmgr-no-pdf');
    if (why) throw new Error(`The PDF could not be made: ${decodeURIComponent(why)}`);
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `${kind}.pdf`;
    const file = path.resolve(pdf === true ? name : pdf);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    console.log(`${green('✓')} Saved ${file}`);
  }
  if (google) {
    let v = await api('POST', `${at}/google`);
    console.log(dim('Making the Google Doc, a minute or two…'));
    while (v.busy) {
      await new Promise((r) => setTimeout(r, 1000));
      v = await api('GET', at);
    }
    if (v.error) throw new Error(`No Google Doc: ${v.error}`);
    console.log(`${green('✓')} ${v.url}\n${dim('Private to you until you press Share in Google Docs.')}`);
  }
}

async function resolveAgent(ref) {
  return api('GET', `/agents/${encodeURIComponent(ref)}`);
}

function printAgent(a) {
  const kv = (k, v) => v != null && v !== '' && console.log(`  ${dim(k.padEnd(12))} ${v}`);
  console.log(`${a.priority <= 1 ? red(bold(`P${a.priority} `)) : dim(`P${a.priority} `)}${bold(a.name)} ${dim(`(${a.id})`)}  ${statusLabel(a)}`);
  kv('intent', a.intent);
  kv('session', cyan(a.sessionId));
  kv('folder', a.workdir);
  kv('repo', a.repo);
  if (a.git) kv('branch', `${a.git.branch}${a.git.dirtyFiles ? yellow(` (+${a.git.dirtyFiles} changed)`) : ''}`);
  if (a.git?.head) kv('head', `${a.git.head.sha} ${a.git.head.subject}`);
  kv('branched from', a.baseRef);
  kv('worktree of', a.worktree ? a.sourceDir : null);
  kv('permissions', a.permissionMode !== 'default' ? a.permissionMode : null);
  kv('error', a.error && red(a.error));
  if (a.status === 'preparing' && a.progress) {
    const p = a.progress;
    kv('setup', [p.phase, p.step && `${p.step} ${p.percent}%`, p.size, p.rate].filter(Boolean).join(' · '));
  }
  if (a.status === 'error' && !a.workdir) kv('retry', `agentmgr start ${a.id}`);
  kv('attention', a.runtime.attention && red(`${a.runtime.attention}: run "agentmgr attach ${a.id}" to answer`));
  const u = a.usage;
  if (u?.total) {
    const io = u.io ?? u.input + u.output;
    kv('tokens', `${io.toLocaleString()} I/O (${u.input.toLocaleString()} in, ${u.output.toLocaleString()} out)`);
    kv('', dim(`cache: ${u.cacheRead.toLocaleString()} read, ${u.cacheCreation.toLocaleString()} write; ${u.total.toLocaleString()} total incl. cache, ${u.requests} requests`));
  }
  kv('cost', a.costUsd ? `$${a.costUsd.toFixed(2)} ${dim('(reported by Claude Code)')}` : null);
  if (a.results) {
    const r = a.results;
    const icon = { done: green('✔ done'), partial: yellow('◐ partial'), blocked: red('⛔ blocked'), 'in progress': cyan('↻ in progress') };
    console.log(`  ${dim('Results')}    ${icon[r.outcome] ?? r.outcome}`);
    for (const d of r.delivered) console.log(`    ${green('•')} ${d.text}`);
    for (const b of r.blockers) console.log(`    ${red('⛔')} ${b.text}`);
  }
  if (a.brief) {
    const b = a.brief;
    const icon = { passed: green('✓'), failed: red('✗'), running: yellow('◔'), pending: dim('○') };
    console.log(`  ${dim('Brief')} ${dim(`(updated ${b.updatedAt}; full text: agentmgr brief ${a.id})`)}`);
    if (b.problem) console.log(`    ${bold('Problem')}   ${truncate(b.problem, 200)}`);
    if (b.solution) console.log(`    ${bold('Solution')}  ${truncate(b.solution, 200)}`);
    if (b.diagram) console.log(`    ${bold('Diagram')}   ${dim(`mermaid, ${b.diagram.split('\n').length} lines (rendered in the UI)`)}`);
    for (const r of b.references ?? []) {
      console.log(`    ${r.key ? cyan(r.label) : r.label}: ${r.url ?? ''}${r.highlight ? ` ${dim(`— ${r.highlight}`)}` : ''}`);
    }
    for (const c of b.checks) console.log(`    ${icon[c.state]} ${c.text}`);
  }
  if (a.prs.length) {
    console.log(`  ${dim('PRs')}`);
    for (const p of a.prs) {
      console.log(`    ${p.state ? `[${p.state.toLowerCase()}] ` : ''}${p.url}${p.title ? ` ${dim(p.title)}` : ''} ${dim(`(${p.source})`)}`);
    }
  }
  if (a.bugs.length) {
    console.log(`  ${dim('Bugs')}`);
    for (const b of a.bugs) console.log(`    ${b.key}${b.url && b.url !== b.key ? ` ${dim(b.url)}` : ''} ${dim(`(${b.source})`)}`);
  }
  console.log(`  ${dim('Sessions')}`);
  for (const s of a.sessions) {
    const cur = s.id === a.sessionId ? green('*') : ' ';
    console.log(`   ${cur} ${s.id}  ${dim(s.title ?? '')} ${dim(s.lastActivity ? `last active ${s.lastActivity}` : '')}`);
  }
}

/** Interactive attach: pipes this terminal to the agent's PTY (or its shell). Ctrl-] detaches. */
async function attach(ref, { resume = true, kind = 'claude' } = {}) {
  let agent = await resolveAgent(ref);
  const shell = kind.startsWith('shell');
  if (!shell && !agent.runtime.running && resume) {
    process.stderr.write(dim(`Resuming ${agent.name} (session ${agent.sessionId})…\n`));
    agent = await api('POST', `/agents/${agent.id}/start`, {});
  }
  if (!process.stdin.isTTY) throw new Error('attach needs an interactive terminal');

  const ws = new WebSocket(`ws://${HOST}:${PORT}/ws/term/${agent.id}${shell ? `?kind=${kind}` : ''}`);
  const what = shell ? `shell for ${agent.name}` : agent.name;
  const send = (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));
  const sendSize = () => send({ t: 'r', cols: process.stdout.columns, rows: process.stdout.rows });

  return new Promise((resolve) => {
    let finished = false;
    const finish = (message) => {
      if (finished) return;
      finished = true;
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.off('resize', sendSize);
      // Undo terminal modes claude may have enabled (bracketed paste, focus events, mouse).
      process.stdout.write('\x1b[?2004l\x1b[?1004l\x1b[?1000l\x1b[?1002l\x1b[?1006l\x1b[?25h\x1b[0m\r\n');
      if (message) process.stderr.write(`${message}\n`);
      ws.close();
      resolve();
    };

    ws.on('open', () => {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdout.on('resize', sendSize);
      sendSize();
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t === 'hello') {
        process.stdout.write('\x1b[2J\x1b[H');
        process.stdout.write(msg.backlog);
        process.stderr.write(dim(`\x1b]0;agent ${agent.name}\x07`));
      } else if (msg.t === 'o') {
        process.stdout.write(msg.d);
      } else if (msg.t === 'exit') {
        finish(
          dim(
            shell
              ? '[shell exited]'
              : `[agent exited (code ${msg.code}). Session ${agent.sessionId} kept; run "agentmgr attach ${agent.id}" to resume]`,
          ),
        );
      }
    });
    ws.on('close', () => finish(dim(`[detached from ${what}; it keeps running in the background]`)));
    ws.on('error', (err) => finish(red(`connection error: ${err.message}`)));

    process.stdin.on('data', (buf) => {
      const i = buf.indexOf(0x1d); // Ctrl-]
      if (i >= 0) {
        if (i > 0) send({ t: 'i', d: buf.subarray(0, i).toString('utf8') });
        return finish(dim(`[detached from ${what}; it keeps running in the background]`));
      }
      send({ t: 'i', d: buf.toString('utf8') });
    });
  });
}

/** Upload local files for a request (a screenshot, a log); returns the staged paths the daemon gets. */
async function uploadFiles(files = []) {
  const out = [];
  for (const f of files) {
    const data = fs.readFileSync(f);
    const res = await fetch(`${BASE}/api/uploads?name=${encodeURIComponent(path.basename(f))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' }, body: data });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Could not attach ${f}: ${body.error || `HTTP ${res.status}`}`);
    out.push(body.path);
  }
  return out.length ? out : undefined;
}
const collect = (v, list = []) => [...list, v];
// Skills and MCP servers for an agent (attach.js): paths made absolute here, since the daemon runs elsewhere.
const extrasOf = (opts) => ({
  skills: opts.skill?.length ? opts.skill.map((p) => path.resolve(expandHome(p))) : undefined,
  mcp: opts.mcp?.length ? opts.mcp.map((m) => (m.trim().startsWith('{') ? m : path.resolve(expandHome(m)))) : undefined,
});

function readIntentsFile(file) {
  const text = file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

// ---------------------------------------------------------------- hub helpers

const localHubToken = async () => (await import('./hubclient.js')).localHubToken();

/** Calls the hub's API as its admin (hubclient.js). */
async function hubApi(opts, method, route, body) {
  return (await import('./hubclient.js')).hubApi({ url: opts.url }, method, route, body);
}

/** "machine/agent", or an agent id / id prefix / name that is unique across the fleet. */
function resolveFleetAgent(f, ref) {
  const [m, a] = ref.includes('/') ? ref.split('/', 2) : [null, ref];
  const runners = m ? f.runners.filter((r) => r.name === m || r.id === m) : f.runners;
  if (m && !runners.length) throw new Error(`No machine "${m}" (agentmgr hub machines)`);
  const ids = new Set(runners.map((r) => r.id));
  const pool = f.agents.filter((x) => ids.has(x.runnerId));
  const exact = pool.filter((x) => x.id === a || x.name === a);
  const hits = exact.length ? exact : pool.filter((x) => x.id.startsWith(a));
  if (!hits.length) throw new Error(`No agent "${ref}" on the hub`);
  if (hits.length > 1) throw new Error(`"${ref}" matches ${hits.map((x) => `${x.runnerName}/${x.id}`).join(', ')}; use machine/agent`);
  return { agent: hits[0], runner: f.runners.find((r) => r.id === hits[0].runnerId) };
}

function printHubLink(st) {
  const allow = st.policy?.allow?.length ? st.policy.allow.join(', ') : 'nothing';
  if (!st.joined) {
    console.log(`hub ${dim('not joined')}  (join one: agentmgr join <hub-url> <code>)`);
  } else {
    const state = st.connected ? green('connected') : yellow(`not connected${st.lastError ? `: ${st.lastError}` : ', retrying'}`);
    console.log(`hub ${bold(st.url)}  ${state}`);
    console.log(dim(`  this machine: ${st.name} (${st.runnerId}) · joined ${new Date(st.joinedAt).toLocaleString()}`));
  }
  console.log(dim(`  the hub may: ${allow}${st.policy?.projects?.includes('*') ? '' : ` · projects: ${st.policy?.projects?.join(', ')}`}  (set "hub" in config.json)`));
  if (st.rules?.broken) console.log(yellow(`  ${st.rules.broken}`));
  else if (st.rules) {
    console.log(`  policies from ${st.rules.hubName ?? 'the hub'}${st.rules.watch ? yellow(' (only watching: nothing is refused)') : ''}`);
    for (const line of st.rules.lines) console.log(dim(`    ${line}`));
  }
}

export async function main(argv) {
  const program = new Command();
  program
    .name('agentmgr')
    .description('Run and track background coding agents (Claude Code, Codex), one per intent.')
    .version(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version, '-v, --version')
    .showHelpAfterError();

  program
    .command('serve')
    .description('Run the agent daemon (API + web UI) in the foreground')
    .action(async () => {
      const h = await health();
      if (h && !h.closing) {
        // Clean exit, so a login service doesn't keep retrying while another daemon owns the port.
        return console.log(`[agentmgr] a daemon is already running at ${BASE}; not starting another`);
      }
      if (h?.closing) {
        // One that is shutting down closes its agents first; start once it has exited.
        console.log(`[agentmgr] waiting for the previous daemon (pid ${h.pid}) to finish shutting down`);
        const gone = await waitOrEnd(h.pid, { onEnd: () => console.log(`[agentmgr] the previous daemon (pid ${h.pid}) is stuck shutting down; stopping it`) });
        if (!gone) return console.log(`[agentmgr] the previous daemon (pid ${h.pid}) could not be stopped; not starting`);
      }
      // Each line of the daemon's log says when.
      for (const k of ['log', 'warn', 'error']) {
        const orig = console[k].bind(console);
        console[k] = (...a) => orig(new Date().toISOString(), ...a);
      }
      const { startServer } = await import('./server.js');
      const { url } = await startServer();
      console.log(`[agentmgr] listening on ${url}`);
    });

  program
    .command('ui')
    .description('Open the web UI (starts the daemon if needed)')
    .action(async () => {
      await daemon();
      console.log(BASE);
      const st = await api('GET', '/remote').catch(() => null);
      const phone = st?.running ? st.urls.find((u) => !u.vpn) : null;
      if (phone) console.log(dim(`phone: ${phone.url}  (sign-in QR: agentmgr remote status)`));
      // Without the login service, nothing starts the daemon after a reboot.
      if (['darwin', 'linux'].includes(process.platform)) {
        const svc = await import('./service.js');
        if (!(await svc.status().catch(() => ({ installed: true }))).installed) console.log(dim('tip: it won\'t start by itself after a restart; turn on Settings → Start at login, or run: agentmgr service install'));
      }
      execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [BASE], () => {});
    });

  program
    .command('add')
    .description('Spawn one agent per intent')
    .argument('[intents...]', 'intents, each a quoted string; start with @<shortcut> to use a project, e.g. @cc')
    .option('-r, --repo <url>', 'git repository URL to clone (each agent gets its own worktree)')
    .option('-d, --dir <path>', 'existing working folder')
    .option('-f, --file <path>', 'read intents from a file, one per line ("-" for stdin)')
    .option('-n, --name <name>', 'display name')
    .option('--project <name>', 'group under this project (default: from the repo)')
    .option('--priority <P0-P3>', 'priority: P0 urgent, P1 high, P2 normal (default), P3 low')
    .option('-w, --worktree', 'give each agent its own git worktree of --dir')
    .option('-b, --base <ref>', "branch each agent from this branch, tag or SHA (default: the repo's default branch, fetched)")
    .option('--no-worktree', 'run all agents directly in --dir')
    .addOption(
      new Option('-p, --permission-mode <mode>', 'claude permission mode').choices([
        'default',
        'acceptEdits',
        'plan',
        'auto',
        'bypassPermissions',
      ]),
    )
    .option('-m, --model <model>', 'model (for the chosen engine)')
    .option('-e, --engine <engine>', 'agent engine: claude (default), codex, antigravity, muse, or local (local-codex, local-opencode, local-claude) with --model <server>/<model>: see agentmgr models')
    .option('--file-attach <path>', 'attach a file to the request (a screenshot, a log); repeat for more', collect)
    .option('--intent-file <yaml>', 'an intent file (Software Design Plane L2): the work is judged on its ids, see agentmgr intent')
    .option('--language <name>', 'rust (the default for a new project), go or typescript, or rattle when it is on (agentmgr rattle); a project already in a language keeps it')
    .option('--container', 'run each agent in its own Docker container (see agentmgr sandbox)')
    .option('--no-container', 'run on this computer even if containers are the default')
    .option('--plan', 'while a repo URL clones, plan the task with Claude (moves into the repo when ready)')
    .option('--no-design-doc', 'no design doc for this agent (on by default: "designDoc" in config.json)')
    .option('--acceptance', 'agree on what done means first: the agent writes its points and waits for "agentmgr acceptance <agent> --agree"')
    .option('--memo', 'memo first: the agent writes a one-page memo (what and why, who for, what it is not, the smallest proof) and builds nothing until "agentmgr memo <agent> --agree"')
    .option('--prototype [time]', 'after the memo, only the smallest proof, by a time limit (30m, 4h, 2d; 4h without one); then you decide: "agentmgr prototype <agent> continue", change or stop')
    .option('--behaviors', 'for an AI product: the agent writes how it should behave; you agree, and each example is run several times when you say so: "agentmgr behavior <agent>"')
    .option('--first-use', 'when it says it is done, another agent tries what it built as a new user, from a clean copy: "agentmgr firstuse <agent>"')
    .option('--outcome', 'measure the outcome after it ships: the agent proposes the number and its command; agree with "agentmgr outcome <agent> --agree"')
    .option('--autonomy <level>', 'how far it goes without you: ask (the default), run (you agree on what done means, then routine questions are answered and nudges sent for you), pr (and its pull request is opened), merge (and merged when everything says ready)')
    .option('--demo-page', 'make a sample demo page of the change, published as an Artifact')
    .option('--benchmarks', 'micro benchmarks of the changed code, before and after')
    .option('--skill <path>', "a skill for it only: a SKILL.md, a skill's folder or a folder of skills someone shared; repeat for more", collect)
    .option('--mcp <config>', 'MCP servers for it only: a JSON file like .mcp.json, or its JSON (Claude Code); repeat for more', collect)
    .option('--with <snippet>', 'add a saved snippet to each request (see agentmgr snippets); repeat for more. Without it, those set for the project go in', collect)
    .option('--no-snippets', 'add no snippets, not even those set for the project')
    .option('--think <lenses>', 'ways of thinking in its instructions: critical, systems, differently, or all (default: "lenses" in config)')
    .option('--no-start', 'create without launching')
    .option('-a, --attach', 'attach to the agent after launch (single intent only)')
    .action(async (intents, opts, cmd) => {
      if (intents[0]?.startsWith('@')) opts.project ??= intents.shift().slice(1);
      if (opts.file) intents = [...intents, ...readIntentsFile(opts.file)];
      if (!intents.length) throw new Error('Give at least one intent, or --file');
      await daemon();
      // commander sets worktree=true for --no-worktree's default; only send it when the user chose.
      const worktreeSource = cmd.getOptionValueSource('worktree');
      const attachments = await uploadFiles([...(opts.intentFile ? [opts.intentFile] : []), ...(opts.fileAttach ?? [])]);
      const created = await api('POST', '/agents', {
        intents,
        attachments,
        language: opts.language,
        isolation: cmd.getOptionValueSource('container') === 'cli' ? (opts.container ? 'container' : '') : undefined,
        repo: opts.repo,
        dir: opts.dir,
        name: opts.name,
        worktree: worktreeSource === 'cli' ? opts.worktree : undefined,
        base: opts.base,
        project: opts.project,
        priority: opts.priority,
        permissionMode: opts.permissionMode,
        model: opts.model,
        engine: opts.engine,
        start: opts.start,
        plan: opts.plan,
        designDoc: cmd.getOptionValueSource('designDoc') === 'cli' ? opts.designDoc : undefined,
        acceptance: opts.acceptance || undefined,
        memoFirst: opts.memo || undefined,
        prototype: opts.prototype || undefined,
        behaviors: opts.behaviors || undefined,
        firstUse: opts.firstUse || undefined,
        outcome: opts.outcome || undefined,
        autonomy: opts.autonomy || undefined,
        demoPage: opts.demoPage || undefined,
        benchmarks: opts.benchmarks || undefined,
        snippets: opts.snippets === false ? [] : opts.with?.length ? opts.with : undefined,
        lenses: opts.think ?? undefined,
        ...extrasOf(opts),
      });
      for (const a of created) console.log(`${green('+')} ${bold(a.name)} ${dim(a.id)}  session ${cyan(a.sessionId)}${a.snippets?.length ? dim(`  with ${a.snippets.join(', ')}`) : ''}`);
      console.log(dim(`Workspace setup and launch continue in the background. "agentmgr ls" shows status.`));
      if (created.some((a) => a.autonomy && !['auto', 'bypassPermissions'].includes(a.permissionMode ?? ''))) {
        console.log(dim('Without you: it still stops at each permission prompt, which is never answered for you ("agentmgr inbox"). With -p auto, Claude Code approves what it judges safe.'));
      }
      if (opts.attach && created.length === 1) {
        let a = created[0];
        for (let i = 0; i < 600 && a.status === 'preparing' && !a.runtime.running; i++) {
          await new Promise((r) => setTimeout(r, 500));
          a = await resolveAgent(a.id);
        }
        if (a.status === 'error') throw new Error(a.error);
        await attach(a.id);
      }
    });

  const sb = program.command('sandbox').description('Agents in Docker containers (status, building the agent image, the Claude token), and checks in a throwaway Linux machine (checks)');
  sb.command('checks [action] [command...]')
    .description('The checks Agent Manager runs by itself (a stack\'s parts, proof, the night watch, outcomes) in a throwaway Linux machine (unkernel), not a container. Actions: setup (install it into ~/.agentmanager/sandbox), try <command> (run one in it, in --dir); none: how it is')
    .option('--on', 'turn it on')
    .option('--off', 'turn it off')
    .option('--for <kinds>', 'which checks, comma separated: stack, proof, nightwatch, outcome, mutate')
    .option('--net <hosts>', 'hosts a check may reach, comma separated ("" for none)')
    .option('--dir <dir>', 'for try: the folder (default: here)')
    .option('--json', 'as JSON')
    .action(async (action, command, opts) => {
      const sbx = await import('./sandbox.js');
      const { loadConfig, saveConfig } = await import('./config.js');
      if (action === 'setup') {
        await sbx.setupSandbox({ log: (m) => console.log(dim(m)) });
        const st = sbx.sandboxStatus(loadConfig());
        if (!st.ready) throw new Error(`Still not ready: ${st.problems.join('; ')}`);
        return console.log(`${green('✓')} unkernel ${st.unkernel} on Node ${st.node}${st.on ? '' : dim('. Turn it on: agentmgr sandbox checks --on (or in Settings)')}`);
      }
      if (action === 'try') {
        const cmd = command.join(' ').trim();
        if (!cmd) throw new Error('Which command? agentmgr sandbox checks try npm test');
        const cwd = path.resolve(opts.dir ?? '.');
        console.log(dim(`In the sandbox, in a copy of ${cwd} (the first run sets up the machine)…`));
        const r = await sbx.runSandboxed(cmd, { cwd, config: loadConfig() });
        if (opts.json) return console.log(JSON.stringify(r, null, 2));
        if (r.tail) console.log(r.tail);
        console.log(`${r.ok ? green('✓ passed') : red(`✗ ${r.code === null ? 'did not finish' : `exit ${r.code}`}`)} ${dim(`in ${(r.ms / 1000).toFixed(1)} s${r.setupMs ? `, after ${(r.setupMs / 1000).toFixed(1)} s setting the machine up` : ''}`)}`);
        if (!r.ok) process.exitCode = 1;
        return;
      }
      if (action) throw new Error(`Unknown action ${action}: setup or try`);
      const body = {
        ...(opts.on ? { on: true } : opts.off ? { on: false } : {}),
        ...(opts.for !== undefined ? { for: opts.for.split(/[\s,]+/).filter(Boolean) } : {}),
        ...(opts.net !== undefined ? { net: opts.net.split(/[\s,]+/).filter(Boolean) } : {}),
      };
      let st;
      if (Object.keys(body).length) {
        if ((await health())?.pid) st = await api('PUT', '/sandbox', body);
        else {
          const config = loadConfig();
          saveConfig({ sandbox: sbx.patchSandbox(config, body) });
          st = sbx.sandboxStatus(config);
        }
      } else st = (await health())?.pid ? await api('GET', '/sandbox') : sbx.sandboxStatus(loadConfig());
      if (opts.json) return console.log(JSON.stringify(st, null, 2));
      console.log(`Sandbox for checks: ${st.on ? green('on') : dim('off')}`);
      console.log(`  ${st.ready ? `${green('✓')} unkernel ${st.unkernel} on Node ${st.node}` : `${yellow('not set up')}: ${st.problems.join('; ')}. Run: agentmgr sandbox checks setup`}`);
      console.log(`  checks: ${st.kinds.map((k) => (k.on ? k.words : dim(`(${k.words})`))).join(', ')}`);
      console.log(`  network: ${st.net.length ? st.net.join(', ') : 'none'}`);
    });

  sb.command('status')
    .description('Whether Docker runs, the agent image is built, and containers can sign in to Claude')
    .action(async () => {
      await daemon();
      const s = await api('GET', '/isolation');
      console.log(`Docker:       ${s.available ? green(`running (${s.version})`) : yellow(`not available${s.error ? `: ${s.error}` : ''}`)}`);
      console.log(`Agent image:  ${s.image} ${s.imageBuilt ? green('built') : s.building ? yellow('building…') : yellow('not built (agentmgr sandbox build)')}`);
      console.log(`Claude token: ${s.hasClaudeToken ? green('set') : yellow('not set (run `claude setup-token`, then agentmgr sandbox token <token>)')}`);
      console.log(`Default:      ${s.default === 'container' ? 'new agents run in containers' : 'new agents run on this computer'}`);
      if (s.buildError) console.log(yellow(`Last build failed: ${s.buildError}`));
    });
  sb.command('build')
    .description('Build the image agents run in (Node, git, Claude Code, Codex); a few minutes the first time')
    .action(async () => {
      const { buildImage, isolationSettings } = await import('./container.js');
      const { loadConfig } = await import('./config.js');
      const cfg = loadConfig();
      console.log(dim(`building ${isolationSettings(cfg).image}…`));
      await buildImage(cfg, { log: (l) => process.stderr.write(dim(l)) });
      console.log(`${green('✓')} built ${isolationSettings(cfg).image}`);
    });
  sb.command('token')
    .description('Save the Claude Code token containers sign in with (from `claude setup-token`); --clear removes it')
    .argument('[token]')
    .option('--clear', 'remove the saved token')
    .action(async (token, opts) => {
      const { saveSecrets } = await import('./container.js');
      if (!opts.clear && !token) throw new Error('Give the token from `claude setup-token`, or --clear');
      saveSecrets({ claudeOauthToken: opts.clear ? null : token.trim() });
      console.log(opts.clear ? 'Token removed' : `${green('✓')} token saved (in ~/.agentmanager/secrets.json, readable only by you)`);
    });

  program
    .command('ask')
    .description('Open a general session (no repo or folder) on any engine and attach to it')
    .argument('[question...]', 'optional first question')
    .option('-n, --name <name>', 'display name')
    .option('-m, --model <model>', 'model (for the chosen engine)')
    .option('-e, --engine <engine>', 'agent engine: claude (default), codex, antigravity, muse, or local (local-codex, local-opencode, local-claude) with --model <server>/<model>: see agentmgr models')
    .option('--file-attach <path>', 'attach a file to the question (a screenshot, a log); repeat for more', collect)
    .option('--no-attach', 'start it in the background only')
    .action(async (words, opts) => {
      await daemon();
      const attachments = await uploadFiles(opts.fileAttach);
      let a = await api('POST', '/general', { question: words.join(' '), name: opts.name, model: opts.model, engine: opts.engine, attachments });
      console.log(`${green('+')} ${bold(a.name)} ${dim(a.id)}  session ${cyan(a.sessionId)}`);
      for (let i = 0; i < 100 && a.status === 'preparing'; i++) {
        await new Promise((r) => setTimeout(r, 100));
        a = await resolveAgent(a.id);
      }
      if (opts.attach) await attach(a.id);
    });

  program
    .command('brief')
    .description("Print the agent's brief (Problem, Solution, Diagram, Checks) as Markdown")
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const res = await api('GET', `/agents/${a.id}/brief`);
      if (!res.markdown) return console.log(dim(`No brief yet (${res.path})`));
      process.stdout.write(res.markdown.endsWith('\n') ? res.markdown : `${res.markdown}\n`);
    });

  program
    .command('explain')
    .description('Brief me on what the agent is doing: ask, status, planned work, solution, conclusions, needs (one-off Claude call)')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      process.stderr.write(dim('Explaining… (a separate Claude call; the agent is not interrupted)\n'));
      const res = await api('POST', `/agents/${a.id}/explain`);
      process.stdout.write(`${res.explanation.markdown}\n`);
    });

  program
    .command('think')
    .description("Review the agent's work so far with ways of thinking: critical, systems, differently (a separate call; the agent is not interrupted). --send asks the agent itself to weigh them")
    .argument('<agent>')
    .option('--lens <list>', 'critical, systems, differently, or all (default: those it was started with, else all)')
    .option('--send', "send them to the agent, with the last review's suggestions when it used the same lenses")
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const lenses = opts.lens ?? undefined;
      if (opts.send) {
        await api('POST', `/agents/${a.id}/think/send`, { lenses });
        return console.log(`${green('✓')} Sent to ${bold(a.name)}: it weighs them in its session`);
      }
      process.stderr.write(dim('Thinking it through… (a separate call; the agent is not interrupted)\n'));
      const res = await api('POST', `/agents/${a.id}/think`, { lenses });
      process.stdout.write(`${res.thinking.markdown}\n`);
    });

  program
    .command('doc')
    .description('Write a stakeholder document from the agent work: analysis, design, flow, proposal, humanai (Human vs AI), estimate (human time estimate for planning), documentation (user, developer and OpenAPI docs), diagrams (diagrams only), walkthrough (its changes explained one by one), scorecard (its changes scored for review), claims (what its brief and documents say, checked against the work) or fluency (4D review: how you handled the job, scored on Delegation, Description, Discernment and Diligence, and your request rewritten as it could have been)')
    .argument('<agent>')
    .argument('<kind>', 'analysis, design, flow, proposal, humanai, estimate, documentation, diagrams, walkthrough, scorecard, claims, fluency, or all (background; diagrams, walkthrough, scorecard, claims and fluency not included)')
    .option('-o, --output <file>', 'also save the Markdown to this file')
    .option('--cached', 'print the last version instead of writing a new one')
    .option('-b, --background', 'start writing and return at once (kind "all" writes all seven)')
    .action(async (ref, kind, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (opts.background || kind === 'all') {
        const res = await api('POST', `/agents/${a.id}/docs/${encodeURIComponent(kind)}?background=1`);
        const kinds = kind === 'all' ? ['analysis', 'design', 'flow', 'proposal', 'humanai', 'estimate', 'documentation'] : [kind];
        console.log(`${green('…')} writing ${kinds.join(', ')} for ${res.name} in the background`);
        console.log(dim(`  read it when ready: agentmgr doc ${a.id} ${kinds[0]} --cached  (or open the agent in the UI)`));
        return;
      }
      let d = a.docs?.[kind];
      if (opts.cached && d?.pending && !d?.markdown) throw new Error(`The ${kind} document is still being written; try again shortly`);
      if (!opts.cached || !d?.markdown) {
        process.stderr.write(dim(`Writing the ${kind} document… (a separate Claude call; the agent is not interrupted)\n`));
        d = (await api('POST', `/agents/${a.id}/docs/${encodeURIComponent(kind)}`)).docs[kind];
      }
      if (opts.output) {
        fs.writeFileSync(opts.output, `${d.markdown}\n`);
        process.stderr.write(dim(`saved ${opts.output}\n`));
      }
      process.stdout.write(`${d.markdown}\n`);
    });

  program
    .command('announce')
    .description('What to tell the people who asked: a short Slack message, a short email and the details, written from the agent work for you to send. Without an agent: the settings')
    .argument('[agent]')
    .option('--cached', 'print the last one instead of writing a new one')
    .option('--slack', 'print only the Slack message')
    .option('--email', 'print only the email')
    .option('--details', 'print only the details (Markdown)')
    .option('--link <url>', 'where the details can be read; it goes under both messages')
    .option('--post', 'post the Slack message (to the webhook for updates, or where the Slack alerts go)')
    .option('--auto <on|off>', 'settings: write one when an agent finishes or opens a pull request (on)')
    .option('--webhook <url>', "settings: a Slack webhook for these (the stakeholders' channel); \"none\" goes back to where the alerts go")
    .action(async (ref, opts) => {
      await daemon();
      if (!ref) {
        if (opts.auto !== undefined) {
          if (!['on', 'off'].includes(opts.auto)) throw new Error('--auto is on or off');
          await api('PUT', '/announce/settings', { auto: opts.auto === 'on' });
        }
        if (opts.webhook !== undefined) await api('PUT', '/announce/slack', { webhookUrl: opts.webhook === 'none' ? '' : opts.webhook });
        const v = await api('GET', '/announce/settings');
        console.log(`Updates for the people who asked, written by themselves: ${v.auto ? green('on') : dim('off')} ${dim('(when an agent finishes or opens a pull request)')}`);
        console.log(`Posted to Slack: ${v.slack ? v.slack : dim('nowhere yet: agentmgr announce --webhook <url>, or set up Slack alerts')}`);
        return console.log(dim('They are drafts: nothing is sent to anyone until you send it (Update on an agent, or agentmgr announce <agent> --post).'));
      }
      let a = await resolveAgent(ref);
      if (!opts.cached || !a.docs?.update?.markdown) {
        process.stderr.write(dim('Writing the update… (a separate Claude call; the agent is not interrupted)\n'));
        a = await api('POST', `/agents/${a.id}/docs/update`);
      }
      if (opts.link !== undefined) a = await api('PUT', `/agents/${a.id}/announce`, { link: opts.link });
      const d = a.docs.update;
      const link = a.announce?.link ? `\n\nDetails: ${a.announce.link}` : '';
      const slack = `${d.parts.slack}${link}`;
      const email = `${d.parts.to ? `To: ${d.parts.to}\n` : ''}Subject: ${d.parts.subject}\n\n${d.parts.email}${link}`;
      if (opts.post) {
        const r = await api('POST', `/agents/${a.id}/announce/slack`, {});
        return console.log(`${green('✓')} posted to ${r.postedTo}`);
      }
      const only = opts.slack ? slack : opts.email ? email : opts.details ? d.markdown : null;
      if (only !== null) return process.stdout.write(`${only}\n`);
      process.stdout.write(`${bold('Slack')}\n${slack}\n\n${bold('Email')}\n${email}\n\n${bold('Details')}\n${d.markdown}\n`);
    });

  program
    .command('claims')
    .description("Check what an agent's brief and the documents written about its work say against the work itself: each statement of fact traced to a source by another model, with the app checking that the quotes and the files, links and numbers are really there. Without an agent: the setting")
    .argument('[agent]')
    .option('--cached', 'print the last check instead of running a new one')
    .option('--json', 'print it as JSON')
    .option('--auto <on|off>', 'setting: check an update written by itself before you are told it is ready (on)')
    .action(async (ref, opts) => {
      await daemon();
      if (!ref) {
        if (opts.auto !== undefined) {
          if (!['on', 'off'].includes(opts.auto)) throw new Error('--auto is on or off');
          await api('PUT', '/claims/settings', { auto: opts.auto === 'on' });
        }
        const v = await api('GET', '/claims/settings');
        console.log(`Updates written by themselves are checked before you are told: ${v.auto ? green('on') : dim('off')}`);
        return console.log(dim('Check an agent: agentmgr claims <agent>'));
      }
      let a = await resolveAgent(ref);
      if (!opts.cached || !a.docs?.claims?.data) {
        process.stderr.write(dim('Checking… (a separate model call for each text; the agent is not interrupted)\n'));
        a = await api('POST', `/agents/${a.id}/docs/claims`);
      }
      const d = a.docs.claims;
      if (opts.json) console.log(JSON.stringify(d.data, null, 2));
      else process.stdout.write(`${d.markdown}\n${dim(`Checked by ${d.writer}`)}\n`);
      // For scripts: something a source contradicts.
      if (d.data.verdict === 'wrong') process.exitCode = 1;
    });

  program
    .command('proof')
    .description('What an agent ran to verify its work: each check with its command, exit code and output, as the agent recorded them, and what it says it did not do. --run runs the commands again here and says which gave the same result (exit 1 when one differs).')
    .argument('<agent>')
    .option('--run', 'run the recorded commands again in the agent\'s folder (ones that change things are not run)')
    .option('--json', 'print it as JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      let v = await api('GET', `/agents/${a.id}/proof`);
      if (opts.run) {
        const n = v.entries.filter((e) => e.runnable).length;
        process.stderr.write(dim(`Running ${n} command${n === 1 ? '' : 's'} again in ${a.workdir ?? 'its folder'}…\n`));
        v = await api('POST', `/agents/${a.id}/proof/run`);
      }
      if (opts.json) console.log(JSON.stringify(v, null, 2));
      else {
        console.log((await api('GET', `/agents/${a.id}/proof?format=md`)).markdown);
        if (v.notDone.length) console.log(`${bold('Not done, as the agent says:')}\n${v.notDone.map((t) => `- ${t}`).join('\n')}\n`);
        if (v.rerun && !v.rerun.stale) console.log(`Run again ${v.rerun.at}: ${green(`${v.rerun.same} same`)}${v.rerun.differs ? `, ${red(`${v.rerun.differs} different`)}` : ''}${v.rerun.skipped ? dim(`, ${v.rerun.skipped} not run`) : ''}`);
        else if (v.counts.commands) console.log(dim(`Run them again: agentmgr proof ${a.id} --run${v.rerun?.stale ? '  (the last run was before the agent changed its proof)' : ''}`));
      }
      if (v.rerun && !v.rerun.stale && v.rerun.differs) process.exitCode = 1;
    });

  program
    .command('test-tests')
    .description("Test an agent's tests: break the lines it changed one at a time (=== becomes !==, && becomes ||, a number goes up by one), run the tests on each, and put the line back. A break the tests still pass on is a line nothing checks. It also runs them with the change's code undone and its tests kept: tests that still pass don't test the change. Without --run it shows the last run (exit 1 when something went unnoticed).")
    .argument('<agent>')
    .option('--run', "break the changed lines and run the tests now, in the agent's folder")
    .option('-c, --command <command>', 'the command that runs the tests (default: the passing commands the agent recorded in its proof)')
    .option('--max <n>', 'how many lines to break (default 8)')
    .option('--send', 'tell the agent which breaks its tests did not notice')
    .option('--json', 'print it as JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      let v = await api('GET', `/agents/${a.id}/breaks`);
      if (opts.run) {
        const cmds = opts.command ? [opts.command] : v.commands;
        if (cmds.length) process.stderr.write(dim(`Breaking up to ${opts.max ?? v.max} changed lines in ${a.workdir ?? 'its folder'}, one at a time, and running: ${cmds.join(' && ')}\nEach line is put back after its run…\n`));
        v = await api('POST', `/agents/${a.id}/breaks/run`, { command: opts.command, max: opts.max ? Number(opts.max) : undefined });
      }
      if (opts.send) v = await api('POST', `/agents/${a.id}/breaks/send`);
      if (opts.json) console.log(JSON.stringify(v, null, 2));
      else {
        console.log((await api('GET', `/agents/${a.id}/breaks?format=md`)).markdown);
        if (!v.last) console.log(dim(v.commands.length ? `\nRun it: agentmgr test-tests ${a.id} --run   (tests: ${v.commands.join(' && ')})` : `\nThe agent recorded no passing test command. Run it with yours: agentmgr test-tests ${a.id} --run -c "npm test"`));
        else if (opts.send) console.log(green('\nSent to the agent.'));
        else if ((v.last.missed || v.last.without?.status === 'missed') && !v.last.stale) console.log(dim(`\nTell the agent: agentmgr test-tests ${a.id} --send`));
      }
      if (v.last && !v.last.stale && (v.last.missed || v.last.without?.status === 'missed' || !v.last.baseline.ok)) process.exitCode = 1;
    });

  program
    .command('write-tests')
    .description("Write tests for what a project's tests leave out (code no test reaches, edge cases, error paths): an agent on its own branch writes them in the project's style, changing only tests, and they come as a draft pull request once the suite passes and the AI judge finds them real. A new test that fails because the code is wrong is reported as a bug (Bugs in the app), not fixed.")
    .argument('<project>', 'the project (its shortcut)')
    .argument('[folder]', 'a folder in it (default: all of it)')
    .option('--changes', 'start with what changed lately, instead of the whole module a part at a time')
    .option('--max-usd <n>', 'the cost limit for the run', '5')
    .option('-c, --test-command <command>', 'run the tests again with this before the pull request (like "npm test")')
    .option('--file-bugs', 'file the bugs its tests show as GitHub issues, after the second check')
    .action(async (project, folder, o) => {
      await daemon();
      const r = await api('POST', '/hunts/tests', { project: project.replace(/^@/, ''), path: folder ?? '', focus: o.changes ? 'changes' : 'module', maxUsd: Number(o.maxUsd), testCommand: o.testCommand ?? '', fileIssues: Boolean(o.fileBugs) });
      console.log(`${green('✓')} ${r.agent.name} is writing tests ${dim(`(up to $${r.hunt.maxUsd}; agentmgr attach ${r.agent.name} to watch). The tests come as a draft pull request, and the bugs they show under Bugs in the app${r.hunt.fileIssues ? ', filed as issues' : ''}.`)}`);
    });

  program
    .command('flaky-tests')
    .description("Steady tests that fail now and then: an agent on its own branch starts from the tests seen failing (pull request checks that passed when run again, GitHub Actions runs that passed on a later attempt), makes each fail on purpose (many runs, several at once, a busy computer), finds why and fixes the test so it waits on the real thing (no longer timeouts, retries or skips). The fix comes as a draft pull request once only tests changed, the test command passes several times in a row and the AI judge finds it real. A race in the code itself is reported as a bug (Bugs in the app), not fixed.")
    .argument('<project>', 'the project (its shortcut)')
    .argument('[folder]', 'a folder in it (default: all of it)')
    .option('-t, --tests <names>', 'tests you know are flaky, in your words')
    .option('--max-usd <n>', 'the cost limit for the run', '5')
    .option('-c, --test-command <command>', 'run the tests with this several times before the pull request (like "npm test")')
    .option('--file-bugs', 'file the races in the code it finds as GitHub issues, after the second check')
    .option('--track', 'instead of a run: keep a GitHub issue for each test CI shows flaky, opened, reopened and closed by itself (looked at hourly)')
    .option('--untrack', 'stop keeping those issues (the ones open stay as they are)')
    .option('--quiet-days <n>', 'days without a failure (and at least 10 runs) before a flaky test issue is closed (default 14)')
    .option('--issues', 'list the flaky test issues kept, and look at CI now when they are on')
    .action(async (project, folder, o) => {
      await daemon();
      if (o.track || o.untrack || o.issues || o.quietDays) {
        const body = { project: project.replace(/^@/, ''), path: folder ?? '', ...(o.track || o.untrack ? { track: Boolean(o.track) } : {}), ...(o.quietDays ? { quietDays: Number(o.quietDays) } : {}) };
        const r = await api('POST', '/hunts/flaky/track', body);
        const h = r.hunt;
        console.log(h.track ? `${green('✓')} Keeping an issue for each flaky test of ${h.project} ${dim(`(closed after ${h.quietDays} quiet days and 10 runs; looked at hourly)`)}` : `Not keeping flaky test issues for ${h.project}${o.track === undefined ? dim(' (agentmgr flaky-tests <project> --track to start)') : ''}`);
        for (const d of r.done) console.log(`  ${{ open: 'opened', comment: 'added to', reopen: 'reopened', close: 'closed' }[d.op]} ${d.test} ${dim(d.url)}`);
        for (const t of h.tracked ?? []) console.log(`  ${t.state === 'open' ? yellow('open  ') : dim('closed')} ${t.test} ${dim(`seen ${t.seen}×, last ${String(t.lastAt ?? '').slice(0, 10)}${t.closedBy === 'you' ? ', closed by you' : ''} · ${t.url}`)}`);
        if (!(h.tracked ?? []).length && h.track) console.log(dim('  No flaky test seen in CI yet.'));
        return;
      }
      const r = await api('POST', '/hunts/flaky', { project: project.replace(/^@/, ''), path: folder ?? '', named: o.tests ?? '', maxUsd: Number(o.maxUsd), testCommand: o.testCommand ?? '', fileIssues: Boolean(o.fileBugs) });
      const seen = r.hunt.flakes?.length ?? 0;
      console.log(`${green('✓')} ${r.agent.name} is steadying flaky tests ${dim(`(${seen ? `${seen} seen failing in CI` : 'none seen failing in CI'}${r.hunt.named ? ', and the ones you named' : ''}; up to $${r.hunt.maxUsd}; agentmgr attach ${r.agent.name} to watch). The fix comes as a draft pull request.`)}`);
    });

  program
    .command('prd-review')
    .description("Check a PRD against the work done: an agent, in a checkout of the project at a branch, tag or commit, changes nothing, turns every statement of the PRD into a checklist item (quoting it) and looks for each in the code, with the files, lines and tests that show it: met, differs (done, but not as the PRD expects), partial, missing, unclear or not for code. It flags where the PRD contradicts itself, checks the requirements, design and code from first principles, and checks what PRDs often leave unsaid (metrics, logs, alerts, error and empty states...). The app then checks every quote is in the PRD and every piece of evidence is in its file, and lists the PRD lines no item covers. Without a file: the reviews, or one with --show")
    .argument('[project]', 'the project (its shortcut)')
    .argument('[file]', 'the PRD: a PDF, Word, text, Markdown or HTML file, - for stdin, or a Jira issue (ABC-123, or its link) or Confluence page link')
    .option('-r, --ref <ref>', 'the branch, tag or commit the work is on (default: the project base branch)')
    .option('--hint <text>', 'where the work is, in your words (pull requests, folders)')
    .option('--design <file>', 'a design or architecture doc: the design is checked against it, and from first principles')
    .option('--title <text>', 'a name for it (default: the PRD title)')
    .option('--max-usd <n>', 'the cost limit for the run', '3')
    .option('--show <id>', 'print the last result of a review as a Markdown checklist')
    .option('--again <id>', 'run a review again')
    .action(async (project, file, o) => {
      await daemon();
      if (o.show) return process.stdout.write(`${(await api('GET', `/prd-reviews/${o.show}/markdown`)).markdown}\n`);
      if (o.again) {
        const r = await api('POST', `/prd-reviews/${o.again}/run`, {});
        return console.log(`${green('✓')} ${r.agent.name} is checking ${r.review.title} again ${dim(`(agentmgr prd-review --show ${r.review.id} when it is done)`)}`);
      }
      if (!project || !file) {
        const { reviews } = await api('GET', '/prd-reviews');
        if (!reviews.length) return console.log(dim('No PRD reviews yet: agentmgr prd-review <project> <file>'));
        for (const r of reviews) {
          const res = r.runs.find((x) => x.result)?.result;
          const c = res?.counts;
          console.log(`${r.id}  ${bold(r.title)}  ${dim(`@${r.project}${r.ref ? ` at ${r.ref}` : ''}`)}  ${r.running ? 'checking now' : c ? `${c.met} met, ${c.differs ?? 0} differ, ${c.partial} partial, ${c.missing} missing, ${c.not_shown} not shown${res.unchecked.length ? `, ${res.unchecked.length} PRD lines unchecked` : ''}${res.fundamentals?.length ? `, ${res.fundamentals.length} from first principles` : ''}` : r.runs[0]?.error ?? 'not run'}`);
        }
        return;
      }
      // A PDF or Word file is read here, as the app reads one dropped on the page (doctext.js).
      const { documentText } = await import('./doctext.js');
      const read = async (f) => (f === '-' ? fs.readFileSync(0, 'utf8') : documentText(path.basename(f), fs.readFileSync(f)));
      // A Jira issue or Confluence page: read from your Atlassian site by the app (jira.js).
      const linked = /^https?:\/\//.test(file) || /^[A-Z][A-Z0-9]+-\d+$/.test(file) ? await api('POST', '/prd-reviews/link', { url: file }) : null;
      if (linked) console.log(dim(`read ${linked.viaIssue ? `${linked.viaIssue}'s PRD page ` : ''}${linked.from}`));
      const prd = linked ? linked.text : await read(file);
      const r = await api('POST', '/prd-reviews', { project: project.replace(/^@/, ''), prd, prdName: linked ? linked.from : file === '-' ? '' : path.basename(file), design: o.design ? await read(o.design) : '', designName: o.design ? path.basename(o.design) : '', ref: o.ref ?? '', hint: o.hint ?? '', title: o.title || linked?.title || '', maxUsd: Number(o.maxUsd) });
      console.log(`${green('✓')} ${r.agent.name} is checking ${bold(r.review.title)} against @${r.review.project}${r.review.ref ? ` at ${r.review.ref}` : ''} ${dim(`(up to $${r.review.maxUsd}; agentmgr prd-review --show ${r.review.id} when it is done)`)}`);
    });

  program
    .command('doc-review')
    .description('Review a document on its own, before anyone builds or decides from it: a PRD, a design doc or RFC, a tech or API spec, a runbook. Every finding quotes the doc (the app checks the quote is there) and says what to write instead; contradictions, what it leaves out, questions for its author, and a verdict. Without a file: the reviews, or one with --show')
    .argument('[file]', 'the doc: a PDF, Word, text, Markdown or HTML file, - for stdin, or a link: Google Docs or Drive (read through the Google Drive connector of your Claude account), a Confluence page or a Jira issue')
    .option('--kind <kind>', 'prd, design, spec, runbook, other (default: told from the doc)')
    .option('--for <readers>', 'who reads it')
    .option('--focus <text>', 'what to look hardest at')
    .option('--lens <list>', 'ways of thinking too: critical, systems, different, or all')
    .option('--title <text>', 'a name for it (default: its title)')
    .option('--show <id>', 'print a review as Markdown')
    .option('--again <id>', 'review it again (with [file]: the doc as it is now)')
    .option('--pdf [file]', 'with --show: save it as a formatted PDF')
    .option('--google', 'with --show: make a Google Doc of it, through the Google Drive connector of your Claude account')
    .action(async (file, o) => {
      await daemon();
      if ((o.pdf || o.google) && !o.show) throw new Error('Say which review: --show <id> with --pdf or --google');
      if (o.show && (o.pdf || o.google)) return shareDoc('review', o.show, o);
      if (o.show) return process.stdout.write((await api('GET', `/doc-reviews/${o.show}/markdown`)).markdown);
      if (!file && !o.again) {
        const { reviews, verdicts } = await api('GET', '/doc-reviews');
        if (!reviews.length) return console.log(dim('No docs reviews yet: agentmgr doc-review <file or link>'));
        for (const r of reviews) {
          const res = r.runs.find((x) => x.result)?.result;
          console.log(`${r.id}  ${bold(r.title)}  ${r.running ? 'reviewing now' : res ? `${verdicts[res.verdict]}: ${res.counts.high} high, ${res.counts.medium} medium, ${res.counts.low} low` : r.runs[0]?.error ?? 'not reviewed'}`);
        }
        return;
      }
      let doc = {};
      if (file) {
        if (/^https?:\/\//.test(file) || /^[A-Z][A-Z0-9]+-\d+$/.test(file)) {
          const got = await api('POST', '/doc-reviews/link', { url: file });
          console.log(dim(`read ${got.from}`));
          doc = { text: got.text, from: got.from, title: got.title };
        } else {
          const { documentText } = await import('./doctext.js');
          doc = { text: file === '-' ? fs.readFileSync(0, 'utf8') : await documentText(path.basename(file), fs.readFileSync(file)), name: file === '-' ? '' : path.basename(file) };
        }
      }
      const body = { ...doc, ...(o.title ? { title: o.title } : {}), ...(o.kind ? { kind: o.kind } : {}), ...(o.for ? { audience: o.for } : {}), ...(o.focus ? { focus: o.focus } : {}), ...(o.lens ? { lenses: o.lens } : {}) };
      const r = o.again ? await api('POST', `/doc-reviews/${o.again}/run`, body) : await api('POST', '/doc-reviews', body);
      console.log(`${green('✓')} Reviewing ${bold(r.title)} ${dim(`(agentmgr doc-review --show ${r.id} when it is done)`)}`);
    });

  program
    .command('readiness')
    .description("Production readiness: a project against your organization's list. The app checks what it already knows (CI, security alerts, health URLs, bugs), an agent reads the repository and shows the file and line each item rests on (the app checks the line is there), and a person signs off the rest. Without a project: where each stands")
    .argument('[project]')
    .option('--check', 'check it now (an agent reads the repository: a few minutes)')
    .option('--show', 'print its latest result as Markdown')
    .option('--list', 'print your organization\'s list')
    .option('--set-list <file>', 'replace your organization\'s list with this Markdown file (- for stdin)')
    .option('--default-list', 'go back to the default list')
    .option('--sign <item>', 'sign off a [person] item (with --note or --link)')
    .option('--unsign <item>', 'take a sign-off back')
    .option('--skip <item>', 'skip an item for this project (with --note: why)')
    .option('--unskip <item>', 'stop skipping it')
    .option('--note <text>', 'what a sign-off rests on, or why an item is skipped')
    .option('--link <url>', 'a link a sign-off rests on')
    .option('--fix <item>', 'give an open item to an agent (a backlog task)')
    .action(async (ref, o) => {
      await daemon();
      if (o.setList || o.defaultList) {
        const t = await api('PUT', '/readiness/template', o.defaultList ? { reset: true } : { text: o.setList === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(o.setList, 'utf8') });
        return console.log(`${green('✓')} ${t.custom ? 'Saved your list' : 'Back to the default list'}: ${t.areas.reduce((s, a) => s + a.items.length, 0)} items ${dim(`(${t.file})`)}`);
      }
      if (o.list) return process.stdout.write((await api('GET', '/readiness/template')).text);
      if (!ref) {
        const { projects, verdicts, custom } = await api('GET', '/readiness');
        console.log(dim(custom ? "Your organization's list" : 'The default list (agentmgr readiness --list; change it with --set-list)'));
        for (const p of projects) console.log(`${bold(p.shortcut ?? p.key)}  ${p.running ? 'checking now' : p.verdict ? `${verdicts[p.verdict]}${p.open ? `: ${p.open} required open` : ''}${p.should ? `, ${p.should} exceptions` : ''}` : dim('not checked')}`);
        return;
      }
      const at = `/readiness/${encodeURIComponent(ref)}`;
      if (o.sign || o.unsign) await api('PUT', at, { signoff: { key: o.sign ?? o.unsign, remove: Boolean(o.unsign), note: o.note, link: o.link } });
      if (o.skip || o.unskip) await api('PUT', at, { skip: { [o.skip ?? o.unskip]: o.unskip ? null : o.note ?? '' } });
      if (o.fix) {
        const got = await api('POST', `${at}/fix`, { key: o.fix });
        return console.log(`${green('✓')} Added to the backlog: ${got.title}`);
      }
      if (o.check) {
        await api('POST', `${at}/run`, {});
        return console.log(`${green('✓')} Checking ${bold(ref)} ${dim(`(agentmgr readiness ${ref} --show when it is done)`)}`);
      }
      process.stdout.write((await api('GET', `${at}/markdown`)).markdown);
    });

  program
    .command('private')
    .description("Keep an agent's work private, or allow sharing it. Work that may be patentable (the agent says part of its design is new, or Insights reads it so) is kept private by itself: publishing to Google Drive, updates, Slack, comments on the pull request and opening the pull request are held until you allow it. Publishing before filing can cost the right to a patent.")
    .argument('<agent>')
    .option('--keep', 'keep it private')
    .option('--allow', 'allow sharing it')
    .option('--reset', 'back to what the agent and Insights say')
    .option('--note <text>', 'why, in a line')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      if ([o.keep, o.allow, o.reset].filter(Boolean).length > 1) throw new Error('Give one of --keep, --allow or --reset');
      const v = o.keep || o.allow || o.reset ? await api('POST', `/agents/${a.id}/private`, { private: o.keep ? true : o.allow ? false : null, note: o.note ?? '' }) : a;
      if (v.keptPrivate) console.log(`${bold('Kept private.')} ${v.keptPrivate.why}\n${dim(`Nothing of it is published or sent by the app. Allow sharing: agentmgr private ${a.id} --allow`)}`);
      else console.log(v.idea?.allowed ? `${green('✓')} Sharing is allowed (you said so).` : `Not kept private: nothing in it was read as new. ${dim(`Keep it private anyway: agentmgr private ${a.id} --keep`)}`);
    });

  program
    .command('memo')
    .description('Memo first: the one-page memo an agent wrote before building (agentmgr add --memo). Edit it, agree on it or send it back; its work is then checked against it')
    .argument('<agent>')
    .option('--agree', 'agree on the memo (as the agent wrote it, or as changed by --set)')
    .option('--set <part=text>', 'replace a part: what, who, not, done, proof, features or custom; separate the lines of a list with |; repeat for more. Agrees on the result', collect)
    .option('--changes <note>', 'send it back with what to change')
    .option('--skip', 'stop waiting: the agent goes ahead without a memo or a prototype')
    .option('--pdf [file]', 'save it as a formatted PDF, with what the prototype showed')
    .option('--google', 'make a Google Doc of it, through the Google Drive connector of your Claude account')
    .option('--json', 'print it as JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const { SECTIONS, memoMarkdown } = await import('./memo.js');
      if (opts.skip) {
        await api('POST', `/agents/${a.id}/memo/skip`);
        return console.log(`${green('✓')} ${bold(a.name)} goes ahead without a memo`);
      }
      if (opts.changes) {
        await api('POST', `/agents/${a.id}/memo/changes`, { note: opts.changes });
        return console.log(`${green('✓')} Sent back to ${bold(a.name)}`);
      }
      if (opts.agree || opts.set?.length) {
        const memo = {};
        for (const s of opts.set ?? []) {
          const m = /^(\w+)=([\s\S]*)$/.exec(s);
          const part = SECTIONS.find((x) => x.key === m?.[1]?.toLowerCase());
          if (!part) throw new Error(`--set takes part=text, with part one of ${SECTIONS.map((x) => x.key).join(', ')}`);
          memo[part.key] = part.max ? m[2].split('|').map((l) => l.trim()).filter(Boolean) : m[2];
        }
        await api('POST', `/agents/${a.id}/memo/agree`, { memo });
        console.error(`${green('✓')} Agreed on the memo for ${bold(a.name)}`);
      }
      if (opts.pdf || opts.google) return shareDoc('memo', a.id, opts);
      const v = await api('GET', `/agents/${a.id}/memo`);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      process.stdout.write(memoMarkdown(v));
      if (v.status === 'review') console.log(dim(`\nAgree: agentmgr memo ${a.slug ?? a.id} --agree   (change parts with --set who="…", or send it back with --changes "…")`));
    });

  program
    .command('prototype')
    .description("An agent's prototype: what it shows, and your decision. continue: build it properly; change: another round (with --note); stop: go no further. No pull request is opened or merged by the app before you continue")
    .argument('<agent>')
    .argument('[decision]', 'continue, change or stop')
    .option('--note <text>', 'what to change, or why')
    .option('--time <time>', 'for change: the time limit of the next round (30m, 4h, 2d)')
    .option('--extend <time>', 'give the one being built more time')
    .option('--json', 'print it as JSON')
    .action(async (ref, choice, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const { memoMarkdown } = await import('./memo.js');
      if (opts.extend) await api('POST', `/agents/${a.id}/prototype/extend`, { time: opts.extend });
      if (choice) await api('POST', `/agents/${a.id}/prototype/decide`, { choice, note: opts.note, time: opts.time });
      const v = await api('GET', `/agents/${a.id}/memo`);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      if (!v.prototype) throw new Error('This agent has no prototype (agentmgr add --prototype 4h)');
      process.stdout.write(memoMarkdown(v));
      if (v.prototype.status === 'review') console.log(dim(`\nDecide: agentmgr prototype ${a.slug ?? a.id} continue | change --note "…" | stop`));
    });

  program
    .command('behavior')
    .description('Behavior checks, for a product that answers with a model: how it should behave, agreed with you, each example run several times (agentmgr add --behaviors). Shows how many model calls a run makes before you start it')
    .argument('<agent>')
    .option('--agree', 'agree on the list as the agent wrote it, or as changed by --bar, --blocking, --not-blocking, --drop or --file')
    .option('--file <path>', 'agree on a list of your own (JSON, the shape --json prints under "draft" or "set")')
    .option('--bar <id=percent>', 'how often a behavior must hold, like B2=90; repeat for more', collect)
    .option('--blocking <id>', 'this one blocks the launch; repeat for more', collect)
    .option('--not-blocking <id>', 'this one does not; repeat for more', collect)
    .option('--drop <id>', 'take it off the list; the product stays as it is; repeat for more', collect)
    .option('--changes <note>', 'send the list back with what to change')
    .option('--run', 'what a run makes: the number of model calls; with --yes, make it')
    .option('--runs <n>', 'with --run: times per example, 1 to 10 (3 unless set; fewer is only a quick look)')
    .option('--yes', 'with --run: start it')
    .option('--stop', 'stop the run under way')
    .option('--send', 'send what is under its bar to the agent, with failed examples')
    .option('--cut <id>', 'too unreliable: off the list, and the agent removes the feature behind it')
    .option('--note <text>', 'with --send or --cut: a note to the agent')
    .option('--ask', 'turn the checks on for an agent that has started already')
    .option('--off', 'turn them off for this agent: nothing is held by them')
    .option('--json', 'print it as JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const { behaviorMarkdown } = await import('./behavior.js');
      const post = (what, body = {}) => api('POST', `/agents/${a.id}/behavior/${what}`, body);
      const edits = {};
      const edit = (id, o) => (edits[id.toUpperCase()] = { ...edits[id.toUpperCase()], ...o });
      for (const s of opts.bar ?? []) {
        const m = /^(b\d+)=(\d+(?:\.\d+)?)%?$/i.exec(s);
        if (!m) throw new Error('--bar takes a behavior and a percent, like B2=90');
        edit(m[1], { bar: Number(m[2]) });
      }
      for (const id of opts.blocking ?? []) edit(id, { blocking: true });
      for (const id of opts.notBlocking ?? []) edit(id, { blocking: false });
      for (const id of opts.drop ?? []) edit(id, { drop: true });
      if (opts.ask) await post('ask');
      if (opts.off) {
        await post('off');
        return console.log(`${green('✓')} Behavior checks are off for ${bold(a.name)}`);
      }
      if (opts.changes) await post('changes', { note: opts.changes });
      if (opts.stop) await post('stop');
      if (opts.cut) await post('cut', { id: opts.cut.toUpperCase(), note: opts.note });
      if (opts.send) await post('send', { note: opts.note });
      if (opts.agree || opts.file || Object.keys(edits).length) {
        const own = opts.file ? JSON.parse(fs.readFileSync(opts.file, 'utf8')) : undefined;
        if (own && Object.keys(edits).length) throw new Error('Change the list in your file, or with --bar, --blocking, --not-blocking and --drop: not both');
        await post('agree', { set: own, edits: { behaviors: edits } });
        console.error(`${green('✓')} Agreed on how ${bold(a.name)} should behave`);
      }
      let v = await api('GET', `/agents/${a.id}/behavior`);
      if (opts.run) {
        if (!v.set) throw new Error('Agree on the behaviors first (--agree)');
        const { countOf } = await import('./behavior.js');
        const runs = opts.runs ? Number(opts.runs) : v.runs;
        const n = countOf(v.set, runs);
        const what = `${n.examples} examples, ${runs} times each: ${n.product} runs of the product${n.grading ? ` and ${n.grading} grading calls` : ''}`;
        if (!opts.yes) return console.log(`${what}.\nNothing was run. Start it: agentmgr behavior ${a.slug ?? a.id} --run${opts.runs ? ` --runs ${runs}` : ''} --yes`);
        await post('run', { runs, calls: n.product + n.grading });
        process.stderr.write(`Running ${what}\n`);
        do {
          await new Promise((r) => setTimeout(r, 1000));
          v = await api('GET', `/agents/${a.id}/behavior`);
          if (process.stderr.isTTY && v.running) process.stderr.write(`\r${v.running.done} of ${v.running.total} `);
        } while (v.running);
        if (process.stderr.isTTY) process.stderr.write('\r');
        if (v.hold) process.exitCode = 1;
      }
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      process.stdout.write(behaviorMarkdown(v));
      if (v.status === 'review') console.log(dim(`\nAgree: agentmgr behavior ${a.slug ?? a.id} --agree   (change it with --bar B1=90, --blocking B2 or --drop B3, or send it back with --changes "…")`));
      else if (v.set && !v.running && !v.result) console.log(dim(`\nCheck it: agentmgr behavior ${a.slug ?? a.id} --run`));
    });

  program
    .command('firstuse')
    .description('First use: another agent tries what this one built as someone who has never seen it, from a clean copy, and says whether they could use it and where they got stuck')
    .argument('<agent>')
    .option('--run', 'have it tried now (it runs on this computer, in a session you can watch)')
    .option('--task <text>', 'with --run: what to get done with it (the main thing it is for, unless set)')
    .option('--wait', 'with --run: wait for the report; the exit code is 1 when they could not use it')
    .option('--stop', 'stop the one trying it')
    .option('--send', 'send what stood in the way to the agent')
    .option('--note <text>', 'with --send: a note to the agent')
    .option('--accept', 'it is fine as it is: nothing is held by it')
    .option('--auto <on|off>', 'try it by itself when the agent says it is done')
    .option('--json', 'print it as JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const { firstUseMarkdown } = await import('./firstuse.js');
      const post = (what, body = {}) => api('POST', `/agents/${a.id}/firstuse/${what}`, body);
      if (opts.auto && !['on', 'off'].includes(opts.auto)) throw new Error('--auto is on or off');
      if ((opts.task || opts.wait) && !opts.run) throw new Error('--task and --wait go with --run');
      if (opts.auto) await post('auto', { on: opts.auto === 'on' });
      if (opts.stop) await post('stop');
      if (opts.accept) await post('seen', { accept: true });
      if (opts.send) await post('send', { note: opts.note });
      if (opts.run) await post('run', { task: opts.task });
      let v = await api('GET', `/agents/${a.id}/firstuse`);
      if (opts.run) {
        console.error(`${green('✓')} ${bold(v.running?.name ?? 'Another agent')} is trying ${bold(a.name)}${opts.wait ? '' : dim(`   (see it: agentmgr attach ${v.running?.name ?? ''})`)}`);
        const { testerId } = v.running ?? {};
        while (opts.wait && v.running) {
          await new Promise((r) => setTimeout(r, 2000));
          v = await api('GET', `/agents/${a.id}/firstuse`);
        }
        if (opts.wait && (v.last?.testerId !== testerId || ['stuck', 'needs', 'failed'].includes(v.last.verdict))) process.exitCode = 1;
      }
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      if (opts.run && !opts.wait) return;
      process.stdout.write(firstUseMarkdown(v));
      if (!v.last && !v.running) console.log(dim(`\nTry it: agentmgr firstuse ${a.slug ?? a.id} --run`));
      else if (v.last && !v.running && (v.last.problems.length || v.last.needs.length)) console.log(dim(`\nTo the agent: agentmgr firstuse ${a.slug ?? a.id} --send`));
    });

  program
    .command('acceptance')
    .description('What done means for an agent: the points its work is checked against. The agent drafts them in its spec; you edit and agree; the review scorecard then reports each one as met, not met or not verified')
    .argument('<agent>')
    .option('--agree', 'agree on the points (as the agent wrote them, or as changed by the options below)')
    .option('--add <text>', 'add a point; repeat for more', collect)
    .option('--remove <n>', 'take out point n; repeat for more', collect)
    .option('--set <n=text>', 'reword point n; repeat for more', collect)
    .option('--skip', 'stop waiting: the agent goes ahead with the criteria in its own spec')
    .option('--check', 'score the work against the agreed points now (a separate model call)')
    .option('--json', 'print it as JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      let v = await api('GET', `/agents/${a.id}/acceptance`);
      const edits = opts.add?.length || opts.remove?.length || opts.set?.length;
      if (opts.skip) {
        await api('POST', `/agents/${a.id}/acceptance/skip`);
        return console.log(`${green('✓')} Not waiting any more; ${bold(a.name)} goes ahead with its own criteria`);
      }
      if (edits || opts.agree) {
        const points = (v.status === 'agreed' ? v.points.map((p) => p.text) : v.draft).slice();
        const at = (n) => {
          const i = Number(n) - 1;
          if (!Number.isInteger(i) || i < 0 || i >= points.length) throw new Error(`There is no point ${n} (there are ${points.length})`);
          return i;
        };
        for (const s of opts.set ?? []) {
          const m = /^(\d+)=(.+)$/s.exec(s);
          if (!m) throw new Error('--set takes n=text, e.g. --set "2=The export has a header row"');
          points[at(m[1])] = m[2];
        }
        // Highest first, so the numbers the person gave stay right.
        for (const i of [...new Set((opts.remove ?? []).map(at))].sort((x, y) => y - x)) points.splice(i, 1);
        points.push(...(opts.add ?? []));
        await api('POST', `/agents/${a.id}/acceptance/agree`, { points });
        v = await api('GET', `/agents/${a.id}/acceptance`);
        console.error(`${green('✓')} Agreed on ${v.points.length} point${v.points.length === 1 ? '' : 's'} for ${bold(a.name)}`);
      }
      if (opts.check) {
        if (v.status !== 'agreed') throw new Error('Agree on the points first: agentmgr acceptance <agent> --agree');
        process.stderr.write(dim('Checking… (a separate model call; the agent is not interrupted)\n'));
        await api('POST', `/agents/${a.id}/docs/scorecard`);
        v = await api('GET', `/agents/${a.id}/acceptance`);
      }
      if (opts.json) console.log(JSON.stringify(v, null, 2));
      else {
        const { acceptanceMarkdown } = await import('./acceptance.js');
        process.stdout.write(`${acceptanceMarkdown(v, a.name)}\n`);
        if (v.status === 'review' || (v.status === 'none' && v.draft.length)) console.log(dim(`Agree: agentmgr acceptance ${a.slug ?? a.id} --agree   (change them with --set n=text, --remove n, --add text)`));
      }
      // For scripts: an agreed point the work does not meet.
      if (v.counts.notMet) process.exitCode = 1;
    });

  program
    .command('insights')
    .description('Insights for an agent: Why / What / How / Now in three tidy points each, then what the work is worth now against later, what kind of idea it is (a task, worth a white paper, possibly patentable) and the ways to go, preferred first (one-off Claude call)')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      process.stderr.write(dim('Thinking… (a separate Claude call; the agent is not interrupted)\n'));
      const res = await api('POST', `/agents/${a.id}/insights`);
      process.stdout.write(`${res.insights.markdown}\n`);
    });

  program
    .command('priority')
    .description('Set an agent priority: P0 urgent, P1 high, P2 normal, P3 low')
    .argument('<agent>')
    .argument('<priority>', 'P0, P1, P2 or P3')
    .action(async (ref, p) => {
      await daemon();
      const a = await resolveAgent(ref);
      const res = await api('PATCH', `/agents/${a.id}`, { priority: p });
      console.log(`${res.name}: P${res.priority}`);
    });

  program
    .command('edit')
    .description("Change an agent's name, request, project, priority, permission mode or model")
    .argument('<agent>')
    .option('-n, --name <name>', 'display name')
    .option('-i, --intent <text>', 'the request as recorded (add --tell to send it to the session too)')
    .option('--tell', 'with --intent: also tell the agent about the changed request')
    .option('--project <project>', 'move under this project (shortcut or name); "" for its own repo or folder')
    .option('--priority <P0-P3>', 'priority')
    .option('-p, --permission-mode <mode>', 'permission mode, from the next launch ("" for the default)')
    .option('-m, --model <model>', 'model, from the next launch ("" for the default)')
    .option('--budget <usd>', 'its spending limit in US dollars ("" for the default)')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const patch = Object.fromEntries(
        [['name', opts.name], ['intent', opts.intent], ['project', opts.project], ['priority', opts.priority], ['permissionMode', opts.permissionMode], ['model', opts.model], ['budgetUsd', opts.budget === undefined ? undefined : opts.budget === '' ? null : Number(opts.budget)]].filter(([, v]) => v !== undefined),
      );
      if (!Object.keys(patch).length) throw new Error('Nothing to change: give --name, --intent, --project, --priority, --permission-mode, --model or --budget');
      const res = await api('PATCH', `/agents/${a.id}`, patch);
      if (opts.tell && opts.intent) await api('POST', `/agents/${a.id}/tell`, { text: `The request changed. It is now:\n${opts.intent}` });
      console.log(`${green('✓')} ${bold(res.name)} ${dim(res.id)}  ${res.projectInfo?.name ?? ''}  P${res.priority}${res.permissionMode ? `  ${res.permissionMode}` : ''}${res.model ? `  ${res.model}` : ''}`);
      if (patch.permissionMode !== undefined || patch.model !== undefined) console.log(dim('Permission mode and model apply from its next launch.'));
    });

  program
    .command('move')
    .description('Move an agent under another project (shortcut or name); "" moves it back to its own')
    .argument('<agent>')
    .argument('<project>')
    .action(async (ref, project) => {
      await daemon();
      const a = await resolveAgent(ref);
      const res = await api('PATCH', `/agents/${a.id}`, { project });
      console.log(`${green('✓')} ${bold(res.name)} is now under ${bold(res.projectInfo?.full || res.projectInfo?.name)}`);
    });

  program
    .command('changes')
    .description("An agent's changes since its branch started: files, commits and the diff")
    .argument('<agent>')
    .option('--stat', 'files and counts only, no diff')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const c = await api('GET', `/agents/${a.id}/changes`);
      console.log(`${bold(c.name)}  ${c.branch}${c.base ? ` ← ${c.base.ref}` : ''}  ${c.commits.length} commit(s)${c.uncommitted ? yellow(`  ${c.uncommitted} uncommitted`) : ''}${c.unpushed ? yellow(`  ${c.unpushed} not pushed`) : ''}`);
      for (const f of c.files) console.log(`  ${green(`+${f.added ?? '?'}`)} ${red(`-${f.removed ?? '?'}`)}  ${f.path}${f.status !== 'modified' ? dim(` (${f.status})`) : ''}`);
      if (!c.files.length) console.log(dim('  No changes yet.'));
      if (!opts.stat && c.diff) console.log(`\n${c.diff}`);
    });

  program
    .command('comment')
    .description('Send review comments to an agent as one message: --at file:line=text (repeatable) and -m')
    .argument('<agent>')
    .option('--at <file:line=text>', 'a line comment, e.g. "src/a.js:42=Use const here"', (v, all) => [...all, v], [])
    .option('-m, --message <text>', 'an overall comment')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const comments = opts.at.map((x) => {
        const m = /^(.+?):(\d+)=(.+)$/s.exec(x);
        if (!m) throw new Error(`--at wants file:line=text, got "${x}"`);
        return { file: m[1], line: Number(m[2]), side: 'new', text: m[3] };
      });
      const r = await api('POST', `/agents/${a.id}/changes/comments`, { comments, note: opts.message ?? '' });
      console.log(`${green('✓')} sent ${r.sent} comment(s) to ${bold(a.name)}`);
    });

  program
    .command('commit')
    .description("Commit everything in an agent's worktree, new files included, as you")
    .argument('<agent>')
    .requiredOption('-m, --message <text>', 'commit message')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/changes/commit`, { message: opts.message });
      console.log(`${green('✓')} ${r.sha}  ${r.files} file(s)`);
    });

  program
    .command('pr')
    .description("Push an agent's branch and open a pull request with gh (or push to the one already open)")
    .argument('<agent>')
    .option('-t, --title <title>', 'title (default: from the commits)')
    .option('-b, --body <text>', 'description')
    .option('--draft', 'open it as a draft')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/changes/pr`, { title: opts.title ?? '', body: opts.body ?? '', draft: Boolean(opts.draft) });
      console.log(`${green('✓')} ${r.existing ? 'pushed to' : 'opened'} ${r.url ?? '(no URL printed by gh)'}`);
    });

  program
    .command('trace')
    .description('Requirement trace: each point of what done means for an agent, followed to what shows it: whether the scorecard found it met and its evidence, the checks the agent recorded for it (command, exit code, and whether it held when run again), and what is missing. Exit 1 when a point has a gap.')
    .argument('<agent>')
    .option('--full', 'the whole chain: the request and its ticket, each point with the changed code and tests its evidence names, changed files no point names, the pull request and the outcome')
    .option('--json', 'print JSON')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const route = o.full ? 'traceability' : 'trace';
      const t = await api('GET', `/agents/${a.id}/${route}`);
      if (o.json) console.log(JSON.stringify(t, null, 2));
      else console.log((await api('GET', `/agents/${a.id}/${route}?format=md`)).markdown);
      if (o.full ? t.gaps.length : t.counts.gaps) process.exitCode = 1;
    });

  // Signed work records (signedrecord.js): made by the daemon for each pull request; verified here without it.
  const signedCmd = program.command('signed').description('Signed work records: for each pull request, who asked, which agent did it, what it was allowed, checked and decided, signed by this computer so others can verify it (off until turned on)');
  signedCmd
    .command('show', { isDefault: true })
    .description("An agent's latest record in words; without an agent, the settings, this computer's key and the last records")
    .argument('[agent]')
    .option('--json', 'print it as JSON; with an agent, the signed record itself, to save as a file and hand over')
    .action(async (ref, o) => {
      await daemon();
      if (ref) {
        const a = await resolveAgent(ref);
        const v = await api('GET', `/agents/${a.id}/signed`);
        if (!v.latest) throw new Error(v.enabled ? 'No record yet: one is made when its pull request is open' : 'No record: signed work records are off (agentmgr signed on)');
        if (o.json) return console.log(JSON.stringify(await api('GET', `/signed/${v.latest.number}`)));
        if (!v.latest.good) throw new Error(`Record ${v.latest.number} was changed after it was signed`);
        const { openEnvelope, recordMarkdown } = await import('./signedrecord.js');
        const words = recordMarkdown(openEnvelope(await api('GET', `/signed/${v.latest.number}`)).statement, { terminal: true });
        console.log(`${bold(`Record ${v.latest.number}`)} ${dim(v.latest.url)}${v.latest.behind ? yellow('  the pull request has newer code') : ''}\n\n${words}`);
        return;
      }
      const v = await api('GET', '/signed');
      if (o.json) return console.log(JSON.stringify(v, null, 2));
      console.log(`Signed work records are ${v.enabled ? green('on') : `off ${dim('(agentmgr signed on)')}`}`);
      if (v.key) console.log(`This computer's key: ${v.key}`);
      for (const t of v.trusted) console.log(`${dim('trusted')} ${t.name}  ${dim(t.key)}`);
      for (const r of v.records) console.log(`  ${dim(String(r.number).padStart(4))}  ${r.at.slice(0, 16).replace('T', ' ')}  ${r.agentName}  ${r.event === 'merged' ? 'merged' : 'pull request'}  ${dim(`${r.commit.slice(0, 10)}  ${r.url}`)}`);
    });
  for (const [name, on] of [['on', true], ['off', false]]) {
    signedCmd
      .command(name)
      .description(on ? 'Make a signed record for each new commit of an agent\'s pull request, and one when it merges. Makes this computer a key the first time; nothing is sent anywhere' : 'Make no more; the ones there stay')
      .action(async () => {
        await daemon();
        const v = await api('PUT', '/signed', { enabled: on });
        console.log(on ? `${green('✓')} On. This computer's key, to give to those who verify: ${v.key}` : `${green('✓')} Off`);
      });
  }
  signedCmd
    .command('make')
    .description('Make a record of an agent\'s pull request now (none is made when nothing changed since the last)')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const before = (await api('GET', `/agents/${a.id}/signed`)).latest?.number;
      const { latest } = await api('POST', `/agents/${a.id}/signed`);
      console.log(latest.number === before ? `Nothing changed since record ${before}` : `${green('✓')} Record ${latest.number} ${dim(`(agentmgr signed show ${a.name})`)}`);
    });
  signedCmd
    .command('post')
    .description("Put an agent's latest record on its pull request, as a comment everyone who sees the pull request can read; again replaces that comment. Without --yes it only prints the comment")
    .argument('<agent>')
    .option('--yes', 'post it')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const { latest } = await api('GET', `/agents/${a.id}/signed`);
      if (!latest?.comment) throw new Error('No good record to post (agentmgr signed make)');
      if (!o.yes) return console.log(`${latest.comment}\n${dim(`Not posted. To put this on ${latest.url}: agentmgr signed post ${a.name} --yes`)}`);
      const r = await api('POST', `/agents/${a.id}/signed/post`, { number: latest.number });
      console.log(`${green('✓')} ${r.edited ? 'Replaced' : 'Posted'}: ${r.url}`);
    });
  signedCmd
    .command('verify')
    .description("Check a record: a file, - for stdin, or a pull request's address (read with gh). Good when it is signed by this computer or a key you trust, unchanged, and about the pull request's latest commit. Works without the daemon, on any computer. Exit 1 when it is not good")
    .argument('<file or url>')
    .option('--key <key>', 'the signer\'s key (ed25519:…), when it is not one trusted here')
    .option('--commit <sha>', 'the full commit it has to be about')
    .option('--json', 'print JSON')
    .action(async (what, o) => {
      const s = await import('./signedrecord.js');
      const dir = path.join(paths.home, 'signed');
      if (o.commit && !/^[0-9a-f]{40,64}$/.test(o.commit)) throw new Error('--commit takes the full commit id (git rev-parse HEAD)');
      // A key given is the only one that counts: the asker says whose record it has to be.
      const trusted = o.key ? [{ name: 'the key given', key: s.readKey(o.key).text }] : [...s.ownKeys(dir).map((k) => ({ name: 'this computer', key: k.key })), ...s.signedSettings(loadConfig()).trusted];
      let text;
      let commit = o.commit ?? null;
      let pr = null;
      if (/^https?:\/\//.test(what)) {
        pr = /^https:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+/.exec(what)?.[0];
        if (!pr) throw new Error('That is not the address of a pull request');
        const [git, { ghBin }] = [await import('./git.js'), await import('./tracker.js')];
        const j = JSON.parse(await git.run(ghBin(), ['pr', 'view', pr, '--json', 'comments,headRefOid']));
        commit ??= j.headRefOid;
        text = (j.comments ?? []).map((x) => x.body);
      } else text = [fs.readFileSync(what === '-' ? 0 : what, 'utf8')];
      const all = text.flatMap((t) => s.envelopesIn(t)).map((env) => s.verify(env, { trusted, commit, pr }));
      // Anyone can comment: one good record is enough, and a stranger's says nothing about it.
      const v = all.findLast((x) => x.ok) ?? all.findLast((x) => x.by) ?? all.at(-1);
      if (!v) throw new Error(pr ? 'No signed work record on that pull request' : 'No signed work record in it');
      if (o.json) console.log(JSON.stringify(v, null, 2));
      else {
        console.log(v.ok ? `${green('✓ Good')}: signed by ${v.by}, unchanged${commit ? ", and about this commit" : ''}` : `${red('✗ Not good')}\n${v.problems.map((p) => `  ${p}`).join('\n')}`);
        if (v.ok && !commit) console.log(dim(`  It is about commit ${v.statement.subject[0].digest.gitCommit}; --commit checks that against yours`));
        if (v.statement) console.log(`\n${s.recordMarkdown(v.statement, { terminal: true })}`);
      }
      if (!v.ok) process.exitCode = 1;
    });
  signedCmd
    .command('check')
    .description("Check this computer's whole log: every record signed, in order, none changed or missing. Exit 1 when something is wrong")
    .action(async () => {
      await daemon();
      const r = await api('GET', '/signed/check');
      console.log(r.ok ? `${green('✓')} ${r.count} record${r.count === 1 ? '' : 's'}, all signed and in order` : `${red('✗')} Record ${r.at}: ${r.why}`);
      if (!r.ok) process.exitCode = 1;
    });
  signedCmd
    .command('key')
    .description("This computer's public key, to give to those who verify its records")
    .action(async () => {
      const { ownKeys } = await import('./signedrecord.js');
      const k = ownKeys(path.join(paths.home, 'signed')).at(-1);
      if (!k) throw new Error('No key yet: it is made when you turn records on (agentmgr signed on)');
      console.log(k.key);
    });
  signedCmd
    .command('new-key')
    .description('Sign with a new key from now on (the old one was lost or seen by others); give the new one to those who verify')
    .action(async () => {
      await daemon();
      console.log(`${green('✓')} New key: ${(await api('POST', '/signed/key', {})).key}`);
    });
  signedCmd
    .command('trust')
    .description("Take a key as somebody's, so their records verify here")
    .argument('<name>')
    .argument('[key]', 'ed25519:…, as their "agentmgr signed key" prints it')
    .option('--remove', 'no longer trust the key with this name')
    .action(async (name, key, o) => {
      await daemon();
      if (o.remove) await api('DELETE', `/signed/trust/${encodeURIComponent(name)}`);
      else await api('POST', '/signed/trust', { name, key });
      console.log(`${green('✓')} ${o.remove ? `No longer trusted: ${name}` : `Records signed with ${name}'s key verify here`}`);
    });

  program
    .command('outcome')
    .description('Outcome proof: the one number an agent\'s work is for, read by a command before it merges and again some days after, against a target you agree on. Achieved, not achieved or unclear; no model decides it. Exit 1 when not achieved.')
    .argument('<agent>')
    .option('--what <text>', 'what is measured, e.g. "checkout errors a day"')
    .option('--command <cmd>', 'a read-only command that prints the number (the last number it prints counts), run from the repository root in a checkout of main')
    .option('--target <cmp>', 'the target, e.g. "< 5" or ">= 99.5"')
    .option('--days <n>', 'read again this many days after it merges (default 7)')
    .option('--agree', "agree on the agent's proposal as it is")
    .option('--measure', 'read the number now (the baseline until it merges, after that the reading after it shipped)')
    .option('--off', 'stop measuring it')
    .option('--json', 'print JSON')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      let v = await api('GET', `/agents/${a.id}/outcome`);
      if (o.off) v = await api('DELETE', `/agents/${a.id}/outcome`);
      else if (o.what || o.command || o.target || o.days || o.agree) {
        const base = v.status === 'agreed' || v.status === 'proposed' ? v : {};
        const t = o.target ? /^\s*(<=|>=|<|>|=)\s*(.+)$/.exec(o.target) : null;
        if (o.target && !t) throw new Error('The target is a comparison and a number, like "< 5"');
        v = await api('PUT', `/agents/${a.id}/outcome`, { what: o.what ?? base.what, command: o.command ?? base.command, op: t ? t[1] : base.op, target: t ? t[2] : base.target, days: o.days !== undefined ? Number(o.days) : base.days });
      }
      if (o.measure) v = await api('POST', `/agents/${a.id}/outcome/measure`);
      if (o.json) console.log(JSON.stringify(v, null, 2));
      else {
        const { outcomeMarkdown } = await import('./outcome.js');
        process.stdout.write(outcomeMarkdown(v, a.name));
        if (v.status === 'proposed') console.log(dim(`Agree: agentmgr outcome ${a.slug ?? a.id} --agree`));
      }
      if (v.verdict === 'not_achieved') process.exitCode = 1;
    });

  program
    .command('timeline')
    .description("An agent's work from its start to now as dated milestones: each ask closed (with the files it changed, its commits and the agent's last word on it) and each pull request opened, merged or closed. Asks that changed nothing are folded together. From its session transcripts, branch and pull requests; no model is called.")
    .argument('<agent>')
    .option('--json', 'print JSON')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (o.json) console.log(JSON.stringify(await api('GET', `/agents/${a.id}/timeline`), null, 2));
      else console.log((await api('GET', `/agents/${a.id}/timeline?format=md`)).markdown);
    });

  program
    .command('understand')
    .description("Understanding check: two or three questions about what an agent's changes do (what happens on a failure, an empty input, what else depends on it), to answer before you approve them. Without --answers it prints the questions only; the answers come with --answers (one-off model call).")
    .argument('<agent>')
    .option('--answers', 'print the answers and where to read them')
    .option('--again', 'write new questions from the changes as they are now')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      let u = a.docs?.understanding;
      if (!u?.data?.questions?.length || o.again || (a.brief?.updatedAt && u.at && Date.parse(a.brief.updatedAt) > Date.parse(u.at))) {
        process.stderr.write(dim('Writing the questions from its changes… (a separate model call; the agent is not interrupted)\n'));
        u = (await api('POST', `/agents/${a.id}/docs/understanding`)).docs.understanding;
      }
      u.data.questions.forEach((x, i) => console.log(`${bold(`${i + 1}.`)} ${x.q}`));
      if (!o.answers) return console.log(dim(`\nAnswer them first, then: agentmgr understand ${a.id} --answers`));
      console.log('');
      u.data.questions.forEach((x, i) => console.log(`${bold(`${i + 1}.`)} ${x.answer}${x.why ? dim(` ${x.why}`) : ''}${x.file ? dim(`\n   read: ${x.file}${x.head ? ` ${x.head}` : ''}`) : ''}`));
    });

  program
    .command('glance')
    .description('Every agent on one line, grouped by what it needs from you: needs you now (a prompt, a question it stopped at, a sign-in, an error, stuck), to fix (failing checks, changes requested, a conflict, blocked), to review, to answer (questions asked without stopping), working, to follow up, to tidy up, and idle; each with why. Exit 1 when something needs you now or is to fix.')
    .option('-a, --all', 'list the idle agents too')
    .option('-o, --out <file>', 'write it as Markdown to a file')
    .option('--json', 'print JSON')
    .action(async (o) => {
      await daemon();
      const g = await api('GET', `/glance${o.all ? '?all=1' : ''}`);
      if (o.json) return console.log(JSON.stringify(g, null, 2));
      if (o.out) {
        fs.writeFileSync(o.out, `${g.markdown}\n`);
        console.log(`${green('✓')} written to ${o.out}`);
      } else {
        console.log(bold(g.line));
        const tone = { act: red, fix: yellow, review: cyan, answer: cyan, working: green, follow: yellow, tidy: dim, quiet: dim };
        const label = { act: 'Needs you now', fix: 'To fix', review: 'To review', answer: 'To answer', working: 'Working', follow: 'Follow up', tidy: 'Tidy up', quiet: 'Idle' };
        for (const key of Object.keys(label)) {
          const list = g.items.filter((i) => i.group === key);
          if (!list.length) continue;
          if (key === 'quiet' && !o.all) {
            console.log(dim(`\n${list.length} idle (agentmgr glance --all to list them)`));
            continue;
          }
          console.log(`\n${tone[key](label[key])} ${dim(`(${list.length})`)}`);
          for (const i of list) console.log(`  ${bold(i.name)} ${dim(i.id)}${i.project ? dim(`  ${i.project}`) : ''}\n    ${i.why.slice(0, 3).join(dim(' · '))}`);
        }
      }
      if (g.counts.act || g.counts.fix) process.exitCode = 1;
    });

  program
    .command('read-first')
    .description('Finished work waiting for your review, the pieces that need reading most first: each with a level (read closely, look, skim), the reasons from what the app measured (high-risk files, the scorecard, checks, whether the tests notice a mistake, what was left out, risks not checked, its own confidence, size), and where to start. Exit 1 when something is to be read closely.')
    .option('--reviewed <agent>', 'you have reviewed this one: it leaves the queue until the agent changes its work again')
    .option('--reviewed-older <days>', 'mark every one finished more than this many days ago as reviewed')
    .option('--json', 'print JSON')
    .action(async (o) => {
      await daemon();
      if (o.reviewed) {
        const a = await resolveAgent(o.reviewed);
        await api('POST', '/read-first/reviewed', { agent: a.id });
        console.log(`${green('✓')} ${bold(a.name)} marked as reviewed`);
      }
      if (o.reviewedOlder) console.log(`${green('✓')} ${(await api('POST', '/read-first/reviewed', { olderThanDays: Number(o.reviewedOlder) })).marked} marked as reviewed`);
      const { items } = await api('GET', '/read-first');
      if (o.json) return console.log(JSON.stringify(items, null, 2));
      if (!items.length) return console.log(dim('No finished work is waiting for review.'));
      const tone = { close: red, look: yellow, skim: green };
      const word = { close: 'read closely', look: 'look', skim: 'skim' };
      for (const it of items) {
        console.log(`${tone[it.level](word[it.level].padEnd(12))} ${String(it.score).padStart(3)}  ${bold(it.name)} ${dim(it.agentId)}${it.project ? dim(`  ${it.project}`) : ''}`);
        for (const r of it.reasons.slice(0, 4)) console.log(`    - ${r.text}`);
        for (const c of it.calm) console.log(dim(`    + ${c}`));
        if (it.start.length) console.log(dim(`    start with: ${it.start.join(', ')}`));
        console.log(dim(`    agentmgr changes ${it.agentId}${it.pr ? `  ·  ${it.pr.url}` : ''}`));
      }
      if (items.some((it) => it.level === 'close')) process.exitCode = 1;
    });

  program
    .command('weekly')
    .description("Weekly summary for management (or --month, --quarter): a period's work and achievements on one page. The week in one line, highlights, what was merged and finished by project, bugs fixed, the numbers against the week before, estimated value, how the merged work held up, what is in progress and what is blocked. Work that is kept private is listed without a description. A draft: nothing is sent.")
    .option('--current', 'the period so far (default: the one that just ended)')
    .option('--month', 'the month instead of the week')
    .option('--quarter', 'the quarter instead of the week')
    .option('--save', 'also write it to the reports folder (~/.agentmanager/reports/weekly-<monday>.md)')
    .option('-o, --out <file>', 'write it to this file')
    .option('--json', 'print the facts as JSON')
    .action(async (o) => {
      await daemon();
      const kind = o.quarter ? 'quarter' : o.month ? 'month' : 'week';
      const r = o.save ? await api('POST', '/weekly/save', { kind, current: Boolean(o.current) }) : await api('GET', `/weekly?kind=${kind}${o.current ? '&current=1' : ''}`);
      if (o.out) fs.writeFileSync(o.out, `${r.markdown}\n`);
      if (o.json) return console.log(JSON.stringify(r.facts, null, 2));
      console.log(r.markdown);
      if (o.save) process.stderr.write(dim(`\nSaved as ${r.file}\n`));
      if (o.out) process.stderr.write(dim(`\nWritten to ${o.out}\n`));
    });

  program
    .command('my-review')
    .description("Your performance self review for a year, a half or a quarter: accomplishments and contributions, roadblocks and solutions, the areas beyond the code (architecture and design, communication, collaboration and mentoring, goals and impact, or your form's own), company values, strengths and development areas, and an overall rating, from your commits in every repository, your GitHub pull requests, issues and discussions, the app's record and other computers' facts. Set your company values, rating scale, commit emails and folders with the options below (kept in config.json). A draft: nothing is sent.")
    .option('-p, --period <key>', 'the period: 2026, 2026-H2 or 2026-Q4 (default: the last year)')
    .option('--draft', 'word a first draft on your own engine (one call; takes a few minutes)')
    .option('--values <file>', 'your company values, one a line ("Name: what it means"), from a file')
    .option('--scale <levels>', 'your rating scale, best first, comma separated ("Exceeds,Meets,Below")')
    .option('--next-level <level>', 'the level you aim for next, a rating or a role ("Staff engineer"); the gaps are measured against it; "none" for the top of your scale')
    .option('--beyond <file>', "what you did that the code can't show, one a line, the kind first (\"initiative: …\", \"blog: …\", \"talk: …\", \"mentoring: …\"), from a file; an empty file for none")
    .option('--gaps', 'print only what stands between the record and the next level, and your reminders')
    .option('--remind <text>', 'a reminder toward the next level (with --on), shown in Today from three days before')
    .option('--on <date>', 'the day for --remind, like 2027-01-15 (default: in a month)')
    .option('--reminder-done <id>', 'mark a reminder done')
    .option('--areas <file>', 'what else your review weighs beyond the code, one a line ("Name: what it covers"), from a file; an empty file for none, "default" for the default ones')
    .option('--skills <paths>', 'skills shared for writing reviews to follow: SKILL.md files or folders, comma separated; "none" to stop')
    .option('--emails <list>', 'the emails you commit with, comma separated (default: git user.email)')
    .option('--github-users <list>', 'your GitHub logins, comma separated (default: the one gh is signed in as)')
    .option('--folders <list>', 'more folders to look in for repositories, comma separated')
    .option('--no-github', 'do not ask GitHub for your commits and pull requests')
    .option('--export <file>', "write this computer's facts for the period to a file, to add on another computer")
    .option('--add <file>', "add facts exported on another computer")
    .option('--save', 'also write it to ~/.agentmanager/self-review/self-review-<period>.md')
    .option('-o, --out <file>', 'write it to this file')
    .option('--json', 'print the totals as JSON')
    .action(async (o) => {
      await daemon();
      const change = {};
      if (o.values) change.values = fs.readFileSync(o.values, 'utf8');
      if (o.scale) change.scale = o.scale.split(',').map((x) => x.trim()).join('\n');
      if (o.nextLevel) change.nextLevel = o.nextLevel === 'none' ? '' : o.nextLevel;
      if (o.beyond) change.beyond = fs.readFileSync(o.beyond, 'utf8');
      if (o.areas) change.areas = o.areas === 'default' ? null : fs.readFileSync(o.areas, 'utf8');
      if (o.skills) change.skills = o.skills === 'none' ? 'none' : o.skills.split(',').map((x) => x.trim()).join('\n');
      if (o.emails) change.emails = o.emails;
      if (o.githubUsers) change.githubUsers = o.githubUsers;
      if (o.folders) change.folders = o.folders;
      if (o.github === false) change.github = false;
      if (Object.keys(change).length) await api('PUT', '/self-review/settings', change);
      if (o.add) {
        const v = await api('POST', '/self-review/others', JSON.parse(fs.readFileSync(o.add, 'utf8')));
        process.stderr.write(dim(`Added. Facts from: ${v.others.map((x) => x.machine).join(', ')}\n`));
      }
      if (o.remind) {
        const on = o.on || new Date(Date.now() + 30 * 86_400_000).toLocaleDateString('en-CA');
        await api('POST', '/self-review/reminders', { action: o.remind, due: on });
        return console.log(`${green('✓')} reminding you on ${on}: Today shows it from three days before`);
      }
      if (o.reminderDone) {
        await api('POST', `/self-review/reminders/${encodeURIComponent(o.reminderDone)}`, { done: true });
        return console.log(`${green('✓')} done`);
      }
      const period = o.period || (await api('GET', '/self-review')).defaultPeriod;
      if (o.gaps) {
        const r = await api('GET', `/self-review/report?period=${encodeURIComponent(period)}`);
        if (o.json) return console.log(JSON.stringify({ period: r.period, target: r.target, gaps: r.gaps, reminders: r.reminders }, null, 2));
        console.log(bold(`To reach ${r.target} (${r.period.label})`));
        if (!r.gaps.length) console.log(dim('  Nothing in the record falls short of it.'));
        for (const g of r.gaps) {
          console.log(`  ${g.kind ? cyan('beyond') : yellow('record')} ${g.gap}.\n         ${dim(g.action)}`);
          (g.steps ?? []).forEach((x, i) => console.log(`         ${i + 1}. ${x}`));
        }
        const open = r.reminders.filter((x) => !x.done);
        console.log(bold('\nReminders'));
        if (!open.length) console.log(dim('  None. agentmgr my-review --remind "<what>" --on <date>'));
        for (const x of open) {
          console.log(`  ${x.due}  ${x.action}  ${dim(`${x.id}${x.gap ? ` · ${x.gap}` : ''}`)}`);
          (x.steps ?? []).forEach((y, i) => console.log(`              ${i + 1}. ${y}`));
        }
        return;
      }
      if (o.export) {
        fs.writeFileSync(o.export, JSON.stringify(await api('GET', `/self-review/facts?period=${encodeURIComponent(period)}`)));
        return process.stderr.write(dim(`This computer's facts for ${period} written to ${o.export}. On the other computer: agentmgr my-review --add ${path.basename(o.export)}\n`));
      }
      if (o.draft) {
        process.stderr.write(dim('Writing a first draft on your engine; this takes a few minutes…\n'));
        await api('POST', '/self-review/draft', { period });
        for (;;) {
          await new Promise((r) => setTimeout(r, 5000));
          const r = await api('GET', `/self-review/report?period=${encodeURIComponent(period)}`);
          if (!r.writing) {
            if (r.error) throw new Error(`Not drafted: ${r.error}`);
            break;
          }
        }
      }
      const r = o.save ? await api('POST', '/self-review/save', { period }) : await api('GET', `/self-review/report?period=${encodeURIComponent(period)}`);
      if (o.out) fs.writeFileSync(o.out, r.markdown);
      if (o.json) return console.log(JSON.stringify({ period: r.period, totals: r.totals, drafted: r.drafted }, null, 2));
      console.log(r.markdown);
      if (o.save) process.stderr.write(dim(`\nSaved as ${r.file}\n`));
      if (o.out) process.stderr.write(dim(`\nWritten to ${o.out}\n`));
    });

  program
    .command('search')
    .description('Find a word or phrase in every agent\'s work: what it was asked, said and did in its sessions, and its task, brief, documents, pull requests and reviews; closed agents too. Every word must match; "quote" a phrase.')
    .argument('<words...>', 'what to find')
    .option('-a, --agent <agent>', 'only this agent')
    .option('-p, --project <project>', 'only this project')
    .option('--json', 'print JSON')
    .action(async (words, o) => {
      await daemon();
      const q = new URLSearchParams({ q: words.join(' '), ...(o.agent ? { agent: o.agent } : {}), ...(o.project ? { project: o.project } : {}) });
      const r = await api('GET', `/search?${q}`);
      if (o.json) return console.log(JSON.stringify(r, null, 2));
      if (!r.agents.length) return console.log(dim(`Nothing found for ${r.q}.`));
      for (const a of r.agents) {
        console.log(`${bold(a.name)} ${dim(`${a.id}${a.closed ? ' · closed' : ''} · ${a.total} found`)}`);
        for (const h of a.hits) console.log(`  ${dim(`${h.label}${h.at ? ` ${h.at.slice(0, 16).replace('T', ' ')}` : ''}:`)} ${h.snippet}`);
        if (a.total > a.hits.length) console.log(dim(`  … ${a.total - a.hits.length} more: agentmgr search ${words.join(' ')} --agent ${a.id}`));
      }
      if (r.more) console.log(dim(`… and ${r.more} more agents`));
    });

  const rattleCmd = program.command('rattle').description("Rattle, Anthropic's experimental language with machine-checked proofs (off unless turned on): set it up, check an agent's proofs, read its contracts");
  rattleCmd.enablePositionalOptions();
  const printRattle = (v) => {
    console.log(`Rattle: ${v.on ? green('on') : 'off'} · compiler ${v.where === 'docker' ? 'in Docker' : 'on this computer'} · sources ${v.home}`);
    if (v.ready) console.log(v.ready.ok ? green('ready') : yellow(`not ready: ${v.ready.why}`));
  };
  rattleCmd
    .command('status', { isDefault: true })
    .description('Whether it is on, and whether its compiler is ready')
    .action(async () => {
      await daemon();
      const v = await api('GET', '/rattle');
      printRattle(v);
      if (v.where !== 'docker') return;
      const { setupState } = await import('./rattle.js');
      const s = await setupState();
      if (s.state === 'building') console.log(`${cyan('Building the compiler')} since ${s.since}\n${dim(s.tail)}`);
      if (s.state === 'failed') console.log(`${red('Building the compiler failed')}\n${s.tail}\nTry again with: agentmgr rattle setup --again`);
    });
  for (const state of ['on', 'off']) {
    rattleCmd
      .command(state)
      .description(state === 'on' ? 'Offer Rattle as a language, and check the proofs of work in it before it merges' : 'Stop: nothing is offered or checked')
      .option('--here', 'the compiler runs on this computer (x86-64 Linux), not in Docker')
      .option('--docker', 'the compiler runs in Docker (the default)')
      .option('--home <dir>', "Rattle's repository on this computer; \"\" for the default")
      .option('--bazel <path>', 'the Bazel (or Bazelisk) program, with --here; "" for the default')
      .option('--timeout <minutes>', 'the longest a proof check may take (default 60)')
      .action(async (opts) => {
        await daemon();
        printRattle(await api('PUT', '/rattle', {
          on: state === 'on',
          ...(opts.here ? { where: 'here' } : opts.docker ? { where: 'docker' } : {}),
          ...(opts.home !== undefined ? { home: opts.home ? path.resolve(expandHome(opts.home)) : null } : {}),
          ...(opts.bazel !== undefined ? { bazel: opts.bazel ? expandHome(opts.bazel) : null } : {}),
          ...(opts.timeout !== undefined ? { timeoutMin: Number(opts.timeout) } : {}),
        }));
      });
  }
  rattleCmd
    .command('setup')
    .description('Get Rattle and build its compiler in Docker, in the background: hours, once. Needs an Intel or AMD computer and 32 GB of memory for Docker')
    .option('--ref <commit>', "another commit of Anthropic's repository than the one this was written for")
    .option('--again', 'build again after a failure')
    .option('--force', 'try even when this computer does not look big enough')
    .action(async (opts) => {
      const r = await import('./rattle.js');
      const { execFileSync, spawnSync } = await import('node:child_process');
      const s = r.rattleSettings(loadConfig(), paths.home);
      if (s.where === 'here') throw new Error(`Rattle is set to run on this computer: build it there with ./bootstrap.sh in ${path.join(s.home, 'rattle')}`);
      const state = await r.setupState();
      if (state.state === 'building') return console.log(`Already building, since ${state.since}. See: agentmgr rattle`);
      if (state.state === 'built' && !opts.again) return console.log(green('The compiler is built already.'));
      if (state.state === 'failed' && !opts.again) throw new Error(`The last build failed:\n${state.tail}\nTry again with --again`);
      const fits = await r.dockerFits({ force: opts.force });
      for (const p of fits.problems) console.log(yellow(`! ${p}`));
      console.log(`Getting Rattle into ${s.home} …`);
      await r.fetchSources(s.home, opts.ref);
      console.log('Building the Linux image …');
      const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docker', 'rattle.Dockerfile');
      if (spawnSync('docker', ['build', '--platform', 'linux/amd64', '-t', r.IMAGE, '-f', file, path.dirname(file)], { stdio: 'inherit' }).status) throw new Error('The Linux image could not be built');
      if (state.state !== 'none') execFileSync('docker', ['rm', '-f', r.SETUP], { stdio: 'ignore' });
      execFileSync('docker', r.setupArgs(s.home), { stdio: 'ignore' });
      console.log(`${green('Building the compiler in the background.')} Anthropic says 4 to 6 hours on 12 cores, and it can be silent for an hour. Keep the computer awake and Docker running.\nSee how it goes with: agentmgr rattle`);
    });
  rattleCmd
    .command('bazel')
    .description('For work in Rattle: run bazel build, run or test on the module in this folder, with the compiler set up here')
    .argument('<command>', 'build, run or test')
    .argument('[args...]')
    .allowUnknownOption()
    .passThroughOptions()
    .action(async (command, args, _opts, cmd) => {
      const r = await import('./rattle.js');
      const { spawn } = await import('node:child_process');
      const crypto = await import('node:crypto');
      const s = { ...r.rattleSettings(loadConfig(), paths.home), cacheDir: path.join(paths.home, 'rattle', 'cache') };
      if (!s.on) throw new Error('Rattle is off. Turn it on with: agentmgr rattle on');
      // Commander drops a "--": what follows it is for the program, so take it from the command line.
      const raw = process.argv.slice(process.argv.indexOf(command, process.argv.indexOf('bazel')) + 1);
      let top = process.cwd();
      while (!fs.existsSync(path.join(top, 'MODULE.bazel'))) {
        if (path.dirname(top) === top) throw new Error('No MODULE.bazel here or above: a Rattle project is a Bazel module');
        top = path.dirname(top);
      }
      const name = `agentmgr-rattle-${crypto.randomBytes(5).toString('hex')}`;
      const run = r.bazelRun(s, { dir: top, command, args: raw, cache: `dev-${crypto.createHash('sha256').update(top).digest('hex').slice(0, 12)}`, name });
      const child = spawn(run.cmd, run.args, { ...run.opts, stdio: 'inherit' });
      for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
      await new Promise((resolve, reject) => {
        child.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`${run.cmd} was not found`) : e));
        child.on('close', (code) => ((process.exitCode = code ?? 1), resolve()));
      });
    });
  rattleCmd
    .command('check')
    .description("Build an agent's latest commit with all proofs on, and look for ways around them")
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const { rattleMarkdown } = await import('./rattle.js');
      await api('POST', `/agents/${encodeURIComponent(ref)}/rattle/check`, {});
      let v;
      do {
        await new Promise((r) => setTimeout(r, 1500));
        v = await api('GET', `/agents/${encodeURIComponent(ref)}/rattle`);
      } while (v.running);
      process.stdout.write(rattleMarkdown(v, { contracts: false }));
      if (!v.gate.ok) process.exitCode = 1;
    });
  rattleCmd
    .command('show')
    .description('What an agent proved: the last check, and its contracts, those that changed first')
    .argument('<agent>')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      const { rattleMarkdown } = await import('./rattle.js');
      const v = await api('GET', `/agents/${encodeURIComponent(ref)}/rattle`);
      process.stdout.write(opts.json ? `${JSON.stringify(v, null, 2)}\n` : rattleMarkdown(v));
    });
  rattleCmd
    .command('accept')
    .description('Take the checked commit as it is, though it is not fully proved; the next commit is checked again')
    .argument('<agent>')
    .argument('[note]', 'why, for the record')
    .action(async (ref, note) => {
      await daemon();
      await api('POST', `/agents/${encodeURIComponent(ref)}/rattle/accept`, { note });
      console.log('Taken as it is. Its next commit is checked again.');
    });

  const intentCmd = program.command('intent').description('Intent files (Software Design Plane L2): check one, see where an agent stands on its ids, accept the rest as they are');
  intentCmd
    .command('check')
    .description('Check an intent file against the schema, without starting anything')
    .argument('<yaml>')
    .action(async (file) => {
      const { readIntent } = await import('./intentspec.js');
      try {
        const s = readIntent(fs.readFileSync(file, 'utf8'), file);
        const req = s.elements.filter((e) => e.required).length;
        console.log(`${green('✓')} ${bold(s.id)}: ${s.goal}`);
        console.log(`  ${s.elements.length} ids, ${req} required: ${['capability', 'objective', 'invariant', 'cost'].map((k) => [k, s.elements.filter((e) => e.kind === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${n > 1 ? k.replace(/y$/, 'ie') + 's' : k}`).join(', ')}`);
        if (!s.unattended) console.log('  only a person merges it (auto_promote: false)');
        for (const w of s.warnings) console.log(yellow(`  ! ${w}`));
      } catch (e) {
        console.error(red(`✗ ${e.message.split(': ')[0]}`));
        for (const p of e.problems ?? [e.message]) console.error(`  - ${p}`);
        process.exitCode = 1;
      }
    });
  intentCmd
    .command('l2')
    .description('Run your l2 on an intent file before an agent builds it (off unless turned on): New agents shows its decision, an agent is not started when l2 cannot run on the file, and the one building starts from the design it picked')
    .argument('[state]', 'on or off; leave out to see the setting')
    .option('--command <path>', 'the l2 program, e.g. ~/l2/.venv/bin/l2 (default: l2 on the PATH); "" for the default')
    .action(async (state, opts) => {
      await daemon();
      if (state && !['on', 'off'].includes(state)) throw new Error('on or off');
      const body = { ...(state ? { on: state === 'on' } : {}), ...(opts.command !== undefined ? { command: opts.command ? expandHome(opts.command) : null } : {}) };
      const v = Object.keys(body).length ? await api('PUT', '/intent/l2', body) : await api('GET', '/intent/l2');
      console.log(`l2 on intent files: ${v.on ? green('on') : 'off'} · ${v.command ?? 'l2 on the PATH'}`);
    });
  intentCmd
    .command('show')
    .description("Where an agent's intent ids stand: shown, estimated, violated or not shown, and whether it may merge")
    .argument('<agent>')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      const v = await api('GET', `/agents/${encodeURIComponent(ref)}/intent`);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const { intentMarkdown } = await import('./intentspec.js');
      process.stdout.write(`${intentMarkdown(v, v.name)}\n`);
    });
  intentCmd
    .command('accept')
    .description('Take the required ids that are not shown as they are, so the work may merge; the agent is told')
    .argument('<agent>')
    .argument('[note]', 'why, for the record and the agent')
    .action(async (ref, note) => {
      await daemon();
      const v = await api('POST', `/agents/${encodeURIComponent(ref)}/intent/accept`, { note });
      console.log(`${green('✓')} accepted as they are: ${v.accepted.ids.join(', ')}`);
    });

  program
    .command('worklog')
    .description('Work record: pull requests opened and merged, bugs fixed, issues filed, agents finished; also appended to ~/.agentmanager/worklog.csv')
    .option('-d, --days <n>', 'the last n days (0: all time)', '30')
    .option('--summary', 'print the period as Markdown, for a review or status update')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      if (opts.summary) return console.log((await api('GET', `/worklog/summary?days=${Number(opts.days) || 0}`)).markdown);
      const v = await api('GET', `/worklog?days=${Number(opts.days) || 0}`);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const t = v.totals;
      console.log(bold(`Work record, ${v.days ? `last ${v.days} days` : 'all time'}`));
      console.log(`  PRs merged ${bold(t.prs_merged)}  opened ${t.prs_opened}${t.prs_closed ? `  closed ${t.prs_closed}` : ''}${t.merge_rate != null ? `  merge rate ${Math.round(t.merge_rate * 100)}%` : ''}${t.median_hours_to_merge != null ? `  median ${t.median_hours_to_merge} h to merge` : ''}`);
      console.log(`  bugs fixed ${bold(t.bugs_fixed)}  issues filed ${t.issues_filed}  agents finished ${t.agents_finished}`);
      for (const e of v.events.slice(0, 15)) console.log(dim(`  ${e.date.slice(0, 10)}  ${e.event.replace('_', ' ').padEnd(14)} ${truncate(e.title, 60)}${e.link ? `  ${e.link}` : ''}`));
      console.log(dim(`\n  ${v.files.events}\n  ${v.files.weekly}`));
    });

  program
    .command('stats')
    .description('Results across agents: merge rate, time to a first PR and to merge, cost per merged PR, by engine and model')
    .option('-d, --days <n>', 'agents created in the last n days (0: all)', '30')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const st = await api('GET', `/stats?days=${Number(opts.days) || 0}`);
      if (opts.json) return console.log(JSON.stringify(st, null, 2));
      const t = st.total;
      const pct = (r) => (r == null ? '—' : `${Math.round(r * 100)}%`);
      const hrs = (h) => (h == null ? '—' : `${h}h`);
      const m = (n) => (n == null ? '—' : `$${n.toFixed(2)}`);
      console.log(`${bold(`Last ${st.days || 'all'} days`)}: ${t.agents} agents, ${t.withPr} opened a PR, ${t.merged} merged, ${t.closed} closed, ${t.open} open`);
      console.log(`merge rate ${bold(pct(t.mergeRate))} · median to first PR ${hrs(t.medianHoursToPr)} · to merge ${hrs(t.medianHoursToMerge)} · ${m(t.costPerMerged)} per merged PR (${m(t.cost)} in all)`);
      for (const [title, rows] of [['By engine and model', st.byEngine], ['By source', st.bySource]]) {
        console.log(`\n${bold(title)}`);
        for (const r of rows) console.log(`  ${r.key.padEnd(24)} ${String(r.agents).padStart(4)} agents  ${String(r.merged).padStart(3)} merged  ${pct(r.mergeRate).padStart(4)}  ${m(r.costPerMerged)}/merged`);
      }
    });

  const issuesCmd = program.command('issues').description('Jira and Linear issues: the ones proposed for agents, and the ones agents work on, waiting for your review first');
  issuesCmd
    .command('ls', { isDefault: true })
    .description('Issues not started and waiting for your review (--all for the rest)')
    .option('--all', 'also the ones agents are still on and the finished ones')
    .option('--markdown', 'print a Markdown table, to paste')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', '/issues');
      const rows = opts.all ? v.rows.filter((r) => r.group !== 'removed') : v.rows.filter((r) => r.group === 'you' || r.group === 'new');
      if (opts.json) return console.log(JSON.stringify({ ...v, rows }, null, 2));
      if (opts.markdown) return console.log(issuesMarkdown(rows));
      if (!rows.length) return console.log(dim(opts.all ? 'No agents work on Jira or Linear issues.' : 'Nothing to start or review. --all shows the rest.'));
      for (const r of rows) {
        const pr = r.pr ? `  PR #${r.pr.number ?? '?'}` : '';
        console.log(`${bold(r.key.padEnd(10))} ${r.jira?.status ? dim(`[${r.jira.status}] `) : ''}${truncate(r.title ?? '', 60)}`);
        if (r.synopsis) console.log(dim(`  ${truncate(r.synopsis, 110)}`));
        console.log(`  ${r.group === 'you' || r.group === 'new' ? yellow(r.note) : r.note}${pr}  ${dim(r.agent ? `agent ${r.agent.name} (${r.agent.id})` : `start: agentmgr issues start ${r.key}`)}`);
      }
      const others = v.rows.filter((r) => r.group !== 'removed').length - rows.length;
      if (others) console.log(dim(`\n${others} more with agents still on them or finished: --all`));
      if (!v.jira.signedIn) console.log(dim('Jira status needs your site, email and API token: Settings → Jira.'));
    });
  issuesCmd
    .command('propose')
    .description('Propose an issue for an agent, to start when ticked (the assistant does this when you pick)')
    .argument('<request...>', '[@project] "<issue link> <what to do>"')
    .option('-r, --repo <url>', 'the repository, when no project fits')
    .action(async (words, opts) => {
      await daemon();
      const project = words[0]?.startsWith('@') ? words.shift().slice(1) : null;
      const p = await api('POST', '/issues/proposed', { intent: words.join(' '), project, repo: opts.repo });
      console.log(`${green('+')} ${bold(p.key)} proposed${p.project ? ` in @${p.project}` : ''}: start it under Jira, Not started, or agentmgr issues start ${p.key}`);
    });
  issuesCmd
    .command('start')
    .description('Start agents for proposed issues')
    .argument('<keys...>', 'issue keys, e.g. OPS-7 OPS-9')
    .action(async (keys) => {
      await daemon();
      const r = await api('POST', '/issues/start', { keys });
      for (const x of r.started) console.log(`${green('✓')} ${bold(x.key)} → agent ${x.agent.name} (${x.agent.id})`);
      for (const x of r.failed) console.log(`${red('!')} ${bold(x.key)}: ${x.reason}`);
    });
  issuesCmd
    .command('dismiss')
    .description('Take proposed issues off the list; they are not proposed again')
    .argument('<keys...>')
    .action(async (keys) => {
      await daemon();
      const r = await api('POST', '/issues/dismiss', { keys });
      console.log(`${r.dismissed} dismissed`);
    });
  issuesCmd
    .command('set')
    .description('Your action on issues, kept across restarts and updates: assign (start an agent), skip, done, remove, or clear')
    .argument('<action>', 'assign | skip | done | remove | clear')
    .argument('<keys...>', 'issue keys, e.g. OPS-7 OPS-9')
    .action(async (action, keys) => {
      await daemon();
      const r = await api('POST', '/issues/action', { keys, action: action === 'clear' ? null : action });
      for (const x of r.started) console.log(`${green('✓')} ${bold(x.key)} → agent ${x.agent.name} (${x.agent.id})`);
      if (r.set.length) console.log(`${green('✓')} ${r.set.join(', ')}: ${action === 'clear' ? 'cleared' : action}`);
      for (const x of r.failed) console.log(`${red('!')} ${bold(x.key)}: ${x.reason}`);
    });

  program
    .command('dates')
    .description("A project's commitment dates (code complete, RC, GA): how far each is, what is still open, and the reminders. With dates: set them")
    .argument('[project]', 'a project shortcut or name (default: every project with dates)')
    .option('--cc <date>', 'code complete, as YYYY-MM-DD ("none" clears it)')
    .option('--rc <date>', 'release candidate')
    .option('--ga <date>', 'GA')
    .option('--reached <stage>', 'mark a date as met: cc, rc or ga')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      const stage = { cc: 'codeComplete', rc: 'rc', ga: 'ga' };
      const date = (v) => (v === undefined ? undefined : /^(none|clear|-)$/i.test(v) ? null : v);
      const set = Object.fromEntries(Object.entries({ codeComplete: date(opts.cc), rc: date(opts.rc), ga: date(opts.ga) }).filter(([, v]) => v !== undefined));
      if ((Object.keys(set).length || opts.reached) && !ref) throw new Error('Name the project: agentmgr dates <project> --cc 2026-12-01');
      if (Object.keys(set).length) await api('PUT', `/milestones/${encodeURIComponent(ref)}`, set);
      if (opts.reached) {
        if (!stage[opts.reached]) throw new Error('--reached takes cc, rc or ga');
        await api('POST', `/milestones/${encodeURIComponent(ref)}/reach`, { stage: stage[opts.reached] });
      }
      const v = await api('GET', '/milestones');
      const r = String(ref ?? '').replace(/^@/, '').toLowerCase();
      const list = v.projects.filter((p) => !r || p.shortcut === r || p.name.toLowerCase() === r);
      if (opts.json) return console.log(JSON.stringify(list, null, 2));
      if (!list.length) return console.log(dim(ref ? `No dates for ${ref}. Set them: agentmgr dates ${ref} --cc 2026-12-01 --rc 2026-12-10 --ga 2026-12-20` : 'No dates yet. Set them: agentmgr dates <project> --cc 2026-12-01 --rc 2026-12-10 --ga 2026-12-20'));
      const color = { late: red, 'at-risk': yellow, 'on-track': green, reached: dim };
      for (const p of list) {
        console.log(`\n${bold(p.name)} ${dim(`@${p.shortcut}`)}`);
        for (const s of p.stages) {
          console.log(`  ${s.label.padEnd(18)} ${s.date}  ${color[s.status](s.status.replace('-', ' ').padEnd(8))} ${s.words}`);
          for (const i of s.checklist) if (i.auto ? !i.ok : !i.done) console.log(dim(`      ${i.auto ? '•' : '☐'} ${i.text}`));
        }
      }
    });

  program
    .command('decisions')
    .description('The decision log: what was decided on each project and why (from plan reviews, your answers and design docs)')
    .argument('[project]', 'only this project')
    .option('--md', 'print it as Markdown')
    .option('--add <title>', 'add one of your own (with --decision, and --why)')
    .option('--decision <text>')
    .option('--why <text>')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      if (opts.add) {
        if (!ref || !opts.decision) throw new Error('agentmgr decisions <project> --add "<the question>" --decision "<what was decided>" [--why "<why>"]');
        await api('POST', '/decisions', { project: ref, title: opts.add, decision: opts.decision, why: opts.why });
        return console.log(`${green('✓')} added to the decision log`);
      }
      const all = await api('GET', '/decisions');
      const r = String(ref ?? '').replace(/^@/, '').toLowerCase();
      const key = ref ? all.projects.find((p) => p.name.toLowerCase() === r)?.key ?? (await api('GET', '/projects')).find((p) => p.shortcut === r)?.key : null;
      if (ref && !key) return console.log(dim(`No decisions recorded for ${ref}.`));
      if (opts.md) return console.log(await (await fetch(`${BASE}/api/decisions?format=markdown&project=${encodeURIComponent(key ?? '')}`)).text());
      const items = all.items.filter((i) => !key || i.project.key === key);
      if (opts.json) return console.log(JSON.stringify(items, null, 2));
      if (!items.length) return console.log(dim('No decisions recorded yet.'));
      for (const i of items) {
        console.log(`${bold(i.title)}${i.superseded ? dim(' (replaced since)') : ''}`);
        console.log(`  ${i.decision}${i.why ? dim(`  because: ${i.why}`) : ''}`);
        console.log(dim(`  ${i.project.name} · ${i.kindLabel}${i.agentName ? ` · ${i.agentName}` : ''} · ${String(i.at).slice(0, 10)}`));
      }
    });

  program
    .command('debt')
    .description("The tech debt radar: a project's files that change often and are hard to read, from git and the files (no model call)")
    .argument('[project]', 'only this project')
    .option('-s, --scan', 'scan the repository again now')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      if (opts.scan && !ref) throw new Error('Name the project to scan: agentmgr debt <project> --scan');
      let v = opts.scan ? await api('POST', `/debt/${encodeURIComponent(ref)}/scan`, {}) : await api('GET', '/debt');
      const r = String(ref ?? '').replace(/^@/, '').toLowerCase();
      const mine = () => v.projects.filter((p) => !r || p.shortcut === r || p.name.toLowerCase() === r);
      for (let i = 0; opts.scan && mine().some((p) => p.scanning) && i < 300; i++) {
        await new Promise((res) => setTimeout(res, 1000));
        v = await api('GET', '/debt');
      }
      if (opts.json) return console.log(JSON.stringify(mine(), null, 2));
      const list = mine().filter((p) => ref || p.at);
      if (!list.length) return console.log(dim('Nothing scanned yet. Scan a project: agentmgr debt <project> --scan'));
      for (const p of list) {
        console.log(`\n${bold(p.name)} ${dim(`@${p.shortcut}  ${p.error ? `couldn't scan: ${p.error}` : p.at ? `${p.commits} commits in ${p.days} days` : p.hasRepo ? 'not scanned yet (--scan)' : 'no local repository yet'}`)}`);
        for (const h of p.spots) console.log(`  ${String(h.score).padStart(3)}  ${h.file}\n       ${dim(h.reasons.join(' · '))}`);
        if (p.at && !p.error && !p.spots.length) console.log(dim('  No hot spots.'));
      }
    });

  program
    .command('feedback')
    .description("What the people who use it report, grouped; one said by two or more is proposed for the backlog (no model call)")
    .argument('<project>', 'the project')
    .argument('[file]', 'add reports from a file (text, CSV or JSON export); - reads them from stdin')
    .option('--from <source>', 'where they came from (support, App Store…)')
    .option('--github', "bring in the open GitHub issues with the feedback label")
    .option('--add <n>', 'add proposal n to the backlog')
    .option('--json', 'print JSON')
    .action(async (ref, file, opts) => {
      await daemon();
      const enc = encodeURIComponent(ref);
      if (file) {
        const text = file === '-' ? await new Promise((res) => { let t = ''; process.stdin.on('data', (d) => (t += d)).on('end', () => res(t)); }) : fs.readFileSync(file, 'utf8');
        const r = await api('POST', `/feedback/${enc}`, { text, name: file === '-' ? '' : path.basename(file), source: opts.from ?? '' });
        console.log(`${green('✓')} ${r.added} added${r.skipped ? dim(`, ${r.skipped} already there`) : ''}`);
      }
      if (opts.github) {
        const r = await api('POST', `/feedback/${enc}/github`, {});
        console.log(`${green('✓')} ${r.found} open issues labelled "${r.label}", ${r.added} new`);
      }
      const v = await api('GET', '/feedback');
      const r = String(ref).replace(/^@/, '').toLowerCase();
      const p = v.projects.find((x) => x.shortcut === r || x.name.toLowerCase() === r || x.key === ref);
      if (!p) throw new Error(`No project matches "${ref}"`);
      if (opts.add) {
        const g = p.proposed[Number(opts.add) - 1];
        if (!g) throw new Error(`No proposal ${opts.add}: there are ${p.proposed.length}`);
        await api('POST', `/feedback/${enc}/queue`, { key: g.key });
        return console.log(`${green('✓')} in the backlog: ${g.title}`);
      }
      if (opts.json) return console.log(JSON.stringify(p, null, 2));
      console.log(`\n${bold(p.name)} ${dim(`${p.reports} reports · proposed when ${v.minReports} or more say it`)}`);
      p.proposed.forEach((g, i) => {
        console.log(`  ${String(i + 1).padStart(2)}. ${bold(`${g.count}×`)} ${dim(`[${g.kind}]`)} ${g.title}`);
        for (const it of g.items.slice(0, 3)) console.log(dim(`        "${it.text.slice(0, 110)}${it.text.length > 110 ? '…' : ''}"`));
      });
      if (!p.proposed.length) console.log(dim('  Nothing proposed yet.'));
      if (p.once.length) console.log(dim(`  ${p.once.length} said once`));
      if (p.proposed.length) console.log(dim(`\n  Add one to the backlog: agentmgr feedback ${p.shortcut} --add <n>`));
    });

  program
    .command('trend')
    .description('Where each codebase is heading, week by week: what held up, test strength, drift from the design, where agents struggle, files that change together (no model call)')
    .argument('[project]', 'only this project')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      const v = await api('GET', '/trend');
      const r = String(ref ?? '').replace(/^@/, '').toLowerCase();
      const list = v.projects.filter((p) => !r || p.shortcut === r || p.name.toLowerCase() === r);
      if (opts.json) return console.log(JSON.stringify(list, null, 2));
      if (!list.length) return console.log(dim('No merged work of agents in these weeks yet.'));
      const cell = (x) => String(x).padStart(7);
      const share = (x) => (x == null ? '·' : `${Math.round(x * 100)}%`);
      for (const p of list) {
        console.log(`\n${bold(p.name)} ${dim(`${p.merged} merged in ${v.weeks} weeks`)}`);
        for (const s of p.says) console.log(`  ${s}`);
        console.log(dim(`  ${''.padEnd(22)}${p.weeks.map((w) => cell(w.label)).join('')}`));
        const row = (label, f) => console.log(`  ${label.padEnd(22)}${p.weeks.map((w) => cell(f(w))).join('')}`);
        row('Merged', (w) => w.merged || '·');
        row('Held up', (w) => (w.settled ? share(w.heldShare) : '·'));
        row('Tests caught breaks', (w) => (w.tried ? share(w.caughtShare) : '·'));
        row('Pass without change', (w) => (w.withoutTried ? `${w.withoutMissed}/${w.withoutTried}` : '·'));
        row('Against the design', (w) => (w.driftChecked ? `${w.drift}/${w.driftChecked}` : '·'));
        for (const x of p.struggles) console.log(`  ${yellow('struggle')} ${x.part}: ${dim(x.why)}`);
        for (const c of p.coupled) console.log(`  ${yellow('together')} ${c.a} ↔ ${c.b}: ${dim(`${c.together} times; ${c.why}`)}`);
      }
    });

  program
    .command('skills [action] [arg] [names...]')
    .description("Claude Code's Agent Skills here: ls (default), show <id>, look <repo>, add <repo> <names...>, check <id>, update <id>, rm <id>, drift, fix <id>, check-all, accept <agent>, dismiss <agent>, history [n], policy; from photos and videos: learn <files...>, drafts, draft <id>, keep <id>, give <id> <agent>, drop <id>")
    .option('--to <place>', 'where to add: personal (default) or project:<shortcut>; for accept, its project unless given', 'personal')
    .option('--replace', 'accept, keep: replace a skill with the same name')
    .option('--note <text>', 'learn: what the photos or video show, in your words')
    .option('--name <name>', 'learn: the name for the skill')
    .option('--no-references', 'keep: leave the reference pictures out of the skill')
    .option('--no-wait', 'learn: start the draft and return')
    .option('--json', 'print JSON')
    .action(async (action = 'ls', arg, names, opts) => {
      await daemon();
      const out = (v) => console.log(JSON.stringify(v, null, 2));
      const print = (v) => {
        if (opts.json) return out(v);
        for (const p of v.places) {
          console.log(`${bold(p.label)} ${dim(p.dir)}`);
          for (const s of p.skills) console.log(`  ${s.id.padEnd(34)} ${dim((s.description ?? 'no description').slice(0, 80))}${s.scripts.length ? yellow(` ${s.scripts.length} script(s)`) : ''}${s.source ? dim(` · ${s.source.repo.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '')}@${s.source.commit ?? '?'}`) : ''}${s.edited ? yellow(' · edited here') : ''}${s.usedBy.length ? dim(` · used by ${s.usedBy.length}`) : ''}`);
          if (!p.skills.length) console.log(dim('  none'));
        }
      };
      if (action === 'ls') return print(await api('GET', '/skills'));
      // Out of date: what each names that is gone from its project, or a newer version upstream.
      if (action === 'drift' || action === 'check-all') {
        const d = action === 'drift' ? await api('GET', '/skills/drift') : await api('POST', '/skills/check-all', {});
        if (opts.json) return out(d);
        if (!d.length) return console.log(green('No skill is out of date'));
        for (const x of d) {
          console.log(`${bold(x.name)} ${dim(x.id)}`);
          for (const r of x.drift) console.log(`  ${yellow(r.ref)} ${dim(r.why)}`);
          if (x.pending) console.log(cyan(`  pull request open: ${x.pending.pr ?? x.pending.branch}`));
          else if (x.drift.some((r) => r.to)) console.log(dim(`  agentmgr skills fix ${x.id}  fixes the renamed paths`));
          if (x.newer) console.log(`  ${yellow(x.newer.gone ? 'no longer in its repository' : `a newer version is there (${x.newer.latest ?? '?'})`)}`);
        }
        process.exitCode = 1;
        return;
      }
      // Who changed which skill, when, and how (in place or by pull request).
      if (action === 'history') {
        const h = await api('GET', `/skills/history?limit=${Number(arg) || 50}`);
        if (opts.json) return out(h);
        if (!h.length) return console.log(dim('No changes to skills yet'));
        for (const e of h) console.log(`${dim(e.at.replace('T', ' ').slice(0, 16))}  ${e.action.padEnd(18)} ${e.id ?? e.ids?.join(', ') ?? e.folder ?? ''}${e.pr ? `  ${cyan(e.pr)}` : ''}${e.from?.agentName ? dim(`  proposed by ${e.from.agentName}`) : ''}${dim(`  by ${e.by?.person || 'you'} (${e.by?.from ?? 'this computer'})`)}`);
        return;
      }
      if (action === 'policy') {
        const { policy } = await api('GET', '/skills');
        if (opts.json) return out(policy);
        console.log(`Places:          ${policy.places.join(', ') || 'none'}`);
        console.log(`Project changes: ${policy.projectChanges === 'pr' ? 'pull request' : 'written in place'}`);
        console.log(`Agent proposals: ${policy.proposals === true ? 'on' : policy.proposals === false ? 'off' : policy.proposals.join(', ')}`);
        console.log(`Install from:    ${policy.sources === true ? 'any repository' : policy.sources === false ? 'nowhere' : policy.sources.join(', ')}`);
        return;
      }
      // Skills from photos and videos (skillmedia.js): a draft read from them, then kept, given or dropped.
      const draftLine = (d) => `${d.id}  ${(d.status === 'ready' ? green : d.status === 'failed' ? yellow : dim)(d.status.padEnd(8))} ${d.skill ? bold(d.skill.folder) : dim(d.name ?? '(not named yet)')}  ${dim(`${d.media.length} file${d.media.length === 1 ? '' : 's'}, ${d.frames.length} picture${d.frames.length === 1 ? '' : 's'}${d.added ? ` · added as ${d.added.id}${d.added.pr ? ` (${d.added.pr})` : ''}` : ''}${d.error ? ` · ${d.error}` : ''}`)}`;
      const showDraft = (d) => {
        if (opts.json) return out(d);
        console.log(draftLine(d));
        if (!d.skill) return;
        console.log(dim(`When to use: ${d.skill.description ?? ''}`));
        for (const r of d.skill.references ?? []) console.log(dim(`Reference: ${r.file} — ${r.what}`));
        console.log(`\n${d.skill.body.trimEnd()}\n`);
        if (d.secrets?.length) console.log(yellow(`It contains what looks like ${d.secrets[0]}: not added until that is out`));
        console.log(dim(`Folder: ${d.folder}\nKeep it: agentmgr skills keep ${d.id} [--to project:<shortcut>]  ·  give it to an agent: agentmgr skills give ${d.id} <agent>  ·  a new agent with it: agentmgr add "<task>" --skill ${d.folder}`));
      };
      if (action === 'learn') {
        const files = [arg, ...names].filter(Boolean).map((f) => path.resolve(expandHome(f)));
        if (!files.length) throw new Error('Give the photos or videos: agentmgr skills learn shot1.png shot2.png --note "what they show"');
        const staged = [];
        for (const f of files) {
          if (!fs.existsSync(f)) throw new Error(`No such file: ${f}`);
          const res = await fetch(`${BASE}/api/skills/drafts/upload?name=${encodeURIComponent(path.basename(f))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' }, body: fs.readFileSync(f) });
          const b = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(`Could not send ${f}: ${b.error || `HTTP ${res.status}`}`);
          staged.push(b.path);
        }
        let d = await api('POST', '/skills/drafts', { files: staged, note: opts.note, name: opts.name, place: opts.to });
        if (!opts.wait) return opts.json ? out(d) : console.log(`${draftLine(d)}\n${dim(`agentmgr skills draft ${d.id} shows it when it is read`)}`);
        if (!opts.json) process.stderr.write(dim('Looking at the pictures…\n'));
        while (d.status === 'reading') {
          await new Promise((r) => setTimeout(r, 3000));
          d = await api('GET', `/skills/drafts/${d.id}`);
        }
        if (d.status === 'failed') process.exitCode = 1;
        return showDraft(d);
      }
      if (action === 'drafts') {
        const list = await api('GET', '/skills/drafts');
        if (opts.json) return out(list);
        if (!list.length) return console.log(dim('No drafts. agentmgr skills learn <photos or videos> --note "what they show" makes one'));
        for (const d of list) console.log(draftLine(d));
        return;
      }
      if (['draft', 'keep', 'give', 'drop', 'relearn'].includes(action)) {
        if (!arg) throw new Error(`agentmgr skills ${action} needs a draft's id (agentmgr skills drafts lists them)`);
        const at = `/skills/drafts/${encodeURIComponent(arg)}`;
        if (action === 'draft') return showDraft(await api('GET', at));
        if (action === 'relearn') return showDraft(await api('POST', `${at}/again`, {}));
        if (action === 'drop') return (await api('DELETE', at), opts.json ? out({ ok: true }) : console.log(`Put away ${arg}`));
        if (action === 'keep') {
          const r = await api('POST', `${at}/add`, { place: process.argv.includes('--to') ? opts.to : undefined, replace: Boolean(opts.replace), references: opts.references !== false });
          if (opts.json) return out(r);
          return console.log(r.via === 'pr' ? `${green('✓')} Pull request opened for ${r.id}: ${r.pr ?? '(no address returned)'}` : `${green('+')} ${r.id} ${dim(r.dir)}`);
        }
        if (!names[0]) throw new Error('agentmgr skills give <draft> <agent>');
        const r = await api('POST', `${at}/give`, { agent: names[0] });
        if (opts.json) return out(r);
        return console.log(`${green('✓')} Given to ${names[0]}${r.told ? dim(': told where it is') : dim(': it gets it when it starts')}`);
      }
      if (!arg) throw new Error(`agentmgr skills ${action} needs ${['look', 'add'].includes(action) ? 'a repository' : "a skill's id (see agentmgr skills)"}`);
      if (action === 'show') {
        const s = await api('GET', `/skills/one?id=${encodeURIComponent(arg)}`);
        return opts.json ? out(s) : console.log(s.markdown.trimEnd());
      }
      if (action === 'look') {
        const o = await api('POST', '/skills/preview', { repo: arg });
        if (opts.json) return out(o);
        console.log(`${bold(o.repo)} ${dim(o.commit ?? '')}`);
        for (const s of o.skills) console.log(`  ${s.folder.padEnd(28)} ${dim((s.description ?? 'no description').slice(0, 90))}${s.scripts.length ? yellow(` ${s.scripts.length} script(s)`) : ''}`);
        return console.log(dim(`Add some: agentmgr skills add ${arg} <names...>   (read a skill before you add it: its scripts run with your access)`));
      }
      if (action === 'add') {
        if (!names.length) throw new Error('Name the skills to add (agentmgr skills look <repo> lists them)');
        const r = await api('POST', '/skills', { repo: arg, names, place: opts.to });
        if (opts.json) return out(r);
        if (r.added.length) console.log(`${green('+')} ${r.added.join(', ')} ${dim(`in ${r.place}`)}${r.pr ? `  pull request: ${r.pr}` : ''}`);
        if (r.skipped.length) console.log(yellow(`Already there, left as they are: ${r.skipped.join(', ')} (agentmgr skills update <id> brings one up to date)`));
        return;
      }
      if (action === 'check') {
        const c = await api('POST', '/skills/check', { id: arg });
        return opts.json ? out(c) : console.log(c.gone ? yellow('No longer in its repository') : c.changed ? yellow(`A newer version is there (${c.latest}); you have ${c.current}${c.edited ? ', edited here' : ''}`) : green('Up to date'));
      }
      const withPr = (r) => (r.pr && !opts.json && console.log(`Pull request: ${r.pr}`), r);
      if (action === 'update') return print(withPr(await api('POST', '/skills/update', { id: arg })));
      // The paths it names that git saw renamed, put right.
      if (action === 'fix') {
        const r = await api('POST', '/skills/fix', { id: arg });
        if (opts.json) return out(r);
        for (const f of r.fixed) console.log(`${green('✓')} ${f.ref} → ${f.to}`);
        if (r.pr) console.log(`Pull request: ${r.pr}`);
        for (const d of r.drift) console.log(`  ${yellow(d.ref)} ${dim(`${d.why} (needs a manual fix)`)}`);
        return;
      }
      if (action === 'rm') return print(withPr(await api('DELETE', `/skills?id=${encodeURIComponent(arg)}`)));
      // An agent's "## Skill proposal": add it (to its project unless --to says) or put it off.
      if (action === 'accept') {
        const r = await api('POST', `/agents/${encodeURIComponent(arg)}/skill-proposal`, { place: process.argv.includes('--to') ? opts.to : undefined, replace: Boolean(opts.replace) });
        if (opts.json) return out(r);
        return console.log(r.via === 'pr' ? `${green('✓')} Pull request opened for ${r.id}: ${r.pr ?? '(no address returned)'}` : `${green('+')} ${r.id} ${dim(r.dir)}`);
      }
      if (action === 'dismiss') {
        await api('POST', `/agents/${encodeURIComponent(arg)}/skill-proposal/dismiss`, {});
        return console.log('Dismissed');
      }
      throw new Error(`Unknown action ${action} (ls, show, look, add, check, update, rm, drift, fix, check-all, accept, dismiss, history, policy)`);
    });

  program
    .command('models')
    .description('Models running on this computer (Ollama, LM Studio, llama.cpp, MLX), for agents on a local engine (Codex, OpenCode or Claude Code as the harness): --engine local --model <server>/<model>')
    .option('--add <name=address>', 'also ask a server at this address, say mlx=http://127.0.0.1:8081')
    .option('--remove <name>', 'stop asking a server')
    .option('--context <tokens>', "the room Ollama gives a model for an agent (0: leave Ollama's own)")
    .option('--default <model>', 'the model of a local agent started without one')
    .option('--harness <name>', 'what runs the model when the engine is just "local": codex, opencode or claude')
    .option('--on', 'look for local models')
    .option('--off', 'stop looking')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const patch = { ...(opts.on ? { enabled: true } : opts.off ? { enabled: false } : {}), ...(opts.context !== undefined ? { context: opts.context } : {}), ...(opts.default !== undefined ? { default: opts.default } : {}), ...(opts.harness !== undefined ? { harness: opts.harness } : {}), ...(opts.remove ? { remove: opts.remove } : {}) };
      if (opts.add) {
        const at = opts.add.indexOf('=');
        if (at < 1) throw new Error('--add takes <name>=<address>, say mlx=http://127.0.0.1:8081');
        patch.add = { name: opts.add.slice(0, at), url: opts.add.slice(at + 1) };
      }
      const v = Object.keys(patch).length ? await api('PUT', '/local-models/settings', patch) : await api('GET', '/local-models?fresh=1');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      if (!v.enabled) return console.log(`Local models ${dim('off')} ${dim('(agentmgr models --on)')}`);
      const gb = (n) => (n ? `${(n / 1024 ** 3).toFixed(1)} GB` : '');
      if (!v.servers.some((s) => s.running)) console.log(dim('No local model server is running here (Ollama, LM Studio, llama.cpp or MLX at their usual addresses).'));
      for (const s of v.servers) {
        console.log(`${s.label}${s.version ? dim(` ${s.version}`) : ''} ${dim(s.url)}${s.running ? '' : dim(' · not running')}`);
        for (const m of s.models) console.log(`  ${m.usable ? green('✓') : dim('✗')} ${m.id.padEnd(36)} ${[gb(m.sizeBytes), m.params, m.loaded ? 'in memory' : ''].filter(Boolean).join(' · ')}${m.notes.length ? dim(`  ${m.notes.join('; ')}`) : ''}`);
        if (s.running && !s.models.length) console.log(dim('  No model yet.'));
      }
      console.log(`Harnesses: ${v.harnesses.map((h) => (h.installed ? `${h.id === v.harness ? green(`${h.label} (--engine local)`) : h.label} ${dim(`--engine ${h.engine}`)}` : dim(`${h.label} not installed`))).join(' · ')}`);
      console.log(dim(`Start an agent on one: agentmgr add "<task>" --engine local --model <server>/<model>${v.context ? ` · Ollama models get ${v.context} tokens of context` : ''}${v.default ? ` · default ${v.default}` : ''}`));
    });

  program
    .command('lanes')
    .description("Every agent's own ports and name ending, so dev servers and test databases of agents working side by side don't collide")
    .option('--on', 'give each agent a lane (sessions started from now on)')
    .option('--off', 'stop giving agents lanes')
    .option('--port <on|off>', "also set PORT to the lane's first port in the agent's environment")
    .option('--base <port>', 'the first port of the first lane')
    .option('--size <ports>', 'how many ports a lane has')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const patch = { ...(opts.on ? { enabled: true } : opts.off ? { enabled: false } : {}), ...(opts.port !== undefined ? { port: /^(on|true|yes|1)$/i.test(opts.port) } : {}), ...(opts.base !== undefined ? { base: opts.base } : {}), ...(opts.size !== undefined ? { size: opts.size } : {}) };
      const v = Object.keys(patch).length ? await api('PUT', '/lanes', patch) : await api('GET', '/lanes');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      console.log(`Lanes ${v.enabled ? green('on') : dim('off')}${v.enabled ? dim(` · ${v.size} port${v.size === 1 ? '' : 's'} each from ${v.base} · PORT ${v.port ? 'set' : 'not set'}`) : ''}`);
      if (!v.enabled) return;
      for (const a of v.agents) console.log(`  ${String(a.n).padStart(3)}  ${`${a.first}-${a.last}`.padEnd(12)} ${a.suffix.padEnd(6)} ${a.name}${a.running ? '' : dim(' (closed)')}`);
      if (!v.agents.length) console.log(dim('  No agent has a lane yet: one is given when a session starts.'));
    });

  program
    .command('hold [state]')
    .description('Hold: nothing starts, lands or is sent for you by itself (on), or release it (off). No state: whether it is held')
    .action(async (state) => {
      await daemon();
      if (state && !/^(on|off)$/i.test(state)) throw new Error('hold on, hold off, or hold');
      const v = state ? await api('PUT', '/hold', { on: /^on$/i.test(state) }) : await api('GET', '/hold');
      console.log(v.on ? `${red('On hold')}${v.at ? dim(` since ${v.at}`) : ''}: the backlog, the landing train, autopilot, schedules, triggers and answers for agents wait. Running agents keep working. ${dim('agentmgr hold off releases it.')}` : `${green('Not held')}: things go on by themselves as set.`);
    });

  program
    .command('usage')
    .description("Each engine's plan limits: how much is used and left, and when it resets")
    .option('--warn <percent>', 'alert when a limit is this much used (or off)')
    .option('--hold <percent>', 'start no new agents on an engine this much used (or off)')
    .option('--default <engine>', 'the engine new agents start on')
    .option('--lean <on|off>', 'lean output: trim long command output before the agent reads it (Claude Code; sessions started from now on)')
    .option('--now', 'take a reading now: a one-word Claude Code session on its smallest model (a very small amount of usage)')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const patch = { ...(opts.warn !== undefined ? { warnAt: opts.warn } : {}), ...(opts.hold !== undefined ? { holdAt: opts.hold } : {}), ...(opts.default ? { engine: opts.default } : {}), ...(opts.lean !== undefined ? { lean: /^(on|true|yes|1)$/i.test(opts.lean) } : {}) };
      let v = Object.keys(patch).length ? await api('PUT', '/usage', patch) : await api('GET', '/usage');
      if (opts.now) v = await api('POST', '/usage/refresh');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      if (v.problem) console.log(yellow(v.problem));
      const tone = { ok: green, warn: yellow, high: red, held: red, limited: red };
      for (const e of v.engines) {
        console.log(`${bold(e.label)}${e.id === v.default ? dim(' (default)') : ''}${e.level === 'held' ? red(' held for new work') : ''}`);
        if (e.limited) console.log(`  ${red('stopped at a limit')}${e.limited.resetsIn ? `, resets ${e.limited.resetsIn}` : ''} ${dim(e.limited.text)}`);
        for (const w of e.windows) console.log(`  ${w.label.padEnd(16)} ${w.used === null ? dim('reset; no reading since') : (tone[e.level] ?? ((x) => x))(`${String(Math.round(w.used)).padStart(3)}% used  ${String(Math.round(w.left)).padStart(3)}% left`)}${w.resetsIn ? dim(`  resets ${w.resetsIn}`) : ''}${w.stale ? dim('  (an old reading)') : ''}`);
        if (e.note) console.log(`  ${dim(e.note)}`);
      }
      if (v.lean) console.log(dim(`Lean output ${v.lean.enabled ? 'on' : 'off'}${v.lean.calls ? ` · ${v.lean.calls} outputs trimmed, about ${v.lean.tokens.toLocaleString()} tokens not read` : ''}`));
      console.log(dim(`Warn at ${v.settings.warnAt ?? 'off'}${v.settings.warnAt ? '%' : ''} · hold new work at ${v.settings.holdAt ?? 'off'}${v.settings.holdAt ? '%' : ''}`));
    });

  program
    .command('ops')
    .description('Ops: your deployed app, CI on the default branch, security alerts, dependencies, stale pull requests, Jira and reviews, checked by themselves; what they found')
    .option('--run', 'run every check now')
    .option('--on', 'turn the checks on')
    .option('--off', 'turn them off')
    .option('--urls <list>', 'with -p: the URLs of the deployed app to check, comma separated ("" for none)')
    .option('-p, --project <project>', 'the project, for --urls')
    .option('--fix <key>', "put a finding in its project's backlog, for an agent")
    .option('--dismiss <key>', 'not a problem: quiet until it is resolved and found again')
    .option('--all', 'resolved and dismissed findings too')
    .option('--json', 'as JSON')
    .action(async (opts) => {
      await daemon();
      let v;
      if (opts.on || opts.off) v = await api('PUT', '/ops', { enabled: Boolean(opts.on) });
      if (opts.urls !== undefined) {
        if (!opts.project) throw new Error('--urls needs -p <project>');
        v = await api('PUT', '/ops', { project: opts.project, urls: opts.urls.split(',').map((u) => u.trim()).filter(Boolean) });
      }
      if (opts.fix) v = await api('POST', '/ops/fix', { key: opts.fix });
      if (opts.dismiss) v = await api('POST', '/ops/dismiss', { key: opts.dismiss });
      if (opts.run) {
        process.stderr.write(dim('Checking…\n'));
        v = await api('POST', '/ops/run');
      }
      v ??= await api('GET', '/ops');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      console.log(`Ops ${v.enabled ? green('on') : dim('off (agentmgr ops --on)')}${v.autoTask ? dim(' · serious findings go to the backlog by themselves') : ''}`);
      for (const m of v.monitors) console.log(`  ${!m.on ? dim('–') : !m.status ? dim('○') : m.status.ok ? green('✓') : red('✗')} ${m.label.padEnd(26)} ${dim(m.on ? (m.status?.text ?? 'not run yet') : 'off')}`);
      for (const p of v.projects.filter((x) => x.urls.length)) for (const u of p.urls) console.log(`  ${u.ok === false ? red('✗') : u.ok ? green('✓') : dim('○')} ${u.url} ${dim(u.at ? `${u.status ?? 'no answer'} · ${u.ms} ms${u.why ? ` · ${u.why}` : ''}` : 'not checked yet')}`);
      const list = v.findings.filter((f) => opts.all || f.status === 'open');
      if (!list.length) return console.log(dim('\nNothing open.'));
      console.log('');
      const tone = { critical: red, high: red, medium: yellow, low: dim };
      for (const f of list) {
        console.log(`${(tone[f.severity] ?? dim)(f.severity.padEnd(8))} ${f.status === 'open' ? '' : dim(`[${f.status}] `)}${bold(f.title)}${f.task ? dim(' (in the backlog)') : ''}`);
        if (f.detail) console.log(dim(`         ${f.detail}`));
        console.log(dim(`         ${f.url ? `${f.url}  ` : ''}key: ${f.key}`));
      }
    });

  program
    .command('release [project]')
    .description("A project's next version: notes drafted from what merged since the last release, then on your approval the release pull request, its checks, merge, tag, GitHub release and publish")
    .option('--plan', 'draft the notes and the version from what merged since the last release')
    .option('--bump <step>', 'with --plan: major, minor or patch (default: from the notes)')
    .option('--version <x.y.z>', 'the version (with --plan, or to change a planned one)')
    .option('--notes <file>', 'the notes from a file, for a planned release')
    .option('--start', 'your approval: open the pull request, merge when the checks pass, tag, release and publish')
    .option('--retry', 'run the step that failed, or the checks, again')
    .option('--cancel', 'stop; before the merge, its pull request is closed')
    .option('--publish <command>', 'set the publish command, e.g. "npm publish" ("" for none)')
    .option('--labels <list>', 'set the labels on the release pull request, comma separated (e.g. full-ci)')
    .option('--merge-method <m>', 'set how it is merged: merge, squash or rebase')
    .option('--json', 'as JSON')
    .action(async (project, opts) => {
      await daemon();
      if (!project) {
        const v = await api('GET', '/releases');
        if (opts.json) return console.log(JSON.stringify(v, null, 2));
        for (const p of v.projects) console.log(`${bold(p.name)}  ${p.release ? `${p.release.version} ${p.release.state}` : dim(p.last ? `last ${p.last.version}` : 'no release here yet')}`);
        return;
      }
      const at = `/releases/${encodeURIComponent(project)}`;
      const set = {};
      if (opts.publish !== undefined) set.publish = opts.publish;
      if (opts.labels !== undefined) set.labels = opts.labels;
      if (opts.mergeMethod !== undefined) set.mergeMethod = opts.mergeMethod;
      let v = Object.keys(set).length ? await api('PUT', `${at}/settings`, set) : null;
      if (opts.plan) {
        process.stderr.write(dim('Reading what merged and drafting the notes…\n'));
        v = await api('POST', `${at}/plan`, { bump: opts.bump, version: opts.version });
        // Your own notes, given with --plan, replace the drafted ones.
        if (opts.notes) v = await api('PUT', at, { notes: fs.readFileSync(opts.notes, 'utf8') });
      } else if (opts.version || opts.notes) v = await api('PUT', at, { version: opts.version, notes: opts.notes ? fs.readFileSync(opts.notes, 'utf8') : undefined });
      if (opts.start) v = await api('POST', `${at}/start`);
      else if (opts.retry) v = await api('POST', `${at}/retry`);
      else if (opts.cancel) v = await api('DELETE', at);
      v ??= await api('GET', at);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const r = v.release;
      const s = v.settings;
      console.log(`${bold(v.name)}  ${dim(`publish: ${s.publish || 'none'} · merge: ${s.mergeMethod}${s.labels.length ? ` · labels: ${s.labels.join(', ')}` : ''}`)}`);
      if (!r) return console.log(dim(v.last ? `Last release ${v.last.version}. agentmgr release ${project} --plan` : `No release under way. agentmgr release ${project} --plan`));
      const color = r.state === 'done' ? green : ['failed', 'waiting'].includes(r.state) ? red : yellow;
      console.log(`${bold(r.version)} ${color(r.state)}${r.prev ? dim(` after ${r.prev}`) : ''}${r.pr ? `  ${r.pr.url}` : ''}${r.releaseUrl ? `  ${r.releaseUrl}` : ''}`);
      if (r.error) console.log(red(`  ${r.error}`));
      if (r.state === 'planned') {
        console.log(`\n${r.notes}\n`);
        console.log(dim(`Change it with --version or --notes <file>; start with: agentmgr release ${project} --start`));
      }
      for (const l of (r.log ?? []).slice(-8)) console.log(dim(`  ${l.at.slice(11, 16)} ${l.text}`));
    });

  program
    .command('runbook [id]')
    .description('Runbooks for the support team, written from a release ticket, an epic, or the code changes of a time frame')
    .option('--ticket <key>', 'from a release ticket: it, what it links to, its sub-tasks and its fix versions')
    .option('--epic <key>', 'from every ticket of an epic')
    .option('--since <date>', "from a project's code changes since YYYY-MM-DD (with -p)")
    .option('--until <date>', 'the end of the time frame (default: now)')
    .option('-p, --project <project>', 'the project (needed with --since)')
    .option('--title <title>', 'its title')
    .option('--note <text>', 'what to cover in particular')
    .option('-o, --out <file>', 'save the Markdown to a file instead of printing it')
    .action(async (id, opts) => {
      await daemon();
      const source = opts.ticket ? 'ticket' : opts.epic ? 'epic' : opts.since ? 'code' : null;
      if (!source && !id) {
        const v = await api('GET', '/runbooks');
        if (!v.items.length) return console.log(dim('No runbooks yet: agentmgr runbook --ticket REL-42 | --epic PROJ-100 | --since 2026-10-01 -p <project>'));
        for (const r of v.items) console.log(`${r.id}  ${(r.status === 'ready' ? green : r.status === 'failed' ? red : yellow)(r.status.padEnd(7))} ${r.title} ${dim(r.updatedAt.slice(0, 10))}${r.error ? `\n    ${red(r.error)}` : ''}`);
        return;
      }
      if (source) {
        ({ id } = await api('POST', '/runbooks', { source, key: opts.ticket ?? opts.epic, project: opts.project, since: opts.since, until: opts.until, title: opts.title, note: opts.note }));
        process.stderr.write(dim('Gathering the facts and writing it (a few minutes)…\n'));
      }
      let r = await api('GET', `/runbooks/${id}`);
      for (let i = 0; r.status === 'writing' && i < 400; i++) {
        await new Promise((res) => setTimeout(res, 2000));
        r = await api('GET', `/runbooks/${id}`);
      }
      if (r.status !== 'ready') {
        console.error(red(r.error ?? 'It is still being written'));
        process.exitCode = 1;
        return;
      }
      if (opts.out) {
        fs.writeFileSync(opts.out, r.markdown);
        return console.log(green(`Saved ${opts.out}`));
      }
      console.log(r.markdown);
    });

  program
    .command('decide')
    .description('What waits for your decision with its recommendation; standing decisions; the backlog by impact; dates at risk')
    .option('--do <n>', 'carry out the recommendation of the nth item waiting')
    .option('--handled', 'what was decided for you')
    .option('--standing', 'your standing decisions, and the autonomy of each project')
    .option('--autonomy <project=level>', 'how much may be decided without you: ask, standing, safe or most')
    .option('--priority', 'the backlog by impact')
    .option('--risk', 'dates at risk, as choices')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      if (opts.autonomy) {
        const [project, level] = String(opts.autonomy).split('=');
        await api('PUT', '/advisor/autonomy', { project, level });
      }
      let v = await api('GET', '/advisor?think=1');
      if (opts.do) {
        const b = v.briefs.filter((x) => x.options.length)[Number(opts.do) - 1];
        if (!b) return console.log(red('No such item waiting with a recommendation'));
        v = await api('POST', '/advisor/briefs/apply', { key: b.key, option: b.recommend });
        console.log(green(`Done: ${b.options[b.recommend].label} on "${b.title}"`));
      }
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const pc = (c) => (c == null ? '' : dim(` ${Math.round(c * 100)}% sure`));
      if (opts.handled) {
        if (!v.handled.length) return console.log(dim('Nothing has been decided for you yet.'));
        for (const h of v.handled) console.log(`${dim(h.at.slice(0, 16).replace('T', ' '))}  ${bold(h.project)}  ${h.title}\n    ${h.did}${pc(h.confidence)}\n    ${dim(h.why)}`);
        return;
      }
      if (opts.standing) {
        for (const o of v.offers) console.log(`${yellow('offered')}  when ${o.when} -> ${o.action}${o.text ? `: ${o.text}` : ''} ${dim(`(seen ${o.count} times)`)}`);
        for (const r of v.standing) console.log(`${r.on === false ? dim('off') : green('on ')}  ${dim(r.projectName ?? 'every project')}  when ${r.when} -> ${r.action}${r.text ? `: ${r.text}` : ''} ${dim(`(used ${r.uses ?? 0})`)}`);
        if (!v.offers.length && !v.standing.length) console.log(dim('No standing decisions yet.'));
        console.log(dim('Autonomy'));
        for (const p of v.autonomy) console.log(`  ${(p.shortcut ?? p.name).padEnd(14)} ${p.level.padEnd(9)} ${dim(v.levels.find((l) => l.id === p.level)?.label ?? '')}`);
        return;
      }
      if (opts.priority) {
        if (!v.impact.length) return console.log(dim('No open backlog items.'));
        for (const p of v.impact) {
          console.log(`${bold(p.project.name)} ${dim(p.by === 'judge' ? 'ranked by the AI judge' : 'ranked by plain rules')}`);
          for (const i of p.items) console.log(`  ${String(i.rank).padStart(2)}. ${i.level.padEnd(6)} ${i.title}\n      ${dim(i.why)}`);
        }
        return;
      }
      if (opts.risk) {
        if (!v.tradeoffs.length) return console.log(dim('No date is at risk.'));
        for (const t of v.tradeoffs) {
          console.log(`${bold(`${t.project.name}: ${t.stage.label}`)} ${t.stage.date} ${yellow(t.stage.words)}`);
          for (const o of t.options) console.log(`  ${o.id === t.recommend ? green('*') : ' '} ${o.label}: ${o.what}${o.id === t.recommend ? `\n      ${dim(t.why)}` : ''}`);
        }
        return;
      }
      if (!v.judge.enabled) console.log(yellow('The AI judge is off, so nothing is recommended.'));
      if (!v.briefs.length) return console.log(dim('Nothing is waiting for a decision.'));
      v.briefs.forEach((b, i) => {
        const rec = b.options[b.recommend];
        console.log(`${String(i + 1).padStart(2)}. ${bold(b.title)} ${dim(`${b.kind} · ${b.project} · ${b.agentName}`)}`);
        if (!rec) return console.log(`    ${dim(b.none ?? 'No recommendation.')}`);
        console.log(`    ${green('Recommended:')} ${rec.label}${rec.action !== 'approve' && rec.text ? `: ${rec.text}` : ''}${pc(b.confidence)}${b.undo === 'hard' ? red(' hard to undo') : ''}\n    ${b.why}${b.risk ? `\n    ${dim(`Risk: ${b.risk}`)}` : ''}`);
      });
      console.log(dim('agentmgr decide --do <n> carries out a recommendation.'));
    });

  program
    .command('os')
    .description('This computer and its load right now: processor, memory, disks, and what each open agent session takes')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', '/system');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const gb = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`);
      const up = (sec) => (sec >= 86400 ? `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h` : sec >= 3600 ? `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m` : `${Math.floor(sec / 60)}m`);
      const tone = { light: green, busy: yellow, heavy: red }[v.level] ?? ((x) => x);
      console.log(`${bold(v.host.name)}  ${v.host.os} · ${v.host.arch} · up ${up(v.host.uptime)}  ${tone(`load: ${v.level}`)}`);
      console.log(`Processor  ${v.cpu.percent}% of ${v.cpu.cores} cores · load ${v.cpu.load.join(' ')}${v.cpu.model ? dim(`  ${v.cpu.model}`) : ''}`);
      console.log(`Memory     ${v.memory.percent}% · ${gb(v.memory.used)} of ${gb(v.memory.total)}${v.memory.swap ? ` · swap ${gb(v.memory.swap.used)} of ${gb(v.memory.swap.total)}` : ''}`);
      for (const d of v.disks) console.log(`Disk       ${d.percent}% · ${gb(d.free)} free of ${gb(d.total)}  ${dim(`${d.label}: ${d.path}`)}`);
      console.log(`Agents     ${v.agents.open} open session${v.agents.open === 1 ? '' : 's'} · ${v.agents.cpu}% of a core · ${gb(v.agents.mem)}`);
      for (const a of v.agents.list.slice(0, 10)) console.log(`  ${String(a.cpu).padStart(6)}%  ${gb(a.mem).padStart(9)}  ${a.name}`);
      console.log(dim('Busiest processes'));
      for (const p of v.processes.top.slice(0, 8)) console.log(`  ${String(p.cpu).padStart(6)}%  ${gb(p.mem).padStart(9)}  ${p.name} ${dim(String(p.pid))}`);
    });

  program
    .command('news')
    .description("AI News: the frontier labs' latest releases, each summarized, with links")
    .option('-r, --refresh', 'read the release notes again now (and summarize what is new), then print')
    .option('-s, --search', 'with --refresh: also search the web for the top 10 labs now')
    .option('--lab <lab>', 'only this lab (Anthropic, OpenAI, Google, …)')
    .option('--days <n>', 'only the last n days', '7')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      let v = await api('GET', '/news');
      if (!v.enabled) return console.log(dim('AI News is off: "news": { "enabled": true } in config.json'));
      if (opts.refresh) {
        v = await api('POST', '/news/refresh', opts.search ? { search: true } : {});
        process.stderr.write(dim(opts.search ? 'Reading the release notes and searching the web (a few minutes)…\n' : 'Reading the release notes…\n'));
        for (let i = 0; v.refreshing && i < 900; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          v = await api('GET', '/news');
        }
      }
      const since = new Date(Date.now() - Number(opts.days || 7) * 86_400_000).toISOString().slice(0, 10);
      const items = v.items.filter((i) => i.date >= since && (!opts.lab || i.lab.toLowerCase() === String(opts.lab).toLowerCase()));
      if (opts.json) return console.log(JSON.stringify({ ...v, items }, null, 2));
      for (const s of v.sources.filter((x) => x.error)) console.log(yellow(`! ${s.label}: ${s.error}`));
      if (!items.length) return console.log(dim(v.items.length ? 'Nothing in that range. --days 30 looks further back.' : 'No news yet. agentmgr news --refresh reads the release notes now.'));
      let day = null;
      for (const i of items) {
        if (i.date !== day) console.log(`\n${bold((day = i.date))}`);
        console.log(`${i.isNew ? green('● ') : '  '}${bold(i.lab)} ${dim(i.label)}  ${i.title}`);
        console.log(`    ${i.summary ?? dim(i.lead ?? '')}`);
        console.log(dim(`    ${i.url}`));
      }
    });

  const adaptCmd = program.command('adapt').description('Adapt: what is new in working with AI agents, compared with what is here; at most 3 suggestions, yours to answer');
  const printAdapt = (v) => {
    console.log(`${v.enabled ? green('on: once a week') : dim('off: only when you check')}${v.checking ? cyan('  checking now') : v.at ? dim(`  checked ${v.at.slice(0, 10)}, ${v.read} trends read`) : ''}`);
    if (v.error) console.log(yellow(`! The last check failed: ${v.error}`));
    for (const s of v.open) {
      console.log(`\n${cyan(s.id)}  ${bold(s.title)}  ${dim(s.kind === 'change' ? `a change to Agent Manager${s.size ? `, ${s.size}` : ''}` : 'use it differently')}`);
      console.log(`    ${s.why}\n    ${dim(s.how)}\n    ${dim(`${s.trend.title}: ${s.trend.url}`)}`);
    }
    if (v.open.length) console.log(dim('\nagentmgr adapt yes | later | no <id> [note]'));
    else if (v.at) console.log(dim('Nothing waits for your answer.'));
    if (v.covered.length) console.log(`\n${bold('Here already')}\n${v.covered.map((c) => `  ${c.title} ${dim(c.by)}`).join('\n')}`);
  };
  adaptCmd
    .command('show', { isDefault: true })
    .description('The suggestions waiting for your answer, and what is here already')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', '/adapt');
      return opts.json ? console.log(JSON.stringify(v, null, 2)) : printAdapt(v);
    });
  adaptCmd
    .command('check')
    .description('Look now (a few minutes; two calls on your Claude plan)')
    .action(async () => {
      await daemon();
      let v = await api('POST', '/adapt/check');
      process.stderr.write(dim('Searching the web, then comparing with the code (a few minutes)…\n'));
      while (v.checking) {
        await new Promise((r) => setTimeout(r, 2000));
        v = await api('GET', '/adapt');
      }
      printAdapt(v);
      if (v.error) process.exitCode = 1;
    });
  for (const on of [true, false]) {
    adaptCmd
      .command(on ? 'on' : 'off')
      .description(on ? 'Check once a week' : 'Check only when you ask')
      .action(async () => {
        await daemon();
        printAdapt(await api('PUT', '/adapt', { enabled: on }));
      });
  }
  for (const [name, what] of [['yes', 'Take it up: a change is queued in the backlog, and only you merge it'], ['later', 'Ask again in a month'], ['no', "Don't suggest it again (the note says why)"]]) {
    adaptCmd
      .command(`${name} <id> [note...]`)
      .description(what)
      .action(async (id, note) => {
        await daemon();
        const v = await api('POST', `/adapt/${encodeURIComponent(id)}/answer`, { answer: name, note: note.join(' ') || undefined });
        const s = v.decided.find((x) => x.id === id);
        console.log(`${green('✓')} ${s.title}${s.itemId ? dim(`  queued as ${s.itemId}`) : ''}`);
      });
  }

  const actionsCmd = program.command('actions').description("Your action items from Slack and meeting notes (the assistant finds them): decide on each one");
  actionsCmd
    .command('ls', { isDefault: true })
    .description('The open ones (--all for the decided ones too, --due for the dues)')
    .option('--all', 'also assigned, skipped, done and removed')
    .option('--due', 'the ones with a due date not done yet, soonest first (overdue at the top)')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', '/actions');
      const rows = opts.due
        ? v.rows.filter((r) => r.due && ['open', 'assigned', 'skipped', 'snoozed'].includes(r.group)).sort((x, y) => (x.dueAt ? 0 : 1) - (y.dueAt ? 0 : 1) || String(x.dueAt ?? '').localeCompare(String(y.dueAt ?? '')))
        : opts.all ? v.rows : v.rows.filter((r) => r.group === 'open');
      if (opts.json) return console.log(JSON.stringify({ ...v, rows }, null, 2));
      if (!rows.length) return console.log(dim(opts.due ? 'Nothing with a due date is waiting on you.' : opts.all ? 'No action items yet.' : 'Nothing open. --all shows the decided ones.'));
      for (const r of rows) {
        console.log(`${bold(r.id)} ${r.group === 'open' ? yellow(r.text) : r.text}${r.group === 'open' ? '' : dim(` [${r.status}]`)}`);
        console.log(dim(`  ${[r.sourceLabel, r.from && `from ${r.from}`, r.due && (/^overdue/.test(r.dueWords ?? '') ? red(r.dueWords) : (r.dueWords ?? `due ${r.due}`)), r.link].filter(Boolean).join(' · ')}`));
      }
    });
  actionsCmd
    .command('add')
    .description('Add an action item (the assistant does this on its checks)')
    .argument('<text...>', 'the action, in one line')
    .option('--source <source>', 'slack | gemini | other', 'other')
    .option('--link <url>', 'the message or document it comes from')
    .option('--from <who>', 'who asked')
    .option('--due <when>', 'when it is due, if said')
    .option('--context <text>', 'a sentence or two of background')
    .option('--question <words>', 'a question put to you: its words (the action then is to answer it)')
    .option('--cc', "you're copied or mentioned on it, not asked directly")
    .option('--answer <text>', 'a draft answer, to edit and send yourself')
    .option('--sources <text>', 'with --answer: the links or files it is based on')
    .action(async (words, opts) => {
      await daemon();
      const a = await api('POST', '/actions', { text: words.join(' '), source: opts.source, link: opts.link, from: opts.from, due: opts.due, context: opts.context, question: opts.question, cc: Boolean(opts.cc), answer: opts.answer, sources: opts.sources });
      console.log(a.duplicate ? dim(`Already listed: ${a.id}`) : `${green('+')} ${bold(a.id)} ${a.text}`);
    });
  actionsCmd
    .command('set')
    .description('Your decision: assign (an agent does it), skip, done, remove, or open again')
    .argument('<state>', 'assign | skip | done | remove | open')
    .argument('<ids...>')
    .option('-p, --project <project>', 'with assign: the project the agent works in')
    .action(async (state, ids, opts) => {
      await daemon();
      const r = await api('POST', '/actions/set', { ids, state, project: opts.project });
      for (const x of r.started) console.log(`${green('✓')} ${bold(x.id)} → agent ${x.agent.name} (${x.agent.id})`);
      if (r.set.length) console.log(`${green('✓')} ${r.set.join(', ')}: ${state}`);
      for (const x of r.failed) console.log(`${red('!')} ${bold(x.id)}: ${x.reason}`);
    });
  actionsCmd
    .command('answer')
    .description('Record a draft answer to a question (to edit and send yourself; nothing is sent)')
    .argument('<id>')
    .argument('<text...>', 'the answer')
    .option('--sources <text>', 'the links or files it is based on')
    .action(async (id, words, opts) => {
      await daemon();
      await api('PUT', `/actions/${id}/answer`, { text: words.join(' '), sources: opts.sources });
      console.log(`${green('✓')} ${bold(id)}: draft answer saved`);
    });
  actionsCmd
    .command('discuss')
    .description('Talk an action item through with Claude, in a session of its own')
    .argument('<id>')
    .action(async (id) => {
      await daemon();
      const r = await api('POST', `/actions/${id}/discuss`, {});
      console.log(`${r.existing ? 'Already talking about it' : 'Started'}: ${bold(r.agent.name)} (${r.agent.id}); open it with agentmgr attach ${r.agent.id}`);
    });

  program
    .command('designs')
    .description("Agents' design docs: name, summary and links, the ones waiting for your review first")
    .option('--waiting', 'only the ones waiting for your review')
    .option('--markdown', 'print a Markdown list, to paste')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const { rows: all } = await api('GET', '/designs');
      const rows = opts.waiting ? all.filter((r) => r.group === 'you') : all;
      if (opts.json) return console.log(JSON.stringify(rows, null, 2));
      if (opts.markdown) return console.log(designsMarkdown(rows));
      if (!rows.length) return console.log(dim(opts.waiting ? 'No design docs waiting for your review.' : 'No design docs yet.'));
      for (const r of rows) {
        console.log(`${bold(r.title)}${r.issue ? dim(`  ${r.issue.key}`) : ''}  ${r.group === 'you' ? yellow(r.note) : dim(r.note)}`);
        if (r.summary) console.log(`  ${truncate(r.summary, 200)}`);
        const links = [r.page?.url && `page ${r.page.url}`, r.google && `doc ${r.google}`].filter(Boolean);
        console.log(dim(`  agent ${r.agent.name} (${r.agent.id})${links.length ? `  ${links.join('  ')}` : r.page?.note ? `  page: ${r.page.note}` : ''}`));
      }
    });

  // AI Agent Manager as an MCP server (mcpserver.js): on stdio for a client that starts it, or a token for HTTP.
  program
    .command('mcp-server')
    .description('AI Agent Manager as an MCP server, for your company\'s AI assistant, an IDE or other agents: run on stdio (a client starts this), or --new-token for its HTTP address')
    .option('--new-token', 'turn on the HTTP address (POST /mcp) and print a new bearer token; an old one stops working')
    .option('--off', 'turn the HTTP address off')
    .option('--status', 'whether the HTTP address is on, and the tools')
    .action(async (o) => {
      if (o.newToken || o.off || o.status) {
        await daemon();
        if (o.status) {
          const s = await api('GET', '/mcp-server');
          console.log(`${s.enabled ? green('On') : dim('Off')}  ${s.url}${s.since ? dim(`  token made ${s.since.slice(0, 10)}`) : ''}`);
          return console.log(dim(`Tools: ${s.tools.join(', ')}`));
        }
        if (o.off) return (await api('DELETE', '/mcp-server/token'), console.log('The MCP server\'s HTTP address is off'));
        const r = await api('POST', '/mcp-server/token', {});
        console.log(`${green('On')}: ${r.url}\nToken (shown once): ${bold(r.token)}`);
        return console.log(dim(`A client sends it as "Authorization: Bearer <token>". For Claude Code: claude mcp add --transport http agentmanager ${r.url} --header "Authorization: Bearer <token>"`));
      }
      // stdio: protocol only on stdout. Starting the daemon says things; they go to stderr.
      const log = console.log;
      console.log = console.error;
      try {
        await daemon();
      } finally {
        console.log = log;
      }
      const { apiCaller, mcpHandler, serveStdio } = await import('./mcpserver.js');
      serveStdio(mcpHandler({ call: apiCaller(BASE), version: program.version() }));
    });

  // The bugs dashboard (bugboard.js): Jira's bugs at a glance, with the agents on them.
  program
    .command('bugboard [action] [arg]')
    .description('Your Jira bugs at a glance: show (default), markdown, scope <JQL clause>, fix <KEY> [--start], jira (make the filter and dashboard in Jira)')
    .option('-p, --project <shortcut>', 'fix: the project its agent works in (else the one set with --to)')
    .option('--to <shortcut>', 'scope: the project "fix" uses when none is named')
    .option('--start', 'fix: start an agent now instead of adding it to the backlog')
    .option('--fresh', 'show: read Jira again now')
    .option('--json', 'print JSON')
    .action(async (action = 'show', arg, o) => {
      await daemon();
      if (action === 'scope') {
        const s = await api('PUT', '/bugboard/settings', { scope: arg ?? '', ...(o.to !== undefined ? { project: o.to } : {}) });
        return console.log(`Scope: ${s.scope ? bold(s.scope) : dim('every bug you can see')}${s.project ? dim(`  · fix goes to ${s.project}`) : ''}`);
      }
      if (action === 'markdown') return console.log((await api('GET', '/bugboard/markdown')).markdown);
      if (action === 'fix') {
        const r = await api('POST', '/bugboard/fix', { key: String(arg ?? '').toUpperCase(), project: o.project, start: Boolean(o.start) });
        return console.log(`${green('✓')} ${r.message}`);
      }
      if (action === 'jira') {
        const r = await api('POST', '/bugboard/jira', {});
        if (o.json) return console.log(JSON.stringify(r, null, 2));
        console.log(`${green('✓')} ${r.made ? 'Made' : 'Updated'} in Jira: ${r.dashboardUrl}\n  filter: ${r.filterUrl}${r.gadgets.length ? `\n  gadgets: ${r.gadgets.join(', ')}` : ''}`);
        for (const n of r.notes) console.log(yellow(`  not added: ${n}`));
        return console.log(dim(r.next));
      }
      if (action !== 'show') throw new Error('agentmgr bugboard show|markdown|scope|fix|jira');
      const v = await api('GET', `/bugboard${o.fresh ? '?fresh=1' : ''}`);
      if (o.json) return console.log(JSON.stringify(v, null, 2));
      const created = v.trend.reduce((n, r) => n + r.created, 0);
      const resolved = v.trend.reduce((n, r) => n + r.resolved, 0);
      console.log(`${bold(`${v.stats.open} open bugs`)}${v.scope ? dim(` (${v.scope})`) : ''}  ${v.stats.unassigned} unassigned · ${v.withAgent} with an agent · 8 weeks: ${created} created, ${resolved} resolved ${resolved >= created ? green('↓') : yellow('↑')}`);
      console.log(dim(`By priority: ${v.stats.byPriority.map(([k, n]) => `${k} ${n}`).join(', ')}`));
      console.log(dim(`By age: ${v.stats.byAge.map(([k, n]) => `${k} ${n}`).join(', ')}`));
      for (const b of v.bugs.slice(0, 15)) console.log(`  ${b.key.padEnd(10)} ${(b.priority ?? '').padEnd(8)} ${String(b.days ?? '').padStart(4)}d  ${b.summary.slice(0, 70)}${b.agent ? cyan(`  ← ${b.agent.name}`) : ''}`);
      if (v.bugs.length > 15) console.log(dim(`  and ${v.bugs.length - 15} more`));
    });

  // Capture from anywhere (capture.js): work handed off in seconds, here or from the phone.
  program
    .command('capture [words...]')
    .description('Hand off a task in seconds: to the backlog (default), --start an agent now, or --skill from photos. Also --new-token for an iPhone Shortcut, --default <project>, --status')
    .option('-p, --project <shortcut>', 'the project (else the one set with --default)')
    .option('--start', 'start an agent on it now')
    .option('--skill', 'draft a skill from the photos or video given with --file')
    .option('-f, --file <path>', 'a screenshot, photo, recording or file to go with it; repeat for more', collect)
    .option('--new-token', 'make a capture token for an iPhone Shortcut (shown once; an old one stops working)')
    .option('--off', 'stop the capture token working')
    .option('--default <shortcut>', 'the project captures go to when they name none')
    .option('--status', 'the capture settings and the last captures')
    .option('--json', 'print JSON')
    .action(async (words, o) => {
      await daemon();
      if (o.newToken || o.off || o.status || o.default !== undefined) {
        if (o.default !== undefined) await api('PUT', '/capture/settings', { project: o.default });
        if (o.off) await api('DELETE', '/capture/token');
        if (o.newToken) {
          const r = await api('POST', '/capture/token', {});
          console.log(`Capture token (shown once): ${bold(r.token)}`);
          console.log(dim(`An iPhone Shortcut posts to <this daemon's address>/api/capture/file?reply=text&action=backlog${r.project ? `&project=${r.project}` : '&project=<shortcut>'} with "Authorization: Bearer <token>". Step by step: open /capture.html on the phone.`));
        }
        const s = await api('GET', '/capture/settings');
        if (o.json) return console.log(JSON.stringify(s, null, 2));
        console.log(`Token: ${s.enabled ? green('on') : dim('off')}  Default project: ${s.project ? bold(s.project) : dim('none')}  Action: ${s.action}`);
        for (const c of s.recent) console.log(dim(`  ${c.at.replace('T', ' ').slice(0, 16)}  ${c.action.padEnd(7)} ${c.what}${c.files ? ` (${c.files} file${c.files === 1 ? '' : 's'})` : ''}`));
        return;
      }
      const text = words.join(' ').trim();
      const files = [];
      for (const f of o.file ?? []) {
        const p = path.resolve(expandHome(f));
        if (!fs.existsSync(p)) throw new Error(`No such file: ${p}`);
        const res = await fetch(`${BASE}/api/skills/drafts/upload?name=${encodeURIComponent(path.basename(p))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' }, body: fs.readFileSync(p) });
        const b = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`Could not send ${p}: ${b.error || `HTTP ${res.status}`}`);
        files.push(b.path);
      }
      const r = await api('POST', '/capture', { text, project: o.project, action: o.skill ? 'skill' : o.start ? 'start' : 'backlog', attachments: files });
      return o.json ? console.log(JSON.stringify(r, null, 2)) : console.log(`${green('✓')} ${r.message}`);
    });

  // A company's model gateway (gateway.js): every agent and the app's own model calls go through it.
  program
    .command('gateway [action]')
    .description('Your company\'s model gateway for every agent and the app\'s own model calls: show (default), set, off, test')
    .option('--provider <p>', 'anthropic (a gateway speaking Anthropic\'s API), bedrock or vertex', 'anthropic')
    .option('--url <url>', "the gateway's address (https)")
    .option('--key-secret <NAME>', 'the vault secret holding its key (agentmgr secret set NAME)')
    .option('--auth <how>', 'how the key is sent: bearer (default) or x-api-key')
    .option('--header <line>', 'a header to send, "Name: value" or "Name: secret:NAME"; repeat for more', collect)
    .option('--model <alias=id>', 'the model an alias maps to (opus, sonnet, haiku), e.g. sonnet=anthropic.claude-sonnet; repeat', collect)
    .option('--region <r>', 'Bedrock or Vertex region')
    .option('--project <id>', 'Vertex project')
    .option('--profile <name>', 'AWS profile for Bedrock')
    .option('--codex-url <url>', 'an OpenAI-API gateway for Codex agents')
    .option('--codex-key-secret <NAME>', "the vault secret holding the Codex gateway's key")
    .option('--json', 'print JSON')
    .action(async (action = 'show', o) => {
      await daemon();
      const show = (g) => {
        if (o.json) return console.log(JSON.stringify(g, null, 2));
        if (!g.enabled) return console.log(dim('No model gateway: agents use Claude Code and Codex as they are set up here. agentmgr gateway set --url … --key-secret … sets one.'));
        if (g.claude) console.log(`${bold('Claude Code')}  ${g.claude.provider}${g.claude.baseUrl ? `  ${g.claude.baseUrl}` : ''}${g.claude.region ? dim(`  ${g.claude.region}`) : ''}${g.claude.project ? dim(`  ${g.claude.project}`) : ''}${g.claude.keySecret ? `  key ${g.claude.keySecret}${g.claude.keyThere ? green(' ✓') : yellow(' (not in the vault)')}` : ''}`);
        if (g.claude && Object.keys(g.claude.headers).length) console.log(dim(`  headers: ${Object.keys(g.claude.headers).join(', ')}`));
        if (g.claude && Object.keys(g.claude.models).length) console.log(dim(`  models: ${Object.entries(g.claude.models).map(([k, v]) => `${k}=${v}`).join(', ')}`));
        if (g.codex) console.log(`${bold('Codex')}  ${g.codex.baseUrl}${g.codex.keySecret ? `  key ${g.codex.keySecret}${g.codex.keyThere ? green(' ✓') : yellow(' (not in the vault)')}` : ''}`);
        console.log(dim(`Sets: ${g.vars.join(', ')}`));
        if (g.missing?.length) console.log(yellow(`Not in the vault: ${g.missing.join(', ')} (agentmgr secret set <NAME>)`));
        if (g.note) console.log(dim(g.note));
      };
      if (action === 'show') return show(await api('GET', '/gateway'));
      if (action === 'off') return show(await api('PUT', '/gateway', { off: true }));
      if (action === 'test') {
        process.stderr.write(dim('Asking through the gateway…\n'));
        const r = await api('POST', '/gateway/test', {});
        if (o.json) return console.log(JSON.stringify(r, null, 2));
        console.log(r.ok ? green(`Works: answered "${r.answer}" in ${(r.ms / 1000).toFixed(1)}s`) : yellow(`Answered, but not as asked: ${r.answer || '(nothing)'}`));
        if (!r.ok) process.exitCode = 1;
        return;
      }
      if (action !== 'set') throw new Error('agentmgr gateway show|set|off|test');
      const headers = Object.fromEntries((o.header ?? []).map((h) => {
        const i = h.indexOf(':');
        if (i < 1) throw new Error(`A header is "Name: value": ${h}`);
        return [h.slice(0, i).trim(), h.slice(i + 1).trim()];
      }));
      const models = Object.fromEntries((o.model ?? []).map((m) => m.split('=').map((x) => x.trim())));
      const claude = o.url || o.provider !== 'anthropic' ? { provider: o.provider, baseUrl: o.url, keySecret: o.keySecret, auth: o.auth, headers, models, region: o.region, project: o.project, profile: o.profile } : null;
      const codex = o.codexUrl ? { baseUrl: o.codexUrl, keySecret: o.codexKeySecret } : null;
      if (!claude && !codex) throw new Error('Give --url (and --key-secret) for Claude Code, --provider bedrock|vertex, or --codex-url');
      return show(await api('PUT', '/gateway', { claude, codex }));
    });

  // Outgoing webhooks (outhooks.js): what happens here, posted to your company's systems.
  program
    .command('webhooks [action] [arg] [rest...]')
    .description('Outgoing webhooks: ls (default), add <url>, test <id>, on <id>, off <id>, events <id> <list>, rm <id>, hosts <host...> (the only hosts allowed)')
    .option('--events <list>', 'add: the events, comma separated (agent.pr,agent.merge,agent.attention,skill.*), or * for all', '*')
    .option('--secret <NAME>', 'add: the vault secret to sign with (HMAC-SHA256 in x-agentmgr-signature)')
    .option('--name <name>', 'add: a name for it')
    .option('--json', 'print JSON')
    .action(async (action = 'ls', arg, rest, o) => {
      await daemon();
      const print = (l) => {
        if (o.json) return console.log(JSON.stringify(l, null, 2));
        if (!l.hooks.length) console.log(dim('No outgoing webhooks. agentmgr webhooks add https://… --events agent.pr,agent.attention --secret NAME'));
        for (const h of l.hooks) {
          const last = l.recent.find((r) => r.hook === h.id);
          console.log(`${h.id}  ${h.enabled ? green('on ') : dim('off')}  ${bold(h.name)}  ${h.url}  ${dim(h.events.join(','))}${h.secret ? dim(`  signed with ${h.secret}${h.secretThere ? '' : ' (not in the vault)'}`) : yellow('  not signed')}${last ? dim(`  last: ${last.event} ${last.error ? `failed (${last.error})` : `HTTP ${last.status}`}`) : ''}`);
        }
        if (l.allowedHosts.length) console.log(dim(`Only to: ${l.allowedHosts.join(', ')}`));
      };
      if (action === 'ls') return print(await api('GET', '/webhooks/out'));
      if (action === 'hosts') return print(await api('PUT', '/webhooks/out-hosts', { hosts: [arg, ...rest].filter(Boolean) }));
      if (!arg) throw new Error(`agentmgr webhooks ${action} needs ${action === 'add' ? 'an address' : "a webhook's id"}`);
      if (action === 'add') {
        const h = await api('POST', '/webhooks/out', { url: arg, events: o.events, secret: o.secret, name: o.name });
        return o.json ? console.log(JSON.stringify(h, null, 2)) : console.log(`${green('+')} ${h.id} ${h.url} ${dim(h.events.join(','))}${h.secret ? '' : yellow('  not signed: --secret NAME signs each delivery')}`);
      }
      if (action === 'test') {
        const r = await api('POST', `/webhooks/out/${encodeURIComponent(arg)}/test`, {});
        if (o.json) return console.log(JSON.stringify(r, null, 2));
        if (r.error) process.exitCode = 1;
        return console.log(r.error ? yellow(`Not delivered: ${r.error}`) : green(`Delivered: HTTP ${r.status}`));
      }
      if (action === 'on' || action === 'off') return (await api('PATCH', `/webhooks/out/${encodeURIComponent(arg)}`, { enabled: action === 'on' }), print(await api('GET', '/webhooks/out')));
      if (action === 'events') return (await api('PATCH', `/webhooks/out/${encodeURIComponent(arg)}`, { events: rest.join(',') }), print(await api('GET', '/webhooks/out')));
      if (action === 'rm') return (await api('DELETE', `/webhooks/out/${encodeURIComponent(arg)}`), print(await api('GET', '/webhooks/out')));
      throw new Error('agentmgr webhooks ls|add|test|on|off|events|rm|hosts');
    });

  const mcp = program.command('mcp').description("MCP servers and their tools as Claude Code has them in an agent's folder (or your home folder), and running one");
  mcp
    .command('list', { isDefault: true })
    .description('List the MCP servers, their status and tools')
    .argument('[agent]', "an agent: its folder's servers too (default: your home folder)")
    .option('-r, --refresh', "start the folder's MCP session again (reads the configuration again)")
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      const a = ref ? await resolveAgent(ref) : null;
      const r = await api('GET', `/mcp?agent=${encodeURIComponent(a?.id ?? 'home')}${opts.refresh ? '&refresh=1' : ''}`);
      if (opts.json) return console.log(JSON.stringify(r, null, 2));
      if (r.error) console.log(red(r.error));
      if (!r.servers.length) return console.log(dim(`No MCP servers in ${r.dir}.`));
      console.log(dim(`In ${r.dir}:`));
      for (const s of r.servers) {
        console.log(`${bold(s.name)}  ${s.status === 'connected' ? green(s.status) : yellow(s.status)}  ${dim([s.source, s.target].filter(Boolean).join('  '))}`);
        for (const t of s.tools) console.log(`  ${t.name}${t.readOnly ? dim('  read-only') : ''}${t.destructive ? red('  destructive') : ''}`);
      }
    });
  mcp
    .command('run')
    .description("Run a tool in the folder's MCP session: JSON arguments (or none) call it directly; plain words go through a one-off Claude Code call allowed only that tool. --session tells the agent to use it")
    .argument('<agent>', 'the agent, or "home" for your home folder')
    .argument('<server>')
    .argument('<tool>')
    .argument('[request...]', `its arguments as JSON ('{"query":"x"}'), or what it should do in plain words`)
    .option('-s, --session', 'tell the agent to use it in its session instead')
    .action(async (ref, server, tool, request, opts) => {
      await daemon();
      const agent = ref === 'home' ? 'home' : (await resolveAgent(ref)).id;
      const input = request.join(' ');
      const { parseArgs } = await import('./mcp.js');
      const r = await api('POST', '/mcp/run', { agent, server, tool, input, where: opts.session ? 'session' : parseArgs(input) ? 'direct' : 'workspace' });
      if (r.where === 'session') return console.log(`${green('✓')} asked ${r.agent.name} to use ${r.tool}; its answer is in the session`);
      console.log(r.text);
      console.log(dim(`(${r.tool}, ${(r.ms / 1000).toFixed(1)} s, ${r.where === 'direct' ? 'called directly' : 'through Claude Code'})`));
      if (r.isError) process.exitCode = 1;
    });
  mcp
    .command('signin')
    .description("Sign in to a server that needs it: prints the address to open. Claude Code keeps the sign-in")
    .argument('<agent>', 'the agent, or "home" for your home folder')
    .argument('<server>')
    .action(async (ref, server) => {
      await daemon();
      const agent = ref === 'home' ? 'home' : (await resolveAgent(ref)).id;
      const r = await api('POST', '/mcp/signin', { agent, server });
      if (!r.url) return console.log(`${green('✓')} ${server} is already signed in`);
      console.log(`Open this to sign in to ${bold(server)}:\n${r.url}`);
      console.log(dim(r.callback ? `When you finish there it connects by itself; check with: agentmgr mcp reconnect ${ref} ${server}` : `Then connect it again: agentmgr mcp reconnect ${ref} ${server}`));
    });
  mcp
    .command('reconnect')
    .description('Connect one server again (after signing in, or when it failed) and show its status')
    .argument('<agent>', 'the agent, or "home" for your home folder')
    .argument('<server>')
    .action(async (ref, server) => {
      await daemon();
      const agent = ref === 'home' ? 'home' : (await resolveAgent(ref)).id;
      const s = (await api('POST', '/mcp/reconnect', { agent, server })).servers.find((x) => x.name === server);
      console.log(`${bold(server)}  ${s?.status === 'connected' ? green(s.status) : yellow(s?.status ?? 'not listed')}${s ? dim(`  ${s.tools.length} tools`) : ''}`);
    });

  program
    .command('review')
    .description("Start a reviewer agent on someone else's pull request: it asks the critical questions and finds what blocks approval; nothing is posted")
    .argument('<pr>', 'the pull request link')
    .option('-p, --project <project>', 'the project to check it out in (default: the one whose repository it is)')
    .option('--notes <text>', 'what to look at closely')
    .action(async (url, o) => {
      await daemon();
      const a = await api('POST', '/reviews', { url, project: o.project, notes: o.notes });
      console.log(`${green('✓')} reviewer ${bold(a.name)} (${a.id}) started; see it with agentmgr reviews show ${a.id}`);
    });
  const reviewsCmd = program.command('reviews').description('Pull requests you review: reviewer agents and their verdicts, and requests with no reviewer yet');
  const verdictText = (r) => {
    if (!r.agent) return yellow('requested, no reviewer');
    if (!r.review?.verdict) return dim(r.status);
    const label = VERDICT_LABEL[r.review.verdict];
    const text = r.review.openBlockers ? `${label}: ${r.review.openBlockers} blocker${r.review.openBlockers === 1 ? '' : 's'}` : label;
    return r.review.verdict === 'blocked' ? red(text) : green(text);
  };
  reviewsCmd
    .command('ls', { isDefault: true })
    .description('The list, stale and blocked ones first')
    .option('--markdown', 'print every review as Markdown')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      if (opts.markdown) return console.log((await api('GET', '/reviews?format=markdown')).markdown);
      const { rows } = await api('GET', '/reviews');
      if (opts.json) return console.log(JSON.stringify(rows, null, 2));
      if (!rows.length) return console.log(dim('No reviews, and no pull requests waiting for your review.'));
      for (const r of rows) {
        console.log(`${bold(`${r.pr.repo ?? ''}#${r.pr.number}`)} ${truncate(r.pr.title ?? '', 60)}  ${verdictText(r)}${r.stale ? yellow('  (author pushed since)') : ''}${r.posted ? dim('  posted') : ''}`);
        console.log(dim(`  ${r.pr.url}${r.agent ? `  agent ${r.agent.name} (${r.agent.id})` : ''}`));
      }
    });
  reviewsCmd
    .command('show')
    .description("A reviewer's review: verdict, blockers, questions for the author, risks")
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('GET', `/reviews/${a.id}`);
      console.log(r.markdown);
      if (r.review) console.log(dim(`\nIds to post: ${[...r.review.blockers.filter((b) => b.status === 'open'), ...r.review.questions, ...r.review.nits].map((x) => x.id).join(' ') || 'none'}`));
    });
  reviewsCmd
    .command('post')
    .description('Post a pending review on GitHub, under your name, with the picked items (default: open blockers and questions); you submit it there')
    .argument('<agent>')
    .argument('[ids...]', 'items to send, e.g. b1 q2 n1')
    .action(async (ref, ids) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/reviews/${a.id}/post`, { ids: ids.length ? ids : null });
      console.log(`${green('✓')} pending review with ${r.ids.length} item${r.ids.length === 1 ? '' : 's'}: finish and submit it at ${r.url}${r.moved ? dim(`\n  ${r.moved} line comment(s) went in the body: their lines aren't in the diff`) : ''}`);
    });
  reviewsCmd
    .command('dismiss')
    .description("Take requested pull requests off the list (you won't have an agent review them)")
    .argument('<prs...>')
    .action(async (urls) => {
      await daemon();
      const r = await api('POST', '/reviews/dismiss', { urls });
      console.log(`${r.dismissed} dismissed`);
    });

  const qualityCmd = program.command('quality').description("What happened to the agents' pull requests after they merged: reverted, fixed afterwards, failed checks, or held up; by day, week, month, quarter and year");
  qualityCmd
    .command('show', { isDefault: true })
    .description('The share that held up over the last periods, and the pull requests of the current one')
    .option('-p, --period <period>', 'day, week, month, quarter or year', 'week')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', `/quality?period=${encodeURIComponent(opts.period)}`);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      for (const p of v.periods.slice(0, 6)) {
        const t = p.totals;
        console.log(`${bold(p.label.padEnd(22))} ${String(t.prs).padStart(3)} PRs  ${(t.heldPct == null ? '—' : `${t.heldPct}%`).padStart(4)} held up  ${t.reverted} reverted  ${t.fixed} fixed after  ${t.broke} failed checks${t.problem ? `  ${t.problem} marked` : ''}${t.unchecked ? dim(`  ${t.unchecked} not looked at`) : ''}${p.current ? dim('  (so far)') : ''}`);
      }
      const now = v.periods[0];
      const items = v.items.filter((it) => now.items.includes(it.url));
      if (items.length) console.log('');
      const word = { incident: 'incident in production', reverted: 'reverted', fixed: 'fixed afterwards', broke: 'failed checks', problem: 'a problem (yours)', clean: 'held up', watching: 'fine so far', unchecked: 'not looked at' };
      for (const it of items) console.log(`  ${truncate(`#${it.number ?? '?'} ${it.title}`, 54).padEnd(54)} ${(['clean', 'watching'].includes(it.verdict) ? green : it.verdict === 'unchecked' ? dim : yellow)(word[it.verdict].padEnd(17))} ${dim(it.url)}`);
      if (!v.github) console.log(dim('\nGitHub is not asked here, so nothing is looked at.'));
    });
  qualityCmd
    .command('record')
    .description("The track record: what was said when each pull request merged (the agent's own confidence, the scorecard, whether its tests were tested, the model, how far it ran without you) against what held up; and the level of \"Without you\" each project's record supports")
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      if (opts.json) return console.log(JSON.stringify(await api('GET', '/quality/record'), null, 2));
      const r = await api('GET', '/quality/record');
      console.log((await api('GET', '/quality/record?format=md')).markdown);
      for (const p of r.projects.filter((x) => x.suggestion)) console.log(dim(`\nSet it: agentmgr autonomy --project "${p.label}" --default ${p.suggestion.level}`));
    });
  qualityCmd
    .command('incident <title>')
    .description('Report an incident from production. It is linked to the merged pull request it belongs to (by --pr, the --commit it was seen on, or --files from its stack trace), which then counts as one that did not hold up, in Quality, the track record and the weekly summary. For a monitoring tool or a script: POST /api/quality/incident with the same fields.')
    .option('--pr <url>', 'the pull request it belongs to')
    .option('--commit <sha>', 'the commit or release it was seen on')
    .option('--files <list>', 'files from its stack trace, comma separated')
    .option('--url <url>', 'a link to the incident in your monitoring tool')
    .option('--id <id>', 'its id in your monitoring tool: reported again, it is not counted twice')
    .option('--at <date>', 'when it happened (default: now)')
    .action(async (title, o) => {
      await daemon();
      const it = await api('POST', '/quality/incident', { title, pr: o.pr, commit: o.commit, files: o.files, url: o.url, id: o.id, at: o.at, source: 'cli' });
      console.log(`${green('✓')} linked to #${it.number ?? '?'} ${bold(it.title)} ${dim(`(matched by ${it.matchedBy})`)}`);
    });
  qualityCmd
    .command('mark <pr-url>')
    .description('Say what a merged pull request was: not a problem, a problem, or back to what was found')
    .option('--clean', 'it was not a problem')
    .option('--problem', 'it was a problem')
    .option('--found', 'back to what was found')
    .option('--note <text>', 'why, in a line')
    .action(async (url, o) => {
      await daemon();
      if ([o.clean, o.problem, o.found].filter(Boolean).length !== 1) throw new Error('Give one of --clean, --problem or --found');
      const it = await api('POST', '/quality/mark', { url, verdict: o.clean ? 'clean' : o.problem ? 'problem' : null, note: o.note ?? '' });
      console.log(`${green('✓')} #${it.number ?? '?'} ${bold(it.title)}: ${it.verdict}`);
    });
  qualityCmd
    .command('report')
    .description('The report for a period, as Markdown')
    .option('-k, --kind <kind>', 'day, week, month, quarter or year', 'week')
    .option('--current', 'the period so far, not the one just ended')
    .action(async (o) => {
      await daemon();
      console.log((await api('GET', `/quality/report?kind=${encodeURIComponent(o.kind)}${o.current ? '&current=1' : ''}`)).markdown);
    });
  qualityCmd
    .command('set')
    .description('Settings: how many days after a merge are watched, and on or off')
    .option('--days <n>', 'days watched after each merge (1 to 90)')
    .option('--on', 'look at merged pull requests')
    .option('--off', 'stop looking')
    .action(async (o) => {
      await daemon();
      const patch = { ...(o.days !== undefined ? { watchDays: Number(o.days) } : {}), ...(o.on ? { enabled: true } : {}), ...(o.off ? { enabled: false } : {}) };
      const v = Object.keys(patch).length ? await api('PUT', '/quality', patch) : await api('GET', '/quality');
      console.log(`quality: ${v.settings.enabled ? 'on' : 'off'}, ${v.settings.watchDays} days watched after each merge`);
    });

  // Learning (learning.js): what agents' work taught Agent Manager, tried in practice and taught to the others.
  const learningCmd = program.command('learning').description("What agents' work taught Agent Manager: see it, try it in practice, teach it to the agents (off until turned on)");
  const lessonIn = async (ref) => {
    const v = await api('GET', '/learning');
    const hits = v.repos.flatMap((r) => [...r.proposed, ...r.taught].filter((l) => l.id.startsWith(ref)).map((l) => ({ key: r.key, l })));
    if (hits.length !== 1) throw new Error(hits.length ? `"${ref}" fits ${hits.length} lessons: give more of its id` : `No lesson "${ref}" (see: agentmgr learning)`);
    return hits[0];
  };
  learningCmd
    .command('show', { isDefault: true })
    .description('What was learned and waits for your word, what was taught, and how each did in practice')
    .option('--json', 'print it as JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', '/learning');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const { VERDICTS, STATUS } = await import('./practice.js');
      const s = v.settings;
      console.log(s.enabled ? `${green('Learning is on')} ${dim(`${v.callsToday} of ${s.dailyCalls} calls today · ${v.attemptsThisWeek} of ${s.weeklyAttempts} practice sessions in the last 7 days`)}` : `Learning is off ${dim('(agentmgr learning on)')}`);
      const how = (l) => {
        const p = v.practice.find((x) => x.id === l.practiceId);
        return p ? dim(`  [${p.status === 'done' ? VERDICTS[p.result.verdict] : STATUS[p.status]}: agentmgr learning result ${p.id}]`) : '';
      };
      for (const r of v.repos) {
        console.log(`\n${bold(r.name)}`);
        for (const l of r.proposed) console.log(`  ${yellow('learned')} ${dim(l.id)} ${l.text || dim('(not worded yet)')}${how(l)}\n          ${dim([l.source?.title, l.source?.detail].filter(Boolean).join(' · '))}`);
        for (const l of r.taught) console.log(`  ${green('taught')}  ${dim(l.id)} ${l.text}${how(l)}`);
      }
    });
  for (const [name, on] of [['on', true], ['off', false]]) {
    const c = learningCmd.command(name).description(on ? "Learn from every agent's work from now on" : 'Stop learning; what was taught stays');
    if (on) c.option('--calls <n>', 'at most this many model calls a day to learn (20)').option('--sessions <n>', 'at most this many agent sessions a week to practice by itself (12; 0 for only when you ask)');
    c.action(async (opts) => {
      await daemon();
      const n = (x) => (x === undefined ? undefined : Number(x));
      const s = await api('PUT', '/learning', { enabled: on, dailyCalls: n(opts.calls), weeklyAttempts: n(opts.sessions) });
      console.log(on ? `${green('✓')} It learns from each agent that finishes: at most ${s.dailyCalls} calls a day, and ${s.weeklyAttempts} practice sessions a week` : `${green('✓')} Learning is off`);
    });
  }
  learningCmd
    .command('from')
    .description('Read one agent\'s work for lessons now')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const { lessons } = await api('POST', `/learning/from/${a.id}`, {});
      if (!lessons.length) return console.log('Nothing in it that the next agent should do differently.');
      for (const l of lessons) console.log(`${yellow('learned')} ${dim(l.id)} ${l.text}\n        ${dim(l.source.detail)}`);
    });
  learningCmd
    .command('practice')
    .description('Agents redo finished tasks with a lesson and without it, to see whether it helps')
    .argument('<lesson>', 'its id, or the start of it')
    .option('--tasks <agents>', 'the finished agents whose tasks to redo, comma separated (up to 3 are picked)')
    .option('--repeats <n>', 'how often each side does each task, 1 to 3', '1')
    .option('--check <command>', 'the test command, run in a fresh copy: "npm ci && npm test" (found from the repository)')
    .option('--hosts', 'also on the other computers of your hub that allow it')
    .option('--dry-run', 'only show the tasks and how many sessions it takes')
    .action(async (ref, opts) => {
      await daemon();
      const { key, l } = await lessonIn(ref);
      const o = await api('POST', '/practice/options', { key, lessonId: l.id });
      const wanted = opts.tasks?.split(',').map((x) => x.trim()).filter(Boolean);
      const can = o.tasks.filter((t) => t.can);
      const picked = wanted ? wanted.map((w) => can.find((t) => t.agentId === w || t.name === w) ?? (() => { throw new Error(`"${w}" can't be done again (see --dry-run)`); })()) : [...can].sort((a, b) => b.tests - a.tests).slice(0, 3);
      const command = opts.check ?? o.command;
      const n = picked.length * Number(opts.repeats) * 2;
      for (const t of picked) console.log(`  ${t.name} ${dim(t.tests ? 'came with tests' : 'no tests: scored by a model only')}`);
      if (opts.dryRun) {
        for (const t of o.tasks.filter((x) => !x.can)) console.log(dim(`  left out: ${t.name}, ${t.why}`));
        return console.log(`${n} agent sessions${command ? `, scored with: ${command}` : ''}`);
      }
      const r = await api('POST', '/practice', { key, lessonId: l.id, tasks: picked.map((t) => t.agentId), repeats: Number(opts.repeats), command, hosts: Boolean(opts.hosts) });
      console.log(`${green('✓')} Started: ${n} agent sessions${dim(`   (agentmgr learning result ${r.id})`)}`);
    });
  learningCmd
    .command('result')
    .description('How a practice went')
    .argument('<practice>')
    .option('--stop', 'stop it; what is finished counts')
    .option('--json', 'print it as JSON')
    .action(async (id, opts) => {
      await daemon();
      const { practiceMarkdown } = await import('./practice.js');
      const r = opts.stop ? await api('POST', `/practice/${encodeURIComponent(id)}/stop`, {}) : await api('GET', `/practice/${encodeURIComponent(id)}`);
      process.stdout.write(opts.json ? `${JSON.stringify(r, null, 2)}\n` : practiceMarkdown(r));
    });
  learningCmd
    .command('teach')
    .description('Give a lesson to every later agent in its repository, and tell those at work there now')
    .argument('<lesson>')
    .option('--text <text>', 'in your words')
    .option('--later-only', 'do not tell the agents at work now')
    .action(async (ref, opts) => {
      await daemon();
      const { key, l } = await lessonIn(ref);
      const { lesson, told } = await api('POST', '/learning/teach', { key, id: l.id, text: opts.text ?? l.text, tellNow: !opts.laterOnly });
      console.log(`${green('✓')} Taught: ${lesson.text}${told.length ? dim(`   (told ${told.map((a) => a.name).join(', ')})`) : ''}`);
    });

  const standardsCmd = program.command('standards').description('What every change in a repository has to meet: lessons from what went wrong, high-risk paths that are never merged without you, and the checks the app runs itself');
  standardsCmd
    .command('show [repo]', { isDefault: true })
    .description('The lessons, high-risk paths and checks of each repository (or one)')
    .option('--json', 'print JSON')
    .action(async (repo, opts) => {
      await daemon();
      const v = await api('GET', '/standards');
      const repos = repo ? v.repos.filter((r) => r.key === repo || r.name === repo || r.name.split('/').at(-1) === repo) : v.repos;
      if (opts.json) return console.log(JSON.stringify(repo ? repos : v, null, 2));
      if (!repos.length) return console.log(dim(repo ? `No repository "${repo}" here.` : 'No repository yet: standards are per repository agents have worked in.'));
      for (const r of repos) {
        console.log(`${bold(r.name)} ${dim(r.key)}`);
        console.log(`  Lessons: ${r.lessons.length}${r.proposed.length ? yellow(`, ${r.proposed.length} proposed`) : ''}`);
        for (const l of r.lessons) {
          console.log(`    ${dim(l.id)} ${l.text}${l.usage?.checked ? dim(` (scored ${l.usage.checked}: followed ${l.usage.followed}, not followed ${l.usage.broken}${l.usage.overruled ? `, ${l.usage.overruled} merged anyway` : ''})`) : ''}`);
          if (l.stale) console.log(`      ${yellow('may retire:')} ${l.stale.text} ${dim(`agentmgr standards lesson ${r.key} --retire ${l.id}   (or --keep)`)}`);
        }
        for (const l of r.retired ?? []) console.log(`    ${dim(l.id)} ${dim(`retired: ${l.text}`)}`);
        for (const l of r.proposed) console.log(`    ${dim(l.id)} ${yellow('proposed')} ${l.text || dim('(not worded yet)')} ${dim(`#${l.source?.number ?? '?'} ${truncate(l.source?.title ?? '', 40)}: ${l.source?.detail ?? ''}`)}`);
        console.log(`  High-risk paths: ${r.risk.length ? '' : dim('none')}`);
        for (const x of r.risk) console.log(`    ${x.pattern}${x.why ? dim(` (${x.why})`) : ''}`);
        console.log(`  Quality bar: ${[r.bar.tests ? 'tests changed with the code' : null, r.bar.secrets ? 'no secrets in the changes' : null].filter(Boolean).join(', ') || dim('no built-in checks')}`);
        for (const c of r.bar.checks) console.log(`    ${c.name}: ${dim(c.command)}`);
        for (const c of r.suggested) console.log(dim(`    suggested: ${c.name}: ${c.command}`));
      }
    });
  standardsCmd
    .command('lesson <repo> [text]')
    .description('Add a lesson (one line); or with --accept, --dismiss or --draft and an id, decide a proposed one; --retire, --keep or --unretire one that has had its day')
    .option('--accept <id>', 'accept a proposed lesson (with [text] as its wording, if given)')
    .option('--dismiss <id>', 'dismiss a lesson')
    .option('--draft <id>', 'have a model word a proposed lesson')
    .option('--retire <id>', 'retire a lesson: agents are no longer given it, and it is kept to put back')
    .option('--keep <id>', 'keep a lesson that offers to retire (it asks again once its count doubles)')
    .option('--unretire <id>', 'put a retired lesson back')
    .action(async (repo, text, o) => {
      await daemon();
      if (o.retire) return (await api('PUT', `/standards/lessons/${o.retire}`, { key: repo, state: 'retired' }), console.log(`${green('✓')} retired`));
      if (o.keep) return (await api('PUT', `/standards/lessons/${o.keep}`, { key: repo, keep: true }), console.log(`${green('✓')} kept`));
      if (o.unretire) return (await api('PUT', `/standards/lessons/${o.unretire}`, { key: repo, state: 'accepted' }), console.log(`${green('✓')} put back`));
      if (o.draft) return console.log((await api('POST', `/standards/lessons/${o.draft}/draft`, { key: repo })).text);
      if (o.dismiss) return (await api('DELETE', `/standards/lessons/${o.dismiss}?key=${encodeURIComponent(repo)}`), console.log(`${green('✓')} dismissed`));
      const l = o.accept ? await api('PUT', `/standards/lessons/${o.accept}`, { key: repo, state: 'accepted', ...(text ? { text } : {}) }) : await api('POST', '/standards/lessons', { key: repo, text });
      console.log(`${green('✓')} ${l.text}`);
    });
  standardsCmd
    .command('risk <repo> [patterns...]')
    .description('Mark paths high risk (src/auth/**, **/migrations/**, *.sql); with --remove, unmark them')
    .option('--why <text>', 'why, in a few words')
    .option('--remove', 'unmark the patterns')
    .action(async (repo, patterns, o) => {
      await daemon();
      const cur = (await api('GET', '/standards')).repos.find((r) => r.key === repo || r.name === repo || r.name.split('/').at(-1) === repo);
      if (!cur) throw new Error(`No repository "${repo}" here`);
      const risk = o.remove ? cur.risk.filter((x) => !patterns.includes(x.pattern)) : [...cur.risk.filter((x) => !patterns.includes(x.pattern)), ...patterns.map((pattern) => ({ pattern, why: o.why ?? '' }))];
      const r = patterns.length ? await api('PUT', '/standards/repo', { key: cur.key, risk }) : cur;
      console.log(r.risk.length ? r.risk.map((x) => `${x.pattern}${x.why ? dim(` (${x.why})`) : ''}`).join('\n') : dim('No high-risk paths'));
    });
  standardsCmd
    .command('bar <repo>')
    .description('The checks the app runs on changes before they are scored')
    .option('--add <name=command>', 'add a check, e.g. "Lint=npm run lint" (repeat for more)', (v, all) => [...all, v], [])
    .option('--remove <name>', 'remove a check (repeat for more)', (v, all) => [...all, v], [])
    .option('--tests', 'code changes need a test file changed too')
    .option('--no-tests', 'they do not')
    .option('--secrets', 'no keys or tokens on the added lines')
    .option('--no-secrets', 'do not look for them')
    .action(async (repo, o, cmd) => {
      await daemon();
      const cur = (await api('GET', '/standards')).repos.find((r) => r.key === repo || r.name === repo || r.name.split('/').at(-1) === repo);
      if (!cur) throw new Error(`No repository "${repo}" here`);
      const set = (n) => cmd.getOptionValueSource(n) === 'cli';
      const added = o.add.map((v) => {
        const i = v.indexOf('=');
        if (i < 1) throw new Error(`--add takes name=command, not "${v}"`);
        return { name: v.slice(0, i).trim(), command: v.slice(i + 1).trim() };
      });
      const checks = [...cur.bar.checks.filter((c) => !o.remove.includes(c.name) && !added.some((a) => a.name === c.name)), ...added];
      const change = added.length || o.remove.length || set('tests') || set('secrets');
      const r = change ? await api('PUT', '/standards/repo', { key: cur.key, bar: { checks, ...(set('tests') ? { tests: o.tests } : {}), ...(set('secrets') ? { secrets: o.secrets } : {}) } }) : cur;
      console.log(`tests changed with the code: ${r.bar.tests ? 'required' : 'not required'}; secrets: ${r.bar.secrets ? 'looked for' : 'not looked for'}`);
      for (const c of r.bar.checks) console.log(`${c.name}: ${dim(c.command)}`);
    });
  standardsCmd
    .command('run <agent>')
    .description("Run the repository's bar on an agent's changes now, and show the high-risk paths they touch")
    .action(async (ref) => {
      await daemon();
      const r = await api('POST', `/agents/${encodeURIComponent(ref)}/standards`, {});
      if (!r) return console.log(dim('Standards are turned off.'));
      for (const x of r.bar?.results ?? []) console.log(`${x.ok ? green('✓') : yellow('✗')} ${x.name}${x.command ? dim(` (${x.command})`) : ''}${x.ok ? '' : `\n${dim(x.tail)}`}`);
      if (!r.bar) console.log(dim('No checks set for this repository.'));
      if (r.risk.length) console.log(yellow(`High-risk paths touched: ${r.risk.map((x) => x.path).join(', ')}`));
      if (r.bar && !r.bar.ok) process.exitCode = 1;
    });

  program
    .command('productivity')
    .description("Agents and you: pull requests merged each week by the agents here, by you with an AI assistant and by you by hand, the ones you reviewed, and how long each kind took to merge")
    .option('-w, --weeks <n>', 'how many weeks back (1 to 26)', '8')
    .option('--refresh', 'ask GitHub again now (otherwise at most every 15 minutes)')
    .option('--markdown', 'as Markdown, for a doc or a review')
    .option('--json', 'print JSON')
    .action(async (o) => {
      await daemon();
      const v = await api('GET', `/productivity?weeks=${encodeURIComponent(o.weeks)}${o.refresh ? '&refresh=1' : ''}`);
      if (o.json) return console.log(JSON.stringify(v, null, 2));
      if (o.markdown) return console.log(v.markdown);
      const hrs = (h) => (h == null ? '—' : h < 48 ? `${h} h` : `${Math.round(h / 24)} d`);
      console.log(dim(`${'Week'.padEnd(22)} ${'Agents'.padStart(6)} ${'No PR'.padStart(6)} ${'You+AI'.padStart(6)} ${'By hand'.padStart(7)} ${'Share'.padStart(6)} ${'Reviewed'.padStart(8)}`));
      for (const r of v.weeks) console.log(`${r.label.padEnd(22)} ${String(r.agents).padStart(6)} ${String(r.finished).padStart(6)} ${String(r.withAi).padStart(6)} ${String(r.byHand).padStart(7)} ${(r.agentShare == null ? '—' : `${r.agentShare}%`).padStart(6)} ${String(r.reviewed).padStart(8)}${r.current ? dim('  (so far)') : ''}`);
      const t = v.totals;
      console.log(`\n${bold(`${t.merged} merged`)}: ${t.agents} by agents${t.agentShare == null ? '' : ` (${t.agentShare}%)`}, ${t.withAi} by you with AI, ${t.byHand} by hand; ${t.finished} tasks finished with no pull request; ${t.reviewed} reviewed`);
      console.log(dim(`Opened to merged, the middle one: agents ${hrs(t.hoursToMerge.agents)}, you with AI ${hrs(t.hoursToMerge.withAi)}, by hand ${hrs(t.hoursToMerge.byHand)}`));
      if (!v.github.ok) console.log(yellow(`Your own pull requests aren't counted: ${v.github.error}`));
    });

  const valueCmd = program.command('value').description('What the delivered work is worth (AI estimates you can correct), and the pull requests merged, by day, week, month, quarter and year, with reports for management');
  const money = (n, cur = 'USD') => (n == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n));
  valueCmd
    .command('show', { isDefault: true })
    .description('Totals for the last periods and the items in the current one')
    .option('-p, --period <period>', 'day, week, month, quarter or year', 'week')
    .option('--json', 'print JSON')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', `/value?period=${encodeURIComponent(opts.period)}`);
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      const cur = v.settings.currency;
      for (const p of v.periods.slice(0, 6)) {
        const t = p.totals;
        console.log(`${bold(p.label.padEnd(22))} ${money(t.valueUsd, cur).padStart(9)} value  ${money(t.revenueUsd, cur).padStart(9)} revenue  ${String(t.humanHours).padStart(5)} h  ${t.items} items  ${t.prs} PRs${t.leverage ? dim(`  ${t.leverage}× leverage`) : ''}${p.current ? dim('  (so far)') : ''}`);
      }
      const now = v.periods[0];
      const items = v.items.filter((it) => now.items.includes(it.agentId));
      if (items.length) console.log('');
      for (const it of items) console.log(`  ${truncate(it.title, 50).padEnd(50)} ${money(it.value.valueUsd, cur).padStart(9)} ${dim(`${it.value.humanHours ?? '—'} h · ${it.value.category ?? '—'}${it.value.yours.length ? ' · edited' : it.est ? '' : ' · no estimate yet'}  ${it.agentId}`)}`);
      if (v.pending) console.log(dim(`\n${v.pending} waiting for an estimate`));
    });
  valueCmd
    .command('edit')
    .description("Correct an item's figures (\"\" puts one back to the AI's estimate)")
    .argument('<agent>')
    .option('--hours <n>', 'engineering hours it saved')
    .option('--savings <usd>', 'other savings, first year')
    .option('--revenue <usd>', 'potential revenue, first year')
    .option('--strategic <0-5>', 'strategic weight')
    .option('--your-hours <n>', 'your own time on it')
    .option('--category <name>', 'cost savings, revenue, risk reduction, quality, customer experience, strategic or maintenance')
    .option('--summary <text>', 'one sentence for management')
    .option('--exclude', "don't count it")
    .option('--include', 'count it again')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const val = (x, n = true) => (x === undefined ? undefined : x === '' ? null : n ? Number(x) : x);
      const patch = Object.fromEntries(
        Object.entries({ humanHours: val(o.hours), savingsUsd: val(o.savings), revenueUsd: val(o.revenue), strategic: val(o.strategic), yourHours: val(o.yourHours), category: val(o.category, false), summary: val(o.summary, false) }).filter(([, x]) => x !== undefined),
      );
      let it = Object.keys(patch).length ? await api('PATCH', `/value/items/${a.id}`, patch) : null;
      if (o.exclude || o.include) it = await api('POST', `/value/items/${a.id}/exclude`, { excluded: Boolean(o.exclude) });
      if (!it) throw new Error('Nothing to change: give --hours, --revenue, … or --exclude');
      console.log(`${green('✓')} ${bold(it.title)}: ${money(it.value.valueUsd)} value, ${money(it.value.revenueUsd)} revenue, ${it.value.humanHours ?? '—'} h${it.excluded ? dim(' (not counted)') : ''}`);
    });
  valueCmd
    .command('estimate')
    .description('Estimate an item now (again)')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const it = await api('POST', `/value/items/${a.id}/estimate`);
      if (it.estError) throw new Error(it.estError);
      console.log(`${green('✓')} ${bold(it.title)}: ${it.est.humanHours} h, ${it.est.category}. ${it.est.summary}`);
    });
  valueCmd
    .command('report')
    .description('The report for the period just ended (or --current), as Markdown; --send to Slack and Google Drive as set')
    .option('-k, --kind <kind>', 'day, week, month, quarter or year', 'week')
    .option('--current', 'the current period so far')
    .option('--send', 'send it now')
    .action(async (o) => {
      await daemon();
      if (!o.send) return console.log((await api('GET', `/value/report?kind=${encodeURIComponent(o.kind)}${o.current ? '&current=1' : ''}`)).markdown);
      const r = await api('POST', '/value/report', { kind: o.kind, current: Boolean(o.current) });
      console.log(`${green('✓')} ${r.period.label}: saved to ${r.sent.file}${r.sent.slack ? ', sent to Slack' : ''}${r.sent.drive?.url ? `, Google Doc ${r.sent.drive.url}` : ''}${r.sent.drive?.error ? red(`; Google Drive: ${r.sent.drive.error}`) : ''}`);
    });
  valueCmd
    .command('set')
    .description('Settings: your rates, the estimates, and when reports go out')
    .option('--rate <usd>', 'a loaded engineering hour')
    .option('--currency <code>', 'e.g. USD, EUR')
    .option('--your-minutes <n>', 'your time per item unless set on it')
    .option('--ai <on|off>', 'estimate delivered work with AI')
    .option('--notes <text>', 'context for the estimates: your company, customers, what revenue means')
    .option('--reports <list>', 'which reports, comma separated: daily,weekly,monthly,quarterly (or none)')
    .option('--at <HH:MM>', 'when reports go out')
    .option('--slack <on|off>', 'send reports to Slack')
    .option('--drive <on|off>', 'save reports as Google Docs')
    .action(async (o) => {
      await daemon();
      const on = (x) => (x === undefined ? undefined : /^(on|yes|true|1)$/i.test(x));
      const kinds = o.reports === undefined ? null : o.reports.split(',').map((x) => x.trim());
      const report = Object.fromEntries(
        Object.entries({
          ...(kinds ? { daily: kinds.includes('daily'), weekly: kinds.includes('weekly'), monthly: kinds.includes('monthly'), quarterly: kinds.includes('quarterly') } : {}),
          at: o.at,
          slack: on(o.slack),
          drive: on(o.drive),
        }).filter(([, x]) => x !== undefined),
      );
      const patch = Object.fromEntries(
        Object.entries({ hourlyRate: o.rate === undefined ? undefined : Number(o.rate), currency: o.currency?.toUpperCase(), yourMinutes: o.yourMinutes === undefined ? undefined : Number(o.yourMinutes), ai: on(o.ai), notes: o.notes, ...(Object.keys(report).length ? { report } : {}) }).filter(([, x]) => x !== undefined),
      );
      const v = await api('PUT', '/value', patch);
      const s = v.settings;
      const r = s.report;
      console.log(`engineering hour ${money(s.hourlyRate, s.currency)} · your time ${s.yourMinutes} min per item · AI estimates ${s.ai ? `on (at most ${s.maxPerDay} a day)` : 'off'}`);
      console.log(`reports: ${['daily', 'weekly', 'monthly', 'quarterly'].filter((k) => r[k]).join(', ') || 'none'} at ${r.at}${r.slack ? ' · Slack' : ''}${r.drive ? ' · Google Drive' : ''}`);
    });

  program
    .command('spend')
    .description('What agents cost today and lately, and spending limits')
    .option('--per-agent <usd>', 'limit for each agent ("" for none)')
    .option('--per-day <usd>', 'limit for all agents a day ("" for none)')
    .action(async (opts) => {
      await daemon();
      const patch = {};
      if (opts.perAgent !== undefined) patch.perAgentUsd = opts.perAgent === '' ? null : Number(opts.perAgent);
      if (opts.perDay !== undefined) patch.perDayUsd = opts.perDay === '' ? null : Number(opts.perDay);
      const b = Object.keys(patch).length ? await api('PUT', '/budgets', patch) : await api('GET', '/budgets');
      const m = (n) => `$${Number(n ?? 0).toFixed(2)}`;
      console.log(`${bold('Today')}: ${m(b.today.total)}${b.perDayUsd ? ` of ${m(b.perDayUsd)}` : ''}   ${dim(`each agent at most ${b.perAgentUsd ? m(b.perAgentUsd) : 'no limit'}`)}`);
      for (const d of b.days.slice(1, 8)) console.log(dim(`  ${d.day}  ${m(d.total)}`));
      for (const a of b.agents.slice(0, 15)) console.log(`  ${m(a.cost).padStart(8)}  ${bold(a.name)}${a.limit ? dim(`  budget ${m(a.limit)}`) : ''}${a.hit ? red('  reached') : ''}`);
      console.log(dim(b.note));
    });

  program
    .command('design')
    .description("A project's system design (yours to write): print it, set it from a file, or ask for a critique")
    .argument('<shortcut>')
    .option('--file <path>', 'set the design from this Markdown file')
    .option('--critique', 'ask a sparring partner for risks, alternatives, open questions and contradictions')
    .action(async (sc, o) => {
      await daemon();
      const at = `/systems/${encodeURIComponent(sc)}`;
      if (o.file) {
        const v = await api('PUT', at, { markdown: fs.readFileSync(o.file, 'utf8') });
        console.log(`${green('✓')} saved; ${v.parts.length} parts${v.proposal ? `; ${v.proposal.items.length} pieces of work proposed (☰ → System design to add them to the backlog)` : ''}`);
        return;
      }
      if (o.critique) return console.log((await api('POST', `${at}/critique`)).markdown);
      const v = await api('GET', at);
      console.log(v.markdown ?? dim(`No design yet. Start from this outline (agentmgr design ${sc} --file SYSTEM.md):\n\n${v.template}`));
    });

  program
    .command('focus')
    .description('A focus block: for a while only what needs your judgement reaches you; chores and alerts wait for the end')
    .argument('[minutes]', 'how long (default 90), or off')
    .option('--why <text>', 'what you are thinking about')
    .action(async (min, o) => {
      await daemon();
      const s = min === 'off' ? await api('DELETE', '/focus') : min || o.why ? await api('POST', '/focus', { minutes: Number(min) || 90, why: o.why }) : await api('GET', '/focus');
      console.log(s.on ? `◐ Focus until ${new Date(s.until).toLocaleTimeString()}${s.why ? ` (${s.why})` : ''}${s.held ? dim(` · ${s.held} held`) : ''}` : `Focus off${s.minutesToday ? dim(` · ${s.minutesToday} min of thinking today`) : ''}`);
    });

  const cloudCmd = program.command('cloud').description('Cloud runs: agents on GitHub Actions, so work goes on while this computer is off');
  cloudCmd
    .command('setup')
    .description("Set a project up: the Claude token as a repository secret, and the workflow in a pull request to merge")
    .argument('<shortcut>')
    .action(async (sc) => {
      await daemon();
      const r = await api('POST', `/cloud/setup/${encodeURIComponent(sc)}`);
      console.log(r.workflow ? `${green('✓')} ${r.slug} is ready for cloud runs (token secret set)` : `${green('✓')} token secret set on ${r.slug}; merge ${r.setupPr} to turn cloud runs on`);
    });
  cloudCmd
    .command('status')
    .argument('<shortcut>')
    .action(async (sc) => {
      await daemon();
      const r = await api('GET', `/cloud/status/${encodeURIComponent(sc)}`);
      console.log(`${r.slug}: ${r.ready ? green('ready') : yellow('not ready')}  ${dim(`workflow ${r.workflow ? 'on the default branch' : r.setupPr ? `in ${r.setupPr}` : 'missing'} · token secret ${r.secret === null ? 'unknown' : r.secret ? 'set' : 'missing'}`)}`);
      if (r.outdated) console.log(yellow(`Its workflow is from an older version: ${r.updatePr ? `merge ${r.updatePr}` : `agentmgr cloud update ${sc}`} so runs install the dependencies first and check pages in a browser.`));
    });
  cloudCmd
    .command('update')
    .description("Replace an older workflow with this version's, in a pull request to merge: runs install the project's dependencies first and check pages in a browser")
    .argument('<shortcut>')
    .action(async (sc) => {
      await daemon();
      const r = await api('POST', `/cloud/update/${encodeURIComponent(sc)}`);
      console.log(r.outdated ? `${green('✓')} merge ${r.updatePr} to use the new workflow on ${r.slug}` : `${green('✓')} ${r.slug}'s workflow is up to date`);
    });
  cloudCmd
    .command('run')
    .description('Start an agent on GitHub Actions')
    .argument('<shortcut>')
    .argument('<request>')
    .option('--base <branch>', 'start from this branch (default: the default branch)')
    .action(async (sc, intent, o) => {
      await daemon();
      const r = await api('POST', '/cloud/runs', { project: sc, intent, base: o.base });
      console.log(`${green('✓')} cloud run ${r.id} started in ${r.slug}; it pushes agentmgr/cloud-${r.id} and opens a pull request (agentmgr cloud ls)`);
    });
  cloudCmd
    .command('move')
    .description("Move an agent working here to the cloud: its changes committed and pushed to its branch, its session closed, a run started from there; 'continue' brings it back")
    .argument('<agent>')
    .option('--force', 'even if it is in the middle of a turn (it is interrupted)')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/cloud`, { force: Boolean(o.force) }).catch((e) => {
        throw /is working/.test(e.message) ? new Error(`${e.message} (--force moves it anyway)`) : e;
      });
      console.log(`${green('✓')} ${a.name} moved to the cloud: run ${r.id} in ${r.slug}, from ${r.base}. When it is done: agentmgr cloud continue ${r.id}`);
    });
  cloudCmd
    .command('ls')
    .alias('list')
    .action(async () => {
      await daemon();
      for (const r of await api('GET', '/cloud/runs')) console.log(`${r.id}  ${r.status.padEnd(11)} ${r.slug}  ${r.intent.slice(0, 60)}${r.pr ? `  ${r.pr}` : r.url ? dim(`  ${r.url}`) : ''}${r.looks?.length ? dim(`  ${r.looks.length} screenshot${r.looks.length === 1 ? '' : 's'}`) : ''}`);
    });
  cloudCmd
    .command('continue')
    .description("Start a local agent on a finished run's branch")
    .argument('<id>')
    .action(async (id) => {
      await daemon();
      const a = await api('POST', `/cloud/runs/${id}/continue`);
      console.log(`${green('✓')} ${a.name} continues cloud run ${id} here`);
    });

  program
    .command('slack')
    .description('Start and talk to agents from Slack: mention the app with a request, reply in its thread (a Slack app in Socket Mode)')
    .argument('[state]', 'on | off (omit to show)')
    .option('--app-token <xapp>', 'the app-level token (xapp-…, with connections:write)')
    .option('--bot-token <xoxb>', 'the bot token (xoxb-…: app_mentions:read, chat:write, channels:history, groups:history, im:history)')
    .option('--users <ids>', 'Slack member IDs allowed to use it (U…, comma-separated)')
    .option('--project <shortcut>', 'the project an agent starts in when the message names none')
    .action(async (state, o) => {
      await daemon();
      if (state && !['on', 'off'].includes(state)) throw new Error('Use: agentmgr slack [on|off] [--app-token …] [--bot-token …] [--users U…] [--project sc]');
      const body = { ...(o.appToken ? { appToken: o.appToken } : {}), ...(o.botToken ? { botToken: o.botToken } : {}), ...(o.users ? { users: o.users } : {}), ...(o.project !== undefined ? { project: o.project } : {}), ...(state ? { enabled: state === 'on' } : {}) };
      const v = Object.keys(body).length ? await api('PUT', '/slackbot', body) : await api('GET', '/slackbot');
      console.log(`Slack ${v.enabled ? green('on') : dim('off')}${v.connected ? `  connected to ${v.team}` : v.enabled ? yellow('  not connected') : ''}${v.error ? yellow(`  (${v.error})`) : ''}`);
      console.log(dim(`app token ${v.appToken ?? '—'} · bot token ${v.botToken ?? '—'} · people ${v.users.join(', ') || '—'} · default project ${v.project ?? '—'} · ${v.threads} agent threads`));
    });

  program
    .command('stack <agent>')
    .description("Open an agent's big change as a stack of small pull requests, each on the one below: plan, move files, check, open, land")
    .option('--plan', 'have a model propose the parts (again, with the failures of the last check)')
    .option('--move <file=n>', 'move a file to part n (repeatable)', collect, [])
    .option('--check <command>', 'run your test command on each part with only the parts below it')
    .option('--open', 'push the parts and open their pull requests')
    .option('--replace', 'with --open: close the pull request of the whole change, with links to the stack')
    .option('--anyway', 'with --open: open although a part failed the check')
    .option('--update', "push what the agent committed since to the parts (done by itself when it is idle)")
    .option('--land', 'put every open part on the landing train, merged bottom first')
    .option('--discard', 'drop a plan not opened')
    .option('--json', 'print JSON')
    .action(async (ref, o) => {
      await daemon();
      const at = `/agents/${encodeURIComponent(ref)}`;
      let a;
      if (o.discard) return (await api('DELETE', `${at}/stack`), console.log(`${green('✓')} plan dropped`));
      if (o.land) return (await api('POST', `${at}/stack/land`, {}), console.log(`${green('✓')} on the landing train, bottom first`));
      if (o.plan) a = await api('POST', `${at}/stack/plan`, {});
      if (o.move.length) {
        const cur = (a ?? (await api('GET', at))).stack;
        if (!cur?.parts) throw new Error('Plan the stack first: --plan');
        const parts = cur.parts.map((p) => ({ ...p, files: [...p.files] }));
        for (const m of o.move) {
          const [file, n] = [m.slice(0, m.lastIndexOf('=')), Number(m.slice(m.lastIndexOf('=') + 1))];
          if (!(n >= 1 && n <= parts.length + 1)) throw new Error(`No part ${n}: there are ${parts.length} (or ${parts.length + 1} for a new one)`);
          for (const p of parts) p.files = p.files.filter((f) => f !== file);
          if (n > parts.length) parts.push({ title: `Part ${n}`, why: '', files: [] });
          parts[n - 1].files.push(file);
        }
        a = await api('PUT', `${at}/stack`, { parts });
      }
      if (o.check) a = await api('POST', `${at}/stack/check`, { command: o.check });
      if (o.open) a = await api('POST', `${at}/stack/open`, { replace: Boolean(o.replace), anyway: Boolean(o.anyway) });
      if (o.update) a = (await api('POST', `${at}/stack/update`, {})).agent;
      a ??= await api('GET', at);
      const st = a.stack;
      if (o.json) return console.log(JSON.stringify(st, null, 2));
      if (!st) return console.log(dim(`No stack. agentmgr stack ${ref} --plan`));
      if (st.state === 'whole') console.log(yellow(`It doesn't split well: ${st.note || 'one part'}`));
      console.log(`${bold(st.state === 'opened' ? 'Open as a stack' : 'Planned stack')} ${dim(`on ${st.baseRef ?? 'its base'}${st.by ? ` · by ${st.by}` : ''}`)}`);
      if (st.note && st.state !== 'whole') console.log(dim(st.note));
      for (const [i, p] of st.parts.entries()) {
        const r = st.checks?.results?.find((x) => x.part === i + 1);
        console.log(`  ${i + 1}. ${p.title}${r ? (r.ok ? green(' ✓ tests') : red(' ✗ tests')) : ''}${p.url ? `  ${p.url}` : ''}`);
        if (p.why) console.log(dim(`     ${p.why}`));
        for (const f of p.files) console.log(dim(`     ${f}`));
      }
      if (st.unplaced?.length) console.log(yellow(`  Not placed by the model, put in the last part: ${st.unplaced.join(', ')}`));
      if (st.state === 'planned') console.log(dim(`\n  --move <file=n>, --check "npm test", then --open${Object.values(a.prs ?? {}).some((p) => p.state === 'OPEN') ? ' --replace' : ''}`));
    });

  program
    .command('share')
    .description("A public link to one of an agent's pages (Tailscale Funnel, else a Cloudflare quick tunnel), for a set time; list or stop links")
    .argument('[agent]', 'the agent (omit to list the links)')
    .argument('[port]', 'the port to share (default: the first its session or lane listens on)')
    .option('--for <minutes>', '30, 120, 480 or 1440', '120')
    .option('--stop <id>', 'stop a link')
    .option('--work', "share the agent's work instead, read-only: its request, brief, conversation and changes on one page")
    .option('--pr', "also post the link on the agent's open pull request (edited to say it ended when it does)")
    .action(async (ref, port, o) => {
      await daemon();
      if (o.stop) return (await api('DELETE', `/shares/${o.stop}`), console.log(`${green('✓')} stopped`));
      if (!ref) {
        const list = await api('GET', '/shares');
        if (!list.length) return console.log(dim('No links.'));
        for (const l of list) console.log(`${l.id}  ${l.url}  ${dim(`${l.kind === 'work' ? 'the work, read-only' : `port ${l.port}`}${l.agentName ? ` · ${l.agentName}` : ''} · until ${new Date(l.until).toLocaleString()}`)}`);
        return;
      }
      const a = await resolveAgent(ref);
      let s;
      if (o.work) s = await api('POST', `/agents/${a.id}/share/work`, { minutes: Number(o.for) });
      else {
        const p = port ?? (await api('GET', `/agents/${a.id}/preview`)).listening[0]?.port;
        if (!p) throw new Error('Nothing of this agent listens on a port yet; give the port, or share its work with --work');
        s = await api('POST', `/agents/${a.id}/share`, { port: Number(p), minutes: Number(o.for) });
      }
      console.log(`${green('✓')} ${s.url}  ${dim(`→ ${o.work ? 'the work, read-only,' : `localhost:${s.port}`} until ${new Date(s.until).toLocaleString()}; anyone with the link can open it (stop: agentmgr share --stop ${s.id})`)}`);
      if (o.pr) {
        const p2 = await api('POST', `/shares/${s.id}/post`, {});
        console.log(`${green('✓')} posted on ${p2.posted.at(-1)}`);
      }
    });

  const secretCmd = program.command('secret').description('Secrets agents ask for by name and you give (kept in the keychain), never pasted into a chat');
  const agentRef = (o) => o.agent ?? process.env.AGENTMGR_AGENT_ID;
  secretCmd
    .command('request')
    .description('Ask the person for a secret (agents run this); it waits in the inbox')
    .argument('<name>', 'like an environment variable: STRIPE_TEST_KEY')
    .option('--why <text>', 'what it is for')
    .option('-a, --agent <agent>', 'which agent (default: the agent this runs in)')
    .action(async (name, o) => {
      await daemon();
      if (!agentRef(o)) throw new Error('Say which agent with --agent (outside an agent there is no default)');
      const a = await resolveAgent(agentRef(o));
      const r = await api('POST', `/agents/${a.id}/secrets/request`, { name, why: o.why });
      console.log(r.status === 'allowed' ? `${green('✓')} ${r.name} is allowed: use $(agentmgr secret get ${r.name})` : `Asked for ${r.name}; you'll be told when the person allows it. Go on with what you can do without it.`);
    });
  secretCmd
    .command('get')
    .description('Print a secret allowed for this agent (agents use it inside a command: $(agentmgr secret get NAME))')
    .argument('<name>')
    .action(async (name) => {
      await daemon();
      const id = process.env.AGENTMGR_AGENT_ID;
      if (!id) throw new Error('Only an agent reads secrets, from inside its own session');
      process.stdout.write((await api('GET', `/agents/${id}/secrets/${encodeURIComponent(name)}`)).value);
    });
  secretCmd
    .command('set')
    .description('Give a secret its value (typed without showing, or piped in)')
    .argument('<name>')
    .action(async (name) => {
      await daemon();
      if (process.env.AGENTMGR_AGENT_ID) throw new Error("Setting a secret is the person's to do, not an agent's");
      let value = '';
      if (process.stdin.isTTY) {
        process.stdout.write(`Value for ${name} (not shown): `);
        process.stdin.setRawMode(true);
        value = await new Promise((resolve) => {
          let v = '';
          process.stdin.on('data', (b) => {
            for (const ch of b.toString()) {
              if (ch === '\r' || ch === '\n') return (process.stdin.setRawMode(false), process.stdin.pause(), process.stdout.write('\n'), resolve(v));
              if (ch === '\u0003') process.exit(130);
              v = ch === '\u007f' ? v.slice(0, -1) : v + ch;
            }
          });
        });
      } else value = (await new Promise((resolve) => { let d = ''; process.stdin.on('data', (c) => (d += c)).on('end', () => resolve(d)); })).replace(/\n$/, '');
      const r = await api('PUT', `/vault/${encodeURIComponent(name)}`, { value });
      console.log(`${green('✓')} ${r.name} kept`);
    });
  secretCmd
    .command('ls')
    .alias('list')
    .description('The secrets kept, and the agents and projects allowed to read each (never the values)')
    .action(async () => {
      await daemon();
      const r = await api('GET', '/vault');
      if (!r.secrets.length) return console.log(dim(`No secrets kept (they go in ${r.kept}).`));
      for (const s of r.secrets) console.log(`${s.name.padEnd(28)} ${s.hasValue ? '' : yellow('no value ')}${dim(`agents: ${s.agents.join(', ') || '—'} · projects: ${s.projects.length || '—'}${s.usedAt ? ` · last read ${new Date(s.usedAt).toLocaleString()}` : ''}`)}`);
    });
  secretCmd
    .command('allow')
    .description("Allow a secret for an agent, or the agent's whole project")
    .argument('<name>')
    .argument('<agent>')
    .option('--project', "for the agent's whole project")
    .action(async (name, ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/secrets/${encodeURIComponent(name)}/answer`, { allow: o.project ? 'project' : 'agent' });
      console.log(`${green('✓')} ${r.name} allowed for ${r.for === 'project' ? 'the project' : a.name}`);
    });
  secretCmd
    .command('rm')
    .description('Remove a secret: its value and who may read it')
    .argument('<name>')
    .action(async (name) => {
      await daemon();
      await api('DELETE', `/vault/${encodeURIComponent(name)}`);
      console.log(`${green('✓')} ${name} removed`);
    });

  const snip = program.command('snippets').description('Text you keep adding to requests (where to deploy, where the code lives, how to add an AI assistant), saved once and added to new agents\' requests');
  snip
    .command('list', { isDefault: true })
    .description('The snippets, and when each goes in by itself')
    .option('--project <name>', 'say which go in by themselves for this project')
    .action(async (o) => {
      await daemon();
      const r = await api('GET', `/snippets${o.project ? `?project=${encodeURIComponent(o.project)}` : ''}`);
      if (!r.list.length) return console.log(dim('No snippets yet. Add one: agentmgr snippets add Deploy --text "Deploy to …"'));
      for (const x of r.list) {
        console.log(`${x.on ? green('✓') : ' '} ${bold(x.name)}  ${dim(x.when === 'always' ? 'every new agent' : x.when === 'projects' ? `for ${x.projects.join(', ')}` : 'when named (--with)')}  ${dim(x.id)}`);
        console.log(`    ${x.text.replace(/\s+/g, ' ').slice(0, 160)}`);
      }
    });
  snip
    .command('add')
    .description('Save a snippet, or change the one with this name')
    .argument('<name>', 'its name, which heads it in the request (like Deploy)')
    .option('-t, --text <text>', 'its text')
    .option('-f, --file <path>', 'its text from a file ("-" for stdin)')
    .option('--always', 'add it to every new agent')
    .option('--projects <names>', 'add it to the agents of these projects (shortcuts or names, comma-separated)')
    .option('--pick', 'only when named with --with or ticked (the default)')
    .action(async (name, o) => {
      const text = o.file ? (o.file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(o.file, 'utf8')) : o.text;
      await daemon();
      const had = (await api('GET', '/snippets')).list.find((x) => x.name.toLowerCase() === name.toLowerCase());
      const when = o.always ? 'always' : o.projects ? 'projects' : o.pick ? 'pick' : undefined;
      const body = { name, text, when, projects: o.projects };
      const s = had ? await api('PUT', `/snippets/${had.id}`, body) : await api('POST', '/snippets', { ...body, when: when ?? 'pick' });
      console.log(`${green('✓')} ${bold(s.name)} ${had ? 'changed' : 'saved'}  ${dim(s.when === 'always' ? 'every new agent' : s.when === 'projects' ? `for ${s.projects.join(', ')}` : 'when named: agentmgr add "…" --with ' + JSON.stringify(s.name))}`);
    });
  snip
    .command('rm')
    .description('Remove a snippet')
    .argument('<name>', 'its name or id')
    .action(async (name) => {
      await daemon();
      const had = (await api('GET', '/snippets')).list.find((x) => x.id === name || x.name.toLowerCase() === name.toLowerCase());
      if (!had) throw new Error(`No snippet named ${name}`);
      await api('DELETE', `/snippets/${had.id}`);
      console.log(`${green('✓')} ${had.name} removed`);
    });

  program
    .command('tests-for')
    .description('The tests a change touches (they import what changed, directly or not, or name it) and the command that runs only those')
    .argument('[dir]', 'the repository or worktree (default: here)')
    .option('-b, --base <ref>', 'what the change is against (default: where this branch left origin\'s default branch)')
    .option('-f, --files <files>', 'the changed files instead, comma-separated, from the top of the repository')
    .option('-c, --command <command>', 'the whole test command (default: found in the folder, like npm test)')
    .option('-t, --template <command>', 'how to run some test files, with {files} where they go (like "node --test {files}")')
    .option('--run', 'run it')
    .option('--json', 'as JSON')
    .action(async (dir, o) => {
      const { loadConfig } = await import('./config.js');
      const { detectTestCommand } = await import('./eval.js');
      const { pickLine, pickSettings, templateFor, testsFor } = await import('./testpick.js');
      const { run } = await import('./git.js');
      const cwd = path.resolve(dir ?? '.');
      const top = (await run('git', ['rev-parse', '--show-toplevel'], { cwd }).catch(() => { throw new Error(`${cwd} is not in a git repository`); })).trim();
      let base = o.base ?? null;
      if (!base && !o.files) {
        for (const ref of ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master']) {
          base = (await run('git', ['merge-base', 'HEAD', ref], { cwd: top }).catch(() => '')).trim() || null;
          if (base) break;
        }
        base ??= 'HEAD';
      }
      const command = o.command ?? detectTestCommand({ exists: (n) => fs.existsSync(path.join(top, n)), read: (n) => fs.readFileSync(path.join(top, n), 'utf8') });
      const template = o.template ?? templateFor(pickSettings(loadConfig()), { name: path.basename(top) });
      const r = await testsFor(top, { base, changed: o.files ? o.files.split(',').map((f) => f.trim()).filter(Boolean) : null, command, template });
      if (o.json) return console.log(JSON.stringify(r, null, 2));
      console.log(`${r.changed.length} changed file${r.changed.length === 1 ? '' : 's'}${base ? dim(` since ${base.slice(0, 12)}`) : ''}; ${r.total} test file${r.total === 1 ? '' : 's'} here`);
      if (r.tests.length && !r.all) for (const t of r.tests.slice(0, 50)) console.log(`  ${t}`);
      if (r.unreached?.length && !r.all) console.log(dim(`No test seen reaching: ${r.unreached.join(', ')}`));
      console.log(r.narrowed ? `${green('✓')} ${pickLine(r)}` : `${yellow('!')} ${r.why ?? 'the whole suite'}`);
      if (!r.command) return console.log(dim('Nothing to run.'));
      console.log(`Run: ${r.command}`);
      if (!o.run) return;
      const { spawn } = await import('node:child_process');
      const code = await new Promise((resolve) => spawn(process.env.SHELL || '/bin/sh', ['-c', r.command], { cwd: top, stdio: 'inherit' }).on('close', resolve));
      process.exitCode = code ?? 1;
    });

  program
    .command('design-page')
    .description("An agent's design doc as one finished page with its diagrams drawn, not Mermaid code (agents publish it), or as a PDF or a Google Doc")
    .argument('[agent]', 'which agent (default: the agent this runs in)')
    .option('--pdf [file]', 'save it as a formatted PDF instead')
    .option('--google', 'make a Google Doc of it instead, through the Google Drive connector of your Claude account')
    .action(async (ref, o) => {
      await daemon();
      ref ??= process.env.AGENTMGR_AGENT_ID;
      if (!ref) throw new Error('Say which agent: agentmgr design-page <agent>');
      const a = await resolveAgent(ref);
      if (o.pdf || o.google) return shareDoc('design', a.id, o);
      const r = await api('POST', `/agents/${a.id}/design-page`);
      console.log(`${green('✓')} ${r.path} ${dim(`(${r.diagrams - r.errors.length} of ${r.diagrams} diagrams drawn)`)}`);
      if (r.errors.length) throw new Error(`Not valid Mermaid, shown as code; fix it in DESIGN.md and run this again:\n${r.errors.join('\n')}`);
    });

  program
    .command('look')
    .description('Open one of your pages in a headless Chrome, follow some steps and save a screenshot (agents check their own UI with it)')
    .argument('[url]', 'a local address, like http://localhost:3000/settings; with --ios or --android, the app (bundle id or package) or a link to open')
    .option('-s, --step <step>', 'in order, repeatable: click:<selector>, type:<selector>=<text>, key:<Enter|Tab|Escape…>, wait-for:<selector>, wait:<ms>', (v, all) => [...all, v], [])
    .option('-l, --label <label>', 'what this page is; the same label with --before makes a before/after pair')
    .option('--before', 'taken before the change')
    .option('--phone', 'a phone-sized screen (390 × 844)')
    .option('--full', 'the whole page, not just the first screen')
    .option('--ios', 'the iOS Simulator that is running, instead of a web page')
    .option('--android', 'the Android emulator or phone that is connected, instead of a web page')
    .option('--video', 'also record a video of the page loading and each step (WebM)')
    .option('--flag <name>', 'look twice, with this feature flag forced on and then off: a name, or name=<on value>/<off value>')
    .option('--flag-via <how>', 'how the flag is set: query (?name=value, the default), cookie, storage (localStorage) or header', 'query')
    .option('-a, --agent <agent>', 'which agent (default: the agent this runs in)')
    .option('--out <dir>', 'keep it in this folder instead, with no Agent Manager running (a cloud run, CI)')
    .action(async (url, o) => {
      const device = o.ios ? 'ios' : o.android ? 'android' : null;
      if (!url && !device) throw new Error('Give the address to look at, like http://localhost:3000/');
      const asked = { url, steps: o.step, label: o.label, before: Boolean(o.before), phone: Boolean(o.phone), full: Boolean(o.full), device, video: Boolean(o.video), flag: o.flag ?? null, flagVia: o.flagVia };
      let r;
      if (o.out) {
        // On its own: Chrome from browserBin or the usual places; no sandbox where the system forbids it (Ubuntu 24.04 runners).
        const { lookInto, flagDiff } = await import('./look.js');
        const config = { browserBin: process.env.AGENTMGR_BROWSER_BIN || undefined, browserNoSandbox: process.env.AGENTMGR_BROWSER_NO_SANDBOX === '1' };
        const dir = path.resolve(o.out);
        const t = await lookInto(dir, asked, { config });
        const one = (m) => ({ ...m.entry, path: m.path, ...(m.entry.video ? { videoPath: path.join(dir, m.entry.video) } : {}), text: m.text });
        r = { ...one(t), ...(t.made.length > 1 ? { passes: t.made.map(one), differs: flagDiff(t.made[0].entry, t.made[1].entry) } : {}) };
      } else {
        await daemon();
        const ref = o.agent ?? process.env.AGENTMGR_AGENT_ID;
        if (!ref) throw new Error('Say which agent with --agent (outside an agent there is no default), or keep it in a folder with --out');
        const a = await resolveAgent(ref);
        r = await api('POST', `/agents/${a.id}/look`, asked);
      }
      for (const [i, x] of (r.passes ?? [r]).entries()) {
        if (i) console.log('');
        if (x.flag) console.log(`${x.flag.name} ${x.flag.state} ${dim(`(${x.flag.via}: ${x.flag.value})`)}`);
        const bad = (x.status ?? 200) >= 400 || x.errors.length || x.failed.length || x.stepError;
        console.log(`${bad ? yellow('!') : green('✓')} ${x.title || '(no title)'}  ${dim(`${x.url}${device ? '' : ` · HTTP ${x.status ?? '?'}`} · ${(x.ms / 1000).toFixed(1)} s`)}`);
        if (x.stepError) console.log(yellow(`Step failed: ${x.stepError}`));
        console.log(x.errors.length ? yellow(`${device ? 'Errors logged' : 'Console errors'} (${x.errors.length}):`) : dim(`${device ? 'Errors logged' : 'Console errors'}: none`));
        for (const e of x.errors.slice(0, 10)) console.log(`  [${e.type}] ${e.text}`);
        if (x.failed.length) {
          console.log(yellow(`Failed requests (${x.failed.length}):`));
          for (const f of x.failed.slice(0, 10)) console.log(`  ${f.status} ${f.url}`);
        }
        if (x.text) console.log(`${dim('Text:')} ${x.text.replace(/\s+/g, ' ').slice(0, 400)}`);
        console.log(`Screenshot: ${x.path}  ${dim('(open it to see the page)')}`);
        if (x.videoPath) console.log(`Video: ${x.videoPath}`);
        else if (x.videoError) console.log(yellow(`No video: ${x.videoError}`));
      }
      if (r.passes) console.log(`\n${r.differs.length ? yellow(`On and off differ: ${r.differs.join('; ')}`) : dim('On and off: the same status, title and problems (compare the screenshots)')}`);
    });

  program
    .command('models-scan')
    .description("List the AI models (LLMs and embedding models) an agent's repository uses, with their prices from the providers' pages, and suggest what would cost less")
    .argument('[agent]', 'which agent (default: the agent this runs in)')
    .option('--list', 'only list the models and where they are used (no price lookup, no suggestions, no model call)')
    .option('--tasks', 'after the scan, add a backlog task for each suggestion')
    .option('--json', 'print the result as JSON')
    .action(async (ref, o) => {
      await daemon();
      ref ??= process.env.AGENTMGR_AGENT_ID;
      if (!ref) throw new Error('Say which agent');
      const a = await resolveAgent(ref);
      if (!o.json) console.log(dim(o.list ? 'Reading the code…' : "Reading the code, then checking prices on the providers' pages (a few minutes)…"));
      const r = await api('POST', `/agents/${a.id}/models-scan`, { wait: true, advise: !o.list });
      if (o.json) return console.log(JSON.stringify({ models: r.models, sdks: r.sdks, envModels: r.envModels, advice: r.advice, alternatives: r.alternatives, pricesCheckedAt: r.pricesCheckedAt, notes: r.notes }, null, 2));
      console.log(r.markdown ?? r.note ?? '');
      if (o.tasks && (r.advice ?? []).some((x) => x.verdict !== 'keep')) {
        const t = await api('POST', `/agents/${a.id}/models-scan/tasks`, {});
        console.log(`\n${green('✓')} ${t.added} task${t.added === 1 ? '' : 's'} added to the backlog`);
      }
      if (r.status === 'failed') process.exitCode = 1;
    });

  program
    .command('aikido')
    .description("An Aikido security scan (SAST, secrets, IaC) of the files an agent changed. Without options it runs now and prints the findings; agents run it on their own work")
    .argument('[agent]', 'which agent (default: the agent this runs in)')
    .option('--background', 'run it apart from the agent; the findings show in its side panel')
    .option('--session', "have the agent run it in its own session, fix what it finds and scan again")
    .option('--json', 'print the result as JSON')
    .action(async (ref, o) => {
      await daemon();
      ref ??= process.env.AGENTMGR_AGENT_ID;
      if (!ref) throw new Error('Say which agent (outside an agent there is no default)');
      const a = await resolveAgent(ref);
      if (o.background || o.session) {
        await api('POST', `/agents/${a.id}/aikido`, { mode: o.session ? 'foreground' : 'background' });
        return console.log(o.session ? `${green('→')} ${a.name} will run the Aikido scan in its session, fix what it finds and scan again` : `${green('→')} scanning ${a.name}'s changes in the background; the findings show in its side panel (Ask on the side)`);
      }
      if (!o.json) console.log(dim("Scanning the changed files with Aikido…"));
      const r = await api('POST', `/agents/${a.id}/aikido`, { mode: 'wait' });
      if (o.json) return console.log(JSON.stringify({ status: r.status, files: r.files, scanned: r.scanned, issues: r.issues, errors: r.errors, links: r.links, note: r.note ?? null }, null, 2));
      const turn = r.thread.turns.at(-1);
      console.log(turn.text);
      for (const l of r.links ?? []) console.log(`  ${l}`);
      for (const f of r.issues) console.log(`  ${f.severity.toUpperCase().padEnd(8)} ${f.title}${f.file ? dim(`  ${f.file}${f.line ? `:${f.line}` : ''}`) : ''}${f.remediation ? `\n           ${dim(f.remediation.split('\n')[0].slice(0, 160))}` : ''}`);
      if (r.status === 'failed' || r.status === 'signin') process.exitCode = 1;
    });

  program
    .command('learn')
    .description("Add one line to the shared memory of an agent's repo (agents run this themselves)")
    .argument('<text>', 'the learning, one short line')
    .option('-a, --agent <agent>', 'which agent (default: the agent this runs in)')
    .action(async (text, o) => {
      await daemon();
      const ref = o.agent ?? process.env.AGENTMGR_AGENT_ID;
      if (!ref) throw new Error('Say which agent with --agent (outside an agent there is no default)');
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/learn`, { text });
      console.log(r.added ? `${green('✓')} remembered for ${r.key} (${r.entries} learnings)` : dim('Already in the memory.'));
    });

  program
    .command('memory')
    .description("Show the shared memory of an agent's repo (what agents learned there)")
    .argument('<agent>')
    .option('--clear', 'empty it')
    .option('--tidy', 'shorten it with an AI pass: duplicates merged, what is out of date dropped (removed lines go to the archive)')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (o.tidy) console.log(dim('Tidying (an AI pass, up to a minute or two)…'));
      const r = o.clear ? await api('PUT', `/agents/${a.id}/memory`, { text: '' }) : o.tidy ? await api('POST', `/agents/${a.id}/memory/tidy`) : await api('GET', `/agents/${a.id}/memory`);
      if (o.tidy) console.log(`Tidied: ${r.before} learnings → ${r.after}; what was dropped is kept in ${r.archiveFile}`);
      console.log(dim(`${r.file} · ${r.entries} learnings · ${r.bytes} of ${r.max} bytes${r.archived ? ` · ${r.archived} in the archive` : ''}`));
      if (r.text) console.log(r.text.trimEnd());
    });

  program
    .command('side')
    .description('Ask on the side: a quick conversation about an agent with an AI buddy, while the agent keeps working (nothing reaches the agent unless you --send it)')
    .argument('<agent>')
    .argument('[question...]', 'what to ask; without one, the conversation so far')
    .option('--draft', 'turn the conversation into a message for the agent (printed, not sent)')
    .option('--send <message>', "send a message to the agent's session (typed in when it is idle)")
    .option('--clear', 'clear the conversation')
    .option('--design', 'design discussion: options with trade-offs to refine, before code')
    .option('--settle [choice]', 'write the agreed design as the agent\'s DESIGN.md (optionally the option to settle on, e.g. "B")')
    .option('--note <text>', 'with --settle: something to add to the design')
    .option('--build', 'with --settle (or after it): tell the agent to build the settled design')
    .action(async (ref, words, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (o.settle !== undefined) {
        console.log(dim('Writing the design (a minute or so)…'));
        const choice = o.settle === true ? '' : String(o.settle);
        const opts = (await api('GET', `/agents/${a.id}/side`)).turns.filter((t) => t.design).at(-1)?.design.options ?? [];
        const pick = /^[A-Da-d]$/.test(choice) ? `${choice.toUpperCase()}. ${opts[choice.toUpperCase().charCodeAt(0) - 65]?.name ?? ''}` : choice;
        const r = await api('POST', `/agents/${a.id}/side/settle`, { choice: pick, note: o.note ?? '', build: Boolean(o.build) });
        console.log(r.markdown);
        return console.log(`\n${green('✓')} ${r.turns.at(-1).text}${o.build ? '' : dim(`\nBuild it: agentmgr side ${a.id} --build`)}`);
      }
      if (o.build) return void (await api('POST', `/agents/${a.id}/side/build`), console.log(`${green('→')} ${a.name} is building the settled design`));
      const show = (t, from = 0) => {
        for (const x of t.turns.slice(from)) console.log(`${x.role === 'you' ? bold('You') : x.role === 'sent' ? dim(`Sent to ${t.name}`) : x.role === 'settled' ? dim('Settled') : bold(x.design ? 'Design partner' : 'Buddy')}: ${x.text}${x.handoff ? `\n${dim('  Message for the agent (send with --send "…"):')} ${x.handoff}` : ''}\n`);
      };
      if (o.clear) return void (await api('DELETE', `/agents/${a.id}/side`), console.log('Cleared'));
      if (o.send) return void (await api('POST', `/agents/${a.id}/side/send`, { text: o.send }), console.log(`${green('→')} sent to ${a.name}; typed in when it is idle`));
      if (o.draft) {
        const r = await api('POST', `/agents/${a.id}/side/draft`);
        return console.log(r.message ? `${r.message}\n\n${dim(`Send it: agentmgr side ${a.id} --send "<message>"`)}` : 'Nothing in the conversation changes what the agent does.');
      }
      const q = words.join(' ').trim();
      if (!q) return show(await api('GET', `/agents/${a.id}/side`));
      const before = (await api('GET', `/agents/${a.id}/side`)).turns.length;
      show(await api('POST', `/agents/${a.id}/side`, { text: q, ...(o.design ? { mode: 'design' } : {}) }), before + 1);
    });

  program
    .command('autonomy')
    .description('How far agents go without you. Without an agent: the default level and the models used. With one: its level and what was answered, sent or merged for you')
    .argument('[agent]')
    .argument('[level]', 'ask, run, pr or merge: set it for this agent')
    .option('--default <level>', 'the level new agents get when none is named')
    .option('--project <name>', 'with --default: the level for the new agents of this project only ("default" takes it away again)')
    .option('--models <list>', 'the models its calls run on, best first; the next one is used when a call fails (default: fable,opus,sonnet)')
    .option('--ok <entry>', 'you have seen an answer given for you (its id from the list; "hold" for a held merge)')
    .option('--change <entry=answer>', 'your own answer to a question that was answered for you; the agent is told to apply it')
    .option('--json', 'print as JSON')
    .action(async (ref, level, o) => {
      await daemon();
      const { LEVEL_LABEL, logLine } = await import('./autonomy.js');
      if (!ref) {
        if (o.project && !o.default) throw new Error('--project goes with --default <level>');
        const patch = { ...(o.default ? { level: o.default, ...(o.project ? { project: o.project } : {}) } : {}), ...(o.models ? { models: o.models } : {}) };
        const s = Object.keys(patch).length ? await api('PUT', '/autonomy', patch) : await api('GET', '/autonomy');
        if (o.json) return console.log(JSON.stringify(s, null, 2));
        console.log(`${bold('New agents:')} ${LEVEL_LABEL[s.level]} ${dim(`(${s.level})`)}`);
        for (const [name, l] of Object.entries(s.projects ?? {})) console.log(`${bold(`New agents in ${name}:`)} ${LEVEL_LABEL[l]} ${dim(`(${l})`)}`);
        console.log(`${bold('Models, best first:')} ${s.models.map((m) => (typeof m === 'string' ? m : `${m.engine ?? 'claude'}:${m.model}`)).join(' → ')}`);
        console.log(dim(`${s.agents} agent${s.agents === 1 ? '' : 's'} running without you · ${s.calls} of ${s.dailyCalls} calls today${s.lastModel ? ` · last answered by ${s.lastModel}` : ''}`));
        if (s.lastError) console.log(dim(`Last failure ${s.lastError.at}: ${s.lastError.message}`));
        return;
      }
      const a = await resolveAgent(ref);
      let v = a;
      if (level) v = await api('POST', `/agents/${a.id}/autonomy`, { level });
      if (o.ok) v = await api('POST', `/agents/${a.id}/autonomy/ack`, { entry: o.ok });
      if (o.change) {
        const i = o.change.indexOf('=');
        if (i < 1 || !o.change.slice(i + 1).trim()) throw new Error('--change takes <entry>=<your answer>');
        v = await api('POST', `/agents/${a.id}/autonomy/correct`, { entry: o.change.slice(0, i).trim(), text: o.change.slice(i + 1).trim() });
      }
      const st = v.autonomy;
      if (o.json) return console.log(JSON.stringify(st ?? { level: 'ask', log: [] }, null, 2));
      console.log(`${bold(v.name)}: ${LEVEL_LABEL[st?.level ?? 'ask']} ${dim(`(${st?.level ?? 'ask'})`)}${st?.log?.length ? dim(` · ${logLine(st.log)}`) : ''}`);
      if (st?.hold && !st.hold.ack) console.log(`  ${bold('Not merged:')} ${st.hold.note} ${dim('(--ok hold)')}`);
      for (const e of st?.log ?? []) {
        const when = dim(e.at.slice(0, 16).replace('T', ' '));
        if (e.kind === 'answer') console.log(`  ${when} ${dim(e.id)} ${bold('Answered:')} ${e.question}\n      → ${e.corrected ? `${dim(e.answer)} → yours: ${e.corrected}` : e.answer}${e.basis ? dim(`\n      from: ${e.basis}`) : ''}${dim(` (${e.model ?? (e.via === 'decide' ? 'Decide' : 'model')}, ${Math.round((e.confidence ?? 0) * 100)}%)`)}${e.ack ? '' : dim(' · not seen')}`);
        else if (e.kind === 'left') console.log(`  ${when} ${bold('Left for you:')} ${e.question}${e.why ? dim(`\n      ${e.why}`) : ''}`);
        else console.log(`  ${when} ${bold(e.kind === 'nudge' ? 'Nudged:' : e.kind === 'followup' ? 'Told to carry on:' : e.kind === 'plan' ? 'Plan:' : 'Merged:')} ${e.title ?? ''}${e.text ? dim(`\n      ${e.text}`) : ''}`);
      }
    });

  program
    .command('ground-rules')
    .description('Your own rules for every agent, in every repository, next to what is in memory: show them, or change them')
    .option('--add <rule>', 'add a rule, one short line (repeatable)', collect, [])
    .option('--remove <n>', 'take out rule n (repeatable)', collect, [])
    .option('--clear', 'remove them all')
    .option('--tell', 'also tell the agents running now (others get them when they start)')
    .option('--json', 'print as JSON')
    .action(async (o) => {
      await daemon();
      let v = await api('GET', '/ground-rules');
      if (o.clear || o.add.length || o.remove.length) {
        let rules = o.clear ? [] : v.rules.slice();
        const drop = new Set();
        for (const raw of o.remove) {
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 1 || n > rules.length) throw new Error(`There is no rule ${raw}: there ${rules.length === 1 ? 'is 1 rule' : `are ${rules.length} rules`}`);
          drop.add(n - 1);
        }
        rules = [...rules.filter((_, i) => !drop.has(i)), ...o.add];
        v = await api('PUT', '/ground-rules', { rules, tell: Boolean(o.tell) });
        if (!o.json) console.log(v.changed ? `${green('✓')} ${v.rules.length} ground rule${v.rules.length === 1 ? '' : 's'}; agents get them when they start${v.told ? `, and ${v.told} running now ${v.told === 1 ? 'was' : 'were'} told` : ''}` : dim('Nothing changed.'));
      }
      if (o.json) return console.log(JSON.stringify(v, null, 2));
      if (!v.rules.length) return console.log(dim('No ground rules yet: agentmgr ground-rules --add "Ask before adding a dependency"'));
      v.rules.forEach((r, i) => console.log(`${dim(`${i + 1}.`)} ${r}`));
      console.log(dim(v.file));
    });

  const pb = program.command('playbook').description('Saved requests you run again, in several projects, by hand or on a schedule');
  pb.command('ls', { isDefault: true })
    .description('List playbooks')
    .action(async () => {
      await daemon();
      const list = await api('GET', '/playbooks');
      for (const p of list) {
        const sched = p.schedule ? `${p.schedule.every} at ${p.schedule.at}${p.schedule.day ? ` (${p.schedule.day})` : ''}${p.enabled ? '' : ' (off)'}` : 'by hand';
        console.log(`${dim(p.id)}  ${bold(p.name)}  ${p.projects.map((x) => `@${x}`).join(' ')}  ${dim(sched)}${p.nextRunAt ? dim(`  next ${p.nextRunAt.slice(0, 16).replace('T', ' ')}`) : ''}`);
      }
      if (!list.length) console.log(dim('No playbooks yet: agentmgr playbook add'));
    });
  pb.command('add')
    .description('Save a playbook: a request ({{name}} for values filled in at run time) and the projects to run it in')
    .argument('<name>')
    .argument('<request>')
    .requiredOption('--projects <list>', 'project shortcuts, comma separated (one agent each)')
    .option('-m, --model <model>', 'model')
    .option('-p, --permission-mode <mode>', 'permission mode')
    .option('--every <when>', 'schedule: hour, day, weekday or week')
    .option('--at <HH:MM>', 'schedule time (minute past the hour for "hour")', '09:00')
    .option('--day <day>', 'for "week": mon..sun', 'mon')
    .option('--default <name=value>', 'default value for a {{placeholder}} (repeatable)', (v, all) => [...all, v], [])
    .action(async (name, intent, o) => {
      await daemon();
      const defaults = Object.fromEntries(o.default.map((x) => x.split(/=(.*)/s).slice(0, 2)));
      const p = await api('POST', '/playbooks', { name, intent, projects: o.projects, model: o.model, permissionMode: o.permissionMode, defaults, schedule: o.every ? { every: o.every, at: o.at, day: o.day } : null });
      console.log(`${green('✓')} ${bold(p.name)} ${dim(p.id)}${p.nextRunAt ? `  next run ${p.nextRunAt}` : ''}`);
    });
  pb.command('run')
    .description('Run a playbook now')
    .argument('<playbook>', 'id or name')
    .option('--var <name=value>', 'a {{placeholder}} value (repeatable)', (v, all) => [...all, v], [])
    .action(async (ref, o) => {
      await daemon();
      const vars = Object.fromEntries(o.var.map((x) => x.split(/=(.*)/s).slice(0, 2)));
      const r = await api('POST', `/playbooks/${encodeURIComponent(ref)}/run`, { vars });
      for (const a of r.agents) console.log(`${green('✓')} ${bold(a.name)} ${dim(a.id)}  @${a.project}`);
      for (const x of r.failed) console.log(`${red('!')} @${x.project}: ${x.reason}`);
    });
  pb.command('rm')
    .description('Delete a playbook (its agents stay)')
    .argument('<playbook>', 'id or name')
    .action(async (ref) => {
      await daemon();
      await api('DELETE', `/playbooks/${encodeURIComponent(ref)}`);
      console.log(`${green('✓')} deleted`);
    });

  const trig = program.command('triggers').description('Start agents from GitHub labels, /agent PR comments and a webhook (no tokens spent watching)');
  trig
    .command('status', { isDefault: true })
    .description('What is on, and what triggers started lately')
    .action(async () => {
      await daemon();
      const t = await api('GET', '/triggers');
      console.log(`${bold('GitHub label')}: ${t.github.enabled ? green('on') : dim('off')}  "${t.github.label}" in ${[...t.github.repos, ...t.github.owners.map((o) => `${o}/*`)].join(', ') || dim('(no repos)')} every ${t.github.everyMin} min`);
      console.log(`${bold('PR comments')}: ${t.prCommands.enabled ? green('on') : dim('off')}  "${t.prCommands.prefix} …" from owners, members, collaborators`);
      console.log(`${bold('Webhook')}: ${t.webhook.enabled ? green('on') : dim('off')}  POST /api/hooks/agents${t.webhook.hasToken ? '' : dim('  (no token: agentmgr triggers set --new-token)')}`);
      console.log(dim(`${t.startedToday} started in the last day (at most ${t.maxPerDay}); last check ${t.lastPoll?.at ?? 'never'}${t.lastError ? `; error: ${t.lastError.message}` : ''}`));
      for (const r of t.recent.slice(0, 10)) console.log(`  ${r.at.slice(0, 16).replace('T', ' ')}  ${bold(r.name)}  ${r.source}${r.url ? `  ${dim(r.url)}` : ''}`);
    });
  trig
    .command('poll')
    .description('Check GitHub now')
    .action(async () => {
      await daemon();
      const r = await api('POST', '/triggers/poll');
      console.log(`${r.issues} agent(s) started, ${r.commands} comment(s) passed on`);
    });
  trig
    .command('set')
    .description('Change triggers')
    .option('--github <on|off>', 'start agents for labeled issues')
    .option('--label <label>', 'the label (default agentmgr)')
    .option('--repos <list>', 'repos to watch, owner/name, comma separated')
    .option('--owners <list>', 'or every repo of these owners')
    .option('--every <minutes>', 'how often to check')
    .option('--pr-comments <on|off>', 'pass /agent comments on agent PRs to the agent')
    .option('--webhook <on|off>', 'accept POST /api/hooks/agents with the token')
    .option('--new-token', 'make a new webhook token (printed once)')
    .option('--max-per-day <n>', 'agents triggers may start a day')
    .action(async (o) => {
      await daemon();
      const onOff = (v) => (v === undefined ? undefined : ['on', 'true', 'yes', '1'].includes(String(v).toLowerCase()));
      const clean = (x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
      const patch = clean({
        github: clean({ enabled: onOff(o.github), label: o.label, repos: o.repos, owners: o.owners, everyMin: o.every === undefined ? undefined : Number(o.every) }),
        prCommands: clean({ enabled: onOff(o.prComments) }),
        webhook: clean({ enabled: o.newToken ? true : onOff(o.webhook), newToken: o.newToken ? true : undefined }),
        maxPerDay: o.maxPerDay === undefined ? undefined : Number(o.maxPerDay),
      });
      const r = await api('PUT', '/triggers', patch);
      if (r.token) console.log(`Webhook token (shown only now): ${r.token}\nPOST /api/hooks/agents with "Authorization: Bearer <token>" and {"intent": "…", "project": "<shortcut>"} or {"repo": "<git URL>"}`);
      console.log(`${green('✓')} saved`);
    });

  const land = program.command('land').description("Agents' open pull requests: list them, update, ask to fix, merge");
  land
    .command('list', { isDefault: true })
    .description('Open pull requests by what they need: ready, fix, behind, waiting, draft')
    .action(async () => {
      await daemon();
      const { rows, settings } = await api('GET', '/landing');
      const color = { ready: green, fix: red, behind: yellow, waiting: dim, draft: dim };
      for (const r of rows) {
        const c = r.pr.checks;
        const checks = c ? { failed: red(`✗ ${c.failed.join(', ')}`), running: `◔ ${c.running}`, passed: green('✓'), none: '' }[c.state] : '';
        console.log(`${(color[r.land] ?? dim)(r.land.padEnd(7))} P${r.agent.priority} ${bold(r.agent.name)}  #${r.pr.number ?? ''} ${r.pr.title ?? r.pr.url}  ${checks}${r.pr.review ? `  ${r.pr.review.toLowerCase().replace(/_/g, ' ')}` : ''}${r.fixes ? dim(`  sent back ${r.fixes}x`) : ''}`);
      }
      if (!rows.length) console.log(dim('No open pull requests from agents.'));
      console.log(dim(`Failing checks ${settings.fixChecks ? 'are' : 'are not'} sent to agents, requested changes ${settings.fixReviews ? 'are' : 'are not'}, at most ${settings.maxFixes} times per PR; new review comments ${settings.fixComments ? 'are' : 'are not'}, while it is open; merges use ${settings.mergeMethod}.`));
    });
  land
    .command('update')
    .description('Merge the base branch into the agent branch and push (asks the agent when busy, dirty or conflicting)')
    .argument('<agent>')
    .option('--agent', 'ask the agent to do it')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/land/update`, { via: opts.agent ? 'agent' : 'auto' });
      console.log(r.upToDate ? `Up to date with ${r.target}` : r.merged ? `${green('✓')} merged ${r.merged} commit(s) from ${r.target}${r.pushed ? ' and pushed' : ''}` : `Asked ${bold(a.name)} to update (${r.why})`);
    });
  land
    .command('fix')
    .description("Send the PR's failing checks, requested changes or conflicts to the agent")
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/land/fix`, {});
      console.log(`${green('✓')} sent to ${bold(a.name)}`);
    });
  land
    .command('merge')
    .description("Merge the agent's open pull request with gh")
    .argument('<agent>')
    .option('--method <m>', 'squash, merge or rebase (default from settings)')
    .option('--auto', 'turn on auto-merge instead: GitHub merges once checks and reviews allow')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const r = await api('POST', `/agents/${a.id}/land/merge`, { method: opts.method, auto: Boolean(opts.auto) });
      console.log(`${green('✓')} ${r.auto ? 'auto-merge on for' : 'merged'} ${r.url}`);
    });
  land
    .command('set')
    .description('Landing settings')
    .option('--fix-checks <on|off>', 'send failing checks to the agent')
    .option('--fix-reviews <on|off>', 'send requested changes to the agent')
    .option('--fix-comments <on|off>', 'send new review comments to the agent while the pull request is open')
    .option('--back-fixes <on|off>', 'ask the agent for a check behind every fix it reports, also in review rounds (off by default)')
    .option('--max-fixes <n>', 'at most this many times per pull request')
    .option('--method <m>', 'merge method: squash, merge or rebase')
    .option('--delete-branch <on|off>', 'delete the branch on GitHub after merging')
    .action(async (opts) => {
      await daemon();
      const onOff = (v) => (v === undefined ? undefined : ['on', 'true', 'yes', '1'].includes(String(v).toLowerCase()));
      const patch = Object.fromEntries(
        [['fixChecks', onOff(opts.fixChecks)], ['fixReviews', onOff(opts.fixReviews)], ['fixComments', onOff(opts.fixComments)], ['backFixes', onOff(opts.backFixes)], ['maxFixes', opts.maxFixes === undefined ? undefined : Number(opts.maxFixes)], ['mergeMethod', opts.method], ['deleteBranch', onOff(opts.deleteBranch)]].filter(([, v]) => v !== undefined),
      );
      const { settings } = await api('PUT', '/landing', patch);
      console.log(JSON.stringify(settings, null, 2));
    });

  program
    .command('plan')
    .description('While the workspace is still being prepared, plan the task with Claude and attach')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/plan`);
      await attach(a.id, { resume: false });
    });

  program
    .command('handoff')
    .description('Move a planning session into its ready workspace now')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const res = await api('POST', `/agents/${a.id}/handoff`);
      console.log(`${green('▶')} ${res.name} continues in ${res.workdir} (session ${cyan(res.sessionId)})`);
    });

  program
    .command('shell')
    .description("Open a shell in the agent's folder, for running commands by hand. Ctrl-] detaches.")
    .argument('<agent>')
    .option('-n, --number <n>', 'which of the agent\'s shells (each number is a separate shell)', '1')
    .action(async (ref, opts) => {
      const n = Number(opts.number);
      if (!Number.isInteger(n) || n < 1 || n > 999) throw new Error('--number must be a whole number from 1 to 999');
      await daemon();
      await attach(ref, { kind: `shell:${n}` });
    });

  const repoLabel = (k) => String(k).replace(/^dir:/, '').split('/').filter(Boolean).slice(-2).join('/');

  program
    .command('inbox')
    .description('Everything waiting on you: prompts, questions, stuck agents, overlapping changes')
    .action(async () => {
      await daemon();
      const items = await api('GET', '/inbox');
      if (!items.length) return console.log(dim('Nothing needs you right now.'));
      const label = { prompt: red('needs input'), waiting: red('waiting'), question: cyan('question'), review: cyan('AI review'), prereview: yellow('not approved'), stuck: yellow('stuck?'), conflict: yellow('overlap'), reminder: cyan('follow up') };
      for (const it of items) {
        if (it.kind === 'repeat') {
          console.log(`${cyan('make it a playbook?')}  asked ${it.count} times: ${it.intent}`);
          console.log(dim(`    agentmgr playbook add "${it.name}" "${it.intent.replace(/"/g, '\\"')}" --projects ${it.projects.join(',') || '<project>'}`));
          continue;
        }
        if (it.kind === 'adapt') {
          console.log(`${cyan('suggestion')}  ${it.title}`);
          console.log(dim('    agentmgr adapt'));
          continue;
        }
        if (it.kind === 'skill') {
          console.log(`${cyan('skill proposal')}  ${bold(it.agentName)} ${dim(it.agentId)}  ${it.proposal.folder}: ${it.proposal.description ?? ''}`);
          const c = it.proposal.check ?? {};
          if (c.secrets?.length) console.log(red(`    contains what looks like ${c.secrets.join(', ')}: it can't be added until that is removed`));
          if (c.drift?.length) console.log(yellow(`    references not found in the project: ${c.drift.map((d) => d.ref).join(', ')}`));
          if (c.existing) console.log(dim(`    replaces ${c.existing.id} (accept with --replace)`));
          if (c.via === 'pr') console.log(dim('    accepting opens a pull request (skill policy)'));
          console.log(dim(`    agentmgr skills accept ${it.agentId}  ·  agentmgr skills dismiss ${it.agentId}`));
          continue;
        }
        if (it.kind === 'skilldrift') {
          console.log(`${yellow('skill out of date')}  ${bold(it.name)} ${dim(it.id)}  ${it.drift.map((d) => d.ref).join(', ') || (it.newer?.gone ? 'no longer in its repository' : 'a newer version is there')}`);
          console.log(dim('    agentmgr skills drift'));
          continue;
        }
        if (it.kind === 'autopilot') {
          console.log(`${yellow('autopilot held')}  ${bold(it.project ?? '')}  ${it.title}`);
          console.log(dim(`    ${it.note ?? ''}\n    agentmgr backlog ship ${it.itemId}  ·  agentmgr changes ${it.agentId}`));
          continue;
        }
        if (it.kind === 'rule') {
          console.log(`${cyan('always allow?')}  ${bold(repoLabel(it.repo))}  ${it.title} ${dim(`(allowed ${it.n} times)`)}`);
          console.log(dim('    agentmgr rules'));
          continue;
        }
        if (it.kind === 'idea') {
          console.log(`${yellow('possibly patentable')}  ${bold(it.agentName)} ${dim(it.agentId)}  ${it.title}`);
          console.log(dim(`    Kept private until you decide. agentmgr private ${it.agentId} --keep  ·  agentmgr private ${it.agentId} --allow  ·  agentmgr insights ${it.agentId}`));
          continue;
        }
        if (it.kind === 'auto') {
          console.log(`${cyan('done for you')}  ${bold(it.agentName)} ${dim(it.agentId)}  ${it.title}`);
          if (it.entry?.answer) console.log(dim(`    → ${it.entry.answer}\n    agentmgr autonomy ${it.agentId} --ok  ·  agentmgr autonomy ${it.agentId} --change ${it.entry.id}="your answer"`));
          else console.log(dim(`    agentmgr autonomy ${it.agentId} --ok`));
          continue;
        }
        console.log(`${label[it.kind] ?? cyan(it.kind)}  ${bold(it.agentName)} ${dim(it.agentId)}  ${(it.kind === 'prompt' && it.title === 'Question' && it.prompt?.question) || it.title}`);
        if (it.kind === 'prompt') console.log(dim(`    ${(it.prompt?.choices ?? []).map((c) => `${c.key}. ${c.label}`).join('   ')}  → agentmgr attach ${it.agentId}`));
        if (it.kind === 'question') {
          if (it.question.options.length) console.log(dim(`    options: ${it.question.options.join(' | ')}`));
          console.log(dim(`    answer: agentmgr answer ${it.agentId} ${it.question.id} "…"`));
        }
        if (it.kind === 'waiting') console.log(dim(`    ${it.waiting.choices?.length ? `choices: ${it.waiting.choices.join(' | ')}\n    ` : ''}answer: agentmgr tell ${it.agentId} "…"`));
        if (it.kind === 'review') console.log(dim(`    ${it.review.verdict.replace('_', ' ')}${it.review.missing.length ? `; missing: ${it.review.missing.join('; ')}` : ''}`));
        if (it.kind === 'prereview') console.log(dim(`${it.open.map((o) => `    ${o}\n`).join('')}    agentmgr rounds ${it.agentId}  ·  another round: --again  ·  open the pull request anyway: --open`));
        if (it.kind === 'stuck') console.log(dim(`    ${it.finding.detail}\n    nudge: agentmgr tell ${it.agentId} "…"`));
        if (it.kind === 'conflict') console.log(dim(`    ${it.conflict.files.map((f) => f.file).join(', ')}`));
        if (it.kind === 'reminder') {
          const r = it.reminder;
          const next = r.kind === 'close' ? `close: agentmgr close ${it.agentId}` : r.closed ? `resume: agentmgr start ${it.agentId}` : `nudge: agentmgr tell ${it.agentId} "…"  ·  close: agentmgr close ${it.agentId}`;
          console.log(dim(`    ${r.detail ? `${r.detail}\n    ` : ''}${next}  ·  later: agentmgr remind ${it.agentId} later|dismiss`));
        }
      }
    });

  program
    .command('rules')
    .description('Approval rules: commands always allowed per repo, and the ones the inbox suggests')
    .argument('[action]', 'allow <n> | no <n> (suggestions), rm <n> (allowed)')
    .argument('[n]')
    .action(async (action, n) => {
      await daemon();
      let r = await api('GET', '/rules');
      const pick = (list) => {
        const x = list[Number(n) - 1];
        if (!x) throw new Error(`No rule ${n ?? ''}; see agentmgr rules`);
        return { repo: x.repo, rule: x.rule };
      };
      if (action === 'allow') r = await api('POST', '/rules/accept', pick(r.suggestions));
      else if (action === 'no') r = await api('POST', '/rules/dismiss', pick(r.suggestions));
      else if (action === 'rm') r = await api('POST', '/rules/remove', pick(r.allowed));
      else if (action) throw new Error('Use: agentmgr rules [allow <n> | no <n> | rm <n>]');
      if (r.suggestions.length) {
        console.log(bold('Suggested') + dim(`  (you allowed these ${r.suggestAfter}+ times; agentmgr rules allow <n> | no <n>)`));
        r.suggestions.forEach((x, i) => console.log(`  ${i + 1}. ${x.label}  ${dim(x.everywhere ? `in every repo (allowed in ${x.n} repos)` : `in ${repoLabel(x.repo)}, allowed ${x.n} times`)}`));
      }
      console.log(bold('Allowed') + dim('  (agents in the repo run these without asking; agentmgr rules rm <n>)'));
      if (!r.allowed.length) console.log(dim('  none yet'));
      r.allowed.forEach((x, i) => console.log(`  ${i + 1}. ${x.label}  ${dim(`in ${x.repo === '*' ? 'every repo' : repoLabel(x.repo)}${x.uses ? `, answered ${x.uses} prompts` : ''}`)}`));
      if (r.readOnly?.length) console.log(dim(`Never asked anywhere (they only look): ${r.readOnly.join(', ')}`));
    });

  program
    .command('answer')
    .description('Answer a question an agent asked in the inbox')
    .argument('<agent>')
    .argument('<question>', 'question id (from agentmgr inbox)')
    .argument('<text...>')
    .action(async (ref, qid, text) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/answer`, { question: qid, text: text.join(' ') });
      console.log(`${green('✓')} answer queued for ${a.name}; it is typed into the session when the agent is idle`);
    });

  program
    .command('screen')
    .description("Screen: this computer's screen in the page, from your phone too, through the computer's own screen sharing. Whoever uses it controls the whole computer; off until turned on here")
    .option('--on', 'let signed-in devices reach this computer\'s screen')
    .option('--off', 'no device can; ends whoever is viewing now')
    .option('--port <n>', "the screen sharing service's port on this computer (5900)")
    .option('--json', 'print JSON')
    .action(async (opts) => {
      const patch = { ...(opts.on ? { enabled: true } : opts.off ? { enabled: false } : {}), ...(opts.port !== undefined ? { port: Number(opts.port) } : {}) };
      const v = Object.keys(patch).length ? await api('PUT', '/screen/settings', patch) : await api('GET', '/screen');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      console.log(`Screen access ${v.enabled ? green('on') : `${dim('off')} ${dim('(agentmgr screen --on)')}`}`);
      console.log(v.listening ? dim(`Screen sharing answers on port ${v.port}`) : yellow(`Nothing answers on port ${v.port}: turn on screen sharing on this computer${v.platform === 'darwin' ? ' (System Settings → General → Sharing → Screen Sharing)' : ''}`));
      for (const w of v.viewers) console.log(`  viewed from ${w.who} since ${new Date(w.since).toLocaleTimeString()}`);
    });

  program
    .command('awake')
    .description('Keep this computer from going to sleep by itself, so agents keep working and the phone can reach it: always, or only while an agent works')
    .argument('[mode]', 'off, working (while an agent works, and five minutes after) or always')
    .option('--json', 'print JSON')
    .action(async (mode, opts) => {
      await daemon();
      const v = mode ? await api('PUT', '/awake', { mode }) : await api('GET', '/awake');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      console.log(`Keep awake: ${v.mode === 'off' ? dim('off') : green(v.mode === 'always' ? 'always' : 'while an agent works')}${v.holding ? ' (held awake now)' : ''}`);
      if (!v.supported) console.log(yellow('This computer has nothing here to keep it awake with (macOS: caffeinate; Linux: systemd-inhibit).'));
      else if (v.mode === 'off') console.log(dim('agentmgr awake always, or: agentmgr awake working'));
      else console.log(dim('The display may still sleep and lock, and closing the lid still puts a laptop to sleep.'));
    });

  program
    .command('rounds')
    .description("Review rounds before a pull request: critics on other models read an agent's changes when it says it is done, the agent fixes what they find, and the pull request is opened when they approve")
    .argument('[agent]', "an agent, for its rounds; without one, the settings")
    .option('--start', "review this agent's changes now, from round one")
    .option('--again', 'not approved, or it failed: one more round')
    .option('--open', 'not approved: open the pull request anyway, with what is still open in its description')
    .option('--stop', 'no more rounds for this agent')
    .option('--on', 'review every agent that says it is done')
    .option('--off', 'no review rounds')
    .option('--rounds <n>', 'at most this many rounds (1 to 5)')
    .option('--critics <n>', 'how many critics read each round, each on another model (1 to 3)')
    .option('--pr <on|off>', 'open the pull request when the critics approve')
    .option('--json', 'print JSON')
    .action(async (ref, opts) => {
      await daemon();
      if (!ref) {
        const patch = { ...(opts.on ? { enabled: true } : opts.off ? { enabled: false } : {}), ...(opts.rounds !== undefined ? { rounds: Number(opts.rounds) } : {}), ...(opts.critics !== undefined ? { critics: Number(opts.critics) } : {}), ...(opts.pr !== undefined ? { openPr: opts.pr === 'on' } : {}) };
        const v = Object.keys(patch).length ? await api('PUT', '/prereview', patch) : await api('GET', '/prereview');
        if (opts.json) return console.log(JSON.stringify(v, null, 2));
        if (!v.enabled) return console.log(`Review rounds ${dim('off')} ${dim('(agentmgr rounds --on)')}`);
        console.log(`Review rounds ${green('on')}: up to ${v.rounds} rounds, ${v.critics} ${v.critics === 1 ? 'critic' : 'critics'} a round${v.models.length ? ` (${v.models.map((m) => `${m.engine}${m.model ? ` ${m.model}` : ''}`).join(', ')})` : ''}; the pull request ${v.openPr ? 'is opened on approval' : 'is left to you'}`);
        console.log(dim(`Can review here: ${v.engines.map((e) => e.label).join(', ') || 'no engine (install Claude Code or Codex)'}`));
        return;
      }
      let a = await resolveAgent(ref);
      if (opts.start) a = await api('POST', `/agents/${a.id}/prereview`);
      else if (opts.again) a = await api('POST', `/agents/${a.id}/prereview/again`);
      else if (opts.open) a = await api('POST', `/agents/${a.id}/prereview/open`);
      else if (opts.stop) a = await api('DELETE', `/agents/${a.id}/prereview`);
      const r = a.preReview;
      if (opts.json) return console.log(JSON.stringify(r ?? null, null, 2));
      if (!r) return console.log(dim(`${a.name} has had no review rounds (agentmgr rounds ${a.id} --start)`));
      const state = { reviewing: yellow(`round ${r.round} of ${r.max}: being reviewed`), fixing: yellow(`round ${r.round} of ${r.max}: the agent is fixing what was found`), approved: green(`approved in round ${r.round}`), stalled: red(`not approved after ${r.round} rounds`), opened: yellow(`not approved after ${r.round} rounds; opened anyway`), stopped: dim('stopped'), error: red(`failed: ${r.error}`) };
      console.log(`${bold(a.name)}  ${state[r.status] ?? r.status}${r.pr ? `  ${r.pr}` : ''}${r.prError ? `  ${red(`the pull request was not opened: ${r.prError}`)}` : ''}`);
      for (const rd of r.rounds ?? []) console.log(dim(`  round ${rd.n}: ${rd.critics.map((c) => `${c.by} ${c.error ? `failed (${c.error})` : c.verdict === 'approve' ? 'approves' : 'asks for changes'}`).join(' · ')} · ${rd.raised} new, ${rd.open} open`));
      for (const f of r.findings ?? []) console.log(`  ${f.status === 'open' ? (['blocker', 'major'].includes(f.severity) ? red('open') : yellow('open')) : green('done')}  ${f.id.padEnd(6)} ${f.severity.padEnd(7)} ${f.file ? `${f.file}: ` : ''}${f.title}`);
      const u = r.scope?.usecases ?? [];
      if (u.length > 1) {
        console.log(yellow(`  ⚠ ${u.length} use cases in one change: each could be reviewed, shipped and reverted on its own`));
        for (const x of u) console.log(`    - ${x.title}${x.files.length ? dim(`  ${x.files.slice(0, 3).join(', ')}${x.files.length > 3 ? ` +${x.files.length - 3}` : ''}`) : ''}`);
        console.log(dim(`    split it, a pull request per use case: agentmgr stack ${a.id} --plan (it follows these)`));
      }
    });

  program
    .command('improve')
    .description("Before review: send an agent its scorecard's low scores, unmet criteria and where a reviewer would look, to fix; it is scored again when done")
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/scorecard/improve`);
      console.log(`${green('✓')} sent ${a.name} its scorecard (${a.docs.scorecard.data.overall ?? '—'}/100) to improve; scored again when it updates its brief`);
    });

  program
    .command('desktop')
    .description('Continue a Claude agent in the Claude desktop app (its session here closes; resume it here to pick up what was said there)')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/desktop`);
      console.log(`${green('✓')} ${a.name} opened in the Claude desktop app; continue it here with: agentmgr start ${a.id}`);
    });

  program
    .command('tell')
    .description("Send a message into an agent's session (typed in when it is idle; resumes it if closed)")
    .argument('<agent>')
    .argument('<text...>')
    .action(async (ref, text) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/tell`, { text: text.join(' ') });
      console.log(`${green('✓')} queued for ${a.name}`);
    });

  program
    .command('debug')
    .description("Debug with an agent: say what to debug and it investigates in its session, keeping a report with diagrams of the code path and data flow, findings and recommended fixes. With no question: print the report")
    .argument('<agent>')
    .argument('[question...]', 'what to debug, or a follow-up once there is a report')
    .option('--fix [which]', "apply the report's fixes: which ones in words (\"1 and 3\"), or the ones it recommends")
    .action(async (ref, question, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const q = question.join(' ').trim();
      if (opts.fix) {
        await api('POST', `/agents/${a.id}/debug`, { fix: opts.fix === true ? q || true : opts.fix });
        return console.log(`${green('✓')} asked ${a.name} to apply the fixes; it verifies each and records the result in the report`);
      }
      if (q) {
        await api('POST', `/agents/${a.id}/debug`, { question: q });
        return console.log(`${green('✓')} sent to ${a.name}; it investigates in its session. The report: agentmgr debug ${ref}`);
      }
      const r = await api('GET', `/agents/${a.id}/specs/debug`);
      if (!r.markdown) return console.log(dim(`No debug report yet. Start one: agentmgr debug ${ref} "what goes wrong"`));
      console.log(r.markdown.trimEnd());
      console.log(dim(`\n(updated ${new Date(r.updatedAt).toLocaleString()})`));
    });

  program
    .command('audit')
    .description("Security audit with an agent: it goes through the code in its session, checks each finding a second time, and keeps a report with the attack surface, findings by severity with evidence, and fixes. With no question and a report already there: print the report")
    .argument('<agent>')
    .argument('[scope...]', 'what to audit (nothing: the whole project), or a follow-up once there is a report')
    .option('--start', 'start an audit of the whole project (when no scope is given)')
    .option('--fix [which]', "fix the report's findings: which ones in words (\"1 and 3\"), or the verified ones")
    .action(async (ref, scope, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const q = scope.join(' ').trim();
      if (opts.fix) {
        await api('POST', `/agents/${a.id}/security`, { fix: opts.fix === true ? q || true : opts.fix });
        return console.log(`${green('✓')} asked ${a.name} to fix the findings, each with a test, and record it in the report`);
      }
      if (q || opts.start) {
        await api('POST', `/agents/${a.id}/security`, { question: q });
        return console.log(`${green('✓')} sent to ${a.name}; it audits in its session. The report: agentmgr audit ${ref}`);
      }
      const r = await api('GET', `/agents/${a.id}/specs/security`);
      if (!r.markdown) return console.log(dim(`No audit report yet. Start one: agentmgr audit ${ref} --start, or agentmgr audit ${ref} "the import API"`));
      console.log(r.markdown.trimEnd());
      console.log(dim(`\n(updated ${new Date(r.updatedAt).toLocaleString()})`));
    });

  program
    .command('reverse')
    .description("Reverse engineer with an agent and REA's tools: name a target and what to understand; it keeps a report with diagrams, the evidence, what could not be determined and a plan to build your own. With no question: print the report")
    .argument('<agent>')
    .argument('[question...]', 'what to understand, or a follow-up once there is a report')
    .option('-t, --target <target>', "the app's folder, the binary's path or the website's address (needed the first time)")
    .option('--build [what]', 'build your own version from the report: which part in words, or its plan')
    .action(async (ref, question, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const q = question.join(' ').trim();
      if (opts.build) {
        await api('POST', `/agents/${a.id}/reverse`, { build: opts.build === true ? q || true : opts.build });
        return console.log(`${green('✓')} asked ${a.name} to build it from the report, in this project's own code`);
      }
      if (q) {
        const rea = await api('GET', `/agents/${a.id}/reverse/rea`);
        if (!rea.registered) console.log(yellow(`REA was not found in Claude Code's settings for this agent. If it isn't set up: ${rea.setup} (then restart the agent's session).`));
        await api('POST', `/agents/${a.id}/reverse`, { question: q, target: opts.target });
        return console.log(`${green('✓')} sent to ${a.name}; it investigates in its session. The report: agentmgr reverse ${ref}`);
      }
      const r = await api('GET', `/agents/${a.id}/specs/reverse`);
      if (!r.markdown) return console.log(dim(`No report yet. Start one: agentmgr reverse ${ref} -t /path/to/app "how does search work"`));
      console.log(r.markdown.trimEnd());
      console.log(dim(`\n(updated ${new Date(r.updatedAt).toLocaleString()})`));
    });

  program
    .command('fork')
    .description("A new agent with this one's code and conversation, in its own worktree")
    .argument('<agent>')
    .option('-c, --checkpoint <n>', 'start from checkpoint n instead of now (see agentmgr checkpoints)')
    .option('-m, --message <text>', 'what the fork should do differently (its first message)')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const f = await api('POST', `/agents/${a.id}/fork`, { checkpoint: opts.checkpoint ? Number(opts.checkpoint) : undefined, instructions: opts.message });
      console.log(`${green('+')} ${bold(f.name)} ${f.id}  forked from ${a.name}${opts.checkpoint ? ` at checkpoint ${opts.checkpoint}` : ''}  session ${cyan(f.sessionId)}`);
    });

  program
    .command('continue-on')
    .description("Carry an agent's work on with another engine (when it hits a limit): a new agent in the same folder and branch")
    .argument('<agent>')
    .argument('<engine>', 'codex, antigravity, muse, claude, or an ACP engine (acp-<name>)')
    .action(async (ref, engine) => {
      await daemon();
      const a = await resolveAgent(ref);
      const n = await api('POST', `/agents/${a.id}/continue-on`, { engine });
      console.log(`${green('+')} ${bold(n.name)} ${n.id}  continues ${a.name} on ${engine}, in ${a.workdir}`);
    });

  program
    .command('checkpoints')
    .description('Checkpoints saved at the end of each turn (fork from one with agentmgr fork -c)')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      const cps = a.checkpoints ?? [];
      if (!cps.length) return console.log(dim('No checkpoints yet: one is saved when the agent finishes a turn.'));
      table(cps.map((c) => [`#${c.n}`, c.at.replace('T', ' ').slice(0, 19), c.sha.slice(0, 9), (c.prompt ?? '').slice(0, 60)]), ['N', 'AT', 'SNAPSHOT', 'PROMPT']);
    });

  program
    .command('guess')
    .description('Your guess for an agent, kept private and set against what happens (agentmgr calibration): whether it finishes, how many hours it takes, how much reading it needs')
    .argument('<agent>')
    .option('--finish <yes|no>', 'whether it finishes')
    .option('--hours <n>', 'how long it takes, in hours')
    .option('--review <skim|look|close>', 'how much reading its work needs')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const v = await api('PUT', `/agents/${a.id}/guess`, { finish: o.finish, hours: o.hours, review: o.review });
      console.log(v.guess ? `${green('✓')} guessed for ${bold(v.name)}: ${[v.guess.finish && `finishes: ${v.guess.finish}`, v.guess.hours && `${v.guess.hours} h`, v.guess.review && `reading: ${v.guess.review}`].filter(Boolean).join(', ')}` : dim('guess cleared'));
    });
  program
    .command('calibration')
    .description("Your calibration: your guesses when agents started, against what happened (finishing, time, the reading their work needed), by kind of work, next to how the agents' own confidence held up. Private to this computer")
    .option('--json', 'print JSON')
    .action(async (o) => {
      await daemon();
      const c = await api('GET', '/calibration?format=md');
      if (o.json) return console.log(JSON.stringify(c, null, 2));
      console.log(c.markdown);
    });

  program
    .command('night-watch')
    .description("Does merged work still hold on the latest main? For work merged in the last days, the agent's recorded commands are run again against the latest main in a checkout of its own; one that no longer holds names the commits since that changed the same files. Off until turned on (--on); --run runs it now. Exit 1 when something no longer holds")
    .option('--run', 'run it now (it waits until done)')
    .option('--on', 'run it every night')
    .option('--off', 'stop running it at night')
    .option('--hour <h>', 'the hour it runs at (0-23)')
    .option('--days <n>', 'how far back merged work is watched')
    .option('--json', 'print JSON')
    .action(async (o) => {
      await daemon();
      if (o.on || o.off || o.hour || o.days) await api('PUT', '/night-watch', { ...(o.on ? { enabled: true } : o.off ? { enabled: false } : {}), ...(o.hour ? { hour: o.hour } : {}), ...(o.days ? { days: o.days } : {}) });
      if (o.run) await api('POST', '/night-watch/run', {});
      const v = await api('GET', '/night-watch?format=md');
      if (o.json) return console.log(JSON.stringify(v, null, 2));
      console.log(dim(`${v.settings.enabled ? `On: every night from ${v.settings.hour}:00` : 'Off at night (agentmgr night-watch --on)'}, merged work of the last ${v.settings.days} days`));
      console.log(v.markdown);
      if (v.broken) process.exitCode = 1;
    });

  program
    .command('fence')
    .description('Scope fence: the areas of code it changes that what it was asked and planned does not name (tests, docs and config never count). Allow an area, or pull it back. Exit 1 while it drifts')
    .argument('<agent>')
    .option('--allow <area>', 'that area belongs to the task: in scope from now on')
    .option('--pull', 'tell it to stay within its task and undo those changes unless they are needed')
    .action(async (ref, o) => {
      await daemon();
      let a = await resolveAgent(ref);
      if (o.allow || o.pull) a = await api('POST', `/agents/${a.id}/fence`, o.allow ? { allow: o.allow } : { pull: true });
      const drift = a.fence?.drift ?? [];
      if (o.pull) console.log(`${green('✓')} told to stay within its task`);
      if (!drift.length) return console.log(dim(`${a.name}: nothing outside its task${a.fence?.allowed?.length ? ` (allowed: ${a.fence.allowed.join(', ')})` : ''}`));
      console.log(`${yellow('Outside its task')} ${bold(a.name)}`);
      for (const d of drift) console.log(`  ${bold(d.area)} ${dim(`${d.files.length} files, ${d.lines} lines: ${d.files.slice(0, 4).join(', ')}`)}`);
      console.log(dim(`  agentmgr fence ${a.id} --allow <area>   ·   agentmgr fence ${a.id} --pull`));
      process.exitCode = 1;
    });

  program
    .command('why')
    .description("Why is this line here: the moment in the agent's conversation that wrote it (what it was asked, what it said just before, the commands it had just run, and the edit), from its own transcripts")
    .argument('<agent>')
    .argument('<place>', 'file:line, a path in its folder')
    .option('-t, --text <text>', 'the line\'s text instead of a line number')
    .option('--json', 'print JSON')
    .action(async (ref, place, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      const m = /^(.+?)(?::(\d+))?$/.exec(place);
      if (!m[2] && !o.text) throw new Error('Give file:line, or --text');
      const q = new URLSearchParams({ file: m[1], format: 'md', ...(m[2] ? { line: m[2] } : {}), ...(o.text ? { text: o.text } : {}) });
      const b = await api('GET', `/agents/${a.id}/why?${q}`);
      if (o.json) return console.log(JSON.stringify(b, null, 2));
      console.log(b.markdown);
      if (!b.found) process.exitCode = 1;
    });

  program
    .command('self-review')
    .description("The agent's self-review: the same first-principles questions it answers before calling its work done (asked, scope, works, tests, edges, ripple, safe, undo), each with its evidence and whether the app's own facts back or contradict it")
    .argument('<agent>')
    .option('--send', 'send it the answers that say no and the ones the facts contradict, to fix and answer again')
    .option('--json', 'print JSON')
    .action(async (ref, o) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (o.send) {
        await api('POST', `/agents/${a.id}/checklist/send`);
        console.log(`${green('✓')} sent: it looks at those answers again`);
      }
      const b = await api('GET', `/agents/${a.id}/checklist?format=md`);
      if (o.json) return console.log(JSON.stringify(b.checklist, null, 2));
      console.log(b.markdown);
      const c = b.checklist;
      if (c && (!c.written || c.counts.no || c.counts.contradicts)) process.exitCode = 1;
    });

  program
    .command('try-path')
    .description('Try the other path: the agent wrote down the ways it weighed (## Options, the one it takes first). Start path N as a second agent from the same base commit, raced against the first: compare them with agentmgr race show, and keep one with agentmgr race pick')
    .argument('<agent>')
    .argument('<path>', 'the number of the path, 2 or more')
    .action(async (ref, n) => {
      await daemon();
      const a = await resolveAgent(ref);
      const race = await api('POST', `/agents/${a.id}/try-path`, { path: Number(n) });
      const added = race.rows.at(-1);
      console.log(`${green('+')} ${bold(added.name)} ${dim(added.id)} takes ${added.variant?.instructions ?? `path ${n}`}`);
      console.log(dim(`  raced against ${a.name} in ${race.id}: agentmgr race show ${race.id}`));
    });

  const raceCmd = program.command('race').description('Several agents try the same intent; compare and keep the best');
  raceCmd
    .command('start')
    .description('Start a race: one agent per variant ("model", "model|approach" or "|approach")')
    .argument('<intent>')
    .requiredOption('-v, --variant <spec...>', 'at least two, e.g. -v opus -v "sonnet|keep it minimal"')
    .option('-r, --repo <url>', 'git repository URL')
    .option('-d, --dir <path>', 'git folder (each attempt gets a worktree)')
    .option('--project <name>', 'project shortcut or name')
    .option('-t, --test <command>', 'test command to compare the attempts with')
    .option('-b, --base <ref>', 'branch each attempt starts from')
    .action(async (intent, opts) => {
      await daemon();
      const variants = opts.variant.map((v) => {
        const [model, ...rest] = v.split('|');
        return { model: model.trim() || undefined, instructions: rest.join('|').trim() || undefined };
      });
      const r = await api('POST', '/races', { intent, variants, repo: opts.repo, dir: opts.dir, project: opts.project, testCommand: opts.test, base: opts.base });
      console.log(`${green('🏁')} race ${bold(r.id)}: ${r.rows.map((x) => `${x.variant?.label} (${x.id})`).join(', ')}`);
      console.log(dim(`  compare: agentmgr race show ${r.id}`));
    });
  raceCmd
    .command('show')
    .description('Scoreboard for a race (or list races)')
    .argument('[race]')
    .action(async (id) => {
      await daemon();
      if (!id) {
        const list = await api('GET', '/races');
        if (!list.length) return console.log(dim('No races yet: agentmgr race start "<intent>" -v opus -v sonnet -r <repo>'));
        return table(list.map((r) => [r.id, r.intent.split('\n')[0].slice(0, 50), String(r.rows.length), r.winner ? r.rows.find((x) => x.id === r.winner)?.variant?.label ?? r.winner : '']), ['RACE', 'INTENT', 'ATTEMPTS', 'WINNER']);
      }
      const r = await api('GET', `/races/${id}`);
      console.log(bold(r.intent.split('\n')[0]));
      table(
        r.rows.map((x) => [
          `${x.variant?.label ?? x.name}${r.winner === x.id ? ' 🏆' : ''}`,
          x.id,
          x.outcome ?? x.status,
          x.checks.total ? `${x.checks.passed}/${x.checks.total}` : '',
          x.files ? `${x.files}f +${x.added} -${x.removed}` : '',
          x.tests ? x.tests.status : '',
          x.costUsd ? `$${x.costUsd.toFixed(2)}` : '',
        ]),
        ['ATTEMPT', 'AGENT', 'OUTCOME', 'CHECKS', 'CHANGE', 'TESTS', 'COST'],
      );
    });
  raceCmd
    .command('test')
    .description("Run the race's test command in every attempt's worktree")
    .argument('<race>')
    .option('-t, --test <command>', 'set or change the test command')
    .option('--runs <n>', 'run it this many times in each attempt (1 to 5), to tell a flaky test from a broken one; with 1, a failed run is run once more')
    .action(async (id, opts) => {
      await daemon();
      await api('POST', `/races/${id}/tests`, { ...(opts.test ? { command: opts.test } : {}), ...(opts.runs !== undefined ? { runs: Number(opts.runs) } : {}) });
      console.log(`${green('…')} running; see agentmgr race show ${id}`);
    });
  raceCmd
    .command('pick')
    .description('Pick the winner (optionally delete the other attempts and their worktrees)')
    .argument('<race>')
    .argument('<agent>')
    .option('--cleanup', 'close and delete the other attempts')
    .action(async (id, agent, opts) => {
      await daemon();
      const r = await api('POST', `/races/${id}/pick`, { agent, cleanup: Boolean(opts.cleanup) });
      console.log(`${green('🏆')} winner: ${r.rows.find((x) => x.id === r.winner)?.variant?.label ?? r.winner}`);
    });

  const teamCmd = program.command('team').description('Agents in roles solve one problem: analyze, critique, implement, test, review');
  teamCmd
    .command('start')
    .description('Start a team on a problem')
    .argument('<problem>')
    .option('-r, --repo <url>', 'git repository URL')
    .option('-d, --dir <path>', 'git folder (the team gets a worktree), or a new folder for a new project')
    .option('--project <name>', 'project shortcut or name')
    .option('-b, --base <ref>', 'branch the team starts from')
    .option('-c, --critics <n>', 'critics who challenge the analysis (0-2)', '1')
    .option('-t, --test <command>', 'test command, a hint for the tester')
    .option('-m, --model <model>', 'model for every role')
    .option('--role-model <role=model...>', 'model for one role, e.g. --role-model analyst=opus reviewer=opus')
    .option('--max-rounds <n>', 'analysis rounds before it asks you (default 3)')
    .option('--max-loops <n>', 'fix rounds per request before it asks you (default 3)')
    .option('--gap-rounds <n>', 'gap rounds (for what the reviewer says is still missing) it runs without asking you (default 0: it asks first)')
    .option('--specialists <list>', 'specialists who study it at once, a plan you approve, one builder, then their checks: 2 to 5 of security, performance, data, api, ux, reliability, testing, docs, or yours')
    .option('--specialist <"Name: what it looks at">', 'a specialist of your own; repeat for more', collect)
    .option('--separate', 'one agent per role instead of one lead session with sub-agents')
    .option('--intent-file <yaml>', 'an intent file (Software Design Plane L2): the work is judged on its ids, see agentmgr intent')
    .option('--language <name>', 'rust (the default for a new project), go or typescript, or rattle when it is on (agentmgr rattle); a project already in a language keeps it')
    .action(async (problem, opts) => {
      await daemon();
      const attachments = await uploadFiles(opts.intentFile ? [opts.intentFile] : []);
      const models = Object.fromEntries((opts.roleModel ?? []).map((p) => p.split('=')).filter(([k, v]) => k && v));
      const t = await api('POST', '/teams', {
        intent: problem, repo: opts.repo, dir: opts.dir, project: opts.project, base: opts.base, critics: Number(opts.critics),
        testCommand: opts.test, model: opts.model, models, maxRounds: opts.maxRounds, maxLoops: opts.maxLoops, gapRounds: opts.gapRounds, attachments, language: opts.language,
        ...(opts.separate ? { mode: 'agents' } : {}),
        ...(opts.specialists || opts.specialist?.length
          ? {
              specialists: [
                ...String(opts.specialists ?? '').split(',').map((k) => k.trim()).filter(Boolean).map((key) => ({ key, ...(models[key] ? { model: models[key] } : {}) })),
                ...(opts.specialist ?? []).map((x) => ({ name: x.split(':')[0].trim(), focus: x.split(':').slice(1).join(':').trim() })),
              ],
            }
          : {}),
      });
      console.log(`${green('👥')} team ${bold(t.id)}: ${t.mode === 'lead' ? `lead ${t.members[0].id}, with ${t.subagents.map((r) => r.role).join(', ')} as sub-agents` : t.members.map((m) => `${m.label ?? m.role} (${m.id})`).join(', ')}`);
      if (t.newProject) console.log(dim(`  new project: ${t.newProject}`));
      console.log(dim(`  follow it: agentmgr team show ${t.id}`));
    });
  teamCmd
    .command('show')
    .description('Where a team stands and what each member handed off (or list teams)')
    .argument('[team]')
    .action(async (id) => {
      await daemon();
      if (!id) {
        const list = await api('GET', '/teams');
        if (!list.length) return console.log(dim('No teams yet: agentmgr team start "<problem>" -r <repo>'));
        return table(list.map((t) => [t.id, t.name, t.stage, `${t.loop}`, t.intent.split('\n')[0].slice(0, 50)]), ['TEAM', 'NAME', 'STAGE', 'ROUND', 'PROBLEM']);
      }
      const t = await api('GET', `/teams/${id}`);
      console.log(`${bold(t.name)}  ${t.mode === 'lead' || t.quest > 1 ? `quest ${t.quest}${t.gapRound ? ` (gap round ${t.gapRound})` : ''} · ` : ''}${t.stage}${t.blocked ? `: ${t.blocked.reason}` : ''}`);
      console.log(dim(`  ${(t.request ?? t.intent).split('\n')[0]}`));
      for (const q of t.quests ?? []) console.log(dim(`  quest ${q.n}: ${q.request.split('\n')[0].slice(0, 60)} (${q.outcome})`));
      console.log(dim(`  folder ${t.dir}${t.branch ? ` · branch ${t.branch}` : ''}`));
      table(t.members.map((m) => [(m.label ?? m.role) + (m.n && t.settings.critics > 1 ? ` ${m.n}` : ''), m.id, m.status, m.turn ? 'its turn' : '', m.costUsd ? `$${m.costUsd.toFixed(2)}` : '']), ['ROLE', 'AGENT', 'STATUS', '', 'COST']);
      if (t.history.length) {
        console.log('');
        table(t.history.map((h) => [t.members.find((m) => m.id === h.member)?.label ?? h.role, h.verdict, h.file, h.summary.slice(0, 70)]), ['FROM', 'VERDICT', 'FILE', 'SUMMARY']);
      }
      if (t.stage === 'plan-ready') console.log(`\n${t.plan}\n\n${yellow('!')} nothing is built until you approve it: agentmgr team plan-ok ${t.id} ["note"], or agentmgr team plan-change ${t.id} "<what to change>"`);
      if (t.open?.length) console.log(`\n${yellow('!')} left open:\n${t.open.map((p) => `  ${p.label}: ${p.text}`).join('\n')}`);
      if (t.stage === 'ready') console.log(`\n${green('✓')} approved: agentmgr team finalize ${t.id} ${t.remote ? '[--keep]' : '--merge | --publish | --keep'}, or agentmgr team send-back ${t.id} "<what to change>"${t.gaps ? `, or agentmgr team fix-gaps ${t.id}` : ''}`);
      else if (t.stage === 'done' && t.gaps) console.log(`\n${yellow('!')} the last review lists gaps: agentmgr team fix-gaps ${t.id} ["note"]`);
      if (t.stage === 'blocked') console.log(`\n${yellow('!')} decide: agentmgr team continue ${t.id} ["note"], or agentmgr team skip ${t.id}`);
    });
  for (const [cmd, action, what] of [['plan-ok', 'ok', "Approve the specialists' plan: the lead builds it"], ['plan-change', 'change', "Ask for changes to the specialists' plan"]]) {
    teamCmd
      .command(cmd)
      .description(what)
      .argument('<team>')
      .argument(action === 'ok' ? '[note]' : '<note>')
      .action(async (id, note) => {
        await daemon();
        await api('POST', `/teams/${id}/plan`, { action, note });
        console.log(`${green('→')} ${action === 'ok' ? 'approved; the lead is building it' : 'the lead is writing a new plan'}`);
      });
  }
  teamCmd
    .command('finalize')
    .description('Accept the approved work: the implementer opens a PR, or --merge / --publish / --keep')
    .argument('<team>')
    .option('--merge', 'fast-forward the local main branch to the team branch')
    .option('--publish', 'no GitHub repository yet: create a private one, push and open a PR')
    .option('--keep', 'keep the branch as it is')
    .option('--no-pr', 'same as --keep')
    .action(async (id, opts) => {
      await daemon();
      const mode = opts.merge ? 'merge' : opts.publish ? 'publish' : opts.keep || opts.pr === false ? 'keep' : 'pr';
      const t = await api('POST', `/teams/${id}/finalize`, { mode });
      console.log(`${green('✓')} ${{ merged: 'merged into main', kept: 'done; the branch is kept' }[t.outcome] ?? (mode === 'publish' ? 'the implementer is publishing it to GitHub' : 'the implementer is opening the pull request')}`);
    });
  teamCmd
    .command('send-back')
    .description('Send the approved work back with what should change')
    .argument('<team>')
    .argument('<note>')
    .action(async (id, note) => {
      await daemon();
      await api('POST', `/teams/${id}/send-back`, { note });
      console.log(`${green('↩')} sent back to the implementer`);
    });
  teamCmd
    .command('fix-gaps')
    .description('Another round, from analysis to review, for what the last review says is missing')
    .argument('<team>')
    .argument('[note]', "what's missing, if the review lists nothing")
    .action(async (id, note) => {
      await daemon();
      await api('POST', `/teams/${id}/fix-gaps`, { note });
      console.log(`${green('…')} gap round started`);
    });
  teamCmd
    .command('continue')
    .description('After a disagreement: one more round, with an optional note')
    .argument('<team>')
    .argument('[note]')
    .action(async (id, note) => {
      await daemon();
      await api('POST', `/teams/${id}/resume`, { action: 'continue', note });
      console.log(`${green('…')} another round started`);
    });
  teamCmd
    .command('skip')
    .description('After a disagreement: implement the latest analysis, or accept the work as is')
    .argument('<team>')
    .action(async (id) => {
      await daemon();
      const t = await api('POST', `/teams/${id}/resume`, { action: 'skip' });
      console.log(`${green('→')} ${t.stage === 'ready' ? 'accepted; finalize when ready' : 'implementing the latest analysis'}`);
    });
  teamCmd
    .command('ask')
    .description("Give a team's lead new work: it runs it through the team as the next quest")
    .argument('<team>')
    .argument('<request>')
    .action(async (id, request) => {
      await daemon();
      await api('POST', `/teams/${id}/ask`, { text: request });
      console.log(`${green('→')} given to the lead`);
    });
  teamCmd
    .command('stop')
    .description("Stop a team: its agents close; nothing is deleted")
    .argument('<team>')
    .action(async (id) => {
      await daemon();
      await api('POST', `/teams/${id}/stop`);
      console.log(`${green('■')} team stopped`);
    });

  const projCmd = program.command('project').description('Project shortcuts: short names like "cc" for repos you work on');
  projCmd
    .command('ls')
    .alias('list')
    .description('List projects and their shortcuts')
    .action(async () => {
      await daemon();
      const ps = await api('GET', '/projects');
      if (!ps.length) return console.log(dim('No projects yet. They appear as you add agents, or: agentmgr project add cc -r <repo-url>'));
      table(
        ps.map((p) => [bold(p.shortcut), p.name, `${p.running}/${p.agents}`, p.repo ?? p.dir ?? dim('(name only)'), p.base ?? '']),
        ['SHORTCUT', 'PROJECT', 'RUNNING', 'REPO / FOLDER', 'BASE'],
      );
      console.log(dim('\nUse a shortcut: agentmgr add @cc "intent"   ·   agentmgr ls cc   ·   @cc in the UI filter'));
    });
  projCmd
    .command('add')
    .description('Register a project shortcut ahead of time')
    .argument('<shortcut>')
    .option('-r, --repo <url>', 'git repository URL')
    .option('-d, --dir <path>', 'local clone or folder')
    .option('-b, --base <ref>', 'default base branch for its agents')
    .option('-n, --name <name>', 'display name')
    .action(async (shortcut, opts) => {
      await daemon();
      const p = await api('POST', '/projects', { shortcut, ...opts });
      console.log(`${green('+')} ${bold(p.shortcut)} → ${p.name} ${dim(p.repo ?? p.dir ?? '')}`);
    });
  projCmd
    .command('rename')
    .description('Change a project shortcut')
    .argument('<shortcut>')
    .argument('<new>')
    .action(async (sc, next) => {
      await daemon();
      const p = await api('PATCH', `/projects/${encodeURIComponent(sc)}`, { shortcut: next });
      console.log(`${bold(p.shortcut)} → ${p.name}`);
    });
  projCmd
    .command('base')
    .description('Set the default base branch for a project (empty to clear)')
    .argument('<shortcut>')
    .argument('[ref]')
    .action(async (sc, ref) => {
      await daemon();
      const p = await api('PATCH', `/projects/${encodeURIComponent(sc)}`, { base: ref ?? '' });
      console.log(`${bold(p.shortcut)} base: ${p.base ?? dim('(repo default branch)')}`);
    });
  projCmd
    .command('setup')
    .description('Ready worktrees: the command that sets up a new agent\'s worktree ("npm ci"), and one worktree kept ready')
    .argument('<shortcut>')
    .argument('[command]', 'run in each new worktree before its agent starts ("" to clear)')
    .option('--ready <on|off>', 'keep one worktree checked out and set up ahead, for the next agent')
    .action(async (sc, command, opts) => {
      await daemon();
      const body = {};
      if (command !== undefined) body.setup = command;
      if (opts.ready !== undefined) body.spare = opts.ready === 'on';
      const p = Object.keys(body).length ? await api('PATCH', `/projects/${encodeURIComponent(sc)}`, body) : (await api('GET', '/projects')).find((x) => x.shortcut === sc);
      if (!p) throw new Error(`No project "${sc}"`);
      console.log(`${bold(p.shortcut)} setup: ${p.setup ?? dim('(none)')}`);
      console.log(`${bold(p.shortcut)} keep one ready: ${p.spare ? `on${p.ready ? dim(` (${p.ready.state})`) : ''}` : 'off'}`);
      console.log(dim('Files your checkout\'s .worktreeinclude names (.env, local config) are copied, and node_modules is cloned when the lockfile matches.'));
    });
  projCmd
    .command('network')
    .description("Network limits: the hosts a project's agents' commands may reach (Claude Code's sandbox); \"off\" for none")
    .argument('<shortcut>')
    .argument('[hosts]', 'comma-separated: github.com,registry.npmjs.org,*.pypi.org; or off')
    .option('--strict', 'refuse any other host (otherwise the agent asks you)')
    .action(async (sc, hosts, opts) => {
      await daemon();
      const p = hosts !== undefined ? await api('PATCH', `/projects/${encodeURIComponent(sc)}`, { network: hosts === 'off' ? null : { allow: hosts, strict: Boolean(opts.strict) } }) : (await api('GET', '/projects')).find((x) => x.shortcut === sc);
      if (!p) throw new Error(`No project "${sc}"`);
      console.log(p.network ? `${bold(p.shortcut)} network: ${p.network.allow.join(', ')}${p.network.strict ? ' (strict: anything else refused)' : ' (anything else: the agent asks you)'}` : `${bold(p.shortcut)} network: ${dim('no limits')}`);
    });
  projCmd
    .command('rm')
    .description('Forget a shortcut (agents are not touched; a new shortcut is assigned when one is next used)')
    .argument('<shortcut>')
    .action(async (sc) => {
      await daemon();
      await api('DELETE', `/projects/${encodeURIComponent(sc)}`);
      console.log(`removed ${sc}`);
    });

  const goal = program.command('goal').description('Goals: outcomes for today or this week across projects, planned into tasks that agents see through');
  const printGoal = (g) => {
    const c = g.counts;
    console.log(`${bold(g.id)}  ${g.title}  ${dim(`[${g.status}${g.overdue ? ', overdue' : ''}]`)}`);
    console.log(dim(`    ${g.projects.join(', ')}${g.due ? `  due ${g.due.slice(0, 10)}` : ''}  ${c.completed} completed · ${c.pending} pending · ${c.followUps} follow-ups${g.error ? `  ${g.error}` : ''}`));
  };
  goal
    .command('add')
    .description('Plan an outcome into tasks and start agents on them')
    .argument('<outcome>', 'what should be true when it is done')
    .requiredOption('-p, --projects <shortcuts>', 'comma-separated project shortcuts (agentmgr project ls)')
    .option('--today', 'due today')
    .option('--no-deadline', 'no due date (default: this week)')
    .option('--review', 'show the plan first; start it with: agentmgr goal approve <id>')
    .option('--priority <p>', '0-3 (P0 highest)', '2')
    .action(async (text, opts) => {
      await daemon();
      const period = opts.today ? 'day' : opts.deadline === false ? 'none' : 'week';
      printGoal(await api('POST', '/goals', { text, projects: opts.projects.split(','), period, review: Boolean(opts.review), priority: Number(opts.priority) }));
      console.log(dim(`    planning; see it with: agentmgr goal show <id>`));
    });
  goal
    .command('ls')
    .description('Goals with completed, pending and follow-ups')
    .action(async () => {
      await daemon();
      const list = await api('GET', '/goals');
      if (!list.length) return console.log(dim('No goals yet. Add one: agentmgr goal add "outcome" -p <project>'));
      list.forEach(printGoal);
    });
  goal
    .command('show')
    .description("A goal's summary: completed, pending and follow-ups (Markdown)")
    .argument('<id>')
    .action(async (id) => {
      await daemon();
      const g = (await api('GET', '/goals')).find((x) => x.id === id);
      if (g?.status === 'review') console.log(`Plan (start with: agentmgr goal approve ${id}):\n${g.plan.map((t, i) => `  ${i + 1}. [${t.project}] ${t.title}`).join('\n')}\n`);
      console.log((await api('GET', `/goals/${id}/summary`)).markdown);
    });
  for (const [name, desc, method, route] of [
    ['approve', 'Start a goal whose plan you reviewed', 'POST', 'approve'],
    ['replan', 'Plan a goal again', 'POST', 'replan'],
    ['extend', 'Carry an overdue goal over to the next day or week', 'POST', 'extend'],
    ['stop', 'Stop a goal: its queued tasks are cancelled', 'POST', 'stop'],
    ['rm', 'Remove a stopped or finished goal', 'DELETE', ''],
  ]) {
    goal
      .command(name)
      .description(desc)
      .argument('<id>')
      .action(async (id) => {
        await daemon();
        const r = await api(method, `/goals/${id}${route ? `/${route}` : ''}`);
        if (r.counts) printGoal(r);
        else console.log(`${green('✓')} removed`);
      });
  }

  program
    .command('extras')
    .description("An agent's own skills and MCP servers: list them, add more while it works, or take one off")
    .argument('<agent>')
    .option('--skill <path>', "add a skill: a SKILL.md, a skill's folder or a folder of skills; repeat for more", collect)
    .option('--mcp <config>', 'add MCP servers: a JSON file like .mcp.json, or its JSON; repeat for more', collect)
    .option('--restart', 'restart its session now so new MCP servers load (resumed: nothing is lost)')
    .option('--rm <kind:name>', 'take one off: skill:<name> or mcp:<name>')
    .action(async (ref, opts) => {
      await daemon();
      const id = (await resolveAgent(ref)).id;
      let attached;
      if (opts.rm) {
        const [kind, ...name] = opts.rm.split(':');
        ({ attached } = await api('DELETE', `/agents/${id}/extras/${encodeURIComponent(kind)}/${encodeURIComponent(name.join(':'))}`));
      } else if (opts.skill?.length || opts.mcp?.length) {
        const r = await api('POST', `/agents/${id}/extras`, { ...extrasOf(opts), restart: Boolean(opts.restart) });
        attached = r.attached;
        if (r.told) console.log(dim('Told the agent where its new skills are.'));
        if (r.restarted) console.log(dim('Its session restarted with the new MCP servers.'));
        if (r.restartNeeded) console.log(dim('The new MCP servers load when its session next starts (or now with --restart).'));
      } else attached = (await api('GET', `/agents/${id}`)).attached;
      const has = attached ?? { skills: [], servers: [] };
      if (!has.skills?.length && !has.servers?.length) return console.log(dim('None of its own: it has what Claude Code has in its folder (agentmgr mcp <agent>).'));
      for (const sk of has.skills ?? []) console.log(`skill  ${bold(sk.name)}  ${dim(`${sk.description ?? ''} · ${sk.source ?? ''}`)}`);
      for (const sv of has.servers ?? []) console.log(`mcp    ${bold(sv.name)}  ${dim(sv.target ?? '')}`);
    });

  const big = program.command('big').description('Big tasks: one large piece of work in a project (or a few), planned into a graph of tasks that many agents do at once on one shared branch');
  const BIG_ST = { waiting: dim('waiting'), running: green('running'), merged: green('merged'), failed: red('failed'), split: dim('split'), cancelled: dim('cancelled') };
  const printBig = (b, { tasks = false } = {}) => {
    console.log(`${bold(b.id)}  ${b.title}  ${dim(`[${b.status}]`)}`);
    const multi = (b.repos ?? []).length > 1;
    const where = b.elsewhere ? `  ${b.here} here, the rest on ${[b.elsewhere.hub && 'the hub', b.elsewhere.cloud && 'cloud runs'].filter(Boolean).join(' or ')}` : '';
    console.log(dim(`    ${multi ? b.repos.map((r) => r.project).join(' + ') : b.project}  ${b.branch}  ${b.progress.merged}/${b.progress.total} merged  up to ${b.parallel} at once${where}${b.check ? `  check: ${b.check}` : ''}${b.error ? `  ${b.error}` : ''}`));
    for (const p of b.prs ?? []) {
      if (p.parts?.length) p.parts.forEach((x) => console.log(dim(`    ${multi ? `${p.project} ` : ''}part ${x.n}/${p.parts.length}  ${x.url ?? '(not opened)'}${x.merged ? '  merged' : ''}`)));
      else if (p.url) console.log(dim(`    ${multi ? `${p.project} ` : ''}${p.url}`));
    }
    for (const a of b.away ?? []) console.log(dim(`    ${a.kind === 'hub' ? 'the hub' : 'cloud runs'} skipped until ${a.until.slice(11, 16)}: ${a.why}`));
    if (!tasks) return;
    for (const t of b.tasks) {
      if (t.status === 'split') continue;
      console.log(`    ${(BIG_ST[t.status] ?? t.status).padEnd(18)} ${multi && t.repo ? dim(`[${t.repo}] `) : ''}${bold(t.id)} ${t.title.split('\n')[0].slice(0, 90)}${t.dependsOn.length ? dim(`  after ${t.dependsOn.join(', ')}`) : ''}${t.where ? dim(`  ${t.where.label}`) : ''}${t.agentName ? dim(`  ${t.agentName}`) : ''}${t.note ? dim(`  ${t.note}`) : ''}`);
    }
  };
  big
    .command('add')
    .description('Plan a big task into a graph of tasks and start agents on them')
    .argument('<request>', 'what to build or change')
    .requiredOption('-p, --project <shortcut>', 'the project (agentmgr project ls)')
    .option('--parallel <n>', 'agents at once (1-12)', '4')
    .option('--check <command>', 'run in each task\'s worktree before it lands on the shared branch (e.g. "npm test")')
    .option('--review', 'show the plan first; start it with: agentmgr big approve <id>')
    .option('--priority <p>', '0-3 (P0 highest)', '2')
    .option('--skill <path>', "a skill every task's agent gets: a SKILL.md, a skill's folder or a folder of skills; repeat for more", collect)
    .option('--mcp <config>', "MCP servers every task's agent gets: a JSON file like .mcp.json, or its JSON; repeat for more", collect)
    .option('--also <project>', 'another repository the work spans, as a project shortcut, optionally with its own check: web="npm test"; repeat for more', collect)
    .option('--elsewhere <places>', 'when this computer has no room, run parts on "hub" machines, "cloud" runs, or "hub,cloud" (pushes the shared branch)')
    .option('--here <n>', 'with --elsewhere: tasks on this computer at once (default 2)')
    .action(async (text, opts) => {
      await daemon();
      printBig(await api('POST', '/big', { text, project: opts.project, parallel: Number(opts.parallel), check: opts.check ?? '', review: Boolean(opts.review), priority: Number(opts.priority), also: opts.also ?? [], elsewhere: opts.elsewhere ?? null, here: opts.here == null ? undefined : Number(opts.here), ...extrasOf(opts) }));
      console.log(dim('    planning; see it with: agentmgr big show <id>'));
    });
  big
    .command('ls')
    .description('Big tasks and how far each is')
    .action(async () => {
      await daemon();
      const list = await api('GET', '/big');
      if (!list.length) return console.log(dim('No big tasks yet. Add one: agentmgr big add "request" -p <project>'));
      list.forEach((b) => printBig(b));
    });
  big
    .command('show')
    .description("A big task's graph: each task, what it waits for, and where it stands")
    .argument('<id>')
    .option('--markdown', 'as Markdown')
    .action(async (id, opts) => {
      await daemon();
      if (opts.markdown) return console.log((await api('GET', `/big/${id}/summary`)).markdown);
      const b = (await api('GET', '/big')).find((x) => x.id === id);
      if (!b) throw new Error(`No big task "${id}"`);
      printBig(b, { tasks: true });
      if (b.status === 'review') console.log(dim(`\n    Start it with: agentmgr big approve ${id} [--skip <task,task>]`));
    });
  big
    .command('approve')
    .description('Start a big task whose plan you reviewed')
    .argument('<id>')
    .option('--skip <tasks>', 'comma-separated task ids to leave out')
    .action(async (id, opts) => {
      await daemon();
      printBig(await api('POST', `/big/${id}/approve`, { skip: opts.skip ? opts.skip.split(',') : [] }), { tasks: true });
    });
  for (const [name, desc] of [
    ['split', 'Split one task into smaller ones (its agent stops)'],
    ['retry', 'Try a failed task again'],
  ]) {
    big
      .command(name)
      .description(desc)
      .argument('<id>')
      .argument('<task>')
      .action(async (id, task) => {
        await daemon();
        printBig(await api('POST', `/big/${id}/tasks/${encodeURIComponent(task)}/${name}`), { tasks: true });
      });
  }
  big
    .command('pr')
    .description('Push the shared branch and open its pull request (one per repository)')
    .argument('<id>')
    .option('--draft', 'as a draft')
    .option('--stack', 'as a stack of small pull requests, a part per wave of landed tasks, each on the one below')
    .action(async (id, opts) => {
      await daemon();
      const r = await api('POST', `/big/${id}/pr`, { draft: Boolean(opts.draft), stack: Boolean(opts.stack) });
      const prs = r.prs ?? [r];
      for (const p of prs) {
        if (p.parts?.length) p.parts.forEach((x) => console.log(`${green('✓')} ${p.project && prs.length > 1 ? `${p.project} ` : ''}part ${x.n}/${p.parts.length} ${x.url ?? ''}`));
        else console.log(`${green('✓')} ${p.project && prs.length > 1 ? `${p.project} ` : ''}${p.url ?? 'opened'}`);
      }
    });
  for (const [name, desc, method, route] of [
    ['replan', 'Plan a big task again', 'POST', 'replan'],
    ['stop', 'Stop a big task: no new agents (those working go on)', 'POST', 'stop'],
    ['rm', 'Remove a stopped or finished big task (its branch is kept)', 'DELETE', ''],
  ]) {
    big
      .command(name)
      .description(desc)
      .argument('<id>')
      .action(async (id) => {
        await daemon();
        const r = await api(method, `/big/${id}${route ? `/${route}` : ''}`);
        if (r.progress) printBig(r);
        else console.log(`${green('✓')} removed`);
      });
  }

  const bl = program.command('backlog').description('Work orders that agents pick up one by one, per project, until done');
  const ST = { queued: dim('queued'), active: green('active'), review: yellow('review'), blocked: red('blocked'), done: dim('done'), cancelled: dim('cancelled') };
  const printBacklog = (v, { all = false } = {}) => {
    const items = v.items.filter((i) => all || !['done', 'cancelled'].includes(i.status));
    console.log(`${v.autoRun ? green('running') : yellow('paused')}  ${dim(`${v.defaultLimit} per project by default, ${v.maxActive} overall`)}`);
    if (!items.length) return console.log(dim('Backlog is empty. Add: agentmgr backlog add "ask" -r <repo>'));
    const proj = Object.fromEntries(v.projects.map((p) => [p.key, p]));
    let last = null;
    for (const it of items) {
      if (it.projectKey !== last) {
        const p = proj[it.projectKey];
        const ap = p?.autopilot && p.autopilot !== 'off' ? `, autopilot: ${p.autopilot === 'merge' ? 'merge' : 'open PRs'}${p.target ? ` at ${p.target}+` : ''}` : '';
        console.log(`\n${bold(it.projectName)} ${dim(`(${p?.limit ?? v.defaultLimit} at a time${ap})`)}`);
        last = it.projectKey;
      }
      const agent = it.agent ? dim(` → ${it.agent.name} (${it.agent.id})${it.agent.briefStatus ? ` brief: ${it.agent.briefStatus}` : ''}`) : '';
      console.log(`  ${it.id}  P${it.priority}  ${(ST[it.status] ?? it.status).padEnd(18)} ${truncate(it.title, 60)}${agent}`);
      if (it.status === 'review' && it.autopilot?.state) console.log(dim(`        autopilot: ${it.autopilot.state}${it.autopilot.pr ? ` ${it.autopilot.pr}` : ''}${it.autopilot.note ? `: ${it.autopilot.note}` : ''}${it.autopilot.scores?.length ? ` (scores ${it.autopilot.scores.join(' → ')})` : ''}`));
    }
  };
  bl.command('ls')
    .alias('list')
    .description('Show the backlog')
    .option('-a, --all', 'include done and cancelled items')
    .option('--json', 'machine-readable output')
    .action(async (opts) => {
      await daemon();
      const v = await api('GET', '/backlog');
      if (opts.json) return console.log(JSON.stringify(v, null, 2));
      printBacklog(v, opts);
    });
  bl.command('add')
    .description('Queue asks (each becomes one agent when its turn comes)')
    .argument('[items...]')
    .option('-f, --file <path>', 'read items from a file, one per line ("-" for stdin)')
    .option('-r, --repo <url>', 'git repository URL')
    .option('-d, --dir <path>', 'existing working folder (each item gets its own worktree)')
    .option('-b, --base <ref>', 'branch each item from this ref')
    .option('--project <name>', 'project name (default: from the repo)')
    .option('-p, --priority <P0-P3>', 'P0 urgent, P1 high, P2 normal, P3 low', '2')
    .option('--plan', 'plan with Claude while the repo clones')
    .option('-m, --model <model>', 'claude model')
    .option('--language <name>', 'rust (the default for a new project), go or typescript, or rattle when it is on (agentmgr rattle); a project already in a language keeps it')
    .option('--skill <path>', "a skill for its agent: a SKILL.md, a skill's folder or a folder of skills; repeat for more", collect)
    .option('--mcp <config>', 'MCP servers for its agent: a JSON file like .mcp.json, or its JSON; repeat for more', collect)
    .action(async (items, opts) => {
      if (opts.file) items = [...items, ...readIntentsFile(opts.file)];
      if (!items.length) throw new Error('Give at least one item, or --file');
      await daemon();
      const { skill, mcp, ...rest } = opts;
      const added = await api('POST', '/backlog', { items, ...rest, ...extrasOf(opts), priority: opts.priority });
      for (const it of added) console.log(`${green('+')} ${it.id}  P${it.priority}  ${it.title}`);
      printBacklog(await api('GET', '/backlog'));
    });
  const itemCmd = (name, desc, route, body) =>
    bl.command(name)
      .description(desc)
      .argument('<item>')
      .action(async (id, ...rest) => {
        await daemon();
        const it = await api('POST', `/backlog/${id}/${route}`, body ? await body(id, ...rest) : undefined);
        console.log(`${it.id}  ${ST[it.status] ?? it.status}  ${it.title}`);
      });
  itemCmd('start', 'Start an item now (even past its project limit or while paused)', 'start');
  itemCmd('accept', "Accept an item's work: done", 'accept').alias('done');
  itemCmd('cancel', 'Cancel an item', 'cancel');
  bl.command('reopen')
    .description('Send an item back to the same agent with a note')
    .argument('<item>')
    .argument('[note...]')
    .action(async (id, note) => {
      await daemon();
      const it = await api('POST', `/backlog/${id}/reopen`, { note: note.join(' ') });
      console.log(`${it.id}  ${ST[it.status]}  ${it.title}`);
    });
  bl.command('move')
    .description('Reorder a queued item')
    .argument('<item>')
    .argument('<where>', 'up, down, top or bottom')
    .action(async (id, where) => {
      await daemon();
      await api('POST', `/backlog/${id}/move`, { where });
      printBacklog(await api('GET', '/backlog'));
    });
  bl.command('priority')
    .description('Set an item priority: P0 urgent, P1 high, P2 normal, P3 low')
    .argument('<item>')
    .argument('<priority>')
    .action(async (id, p) => {
      await daemon();
      await api('PATCH', `/backlog/${id}`, { priority: p });
      printBacklog(await api('GET', '/backlog'));
    });
  bl.command('rm')
    .description('Remove an item (not while active)')
    .argument('<item>')
    .action(async (id) => {
      await daemon();
      await api('DELETE', `/backlog/${id}`);
      console.log(`removed ${id}`);
    });
  bl.command('limit')
    .description('How many items of a project agents work on at once')
    .argument('<project>', 'project name as shown in "backlog ls"')
    .argument('<n>')
    .action(async (project, n) => {
      await daemon();
      printBacklog(await api('POST', '/backlog/settings', { project, limit: Number(n) }));
    });
  bl.command('autopilot')
    .description("Take a project's finished items on by themselves when the review scorecard says ready: off, pr (open the pull request) or merge (and merge it once checks pass)")
    .argument('<project>', 'project name as shown in "backlog ls"')
    .argument('<level>', 'off, pr or merge')
    .option('--target <score>', 'ship only at this review score or more (50-100), sending the work back to improve until then; "none" ships when ready')
    .action(async (project, level, opts) => {
      await daemon();
      printBacklog(await api('POST', '/backlog/settings', { project, autopilot: level, ...(opts.target !== undefined ? { target: opts.target } : {}) }));
    });
  itemCmd('ship', 'Go ahead with an item autopilot held: open its pull request (and merge, at the merge level)', 'ship');
  bl.command('pause')
    .description('Stop starting new items (active ones continue)')
    .action(async () => {
      await daemon();
      printBacklog(await api('POST', '/backlog/settings', { autoRun: false }));
    });
  bl.command('resume')
    .description('Start picking up queued items again')
    .action(async () => {
      await daemon();
      printBacklog(await api('POST', '/backlog/settings', { autoRun: true }));
    });

  const notifyCmd = program.command('notify').description('Alerts when an agent needs you: in Slack, and on the phone');
  const printNotify = (n) => {
    const to = [n.slackConfigured ? (n.slack.channel ? `Slack bot → ${n.slack.channel}` : `Slack webhook ${n.slack.webhookUrl}`) : null, n.devices ? `${n.devices} device${n.devices === 1 ? '' : 's'} (☰ → Notifications on this device)` : null, n.phone?.topic ? `phone → ${n.phone.server}/${n.phone.topic}` : null].filter(Boolean);
    console.log(`alerts ${n.enabled && n.configured ? green('on') : dim('off')}  ${to.length ? to.join(', ') : dim('nowhere yet: Slack, a device (☰ → Notifications on this device) or ntfy')}`);
    console.log(`  events: ${Object.entries(n.events).map(([k, v]) => `${k} ${v ? green('on') : dim('off')}`).join(', ')}`);
    console.log(dim(`  needs input after ${n.needsInputDelaySec}s, waiting after ${n.waitingDelaySec}s, skip while you watch: ${n.skipWhenWatching}`));
    for (const r of n.recent ?? []) console.log(dim(`  ${r.at} ${r.kind} ${r.agent} ${r.error ? red(r.error) : 'sent'}`));
  };
  notifyCmd
    .command('slack')
    .description('Send alerts to Slack: an incoming webhook URL, or a bot token and channel')
    .option('--webhook <url>', 'incoming webhook (hooks.slack.com/services/...) or Workflow Builder webhook (hooks.slack.com/triggers/...)')
    .option('--token <token>', 'bot token (xoxb-...) for chat.postMessage')
    .option('--channel <channel>', 'channel for the bot token, e.g. #agents')
    .action(async (opts) => {
      if (!opts.webhook && !(opts.token && opts.channel)) throw new Error('Give --webhook, or --token and --channel');
      await daemon();
      printNotify(await api('POST', '/notify', { webhookUrl: opts.webhook, botToken: opts.token, channel: opts.channel }));
      console.log(dim('Send a test: agentmgr notify test'));
    });
  notifyCmd
    .command('phone')
    .description('Send alerts to the phone as notifications, through the ntfy app (ntfy.sh, or a server of your own)')
    .option('--topic <topic>', 'the ntfy topic to publish to (default: a new one nobody can guess)')
    .option('--server <url>', 'your own ntfy server instead of https://ntfy.sh')
    .option('--token <token>', 'access token, for a server or topic that needs one')
    .option('--off', 'stop sending alerts to the phone')
    .action(async (opts) => {
      await daemon();
      if (opts.off) return printNotify(await api('POST', '/notify', { phone: { topic: null, token: null } }));
      const n = await api('POST', '/notify', { phone: { create: true, topic: opts.topic, server: opts.server, token: opts.token } });
      printNotify(n);
      console.log(`\nOn the phone:\n  1. Install the ${bold('ntfy')} app (App Store or Google Play).\n  2. In it: + → Subscribe to topic → ${bold(n.phone.topic)}${n.phone.server === 'https://ntfy.sh' ? '' : `  (Use another server: ${n.phone.server})`}\n  3. Here: agentmgr notify test`);
      console.log(dim(`\nA tap on a notification opens the agent${n.phone.server === 'https://ntfy.sh' ? '. Alerts pass through ntfy.sh, a public service: whoever knows the topic can read them, so keep it to yourself (--server for your own).' : '.'}`));
    });
  notifyCmd.command('test').description('Send a test message').action(async () => {
    await daemon();
    await api('POST', '/notify/test');
    console.log(`${green('✓')} test message sent`);
  });
  notifyCmd.command('status').description('Show alert settings and recent alerts').action(async () => {
    await daemon();
    printNotify(await api('GET', '/notify'));
  });
  for (const [cmd, on] of [['on', true], ['off', false]]) {
    notifyCmd.command(cmd).description(`Turn alerts ${cmd}`).action(async () => {
      await daemon();
      printNotify(await api('POST', '/notify', { enabled: on }));
    });
  }
  notifyCmd
    .command('event')
    .description('Turn one alert on or off: needsInput, review, error, waiting, blocked, stuck, conflict, question')
    .argument('<event>')
    .argument('<onoff>')
    .action(async (event, onoff) => {
      const EVENTS = ['needsInput', 'review', 'error', 'waiting', 'blocked', 'stuck', 'conflict', 'question'];
      if (!EVENTS.includes(event)) throw new Error(`event must be one of: ${EVENTS.join(', ')}`);
      await daemon();
      printNotify(await api('POST', '/notify', { events: { [event]: onoff === 'on' } }));
    });

  program
    .command('judge')
    .description('The AI judge: a fast model that checks stuck agents, idle screens, finished work, overlaps, backlog order and alerts')
    .argument('[state]', 'on | off (omit to show calls today)')
    .action(async (state) => {
      await daemon();
      if (state && !['on', 'off'].includes(state)) throw new Error('Use: agentmgr judge [on|off]');
      const j = state ? await api('PUT', '/judge', { enabled: state === 'on' }) : await api('GET', '/judge');
      console.log(j.enabled ? `AI judge ${green('on')}  ${j.calls} of ${j.cap} calls today (on your own engine plan)` : `AI judge ${dim('off')}  (fixed rules only; turn on: agentmgr judge on)`);
    });

  program
    .command('computer')
    .description("What you call this computer, shown in the app's top bar, the browser tab and alerts, to tell its Agent Manager from your others")
    .argument('[name]', 'e.g. Office ("" to show nothing)')
    .option('--color <color>', 'blue, green, orange, purple, red or gray')
    .option('--icon <icon>', 'one emoji or one or two letters for the badge ("" for the initials); a picture is set in the app')
    .action(async (name, opts) => {
      const patch = { ...(name === undefined ? {} : { name }), ...(opts.color ? { color: opts.color } : {}), ...(opts.icon === undefined ? {} : { icon: opts.icon }) };
      const c = await api(Object.keys(patch).length ? 'PUT' : 'GET', '/computer', Object.keys(patch).length ? patch : undefined);
      console.log(c.name ? `${c.icon ? `${c.icon} ` : ''}${green(c.name)} ${dim(`${c.color}${c.picture ? ', with a picture' : ''} · ${c.host}`)}` : `Not named ${dim(`(${c.host}); name it: agentmgr computer Office --color green`)}`);
    });

  program
    .command('about')
    .description('Version, release date, author, license and links; the running daemon, if any')
    .option('--check', 'also ask the npm registry for the newest version')
    .option('--history', 'all of the history kept (the last 50 restarts and updates), not just the latest')
    .action(async (opts) => {
      // An older daemon has no /about; this install's own details still apply.
      const a = (await isRunning()) ? await api('GET', '/about').catch(() => about()) : about();
      const row = (k, v) => console.log(`${dim(k.padEnd(13))} ${v}`);
      console.log(`${a.product} ${green(a.version)}${a.releaseDate ? dim(`  released ${a.releaseDate}`) : ''}`);
      row('Author', a.author ?? '—');
      row('License', a.license ?? '—');
      row('Package', `${a.package} (npm install -g ${a.package})`);
      row('Code', a.links.repository ?? '—');
      row('Issues', a.links.issues ?? '—');
      if (a.daemon.port) row('Daemon', `pid ${a.daemon.pid}, port ${a.daemon.port}, since ${new Date(a.daemon.startedAt).toLocaleString()}, data in ${a.daemon.home}`);
      else row('Daemon', dim('not running (start: agentmgr ui)'));
      row('Node.js', `${a.daemon.node} on ${a.daemon.platform}`);
      if (opts.check) {
        const r = await latestRelease();
        row('Latest', r.newer ? yellow(`${r.latest} is available: npm install -g ${a.package}@latest`) : `${r.latest} (up to date)`);
      }
      // Restarts and updates, newest first (history.js); read from the file when no daemon runs.
      const hist = (await isRunning()) ? await api('GET', '/history').catch(() => null) : null;
      const shown = (hist ?? (await import('./history.js')).historyView()).slice(0, opts.history ? 50 : 8);
      if (shown.length) {
        console.log(`\n${dim('History')}`);
        for (const e of shown) console.log(`${dim(new Date(e.at).toLocaleString().padEnd(24))} ${e.ok === false ? yellow(e.text) : e.text}`);
      }
    });

  program
    .command('cleanup')
    .description('Close agents idle for a while and delete ones closed long after that (see what it would do, run it, or pick the strategy)')
    .option('--run', 'close and delete what is due now')
    .option('--close-only', 'with --run: only close sessions, delete nothing')
    .option('--strategy <s>', 'close-delete (both automatically), close (close automatically, delete by hand), manual, or off')
    .option('--close-after <days>', 'close sessions idle this many days')
    .option('--delete-after <days>', 'delete agents closed this many days')
    .option('--max-open <n>', 'keep at most this many agents open; the ones idle longest are closed above it ("off": no limit)')
    .option('--idle-hours <h>', 'close open sessions idle this many hours; they resume when opened ("off": never)')
    .action(async (opts) => {
      await daemon();
      const patch = {
        ...(opts.maxOpen ? { maxRunning: /^(off|none|0)$/i.test(opts.maxOpen) ? null : Number(opts.maxOpen) } : {}),
        ...(opts.idleHours ? { idleHours: /^(off|none|0)$/i.test(opts.idleHours) ? null : Number(opts.idleHours) } : {}),
        ...(opts.strategy ? { strategy: opts.strategy } : {}),
        ...(opts.closeAfter ? { closeAfterDays: Number(opts.closeAfter) } : {}),
        ...(opts.deleteAfter ? { deleteAfterDays: Number(opts.deleteAfter) } : {}),
      };
      if (Object.keys(patch).length) await api('PUT', '/cleanup', patch);
      if (opts.run) {
        const r = await api('POST', '/cleanup/run', { delete: !opts.closeOnly });
        for (const x of r.closed) console.log(`${yellow('■')} closed ${x.name} (idle ${x.idleDays} days)`);
        for (const x of r.deleted) console.log(`${red('×')} deleted ${x.name} (closed ${x.closedDays} days)`);
        for (const x of r.failed) console.log(`${red('!')} ${x.name}: ${x.reason}`);
        if (!r.closed.length && !r.deleted.length) console.log(dim('Nothing to clean up.'));
        return;
      }
      const c = await api('GET', '/cleanup');
      const what = { 'close-delete': 'closes and deletes automatically', close: 'closes automatically; delete with --run', manual: 'nothing automatic; use --run', off: 'off' }[c.strategy];
      console.log(`${bold('Clean up')}: ${c.strategy} (${what}) · close after ${c.closeAfterDays} days idle · delete ${c.deleteAfterDays} days after closing`);
      console.log(`${bold('Open agents')}: ${c.running} open · ${c.maxRunning ? `at most ${c.maxRunning} (the ones idle longest close above it)` : 'no limit (set one: --max-open <n>)'}${c.idleHours ? ` · close after ${c.idleHours} h idle` : ''}`);
      if (c.lastCap) console.log(dim(`  last closed for the limit ${new Date(c.lastCap.at).toLocaleString()}: ${c.lastCap.closed.map((x) => x.name).join(', ')}`));
      const rows = [
        ...c.close.map((x) => [yellow('close'), x.name, `idle ${x.idleDays}d`, '']),
        ...c.delete.map((x) => [red('delete'), x.name, `closed ${x.closedDays}d`, '']),
        ...c.kept.map((x) => [dim('keep'), x.name, x.closedDays != null ? `closed ${x.closedDays}d` : `idle ${x.idleDays}d`, x.reason]),
      ];
      if (rows.length) table(rows, ['DUE', 'AGENT', 'AGE', 'KEPT BECAUSE']);
      else console.log(dim('Nothing is due.'));
      if (c.lastRun) console.log(dim(`\nLast run ${new Date(c.lastRun.at).toLocaleString()} (${c.lastRun.by}): closed ${c.lastRun.closed.length}, deleted ${c.lastRun.deleted.length}`));
    });

  const asCmd = program.command('assistant').description('An always-on session that finds new work (Jira, GitHub, Slack) and starts agents for it');
  const showAssistant = (a) => {
    const state = !a.agentId ? dim('not set up (agentmgr assistant start)') : a.on ? green(a.busy ? 'on, checking now' : 'on') : yellow('paused');
    console.log(`${bold('Assistant')}: ${state}${a.agentId ? dim(`  agent ${a.agentId}`) : ''}`);
    console.log(`checks every ${a.everyMin} min · watches ${a.sources.join(', ') || 'nothing'} · at most ${a.maxPerDay} new agents a day, ${a.maxRunning} running${a.pickIssues ? ' · new issues proposed for you to pick (agentmgr issues)' : ''}`);
    if (a.lastCheckAt) console.log(dim(`last check ${new Date(a.lastCheckAt).toLocaleString()}${a.nextAt ? ` · next ${new Date(a.nextAt).toLocaleTimeString()}` : ''} · started ${a.startedToday} today, ${a.startedTotal} in all`));
    for (const x of a.started.slice(0, 10)) console.log(`  ${green('+')} ${bold(x.name)} ${dim(x.id)}  ${truncate(x.intent, 70)}`);
  };
  asCmd
    .command('status', { isDefault: true })
    .description('Show whether it is on, its settings, and the agents it started')
    .option('--activity', 'also print its activity log')
    .action(async (opts) => {
      await daemon();
      const a = await api('GET', '/assistant');
      showAssistant(a);
      if (opts.activity) console.log(`\n${a.activity || dim('No activity yet.')}`);
    });
  asCmd
    .command('start')
    .description('Set it up (first time) or turn it back on')
    .action(async () => {
      await daemon();
      showAssistant(await api('POST', '/assistant/start'));
    });
  asCmd
    .command('pause')
    .description('Stop checking and close its session (start resumes it with its memory)')
    .action(async () => {
      await daemon();
      showAssistant(await api('POST', '/assistant/pause'));
    });
  asCmd
    .command('check')
    .description('Check for new work now')
    .action(async () => {
      await daemon();
      await api('POST', '/assistant/check');
      console.log(`${green('✓')} asked the assistant to check now`);
    });
  asCmd
    .command('set')
    .description('Change its settings (they apply from its next launch; pause and start to apply now)')
    .option('--every <minutes>', 'check this often')
    .option('--sources <list>', 'comma-separated: jira,comments,reviews,ci,slack')
    .option('--max-per-day <n>', 'new agents a day, at most')
    .option('--max-running <n>', 'of its agents running at once, at most')
    .option('--permission-mode <mode>', 'its own permission mode (default auto, so it can run agentmgr and gh without asking)')
    .option('--notes <text>', 'standing notes, e.g. which Jira project goes to which repo')
    .option('--pick-issues <on|off>', 'on: propose new Jira and Linear issues for you to tick, instead of starting agents for them')
    .action(async (opts) => {
      await daemon();
      const patch = {
        ...(opts.every ? { everyMin: Number(opts.every) } : {}),
        ...(opts.sources ? { sources: opts.sources.split(',').map((x) => x.trim()).filter(Boolean) } : {}),
        ...(opts.maxPerDay ? { maxPerDay: Number(opts.maxPerDay) } : {}),
        ...(opts.maxRunning ? { maxRunning: Number(opts.maxRunning) } : {}),
        ...(opts.permissionMode ? { permissionMode: opts.permissionMode } : {}),
        ...(opts.notes !== undefined ? { notes: opts.notes } : {}),
        ...(opts.pickIssues !== undefined ? { pickIssues: /^(on|yes|true|1)$/i.test(opts.pickIssues) } : {}),
      };
      showAssistant(await api('PUT', '/assistant', patch));
    });

  program
    .command('doctor')
    .description('Check what AI Agent Manager needs on this machine (Node.js, Claude Code, git, gh, the daemon) and how to fix it')
    .option('--profile [seconds]', 'when it is slow: record where the daemon spends its time for a few seconds (default 15), and list the stalls lately')
    .action(async (opts) => {
      if (opts.profile !== undefined) {
        const seconds = opts.profile === true ? 15 : Number(opts.profile);
        const d = await api('GET', '/diagnostics');
        const s = d.stalls.lastHour;
        console.log(`Daemon ${d.pid}: up ${Math.round(d.uptimeSec / 60)} min, ${d.memoryMb} MB.`);
        console.log(s.count ? `Blocked ${s.count} time${s.count === 1 ? '' : 's'} in the last hour, ${(s.totalMs / 1000).toFixed(1)} s in all, the longest ${(s.worstMs / 1000).toFixed(1)} s:` : 'Not blocked for a second or more in the last hour.');
        for (const x of d.stalls.recent.slice(0, 8)) console.log(`  ${new Date(x.at).toLocaleTimeString()}  ${(x.ms / 1000).toFixed(1)} s${x.last ? dim(`  last asked: ${x.last}`) : ''}`);
        console.log(`\nRecording ${seconds} s of where the time goes${dim(' (use the app as when it is slow, e.g. open Settings)')}…`);
        const p = await api('POST', '/diagnostics/profile', { seconds });
        console.log(`Busy ${p.busyPct}% of those ${p.seconds} s. Most of the time in:`);
        for (const r of p.top.slice(0, 12)) console.log(`  ${String(r.pct).padStart(5)}%  ${String(r.ms).padStart(6)} ms  ${r.fn}${r.where ? dim(`  ${r.where}`) : ''}`);
        console.log(dim(`\nSaved: ${p.file} (opens in Chrome DevTools → Performance, or send it for a closer look)`));
        return;
      }
      const { doctor } = await import('./doctor.js');
      const checks = await doctor();
      const mark = { ok: green('✓'), warn: yellow('!'), fail: red('✗'), info: dim('·') };
      const width = Math.max(...checks.map((c) => c.name.length));
      for (const c of checks) {
        console.log(`${mark[c.status]} ${c.name.padEnd(width)}  ${c.status === 'fail' ? red(c.detail) : c.detail}`);
        if (c.fix) console.log(`  ${' '.repeat(width)}  ${dim('→')} ${c.fix}`);
      }
      const failed = checks.filter((c) => c.status === 'fail').length;
      console.log(failed ? red(`\n${failed} problem${failed === 1 ? '' : 's'} to fix`) : green('\nReady: start with `agentmgr ui`'));
      if (failed) process.exitCode = 1;
    });

  const remoteCmd = program.command('remote').description('Open AI Agent Manager from a phone or another computer on the same network');
  const printRemote = async (st, { qr = true } = {}) => {
    if (!st.enabled || !st.running) return console.log(`remote access ${dim('off')}  (turn on: agentmgr remote on)`);
    console.log(`remote access ${green('on')}  HTTPS port ${st.port}`);
    const phone = st.urls.filter((u) => !u.vpn);
    if (!phone.length) console.log(yellow("  No network address a phone can reach. Join Wi-Fi or your phone's Personal Hotspot."));
    for (const u of phone) {
      console.log(`\n  ${bold(u.url)}  ${dim(`(${u.iface})`)}`);
      if (qr) {
        const { qrTerminal } = await import('./remote.js');
        console.log((await qrTerminal(u.loginUrl)).replace(/^/gm, '  '));
        console.log(dim('  Scan with the phone camera to open and sign in.'));
      }
    }
    for (const u of st.urls.filter((x) => x.vpn)) console.log(dim(`  VPN only: ${u.url}`));
    console.log(dim(`\n  Certificate SHA-256: ${st.fingerprint}`));
    console.log(dim('  First visit: accept the certificate warning (self-signed). Same Wi-Fi or Personal Hotspot only.'));
    if (st.devices.length) {
      console.log(`\n  Signed-in devices:`);
      for (const d of st.devices) console.log(`    ${d.id}  ${d.ip ?? ''}  last seen ${d.lastSeen}  ${dim(d.ua.slice(0, 60))}`);
    }
  };
  remoteCmd
    .command('on')
    .alias('enable')
    .description('Turn on HTTPS access from the local network and show the sign-in QR code')
    .option('-p, --port <port>', 'HTTPS port', '4718')
    .action(async (opts) => {
      await daemon();
      await printRemote(await api('POST', '/remote/enable', { port: Number(opts.port) }));
    });
  remoteCmd
    .command('off')
    .alias('disable')
    .description('Turn remote access off (devices stay signed in for next time)')
    .action(async () => {
      await daemon();
      await printRemote(await api('POST', '/remote/disable'));
    });
  remoteCmd
    .command('status')
    .description('Show addresses, the sign-in QR code and signed-in devices')
    .option('--no-qr', 'skip the QR code')
    .action(async (opts) => {
      await daemon();
      await printRemote(await api('GET', '/remote'), opts);
    });
  remoteCmd
    .command('rotate')
    .description('New access token; signs out every device')
    .action(async () => {
      await daemon();
      await printRemote(await api('POST', '/remote/rotate'));
    });
  remoteCmd
    .command('signout')
    .description('Sign out one device (id from "agentmgr remote status")')
    .argument('<device>')
    .action(async (id) => {
      await daemon();
      await api('DELETE', `/remote/devices/${encodeURIComponent(id)}`);
      console.log(`signed out ${id}`);
    });

  // ---------------------------------------------------------- hub: agents on several machines
  const hubCmd = program.command('hub').description('One place for agents on several machines: run a hub, invite machines, see the fleet');
  hubCmd
    .command('serve')
    .description('Run a hub in the foreground (machines join it with "agentmgr join")')
    .option('-p, --port <port>', 'port (default: $PORT or 4720)')
    .option('--host <host>', 'address to listen on (default: 127.0.0.1 and this Mac\'s Tailscale IP, or 0.0.0.0 when $PORT is set)')
    .action(async (opts) => {
      const { startHub, hubStateFile, tailscaleAddress } = await import('./hub.js');
      const port = Number(opts.port || process.env.PORT || 4720);
      const host = opts.host || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
      // By default, other machines reach it over Tailscale (encrypted, tailnet only), like remote access.
      const ts = !opts.host && !process.env.PORT ? tailscaleAddress() : null;
      const hub = await startHub({ port, host, alsoHosts: ts ? [ts] : [] });
      console.log(`[hub] listening on ${hub.urls.join(' and ')}`);
      if (!ts && !opts.host && !process.env.PORT) console.log('[hub] only this machine can reach it: no Tailscale address found (or pass --host)');
      if (hub.createdToken) console.log(`[hub] sign in: ${hub.url}/#login=${hub.token}`);
      else if (!process.env.AGENTMGR_HUB_TOKEN) console.log(`[hub] sign-in token: agentmgr hub token  (kept in ${hubStateFile()})`);
      console.log('[hub] add a machine: agentmgr hub invite');
      const stop = async () => {
        await hub.close();
        process.exit(0);
      };
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    });
  hubCmd
    .command('token')
    .description("Print the sign-in token and link of the hub running on this machine")
    .option('--url <url>', 'hub address', 'http://127.0.0.1:4720')
    .action(async (opts) => {
      const token = await localHubToken();
      if (!token) throw new Error('No hub on this machine yet (start one: agentmgr hub serve)');
      console.log(token);
      console.log(dim(`sign in: ${opts.url.replace(/\/$/, '')}/#login=${token}`));
    });
  hubCmd
    .command('invite')
    .description('One-time code (10 minutes) for a machine to join the hub')
    .option('--url <url>', 'hub address (default: $AGENTMGR_HUB_URL, the hub this machine joined, or http://127.0.0.1:4720)')
    .action(async (opts) => {
      const inv = await hubApi(opts, 'POST', '/invites');
      console.log(`On the machine to add, run:\n\n  ${bold(inv.command)}\n`);
      console.log(dim(`The code works once, until ${new Date(inv.expiresAt).toLocaleTimeString()}. New machines share "view" only unless their config.json says otherwise.`));
      if (inv.warning) console.log(`\n${inv.warning}`);
    });
  hubCmd
    .command('machines')
    .alias('ls')
    .description('Machines enrolled with the hub')
    .option('--url <url>', 'hub address')
    .action(async (opts) => {
      const f = await hubApi(opts, 'GET', '/fleet');
      if (!f.runners.length) return console.log(dim('No machines yet. Add one: agentmgr hub invite'));
      table(
        f.runners.map((r) => [
          bold(r.name),
          r.online ? green('online') : dim(`offline${r.lastSeen ? ` since ${new Date(r.lastSeen).toLocaleString()}` : ''}`),
          r.version ?? '',
          String(r.agents),
          r.working ? green(String(r.working)) : '0',
          r.needs ? red(String(r.needs)) : '0',
          (r.policy?.allow ?? []).join(',') || dim('—'),
        ]),
        ['MACHINE', 'STATUS', 'VERSION', 'AGENTS', 'WORKING', 'NEEDS YOU', 'ALLOWS'],
      );
    });
  hubCmd
    .command('remove')
    .description('Remove a machine from the hub (it must join again to come back)')
    .argument('<machine>', 'machine name or id')
    .option('--url <url>', 'hub address')
    .action(async (machine, opts) => {
      await hubApi(opts, 'DELETE', `/runners/${encodeURIComponent(machine)}`);
      console.log(`${green('✓')} removed ${machine}`);
    });
  hubCmd
    .command('status')
    .description("This machine's link to a hub")
    .action(async () => {
      await daemon();
      printHubLink(await api('GET', '/hub'));
    });

  program
    .command('join')
    .description('Join a hub with an invite code from "agentmgr hub invite"')
    .argument('<url>', 'hub address, e.g. https://hub.example.com')
    .argument('<code>', 'invite code')
    .option('-n, --name <name>', 'name for this machine on the hub (default: its hostname)')
    .action(async (url, code, opts) => {
      await daemon();
      const st = await api('POST', '/hub/join', { url, code, name: opts.name });
      for (let i = 0; i < 30 && !st.connected; i++) {
        await new Promise((r) => setTimeout(r, 200));
        Object.assign(st, await api('GET', '/hub'));
      }
      printHubLink(st);
    });
  program
    .command('leave')
    .description('Leave the hub this machine joined (the hub forgets it; its key is deleted)')
    .action(async () => {
      await daemon();
      printHubLink(await api('POST', '/hub/leave'));
    });
  const fleetCmd = program.command('fleet').description('Agents on every machine in the hub: list them, answer, message, start, stop, create');
  fleetCmd
    .command('ls', { isDefault: true })
    .description('Agents on every machine in the hub, and what needs you')
    .option('--url <url>', 'hub address')
    .action(async (opts) => {
      const f = await hubApi(opts, 'GET', '/fleet');
      const machines = f.runners.map((r) => `${r.online ? green('●') : dim('○')} ${r.name}`).join('  ');
      console.log(`${bold(f.hub.name)}  ${machines || dim('no machines yet (agentmgr hub invite)')}\n`);
      if (f.agents.length) {
        table(
          f.agents.map((a) => [
            `${dim(`${a.runnerName}/`)}${a.id}`,
            a.priority <= 1 ? red(`P${a.priority}`) : dim(`P${a.priority}`),
            truncate(a.name, 28),
            !a.online ? dim('offline') : a.attention ? red('needs input') : statusLabel({ status: a.status, runtime: { busy: a.working, planning: a.planning } }),
            truncate(a.project ?? '', 12),
            a.prs.slice(-3).map((p) => `#${p.number ?? '?'}`).join(' ') + (a.prs.length > 3 ? dim(` +${a.prs.length - 3}`) : ''),
            truncate(a.intent, 50),
          ]),
          ['AGENT', 'P', 'NAME', 'STATUS', 'PROJECT', 'PRS', 'INTENT'],
        );
      }
      if (f.inbox.length) {
        console.log(`\n${bold('Needs you')}`);
        const label = { prompt: red('needs input'), question: cyan('question'), stuck: yellow('stuck?'), conflict: yellow('overlap') };
        for (const it of f.inbox) {
          console.log(`  ${label[it.kind]}  ${dim(`${it.runnerName}/`)}${bold(it.agentName)}  ${truncate(it.title, 80)}${it.question?.id ? dim(`  [${it.question.id}]`) : ''}`);
        }
        console.log(dim('\n  Answer with: agentmgr fleet answer <machine>/<agent> <question-id> "…"  (where the machine allows "inbox")'));
      }
      const open = f.backlog?.items.filter((x) => !['done', 'cancelled'].includes(x.status)) ?? [];
      if (open.length) {
        const n = (st) => open.filter((x) => x.status === st && !x.stalled).length;
        const stalled = open.filter((x) => x.stalled).length;
        console.log(`\n${bold('Backlog')}  ${[n('queued') && `${n('queued')} queued`, n('active') && `${n('active')} active`, n('review') && cyan(`${n('review')} to review`), n('blocked') && red(`${n('blocked')} blocked`), stalled && red(`${stalled} stalled`)].filter(Boolean).join(' · ')}  ${dim('(agentmgr fleet backlog)')}`);
      }
    });
  const fleetAct = async (opts, ref, action, args, done) => {
    const f = await hubApi(opts, 'GET', '/fleet');
    const { runner, agent } = resolveFleetAgent(f, ref);
    await hubApi(opts, 'POST', `/runners/${runner.id}/actions`, { action, args: { agent: agent.id, ...args } });
    console.log(`${green('✓')} ${done(agent, runner)}`);
  };
  fleetCmd
    .command('tell')
    .description("Type a message into an agent's session on another machine (needs \"control\")")
    .argument('<agent>', 'machine/agent (or a unique agent id or name)')
    .argument('<text...>')
    .option('--url <url>', 'hub address')
    .action((ref, text, opts) => fleetAct(opts, ref, 'tell', { text: text.join(' ') }, (a, r) => `queued for ${r.name}/${a.name}; typed in when it is idle`));
  fleetCmd
    .command('answer')
    .description('Answer a question from the fleet inbox (needs "inbox")')
    .argument('<agent>', 'machine/agent')
    .argument('<question>', 'question id (agentmgr fleet shows it)')
    .argument('<text...>')
    .option('--url <url>', 'hub address')
    .action((ref, q, text, opts) => fleetAct(opts, ref, 'answer', { question: q, text: text.join(' ') }, (a, r) => `answer queued for ${r.name}/${a.name}`));
  for (const action of ['start', 'stop']) {
    fleetCmd
      .command(action)
      .description(`${action === 'start' ? 'Start (resume)' : 'Stop'} an agent on another machine (needs "control")`)
      .argument('<agent>', 'machine/agent')
      .option('--url <url>', 'hub address')
      .action((ref, opts) => fleetAct(opts, ref, action, {}, (a, r) => `${action === 'start' ? 'starting' : 'stopping'} ${r.name}/${a.name}`));
  }
  fleetCmd
    .command('move')
    .description('Move an agent to another machine and continue it there: same conversation, branch and uncommitted work (both machines need "move")')
    .argument('<agent>', 'machine/agent (or a unique agent id or name)')
    .requiredOption('--to <machine>', 'the machine to move it to')
    .option('--url <url>', 'hub address')
    .action(async (ref, opts) => {
      const f = await hubApi(opts, 'GET', '/fleet');
      const { runner, agent } = resolveFleetAgent(f, ref);
      console.log(dim(`moving ${runner.name}/${agent.name} to ${opts.to}…`));
      const out = await hubApi(opts, 'POST', `/runners/${runner.id}/agents/${agent.id}/move`, { to: opts.to });
      console.log(`${green('✓')} ${agent.name} now runs on ${out.to.machine} as ${out.to.agent}${out.agent?.status ? ` (${out.agent.status})` : ''}`);
    });
  fleetCmd
    .command('new')
    .description('Start a new agent on another machine, in one of its projects (needs "create")')
    .argument('<machine>')
    .argument('<project>', 'project shortcut on that machine')
    .argument('<intent...>')
    .addOption(new Option('--priority <p>', 'P0-P3').default('P2'))
    .option('--url <url>', 'hub address')
    .action(async (machine, project, intent, opts) => {
      const f = await hubApi(opts, 'GET', '/fleet');
      const runner = f.runners.find((r) => r.name === machine || r.id === machine);
      if (!runner) throw new Error(`No machine "${machine}" (agentmgr hub machines)`);
      const out = await hubApi(opts, 'POST', `/runners/${runner.id}/actions`, {
        action: 'create',
        args: { project: project.replace(/^@/, ''), intent: intent.join(' '), priority: Number(String(opts.priority).replace(/^p/i, '')) },
      });
      console.log(`${green('✓')} started on ${runner.name}: ${out.agents.map((a) => `${a.name} (${a.id})`).join(', ')}`);
    });

  const queueCmd = fleetCmd.command('backlog').description('The hub\'s shared backlog: work that starts on whichever machine has room');
  queueCmd
    .command('ls', { isDefault: true })
    .description('Items in the shared backlog, and where each runs')
    .option('-a, --all', 'include done and cancelled items')
    .option('--url <url>', 'hub address')
    .action(async (opts) => {
      const { backlog: bl } = await hubApi(opts, 'GET', '/fleet');
      const items = bl.items.filter((x) => opts.all || !['done', 'cancelled'].includes(x.status));
      console.log(`${bold('Shared backlog')}  ${bl.autoRun ? green('auto-start on') : yellow('auto-start off')}  ${dim(`projects: ${bl.projects.map((p) => p.name).join(', ') || 'none (a machine must allow "create")'}`)}\n`);
      if (!items.length) return console.log(dim('  Nothing queued. Add work: agentmgr fleet backlog add <project> "…"'));
      const status = (it) => (it.stalled ? red(`stalled on ${it.runnerName}`) : it.status === 'review' ? cyan('review') : it.status === 'blocked' ? red('blocked') : it.status === 'active' ? green('active') : dim(it.status));
      table(
        items.map((it) => [
          it.id,
          it.priority <= 1 ? red(`P${it.priority}`) : dim(`P${it.priority}`),
          status(it),
          truncate(it.projectName, 14),
          it.agentId ? `${dim(`${it.runnerName}/`)}${it.agentId}` : dim(truncate(it.waiting ?? it.labels.join(','), 30)),
          truncate(it.title, 60),
        ]),
        ['ITEM', 'P', 'STATUS', 'PROJECT', 'WHERE', 'TITLE'],
      );
    });
  queueCmd
    .command('add')
    .description('Queue work; each title becomes one agent on a machine with room')
    .argument('<project>', 'project name or shortcut (any machine)')
    .argument('<titles...>', 'one or more items (quote each)')
    .option('-l, --label <label...>', 'labels the machine must have (os:mac, machine:mini, or its own hub.labels)')
    .addOption(new Option('--priority <p>', 'P0-P3').default('P2'))
    .addOption(new Option('--mode <mode>', 'permission mode').choices(['default', 'acceptEdits', 'plan']))
    .option('--url <url>', 'hub address')
    .action(async (project, titles, opts) => {
      const added = await hubApi(opts, 'POST', '/backlog', { items: titles, project, labels: opts.label ?? [], priority: opts.priority, permissionMode: opts.mode });
      console.log(`${green('✓')} queued ${added.map((x) => `${x.id} ${truncate(x.title, 40)}`).join(', ')} in ${added[0].projectName}`);
    });
  const OPS = { start: 'started', accept: 'accepted', cancel: 'cancelled (its agent is left as it is)', requeue: 'back in the queue' };
  for (const [op, done] of Object.entries(OPS)) {
    queueCmd
      .command(op)
      .description({ start: 'Start an item now, past the limits', accept: 'Accept the work: the item is done', cancel: 'Cancel an item', requeue: 'Put a stalled or blocked item back in the queue (its old machine is skipped)' }[op])
      .argument('<item>')
      .option('--url <url>', 'hub address')
      .action(async (id, opts) => {
        await hubApi(opts, 'POST', `/backlog/${encodeURIComponent(id)}/${op}`, {});
        console.log(`${green('✓')} ${id} ${done}`);
      });
  }
  queueCmd
    .command('reopen')
    .description('Send an item back to its agent with a note (needs "control" on its machine)')
    .argument('<item>')
    .argument('[note...]')
    .option('--url <url>', 'hub address')
    .action(async (id, note, opts) => {
      await hubApi(opts, 'POST', `/backlog/${encodeURIComponent(id)}/reopen`, { note: note.join(' ') });
      console.log(`${green('✓')} ${id} sent back to its agent`);
    });
  queueCmd
    .command('rm')
    .description('Remove an item')
    .argument('<item>')
    .option('--url <url>', 'hub address')
    .action(async (id, opts) => {
      await hubApi(opts, 'DELETE', `/backlog/${encodeURIComponent(id)}`);
      console.log(`${green('✓')} removed ${id}`);
    });
  queueCmd
    .command('pause')
    .description('Stop starting queued items automatically')
    .option('--url <url>', 'hub address')
    .action(async (opts) => (await hubApi(opts, 'POST', '/backlog/settings', { autoRun: false }), console.log(`${green('✓')} auto-start off`)));
  queueCmd
    .command('resume')
    .description('Start queued items automatically again')
    .option('--url <url>', 'hub address')
    .action(async (opts) => (await hubApi(opts, 'POST', '/backlog/settings', { autoRun: true }), console.log(`${green('✓')} auto-start on`)));

  const service = program.command('service').description('Start the daemon at login so agents come back after a reboot');
  service
    .command('install')
    .description('Register the daemon with launchd (macOS) or systemd --user (Linux) and start it')
    .action(async () => {
      const svc = await import('./service.js');
      const h = await health();
      if (h) {
        // Hand over to the service-managed daemon; running agents are resumed by it.
        if (!h.closing) await api('POST', '/shutdown', { why: 'service' });
        await waitOrEnd(h.pid, { onWait: (s) => closingNote(s).then((m) => console.log(dim(m))), onEnd: () => console.log(yellow(`The daemon (pid ${h.pid}) has been shutting down for 2 minutes and is stuck; stopping it (its agents were saved and resume)`)) });
      }
      const res = await svc.install();
      for (let i = 0; i < 100 && !(await isRunning()); i++) await new Promise((r) => setTimeout(r, 200));
      console.log(`${green('✓')} installed ${res.manager} service: ${res.file}`);
      console.log((await isRunning()) ? `  daemon is up at ${BASE}` : yellow('  daemon did not come up yet; check the log'));
      if (res.note) console.log(`  ${res.note}`);
    });
  service
    .command('uninstall')
    .description('Remove the login service (stops the daemon; agents resume next time it starts)')
    .action(async () => {
      const res = await (await import('./service.js')).uninstall();
      console.log(`removed ${res.file}`);
    });
  service
    .command('status')
    .description('Show whether the login service is installed and running')
    .action(async () => {
      const st = await (await import('./service.js')).status();
      console.log(`service ${st.installed ? green('installed') : dim('not installed')}${st.installed ? `, ${st.loaded ? green('loaded') : yellow('not loaded')}` : ''}  ${dim(st.file ?? '')}`);
      console.log(`daemon  ${(await isRunning()) ? green(`running at ${BASE}`) : dim('not running')}`);
    });

  program
    .command('ls')
    .alias('list')
    .description('List agents, grouped by project (optionally just one project by shortcut or name)')
    .argument('[project]', 'project shortcut or name, e.g. cc')
    .option('--json', 'machine-readable output')
    .action(async (project, opts) => {
      await daemon();
      let agents = await api('GET', '/agents');
      if (project) {
        const p = project.replace(/^@/, '').toLowerCase();
        agents = agents.filter((a) => a.projectInfo?.shortcut === p || a.projectInfo?.name?.toLowerCase() === p);
      }
      if (opts.json) return console.log(JSON.stringify(agents, null, 2));
      if (!agents.length) return console.log('No agents yet. Try: agentmgr add "fix the flaky login test" -d .');
      const proj = (a) => (a.projectInfo?.shortcut ? `${a.projectInfo.name} [${a.projectInfo.shortcut}]` : (a.projectInfo?.name ?? 'Other'));
      const order = (p) => (p === 'General' ? 1 : p === 'Other' ? 2 : 0);
      agents.sort(
        (a, b) =>
          order(proj(a)) - order(proj(b)) ||
          proj(a).localeCompare(proj(b)) ||
          a.priority - b.priority ||
          a.createdAt.localeCompare(b.createdAt),
      );
      const groups = new Set(agents.map(proj));
      console.log(dim(`${groups.size} project${groups.size === 1 ? '' : 's'}, ${agents.length} agents, ${agents.filter((a) => a.runtime.running).length} running`));
      table(
        agents.map((a, i) => [
          i === 0 || proj(agents[i - 1]) !== proj(a) ? bold(truncate(proj(a), 30)) : '',
          a.priority === 0 ? red(bold('P0')) : a.priority === 1 ? red('P1') : a.priority === 3 ? dim('P3') : 'P2',
          a.id,
          truncate(a.kind === 'general' ? `${a.name} (general)` : a.startedBy ? `${a.name} (assistant)` : a.name, 28),
          statusLabel(a),
          a.git?.branch ?? '',
          String(a.prs.length || ''),
          String(a.bugs.length || ''),
          fmtTokens(a.usage?.io ?? (a.usage ? a.usage.input + a.usage.output : 0)),
          a.sessionId.slice(0, 8),
          truncate(a.workdir ?? '', 50),
        ]),
        ['PROJECT', 'PRIO', 'ID', 'NAME', 'STATUS', 'BRANCH', 'PRS', 'BUGS', 'I/O TOK', 'SESSION', 'FOLDER'],
      );
    });

  program
    .command('show')
    .description('Show everything tracked for an agent')
    .argument('<agent>', 'agent id, id prefix or name')
    .option('--json', 'machine-readable output')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (opts.json) return console.log(JSON.stringify(a, null, 2));
      printAgent(a);
    });

  program
    .command('attach')
    .description('Open the agent terminal here (resumes it if closed). Ctrl-] detaches.')
    .argument('<agent>')
    .option('--no-resume', 'do not resume a closed agent')
    .action(async (ref, opts) => {
      await daemon();
      await attach(ref, opts);
    });

  program
    .command('start')
    .alias('resume')
    .description('Bring a closed agent back, resuming its session')
    .argument('<agent>')
    .option('--fresh', 'start a new session (the old session IDs are kept)')
    .option('-s, --session <id>', 'resume a specific earlier session of this agent')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      const res = await api('POST', `/agents/${a.id}/start`, { fresh: opts.fresh, sessionId: opts.session });
      console.log(`${green('▶')} ${res.name} running session ${cyan(res.sessionId)}`);
    });

  program
    .command('stop')
    .alias('close')
    .description('Close agent sessions (session IDs are kept for resuming)')
    .argument('[agents...]')
    .option('--all', 'stop every running agent')
    .action(async (refs, opts) => {
      await daemon();
      const targets = opts.all ? (await api('GET', '/agents')).filter((a) => a.runtime.running) : await Promise.all(refs.map(resolveAgent));
      if (!targets.length) throw new Error('Nothing to stop');
      for (const a of targets) {
        await api('POST', `/agents/${a.id}/stop`);
        console.log(`${yellow('■')} ${a.name} closed; resume with: agentmgr start ${a.id}`);
      }
    });

  program
    .command('remind')
    .description('Snooze a follow-up reminder: later (a few hours) or dismiss (until the agent is used again)')
    .argument('<agent>')
    .argument('<action>', 'later or dismiss')
    .action(async (ref, action) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/reminder`, { action });
      console.log(`${green('✓')} ${action === 'later' ? 'reminding you later about' : 'no reminder until it is used again for'} ${a.name}`);
    });

  program
    .command('publish')
    .description("Put all of an agent's documents in Google Drive: one folder, one Google Doc each (again: replaced with the latest)")
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      await api('POST', `/agents/${a.id}/drive`);
      process.stdout.write(dim('Publishing to Google Drive (through your Claude account)…'));
      let d;
      for (let i = 0; i < 300; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        d = (await api('GET', `/agents/${a.id}`)).drive;
        if (!d?.pending) break;
        process.stdout.write(dim('.'));
      }
      console.log('');
      if (d?.pending) return console.log(dim('Still publishing; "agentmgr show" has the link when it is done.'));
      if (!d?.folderUrl) throw new Error(d?.error ?? 'Publishing failed');
      console.log(`${green('✓')} ${Object.keys(d.files ?? {}).length} document(s) in ${cyan(d.folderUrl)}`);
      for (const f of Object.values(d.files ?? {})) console.log(`  ${f.title}  ${dim(f.url)}`);
      if (d.error) console.log(dim(`Note: ${d.error}`));
    });

  program
    .command('rm')
    .description('Forget agents (optionally deleting worktrees agentmgr created)')
    .argument('<agents...>')
    .option('--delete-workspace', 'also remove the worktree / folder agentmgr created')
    .action(async (refs, opts) => {
      await daemon();
      for (const ref of refs) {
        const a = await resolveAgent(ref);
        const res = await api('DELETE', `/agents/${a.id}${opts.deleteWorkspace ? '?deleteWorkspace=1' : ''}`);
        console.log(`${red('×')} removed ${a.name}`);
        for (const w of res.warnings) console.log(`  ${yellow(w)}`);
      }
    });

  program
    .command('sessions')
    .description('List all session IDs an agent has used')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      table(
        a.sessions.map((s) => [
          s.id === a.sessionId ? green(`${s.id} *`) : s.id,
          truncate(s.title ?? '', 40),
          fmtTokens(s.usage ? (s.usage.io ?? s.usage.input + s.usage.output) : 0),
          s.cost?.usd != null ? `$${s.cost.usd.toFixed(2)}` : '',
          s.lastActivity ?? '',
        ]),
        ['SESSION', 'TITLE', 'I/O TOK', 'COST', 'LAST ACTIVITY'],
      );
      console.log(dim(`\nOutside agentmgr: cd ${a.workdir} && claude --resume <session>`));
    });

  program
    .command('link')
    .description('Associate a PR or bug with an agent')
    .argument('<agent>')
    .option('--pr <url>', 'pull request URL')
    .option('--bug <ref>', 'bug key or URL (e.g. ABC-12345)')
    .option('--title <title>')
    .action(async (ref, opts) => {
      if (!opts.pr && !opts.bug) throw new Error('Give --pr or --bug');
      await daemon();
      const a = await resolveAgent(ref);
      if (opts.pr) await api('POST', `/agents/${a.id}/links`, { type: 'pr', value: opts.pr, title: opts.title });
      if (opts.bug) await api('POST', `/agents/${a.id}/links`, { type: 'bug', value: opts.bug, title: opts.title });
      console.log(`linked to ${a.name}`);
    });

  program
    .command('unlink')
    .description('Remove a PR or bug association')
    .argument('<agent>')
    .option('--pr <url>')
    .option('--bug <key>')
    .action(async (ref, opts) => {
      await daemon();
      const a = await resolveAgent(ref);
      if (opts.pr) await api('DELETE', `/agents/${a.id}/links?type=pr&key=${encodeURIComponent(opts.pr)}`);
      if (opts.bug) await api('DELETE', `/agents/${a.id}/links?type=bug&key=${encodeURIComponent(opts.bug)}`);
      console.log(`unlinked from ${a.name}`);
    });

  program
    .command('refresh')
    .description('Re-scan git, PRs and transcripts for an agent now')
    .argument('<agent>')
    .action(async (ref) => {
      await daemon();
      const a = await resolveAgent(ref);
      printAgent(await api('POST', `/agents/${a.id}/refresh`));
    });

  program
    .command('flush')
    .description('Save session IDs, terminal scrollback, usage and state to disk now (also runs every 30s)')
    .action(async () => {
      await daemon();
      const r = await api('POST', '/flush');
      console.log(`${green('✓')} saved ${r.agents} agents (${r.running} running), scrollback for ${r.scrollback}, at ${r.at}`);
    });

  // The daemon's own terminals (agent shells, Open Terminal, the agents themselves) close when it
  // stops, and the hangup would end a restart typed there halfway: daemon stopped, never started.
  // So a restart from one ignores the hangup and its closed output, and finishes without it.
  const outliveTerminal = () => {
    if (!process.env.AGENTMGR_TERMINAL) return;
    console.log(dim('This terminal belongs to the daemon and closes while it restarts; the restart carries on. Reopen the terminal afterwards.'));
    process.on('SIGHUP', () => {});
    for (const out of [process.stdout, process.stderr]) out.on('error', () => {});
  };

  program
    .command('restart')
    .description('Flush, stop the daemon, and start it again; running agents resume their sessions')
    .action(async () => {
      outliveTerminal();
      const svc = await import('./service.js');
      const before = await health();
      if (before && !before.closing) {
        try {
          const r = await api('POST', '/flush');
          console.log(dim(`saved ${r.agents} agents, scrollback for ${r.scrollback}`));
        } catch (err) {
          // A daemon from an older version has no /flush; its shutdown still saves the agents.
          if (!/HTTP 404/.test(err.message)) throw err;
          console.log(dim('running daemon is an older version (no flush); restarting it to upgrade'));
        }
        await api('POST', '/shutdown', { why: 'restart', by: process.env.AGENTMGR_RESTART_BY || 'terminal' });
      }
      // Wait for the old process itself to exit: it answers until every agent is closed.
      // One stuck at it for 2 minutes is stopped: its agents were saved above, and resume.
      if (before?.pid) {
        const h = before;
        const gone = await waitOrEnd(before.pid, { onWait: (s) => closingNote(s).then((m) => console.log(dim(m))), onEnd: () => console.log(yellow(`The daemon (pid ${h.pid}) has been shutting down for 2 minutes and is stuck; stopping it (its agents were saved and resume)`)) });
        if (!gone) throw new Error(`The daemon (pid ${before.pid}) is still shutting down and could not be stopped; check the log`);
      }
      const st = await svc.status();
      // The login service starts its own daemon: for another home or port, this one is started here.
      const viaService = st.loaded && st.ours;
      if (viaService) await svc.kickstart();
      else await ensureDaemon({ quiet: true });
      const back = async () => {
        const h = await health();
        return Boolean(h && !h.closing && h.pid !== before?.pid);
      };
      for (let i = 0; i < 150 && !(await back()); i++) await new Promise((res) => setTimeout(res, 200));
      if (!(await back())) throw new Error('Daemon did not come back; check the log');
      const agents = await api('GET', '/agents');
      console.log(`${green('✓')} restarted${viaService ? ' (login service)' : ''}; ${agents.filter((a) => a.desired === 'running').length} agents set to resume`);
    });

  program
    .command('update')
    .description('Install the newest release and restart onto it (agents resume); a git checkout moves to the newest release tag')
    .option('--check', 'only say whether a newer release exists')
    .option('--no-restart', 'install only: agents keep running on this version until you restart (agentmgr restart)')
    .option('--auto-check <on|off>', 'whether the daemon checks for a new release twice a day (shown in the app)')
    .option('--auto <on|off>', 'update by itself: install a new release when found and restart onto it once every agent is waiting or stopped')
    .action(async (opts) => {
      const up = await import('./update.js');
      if (opts.auto) {
        const on = /^(on|true|yes|1)$/i.test(opts.auto);
        if ((await health())?.pid) await api('PUT', '/update', { auto: on });
        else (await import('./config.js')).saveConfig({ updates: { auto: on, ...(on ? { check: true } : {}) } });
        return console.log(`Updating by itself ${on ? green('on') : dim('off')}${on ? dim(': restarts only when every agent is waiting or stopped') : ''}`);
      }
      if (opts.autoCheck) {
        const on = /^(on|true|yes|1)$/i.test(opts.autoCheck);
        if ((await health())?.pid) await api('PUT', '/update', { check: on });
        else (await import('./config.js')).saveConfig({ updates: { check: on } });
        return console.log(`Update checks ${on ? green('on') : dim('off')}`);
      }
      const info = await up.checkUpdate();
      if (!info.newer) return console.log(`${green('✓')} ${info.current} is the newest release`);
      if (info.blocker) throw new Error(`${info.latest} is available, but: ${info.blocker}`);
      if (opts.check) return console.log(`${yellow(info.latest)} is available (you have ${info.current}); install it: agentmgr update`);
      // Install only, with the daemon running: the daemon installs it, so the app knows a restart is waiting.
      if (opts.restart === false && (await health())?.pid) {
        const r = await api('POST', '/update', { restart: false, by: 'terminal' });
        if (r.upToDate) return console.log(`${green('✓')} ${r.current} is the newest release`);
        console.log(dim(`Installing ${r.to}; agents keep running on ${r.from}`));
        for (;;) {
          await new Promise((res) => setTimeout(res, 2000));
          const st = await api('GET', '/update');
          const p = st.progress;
          if (p?.step === 'failed') throw new Error(`${p.error}${p.manual ? `\nBy hand: ${p.manual}` : ''}`);
          if (p?.step === 'installed') return console.log(`${green('✓')} installed ${p.to} (agents keep running on ${p.from}). When they are at a good point: agentmgr restart`);
        }
      }
      // A line per package npm fetches, as a count that moves while a long install runs.
      let fetched = 0;
      const onLine = (line) => /^npm http /.test(line) && process.stdout.isTTY && process.stdout.write(`\r${dim(`  ${++fetched} packages fetched`)}`);
      // Recorded in the history (About, agentmgr about) as an update started with agentmgr update.
      const { record } = await import('./history.js');
      const startedAt = Date.now();
      const r = await up
        .installUpdate({ info, log: (m) => console.log(dim(m)), onLine })
        .catch((e) => {
          record({ kind: 'update', ok: false, by: 'terminal', from: info.current, to: info.latest, error: e.message.slice(0, 300) });
          throw e;
        })
        .finally(() => fetched && process.stdout.write('\n'));
      record({ kind: 'update', ok: true, by: 'terminal', from: r.from, to: r.to, ms: Date.now() - startedAt, restart: opts.restart === false ? 'later' : 'now' });
      console.log(`${green('✓')} installed ${r.to} (was ${r.from})`);
      if (!(await health())) return console.log(dim('The daemon is not running; it starts on the new version next time'));
      if (opts.restart === false) return console.log(dim(`Agents keep running on ${r.from}. When they are at a good point: agentmgr restart`));
      outliveTerminal();
      // The new version's own restart, not the copy of it loaded in this process.
      const { spawnSync } = await import('node:child_process');
      const res = spawnSync(process.execPath, [process.argv[1], 'restart'], { stdio: 'inherit', env: { ...process.env, AGENTMGR_RESTART_BY: 'update' } });
      if (res.status !== 0) process.exitCode = res.status ?? 1;
    });

  program
    .command('shutdown')
    .description('Stop the daemon (running agents are closed; sessions are kept)')
    .action(async () => {
      const h = await health();
      if (!h) return console.log('Daemon is not running');
      if (!h.closing) await api('POST', '/shutdown', { why: 'shutdown' });
      // It closes every agent before it exits; say stopped only once it has.
      const gone = await waitOrEnd(h.pid, { onWait: (s) => closingNote(s).then((m) => console.log(dim(m))), onEnd: () => console.log(yellow(`The daemon (pid ${h.pid}) has been shutting down for 2 minutes and is stuck; stopping it (its agents were saved and resume)`)) });
      console.log(gone ? 'Daemon stopped' : yellow(`The daemon (pid ${h.pid}) is still shutting down and could not be stopped; check the log`));
    });

  try {
    await program.parseAsync(argv);
  } catch (err) {
    console.error(red(`agentmgr: ${err.message}`));
    process.exitCode = 1;
  }
}
