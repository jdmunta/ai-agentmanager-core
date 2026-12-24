import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HOME = process.env.AGENTMGR_HOME || path.join(os.homedir(), '.agentmanager');
export const HOST = '127.0.0.1';
export const PORT = Number(process.env.AGENTMGR_PORT || 4717);

export const paths = {
  home: HOME,
  state: path.join(HOME, 'state.json'),
  config: path.join(HOME, 'config.json'),
  log: path.join(HOME, 'daemon.log'),
  pid: path.join(HOME, 'daemon.pid'),
  workspaces: path.join(HOME, 'workspaces'),
  repos: path.join(HOME, 'repos'),
  // Shared working folder for general (no repo / folder) sessions.
  general: path.join(HOME, 'general'),
  // Holding folder for planning sessions that run while a repo is still cloning.
  planning: path.join(HOME, 'planning'),
  // Per-agent briefs (Problem / Solution / Diagram / Checks), kept outside any repo.
  briefs: path.join(HOME, 'briefs'),
  // Saved terminal output, restored into an agent's terminal after a daemon restart.
  scrollback: path.join(HOME, 'scrollback'),
  // Files attached from the UI (dropped or pasted into a terminal), per agent.
  uploads: path.join(HOME, 'uploads'),
  // Agent teams' handoff files (analysis, critiques, test reports, reviews), per team.
  teams: path.join(HOME, 'teams'),
};

const DEFAULTS = {
  // Binary used to launch agents. Override to test with a stub.
  claudeBin: process.env.AGENTMGR_CLAUDE_BIN || 'claude',
  // Extra args appended to every claude launch, e.g. ["--model", "opus"].
  claudeArgs: [],
  // Default --permission-mode for new agents ("default" passes nothing).
  permissionMode: 'default',
  // Extra regexes (strings) that identify bug keys in transcripts, e.g. ["\\bABC-\\d+\\b"].
  bugPatterns: [],
  // Terminal output kept in memory per agent so a re-opened terminal shows history.
  scrollbackBytes: 1024 * 1024,
  // How often (seconds) running agents get git / PR info refreshed.
  gitRefreshSec: 15,
  prRefreshSec: 120,
  // How many agents are refreshed at once (git, and gh for their pull requests).
  refreshConcurrency: 4,
  // On daemon start, resume agents that were running when it stopped (restart, crash, reboot).
  autoResume: true,
  // Partial clone for repo URLs: history now, file contents only when checked out.
  // Much faster for big repos. Set to null for full clones.
  cloneFilter: 'blob:none',
  // Seconds between automatic flushes (scrollback, session IDs, usage, state) to disk.
  flushSec: 30,
  // Ask task agents to keep a brief (Problem / Solution / Diagram / Checks) for the UI.
  brief: true,
  // With the brief: ask for the proof of its checks (PROOF.md: command, exit code, output) and what it did not do.
  proof: true,
  // With the brief: ask for a pre-mortem (## Risks: how the task could go wrong, named before starting and marked at the end).
  premortem: true,
  // With the brief: a self-review (## Self-review) against the same first-principles questions before it calls the work done.
  selfReview: true,
  // An agent that stops without its brief, or calls the work done without the self-review, is reminded once.
  briefReminder: true,
  // With the brief: a procedure worth keeping proposed as a skill (## Skill proposal), yours to add or not.
  skillProposals: true,
  // Skills checked for what they name that is gone from the project, and for newer versions upstream (once a day).
  skillDrift: { enabled: true, upstream: true },
  // Who may change skills, and how (an organization sets this; see README "Skill policy"):
  //   places: where skills may be added or changed ("project", "personal")
  //   projectChanges: "direct" writes into the project folder; "pr" opens a pull request instead
  //   proposals: agents propose skills: true, false, or a list of project shortcuts
  //   sources: installing from repositories: true, false, or address prefixes ("github.com/acme/")
  skillPolicy: { places: ['project', 'personal'], projectChanges: 'direct', proposals: true, sources: true },
  // With the brief: when there is more than one way, ask for the options ranked by value now and later (## Options).
  valueLens: true,
  // Insights (why, what, how, now; value now and later, the kind of idea, the paths ranked) made by itself when an agent finishes.
  insights: { auto: true },
  // Test the tests (mutate.js): how many changed lines are broken in one run, the longest the tests may take, and one run in all.
  testTheTests: { max: 8, timeoutMs: 300_000, budgetMs: 900_000 },
  // Backlog: items worked on at once per project (overridable per project), and overall.
  backlogParallel: 2,
  backlogMaxActive: 4,
  // How many one-off Claude calls (documents, Explain, Insights) run at once; the rest queue.
  summaryConcurrency: 2,
  // Model for the Explain button's one-off summary (null = Claude's default).
  explainModel: null,
  // Tell agents to review and follow CLAUDE.md, skills, hooks and settings before working.
  reviewConventions: true,
  // Pre-accept Claude's "trust this folder" prompt for the folders agents run in.
  trustAgentFolders: true,
  // A planning session moves into the repo by itself once Claude has been idle this
  // long (and, with its terminal open, you haven't typed for 15 seconds).
  handoffIdleSec: 5,
  // Task agents write a short design doc once their plan is settled and publish it as a claude.ai
  // Artifact, updated when the work is done. Per agent: designDoc. (Publish to Google Drive is a button.)
  designDoc: true,
  // Off unless asked, per agent too: a sample demo page of the change (published as an Artifact)
  // and micro benchmarks of the code it changed, before and after. Per agent: demoPage, benchmarks.
  // Each morning (weekdays), a spoken standup of the agents' news; see standup.js.
  standup: { enabled: true, at: '09:00', weekends: false, ai: true, notify: true },
  // Plan: the tech debt radar (see DEBT_DEFAULTS in debt.js) and the calendar Today is planned around
  // (its private iCal addresses and the working day; see CALENDAR_DEFAULTS in calendar.js).
  debt: { enabled: true },
  // Decide: recommendations on what waits for you, standing decisions, impact and trade-offs (advisor.js).
  decide: { enabled: true },
  // Usage: each engine's plan limits, used and left; warn at a percent, hold new work at a percent (usage.js).
  usage: { enabled: true, warnAt: 80, holdAt: null },
  calendar: { ics: [], workStart: '09:00', workEnd: '18:00' },
  // Lanes: every agent's own range of ports and name ending; `port` also sets PORT to its first port (lanes.js).
  lanes: { enabled: true, base: 21000, size: 10, port: true },
  // Local models: servers on this computer (Ollama, LM Studio, llama.cpp, MLX) and their models, for the
  // "Local model" engine; `context` is the room Ollama gives a model for an agent (localmodels.js).
  localModels: { enabled: true, context: 32768 },
  // How far agents go without you (autonomy.js): `level` for new agents (ask, run, pr, merge) and the
  // `models` its decisions run on, best first: { level: 'ask', models: ['fable', 'opus', 'sonnet'] }.
  // Your own rules for every agent are in ~/.agentmanager/ground-rules.md (groundrules.js).
  // Review rounds before a pull request (prereview.js): critics on other models, until they approve.
  preReview: { enabled: true, rounds: 4, critics: 2, openPr: true },
  // Screen (screen.js): this computer's screen in the page, through its own screen sharing on this port.
  screen: { enabled: false, port: 5900 },
  // AI News: the frontier labs' latest releases, summarized; see NEWS_DEFAULTS in news.js for every field.
  news: { enabled: true },
  // Adapt: once a week, what is new in working with agents compared with what is here; at most 3 suggestions (adapt.js).
  adapt: { enabled: false },
  // A one-page memo to agree on before anything is built, for the agents you start (memo.js). Per agent: memoFirst, prototype.
  memoFirst: false,
  // How an AI product should behave, agreed on and run several times per example, for the agents you start (behavior.js). Per agent: behaviors.
  behaviorChecks: false,
  // Try what an agent built as a new user, when it says it is done, for the agents you start (firstuse.js). Per agent: firstUse.
  firstUse: false,
  demoPage: false,
  benchmarks: false,
  // The AI judge (stuck, idle screens, reviews); see JUDGE_DEFAULTS in judge.js for every field.
  judge: { enabled: true },
  // Clean up old agents: "close-delete", "close" (delete by hand), "manual" or "off"; see cleanup.js.
  cleanup: { strategy: 'close', closeAfterDays: 14, deleteAfterDays: 14 },
  // Shell used for the ancillary terminal in an agent's folder.
  shell: process.env.SHELL || '/bin/zsh',
};

export function ensureHome() {
  for (const dir of [paths.home, paths.workspaces, paths.repos, paths.general, paths.planning, paths.briefs, paths.scrollback]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function loadConfig() {
  let user = {};
  try {
    user = JSON.parse(fs.readFileSync(paths.config, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`Invalid ${paths.config}: ${err.message}`);
  }
  return { ...DEFAULTS, ...user };
}

/** Merges `patch` into config.json (top-level keys; objects are merged one level deep). */
export function saveConfig(patch) {
  let user = {};
  try {
    user = JSON.parse(fs.readFileSync(paths.config, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`Invalid ${paths.config}: ${err.message}`);
  }
  for (const [k, v] of Object.entries(patch)) {
    user[k] = v && typeof v === 'object' && !Array.isArray(v) && user[k] && typeof user[k] === 'object' ? { ...user[k], ...v } : v;
  }
  fs.mkdirSync(path.dirname(paths.config), { recursive: true });
  fs.writeFileSync(paths.config, `${JSON.stringify(user, null, 2)}\n`);
  return user;
}

export function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}
