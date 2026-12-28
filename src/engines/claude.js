// Claude Code as an agent engine: how to launch and resume it, where its sessions live,
// and how to read them. Other engines implement the same shape (see docs/engines.md).
import fs from 'node:fs';
import path from 'node:path';
import { promptChoices, questionMenu } from '../inbox.js';
import { scanActivity } from '../stuck.js';
import { recentSessionFiles, scanTranscript, sessionDigest, subagentTranscripts, transcriptPath } from '../tracker.js';
import { trustFolder } from '../trust.js';

// Claude Code's trust questions, menus without numbers whose highlighted choice is "No, exit":
// a folder it starts in ("Accessing workspace: <path> … Is this a project you created or one you
// trust?") and one given with --add-dir ("Adding a new directory: <path> … Is this a directory you
// created or one you trust?"). Yes is one down from No.
const TRUST_SCREENS = [
  { ask: 'Is this a directory you created or one you trust', head: 'Adding a new directory:', yes: 'Yes, add it' },
  { ask: 'Is this a project you created or one you trust', head: 'Accessing workspace:', yes: 'Yes, I trust this folder' },
];
export function trustChoices(screen) {
  const flat = String(screen ?? '').replace(/\x1b\[[0-9;?<>=]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, ' ').replace(/\s+/g, ' ');
  const found = TRUST_SCREENS.map((t) => ({ ...t, at: flat.lastIndexOf(t.ask) })).filter((t) => t.at >= 0).sort((a, b) => b.at - a.at)[0];
  if (!found) return null;
  const before = flat.slice(Math.max(0, found.at - 600), found.at);
  const from = before.lastIndexOf(found.head);
  // The path is drawn bold and wrapped at the screen's edge: the words up to the next sentence, joined.
  const dir = from < 0 ? '' : /^\s*(\S[^]*?)\s+(?:This session|Quick safety check)/.exec(before.slice(from + found.head.length))?.[1]?.replace(/\s+/g, '') ?? '';
  return { question: `Trust ${dir || 'this folder'} for this agent?`, dir: dir || null, choices: [{ key: 'trust', label: found.yes }, { key: 'esc', label: 'No, exit' }] };
}

export default {
  id: 'claude',
  label: 'Claude Code',
  // What the UI may offer for this engine's agents.
  supports: { chooseSessionId: true, cost: true, planHandoff: true, fork: true, oneShot: true, subagents: true },
  permissionModes: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'],

  bin: (config) => config.engines?.claude?.bin ?? config.claudeBin ?? 'claude',
  extraArgs: (config) => [...(config.engines?.claude?.args ?? config.claudeArgs ?? [])],
  /**
   * For the sessions started here (not one-off calls): a status line that records the plan's usage
   * (usage.js). `script` is its path; your own status line still shows (see statusline.js).
   */
  /** A session that says one word on the smallest model, so the status line has a reply to report after. */
  usageProbeArgs: (sessionId) => ['--model', 'haiku', '--strict-mcp-config', '--session-id', sessionId, '--', 'Reply with the single word: ok'],
  usageArgs(config, script) {
    return this.settingsArgs(config, { statusLine: script });
  },
  /**
   * The one --settings of a session started here: the status line that records the plan's usage,
   * and, with lean output on, the hook that trims long command output before the agent reads it
   * (lean.js). Both are commands run with this daemon's Node.
   */
  settingsArgs(config, { statusLine = null, lean = null, sandbox = null, limits = null } = {}) {
    const run = (script) => `${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`;
    const s = {};
    if (statusLine && config.usage?.enabled !== false) s.statusLine = { type: 'command', command: run(statusLine) };
    if (lean && config.lean?.enabled === true) s.hooks = { PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: run(lean), timeout: 15 }] }] };
    // The project's network limits (netlimit.js): its shell commands in Claude Code's sandbox.
    if (sandbox) s.sandbox = sandbox;
    // The hub's policies (orgrules.js): what the person can't switch to inside the session either.
    if (limits) Object.assign(s, limits);
    return Object.keys(s).length ? ['--settings', JSON.stringify(s)] : [];
  },

  /** Options for every launch: permissions, model, a folder it may write to, extra instructions. */
  optionArgs({ permissionMode, pinMode, model, writableDir, instructions, agents, allowedTools }) {
    const args = [];
    // pinMode: said even when it is the default, so ~/.claude's own defaultMode doesn't decide.
    if (permissionMode && (pinMode || permissionMode !== 'default')) args.push('--permission-mode', permissionMode);
    if (model) args.push('--model', model);
    const dirs = [writableDir ?? []].flat();
    if (dirs.length) args.push('--add-dir', ...dirs);
    const allowed = [...dirs.flatMap((d) => [`Write(/${d}/**)`, `Edit(/${d}/**)`]), ...(allowedTools ?? [])];
    if (allowed.length) args.push('--allowedTools', ...allowed);
    if (instructions) args.push('--append-system-prompt', instructions);
    // Sub-agents for this session only (a team lead's roles).
    if (agents) args.push('--agents', JSON.stringify(agents));
    return args;
  },

  /** Full arguments for a launch: options, then the session. */
  launchArgs({ extra = [], permissionMode, pinMode, model, writableDir, instructions, agents, allowedTools, sessionId, resume, name, prompt }) {
    return [...extra, ...this.optionArgs({ permissionMode, pinMode, model, writableDir, instructions, agents, allowedTools }), ...this.sessionArgs({ sessionId, resume, name, prompt })];
  },

  /**
   * A new session under the ID we chose, or a resumed one; prompt is the first (or next) message.
   * The name goes on a resume too: the session takes the agent's name as it is now (renamed in the
   * app while it was stopped), in the prompt box, /resume and Remote Control.
   */
  sessionArgs({ sessionId, resume, name, prompt }) {
    const args = resume ? ['--resume', sessionId, ...(name ? ['--name', name] : [])] : ['--session-id', sessionId, '--name', name];
    if (prompt) args.push('--', prompt);
    return args;
  },

  /** What renames a running session: typed into it, as a person would. */
  renameCommand: (name) => `/rename ${String(name).replace(/\s+/g, ' ').trim()}`,

  sessionFile: (cwd, sessionId) => transcriptPath(cwd, sessionId),
  hasSession: (cwd, sessionId) => fs.existsSync(transcriptPath(cwd, sessionId)),
  subagentFiles: (cwd, sessionId) => subagentTranscripts(cwd, sessionId),
  /** Sessions started in this folder since a time (Claude may switch IDs mid-run, e.g. /clear). */
  recentSessions: (cwd, sinceMs) => recentSessionFiles(cwd, sinceMs),

  /** Incremental read of a session log: usage, cost, PR and bug links. */
  scan: (file, cursor, bugPatterns) => scanTranscript(file, cursor, bugPatterns),
  /** Tool calls and results, for stuck detection. */
  activity: (file, state) => scanActivity(file, state),
  /** A readable digest of the conversation, for Explain and documents. */
  digest: (file) => sessionDigest(file),

  /** Copy a session into another folder (planning handoff), optionally as a new session (fork). */
  copySession({ fromCwd, toCwd, fromId, toId = fromId, bytes }) {
    const from = transcriptPath(fromCwd, fromId);
    const to = transcriptPath(toCwd, toId);
    if (!fs.existsSync(from) || fs.existsSync(to)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (toId === fromId && !bytes) {
      fs.copyFileSync(from, to);
      return true;
    }
    const raw = fs.readFileSync(from).subarray(0, bytes || undefined).toString('utf8');
    const lines = raw.split('\n').filter(Boolean).map((line) => {
      try {
        const rec = JSON.parse(line);
        if (rec.sessionId) rec.sessionId = toId;
        if (rec.cwd === fromCwd) rec.cwd = toCwd;
        return JSON.stringify(rec);
      } catch {
        return line;
      }
    });
    fs.writeFileSync(to, `${lines.join('\n')}\n`);
    return true;
  },

  /** Screens that need the user (whitespace removed before matching). */
  attention: [
    [/trustthisfolder/i, 'Folder trust prompt'],
    // A folder given with --add-dir that Claude Code hasn't been trusted with yet.
    [/Isthisadirectoryyoucreatedoroneyoutrust/i, 'Folder trust prompt'],
    [/Doyouwantto(proceed|make|create|allow|run|overwrite)/i, 'Permission prompt'],
    // The same prompt when a redraw dropped letters of its question ("Do you want to pro eed?"): its
    // choices and footer, Yes first, No last, then "Esc to cancel" (a question menu ends "Enter to select").
    [/(?:^|[^a-z0-9])1\.?Yes.{0,300}\d\.?No.{0,60}(?<!Entertoselect.{0,40})Esctocancel/i, 'Permission prompt'],
    // The agent's own question, as a menu: a message typed now would pick the highlighted option.
    [/Entertoselect.{0,40}Esctocancel/i, 'Question'],
  ],
  promptChoices: (screen, attention) => (attention === 'Folder trust prompt' && trustChoices(screen)) || (attention === 'Question' && questionMenu(screen)) || promptChoices(screen),

  /** Lines of Claude Code's own frame (input box, mode and status bar): never a question to the person. */
  screenChrome: [
    /\b(accept edits|bypass permissions|plan mode|auto mode|auto-accept edits) on\b/i,
    /shift\+tab to cycle/i,
    /\? for shortcuts/i,
    /esc to interrupt/i,
    /ctrl\+[a-z] to (expand|edit|show|hide)/i,
    /update available/i,
    /^[─━═-]{3,}/,
    /^\/\w+$/,
    /^[❯>]\s*$/,
  ],
  install: 'Install Claude Code (https://docs.claude.com/en/docs/claude-code) and run `claude` once to sign in',

  trust: (dir) => trustFolder(dir),

  /** A one-shot, tool-less call; the prompt goes on stdin and the answer comes back as text. */
  oneShotArgs: (config, { model } = {}) => {
    const args = ['-p', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'text'];
    if (model) args.push('--model', model);
    return args;
  },

  /** A one-shot call that may use only these connector (MCP) tools: none of Claude Code's own. */
  connectorArgs: (config, { model, tools, stream } = {}) => {
    // `stream`: every event as JSON (the tools' own results too), for a reader that wants them as they were.
    const args = ['-p', '--tools', '', '--allowedTools', tools.join(','), '--no-session-persistence', ...(stream ? ['--output-format', 'stream-json', '--verbose'] : ['--output-format', 'text'])];
    if (model) args.push('--model', model);
    return args;
  },

  /** A one-shot call that may use only these of Claude Code's own tools (WebSearch, WebFetch), no MCP servers. */
  webArgs: (config, { model, tools } = {}) => {
    const args = ['-p', '--tools', tools.join(','), '--allowedTools', tools.join(','), '--strict-mcp-config', '--no-session-persistence', '--output-format', 'text'];
    if (model) args.push('--model', model);
    return args;
  },

  /**
   * A one-shot call that may only read the folder it runs in: Read, Grep and Glob, not pre-approved,
   * so Claude Code's own rules allow them inside the folder and refuse them outside it (nothing
   * asks in -p). No MCP servers.
   */
  repoReadArgs: (config, { model } = {}) => {
    const args = ['-p', '--tools', 'Read,Grep,Glob', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'text'];
    if (model) args.push('--model', model);
    return args;
  },

  /** Variables a nested Claude session would otherwise inherit from a parent one. */
  stripEnv: ['CLAUDECODE', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_ENTRYPOINT'],
};
