import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { ownStatusLine } from './trust.js';
import { statusLineScript, usageFile } from './usage.js';
import { leanScript } from './lean.js';
import { asksOf } from './timeline.js';
import { isCorrection, said as saidKey } from './corrections.js';
import { laneEnv, laneOf, lanePrompt, laneSettings, nextLane } from './lanes.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pty from 'node-pty';
import { PORT, expandHome, paths } from './config.js';
import { DEFAULT_ENGINE, ENGINES, engineOf, installed, localEngineId, notInstalled } from './engines/index.js';
import {
  DOC_KINDS,
  diagramsOnly,
  diagramsPrompt,
  walkthroughFrom,
  walkthroughHunks,
  walkthroughMarkdown,
  walkthroughPrompt,
  briefDir,
  briefPath,
  briefPrompt,
  conventionsPrompt,
  docPrompt,
  explainPrompt,
  insightsPrompt,
  loadBrief,
  critiquePrompt,
  humanAiMarkdown,
  humanAiMessage,
  humanAiPrompt,
  parseJsonReply,
  loadPlanFile,
  planApprovedPrompt,
  intentMarkdown,
  intentPath,
  readSpecDoc,
  debugPath,
  debugPrompt,
  debugFixPrompt,
  reversePath,
  securityPath,
  securityPrompt,
  securityFixPrompt,
  reversePrompt,
  reverseBuildPrompt,
  specDocsInfo,
  specPath,
  specPrompt,
  planPath,
  planReviewPrompt,
  designPath,
  designDocPrompt,
  demoPath,
  demoPagePrompt,
  benchPath,
  benchmarksPrompt,
  RISKS_PROMPT,
  OPTIONS_PROMPT,
  understandingPrompt,
  understandingFrom,
  understandingMarkdown,
} from './brief.js';

// One-off summaries / documents built from an agent's live context.
const SUMMARIES = {
  explain: { field: 'explanation', prompt: explainPrompt },
  think: { field: 'thinking', run: 'runThink' },
  insights: { field: 'insights', prompt: insightsPrompt },
  ...Object.fromEntries(Object.keys(DOC_KINDS).map((k) => [k, { doc: k, prompt: (ctx) => docPrompt(k, ctx) }])),
  humanai: { doc: 'humanai', run: 'runHumanAi' },
  diagrams: { doc: 'diagrams', run: 'runDiagrams' },
  walkthrough: { doc: 'walkthrough', run: 'runWalkthrough' },
  scorecard: { doc: 'scorecard', run: 'runScorecard' },
  understanding: { doc: 'understanding', run: 'runUnderstanding' },
  update: { doc: 'update', run: 'runUpdate' },
  claims: { doc: 'claims', run: 'runClaims' },
  fluency: { doc: 'fluency', run: 'runFluency' },
};
/** Read / write where a summary of `kind` is kept on the agent record. */
const getSummary = (agent, kind) => (SUMMARIES[kind].doc ? agent.docs?.[kind] : agent[SUMMARIES[kind].field]);
const summaryPatch = (agent, kind, value) =>
  SUMMARIES[kind].doc ? { docs: { ...agent.docs, [kind]: value } } : { [SUMMARIES[kind].field]: value };

const stagedDir = () => path.join(paths.uploads, 'staged');
const safeName = (name) => path.basename(String(name || 'file')).replace(/[^\w.@+-]+/g, '_').slice(-120) || 'file';

/** Staged uploads named in a request, checked to be files in the staging folder. */
/** A source file's text for the design graph, or null when it is too big or can't be read. */
function readSource(dir, p) {
  try {
    const full = path.join(dir, p);
    return fs.statSync(full).size <= LAYER_LIMITS.MAX_BYTES ? fs.readFileSync(full, 'utf8') : null;
  } catch {
    return null;
  }
}

function stagedFiles(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw Object.assign(new Error('attachments must be a list of uploaded files'), { status: 400 });
  const root = path.resolve(stagedDir()) + path.sep;
  return list.slice(0, 20).map((p) => {
    const file = path.resolve(String(p ?? ''));
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw Object.assign(new Error(`Not an uploaded file: ${path.basename(file)} (attach it again)`), { status: 400 });
    }
    return file;
  });
}

/** Copy staged files into an agent's uploads folder (a copy each: one upload can serve several agents). */
function copyAttachments(files, agentId) {
  const dir = path.join(paths.uploads, agentId);
  fs.mkdirSync(dir, { recursive: true });
  return files.map((f) => {
    // Drop the staging prefix (time and a random tag) to get the name it was attached with.
    const dest = path.join(dir, path.basename(f).replace(/^\d{4}-\d\d-\d\dT[\d-]+Z-[0-9a-f]{6}-/, ''));
    fs.copyFileSync(f, dest);
    return dest;
  });
}

/** The part of the request that lists attached files. */
export const attachmentNote = (files) => `Attached files (part of this request; read them):\n${files.map((f) => `- ${f}`).join('\n')}`;

/** The folders of a repo with how many files each holds, two levels deep: a map for drawing it. */
async function repoLayout(dir) {
  const files = (await git.run('git', ['ls-files'], { cwd: dir, timeout: 20_000 })).split('\n').filter(Boolean);
  const counts = new Map();
  for (const f of files) {
    const parts = f.split('/');
    const key = parts.length > 2 ? `${parts[0]}/${parts[1]}/` : parts.length === 2 ? `${parts[0]}/` : f;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].slice(0, 150).map(([k, n]) => (k.endsWith('/') ? `${k} (${n} files)` : k)).join('\n');
}
import { spawn } from 'node:child_process';
import * as git from './git.js';
import { bugHeat, buildMap, touchedFiles } from './codemap.js';
import { parseDiff } from '../public/review.js';
import { assignedIssues, issueFields, jiraProblem, leadingIssue, loadJira, wordsAfterLink } from './jira.js';
import { issueOf, issueRows, planStepList } from './issues.js';
import { askMessage, moduleBenchPrompt, resultsPath } from './benchmarks.js';
import { designRows } from './designs.js';
import { preReviewPrompt } from './prereview.js';
import { reviewPath, reviewerPrompt } from './reviews.js';
import { findingsPath, fixPath, fixerPrompt, hunterPrompt } from './bughunt.js';
import { prdPath, prdPrompt } from './prdreview.js';
import { reminderFor, reminderSettings } from './reminders.js';
import { combine, factLines, facts as scoreFacts, improveMessage, scorecardMarkdown, scorecardPrompt } from './scorecard.js';
import { outcomePrompt } from './outcome.js';
import { acceptanceAgreedPrompt, acceptancePrompt, agreedMessage, cleanPoints, counts as acceptanceCounts, parseCriteria, results as acceptanceResults, SKIPPED_MESSAGE } from './acceptance.js';
import { fluencyFacts, fluencyMarkdown, fluencyPrompt, parseFluency } from './fluency.js';
import { CLAIM_TEXTS, claimsMarkdown, claimsPrompt, combineClaims, parseClaims, totals as claimTotals } from './claims.js';
import { CONTAINER_ENGINES, claudeToken, containerName, containerRunning, engineMounts, gitCommonDir, removeContainer, runArgs, stopContainer } from './container.js';
import { conflictMessage, featureFiles, findConflicts, findFeatureClashes, related, repoKey, summarize as summarizeConflicts } from './conflicts.js';
import { answerMessage, loadQuestions, questionsPath, questionsPrompt } from './inbox.js';
import { PROOF_FILE, proofBlock, proofFacts, proofPrompt } from './proof.js';
import { deviceTools, devicePrompt, lookPrompt } from './look.js';
import { checkName, secretPrompt } from './vault.js';
import { statusSpeech, talkIntent, yesKey } from './talk.js';
import { cleanNetwork, sandboxFor } from './netlimit.js';
import { designPrompt } from './systemdesign.js';
import { driftIn, driftLine } from './drift.js';
import { findBrowser } from './livebrowser.js';
import { LIMITS as LAYER_LIMITS, buildGraph, changeDone, changeWords, commonFolder, describePrompt, designFiles, folderEntries, layerView, notesFrom, partContext, requestPrompt, resolveChanges } from './layers.js';
import { failedAs, ghWaitUntil } from './health.js';
import { held } from './hold.js';
import { Behaviors, changePrint } from './behavior.js';
import { FirstUse } from './firstuse.js';
import { PracticeHost } from './practice.js';
import { Memos, memoInstructions, memoScope, memoWaits, newMemo, prototypeHold, withoutLeftOut } from './memo.js';
import { lockPrint, makeReady, readyPrompt, readySummary, runSetup, samePrint } from './ready.js';
import { LOGICAL_HEAD, addLinks, componentMap, isTest, logicalNotesFrom, logicalPrompt, logicalSig, logicalView } from './logical.js';
import { changeImpact, impactMarkdown, logicalRequestPrompt, requestPart, requestSnapshot, snapshotCompared } from './impact.js';
import { addFlows, featureFlow, featureLines, featureList } from './flows.js';
import { PRIVATE_MESSAGE, ideaPatch, keptPrivate, mustBeShareable } from './private.js';
import { awaitsReview, readFirst } from './readfirst.js';
import { traceOf } from './trace.js';
import { blameLine, readTranscripts } from './blame.js';
import { fenceOf, pullBackMessage } from './fence.js';
import { CHECKLIST_PROMPT, PRINCIPLE_KEYS, checklistMessage, checklistOf, toFix } from '../public/checklist.js';
import { PROPOSAL_PROMPT, skillPolicy, staleSkillsPrompt } from './skills.js';
import { attachArgs, attachDir, detach, readAttach, skillsPrompt, writeAttach } from './attach.js';
import { GroundRules, groundRulesMessage } from './groundrules.js';
import { autonomySettings, callLadder, eligible as autonomyEligible, levelOf, modelName, parseLevel } from './autonomy.js';
import { STUCK_DEFAULTS, detectStuck } from './stuck.js';
import { Judge, clashPrompt, finishMessage, hash, reviewPrompt, screenPrompt, stripChrome, stuckPrompt } from './judge.js';
import { findLocalUrls, findSignInLinks, parseCallback, parseUrl } from './preview.js';
import { Plugins } from './plugins.js';
import { specialistPrompt } from './specialists.js';
import { L2_REPORT, L2Designer, l2Prompt } from './l2design.js';
import { Rattle, isRattleProject, rattlePrompt } from './rattle.js';
import { cleanLanguage, countsOf, EVIDENCE_FILE, evidenceOf, gateOf, intentFileAmong, intentPrompt, languageFor, languagePrompt, parseEvidence, projectLanguage } from './intentspec.js';
import { leadPrompt, subagents, teamDir, teamPrompt } from './teams.js';
import { assistantDir, currentPrompt } from './assistant.js';
import { agentCli, learnCommand, memoryKey, memoryPrompt, memoryText } from './memory.js';
import { Rules, describeTool } from './rules.js';
import { continuePrompt, findLimit } from './limits.js';
import { runningClaude, scanClaudeSessions } from './sessions.js';
import { builderAllowedTools, builderPrompt } from './builder.js';
import { parseUpdate, stageOf, updatePrompt, withLink } from './announce.js';
import { notePulse, pulseKind, pulseRestart, pulseView, pulseWhy } from './pulse.js';
import { sizeParts } from './prsize.js';
import { breakMessage, cleanRules, ruleBreaks, rulesPrompt } from './archrules.js';
import { featureTests } from './untested.js';
import { cleanLenses, lensesPrompt, lensMessage, thinkPrompt } from './lenses.js';
import { flowMarks, flowPath, flowPrompt, loadFlowFile } from './planflow.js';
import { drawMermaid, mermaidBlocks } from './drawn.js';
import { DRIVE_DOCS, DRIVE_READ_TOOLS, DRIVE_TOOLS, docUrl, driveFileId, driveHtml, drivePrompt, driveReadFrom, driveReadPrompt, folderUrl, parseDrive } from './drive.js';
import {
  bugFromRef,
  extractRefs,
  ghBin,
  landState,
  leadingJiraKey,
  prDetails,
  prFromUrl,
  prsForBranch,
  subagentTranscripts,
  sumUsage,
  transcriptPath,
} from './tracker.js';

// Per-session markers a parent Claude Code session sets. Inherited, they make the
// agent think it is a nested child session (which, among other things, turns
// transcript saving off, so the session could never be resumed).
/** Where the whole of an agent's trimmed command outputs are kept (lean.js). */
export const leanDir = (agentId) => path.join(paths.home, 'lean', agentId);

const STRIP_ENV = [
  'AI_AGENT',
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
];
// Prompts that block a background agent until someone answers in its terminal.
// Matched against output with ANSI codes and all whitespace removed, because
// Claude's TUI positions words with cursor moves instead of spaces.
const ANSI = /\x1b(\[[0-9;?<>=]*[ -\/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|[()][0-9A-B]|[=>78c])/g;

/**
 * Claude Code's Remote Control, as its screen shows it now: 'ok' ("/rc" in the footer), 'pending'
 * ("/rc connecting…", "/rc reconnecting": it is still trying by itself), 'lost' ("/rc failed", or
 * "Remote Control disconnected — … run /remote-control to reconnect": it gave up, as after a network
 * outage), 'ended' (ended or archived from another device: someone's choice), or null (not in use).
 * The latest of these on the screen is the state.
 */
/**
 * Whether Claude Code waits at an empty input box: the last "❯" on the screen opens a box with
 * nothing typed, and no menu is up ("❯ 1 …" choices, "enter to confirm", "esc to cancel").
 */
export function promptReady(screen) {
  const s = String(screen ?? '').slice(-1500);
  const at = s.lastIndexOf('❯');
  if (at < 0) return false;
  if (/enter to (confirm|select)|esc to (cancel|go back)|↑\/↓ to|Do you want to/i.test(s.slice(Math.max(0, at - 600)))) return false;
  const box = s.slice(at + 1).split('\n')[0].replace(/[\s│─╭╮╰╯]/g, '');
  return box === '';
}

export function remoteState(screen) {
  const s = String(screen ?? '').replace(/\s+/g, ' ');
  const last = (re) => {
    let i = -1;
    for (const m of s.matchAll(re)) i = m.index;
    return i;
  };
  const ended = last(/Remote Control disconnected [—·-] this session was ended or archived/g);
  const lost = Math.max(last(/\/rc ?failed/g), last(/Remote Control failed/g), last(/Remote Control disconnected [—·-] (?!this session was ended or archived)/g));
  const pending = last(/\/rc ?(?:re)?connecting/g);
  const ok = last(/\/rc(?! ?(?:failed|connecting|reconnecting))(?![\w-])/g);
  const top = Math.max(ended, lost, pending, ok);
  if (top < 0) return null;
  return top === lost ? 'lost' : top === ended ? 'ended' : top === pending ? 'pending' : 'ok';
}
// When a link is found from several sources, the higher-ranked source is kept.
const SOURCE_RANK = { manual: 5, intent: 4, session: 3, branch: 2, mentioned: 1 };
const BUSY_IDLE_MS = 3000;
// Quiet this long after a turn before an agent is reminded of a brief it did not write.
const BRIEF_REMIND_MS = 60_000;

/** Whether the agent's last words in its session were a question (then it waits for the person, not for a reminder). */
function endsOnQuestion(engine, agent) {
  if (!agent.workdir || !agent.sessionId || !engine.sessionFile) return false;
  let text = '';
  try {
    const file = engine.sessionFile(agent.workdir, agent.sessionId);
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(size, 256 * 1024));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    fs.closeSync(fd);
    text = buf.toString('utf8');
  } catch {
    return false;
  }
  for (const line of text.split('\n').reverse()) {
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const content = rec.type === 'assistant' ? rec.message?.content : null;
    if (!Array.isArray(content)) continue;
    const words = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    if (words) return /\?\W*$/.test(words.split('\n').filter((l) => l.trim()).pop() ?? '');
  }
  return false;
}
// A planning session moves into its ready repo only after this long without you typing in it.
const HANDOFF_TYPING_MS = 15000;
// The attention label engines give a tool permission menu (what rules can answer).
const PERMISSION = 'Permission prompt';
/** Looser stuck thresholds: candidates the judge looks at before anyone is bothered. */
const loosen = (o) => ({
  repeatFailures: Math.max(2, Math.ceil(o.repeatFailures / 2)),
  thrashReverts: Math.max(1, o.thrashReverts - 1),
  thrashEdits: Math.max(4, Math.ceil(o.thrashEdits * 0.6)),
  driftMinutes: Math.max(5, Math.ceil(o.driftMinutes / 2)),
  driftActions: Math.max(10, Math.ceil(o.driftActions * 0.6)),
});

const planningPrompt = (agent) =>
  `You are in a planning phase. The working copy of ${agent.repo || 'the repository'} is still being ` +
  'prepared (cloned) and is not available yet, so do not look for project files in the current folder ' +
  'and do not create or edit files here. Use this time with the user: restate the task, ask focused ' +
  'questions, gather requirements and constraints, and agree on an approach and a step-by-step plan. ' +
  'When the repository is ready, this session will move into it and you will be told.';

const handoffMessage = (agent) =>
  `The repository is ready. You are now in its working copy at ${agent.workdir}` +
  `${agent.branch ? ` (branch ${agent.branch})` : ''}. First review its CLAUDE.md, skills and hooks as instructed, ` +
  'then continue with the plan we agreed on.';

/**
 * The project an agent belongs to, for grouping: a user-set name, else its repo
 * (URL or the clone's origin remote, so a URL and a local clone of the same repo
 * group together), else the folder's name.
 */
/** Shell number for a terminal kind ('shell' -> 1, 'shell:3' -> 3), or 0 for Claude's own terminal. */
export function shellNumber(kind) {
  const m = /^shell(?::(\d{1,3}))?$/.exec(kind ?? '');
  return m ? Math.max(1, Number(m[1] ?? 1)) : 0;
}

/** Where the shared clone of a repo URL lives. */
export function repoCacheDir(repo) {
  const hash = crypto.createHash('sha1').update(repo).digest('hex').slice(0, 6);
  return path.join(paths.repos, `${git.repoNameFromUrl(repo)}-${hash}`);
}

/** Sessions with no repo or folder of their own. */
export const NO_REPO = new Set(['general', 'assistant']);

export function projectOf(agent) {
  // Moved under another known project by hand.
  if (agent.projectMove?.key) return { key: agent.projectMove.key, name: agent.projectMove.name, ...(agent.projectMove.full ? { full: agent.projectMove.full } : {}), source: 'moved' };
  if (agent.project) return { key: `custom:${agent.project.toLowerCase()}`, name: agent.project, source: 'custom' };
  if (agent.kind === 'general') return { key: 'general', name: 'General', source: 'general' };
  if (agent.kind === 'assistant') return { key: 'assistant', name: 'Assistant', source: 'assistant' };
  const url = agent.repo || agent.git?.remote;
  if (url && /[:/]/.test(url)) {
    const path = url
      .trim()
      .replace(/^[a-z+]+:\/\//i, '')
      .replace(/^[^@/]+@/, '')
      .replace(':', '/')
      .replace(/\.git$/, '')
      .replace(/\/+$/, '');
    const parts = path.split('/').filter(Boolean);
    const name = parts.at(-1) || path;
    // github.com/org/repo -> key "github.com/org/repo"; file:// paths keep their full path.
    return { key: `repo:${path.toLowerCase()}`, name, full: parts.slice(-2).join('/'), source: 'repo' };
  }
  const folder = agent.sourceDir || agent.requestedDir || (agent.workdir?.startsWith(paths.workspaces) ? null : agent.workdir);
  if (folder) return { key: `dir:${folder}`, name: path.basename(folder), full: folder, source: 'folder' };
  return { key: 'other', name: 'Other', source: 'other' };
}

/** A short, memorable shortcut for a project name: initials of its parts, or its first letters. */
export function suggestShortcut(name, taken = new Set()) {
  const parts = String(name ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let base = parts.length > 1 ? parts.map((p) => p[0]).join('').slice(0, 4) : (parts[0] ?? 'p').slice(0, 3);
  if (base.length < 2) base = (parts.join('') || 'proj').slice(0, 3);
  let candidate = base;
  for (let i = 2; taken.has(candidate); i++) candidate = `${base}${i}`;
  return candidate;
}

export const validShortcut = (s) => /^[a-z][a-z0-9-]{0,15}$/.test(s);

export function slugify(text, max = 30) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max)
      .replace(/-+$/, '') || 'agent'
  );
}

const now = () => new Date().toISOString();
/** Priority 0 (P0, most urgent) to 3 (P3); P2 is the default. Accepts 0-3, "P0"-"P3". */
export const parsePriority = (v, fallback = 2) => {
  const n = Number(String(v ?? '').replace(/^p/i, ''));
  return v !== undefined && v !== null && v !== '' && Number.isInteger(n) && n >= 0 && n <= 3 ? n : fallback;
};
const scrollbackFile = (id) => path.join(paths.scrollback, `${id}.log`);

/** Terminal output saved by the last flush, so a restarted daemon's terminal isn't blank. */
function loadScrollback(id) {
  try {
    const text = fs.readFileSync(scrollbackFile(id), 'utf8');
    return text ? { chunks: [text], size: text.length } : { chunks: [], size: 0 };
  } catch {
    return { chunks: [], size: 0 };
  }
}
const baseLabel = ({ ref, sha }) => `${ref} @ ${sha.slice(0, 9)}`;

/** The id of the machine terminal's shells (agent ids are hex, so it can't clash). */
export const MACHINE = '__machine__';

export class AgentManager extends EventEmitter {
  constructor({ store, config, plugins = new Plugins(), orgRules = null }) {
    super();
    this.orgRules = orgRules; // policies from the hub this machine joined (orgrules.js)
    this.store = store;
    this.config = config;
    this.plugins = plugins; // policies before actions, listeners after (src/plugins.js)
    // Your l2 on intent files before an agent builds them, when you turn it on (l2design.js).
    this.l2 = new L2Designer({ config, dir: path.join(paths.home, 'l2') });
    // Memo first, and a prototype to decide on (memo.js). A design doc held for the prototype is asked for when it continues.
    this.memos = new Memos({
      manager: this,
      designPrompt: (a) => [a.designDoc ? designDocPrompt(path.join(fs.realpathSync(briefDir(a.id)), path.basename(designPath(a.id))), {}) : '', this.behaviors.instructions(a)?.text ?? ''].filter(Boolean).join('\n'),
    });
    // How an AI product should behave, checked over several runs, when asked for (behavior.js).
    this.behaviors = new Behaviors({
      manager: this,
      product: (a, command, input, opts) => this.runProduct(a, command, input, opts),
      grade: (a, prompt) => this.oneShot(a, prompt, { ...this.judgeModel(a), timeoutMs: 120_000 }),
      print: (a, head) => this.changePrint(a, head),
      log: (m) => console.log(`[agentmgr] ${m}`),
    });
    // What an agent built, tried by another one as a new user would (firstuse.js).
    this.firstUse = new FirstUse({ manager: this, config, print: (a, head) => this.changePrint(a, head), log: (m) => console.log(`[agentmgr] ${m}`) });
    // Attempts at a finished task, for a practice here or on another computer of the hub (practice.js).
    this.practiceHost = new PracticeHost({ manager: this, log: (m) => console.log(`[agentmgr] ${m}`) });
    // Rattle, Anthropic's language with machine-checked proofs, when you turn it on (rattle.js).
    this.rattle = new Rattle({
      config,
      home: paths.home,
      get: (id) => this.store.get(id),
      patch: (id, change) => this.patch(id, change),
      tell: (id, text) => this.tell(id, text, { source: 'landing' }),
      log: (m) => console.log(`[agentmgr] ${m}`),
    });
    // A check cut off by a restart is not running any more.
    for (const a of store.list()) if (a.rattle?.running) store.patch(a.id, { rattle: { ...a.rattle, running: null } });
    this.on('prs', (agent) => this.rattle.onPrs(agent).catch((e) => console.log(`[agentmgr] rattle: ${e.message}`)));
    this.l2Sources = new Map(); // agent id -> { text, file }: an intent file l2 has still to run on
    this.runtimes = new Map(); // agent id -> { pty, chunks, size, clients, lastOutputAt, busy, stopping, exited }
    this.inputAt = new Map(); // agent id -> when you last typed into its session or a shell
    this.shells = new Map(); // agent id -> ancillary shell runtime in the agent's folder
    this.cursors = new Map(); // session id -> transcript scan cursor
    this.locks = new Map();
    this.refreshing = new Map(); // agent id -> the refresh in progress
    this.lastPrCheck = new Map();
    this.changeSets = new Map(); // agent id -> { files, baseSha, at }: what its branch changed (conflict radar)
    this.fences = new Map(); // agent id -> { key, value }: its scope fence, kept until its changes or brief change (fence.js)
    this.conflicts = new Map(); // agent id -> [conflict]
    this.activity = new Map(); // session id -> transcript activity window (stuck detection)
    this.stuck = new Map(); // agent id -> [finding]
    this.outbox = new Map(); // agent id -> [message] waiting to be typed into its session
    // The AI judge: rules decide when to look, a model decides what is going on (see judge.js).
    this.rules = new Rules({ suggestAfter: config.rules?.suggestAfter, readOnly: config.rules?.readOnly });
    this.inboxSources = [];
    this.groundRules = new GroundRules(); // the person's own rules for every session (groundrules.js)
    // For an agent that runs without the person (autonomy.js), what is decided in their place (is it
    // stuck and what nudge, what to answer or approve) is judged on the autonomy models, best first:
    // what comes out is acted on without anyone reading it first.
    this.judge = new Judge({
      config,
      call: (agent, prompt, { timeoutMs, kind }) =>
        ['stuck', 'advise'].includes(kind) && agent && levelOf(agent) !== 'ask' ? this.ladderShot(agent, prompt, { timeoutMs }).then((r) => r.text) : this.oneShot(agent, prompt, { ...this.judgeModel(agent), timeoutMs }),
    });
    this.modelsDown = new Map(); // model name -> when a call on it last failed (autonomy's list of models)
    this.stuckVerdicts = new Map(); // agent id -> Map(finding key -> { at, since, data })
    this.signIns = new Map(); // agent id -> { url, port, callback, terminal, at, finished } from a CLI's sign-in link
    this.seenLinks = new Map(); // agent id -> Set of sign-in links already raised
    this.clashVerdicts = new Map(); // 'idA|idB' (sorted) -> { at, hash, a, b, data, pending }

    // Processes do not survive a daemon restart, but their session IDs do.
    // `desired` records whether the user wants the agent running; a restart,
    // crash or reboot leaves it alone, so resumeAll() can bring agents back.
    for (const agent of store.list()) {
      if (!agent.desired) store.patch(agent.id, { desired: agent.status === 'running' ? 'running' : 'stopped' });
      if (agent.status === 'running' || agent.status === 'preparing') {
        const interrupted = agent.status === 'preparing';
        store.patch(agent.id, {
          status: interrupted ? 'error' : 'stopped',
          error: interrupted ? 'Workspace setup was interrupted by a daemon restart' : agent.error,
          // resumeAll() retries interrupted setups the user still wants running.
          setupInterrupted: interrupted || undefined,
          pid: null,
        });
      }
      if (agent.progress) store.patch(agent.id, { progress: null });
      for (const kind of Object.keys(SUMMARIES)) {
        const cur = store.get(agent.id);
        const v = getSummary(cur, kind);
        if (v?.pending) store.patch(agent.id, summaryPatch(cur, kind, { ...v, pending: false }));
      }
    }
    this.preparing = new Map(); // agent id -> { controller, done } for workspace setup in flight
    // Project shortcuts ("cc" -> cloud-console), keyed by shortcut; every project gets one.
    store.data.projects ??= {};
    for (const agent of store.list()) this.registerProject(agent);
    // Worktrees kept ready that a restart cut short are removed (ready.js).
    this.tidySpares().catch(() => {});
    // The time the daemon was down shows as off in each agent's pulse (pulse.js).
    for (const agent of store.list()) agent.pulse = pulseRestart(agent.pulse, Date.now());

    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref();
    this.tickCount = 0;
  }

  // ---------------------------------------------------------------- queries

  list() {
    return this.store.list().map((a) => this.view(a));
  }

  get(ref) {
    const agent = this.store.resolve(ref);
    return agent && this.view(agent);
  }

  mustGet(ref) {
    const agent = this.store.resolve(ref);
    if (!agent) throw Object.assign(new Error(`No agent matches "${ref}"`), { status: 404 });
    return agent;
  }

  /** Where an open pull request's lines are, against its repository's high-risk paths (see prsize.js). */
  prParts(agent, size) {
    const marked = this.config.standards?.enabled !== false && this.standards?.forAgent(agent).risk.length;
    return sizeParts(size, marked ? this.standards.riskIn(agent, size.paths.map(([p]) => p)).map((r) => r.path) : null);
  }

  view(agent) {
    const rt = this.runtimes.get(agent.id);
    const usage = { input: 0, output: 0, cacheCreation: 0, cacheRead: 0, requests: 0, total: 0 };
    for (const s of agent.sessions ?? []) for (const k of Object.keys(usage)) usage[k] += s.usage?.[k] ?? 0;
    usage.io = usage.input + usage.output;
    const costs = (agent.sessions ?? []).map((s) => s.cost?.usd).filter((c) => c != null);
    const prs = Object.values(agent.prs ?? {});
    const fence = NO_REPO.has(agent.kind) || agent.reviewing || agent.hunting ? null : this.fenceFor(agent);
    // Asked for only with the brief on; one written before it was turned off is still shown.
    const asked = this.config.brief && this.config.selfReview !== false;
    const awaiting = awaitsReview(agent);
    const listed = !(NO_REPO.has(agent.kind) || agent.reviewing || agent.hunting || (!asked && !agent.brief?.checklist?.length));
    // What done means, point by point (trace.js): for Read first and the self-review's Asked.
    const trace = awaiting || (listed && agent.brief?.checklist?.length) ? this.traceFor(agent) : null;
    const cs = this.changeSets.get(agent.id);
    const mark = agent.checklistMark;
    // The skills its session used and what is out of date in them, for its Conventions answer (set by the server).
    const skills = listed && agent.brief?.checklist?.some((c) => c.key === 'conventions') ? this.skillFacts?.(agent) ?? null : null;
    const checklist = listed ? checklistOf(agent, { fence, trace, stale: Boolean(mark?.sig && cs?.sig && mark.sig !== cs.sig), skills }) : null;
    const v = {
      ...agent,
      // Intent, spec and plan files that exist, with when each changed (task agents).
      ...(NO_REPO.has(agent.kind) ? {} : { specDocs: specDocsInfo(agent.id), planSteps: this.planStepsOf(agent) }),
      results: this.results(agent, rt, prs),
      // Why its work is not sent outside this computer (private.js), or null.
      keptPrivate: keptPrivate(agent),
      // Finished and waiting for review: how much it needs reading, why, and where to start (readfirst.js).
      readFirst: awaiting ? readFirst({ ...agent, checklist }, trace) : null,
      // Changing code outside what it was asked and planned (fence.js): { drift, allowed, judged }, or null.
      fence,
      // Its self-review, each answer set against what the app measured (checklist.js), or null.
      checklist,
      // A procedure it proposes keeping as a skill, and what you decided (skills.js), or null.
      skillProposal: this.proposalView(agent),
      priority: agent.priority ?? 2,
      activeAt: this.activeAt(agent, rt),
      projectInfo: this.projectInfo(agent),
      // Its ports and name ending (lanes.js), once it has been started with lanes on.
      laneInfo: laneSettings(this.config).enabled ? laneOf(agent.lane, laneSettings(this.config)) : null,
      usage,
      // Claude Code's own cost figure from the transcripts (absent until it records one).
      costUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
      prs: Object.values(agent.prs ?? {}).map((p) => ({ ...p, land: landState(p), ...(p.size && p.state === 'OPEN' ? { parts: this.prParts(agent, p.size) } : {}) })),
      bugs: Object.values(agent.bugs ?? {}),
      conflicts: this.conflictGroups(agent),
      stuck: this.activeStuck(agent),
      questions: this.questionsView(agent),
      outbox: this.outbox.get(agent.id)?.length ?? 0,
      signIn: this.signInView(agent),
      // What it was doing over the last hours (pulse.js): [[ms, kind], ...] or null.
      pulse: pulseView(agent.pulse, Date.now()),
      runtime: {
        running: Boolean(rt?.pty),
        busy: Boolean(rt?.pty && rt.busy),
        planning: Boolean(rt?.pty && rt.planning),
        attention: (rt?.pty && !rt.busy && rt.attention) || null,
        // What the AI judge read on an idle screen no rule matched: a question or an error.
        waiting: (rt?.pty && !rt.busy && !rt.attention && rt.waiting) || null,
        // Stopped at a usage limit or a busy service (limits.js): { kind, text, resetAt, resumedAt }.
        limited: (rt?.pty && !rt.busy && !rt.attention && rt.limited) || null,
        clients: rt?.clients.size ?? 0,
        shell: this.shellNumbers(agent.id).length > 0,
        shells: this.shellNumbers(agent.id),
        lastOutputAt: rt?.lastOutputAt ? new Date(rt.lastOutputAt).toISOString() : null,
        prompt: rt?.pty && !rt.busy && rt.attention ? this.promptView(agent, rt) : null,
      },
    };
    // A recent agent gone quiet: follow up on it, or close its finished session (reminders.js).
    // A bug hunt's work goes to the Bugs list, not a follow-up.
    v.followUp = agent.hunting || agent.fixing ? null : reminderFor(v, reminderSettings(this.config));
    return v;
  }

  /**
   * When the agent last did real work or you last worked with it: its conversation,
   * its brief, your typing, or output while busy (not the redraw after a restart).
   */
  activeAt(agent, rt) {
    const times = [agent.createdAt, agent.brief?.updatedAt, ...(agent.sessions ?? []).map((s) => s.lastMessageAt ?? s.lastActivity)]
      .map((t) => (t ? Date.parse(t) : 0));
    times.push(this.inputAt.get(agent.id) ?? 0);
    if (rt?.pty && rt.busy && rt.lastOutputAt - (rt.startedAt ?? 0) > 60_000) times.push(rt.lastOutputAt);
    const t = Math.max(0, ...times.filter(Number.isFinite));
    return t ? new Date(t).toISOString() : null;
  }

  /**
   * The end result / status / blockers for an agent: what the agent wrote under
   * "## Results", plus what AI Agent Manager knows (PRs, checks, prompts, errors).
   */
  results(agent, rt, prs) {
    const r = agent.brief?.results;
    const delivered = (r?.delivered ?? []).map((text) => ({ text, source: 'agent' }));
    const blockers = (r?.blockers ?? []).map((text) => ({ text, source: 'agent' }));
    for (const p of prs) {
      if (p.source === 'mentioned') continue;
      const label = `PR ${p.number ? `#${p.number} ` : ''}${p.title ?? p.url}${p.state ? ` (${p.isDraft ? 'draft' : p.state.toLowerCase()})` : ''}`;
      if (!delivered.some((d) => d.text.includes(p.url) || (p.number && d.text.includes(`#${p.number}`)))) {
        delivered.push({ text: label, url: p.url, source: 'tracked' });
      }
    }
    const failed = (agent.brief?.checks ?? []).filter((c) => c.state === 'failed');
    for (const c of failed) blockers.push({ text: `Failing check: ${c.text}`, source: 'checks' });
    const attention = rt?.pty && !rt.busy && rt.attention;
    if (attention) blockers.push({ text: `${attention}: waiting for an answer in the terminal`, source: 'live' });
    if (agent.status === 'error') blockers.push({ text: agent.error ?? 'Setup or launch failed', source: 'live' });

    let outcome = r?.outcome ?? null;
    if (!outcome) {
      if (agent.status === 'error' || agent.brief?.status === 'blocked') outcome = 'blocked';
      else if (agent.brief?.status === 'done') outcome = 'done';
      else if (agent.brief?.status || rt?.pty || agent.status === 'preparing') outcome = 'in progress';
    }
    if (!outcome && !delivered.length && !blockers.length) return null;
    return { outcome: outcome ?? 'in progress', delivered, blockers, notes: r?.notes ?? '', confidence: r?.confidence ?? null, notDone: r?.notDone ?? [], notDoneSaid: Boolean(r?.notDoneSaid), fromAgent: Boolean(r) };
  }

  changed(agent) {
    const v = this.view(agent);
    // Its pulse (pulse.js): the state it is in from now, when that changed.
    const t = Date.now();
    agent.pulse = notePulse(agent.pulse, pulseKind(v), t, pulseWhy(v));
    v.pulse = pulseView(agent.pulse, t);
    this.emit('change', v);
  }

  patch(id, fields) {
    const agent = this.store.patch(id, fields);
    if (agent) this.changed(agent);
    return agent;
  }

  // --------------------------------------------------------------- projects

  projectInfo(agent) {
    const info = projectOf(agent);
    const entry = Object.values(this.store.data.projects).find((p) => p.key === info.key);
    return { ...info, shortcut: entry?.shortcut ?? null };
  }

  /** Make sure the agent's project has a shortcut; remember where it lives for "add @cc". */
  registerProject(agent) {
    if (!agent || NO_REPO.has(agent.kind)) return null;
    // A moved agent's repo says nothing about the project it was moved to.
    if (agent.projectMove) return null;
    const info = projectOf(agent);
    if (info.key === 'other') return null;
    const reg = this.store.data.projects;
    let entry = Object.values(reg).find((p) => p.key === info.key);
    if (!entry) {
      const shortcut = suggestShortcut(info.name, new Set(Object.keys(reg)));
      entry = reg[shortcut] = { shortcut, name: info.name, key: info.key, repo: null, dir: null, base: null, auto: true, createdAt: now() };
    }
    let changed = !entry.updatedAt;
    const fill = { repo: agent.repo && git.isRemoteUrl(agent.repo) ? agent.repo : null, dir: agent.repo ? null : agent.sourceDir || agent.requestedDir || null };
    for (const [k, v] of Object.entries(fill)) {
      if (v && !entry[k]) {
        entry[k] = v;
        changed = true;
      }
    }
    if (changed) {
      entry.updatedAt = now();
      this.store.save();
    }
    return entry;
  }

  /** Find a project by shortcut, name or full name (case-insensitive). */
  resolveProject(ref) {
    const r = String(ref ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!r) return null;
    const all = Object.values(this.store.data.projects);
    return all.find((p) => p.shortcut === r) ?? all.find((p) => p.name.toLowerCase() === r) ?? null;
  }

  listProjects() {
    const agents = this.store.list();
    return Object.values(this.store.data.projects)
      .map((p) => {
        const mine = agents.filter((a) => projectOf(a).key === p.key);
        return { ...p, agents: mine.length, running: mine.filter((a) => this.runtimes.get(a.id)?.pty).length, ready: this.spareView(p) };
      })
      .sort((a, b) => a.shortcut.localeCompare(b.shortcut));
  }

  /** Whether new agents in this project start without a clone: its folder or repo is already here. */
  projectWarm(entry) {
    if (entry.dir) return fs.existsSync(entry.dir);
    if (entry.repo && git.isRemoteUrl(entry.repo)) return fs.existsSync(repoCacheDir(entry.repo));
    return true;
  }

  /** Register a project ahead of time: `{ shortcut, name?, repo? | dir?, base? }`. */
  addProject({ shortcut, name, repo, dir, base }) {
    const sc = String(shortcut ?? '').trim().toLowerCase();
    if (!validShortcut(sc)) throw Object.assign(new Error('Shortcut: 1-16 lowercase letters, digits or "-", starting with a letter'), { status: 400 });
    if (this.store.data.projects[sc]) throw Object.assign(new Error(`Shortcut "${sc}" is taken`), { status: 409 });
    if (!repo && !dir && !name) throw Object.assign(new Error('Give a repo URL, a folder, or a name'), { status: 400 });
    const pseudo = { project: repo || dir ? null : name, repo: repo || null, requestedDir: dir ? path.resolve(expandHome(dir)) : null };
    const info = projectOf(pseudo);
    const clash = Object.values(this.store.data.projects).find((p) => p.key === info.key);
    if (clash) throw Object.assign(new Error(`That project already has the shortcut "${clash.shortcut}"`), { status: 409 });
    this.store.data.projects[sc] = {
      shortcut: sc,
      name: name || info.name,
      key: info.key,
      repo: repo || null,
      dir: pseudo.requestedDir,
      base: base || null,
      auto: false,
      createdAt: now(),
      updatedAt: now(),
    };
    this.store.save();
    this.emitAll();
    return this.store.data.projects[sc];
  }

  updateProject(ref, { shortcut, base, setup, spare, network }) {
    const entry = this.resolveProject(ref);
    if (!entry) throw Object.assign(new Error(`No project "${ref}"`), { status: 404 });
    const reg = this.store.data.projects;
    if (shortcut !== undefined && shortcut !== entry.shortcut) {
      const sc = String(shortcut).trim().toLowerCase();
      if (!validShortcut(sc)) throw Object.assign(new Error('Shortcut: 1-16 lowercase letters, digits or "-", starting with a letter'), { status: 400 });
      if (reg[sc]) throw Object.assign(new Error(`Shortcut "${sc}" is taken`), { status: 409 });
      delete reg[entry.shortcut];
      entry.shortcut = sc;
      reg[sc] = entry;
    }
    if (base !== undefined) entry.base = base || null;
    if (setup !== undefined) {
      const cmd = String(setup ?? '').trim();
      if (cmd.length > 2000 || /[\r\n]/.test(cmd)) throw Object.assign(new Error('The setup command is one line (put more in a script and run that)'), { status: 400 });
      if (cmd !== (entry.setup ?? '')) this.dropSparesOf(entry);
      entry.setup = cmd || null;
    }
    if (spare !== undefined) {
      entry.spare = spare === true || spare === 'on';
      if (!entry.spare) this.dropSparesOf(entry);
    }
    if (network !== undefined) entry.network = cleanNetwork(network);
    entry.auto = false;
    entry.updatedAt = now();
    this.store.save();
    this.emitAll();
    if (entry.spare) this.primeSpare(entry);
    return { ...entry, ready: this.spareView(entry) };
  }

  /** Remove the worktree a project keeps ready (its setup changed, or keeping one was turned off). */
  dropSparesOf(entry) {
    for (const [source, spare] of Object.entries(this.store.data.spares ?? {})) if (spare.project === entry.shortcut) this.dropSpare(source, spare).catch(() => {});
    for (const job of this.spareJobs?.values() ?? []) if (job.project === entry.shortcut) job.controller.abort();
  }

  /** Make the project's ready worktree now, from one of its agents (or its folder or clone). */
  primeSpare(entry) {
    const a = this.store.list().filter((x) => x.worktree && x.sourceDir && fs.existsSync(x.sourceDir) && this.projectEntry(x) === entry).at(-1);
    if (a) return this.keepSpare({ ...a, base: entry.base ?? a.base }, a.sourceDir, a.repo && git.isRemoteUrl(a.repo) && a.sourceDir === repoCacheDir(a.repo) ? null : a.sourceDir);
    return null;
  }

  removeProject(ref) {
    const entry = this.resolveProject(ref);
    if (!entry) throw Object.assign(new Error(`No project "${ref}"`), { status: 404 });
    this.dropSparesOf(entry);
    delete this.store.data.projects[entry.shortcut];
    this.store.save();
    this.emitAll();
    return { shortcut: entry.shortcut };
  }

  /** Re-broadcast every agent (their project shortcut may have changed). */
  emitAll() {
    for (const a of this.store.list()) this.changed(a);
    this.emit('projects', this.listProjects());
  }

  // --------------------------------------------------------------- creation

  /** Create one agent per intent. Workspace prep and launch continue in the background. */
  createMany(intents, opts = {}) {
    const list = intents.map((i) => i.trim()).filter(Boolean);
    if (!list.length) throw Object.assign(new Error('At least one intent is required'), { status: 400 });
    // Several intents against one folder would trample each other; isolate them.
    const worktree = opts.worktree ?? (list.length > 1 && Boolean(opts.dir));
    return list.map((intent, i) =>
      this.create({ ...opts, intent, worktree, name: list.length > 1 && opts.name ? `${opts.name}-${i + 1}` : opts.name }),
    );
  }

  /** A general session with no repo or folder, on any engine; the question (if any) is its first prompt. */
  createGeneral({ question, name, permissionMode, model, engine, attachments } = {}) {
    return this.create({ kind: 'general', intent: question, name, permissionMode, model, engine, attachments });
  }

  create({
    kind = 'task',
    intent,
    name,
    repo,
    dir,
    worktree = false,
    base,
    permissionMode,
    model,
    start = true,
    plan = false,
    planReview,
    acceptance,
    memoFirst,
    prototype,
    behaviors,
    firstUse,
    trying,
    practicing,
    outcome,
    autonomy,
    designDoc,
    demoPage,
    benchmarks,
    project,
    priority,
    workspace,
    race,
    team,
    engine,
    sessionId: adopt,
    imported,
    startedBy,
    trigger,
    attachments,
    isolation,
    builds,
    reviewing,
    hunting,
    fixing,
    skills,
    mcp,
    snippets,
    lenses,
    intentSpec,
    language,
    personMerges,
  }) {
    intent = (intent ?? '').trim();
    const staged = stagedFiles(attachments);
    // An intent file among the attachments (intentspec.js), or the one a team or race read for all its agents.
    const found = NO_REPO.has(kind) || builds || reviewing || hunting ? null : intentSpec ?? this.intentIn(attachments);
    // Its text goes to l2, not into the agent's record (l2design.js).
    const { source, ...spec } = found ?? {};
    language = cleanLanguage(language);
    if (language === 'rattle' && !this.rattle.on) throw Object.assign(new Error('Rattle is off. Turn it on first: agentmgr rattle on'), { status: 400 });
    // "local": a model served on this computer, in the harness chosen for those.
    if (engine === 'local') engine = localEngineId(this.config);
    const engineDef = engineOf(engine || this.config.engine || DEFAULT_ENGINE);
    const engineId = engineDef.id;
    // Some engines need a model, or take only the ones they know (a local model's server and name).
    if (engineDef.checkModel) model = engineDef.checkModel(model, this.config);
    this.plugins.check('agent.create', {
      input: { kind, intent, name, repo, dir, worktree, base, permissionMode: permissionMode || this.config.permissionMode || null, model, project, priority, engine: engineId, imported: Boolean(imported) },
    });
    if (permissionMode && !engineDef.permissionModes.includes(permissionMode)) {
      throw Object.assign(new Error(`${engineDef.label} has no "${permissionMode}" mode (use ${engineDef.permissionModes.join(', ')})`), { status: 400 });
    }
    // Planning while cloning moves the session between folders, which needs the engine's support.
    if (!engineDef.supports.planHandoff) plan = false;
    // Isolation: "container" runs it in Docker (config "isolation": { "default": "container" } for all).
    isolation = isolation === undefined ? this.config.isolation?.default ?? null : isolation || null;
    if (isolation && isolation !== 'container') throw Object.assign(new Error('isolation is "container" or nothing'), { status: 400 });
    if (isolation && !CONTAINER_ENGINES.has(engineId)) throw Object.assign(new Error(`${engineDef.label} can't run in a container yet (Claude Code and Codex can)`), { status: 400 });
    // Skills and MCP servers of its own (attach.js): read and checked now, copied once it has an id.
    const attach = skills || mcp ? readAttach({ skills, mcp }, engineId) : null;
    if (attach && isolation && (attach.skills.length || Object.keys(attach.servers).length)) throw Object.assign(new Error("Skills and MCP servers can't be attached to an agent in a container yet"), { status: 400 });
    // The session moves between folders mid-plan; a container is bound to one folder.
    if (isolation) plan = false;
    const general = NO_REPO.has(kind);
    // A project shortcut (or name) fills in the repo / folder / base branch.
    const entry = !general && project ? this.resolveProject(project) : null;
    if (entry) {
      if (!repo && !dir) {
        repo = entry.repo ?? undefined;
        dir = entry.dir ?? undefined;
        // Agents started from a project's own clone always get their own worktree.
        if (dir) worktree = true;
      }
      base ??= entry.base ?? undefined;
      project = entry.key.startsWith('custom:') ? entry.name : null;
    }
    if (!intent && !general && !staged.length) throw Object.assign(new Error('Intent is required'), { status: 400 });
    // The hub's policies (orgrules.js): what was left empty becomes something allowed, and the rest is checked.
    if (this.orgRules) {
      ({ mode: permissionMode, model } = this.orgRules.defaults({ engine: engineId, modes: engineDef.permissionModes, mode: permissionMode, model, fallbackMode: this.config.permissionMode }));
      this.orgRules.check({ kind, engine: engineId, permissionMode: permissionMode || this.config.permissionMode, model, repo: repo?.trim(), dir: dir?.trim() || workspace?.workdir }, { args: engineDef.extraArgs(this.config) });
    }
    const id = crypto.randomBytes(3).toString('hex');
    // An imported session keeps its ID, so the first start resumes it.
    const sessionId = adopt || crypto.randomUUID();
    // A request that starts with a Jira link is named after the issue ("ABC-123"), not the link.
    const jiraKey = !name?.trim() && intent ? leadingJiraKey(intent) : null;
    const slug = name || intent ? slugify(name || jiraKey || intent) : `general-${id}`;
    const refs = extractRefs(intent, this.config.bugPatterns);
    // Attached files (a screenshot, a log) go in the agent's own uploads folder, listed in its request.
    if (staged.length) intent = [intent, attachmentNote(copyAttachments(staged, id))].filter(Boolean).join('\n\n');

    // How far it goes without you (autonomy.js): "ask" (as before) unless a level is named or set as the default.
    const plainTask = !general && !team && !builds && !reviewing && !hunting && !fixing && !race;
    const asked = autonomy === undefined || autonomy === null || autonomy === '' ? null : parseLevel(autonomy);
    if (autonomy && !asked) throw Object.assign(new Error('autonomy is one of ask, run, pr, merge'), { status: 400 });
    const level = plainTask ? asked ?? autonomySettings(this.config).level : 'ask';
    // A memo first, and a prototype when asked for (memo.js); by default (config) only for agents you start.
    const memo = plainTask ? newMemo({ memo: memoFirst ?? (!startedBy && !trigger && !imported && this.config.memoFirst), prototype }) : null;
    // The agreed memo says what done means.
    if (memo) acceptance = false;
    const agent = {
      id,
      kind: general ? kind : 'task',
      engine: engineId,
      project: project?.trim() || null,
      priority: parsePriority(priority),
      ...(startedBy ? { startedBy } : {}),
      ...(trigger ? { trigger } : {}),
      ...(isolation ? { isolation } : {}),
      // A session that develops an agent built here (builder.js): { name, engine }.
      ...(builds ? { builds: { name: String(builds.name), engine: String(builds.engine ?? 'claude') } } : {}),
      // Reviews someone else's pull request (reviews.js): { url, slug, number, title }.
      ...(!general && reviewing ? { reviewing } : {}),
      // Hunts for bugs, read-only (bughunt.js): { huntId, path, focus, kinds, since, covered }.
      ...(!general && hunting ? { hunting } : {}),
      // Fixes a hunt's finding without you (bughunt.js): { findingId, testCommand }.
      ...(!general && fixing ? { fixing } : {}),
      name: name?.trim() || jiraKey || slug,
      slug,
      intent,
      repo: general ? null : repo?.trim() || null,
      requestedDir: general ? null : dir?.trim() || null,
      workdir: null,
      sourceDir: null,
      branch: null,
      worktree: !general && Boolean(worktree),
      // Requested start point for the agent's branch (null = the repo's default branch).
      base: general ? null : base?.trim() || null,
      baseRef: null,
      permissionMode: permissionMode || this.config.permissionMode,
      model: model || null,
      // Review the implementation plan before the agent implements it: null = no review.
      // Team members get their review from the team instead.
      planReview: !general && !team && !builds && !reviewing && !hunting && (planReview ?? this.config.planReview ?? false) ? { status: 'writing' } : null,
      // Agree on what done means first (acceptance.js): the agent drafts the points and waits. null = not asked.
      acceptance: !general && !team && !builds && !reviewing && !hunting && (acceptance ?? (level !== 'ask' ? true : this.config.acceptance) ?? false) ? { status: 'writing', wait: true, points: [] } : null,
      ...(memo ? { memo: memo.memo, prototype: memo.prototype } : {}),
      // How its product should behave, checked over several runs (behavior.js).
      ...(plainTask && (behaviors ?? (!startedBy && !trigger && !imported && this.config.behaviorChecks)) ? { behavior: { status: 'writing', runs: 3 } } : {}),
      // Tried as a new user when it says it is done (firstuse.js).
      ...(plainTask && (firstUse ?? (!startedBy && !trigger && !imported && this.config.firstUse)) ? { firstUse: { auto: true, autos: 0, running: null, last: null } } : {}),
      // Tries another agent's product as a new user: { of, name, at } (firstuse.js).
      ...(kind === 'general' && trying ? { trying } : {}),
      // Redoes a finished task, to see whether a lesson helps (practice.js).
      ...(kind === 'general' && practicing ? { practicing } : {}),
      // Measure the outcome after it ships (outcome.js): the agent proposes the number and how to read it. null = not asked.
      outcome: !general && !team && !builds && !reviewing && !hunting && outcome ? { status: 'asked' } : null,
      // Runs without you past that point: { level, log, seen } (autonomy.js). null = asks, as before.
      autonomy: level !== 'ask' ? { level, log: [], seen: {} } : null,
      // Write and publish a design doc (Google Doc + Artifact) after the plan, updated at the end.
      designDoc: !general && !team && !builds && !reviewing && !hunting && Boolean(designDoc ?? this.config.designDoc ?? true),
      demoPage: !general && !team && !builds && !reviewing && !hunting && Boolean(demoPage || memo?.prototype || (demoPage ?? this.config.demoPage ?? false)),
      benchmarks: !general && !team && !builds && !reviewing && !hunting && Boolean(benchmarks ?? this.config.benchmarks ?? false),
      status: 'preparing',
      desired: start ? 'running' : 'stopped',
      error: null,
      exitCode: null,
      pid: null,
      sessionId,
      sessions: [{ id: sessionId, createdAt: now(), starts: 0 }],
      git: null,
      prs: {},
      bugs: {},
      dismissed: [],
      notes: '',
      createdAt: now(),
      updatedAt: now(),
      lastStartedAt: null,
      stoppedAt: null,
      ...(race ? { raceId: race.id, variant: race.variant } : {}),
      ...(team ? { team } : {}),
      ...(imported ? { imported } : {}),
      // The language asked for; without one, a new project is in Rust (intentspec.js).
      ...(language ? { language } : {}),
      // Merged only by a person: built from a suggestion that came from the web (adapt.js).
      ...(personMerges === true ? { personMerges: true } : {}),
      // Its intent file (intentspec.js): what it is judged on, id by id, and the language asked for (null: the default).
      ...(found ? { intentSpec: this.withEvidence({ ...spec, language, chosen: null, accepted: null, ...this.l2For(spec, source) }, '', []) } : {}),
    };
    // A project with a level of its own (autonomy.js, set from its track record): its new agents get it when none is named.
    const own = plainTask && !asked ? autonomySettings(this.config).projects[projectOf(agent).name] : null;
    if (own && own !== level) {
      agent.autonomy = own !== 'ask' ? { level: own, log: [], seen: {} } : null;
      if (acceptance === undefined || acceptance === null) agent.acceptance = (own !== 'ask' ? true : this.config.acceptance) ? { status: 'writing', wait: true, points: [] } : null;
    }
    // Snippets (snippets.js): your saved text, ticked or set for its project, at the end of the
    // request. Those set by themselves only on agents you start, not the assistant's, a big task's or a trigger's.
    if (plainTask && this.snippets && (snippets != null || (!startedBy && !trigger))) {
      const add = this.snippets.pick(this.projectInfo(agent), snippets);
      if (add.list.length) {
        agent.intent = `${agent.intent}\n\n${add.text}`;
        agent.snippets = add.list.map((x) => x.name);
      }
    }
    // Ways of thinking (lenses.js), ticked or set in config for agents you start: in its instructions.
    if (plainTask) {
      const keys = cleanLenses(lenses ?? (!startedBy && !trigger ? this.config.lenses : null));
      if (keys.length) agent.lenses = keys;
    }
    // The PR a reviewer reviews isn't its own: it stays "mentioned", so landing and the rest leave it alone.
    for (const pr of refs.prs) agent.prs[pr.url] = { ...pr, source: pr.url === agent.reviewing?.url ? 'mentioned' : 'intent' };
    for (const bug of refs.bugs) agent.bugs[bug.key] = { ...bug, source: 'intent' };
    // A request that starts with an issue link: describe it by the issue's summary (fetched below),
    // and until then by the words after the link.
    const issue = leadingIssue(intent);
    if (issue) agent.synopsis = { text: wordsAfterLink(intent), source: 'request', key: issue.key };
    // Modules where speed matters that the request names: benchmarked (benchmarks.js).
    const named = this.benchModules?.forIssue(agent) ?? [];
    if (named.length) agent.benchModules = named.map((m) => m.path);
    if (attach && (attach.skills.length || Object.keys(attach.servers).length)) agent.attached = writeAttach(agent.id, attach);
    this.store.put(agent);
    if (agent.intentSpec?.l2?.pending) this.l2Sources.set(agent.id, { text: source, file: spec.file });
    if (agent.intentSpec?.l2?.ok) this.copyL2Report(agent.id);
    this.registerProject(agent);
    this.changed(agent);
    this.writeIntent(agent.id);
    if (issue) this.fetchSynopsis(agent.id).catch(() => {});

    this.plugins.emit('agent.created', { agent: this.auditView(agent) });
    this.prepare(agent, { start, workspace }).catch(() => {});
    // Planning only makes sense while there is a clone to wait for.
    if (plan && agent.repo && git.isRemoteUrl(agent.repo)) {
      try {
        this.startPlanning(agent.id);
      } catch {}
    }
    return this.view(agent);
  }

  /** Fetch the summary of the issue an agent's request starts with; it becomes its description. */
  async fetchSynopsis(ref) {
    const agent = this.store.get(this.store.resolve(ref)?.id ?? ref);
    const issue = agent && leadingIssue(agent.intent);
    if (!issue) return null;
    const fields = await issueFields(issue, this.jiraOptions ?? {});
    const summary = fields?.summary ?? null;
    const cur = this.store.get(agent.id);
    // Its components and labels may name modules to benchmark.
    if (cur && fields) {
      const mods = this.benchModules?.forIssue(cur, { components: fields.components, labels: fields.labels }) ?? [];
      if (mods.length) this.addBenchModules(cur.id, mods);
    }
    if (!summary || !cur) return null;
    const bug = cur.bugs?.[issue.key];
    this.patch(cur.id, {
      synopsis: { text: summary, source: 'jira', key: issue.key },
      ...(bug && !bug.title ? { bugs: { ...cur.bugs, [issue.key]: { ...bug, title: summary } } } : {}),
    });
    this.writeIntent(cur.id);
    return summary;
  }

  /** The Jira issue (or other tracker key) an agent works on, or null. */
  /** Its ticket: { key, url, title }, or null. */
  issueOf(agent) {
    return agent ? issueOf({ ...agent, bugs: Object.values(agent.bugs ?? {}) }) : null;
  }

  issueKey(agent) {
    return agent ? issueOf({ ...agent, bugs: Object.values(agent.bugs ?? {}) })?.key ?? null : null;
  }

  /**
   * More modules for an agent to benchmark ([{ path, dir, existing }], benchmarks.js). A running
   * agent is told now; one not started yet gets them with its instructions. `asked`: it said it was
   * done without them.
   */
  addBenchModules(id, modules, { asked = false } = {}) {
    const agent = this.store.get(id);
    if (!agent) return null;
    const have = new Set(agent.benchModules ?? []);
    const fresh = modules.filter((m) => !have.has(m.path));
    if (!fresh.length && !asked) return null;
    this.patch(id, {
      benchModules: [...have, ...fresh.map((m) => m.path)],
      ...(asked ? { benchAsked: [...new Set([...(agent.benchAsked ?? []), ...modules.map((m) => m.path)])] } : {}),
    });
    for (const m of modules) fs.mkdirSync(m.dir, { recursive: true });
    const { md, json } = this.benchFiles(id);
    if (asked) this.tell(id, askMessage(md, json, modules), { source: 'benchmarks' });
    else if (this.runtimes.get(id)?.pty && fresh.length) this.tell(id, `This issue is about ${fresh.map((m) => m.path || 'the repository').join(', ')}, where speed matters. ${moduleBenchPrompt(md, json, fresh)}`, { source: 'benchmarks' });
    return this.view(this.store.get(id));
  }

  /** Where an agent writes its benchmark results: BENCHMARK.md and BENCH.json in its brief folder. */
  benchFiles(id) {
    fs.mkdirSync(briefDir(id), { recursive: true });
    const dir = fs.realpathSync(briefDir(id));
    return { md: path.join(dir, path.basename(benchPath(id))), json: path.join(dir, path.basename(resultsPath(id))) };
  }

  /** INTENT.md for a task agent: the request as given and where it came from (see brief.js). */
  writeIntent(id) {
    const agent = this.store.get(id);
    if (!agent || NO_REPO.has(agent.kind)) return;
    try {
      fs.mkdirSync(briefDir(id), { recursive: true });
      fs.writeFileSync(intentPath(id), intentMarkdown(agent));
    } catch {}
  }

  /** One of an agent's intent, spec and plan files. */
  specDoc(ref, name) {
    const agent = this.mustGet(ref);
    if (!['intent', 'spec', 'plan', 'designdoc', 'benchmark', 'debug', 'reverse', 'security'].includes(name)) throw Object.assign(new Error('Unknown file (intent, spec, plan, designdoc, benchmark, debug, reverse or security)'), { status: 400 });
    return readSpecDoc(agent.id, name) ?? { name, markdown: null };
  }

  /**
   * Debug: ask the agent to investigate something in its session and keep a report (DEBUG.md) with
   * diagrams of the code path and data flow, findings and recommended fixes. `question`: what to
   * debug, or a follow-up once there is a report. `fix`: apply the report's fixes (which ones, in
   * words; true for the ones it recommends). The message waits in the agent's queue like any other.
   */
  debug(ref, { question = '', fix = null } = {}) {
    const agent = this.mustGet(ref);
    if (!agent.workdir || agent.status === 'preparing') throw Object.assign(new Error('The agent has no folder to debug in yet'), { status: 409 });
    const q = String(question ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    const has = Boolean(readSpecDoc(agent.id, 'debug')?.markdown?.trim());
    if (fix && !has) throw Object.assign(new Error('There is no debug report yet: say what to debug first'), { status: 409 });
    if (!fix && q.length < 3) throw Object.assign(new Error('Say what to debug'), { status: 400 });
    fs.mkdirSync(briefDir(agent.id), { recursive: true });
    const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(debugPath(agent.id)));
    const which = fix === true ? '' : String(fix ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
    this.tell(agent.id, fix ? debugFixPrompt(file, which) : debugPrompt(file, q, { again: has }), { source: 'debug' });
    // What was asked, newest last, for the Debug tab.
    const asks = [...(agent.debug?.asks ?? []), { text: fix ? `Apply fixes${which ? `: ${which}` : ''}` : q, kind: fix ? 'fix' : has ? 'follow-up' : 'debug', at: now() }].slice(-20);
    return this.view(this.patch(agent.id, { debug: { asks, startedAt: agent.debug?.startedAt ?? now() } }));
  }

  /**
   * Security audit: ask the agent to audit the code in its session and keep a report
   * (SECURITY-AUDIT.md): the attack surface, findings by severity with evidence, each checked a
   * second time before it is listed, what was found sound and what was not covered. `question`:
   * what to audit (nothing: the whole project), or a follow-up once there is a report. `fix`: fix
   * the report's findings (which ones, in words; true for the verified ones). Waits in the queue.
   */
  security(ref, { question = '', fix = null } = {}) {
    const agent = this.mustGet(ref);
    if (!agent.workdir || agent.status === 'preparing') throw Object.assign(new Error('The agent has no folder to audit yet'), { status: 409 });
    const q = String(question ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    const has = Boolean(readSpecDoc(agent.id, 'security')?.markdown?.trim());
    if (fix && !has) throw Object.assign(new Error('There is no audit report yet: start the audit first'), { status: 409 });
    if (!fix && has && q.length < 3) throw Object.assign(new Error('Say what to look at next'), { status: 400 });
    fs.mkdirSync(briefDir(agent.id), { recursive: true });
    const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(securityPath(agent.id)));
    const which = fix === true ? '' : String(fix ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
    this.tell(agent.id, fix ? securityFixPrompt(file, which) : securityPrompt(file, q, { again: has }), { source: 'security' });
    const asks = [...(agent.security?.asks ?? []), { text: fix ? `Fix findings${which ? `: ${which}` : ''}` : q || 'The whole project', kind: fix ? 'fix' : has ? 'follow-up' : 'audit', at: now() }].slice(-20);
    return this.view(this.patch(agent.id, { security: { ...agent.security, asks, startedAt: agent.security?.startedAt ?? now() } }));
  }

  /**
   * Reverse engineer: ask the agent to work out how something in a target (an app's folder, a
   * binary, a website) works, with REA's tools, and keep a report (REVERSE.md) with diagrams, the
   * evidence, what could not be determined and a plan to build our own. `question`: what to
   * understand, or a follow-up once there is a report. `build`: build our own version from the
   * report (which part, in words; true for its plan). The message waits in the agent's queue.
   */
  reverse(ref, { target = '', question = '', build = null } = {}) {
    const agent = this.mustGet(ref);
    if (!agent.workdir || agent.status === 'preparing') throw Object.assign(new Error('The agent has no folder to work in yet'), { status: 409 });
    const q = String(question ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    const has = Boolean(readSpecDoc(agent.id, 'reverse')?.markdown?.trim());
    // The target as given the first time stands for the follow-ups.
    const t = String(target ?? '').replace(/\s+/g, ' ').trim().slice(0, 500) || agent.reverse?.target || '';
    if (build && !has) throw Object.assign(new Error('There is no report yet: say what to reverse engineer first'), { status: 409 });
    if (!build && q.length < 3) throw Object.assign(new Error('Say what you want to understand'), { status: 400 });
    if (!build && !t) throw Object.assign(new Error("Name the target: an app's folder, a binary's path, or a website's address"), { status: 400 });
    fs.mkdirSync(briefDir(agent.id), { recursive: true });
    const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(reversePath(agent.id)));
    const which = build === true ? '' : String(build ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
    this.tell(agent.id, build ? reverseBuildPrompt(file, which) : reversePrompt(file, { target: t, question: q, again: has }), { source: 'reverse' });
    const asks = [...(agent.reverse?.asks ?? []), { text: build ? `Build it${which ? `: ${which}` : ''}` : q, kind: build ? 'build' : has ? 'follow-up' : 'reverse', at: now() }].slice(-20);
    return this.view(this.patch(agent.id, { reverse: { ...agent.reverse, target: t, asks, startedAt: agent.reverse?.startedAt ?? now() } }));
  }

  /** The agent's sample demo page (HTML), once it has written one. */
  demoPage(ref) {
    const agent = this.mustGet(ref);
    let html = null;
    try {
      // Larger than the Markdown files: screenshots go in as data: URLs.
      if (fs.statSync(demoPath(agent.id)).size <= 5_000_000) html = fs.readFileSync(demoPath(agent.id), 'utf8');
    } catch {}
    if (!html) throw Object.assign(new Error('No demo page yet'), { status: 404 });
    return html;
  }

  /**
   * The codebase map of one project (its key, else the one with the most running agents): its
   * folders, and where each of its agents is changing and reading code now (codemap.js).
   */
  /**
   * The code map of a project (the one with the most going on, unless named). With `bugs`
   * ({ findings, hunts } of the bug hunts), it also has the bugs layer (codemap.js bugHeat).
   */
  async codeMap(projectKey, { bugs = null, speed = null } = {}) {
    const withCode = this.store.list().filter((a) => a.workdir && !NO_REPO.has(a.kind) && fs.existsSync(a.workdir));
    const groups = new Map();
    for (const a of withCode) {
      const p = this.projectInfo(a);
      if (!p) continue;
      const g = groups.get(p.key) ?? groups.set(p.key, { key: p.key, name: p.name, agents: [] }).get(p.key);
      g.agents.push(a);
    }
    const running = (g) => g.agents.filter((a) => this.runtimes.get(a.id)?.pty).length;
    const projects = [...groups.values()].sort((x, y) => running(y) - running(x) || y.agents.length - x.agents.length);
    const g = (projectKey && groups.get(projectKey)) || projects[0];
    const list = projects.map((p) => ({ key: p.key, name: p.name, agents: p.agents.length, running: running(p) }));
    if (!g) return { project: null, projects: list, map: buildMap({}) };
    // Running agents, and closed ones with changes not yet merged.
    const shown = g.agents.filter((a) => this.runtimes.get(a.id)?.pty || Object.keys(this.changeSets.get(a.id)?.files ?? {}).length);
    const root = shown.find((a) => a.sourceDir && fs.existsSync(a.sourceDir))?.sourceDir ?? (shown[0] ?? g.agents[0]).workdir;
    const files = await this.repoFiles(root);
    const agents = shown.map((a) => {
      const rt = this.runtimes.get(a.id);
      let touched = {};
      try {
        touched = rt?.pty ? touchedFiles(engineOf(a).sessionFile(a.workdir, a.sessionId), a.workdir) : {};
      } catch {}
      return { id: a.id, name: a.name, busy: rt?.busy, attention: rt?.attention, changed: this.changeSets.get(a.id)?.files ?? {}, touched };
    });
    const out = { project: { key: g.key, name: g.name }, projects: list, map: buildMap({ files, agents }) };
    // The Speed view: modules to benchmark and their issues' numbers (benchmarks.js).
    if (speed) out.speed = speed.speed(g.key);
    if (bugs) {
      // Hunts and findings name the project by its shortcut.
      const mine = (shortcut) => this.resolveProject(shortcut)?.key === g.key;
      const hunts = (bugs.hunts ?? []).filter((h) => mine(h.project));
      out.project.shortcut = Object.values(this.store.data.projects ?? {}).find((p) => p.key === g.key)?.shortcut ?? null;
      out.heat = bugHeat({
        files,
        findings: (bugs.findings ?? []).filter((f) => mine(f.project)),
        churn: await this.churn(root),
        hunts: hunts.map((h) => ({ path: h.path, focus: h.focus, covered: h.covered ?? [], ran: (h.runs ?? []).some((r) => r.status === 'done') })),
      });
    }
    return out;
  }

  /** The project, its agents and the agent folder the design is read from (layers.js). */
  designSource(projectKey, agentId) {
    const withCode = this.store.list().filter((a) => a.workdir && !NO_REPO.has(a.kind) && fs.existsSync(a.workdir));
    const groups = new Map();
    for (const a of withCode) {
      const p = this.projectInfo(a);
      if (!p) continue;
      (groups.get(p.key) ?? groups.set(p.key, { key: p.key, name: p.name, agents: [] }).get(p.key)).agents.push(a);
    }
    const running = (g) => g.agents.filter((a) => this.runtimes.get(a.id)?.pty).length;
    const projects = [...groups.values()].sort((x, y) => running(y) - running(x) || y.agents.length - x.agents.length);
    const picked = agentId ? withCode.find((a) => a.id === agentId) : null;
    const g = (picked && groups.get(this.projectInfo(picked)?.key)) || (projectKey && groups.get(projectKey)) || projects[0] || null;
    const list = projects.map((p) => ({ key: p.key, name: p.name, agents: p.agents.length, running: running(p) }));
    if (!g) return { g: null, list };
    const agent = picked && g.agents.includes(picked) ? picked : null;
    const from = agent ?? [...g.agents].sort((x, y) => Date.parse(y.activeAt ?? y.createdAt) - Date.parse(x.activeAt ?? x.createdAt))[0];
    return { g, list, agent, from };
  }

  /**
   * Design layers (layers.js) of a project's code, read from an agent's folder (the shared clone may
   * have no files checked out): the boxes inside `at`, with the agent's changes and what depends on
   * them marked when `agentId` is given. The graph is built again only when the folder changed.
   * at null: where the agent's changes are (the folder holding them all).
   */
  async codeLayers(projectKey, { agentId = null, at = '' } = {}) {
    const { g, list, agent, from } = this.designSource(projectKey, agentId);
    if (!g) return { project: null, projects: list, agents: [], layer: null };
    if (agent) await this.updateChanges(agent);
    const graph = await this.designGraph(from.workdir);
    const churn = {};
    for (const c of await this.churn(from.workdir)) for (const f of c) churn[f] = (churn[f] ?? 0) + 1;
    const changed = agent ? Object.keys(this.changeSets.get(agent.id)?.files ?? {}) : [];
    const spot = at === null ? commonFolder(changed.filter((f) => graph.files[f])) : String(at).replace(/^\/+|\/+$/g, '');
    // What the model wrote about this folder, if it has been described.
    const folder = graph.files[spot] ? '' : spot.split('#')[0];
    const saved = graph.files[spot] ? null : this.store.data.designNotes?.[`${g.key}\n${folder}`];
    const layer = layerView(graph, { at: spot, changed, churn, notes: saved });
    return {
      project: { key: g.key, name: g.name },
      projects: list,
      agents: g.agents.map((a) => ({ id: a.id, name: a.name, changed: Object.keys(this.changeSets.get(a.id)?.files ?? {}).length })).sort((x, y) => y.changed - x.changed),
      agent: agent?.id ?? null,
      from: { id: from.id, name: from.name },
      read: { files: Object.keys(graph.files).length, capped: graph.capped },
      describe: this.config.design?.ai !== false,
      notes: saved ? { summary: saved.summary, at: saved.at, by: saved.by, stale: saved.sig !== folderEntries(graph, folder).sig } : null,
      layer,
      requests: layer.kind === 'folder' ? await this.designRequestsAt(g.key, spot, { from, layer }) : [],
    };
  }

  /**
   * The design changes asked of agents at this layer, newest first, each change checked against
   * the asked agent's code now. With that agent's code shown, the arrows since the request too.
   */
  async designRequestsAt(projectKey, at, { from, layer }) {
    const mine = (this.store.data.designRequests ?? []).filter((r) => r.project === projectKey && r.at === at && !r.dismissed).slice(-3).reverse();
    const out = [];
    for (const r of mine) {
      const agent = this.store.get(r.agent.id);
      const graph = agent?.workdir && fs.existsSync(agent.workdir) ? await this.designGraph(agent.workdir) : null;
      const changes = r.changes.map((c) => ({ kind: c.kind, from: c.from.id, to: c.to?.id ?? null, words: changeWords(c), done: graph ? changeDone(graph, c, r.changes) : null }));
      const key = (e) => `${e.from}\n${e.to}`;
      const before = new Set(r.edgesBefore.map(key));
      const now = new Set(layer.edges.map(key));
      out.push({
        id: r.id,
        when: r.when,
        agent: { id: r.agent.id, name: agent?.name ?? r.agent.name, here: Boolean(graph) },
        changes,
        done: changes.filter((c) => c.done).length,
        // Arrows that came or went since the request, when the code shown is that agent's.
        since: from.id === r.agent.id ? { added: layer.edges.filter((e) => !before.has(key(e))).map(({ from: a, to: b }) => ({ from: a, to: b })), gone: r.edgesBefore.filter((e) => !now.has(key(e))) } : null,
      });
    }
    return out;
  }

  /**
   * Design changes drawn in the Design view, made a request to an agent: previewed (the text), or
   * sent (`text` as edited, else as written) to `to` (default: the agent whose code is shown) and
   * kept, so the view can show what of it the code now does.
   */
  async designRequest(projectKey, { agentId = null, at = '', changes, to = null, text = null, preview = false } = {}) {
    const { g, from } = this.designSource(projectKey, agentId);
    if (!g) throw Object.assign(new Error('No project with its code on this computer'), { status: 400 });
    const spot = String(at ?? '').replace(/^\/+|\/+$/g, '');
    const graph = await this.designGraph(from.workdir);
    const notes = this.store.data.designNotes?.[`${g.key}\n${spot.split('#')[0]}`] ?? null;
    const resolved = resolveChanges(graph, { at: spot, notes, changes });
    const group = spot.includes('#') ? layerView(graph, { at: spot, notes }).group?.name ?? null : null;
    const written = requestPrompt(graph, { project: g.name, at: spot, group, changes: resolved });
    if (preview) return { text: written, changes: resolved.map(changeWords) };
    const target = to ? g.agents.find((a) => a.id === to) : from;
    if (!target) throw Object.assign(new Error('Pick an agent of this project to send it to'), { status: 400 });
    const body = String(text ?? '').trim() || written;
    this.tell(target.id, body, { source: 'design' });
    // The arrows of this layer in the asked agent's code now, to show what came or went since.
    const theirs = target.workdir && fs.existsSync(target.workdir) ? await this.designGraph(target.workdir) : graph;
    const r = { id: crypto.randomUUID().slice(0, 8), project: g.key, at: spot, when: now(), agent: { id: target.id, name: target.name }, changes: resolved, edgesBefore: layerView(theirs, { at: spot, notes }).edges.map(({ from: a, to: b }) => ({ from: a, to: b })) };
    this.store.data.designRequests = [...(this.store.data.designRequests ?? []), r].slice(-100);
    this.store.save();
    return { request: { id: r.id }, agent: { id: target.id, name: target.name } };
  }

  /** A design request put away: no longer shown. */
  dismissDesignRequest(id) {
    const r = (this.store.data.designRequests ?? []).find((x) => x.id === id);
    if (!r) throw Object.assign(new Error('No such design request'), { status: 404 });
    r.dismissed = now();
    this.store.save();
    return { ok: true };
  }

  /**
   * Jump in at a box of the Design view: ask an agent about it, or start Debug there, with what the
   * box holds, what it uses and what uses it.
   */
  async designAsk(projectKey, { agentId = null, at = '', id, to = null, kind = 'ask', text = '' } = {}) {
    const { g, from } = this.designSource(projectKey, agentId);
    if (!g) throw Object.assign(new Error('No project with its code on this computer'), { status: 400 });
    const words = String(text ?? '').trim();
    if (words.length < 3) throw Object.assign(new Error(kind === 'debug' ? 'Say what to debug' : 'Say what to ask'), { status: 400 });
    const target = to ? g.agents.find((a) => a.id === to) : from;
    if (!target) throw Object.assign(new Error('Pick an agent of this project'), { status: 400 });
    const spot = String(at ?? '').replace(/^\/+|\/+$/g, '');
    const graph = await this.designGraph(from.workdir);
    const notes = this.store.data.designNotes?.[`${g.key}\n${spot.split('#')[0]}`] ?? null;
    const ctx = partContext(graph, { at: spot, notes, id: String(id ?? spot) });
    if (kind === 'debug') this.debug(target.id, { question: `${words} (In ${ctx.text})`.slice(0, 2000) });
    else this.tell(target.id, `${words}\n\n(Asked from the Design view, about ${ctx.text})`, { source: 'design' });
    return { agent: { id: target.id, name: target.name } };
  }

  /**
   * One folder of the design described by a model (one tool-less call with the names of its files,
   * what they define and the imports between them, not the code): what it is, a line on each entry,
   * and for a busy folder, its entries in named groups. Kept for the project until asked again.
   */
  async describeLayer(projectKey, { agentId = null, at = '' } = {}) {
    if (this.config.design?.ai === false) throw Object.assign(new Error('Describing the design is turned off ("design": { "ai": false } in config.json)'), { status: 400 });
    const { g, from } = this.designSource(projectKey, agentId);
    if (!g) throw Object.assign(new Error('No project with its code on this computer'), { status: 400 });
    const graph = await this.designGraph(from.workdir);
    const spot = String(at ?? '').replace(/^\/+|\/+$/g, '');
    const folder = graph.files[spot] ? spot.split('/').slice(0, -1).join('/') : spot.split('#')[0];
    const { entries, sig } = folderEntries(graph, folder);
    if (!entries.length) throw Object.assign(new Error('Nothing here to describe'), { status: 400 });
    const key = `${g.key}\n${folder}`;
    this.describing ??= new Map();
    if (!this.describing.has(key)) {
      const writer = this.writerFor(from);
      const run = this.oneShot(from, describePrompt(graph, { project: g.name, folder, entries }), { ...writer, timeoutMs: 300_000 })
        .then((text) => {
          const notes = notesFrom(parseJsonReply(text), entries);
          if (!notes.summary && !Object.keys(notes.purposes).length) throw new Error('The model gave no description');
          this.store.data.designNotes ??= {};
          this.store.data.designNotes[key] = { ...notes, sig, at: now(), by: [writer.engine.label, writer.model].filter(Boolean).join(' · ') };
          this.store.save();
        })
        .finally(() => this.describing.delete(key));
      this.describing.set(key, run);
    }
    await this.describing.get(key);
    return this.codeLayers(g.key, { agentId, at: spot });
  }

  /**
   * The logical view (logical.js) of a project's code: its components and the links between them
   * that imports don't show (HTTP routes called, programs run, files, outside services), the data
   * each carries once a model has named it, an agent's changes lit up.
   */
  async logicalLayer(projectKey, { agentId = null, feature = null } = {}) {
    const { g, list, agent, from } = this.designSource(projectKey, agentId);
    if (!g) return { project: null, projects: list, agents: [], view: null };
    if (agent) await this.updateChanges(agent);
    const graph = await this.designGraph(from.workdir);
    const changed = agent ? Object.keys(this.changeSets.get(agent.id)?.files ?? {}) : [];
    const saved = this.store.data.logicalNotes?.[g.key] ?? null;
    const view = logicalView(graph, { notes: saved, changed, features: featureList(graph), flow: feature ? (compOf) => featureFlow(graph, feature, { compOf }) : null });
    const impact = agent && changed.length ? await this.logicalImpact(agent, graph, saved).catch(() => null) : null;
    // Following a feature the agent changed: its steps marked.
    if (view.flow && impact) view.flow.changes = impact.features.find((f) => f.key === view.flow.key) ?? null;
    return {
      project: { key: g.key, name: g.name },
      projects: list,
      agents: g.agents.map((a) => ({ id: a.id, name: a.name, changed: Object.keys(this.changeSets.get(a.id)?.files ?? {}).length })).sort((x, y) => y.changed - x.changed),
      agent: agent?.id ?? null,
      from: { id: from.id, name: from.name },
      read: { files: Object.keys(graph.files).length, capped: graph.capped },
      describe: this.config.design?.ai !== false,
      notes: saved ? { summary: saved.summary, at: saved.at, by: saved.by, stale: saved.sig !== logicalSig(graph) } : null,
      view,
      impact,
      requests: await this.logicalRequestsOf(g.key),
      rules: this.archRules(g.key),
      // Links that break a rule now, and those the agent's changes add.
      broken: ruleBreaks(this.archRules(g.key), view.edges),
      brokenByAgent: impact ? ruleBreaks(this.archRules(g.key), impact.links.added) : [],
    };
  }

  /** A project's architecture rules (archrules.js). */
  archRules(projectKey) {
    return this.store.data.archRules?.[projectKey] ?? [];
  }

  /** Sets a project's architecture rules, as you write them in Architecture → Logical. */
  setArchRules(projectKey, rules) {
    const { g } = this.designSource(projectKey, null);
    if (!g || g.key !== projectKey) throw Object.assign(new Error('No project with its code on this computer'), { status: 404 });
    const clean = cleanRules(rules);
    this.store.data.archRules ??= {};
    if (clean.length) this.store.data.archRules[g.key] = clean;
    else delete this.store.data.archRules[g.key];
    this.store.save();
    console.log(`[agentmgr] architecture rules: ${g.name}: ${clean.length}`);
    return { rules: clean };
  }

  /**
   * When an agent says it is done: links its changes add that break its project's architecture
   * rules are told to it, once per set of breaks, and kept on it to show.
   */
  async checkArchRules(agent) {
    const project = this.projectInfo(agent);
    const rules = project ? this.archRules(project.key) : [];
    const cur = this.store.get(agent.id);
    if (!cur || !cur.workdir || !fs.existsSync(cur.workdir)) return null;
    if (!rules.length) {
      if (cur.archBreaks) this.patch(cur.id, { archBreaks: null });
      return null;
    }
    await this.updateChanges(cur, { force: true });
    const notes = this.store.data.logicalNotes?.[project.key] ?? null;
    const impact = await this.logicalImpact(cur, await this.designGraph(cur.workdir), notes);
    const breaks = impact ? ruleBreaks(rules, impact.links.added) : [];
    const sig = breaks.map((b) => b.rule).sort().join(',');
    if (!breaks.length) {
      if (cur.archBreaks) this.patch(cur.id, { archBreaks: null });
      return [];
    }
    if (cur.archBreaks?.sig === sig) return breaks;
    const names = Object.fromEntries(rules.map((r) => [r.id, `${r.fromName} → ${r.toName}`]));
    this.patch(cur.id, { archBreaks: { sig, at: now(), breaks: breaks.map((b) => ({ ...b, name: names[b.rule] })) } });
    console.log(`[agentmgr] architecture rules: ${cur.name} breaks ${breaks.map((b) => names[b.rule]).join(', ')}`);
    this.tell(cur.id, breakMessage(rules, breaks), { source: 'architecture' });
    return breaks;
  }

  /**
   * What an agent's change does at the level of features and components: compared with its code at
   * its base. Kept until its code or the components change.
   */
  async logicalImpact(agent, graph, notes) {
    const before = await this.baseGraph(agent);
    if (!before) return null;
    this.impacts ??= new WeakMap();
    const hit = this.impacts.get(graph);
    if (hit?.before === before && hit.notes === notes?.at) return hit.impact;
    const impact = changeImpact(graph, before, { notes });
    this.impacts.set(graph, { before, notes: notes?.at, impact });
    return impact;
  }

  /** An agent's code as it was at its base: its changed files read from the base commit. Kept until its changes move. */
  async baseGraph(agent) {
    const cs = this.changeSets.get(agent.id);
    if (!cs?.baseSha || !agent.workdir) return null;
    this.baseGraphs ??= new Map();
    const key = `${agent.workdir}\n${cs.baseSha}\n${cs.sig}`;
    const hit = this.baseGraphs.get(agent.id);
    if (hit?.key === key) return hit.graph;
    const dir = agent.workdir;
    const opts = { cwd: dir, timeout: 30_000 };
    const changed = new Set(Object.keys(cs.files));
    const old = new Map();
    const wanted = designFiles([...changed]).slice(0, 400);
    for (let i = 0; i < wanted.length; i += 8) {
      await Promise.all(
        wanted.slice(i, i + 8).map((p) =>
          git
            .run('git', ['show', `${cs.baseSha}:${p}`], { ...opts, trim: false })
            .then((text) => old.set(p, text.length <= LAYER_LIMITS.MAX_BYTES ? text : null))
            .catch(() => old.set(p, undefined)),
        ),
      );
    }
    // The files there now and those it removed; those it added were not there.
    const listed = (await git.run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], opts).catch(() => '')).split('\n').filter(Boolean);
    const then = [...new Set([...listed, ...changed])].filter((p) => !old.has(p) || old.get(p) !== undefined);
    const graph = this.graphOf(dir, then, (p) => (old.has(p) ? old.get(p) : readSource(dir, p)));
    this.baseGraphs.set(agent.id, { key, graph });
    if (this.baseGraphs.size > 10) this.baseGraphs.delete(this.baseGraphs.keys().next().value);
    return graph;
  }

  /**
   * What an agent's pull request changes at the level of features and components: the code at its
   * head commit against the commit where it branched from the branch it targets, both read from git
   * (not the folder, which may hold more). Kept per head commit and the project's components.
   */
  async prImpact(ref, url) {
    const agent = this.mustGet(ref);
    // Its own pull requests, or the one a reviewer agent reviews.
    const prs = Object.values(agent.prs ?? {}).filter((p) => p.source !== 'mentioned' || p.url === agent.reviewing?.url);
    const pr = url ? prs.find((p) => p.url === url) : (prs.find((p) => p.url === agent.reviewing?.url) ?? prs.find((p) => p.state === 'OPEN'));
    if (!pr) throw Object.assign(new Error(url ? 'That pull request is not on this agent' : 'This agent has no open pull request'), { status: 404 });
    const dir = agent.workdir;
    if (!dir || !fs.existsSync(dir)) throw Object.assign(new Error('Its folder is gone'), { status: 400 });
    if (!pr.head) throw Object.assign(new Error("GitHub hasn't said which commit it is at yet"), { status: 400 });
    const opts = { cwd: dir, timeout: 30_000 };
    const project = this.projectInfo(agent);
    const notes = (project && this.store.data.logicalNotes?.[project.key]) ?? null;
    const rules = project ? this.archRules(project.key) : [];
    const key = `${pr.head}\n${notes?.at ?? ''}\n${rules.map((r) => r.id).join(',')}`;
    this.prImpacts ??= new Map();
    const hit = this.prImpacts.get(pr.url);
    if (hit?.key === key) return hit.out;
    if (!(await git.run('git', ['cat-file', '-e', `${pr.head}^{commit}`], opts).then(() => true, () => false))) {
      // Someone else's pull request may be on a fork: its head is under pull/N/head.
      if (pr.url === agent.reviewing?.url) await git.run('git', ['fetch', 'origin', `pull/${agent.reviewing.number}/head`], { ...opts, timeout: 60_000 }).catch(() => {});
      else await git.fetch(dir).catch(() => {});
      if (!(await git.run('git', ['cat-file', '-e', `${pr.head}^{commit}`], opts).then(() => true, () => false))) throw Object.assign(new Error(`Its head commit ${pr.head.slice(0, 7)} is not in the agent's folder`), { status: 400 });
    }
    const target = pr.baseRefName ?? agent.baseRef?.split(' @ ')[0]?.replace(/^origin\//, '') ?? null;
    const tip = await git.resolveBase(dir, target).catch(() => null);
    const base = tip ? await git.run('git', ['merge-base', pr.head, tip.sha], opts).catch(() => null) : null;
    if (!base) throw Object.assign(new Error(`Couldn't find where it branched from ${target ?? 'its base'}`), { status: 400 });
    const listed = (await git.run('git', ['ls-tree', '-r', '--name-only', pr.head], { ...opts, trim: false })).split('\n').filter(Boolean);
    const changed = new Set((await git.run('git', ['diff', '--name-only', '--no-renames', base, pr.head], opts)).split('\n').filter(Boolean));
    const max = LAYER_LIMITS.MAX_BYTES;
    const wanted = designFiles([...new Set([...listed, ...changed])]);
    const read = new Set(wanted);
    const nowText = await git.readAt(dir, wanted.map((p) => `${pr.head}:${p}`), { max });
    const oldText = await git.readAt(dir, wanted.filter((p) => changed.has(p)).map((p) => `${base}:${p}`), { max });
    const at = (m, sha, p) => (m.has(`${sha}:${p}`) ? m.get(`${sha}:${p}`) : undefined);
    const graphNow = this.graphOf(dir, listed, (p) => at(nowText, pr.head, p) ?? null);
    // Before: the same files, with those it changed as they were (those it added weren't there).
    const then = [...new Set([...listed, ...changed])].filter((p) => !changed.has(p) || !read.has(p) || at(oldText, base, p) !== undefined);
    const graphThen = this.graphOf(dir, then, (p) => (changed.has(p) ? at(oldText, base, p) : at(nowText, pr.head, p)) ?? null);
    const out = {
      pr: { url: pr.url, number: pr.number ?? null, title: pr.title ?? null, head: pr.head },
      base: { ref: target ?? tip.ref, sha: base },
      files: changed.size,
      components: notes ? 'named' : 'folders',
      impact: changeImpact(graphNow, graphThen, { notes }),
    };
    // The features it changes that no test reaches (untested.js), with its tests as at its head.
    const keys = out.impact.features.filter((f) => f.how !== 'gone').map((f) => f.key);
    out.tests = { ...featureTests(graphNow, keys, (p) => at(nowText, pr.head, p) ?? null), changed: [...changed].filter(isTest).length };
    // Links it adds that break the project's architecture rules.
    out.broken = ruleBreaks(rules, out.impact.links.added).map((b) => {
      const r = rules.find((x) => x.id === b.rule);
      return { ...b, fromName: r.fromName, toName: r.toName, why: r.why };
    });
    this.prImpacts.set(pr.url, { key, out });
    if (this.prImpacts.size > 30) this.prImpacts.delete(this.prImpacts.keys().next().value);
    return out;
  }

  /** The PR's changes at the feature level posted on it as a comment, when you press Post. */
  async postPrImpact(ref, url) {
    const agent = this.mustGet(ref);
    if (agent.reviewing && (!url || url === agent.reviewing.url)) throw Object.assign(new Error("That's someone else's pull request: what goes on it is the review you post from Reviews"), { status: 400 });
    const r = await this.prImpact(agent.id, url);
    const body = `${impactMarkdown(r.impact, { from: `where it branched from \`${r.base.ref}\` (${r.base.sha.slice(0, 7)})`, tests: r.tests, broken: r.broken })}\n\n<sub>At ${r.pr.head.slice(0, 7)}.</sub>`;
    await git.run(ghBin(), ['pr', 'comment', r.pr.url, '--body', body], { cwd: agent.workdir, timeout: 60_000 });
    return { posted: true, url: r.pr.url };
  }

  /** The view of an agent's code, and a part of it a request is about (see impact.js requestPart). */
  async logicalPart(g, agent, target) {
    const graph = await this.designGraph(agent.workdir);
    const notes = this.store.data.logicalNotes?.[g.key] ?? null;
    const V = logicalView(graph, { notes, features: featureList(graph), flow: target.kind === 'feature' ? (compOf) => featureFlow(graph, target.key, { compOf }) : null });
    return { graph, V, part: requestPart(V, target, componentMap(graph, notes)) };
  }

  /**
   * A change asked about a feature, component or link of the Logical view: previewed (the text), or
   * sent (\`text\` as edited, else as written) to \`to\` (default: the agent whose code is shown) and
   * kept, with the functions it covers then, to show what changed in them since.
   */
  async logicalRequest(projectKey, { agentId = null, target, words = '', to = null, text = null, preview = false } = {}) {
    const { g, from } = this.designSource(projectKey, agentId);
    if (!g) throw Object.assign(new Error('No project with its code on this computer'), { status: 400 });
    const t = target && typeof target === 'object' ? target : {};
    const clean = t.kind === 'feature' ? { kind: 'feature', key: String(t.key ?? '') } : t.kind === 'box' ? { kind: 'box', id: String(t.id ?? '') } : t.kind === 'edge' ? { kind: 'edge', from: String(t.from ?? ''), to: String(t.to ?? '') } : null;
    if (!clean) throw Object.assign(new Error('Say what the change is about: a feature, a component or a link'), { status: 400 });
    const said = String(words ?? '').trim().slice(0, 4000);
    if (said.length < 3 && !String(text ?? '').trim()) throw Object.assign(new Error('Say what should change'), { status: 400 });
    const { V, part } = await this.logicalPart(g, from, clean);
    if (!part) throw Object.assign(new Error('That is not in the code any more'), { status: 400 });
    const written = logicalRequestPrompt(V, part, { project: g.name, words: said });
    if (preview) return { text: written };
    const target2 = to ? g.agents.find((a) => a.id === to) : from;
    if (!target2) throw Object.assign(new Error('Pick an agent of this project to send it to'), { status: 400 });
    const body = String(text ?? '').trim() || written;
    // What it covers in the asked agent's code, to show what changed there since.
    const theirs = target2.workdir && fs.existsSync(target2.workdir) ? await this.logicalPart(g, target2, clean) : null;
    this.tell(target2.id, body, { source: 'logical' });
    const r = { id: crypto.randomUUID().slice(0, 8), project: g.key, target: clean, title: part.short, words: said.slice(0, 300), when: now(), agent: { id: target2.id, name: target2.name }, snap: theirs?.part ? requestSnapshot(theirs.graph, theirs.part) : {} };
    this.store.data.logicalRequests = [...(this.store.data.logicalRequests ?? []), r].slice(-100);
    this.store.save();
    return { request: { id: r.id }, agent: { id: target2.id, name: target2.name } };
  }

  /** The changes asked from the Logical view of a project, newest first, each with what changed in what it covers since. */
  async logicalRequestsOf(projectKey) {
    const mine = (this.store.data.logicalRequests ?? []).filter((r) => r.project === projectKey && !r.dismissed).slice(-3).reverse();
    const g = { key: projectKey };
    const out = [];
    for (const r of mine) {
      const agent = this.store.get(r.agent.id);
      const here = Boolean(agent?.workdir && fs.existsSync(agent.workdir));
      let since = null;
      let gone = false;
      if (here) {
        // Kept until its code or the components change (the view asks every few seconds).
        const graph = await this.designGraph(agent.workdir);
        this.requestSince ??= new WeakMap();
        const seen = this.requestSince.get(graph) ?? this.requestSince.set(graph, new Map()).get(graph);
        const key = `${r.id}\n${this.store.data.logicalNotes?.[projectKey]?.at ?? ''}`;
        if (!seen.has(key)) {
          const { part } = await this.logicalPart(g, agent, r.target);
          const c = part ? snapshotCompared(r.snap, requestSnapshot(graph, part)) : null;
          seen.set(key, c ? { since: { changed: c.changed.length, new: c.new.length, gone: c.gone.length, names: [...c.changed, ...c.new].slice(0, 8).map((k) => k.split('#').pop()) }, gone: false } : { since: null, gone: true });
        }
        ({ since, gone } = seen.get(key));
      }
      out.push({ id: r.id, when: r.when, target: r.target, title: r.title, words: r.words, agent: { id: r.agent.id, name: agent?.name ?? r.agent.name, here }, since, gone });
    }
    return out;
  }

  /** A Logical view request put away: no longer shown. */
  dismissLogicalRequest(id) {
    const r = (this.store.data.logicalRequests ?? []).find((x) => x.id === id);
    if (!r) throw Object.assign(new Error('No such request'), { status: 404 });
    r.dismissed = now();
    this.store.save();
    return { ok: true };
  }

  /**
   * The project's files grouped into named components by a model (one tool-less call with the
   * names of its parts, what they define and the links the code shows, not the code), with what
   * data each link carries. Kept for the project until asked again.
   */
  async describeLogical(projectKey, { agentId = null, feature = null } = {}) {
    if (this.config.design?.ai === false) throw Object.assign(new Error('Describing the design is turned off ("design": { "ai": false } in config.json)'), { status: 400 });
    const { g, from } = this.designSource(projectKey, agentId);
    if (!g) throw Object.assign(new Error('No project with its code on this computer'), { status: 400 });
    const graph = await this.designGraph(from.workdir);
    if (!Object.keys(graph.files).length) throw Object.assign(new Error('No source files to describe'), { status: 400 });
    this.describing ??= new Map();
    const key = `${LOGICAL_HEAD}\n${g.key}`;
    if (!this.describing.has(key)) {
      const writer = this.writerFor(from);
      const run = this.oneShot(from, logicalPrompt(graph, { project: g.name, features: featureLines(graph) }), { ...writer, timeoutMs: 300_000 })
        .then((text) => {
          const notes = logicalNotesFrom(parseJsonReply(text), graph, { featureKeys: featureList(graph).map((f) => f.key) });
          if (!notes.components.length) throw new Error('The model gave no components');
          this.store.data.logicalNotes ??= {};
          this.store.data.logicalNotes[g.key] = { ...notes, sig: logicalSig(graph), at: now(), by: [writer.engine.label, writer.model].filter(Boolean).join(' · ') };
          this.store.save();
        })
        .finally(() => this.describing.delete(key));
      this.describing.set(key, run);
    }
    await this.describing.get(key);
    return this.logicalLayer(g.key, { agentId, feature });
  }

  /** The import graph of the code in a folder, kept until its commit or working files change. */
  async designGraph(dir) {
    this.designGraphs ??= new Map();
    const opts = { cwd: dir, timeout: 30_000 };
    const [head, status] = await Promise.all([git.run('git', ['rev-parse', 'HEAD'], opts).catch(() => ''), git.run('git', ['status', '--porcelain', '--untracked-files=all'], { ...opts, trim: false }).catch(() => '')]);
    // A file changed again shows the same status: its size and time tell.
    const stamps = status
      .split('\n')
      .filter(Boolean)
      .slice(0, 500)
      .map((l) => {
        try {
          const st = fs.statSync(path.join(dir, l.slice(3).split(' -> ').pop().replace(/^"|"$/g, '')));
          return `${st.size}:${st.mtimeMs}`;
        } catch {
          return '-';
        }
      });
    const key = `${head}\n${status}\n${stamps.join(',')}`;
    const hit = this.designGraphs.get(dir);
    if (hit?.key === key) return hit.graph;
    const listed = (await git.run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], opts).catch(() => '')).split('\n').filter(Boolean);
    const graph = this.graphOf(dir, listed, (p) => readSource(dir, p));
    this.designGraphs.set(dir, { key, graph });
    if (this.designGraphs.size > 20) this.designGraphs.delete(this.designGraphs.keys().next().value);
    return graph;
  }

  /** The design graph of the files listed in a folder, each read by textOf(path) (its text, or null). */
  graphOf(dir, listed, textOf) {
    const wanted = designFiles(listed);
    const sources = wanted.map((p) => ({ path: p, text: textOf(p) }));
    const readJson = (f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      } catch {
        return null;
      }
    };
    const goModules = [];
    for (const f of listed.filter((x) => /(^|\/)go\.mod$/.test(x) && !/(^|\/)(vendor|node_modules)\//.test(x)).slice(0, 50)) {
      try {
        const module = fs.readFileSync(path.join(dir, f), 'utf8').match(/^module\s+(\S+)/m)?.[1];
        if (module) goModules.push({ dir: f.split('/').slice(0, -1).join('/'), module });
      } catch {}
    }
    const graph = addFlows(addLinks(buildGraph(sources, { goModules, pkgJson: readJson('package.json') }), sources), sources);
    graph.capped = wanted.length >= LAYER_LIMITS.MAX_FILES;
    return graph;
  }

  /**
   * The issues agents work on, for the summary: one row per agent, with each issue's Jira status
   * (fetched a few at a time, kept five minutes).
   */
  async issues(proposed = [], actions = {}) {
    const views = this.store.list().map((a) => this.view(a));
    this.jiraCache ??= new Map();
    // Open issues assigned to you (kept two minutes); their fields stand in for a fetch each.
    if (this.jiraOff) this.assignedNow = [];
    else if (!this.assignedAt || Date.now() - this.assignedAt > 2 * 60_000) {
      const got = await (this.assignedFetch ?? assignedIssues)().catch(() => null);
      this.assignedAt = Date.now();
      if (got) this.assignedNow = got;
      else if (!loadJira().token) this.assignedNow = [];
      for (const i of got ?? []) this.jiraCache.set(i.key, { at: Date.now(), fields: { summary: i.summary, status: i.status, category: i.category, ...(i.synopsis ? { synopsis: i.synopsis } : {}) } });
    }
    const assigned = this.assignedNow ?? [];
    const rows = issueRows(views, new Map(), () => null, proposed, actions, assigned);
    const jira = new Map();
    const want = [];
    for (const r of rows) {
      if (jira.has(r.key)) continue;
      const hit = this.jiraCache.get(r.key);
      if (hit && Date.now() - hit.at < 5 * 60_000) jira.set(r.key, hit.fields);
      else if (r.url && want.length < 40) {
        let site = null;
        try {
          site = new URL(r.url).origin;
        } catch {}
        if (site) want.push({ key: r.key, site });
        jira.set(r.key, null);
      }
    }
    const opts = { ...this.jiraOptions };
    for (let i = 0; i < want.length; i += 4) {
      await Promise.all(
        want.slice(i, i + 4).map(async (w) => {
          const fields = await issueFields(w, opts).catch(() => null);
          this.jiraCache.set(w.key, { at: Date.now(), fields });
          jira.set(w.key, fields);
        }),
      );
    }
    for (const [k, v] of jira) if (!v) jira.delete(k);
    const j = loadJira();
    return { rows: issueRows(views, jira, (id, name) => readSpecDoc(id, name)?.markdown ?? null, proposed, actions, assigned), jira: { site: j.site, signedIn: Boolean(j.site && j.token), problem: j.site && j.token ? jiraProblem()?.reason ?? null : null } };
  }

  /** Every agent's design doc, for the Designs list. */
  designs() {
    const views = this.store.list().map((a) => this.view(a));
    return { rows: designRows(views, (id) => readSpecDoc(id, 'designdoc')?.markdown ?? null) };
  }

  /** A repository's tracked files, for the map (kept a few minutes). */
  /** The commits of the last 30 days, each as the files it changed (kept ten minutes). */
  async churn(dir) {
    this.churns ??= new Map();
    const hit = this.churns.get(dir);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.commits;
    const out = await git.run('git', ['log', '--since=30.days', '--name-only', '--format=%x01', '--no-renames', '-n', '2000'], { cwd: dir, timeout: 30_000 }).catch(() => '');
    const commits = out.split('\x01').map((c) => c.split('\n').filter(Boolean)).filter((c) => c.length);
    this.churns.set(dir, { at: Date.now(), commits });
    return commits;
  }

  async repoFiles(dir) {
    this.fileLists ??= new Map();
    const hit = this.fileLists.get(dir);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.files;
    // From the commit, not the index: the shared clone agents branch from may have no working copy.
    const out = await git.run('git', ['ls-tree', '-r', '--name-only', 'HEAD'], { cwd: dir, timeout: 30_000 }).catch(() => '');
    const files = out.split('\n').filter(Boolean);
    this.fileLists.set(dir, { at: Date.now(), files });
    return files;
  }

  /** Fill in summaries still missing (after Jira settings change); returns how many it found. */
  async refreshSynopses() {
    this.jiraCache?.clear();
    this.assignedAt = 0;
    let found = 0;
    for (const a of this.store.list()) {
      if (a.synopsis?.source === 'jira' || !leadingIssue(a.intent)) continue;
      if (await this.fetchSynopsis(a.id).catch(() => null)) found++;
    }
    return found;
  }

  prepare(agent, { start, workspace }) {
    const controller = new AbortController();
    const { signal } = controller;
    // Progress is transient: broadcast it, but don't rewrite state.json for every tick.
    let last = 0;
    const progress = (p) => {
      const cur = this.store.get(agent.id);
      if (!cur) return;
      const t = Date.now();
      if (t - last < 500 && p.percent !== 100 && cur.progress?.phase === p.phase) return;
      last = t;
      cur.progress = { ...p, at: new Date(t).toISOString() };
      this.changed(cur);
    };
    const done = (async () => {
      try {
        const ws = await (workspace ?? ((a, o) => this.prepareWorkspace(a, o)))(agent, { signal, progress });
        // Your l2 on its intent file, when it has not run on it yet: first, so the agent starts from its design (l2design.js).
        if (this.store.get(agent.id)?.intentSpec?.l2?.pending) {
          progress({ phase: 'Running l2 on the intent file' });
          await this.finishL2(agent.id);
        }
        progress({ phase: 'Reading git info' });
        const info = await git.gitInfo(ws.workdir);
        if (!this.store.get(agent.id)) return;
        this.patch(agent.id, {
          ...ws,
          repo: ws.repo || agent.repo || info?.remote || null,
          git: info,
          status: 'stopped',
          progress: null,
          setupInterrupted: undefined,
        });
        this.registerProject(this.store.get(agent.id));
        const rt = this.runtimes.get(agent.id);
        if (this.closing) return; // shutting down: it resumes on the next start (desired is kept)
        if (rt?.pty && rt.planning) this.maybeHandoff(agent.id).catch(() => {});
        else if (this.store.get(agent.id)?.desired === 'running') this.start(agent.id);
      } catch (err) {
        if (this.store.get(agent.id)) {
          this.patch(agent.id, { status: 'error', error: err.message, progress: null, setupInterrupted: undefined });
        }
        throw err;
      } finally {
        this.preparing.delete(agent.id);
      }
    })();
    this.preparing.set(agent.id, { controller, done });
    return done;
  }

  /** Re-run workspace setup for an agent whose setup failed or was interrupted. */
  retrySetup(ref) {
    const agent = this.mustGet(ref);
    if (agent.status !== 'error' || agent.workdir) {
      throw Object.assign(new Error('Only agents whose setup failed can be retried'), { status: 409 });
    }
    this.patch(agent.id, { status: 'preparing', error: null, desired: 'running' });
    this.prepare(agent, { start: true }).catch(() => {});
    // Bring back a planning session that a daemon restart interrupted.
    if (agent.planning && !agent.planning.handedOffAt && !this.runtimes.get(agent.id)?.pty) {
      try {
        this.startPlanning(agent.id);
      } catch {}
    }
    return this.view(agent);
  }

  withLock(key, fn) {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.locks.set(key, next);
    return next;
  }

  async prepareWorkspace(agent, { signal, progress = () => {} } = {}) {
    const { id, slug } = agent;
    const cloneOpts = (phase) => ({
      signal,
      filter: this.config.cloneFilter || undefined,
      onProgress: (p) => progress({ phase, ...p }),
    });
    // Its copy of the product is made when it is created; cut short by a restart, it is not made here (firstuse.js).
    if (agent.trying) throw new Error('A restart cut it short: have it tried again');
    if (agent.practicing) throw new Error('A restart cut it short');
    if (agent.kind === 'general') {
      fs.mkdirSync(paths.general, { recursive: true });
      return { workdir: paths.general };
    }
    if (agent.kind === 'assistant') {
      fs.mkdirSync(assistantDir(), { recursive: true });
      return { workdir: assistantDir() };
    }
    let repo = agent.repo;
    let dir = agent.requestedDir ? path.resolve(expandHome(agent.requestedDir)) : null;
    const branch = `agent/${slug}-${id}`;

    // A "repo" that is really a local path is treated as the folder.
    if (repo && !git.isRemoteUrl(repo)) {
      dir ??= path.resolve(expandHome(repo));
      repo = null;
    }

    if (repo && !dir) {
      // One shared clone per repo; each agent gets its own worktree + branch off it.
      const name = git.repoNameFromUrl(repo);
      const base = repoCacheDir(repo);
      if (this.locks.has(base)) progress({ phase: 'Waiting for another agent to finish cloning' });
      await this.withLock(base, async () => {
        signal?.throwIfAborted();
        // A clone interrupted by a crash or restart is unusable; start it over.
        if (fs.existsSync(base) && !(await git.isValidClone(base))) fs.rmSync(base, { recursive: true, force: true });
        if (!fs.existsSync(base)) {
          progress({ phase: 'Cloning' });
          await git.clone(repo, base, { ...cloneOpts('Cloning'), noCheckout: true });
        } else {
          progress({ phase: 'Fetching' });
          await git.fetch(base, { signal }).catch((err) => {
            if (err.cancelled) throw err;
          });
        }
      });
      const workdir = path.join(paths.workspaces, `${name}-${slug}-${id}`);
      let start;
      let spare = null;
      await this.withLock(base, async () => {
        signal?.throwIfAborted();
        progress({ phase: 'Checking out' });
        start = await git.resolveBase(base, agent.base);
        spare = agent.isolation === 'container' ? null : await this.claimSpare(base, start, workdir, branch);
        if (!spare) await git.addWorktree(base, workdir, branch, start.sha, cloneOpts('Checking out'));
      });
      const ready = await this.readyWorktree(agent, { workdir, checkout: null, spare, signal, progress });
      this.keepSpare(agent, base, null);
      return { workdir, sourceDir: base, branch, worktree: true, repo, baseRef: baseLabel(start), ready };
    }

    if (repo && dir && !fs.existsSync(dir)) {
      progress({ phase: 'Cloning' });
      await git.clone(repo, dir, cloneOpts('Cloning'));
      return { workdir: dir, repo };
    }

    if (!dir) {
      const workdir = path.join(paths.workspaces, `${slug}-${id}`);
      fs.mkdirSync(workdir, { recursive: true });
      return { workdir, repo };
    }

    fs.mkdirSync(dir, { recursive: true });
    // A worktree needs a git repo; for any other folder (the UI asks for worktrees by default) use it as is.
    if (agent.worktree && (await git.isGitRepo(dir))) {
      const top = await git.run('git', ['rev-parse', '--show-toplevel'], { cwd: dir });
      const workdir = path.join(paths.workspaces, `${path.basename(top)}-${slug}-${id}`);
      let start;
      let spare = null;
      await this.withLock(top, async () => {
        // Branch off the latest default branch (or the requested base), not whatever is checked out.
        if (await git.hasRemote(top)) {
          progress({ phase: 'Fetching' });
          await git.fetch(top, { signal }).catch((err) => {
            if (err.cancelled) throw err; // offline / no access: use the refs we already have
          });
        }
        start = await git.resolveBase(top, agent.base);
        progress({ phase: 'Checking out' });
        spare = agent.isolation === 'container' ? null : await this.claimSpare(top, start, workdir, branch);
        if (!spare) await git.addWorktree(top, workdir, branch, start.sha, cloneOpts('Checking out'));
      });
      const ready = await this.readyWorktree(agent, { workdir, checkout: top, spare, signal, progress });
      this.keepSpare(agent, top, top);
      return { workdir, sourceDir: top, branch, worktree: true, repo, baseRef: baseLabel(start), ready };
    }
    return { workdir: dir, repo, worktree: false };
  }

  // ------------------------------------------------------- ready worktrees (ready.js)

  /** The registered project an agent belongs to, or null. */
  projectEntry(agent) {
    const key = projectOf(agent).key;
    return Object.values(this.store.data.projects).find((p) => p.key === key) ?? null;
  }

  /**
   * Make a new worktree ready: copy from your checkout, then the project's setup command. One
   * handed over from those kept ready was made ready already; only changed lockfiles set it up
   * again. Never fails the agent: what went wrong is in its detail and its instructions.
   */
  async readyWorktree(agent, { workdir, checkout, spare, signal, progress }) {
    if (this.config.readyWorktrees === false) return null;
    const entry = this.projectEntry(agent);
    // In a container, what was installed here is for the wrong system.
    const setup = agent.isolation === 'container' ? null : entry?.setup || null;
    const log = path.join(paths.home, 'logs', `setup-${agent.id}.log`);
    fs.mkdirSync(path.dirname(log), { recursive: true });
    try {
      if (spare) {
        const r = { ...spare.ready, spare: true, at: now() };
        if (setup && !samePrint(spare.ready?.locks, lockPrint(workdir))) {
          progress({ phase: `Setting up: ${setup}` });
          r.setup = await runSetup(setup, workdir, { signal, log });
          r.locks = lockPrint(workdir);
        }
        return { ...r, summary: readySummary(r) };
      }
      const r = await makeReady({ workdir, checkout: agent.isolation === 'container' ? null : checkout, setup, signal, progress, log });
      const summary = readySummary(r);
      return summary ? { ...r, summary } : null;
    } catch (err) {
      if (err.cancelled || signal?.aborted) throw err;
      return { error: err.message, summary: `could not make it ready: ${err.message}`, at: now() };
    }
  }

  /** Hand over the worktree kept ready for `source`, moved to `start` on `branch`; null if none fits. */
  async claimSpare(source, start, workdir, branch) {
    const spares = (this.store.data.spares ??= {});
    const spare = spares[source];
    if (!spare?.readyAt || spare.ref !== start.ref || this.spareJobs?.has(source)) return null;
    delete spares[source];
    this.store.save();
    try {
      if (!fs.existsSync(spare.dir)) throw new Error('gone');
      fs.mkdirSync(path.dirname(workdir), { recursive: true });
      await git.run('git', ['worktree', 'move', spare.dir, workdir], { cwd: source });
      await git.run('git', ['checkout', '-q', '-f', '--no-track', '-B', branch, start.sha], { cwd: workdir });
      await git.run('git', ['branch', '-D', spare.branch], { cwd: source }).catch(() => {});
      return spare;
    } catch {
      await this.dropSpare(source, spare);
      if (fs.existsSync(workdir) && !(await git.isGitRepo(workdir).catch(() => false))) fs.rmSync(workdir, { recursive: true, force: true });
      return null;
    }
  }

  /** Remove a worktree kept ready (and its branch). */
  async dropSpare(source, spare) {
    if (this.store.data.spares?.[source] === spare) {
      delete this.store.data.spares[source];
      this.store.save();
    }
    await git.removeWorktree(source, spare.dir).catch(() => {});
    if (fs.existsSync(spare.dir)) fs.rmSync(spare.dir, { recursive: true, force: true });
    await git.run('git', ['worktree', 'prune'], { cwd: source }).catch(() => {});
    await git.run('git', ['branch', '-D', spare.branch], { cwd: source }).catch(() => {});
  }

  /**
   * With "keep one ready" on for the agent's project, make the next agent's worktree now, in the
   * background: checked out from the same base, copied and set up. Not while on hold.
   */
  keepSpare(agent, source, checkout) {
    const entry = this.projectEntry(agent);
    if (!entry?.spare || this.config.readyWorktrees === false || held() || this.closing || agent.isolation === 'container') return null;
    this.spareJobs ??= new Map();
    if (this.spareJobs.has(source) || this.store.data.spares?.[source]) return this.spareJobs.get(source) ?? null;
    const controller = new AbortController();
    const { signal } = controller;
    const tag = crypto.randomBytes(3).toString('hex');
    const spare = { dir: path.join(paths.workspaces, '.ready', `${path.basename(source)}-${tag}`), branch: `agentmgr/ready-${tag}`, project: entry.shortcut, ref: null, sha: null, readyAt: null, createdAt: now() };
    const job = (async () => {
      try {
        await this.withLock(source, async () => {
          const start = await git.resolveBase(source, agent.base);
          Object.assign(spare, { ref: start.ref, sha: start.sha });
          await git.addWorktree(source, spare.dir, spare.branch, start.sha, { signal });
        });
        (this.store.data.spares ??= {})[source] = spare;
        this.store.save();
        const log = path.join(paths.home, 'logs', `setup-ready-${tag}.log`);
        fs.mkdirSync(path.dirname(log), { recursive: true });
        spare.ready = await makeReady({ workdir: spare.dir, checkout, setup: entry.setup || null, signal, log });
        if (spare.ready.setup && !spare.ready.setup.ok) throw new Error(`${spare.ready.setup.command} failed`);
        spare.readyAt = now();
        this.store.save();
      } catch (err) {
        if (!signal.aborted) console.error(`[agentmgr] could not keep a worktree ready for ${entry.shortcut}: ${err.message}`);
        await this.dropSpare(source, spare);
      } finally {
        this.spareJobs.delete(source);
      }
    })();
    this.spareJobs.set(source, Object.assign(job, { controller, project: entry.shortcut }));
    return job;
  }

  /** Worktrees kept ready: half-made ones (a restart cut them short) removed, the rest kept. */
  async tidySpares() {
    for (const [source, spare] of Object.entries(this.store.data.spares ?? {})) {
      if (!spare.readyAt || !fs.existsSync(spare.dir) || !fs.existsSync(source)) await this.dropSpare(source, spare);
    }
  }

  /** What each project keeps ready, for its settings. */
  spareView(entry) {
    const found = Object.entries(this.store.data.spares ?? {}).find(([, x]) => x.project === entry.shortcut);
    const making = [...(this.spareJobs?.values() ?? [])].some((j) => j.project === entry.shortcut);
    if (found?.[1].readyAt) return { state: 'ready', since: found[1].readyAt, base: found[1].ref };
    return making || found ? { state: 'making' } : { state: 'none' };
  }

  // -------------------------------------------------------------- lifecycle

  /** Checks an agent against the hub's policies before it runs; a mode or model it never chose is filled in. */
  underOrgRules(agent) {
    if (!this.orgRules) return;
    const engine = engineOf(agent);
    const { mode, model } = this.orgRules.defaults({ engine: engine.id, modes: engine.permissionModes, mode: agent.permissionMode, model: agent.model });
    if ((mode ?? null) !== (agent.permissionMode ?? null) || (model ?? null) !== (agent.model ?? null)) agent = this.patch(agent.id, { permissionMode: mode ?? null, model: model ?? null });
    this.orgRules.check(agent, { args: engine.extraArgs(this.config) });
  }

  /**
   * Launch (or re-launch) claude for an agent. Resumes the current session if
   * its transcript exists; `fresh` starts a new session ID, `sessionId` switches
   * back to an earlier one.
   */
  start(ref, { fresh = false, sessionId } = {}) {
    const agent = this.mustGet(ref);
    if (this.closing) throw Object.assign(new Error('AI Agent Manager is shutting down'), { status: 503 });
    // Its session continues on the other machine; two copies of one conversation would diverge.
    if (agent.movedTo) throw Object.assign(new Error(`${agent.name} moved to ${agent.movedTo.machine}; it continues there`), { status: 409 });
    const live = this.runtimes.get(agent.id);
    if (!live?.pty) {
      this.plugins.check('agent.start', { agent: this.auditView(agent), fresh });
      this.plugins.emit('agent.starting', { agent: this.auditView(agent), fresh });
    }
    if (!live?.pty) this.underOrgRules(agent);
    if (live?.pty) {
      // "Start" on a planning session whose workspace is ready means: move it into the repo.
      if (live.planning && agent.workdir && agent.status !== 'preparing') return this.maybeHandoff(agent.id, { force: true });
      // Retry setup while the planning session keeps running.
      if (agent.status === 'error' && !agent.workdir) return this.retrySetup(agent.id);
      return this.view(agent);
    }
    if (agent.status === 'preparing') {
      throw Object.assign(
        new Error(`Workspace is still being prepared; plan with Claude meanwhile: agentmgr plan ${agent.id}`),
        { status: 409 },
      );
    }
    if (agent.status === 'error' && !agent.workdir) return this.retrySetup(agent.id);
    if (!agent.workdir || !fs.existsSync(agent.workdir)) {
      throw Object.assign(new Error(`Working folder ${agent.workdir} no longer exists`), { status: 409 });
    }
    if (agent.desktop) this.patch(agent.id, { desktop: null }); // continued here again

    if (sessionId) {
      if (!agent.sessions.some((s) => s.id === sessionId)) {
        throw Object.assign(new Error(`Session ${sessionId} does not belong to this agent`), { status: 400 });
      }
      agent.sessionId = sessionId;
    } else if (fresh) {
      agent.sessionId = crypto.randomUUID();
      agent.sessions.push({ id: agent.sessionId, createdAt: now(), starts: 0 });
    }

    let sid = agent.sessionId;
    // A planning session ran in the holding folder: move its transcript into the
    // workspace so the same session (same ID, full history) continues there.
    const handoff = Boolean(agent.planning && !agent.planning.handedOffAt);
    const engine = engineOf(agent);
    if (handoff) engine.copySession({ fromCwd: agent.planning.dir, toCwd: agent.workdir, fromId: sid });
    let resume = engine.hasSession(agent.workdir, sid);
    if (!resume && !engine.supports.chooseSessionId && agent.lastStartedAt) {
      // The engine picks its own IDs and we stopped before adopting one: find it rather than start over.
      const known = new Set(this.store.list().flatMap((a) => a.sessions.map((s) => s.id)));
      const prior = engine.recentSessions(agent.workdir, Date.parse(agent.lastStartedAt) - 1000).filter((f) => !known.has(f.sessionId));
      if (prior.length === 1) {
        sid = prior[0].sessionId;
        agent.sessions.push({ id: sid, createdAt: now(), starts: 0, adopted: true });
        resume = true;
      }
    }
    // A team member's first message is its first step, not just the problem.
    const prompt = resume ? (handoff ? handoffMessage(agent) : null) : (agent.kickoff ?? agent.intent);
    const args = engine.launchArgs({ ...this.launchOptions(agent), sessionId: sid, resume, name: agent.name, prompt });
    const proc = this.spawnAgent(agent, agent.workdir, args);
    // Engines whose resume takes no message get it typed once the session is idle.
    if (resume && prompt && engine.supports.resumePrompt === false) {
      if (!this.outbox.has(agent.id)) this.outbox.set(agent.id, []);
      this.outbox.get(agent.id).unshift({ text: prompt, source: 'system', at: now() });
    }

    const session = agent.sessions.find((s) => s.id === sid);
    if (session) {
      session.starts = (session.starts ?? 0) + 1;
      session.lastStartedAt = now();
    }
    this.patch(agent.id, {
      status: 'running',
      desired: 'running',
      error: null,
      exitCode: null,
      pid: proc.pid,
      lastStartedAt: now(),
      sessions: agent.sessions,
      sessionId: sid,
      kickoff: undefined,
      ...(handoff ? { planning: { ...agent.planning, ready: false, handedOffAt: now() } } : {}),
    });
    return this.view(this.store.get(agent.id));
  }

  /**
   * `docker run` for an agent in a container (see container.js): its folder, its repository's git
   * data, its brief and uploads, the engine's homes and sign-in; nothing else of this computer.
   */
  containerSpec(agent, engine, cwd, args) {
    const name = containerName(agent.id);
    removeContainer(name); // a leftover from a crash or a restart would block the name
    const em = engineMounts(engine.id, cwd);
    const real = (p) => (fs.existsSync(p) ? fs.realpathSync(p) : null);
    const git = gitCommonDir(cwd);
    // Plus any folders config.json adds ("isolation": { "mounts": [{ "host": "~/.npm", "readOnly": true }] }).
    const extra = (this.config.isolation?.mounts ?? []).map((m) => ({ ...m, host: real(expandHome(m.host)) }));
    const mounts = [...em.mounts, ...(git ? [{ host: git }] : []), { host: real(briefDir(agent.id)) }, { host: real(path.join(paths.uploads, agent.id)), readOnly: true }, ...extra].filter((m) => m.host);
    const bin = this.config.isolation?.bin?.[engine.id] ?? em.bin;
    const env = { ...this.childEnv(agent), ...(claudeToken() ? { CLAUDE_CODE_OAUTH_TOKEN: claudeToken() } : {}) };
    // Variables passed in by name (values stay out of the command line): the engine's, plus config's "isolation.env".
    const inner = ['TERM=xterm-256color', 'COLORTERM=truecolor', `AGENTMGR_AGENT_ID=${agent.id}`, 'AGENTMGR_TERMINAL=1', ...em.env, ...(this.config.isolation?.env ?? [])];
    return { name, cmd: 'docker', env, args: runArgs({ agentId: agent.id, engineId: engine.id, cwd: fs.realpathSync(cwd), bin, args, config: this.config, mounts, env: inner }) };
  }

  /** What every launch of this agent passes its engine: options, its brief folder, instructions. */
  launchOptions(agent, { planning = false } = {}) {
    const engine = engineOf(agent);
    let writableDir = null;
    let agents = null;
    const prompts = [];
    const task = !NO_REPO.has(agent.kind);
    const withBrief = Boolean(this.config.brief && task);
    if (this.config.reviewConventions && task) prompts.push(conventionsPrompt({ withBrief, rulesFiles: engine.rulesFiles ?? null }));
    if (withBrief) {
      // Asked for one: reminded once if it stops without it (remindBrief).
      if (!agent.briefAsked) this.store.patch(agent.id, { briefAsked: true });
      // Let the agent write its brief without a permission prompt: that one folder only.
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const dir = fs.realpathSync(briefDir(agent.id));
      writableDir = dir;
      prompts.push(briefPrompt(path.join(dir, path.basename(briefPath(agent.id)))));
      // What it ran to verify, kept so it can be checked, and what it left out (proof.js).
      if (this.config.proof !== false) prompts.push(proofPrompt(path.join(dir, PROOF_FILE)));
      // The pre-mortem: how this could go wrong, named before it starts and marked at the end (brief.js).
      if (this.config.premortem !== false) prompts.push(RISKS_PROMPT);
      // Value and paths: more than one way is a decision, listed with what each is worth now and later (brief.js).
      if (this.config.valueLens !== false) prompts.push(OPTIONS_PROMPT);
      // The self-review: the same first-principles questions before it calls the work done, each with its evidence (checklist.js).
      if (this.config.selfReview !== false) {
        prompts.push(CHECKLIST_PROMPT);
        // Asked for one, and which questions: only those missing are counted (agents started before were never asked).
        if (!agent.selfReviewAsked || String(agent.selfReviewKeys) !== String(PRINCIPLE_KEYS)) this.store.patch(agent.id, { selfReviewAsked: true, selfReviewKeys: PRINCIPLE_KEYS });
      }
      // A procedure worth keeping, proposed as a skill for the person to add (skills.js).
      if (this.proposalsOn(agent)) {
        prompts.push(PROPOSAL_PROMPT);
        const stale = this.driftFor?.(agent) ?? [];
        if (stale.length) prompts.push(staleSkillsPrompt(stale));
      }
      if (this.config.inbox !== false) prompts.push(questionsPrompt(path.join(dir, path.basename(questionsPath(agent.id)))));
    }
    // SPEC.md before changing code, and PLAN.md kept as it goes (unless the plan review asks for the plan).
    // A session building an agent keeps its analysis in the agent's folder instead.
    // The ways of thinking ticked when it was started (lenses.js).
    if (task && agent.lenses?.length) prompts.push(lensesPrompt(agent.lenses));
    if (task && this.config.specs !== false && !agent.builds && !agent.reviewing && !agent.hunting) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const dir = fs.realpathSync(briefDir(agent.id));
      writableDir ??= dir;
      prompts.push(specPrompt(path.join(dir, path.basename(specPath(agent.id))), path.join(dir, path.basename(planPath(agent.id))), { withPlan: !agent.planReview, wait: this.acceptanceWaits(agent) || memoWaits(agent) }));
    }
    // Its memo, to write or as agreed, and the prototype (memo.js).
    if (agent.memo && task) {
      const dir = this.memos.dir(agent.id);
      writableDir ??= dir;
      prompts.push(...memoInstructions(agent, dir));
    }
    // How its product should behave: the list to write, or as agreed (behavior.js).
    const behaving = task ? this.behaviors.instructions(agent) : null;
    if (behaving) {
      writableDir ??= behaving.dir;
      prompts.push(behaving.text);
    }
    // What done means: drafted and waiting for the person, or agreed (then the points are the app's, as written).
    if (agent.acceptance && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(specPath(agent.id)));
      writableDir ??= path.dirname(file);
      if (agent.acceptance.status === 'agreed') prompts.push(acceptanceAgreedPrompt(agent.acceptance.points));
      else if (this.acceptanceWaits(agent)) prompts.push(acceptancePrompt(file, { planReview: Boolean(agent.planReview) && agent.planReview.status !== 'approved' }));
    }
    // Its intent file: the ids it is judged on; the one building it keeps the evidence and gets the language (intentspec.js).
    if (agent.intentSpec && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const dir = fs.realpathSync(briefDir(agent.id));
      writableDir ??= dir;
      const builder = !agent.team || ['builder', 'implementer', 'lead'].includes(agent.team.role);
      // Decided once, when it first starts: later the project is in the language it chose.
      let chosen = agent.intentSpec.chosen;
      if (builder && !chosen) {
        chosen = languageFor(agent.intentSpec.language, this.languageAt(agent.workdir));
        this.store.patch(agent.id, { intentSpec: { ...agent.intentSpec, chosen } });
      }
      prompts.push(intentPrompt(agent.intentSpec, { file: path.join(dir, EVIDENCE_FILE), language: builder ? chosen : null, builder }));
      // The design your l2 picked for it (l2design.js): where the one building it starts.
      if (builder && agent.intentSpec.l2?.ok && fs.existsSync(path.join(dir, L2_REPORT))) prompts.push(l2Prompt(agent.intentSpec.l2, path.join(dir, L2_REPORT)));
    } else if (task && !agent.builds && !agent.reviewing && !agent.hunting) {
      // A new project's language: Rust unless another is asked for (intentspec.js). One with code keeps its own.
      const line = languagePrompt(agent.language, this.languageAt(agent.workdir));
      if (line) prompts.push(line);
    }
    // Working in Rattle, when it is on: Anthropic's skills, how to build here, and what is checked (rattle.js).
    const rattling = task && !agent.builds && !agent.reviewing && !agent.hunting && this.rattle.uses(agent) ? this.rattle.settings() : null;
    if (rattling && !agent.rattle) this.store.patch(agent.id, { rattle: {} });
    if (rattling) prompts.push(rattlePrompt(rattling, { cli: agentCli() }));
    // The outcome to measure after it ships: the agent proposes it in its spec (outcome.js).
    if (agent.outcome?.status === 'asked' && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(specPath(agent.id)));
      writableDir ??= path.dirname(file);
      prompts.push(outcomePrompt(file));
    }
    // Its changes are reviewed in rounds before a pull request (prereview.js): it leaves opening one to that.
    if (withBrief && !planning && this.preReview?.instructs(agent)) prompts.push(preReviewPrompt());
    if (agent.planReview && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(planPath(agent.id)));
      writableDir ??= path.dirname(file);
      prompts.push(agent.planReview.status === 'approved' ? planApprovedPrompt(file) : planReviewPrompt(file));
      // Flow before code (planflow.js): the shape of the change, in the project's components.
      if (agent.planReview.status !== 'approved' && this.config.planFlow !== false && !NO_REPO.has(agent.kind)) prompts.push(flowPrompt(path.join(path.dirname(file), path.basename(flowPath(agent.id))), this.componentNames(agent)));
    }
    // Not for a prototype: asked for when it continues.
    if (agent.designDoc && task && !planning && !prototypeHold(agent)) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(designPath(agent.id)));
      writableDir ??= path.dirname(file);
      prompts.push(designDocPrompt(file, { afterApproval: Boolean(agent.planReview) }));
    }
    if ((agent.demoPage || agent.benchmarks) && task && !planning) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const dir = fs.realpathSync(briefDir(agent.id));
      writableDir ??= dir;
      if (agent.demoPage) prompts.push(demoPagePrompt(path.join(dir, path.basename(demoPath(agent.id)))));
      if (agent.benchmarks && !agent.benchModules?.length) prompts.push(benchmarksPrompt(path.join(dir, path.basename(benchPath(agent.id))), path.join(dir, 'bench')));
    }
    // Modules where speed matters: their kept benchmarks, run before and after (benchmarks.js).
    const benchMods = task && !planning && agent.benchModules?.length && this.benchModules ? this.benchModules.forAgent(agent) : [];
    if (benchMods.length) {
      const { md, json } = this.benchFiles(agent.id);
      writableDir ??= path.dirname(md);
      for (const m of benchMods) fs.mkdirSync(m.dir, { recursive: true });
      writableDir = [writableDir, ...benchMods.map((m) => fs.realpathSync(m.dir))].flat();
      prompts.push(moduleBenchPrompt(md, json, benchMods));
    }
    if (agent.reviewing && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(reviewPath(agent.id)));
      writableDir ??= path.dirname(file);
      prompts.push(reviewerPrompt(file, agent.reviewing));
    }
    if (agent.hunting && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      // A PRD review (prdreview.js) rides on the same flag, with its own report.
      const prd = agent.hunting.mode === 'prd';
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(prd ? prdPath(agent.id) : findingsPath(agent.id)));
      writableDir ??= path.dirname(file);
      prompts.push(prd ? prdPrompt(file, agent.hunting) : hunterPrompt(file, agent.hunting));
    }
    if (agent.fixing && task) {
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      const file = path.join(fs.realpathSync(briefDir(agent.id)), path.basename(fixPath(agent.id)));
      writableDir ??= path.dirname(file);
      prompts.push(fixerPrompt(file, agent.fixing));
    }
    if (planning) prompts.push(planningPrompt(agent));
    // What earlier agents learned in this repo, and the one command to add to it.
    let allowedTools = null;
    if (task && this.config.memory !== false) {
      prompts.push(memoryPrompt(memoryText(memoryKey(agent))));
      allowedTools = [`Bash(${learnCommand()}:*)`];
    }
    // Rattle's own docs, skills and library are outside its folder: it may read them.
    if (rattling) allowedTools = [...(allowedTools ?? []), `Read(/${rattling.home}/**)`];
    // The repository's standards (standards.js): lessons to follow and the parts marked high risk.
    const standards = task ? this.standards?.prompt(agent) : '';
    if (standards) prompts.push(standards);
    // Its project's architecture rules (archrules.js).
    const archProject = task ? this.projectInfo(agent) : null;
    const arch = archProject ? rulesPrompt(this.archRules(archProject.key)) : '';
    if (arch) prompts.push(arch);
    // The person's own ground rules, for every session in every repository (groundrules.js).
    const ground = this.groundRules.prompt();
    if (ground) prompts.push(ground);
    // Commands you chose to always allow in this repo.
    const ruled = agent.workdir ? this.rules.allowed(memoryKey(agent)) : [];
    if (ruled.length) allowedTools = [...(allowedTools ?? []), ...ruled];
    if (agent.builds && agent.workdir) {
      prompts.push(builderPrompt({ dir: agent.workdir, name: agent.builds.name, engine: agent.builds.engine }));
      // Checking the agent loads and reading the reference need no permission prompt.
      allowedTools = [...(allowedTools ?? []), ...builderAllowedTools(agent.workdir)];
    }
    // Tries another agent's product as a new user (firstuse.js).
    if (agent.trying) {
      const { dir, text } = this.firstUse.instructions(agent);
      writableDir ??= dir;
      prompts.push(text);
    }
    // Redoes a finished task, to see whether a lesson helps (practice.js).
    if (agent.practicing) {
      const { dir, text } = this.practiceHost.instructions(agent);
      writableDir ??= dir;
      prompts.push(text);
    }
    if (agent.kind === 'assistant') {
      writableDir = fs.realpathSync((fs.mkdirSync(assistantDir(), { recursive: true }), assistantDir()));
      const p = currentPrompt(this.config);
      prompts.push(p.text);
      // What it started with: a check after a settings change brings the new instructions.
      (this.store.data.assistant ??= {}).promptHash = p.hash;
    }
    if (agent.team) {
      // Team members write their handoff files in the team's folder.
      fs.mkdirSync(teamDir(agent.team.id), { recursive: true });
      const dir = fs.realpathSync(teamDir(agent.team.id));
      writableDir = writableDir ? [writableDir, dir] : dir;
      const team = this.store.data.teams?.[agent.team.id];
      if (agent.team.role === 'lead' && team) {
        prompts.push(leadPrompt(team, dir, agent.baseRef));
        agents = subagents(team, dir);
      } else if (team?.mode === 'specialists') {
        prompts.push(specialistPrompt(team, agent.team.key ?? null, dir));
      } else {
        prompts.push(teamPrompt(agent.team.role, dir));
      }
    }
    // Its own ports and name ending, so what it starts doesn't collide with another agent's.
    const lane = this.laneFor(agent);
    if (lane && task) prompts.push(lanePrompt(lane, laneSettings(this.config)));
    // What was made ready in its worktree, so it doesn't install it all again (ready.js).
    if (task && agent.ready?.summary) prompts.push(readyPrompt(agent.ready));
    // Checking its own pages in a real browser (look.js): the daemon's Chrome reaches this computer's
    // ports, not a container's.
    if (task && !NO_REPO.has(agent.kind) && agent.isolation !== 'container' && this.config.look !== false && findBrowser(this.config)) prompts.push(lookPrompt());
    if (task && !NO_REPO.has(agent.kind) && agent.isolation !== 'container' && this.config.look !== false) {
      const tools = deviceTools(this.config);
      if (tools.ios || tools.android) prompts.push(devicePrompt(tools));
    }
    // The person's system design for its project (systemdesign.js): what it follows.
    const system = task && !NO_REPO.has(agent.kind) ? this.systems?.read(projectOf(agent).key) : null;
    if (system?.markdown) prompts.push(designPrompt(projectOf(agent).name, system.markdown));
    // Credentials it needs: asked for by name and given by the person (vault.js), never pasted in.
    if (task && this.vault && this.config.vault !== false) prompts.push(secretPrompt());
    // Skills attached to it (attach.js): where they are, for every engine; readable without a prompt.
    const attachedSkills = skillsPrompt(agent);
    if (attachedSkills) {
      prompts.push(attachedSkills);
      const dir = fs.realpathSync(path.join(attachDir(agent.id), 'plugin', 'skills'));
      writableDir = writableDir ? [writableDir, dir].flat() : dir;
    }
    // Appended system prompts last only for the process they're passed to, so they go on every launch.
    // Files attached for it (at creation or in its terminal): readable without a permission prompt.
    const uploads = path.join(paths.uploads, agent.id);
    if (fs.existsSync(uploads)) {
      const dir = fs.realpathSync(uploads);
      writableDir = writableDir ? [writableDir, dir].flat() : dir;
    }
    // A status line that records the plan's usage, and with lean output on the hook that trims long
    // command output (not in a container: the scripts aren't there).
    const own = agent.isolation !== 'container' && Boolean(engine.settingsArgs);
    if (own && this.config.lean?.enabled === true) {
      // Where the whole of a trimmed output is kept: readable without a permission prompt.
      fs.mkdirSync(leanDir(agent.id), { recursive: true });
      writableDir = [writableDir ?? [], fs.realpathSync(leanDir(agent.id))].flat();
    }
    // The folders it is given besides its own (its brief, uploads…): trusted like its own folder, so
    // Claude Code doesn't stop to ask about each one.
    if (this.config.trustAgentFolders && engine.trust) {
      for (const d of [writableDir ?? []].flat()) {
        try {
          engine.trust(d);
        } catch (err) {
          console.error(`[agentmgr] could not pre-trust ${d}: ${err.message}`);
        }
      }
    }
    const sandbox = own ? sandboxFor(this.projectEntry(agent)?.network, { port: PORT, lane: this.laneFor(agent) }) : null;
    return { extra: [...engine.extraArgs(this.config), ...(engine.settingsArgs?.(this.config, { ...(own ? { statusLine: statusLineScript(), lean: leanScript(), sandbox } : {}), limits: this.orgRules?.claudeSettings(engine.id) }) ?? []), ...attachArgs(agent, engine.id)], permissionMode: agent.permissionMode, pinMode: Boolean(this.orgRules?.rules?.modes && !this.orgRules.rules.watch), model: agent.model, writableDir, instructions: prompts.join('\n\n') || null, agents, allowedTools };
  }

  /** Spawn the agent's engine in a PTY, reusing its terminal clients and scrollback. */
  spawnAgent(agent, cwd, args, { planning = false } = {}) {
    const engine = engineOf(agent);
    const prev = this.runtimes.get(agent.id) ?? { pty: null, ...loadScrollback(agent.id), restored: true };
    const rt = {
      pty: null,
      cwd,
      planning,
      chunks: prev?.chunks ?? [],
      size: prev?.size ?? 0,
      version: prev?.version ?? 0,
      clients: prev?.clients ?? new Set(),
      cols: prev?.cols ?? 120,
      rows: prev?.rows ?? 34,
      lastOutputAt: null,
      busy: false,
      stopping: false,
      startedAt: Date.now(),
      tail: '',
      attention: null,
    };
    if (prev?.pty === null && rt.size) {
      const note = prev.restored
        ? 'daemon restarted; session resumed'
        : prev.planning && !planning
          ? 'moved into the repository'
          : 'agent restarted';
      this.appendOutput(rt, `\r\n\x1b[2m── ${note} ──\x1b[0m\r\n`);
    }

    if (this.config.trustAgentFolders) {
      try {
        engine.trust(cwd);
      } catch (err) {
        console.error(`[agentmgr] could not pre-trust ${cwd}: ${err.message}`);
      }
    }

    // In a container the engine is inside the image, not on this computer.
    const container = agent.isolation === 'container' && !NO_REPO.has(agent.kind);
    if (!container && !installed(engine, this.config)) {
      const error = notInstalled(engine, this.config);
      this.patch(agent.id, { status: 'error', error });
      throw Object.assign(new Error(error), { status: 400 });
    }
    let proc;
    try {
      const spec = container ? this.containerSpec(agent, engine, cwd, args) : { cmd: engine.bin(this.config), args, env: this.childEnv(agent) };
      rt.container = spec.name ?? null;
      proc = pty.spawn(spec.cmd, spec.args, {
        name: 'xterm-256color',
        cols: rt.cols,
        rows: rt.rows,
        cwd,
        env: spec.env,
      });
    } catch (err) {
      this.patch(agent.id, { status: 'error', error: `Failed to launch ${engine.bin(this.config)}: ${err.message}` });
      throw err;
    }
    rt.pty = proc;
    this.runtimes.set(agent.id, rt);

    proc.onData((data) => {
      // Newer Claude Code blinks a ⏺ beside a pending tool call (while its permission prompt is
      // up): drawn, not work. It goes to the terminal but doesn't keep the agent busy or fill the
      // screen text the prompt is read from.
      if (!data.replace(ANSI, '').replace(/[\s⏺]/g, '')) {
        this.appendOutput(rt, data);
        this.broadcast(rt, { t: 'o', d: data });
        return;
      }
      rt.linkScan = true;
      rt.lastOutputAt = Date.now();
      rt.tail = (rt.tail + data).slice(-4000);
      this.appendOutput(rt, data);
      this.broadcast(rt, { t: 'o', d: data });
      if (!rt.busy) {
        rt.busy = true;
        rt.waiting = null;
        rt.limited = null;
        rt.screenChecked = false;
        const a = this.store.get(agent.id);
        if (a) this.changed(a);
      }
    });
    proc.onExit(({ exitCode, signal }) => {
      clearTimeout(rt.killTimer);
      rt.pty = null;
      rt.busy = false;
      rt.attention = null;
      this.broadcast(rt, { t: 'exit', code: exitCode, signal });
      const a = this.store.get(agent.id);
      if (!a) return;
      if (rt.planning) {
        // The agent's own status (preparing / ready / error) is about the workspace; leave it.
        this.patch(agent.id, { pid: null });
        return;
      }
      this.patch(agent.id, {
        status: rt.stopping ? 'stopped' : 'exited',
        // Claude exiting by itself (e.g. /exit) is a deliberate close; don't auto-resume it.
        ...(rt.stopping ? {} : { desired: 'stopped' }),
        exitCode,
        pid: null,
        stoppedAt: now(),
      });
      this.refresh(agent.id, { withPrs: true }).catch(() => {});
    });
    return proc;
  }

  // -------------------------------------------------------------- planning

  /**
   * Run a planning session while the workspace is still being prepared: same
   * session ID, in a holding folder, told that the repo is not there yet.
   */
  startPlanning(ref) {
    const agent = this.mustGet(ref);
    if (this.runtimes.get(agent.id)?.pty) return this.view(agent);
    const waiting = agent.status === 'preparing' || (agent.status === 'error' && !agent.workdir);
    if (!waiting) return this.start(agent.id); // workspace is ready: just run the agent there
    if (!engineOf(agent).supports.planHandoff) {
      throw Object.assign(new Error(`Planning while the repo clones isn't available for ${engineOf(agent).label} agents; it starts once the clone is ready`), { status: 409 });
    }
    if (agent.planning?.handedOffAt) {
      throw Object.assign(new Error('This agent already moved into its workspace'), { status: 409 });
    }
    this.underOrgRules(agent);
    fs.mkdirSync(paths.planning, { recursive: true });
    const sid = agent.sessionId;
    const engine = engineOf(agent);
    const resume = engine.hasSession(paths.planning, sid);
    const args = engine.launchArgs({ ...this.launchOptions(agent, { planning: true }), sessionId: sid, resume, name: agent.name, prompt: resume ? null : agent.intent });
    const proc = this.spawnAgent(agent, paths.planning, args, { planning: true });
    this.patch(agent.id, {
      desired: 'running',
      pid: proc.pid,
      planning: { dir: paths.planning, startedAt: agent.planning?.startedAt ?? now(), ready: false },
    });
    return this.view(this.store.get(agent.id));
  }

  /**
   * Move a planning session into its now-ready workspace. Without `force` it
   * waits until Claude is idle and, with a terminal open, you have stopped
   * typing too, so it never yanks the session away mid-turn or mid-sentence;
   * until then it flags the agent "ready" (Continue in repo moves it now).
   */
  async maybeHandoff(id, { force = false } = {}) {
    const agent = this.store.get(id);
    const rt = this.runtimes.get(id);
    if (!agent?.workdir || agent.status === 'preparing' || !(rt?.pty && rt.planning)) return agent && this.view(agent);
    const idleMs = (this.config.handoffIdleSec ?? 5) * 1000;
    const t = Date.now();
    // Watching the terminal: also wait for a pause in your typing (a half-typed message is lost in the move).
    const typing = rt.clients.size > 0 && t - (this.inputAt.get(id) ?? 0) < Math.max(idleMs, HANDOFF_TYPING_MS);
    const quiet = !rt.busy && !typing && t - (rt.lastOutputAt ?? 0) >= idleMs;
    if (!force && !quiet) {
      if (!agent.planning?.ready) this.patch(id, { planning: { ...agent.planning, ready: true } });
      return this.view(agent);
    }
    if (this.handingOff?.has(id)) return this.view(agent);
    (this.handingOff ??= new Set()).add(id);
    try {
      await this.stop(id, { keepDesired: true });
      return this.start(id);
    } finally {
      this.handingOff.delete(id);
    }
  }

  /**
   * Close the claude process. Session IDs are kept so it can be resumed later.
   * `keepDesired` is for daemon shutdown: the agent comes back on next start.
   */
  /**
   * Give a working agent more skills or MCP servers (attach.js). A skill is told to it at once; an MCP
   * server loads when its session next starts, now with `restart` (the session is resumed).
   */
  async addExtras(ref, { skills, mcp, restart = false } = {}) {
    const agent = this.mustGet(ref);
    const engine = engineOf(agent);
    if (agent.isolation === 'container') throw Object.assign(new Error("Skills and MCP servers can't be attached to an agent in a container yet"), { status: 400 });
    const add = readAttach({ skills, mcp }, engine.id);
    if (!add.skills.length && !Object.keys(add.servers).length) throw Object.assign(new Error('Name a skill (a SKILL.md or a folder) or an MCP config'), { status: 400 });
    const attached = writeAttach(agent.id, add, agent.attached);
    this.patch(agent.id, { attached });
    const running = Boolean(this.runtimes.get(agent.id)?.pty);
    if (running && add.skills.length) {
      const note = skillsPrompt(this.store.get(agent.id), attached.skills.filter((s) => add.skills.some((a) => a.name === s.name)));
      this.write(agent.id, `\x1b[200~${note}\x1b[201~`);
      setTimeout(() => this.write(agent.id, '\r'), 200);
    }
    const servers = Object.keys(add.servers).length > 0;
    let restarted = false;
    if (running && servers && restart) {
      await this.stop(agent.id, { keepDesired: true });
      await this.start(agent.id);
      restarted = true;
    }
    return { attached, told: running && add.skills.length > 0, restarted, restartNeeded: running && servers && !restarted };
  }

  /** Take a skill or an MCP server off an agent (from its next start; a skill is no longer listed to it). */
  removeExtra(ref, kind, name) {
    const agent = this.mustGet(ref);
    const attached = detach(agent.id, agent.attached, kind, name);
    this.patch(agent.id, { attached });
    return { attached };
  }

  stop(ref, { timeoutMs = 5000, keepDesired = false } = {}) {
    const agent = this.mustGet(ref);
    if (this.runtimes.get(agent.id)?.pty) this.plugins.emit('agent.stopping', { agent: this.auditView(agent) });
    // When it was closed (not a daemon shutdown): clean up counts from here.
    if (!keepDesired) this.patch(agent.id, { desired: 'stopped', closedAt: now(), closedBy: null });
    const rt = this.runtimes.get(agent.id);
    if (!rt?.pty) return Promise.resolve(this.view(agent));
    rt.stopping = true;
    return new Promise((resolve) => {
      let over = false;
      const finish = () => {
        if (over) return;
        over = true;
        done.dispose();
        clearTimeout(giveUp);
        resolve(this.view(this.store.get(agent.id) ?? agent));
      };
      const done = rt.pty.onExit(finish);
      // Killed and still no exit (a process the terminal lost track of): closed as far as this goes,
      // so a shutdown never waits on it.
      const giveUp = setTimeout(() => {
        console.error(`[agentmgr] agent ${agent.id}: no exit after it was killed; treated as closed`);
        finish();
      }, timeoutMs + 3000);
      // A container: docker stop (the engine gets SIGTERM inside; the docker command then ends).
      // Otherwise a hangup, as when a terminal closes, unless the engine ends cleanly on another signal.
      if (rt.container) stopContainer(rt.container, 10);
      else rt.pty.kill(engineOf(agent).stopSignal ?? 'SIGHUP');
      rt.killTimer = setTimeout(() => {
        if (rt.container) removeContainer(rt.container);
        rt.pty?.kill('SIGKILL');
      }, timeoutMs);
    });
  }

  /**
   * Close every open agent session (not the assistant's), from one button. Agents working right
   * now are left open unless `working`; they're returned so the person can decide.
   */
  async closeAll({ working = false } = {}) {
    const open = this.store.list().filter((a) => a.kind !== 'assistant' && this.runtimes.get(a.id)?.pty);
    // Busy as of the click: one that finishes while the others close is still reported as left open.
    const left = working ? [] : open.filter((a) => this.runtimes.get(a.id)?.busy);
    const close = open.filter((a) => !left.includes(a));
    const results = await Promise.allSettled(close.map((a) => this.stop(a.id)));
    const failed = close.filter((a, i) => results[i].status === 'rejected').map((a) => ({ id: a.id, name: a.name }));
    return {
      closed: close.filter((a, i) => results[i].status === 'fulfilled').map((a) => ({ id: a.id, name: a.name })),
      failed,
      working: left.map((a) => ({ id: a.id, name: a.name })),
    };
  }

  /** A reminder's "Later" (hidden for a few hours) or "Not needed" (hidden until the agent is used again). */
  remind(ref, action) {
    const agent = this.mustGet(ref);
    const v = this.view(agent);
    if (action === 'later') return this.view(this.patch(agent.id, { reminder: { ...agent.reminder, laterUntil: new Date(Date.now() + reminderSettings(this.config).laterHours * 3_600_000).toISOString() } }));
    if (action === 'dismiss') return this.view(this.patch(agent.id, { reminder: { ...agent.reminder, dismissedAt: v.activeAt ?? now() } }));
    throw Object.assign(new Error('action must be later or dismiss'), { status: 400 });
  }

  /** Daemon shutdown: close everything but remember which agents should come back. */
  /** Agents of these engines whose session started before `before` (ms): still on an older engine. */
  sessionsBefore(engines, before) {
    return this.store.list().filter((a) => {
      const rt = this.runtimes.get(a.id);
      return rt?.pty && rt.startedAt < before && engines.includes(a.engine ?? 'claude');
    }).map((a) => ({ id: a.id, name: a.name }));
  }

  async stopAll({ final = false } = {}) {
    // On a real shutdown, a workspace that finishes preparing afterwards must not launch its agent.
    if (final) this.closing = true;
    // A worktree being made ready stops its setup; the half-made one is removed at the next start.
    for (const job of this.spareJobs?.values() ?? []) job.controller.abort();
    for (const id of this.shells.keys()) this.closeShell(id);
    await Promise.all(
      [...this.runtimes.entries()].filter(([, rt]) => rt.pty).map(([id]) => this.stop(id, { keepDesired: true })),
    );
    // Saved before anything reads the file again (a restart).
    this.store.saveNow();
  }

  /**
   * Write everything a restart would otherwise lose: each terminal's scrollback,
   * session IDs Claude switched to (e.g. after /clear), token usage, and the
   * state file itself (fsynced). Runs every flushSec, on shutdown and on demand.
   */
  async flush() {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      let scrollback = 0;
      const live = [...this.runtimes.entries()].filter(([id, rt]) => rt.pty && this.store.get(id));
      for (const [id] of live) await this.refresh(id).catch(() => {});
      fs.mkdirSync(paths.scrollback, { recursive: true });
      for (const [id, rt] of this.runtimes) {
        if (!this.store.get(id) || !rt.size || rt.savedVersion === rt.version) continue;
        const file = scrollbackFile(id);
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, rt.chunks.join(''));
        fs.renameSync(tmp, file);
        rt.savedVersion = rt.version;
        scrollback++;
      }
      this.store.saveNow();
      this.lastFlushAt = now();
      this.emit('flushed', this.lastFlushAt);
      return { at: this.lastFlushAt, agents: this.store.list().length, running: live.length, scrollback };
    })();
    try {
      return await this.flushing;
    } finally {
      this.flushing = null;
    }
  }

  /** Bring back every agent that was running when the daemon last stopped. */
  async resumeAll({ staggerMs = 400 } = {}) {
    const resumed = [];
    for (const agent of this.store.list()) {
      const retry = agent.setupInterrupted && !agent.workdir;
      if (agent.desired !== 'running' || (!agent.workdir && !retry) || this.runtimes.get(agent.id)?.pty) continue;
      try {
        this.start(agent.id);
        resumed.push(agent.id);
      } catch (err) {
        this.patch(agent.id, { status: 'error', error: `Auto-resume failed: ${err.message}` });
      }
      await new Promise((r) => setTimeout(r, staggerMs));
    }
    return resumed;
  }

  /**
   * A reading of Claude Code's plan limits taken now: a short session that says one word, so its
   * status line (statusline.js) writes the numbers. In a folder of its own; its transcript is
   * removed after. Resolves true once the reading is written.
   */
  readUsage({ timeoutMs = 45_000, settleMs = 3000 } = {}) {
    const engine = engineOf(DEFAULT_ENGINE);
    if (!engine.usageProbeArgs || !installed(engine, this.config)) return Promise.resolve(false);
    const dir = path.join(path.dirname(usageFile()), 'probe');
    fs.mkdirSync(dir, { recursive: true });
    const cwd = fs.realpathSync(dir);
    try {
      engine.trust(cwd); // the app's own empty folder: no "do you trust this folder?" to answer
    } catch {}
    const sessionId = crypto.randomUUID();
    const mtime = () => {
      try {
        return fs.statSync(usageFile()).mtimeMs;
      } catch {
        return 0;
      }
    };
    const before = mtime();
    return new Promise((resolve) => {
      let proc;
      try {
        proc = pty.spawn(engine.bin(this.config), [...engine.extraArgs(this.config), ...engine.usageArgs(this.config, statusLineScript()), ...engine.usageProbeArgs(sessionId)], { name: 'xterm-256color', cols: 120, rows: 34, cwd, env: this.childEnv(null) });
      } catch {
        return resolve(false);
      }
      const started = Date.now();
      let wrote = null;
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        try {
          proc.kill();
        } catch {}
        fs.rm(engine.sessionFile(cwd, sessionId), { force: true }, () => {});
        resolve(ok);
      };
      // The first reading can come as the reply starts; a moment more catches the one after it.
      const timer = setInterval(() => {
        if (!wrote && mtime() > before) wrote = Date.now();
        if (wrote && Date.now() - wrote >= settleMs) finish(true);
        else if (Date.now() - started > timeoutMs) finish(Boolean(wrote));
      }, 250);
      proc.onData(() => {});
      proc.onExit(() => finish(Boolean(wrote) || mtime() > before));
    });
  }

  /**
   * The agent's lane: ports and a name ending no other agent has (lanes.js). Given the first time
   * it is asked for and kept until the agent is deleted. Null with lanes off, or in a container,
   * which has its own ports.
   */
  laneFor(agent) {
    const settings = laneSettings(this.config);
    if (!agent || !settings.enabled || agent.isolation === 'container' || agent.machine) return null;
    if (!laneOf(agent.lane, settings)) {
      const n = nextLane(this.store.list().map((a) => a.lane).filter(Boolean), settings, [PORT]);
      if (!n || !this.store.patch(agent.id, { lane: n })) return null;
      agent.lane = n;
    }
    return laneOf(agent.lane, settings);
  }

  childEnv(agent) {
    // An engine's own variables (a local model's Codex home, say).
    const own = agent && Object.hasOwn(ENGINES, agent.engine ?? '') ? ENGINES[agent.engine].env?.(this.config) : null;
    // Secrets the person allowed for it or its project (vault.js).
    const allowed = agent && this.vault ? this.vault.envFor(agent.id, projectOf(agent).key) : {};
    const env = { ...process.env, ...own, ...allowed, ...this.firstUse?.env(agent), ...this.practiceHost?.env(agent), ...(agent ? { AGENTMGR_AGENT_ID: agent.id, AGENTMGR_LEAN_DIR: leanDir(agent.id), ...laneEnv(this.laneFor(agent), { ...laneSettings(this.config), ...(agent.trying ? { port: false } : {}) }) } : {}), TERM: 'xterm-256color', COLORTERM: 'truecolor', AGENTMGR_TERMINAL: '1', AGENTMGR_USAGE_FILE: usageFile(), AGENTMGR_USER_STATUSLINE: ownStatusLine() };
    for (const key of STRIP_ENV) delete env[key];
    return env;
  }

  async remove(ref, { deleteWorkspace = false } = {}) {
    const agent = this.mustGet(ref);
    this.plugins.check('agent.remove', { agent: this.auditView(agent), deleteWorkspace });
    this.plugins.emit('agent.removed', { agent: this.auditView(agent), deleteWorkspace });
    const setup = this.preparing.get(agent.id);
    if (setup) {
      // Cancel the clone / checkout; git helpers clean up their partial output.
      setup.controller.abort();
      await setup.done.catch(() => {});
    }
    await this.stop(agent.id);
    const warnings = [];
    if (deleteWorkspace && agent.workdir && agent.sharedWith) {
      warnings.push(`Kept ${agent.workdir}: it belongs to ${this.store.get(agent.sharedWith)?.name ?? 'another agent'}`);
    } else if (deleteWorkspace && agent.workdir) {
      try {
        if (agent.worktree && agent.sourceDir) {
          await git.removeWorktree(agent.sourceDir, agent.workdir);
        } else if (agent.workdir.startsWith(paths.workspaces + path.sep)) {
          fs.rmSync(agent.workdir, { recursive: true, force: true });
        } else {
          warnings.push(`Kept ${agent.workdir}: it is a folder you provided, not one agentmgr created`);
        }
      } catch (err) {
        warnings.push(err.message);
      }
    }
    this.closeShell(agent.id);
    if (agent.workdir && fs.existsSync(agent.workdir)) await git.deleteRefs(agent.workdir, `refs/agentmgr/${agent.id}/`).catch(() => {});
    else if (agent.sourceDir && fs.existsSync(agent.sourceDir)) await git.deleteRefs(agent.sourceDir, `refs/agentmgr/${agent.id}/`).catch(() => {});
    this.changeSets.delete(agent.id);
    this.fences.delete(agent.id);
    for (const k of this.clashVerdicts.keys()) if (k.split('|').includes(agent.id)) this.clashVerdicts.delete(k);
    this.stuck.delete(agent.id);
    this.outbox.delete(agent.id);
    this.recomputeConflicts();
    fs.rmSync(briefDir(agent.id), { recursive: true, force: true });
    fs.rmSync(scrollbackFile(agent.id), { force: true });
    fs.rmSync(path.join(paths.uploads, agent.id), { recursive: true, force: true });
    for (const rt of this.shells.get(agent.id)?.values() ?? []) for (const client of rt.clients) client.close?.();
    this.shells.delete(agent.id);
    for (const key of this.cursors.keys()) {
      if (agent.sessions.some((s) => key.startsWith(`${s.id}:`) || key.includes(`/${s.id}/subagents/`))) {
        this.cursors.delete(key);
      }
    }
    for (const client of this.runtimes.get(agent.id)?.clients ?? []) client.close?.();
    this.runtimes.delete(agent.id);
    this.store.remove(agent.id);
    this.emit('removed', agent.id);
    return { id: agent.id, warnings };
  }

  update(ref, fields) {
    const agent = this.mustGet(ref);
    const bad = (m) => Object.assign(new Error(m), { status: 400 });
    const allowed = {};
    for (const key of ['notes']) if (key in fields) allowed[key] = fields[key];
    if ('name' in fields) {
      const name = String(fields.name ?? '').trim();
      if (!name) throw bad('Name is required');
      allowed.name = name.replace(/\s+/g, ' ').slice(0, 80);
      // A running session is renamed too (Claude Code: /rename, once it is idle), so its prompt box,
      // /resume and Remote Control show the new name; a stopped one takes it when it next starts.
      const cmd = allowed.name !== agent.name && !agent.desktop && this.runtimes.get(agent.id)?.pty ? engineOf(agent).renameCommand?.(allowed.name) : null;
      if (cmd) {
        if (!this.outbox.has(agent.id)) this.outbox.set(agent.id, []);
        this.outbox.get(agent.id).push({ text: cmd, source: 'system', at: now() });
      }
    }
    // The request as recorded; the session only hears about a change when told.
    if ('intent' in fields) {
      const intent = String(fields.intent ?? '').trim();
      if (!intent && !NO_REPO.has(agent.kind)) throw bad('The request is required');
      allowed.intent = intent;
    }
    // Permission mode and model apply from the next launch.
    if ('permissionMode' in fields) {
      const mode = fields.permissionMode || null;
      const modes = engineOf(agent).permissionModes;
      if (mode && !modes.includes(mode)) throw bad(`${engineOf(agent).label} has no "${mode}" mode (use ${modes.join(', ')})`);
      allowed.permissionMode = mode;
    }
    if ('model' in fields) {
      allowed.model = String(fields.model ?? '').trim() || null;
      if (engineOf(agent).checkModel) allowed.model = engineOf(agent).checkModel(allowed.model, this.config);
    }
    // The hub's policies, on a change of these only: renaming an agent from before them is fine.
    if (this.orgRules && ['permissionMode', 'model'].some((k) => k in allowed && (allowed[k] ?? null) !== (agent[k] ?? null))) {
      const next = { ...agent, ...allowed };
      const engine = engineOf(agent);
      const fill = this.orgRules.defaults({ engine: engine.id, modes: engine.permissionModes, mode: next.permissionMode, model: next.model });
      this.orgRules.check({ ...next, permissionMode: fill.mode, model: fill.model }, { args: engine.extraArgs(this.config) });
    }
    // How far it goes without you (autonomy.js); what was done for you so far is kept.
    if ('autonomy' in fields) {
      const level = parseLevel(fields.autonomy);
      if (!level) throw bad('autonomy is one of ask, run, pr, merge');
      if (level !== 'ask' && !autonomyEligible(agent)) throw bad('Only a task agent with changes of its own can run without you');
      const cur = agent.autonomy;
      if (level !== levelOf(agent)) allowed.autonomy = level === 'ask' && !cur?.log?.length ? null : { log: [], seen: {}, ...cur, level, hold: null };
    }
    // Keep: clean up never closes or deletes it.
    if ('keep' in fields) allowed.keep = Boolean(fields.keep);
    if ('budgetUsd' in fields) {
      // Its own spending limit in US dollars; empty for the default (budgets.perAgentUsd).
      const raw = fields.budgetUsd;
      const b = raw === null || raw === '' ? null : Number(raw);
      if (b !== null && !(Number.isFinite(b) && b > 0)) throw Object.assign(new Error('budgetUsd must be a positive number of dollars, or empty'), { status: 400 });
      allowed.budgetUsd = b === null ? null : Math.round(b * 100) / 100;
      allowed.budgetHit = null;
    }
    if ('priority' in fields) {
      const p = parsePriority(fields.priority, null);
      if (p === null) throw Object.assign(new Error('priority must be P0, P1, P2 or P3'), { status: 400 });
      allowed.priority = p;
    }
    // Move: under a known project (shortcut or name), under a new project name, or back to its own ("").
    if ('project' in fields) {
      if (NO_REPO.has(agent.kind)) throw bad(`A ${agent.kind} session has no project`);
      const ref = String(fields.project ?? '').trim();
      const entry = ref ? this.resolveProject(ref) : null;
      if (!ref) Object.assign(allowed, { project: null, projectMove: null });
      else if (entry && entry.key !== projectOf({ ...agent, project: null, projectMove: null }).key) {
        // Its full name (org/repo), as the project's own agents show it.
        const info = this.store.list().map((a) => (a.projectMove ? null : projectOf(a))).find((i) => i?.key === entry.key);
        Object.assign(allowed, { project: null, projectMove: { key: entry.key, name: entry.name, ...(info?.full ? { full: info.full } : {}), at: now() } });
      } else if (entry) Object.assign(allowed, { project: null, projectMove: null });
      else Object.assign(allowed, { project: ref.slice(0, 60), projectMove: null });
    }
    if ('intent' in allowed) {
      const refs = extractRefs(allowed.intent, this.config.bugPatterns);
      const bugs = { ...(agent.bugs ?? {}) };
      for (const b of refs.bugs) bugs[b.key] ??= { ...b, source: 'intent' };
      allowed.bugs = bugs;
    }
    return this.view(this.patch(agent.id, allowed));
  }

  // --------------------------------------------------------------- terminal

  appendOutput(rt, data) {
    rt.version = (rt.version ?? 0) + 1;
    rt.chunks.push(data);
    rt.size += data.length;
    const max = this.config.scrollbackBytes;
    while (rt.size > max && rt.chunks.length > 1) rt.size -= rt.chunks.shift().length;
  }

  broadcast(rt, msg) {
    for (const client of rt.clients) client.send(msg);
  }

  /** Attach a terminal client ({ send(msg), close() }). Returns the scrollback and a detach fn. */
  attach(ref, client) {
    const agent = this.mustGet(ref);
    this.plugins.check('terminal.open', { agent: this.auditView(agent), kind: 'claude' });
    let rt = this.runtimes.get(agent.id);
    if (!rt) {
      rt = { pty: null, ...loadScrollback(agent.id), restored: true, clients: new Set(), cols: 120, rows: 34 };
      this.runtimes.set(agent.id, rt);
    }
    rt.clients.add(client);
    this.changed(agent);
    return {
      backlog: rt.chunks.join(''),
      running: Boolean(rt.pty),
      // The session's size, so a viewer that doesn't size it (Watch) can draw it as it is.
      cols: rt.cols,
      rows: rt.rows,
      detach: () => {
        rt.clients.delete(client);
        const a = this.store.get(agent.id);
        if (a) this.changed(a);
      },
    };
  }

  /** The runtime behind a terminal kind: 'claude', or 'shell' / 'shell:N' for shell N (default 1). */
  termRuntime(id, kind) {
    const n = shellNumber(kind);
    return n ? this.shells.get(id)?.get(n) : this.runtimes.get(id);
  }

  write(id, data, kind = 'claude') {
    // Focus reports and terminal replies are not you typing.
    if (!/^(\x1b\[[\d;?>]*[IOcRnt])+$/.test(data)) this.inputAt.set(id, Date.now());
    this.termRuntime(id, kind)?.pty?.write(data);
  }

  /**
   * Text from the box under the terminal, typed and submitted here rather than by the page: the
   * Enter is pressed once the program has taken the text in, and again if it still sits in the
   * input box (submitTold). Sent by the page as two keystrokes, a phone's separate requests could
   * bring the Enter too early, and a long message stayed unsent.
   */
  typeIn(id, text, kind = 'claude') {
    const rt = this.termRuntime(id, kind);
    if (!rt?.pty) throw Object.assign(new Error('The session is not running'), { status: 409 });
    text = String(text ?? '');
    if (!text.trim()) throw Object.assign(new Error('Message is empty'), { status: 400 });
    this.inputAt.set(id, Date.now());
    if (shellNumber(kind)) return rt.pty.write(`${text}\r`);
    rt.pty.write(text.includes('\n') ? `\x1b[200~${text}\x1b[201~` : text);
    this.submitTold(rt, text);
  }

  /** Resize a session; every viewer is sent the size it took. */
  resize(id, cols, rows, kind = 'claude') {
    const rt = this.termRuntime(id, kind);
    if (!rt || !(cols > 0 && rows > 0)) return;
    const changed = rt.cols !== cols || rt.rows !== rows;
    rt.cols = cols;
    rt.rows = rows;
    try {
      rt.pty?.resize(cols, rows);
    } catch {}
    // Viewers that don't size the session follow it. The one that asked is told too: when two views
    // take the lead at once, the last size the session took is what they all end up showing. (A
    // view ignores a size it sent itself a moment ago: groups.js, followSize.)
    if (changed) for (const c of rt.clients ?? []) c.send({ t: 'size', cols, rows });
  }

  // ------------------------------------------------------- ancillary shells

  /** The agent's shells (number -> runtime), created on first use. */
  shellsOf(agentId) {
    let m = this.shells.get(agentId);
    if (!m) this.shells.set(agentId, (m = new Map()));
    return m;
  }

  /** Numbers of the agent's shells that are running, ascending. */
  shellNumbers(agentId) {
    return [...(this.shells.get(agentId)?.entries() ?? [])].filter(([, rt]) => rt.pty).map(([n]) => n).sort((a, b) => a - b);
  }

  /** Start (if needed) login shell number `n` in the agent's folder, for running commands by hand. */
  openShell(ref, n = 1) {
    // The machine terminal: a shell in the home folder, not tied to any agent.
    const agent = ref === MACHINE ? { id: MACHINE, workdir: os.homedir(), machine: true } : this.mustGet(ref);
    const shells = this.shellsOf(agent.id);
    const prev = shells.get(n);
    if (prev?.pty) return prev;
    if (!agent.workdir || !fs.existsSync(agent.workdir)) {
      throw Object.assign(new Error('The working folder is not ready yet'), { status: 409 });
    }
    const rt = {
      pty: null,
      chunks: prev?.chunks ?? [],
      size: prev?.size ?? 0,
      clients: prev?.clients ?? new Set(),
      cols: prev?.cols ?? 120,
      rows: prev?.rows ?? 34,
    };
    if (rt.size) this.appendOutput(rt, '\r\n\x1b[2m── new shell ──\x1b[0m\r\n');
    // An agent in a running container: the shell opens inside it, with what the agent sees.
    const inside = agent.isolation === 'container' && containerRunning(containerName(agent.id));
    const [cmd, cmdArgs] = inside ? ['docker', ['exec', '-it', '-w', fs.realpathSync(agent.workdir), containerName(agent.id), 'bash', '-l']] : [this.config.shell, ['-l']];
    const proc = pty.spawn(cmd, cmdArgs, {
      name: 'xterm-256color',
      cols: rt.cols,
      rows: rt.rows,
      cwd: agent.workdir,
      env: this.childEnv(agent.machine ? null : agent),
    });
    rt.pty = proc;
    shells.set(n, rt);
    proc.onData((data) => {
      rt.linkScan = true;
      this.appendOutput(rt, data);
      this.broadcast(rt, { t: 'o', d: data });
    });
    proc.onExit(({ exitCode }) => {
      rt.pty = null;
      this.broadcast(rt, { t: 'exit', code: exitCode });
      const a = this.store.get(agent.id);
      if (a) this.changed(a);
    });
    if (!agent.machine) this.changed(agent);
    return rt;
  }

  /** Lowest shell number the agent isn't using. */
  nextShellNumber(agentId) {
    const used = new Set(this.shellNumbers(agentId));
    let n = 1;
    while (used.has(n)) n++;
    return n;
  }

  attachShell(ref, client, n = 1) {
    const agent = ref === MACHINE ? { id: MACHINE } : this.mustGet(ref);
    this.plugins.check('terminal.open', ref === MACHINE ? { agent: null, kind: 'machine' } : { agent: this.auditView(agent), kind: `shell:${n}` });
    const rt = this.openShell(agent.id, n);
    rt.clients.add(client);
    return {
      backlog: rt.chunks.join(''),
      running: true,
      detach: () => rt.clients.delete(client),
    };
  }

  /** Close one shell, or all of the agent's shells when `n` is omitted. */
  closeShell(ref, n) {
    const id = this.store.resolve(ref)?.id ?? ref;
    for (const [num, rt] of this.shells.get(id) ?? []) {
      if (n === undefined || num === n) rt.pty?.kill('SIGHUP');
    }
    return { ok: true };
  }

  /** Forget a closed shell's scrollback so its tab goes away. */
  dropShell(ref, n) {
    const id = this.store.resolve(ref)?.id ?? ref;
    const rt = this.shells.get(id)?.get(n);
    if (rt?.pty) rt.pty.kill('SIGHUP');
    for (const client of rt?.clients ?? []) client.close?.();
    this.shells.get(id)?.delete(n);
    const a = this.store.get(id);
    if (a) this.changed(a);
    return { ok: true };
  }

  // --------------------------------------------------------------- browser tabs

  /** Open a browser tab on an address (kept with the agent, so other devices see it too). */
  /**
   * Browser tabs: { n, url, mode } where mode "live" is a real browser on this machine streamed
   * to the tab, and "lite" loads the page in a frame (relayed to other devices). `raw` keeps an
   * address the browser itself reported (a popup's about:blank, a file: page) as it is.
   */
  addBrowser(ref, input, { mode, raw = false } = {}) {
    const agent = this.mustGet(ref);
    const url = raw ? String(input) : parseUrl(input).href;
    const tabs = agent.browsers ?? [];
    let n = 1;
    while (tabs.some((t) => t.n === n)) n++;
    const tab = { n, url, ...(mode === 'live' || mode === 'lite' ? { mode } : {}) };
    this.patch(agent.id, { browsers: [...tabs, tab] });
    return tab;
  }

  setBrowser(ref, n, input, { mode, raw = false } = {}) {
    const agent = this.mustGet(ref);
    const cur = (agent.browsers ?? []).find((t) => t.n === n);
    if (!cur) throw Object.assign(new Error(`No browser tab ${n}`), { status: 404 });
    const url = input === undefined ? cur.url : raw ? String(input) : parseUrl(input).href;
    const tab = { ...cur, url, ...(mode === 'live' || mode === 'lite' ? { mode } : {}) };
    if (JSON.stringify(tab) !== JSON.stringify(cur)) this.patch(agent.id, { browsers: agent.browsers.map((t) => (t.n === n ? tab : t)) });
    return tab;
  }

  dropBrowser(ref, n) {
    const agent = this.mustGet(ref);
    this.patch(agent.id, { browsers: (agent.browsers ?? []).filter((t) => t.n !== n) });
    return { ok: true };
  }

  /** The processes at the top of the agent's session and its shells, for what they listen on. */
  sessionPids(ref) {
    const agent = this.mustGet(ref);
    return [this.runtimes.get(agent.id)?.pty?.pid, ...[...(this.shells.get(agent.id)?.values() ?? [])].map((rt) => rt.pty?.pid)].filter(Boolean);
  }

  /** Local addresses the agent's session or shells printed recently, as suggestions. */
  localUrls(ref) {
    const agent = this.mustGet(ref);
    const tail = (rt) => (rt?.chunks ?? []).join('').slice(-200_000);
    const text = [...(this.shells.get(agent.id)?.values() ?? [])].map(tail).join('\n') + '\n' + tail(this.runtimes.get(agent.id));
    return findLocalUrls(text);
  }

  // --------------------------------------------------- sign-in links (CLI OAuth)

  /**
   * Terminals that printed something since the last look: a CLI's sign-in link (`railway login`,
   * `gh auth login --web`...) is raised so the UI can open it in a real browser window. Sign-in
   * pages refuse to show inside another page, and their callback goes to a port on this machine.
   */
  scanSignIns() {
    const look = (agentId, rt, terminal) => {
      if (!rt?.linkScan) return;
      rt.linkScan = false;
      const [link] = findSignInLinks(rt.chunks.join('').slice(-12_000), rt.cols);
      if (link) this.raiseSignIn(agentId, link, terminal);
    };
    for (const [id, rt] of this.runtimes) look(id, rt, engineOf(this.store.get(id) ?? {}).label);
    for (const [id, shells] of this.shells) for (const [n, rt] of shells) look(id, rt, `Shell ${n}`);
  }

  raiseSignIn(agentId, link, terminal) {
    const seen = this.seenLinks.get(agentId) ?? new Set();
    this.seenLinks.set(agentId, seen);
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    this.signIns.set(agentId, { ...link, terminal, at: now(), finished: null });
    const a = this.store.get(agentId);
    if (a) this.changed(a);
    return true;
  }

  /** The sign-in link the person should open, for 15 minutes (a CLI waits about that long). */
  signInView(agent) {
    const s = this.signIns.get(agent.id);
    if (!s || Date.now() - Date.parse(s.at) > 15 * 60_000) return null;
    return s;
  }

  /** A sign-in link pasted into a browser tab: raise it like one a terminal printed. */
  addSignIn(ref, url) {
    const agent = this.mustGet(ref);
    const [link] = findSignInLinks(String(url ?? ''));
    if (!link) throw Object.assign(new Error('That is not a sign-in link that returns to this machine'), { status: 400 });
    this.seenLinks.get(agent.id)?.delete(link.url);
    this.raiseSignIn(agent.id, link, 'Browser');
    return this.view(this.store.get(agent.id));
  }

  dismissSignIn(ref) {
    const agent = this.mustGet(ref);
    this.signIns.delete(agent.id);
    this.changed(agent);
    return this.view(agent);
  }

  /**
   * Finish a sign-in from another device: after approving, that device's browser lands on the
   * CLI's callback (http://127.0.0.1:PORT/...), which only exists on this machine. The person
   * pastes that address and it is requested here, only on the port the link named.
   */
  async finishSignIn(ref, input) {
    const agent = this.mustGet(ref);
    const s = this.signInView(agent);
    if (!s) throw Object.assign(new Error('No sign-in is waiting for this agent'), { status: 409 });
    const u = parseCallback(input, s.port);
    if (!u) throw Object.assign(new Error(`Paste the address your browser landed on; it starts with ${s.callback}`), { status: 400 });
    const { default: http } = await import(u.protocol === 'https:' ? 'node:https' : 'node:http');
    const result = await new Promise((resolve) => {
      const req = http.get(u, { timeout: 10_000, rejectUnauthorized: false }, (res) => {
        let body = '';
        res.on('data', (d) => body.length < 4000 && (body += d));
        res.on('end', () => resolve({ ok: res.statusCode < 400, status: res.statusCode, text: body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) }));
      });
      req.on('timeout', () => req.destroy(new Error('timed out')));
      req.on('error', (e) => resolve({ ok: false, status: 0, text: e.code === 'ECONNREFUSED' ? 'Nothing is listening there any more; the CLI may have timed out. Run the login again.' : e.message }));
    });
    this.signIns.set(agent.id, { ...s, finished: { ...result, at: now() } });
    this.changed(agent);
    return this.view(this.store.get(agent.id));
  }

  /**
   * Continue a Claude agent's conversation in the Claude desktop app (`claude --desktop --resume`):
   * its session here is closed first, and it waits until you resume it here, where it picks up
   * what was said in the desktop app (the same session).
   */
  async openInDesktop(ref) {
    const agent = this.mustGet(ref);
    const err = (status, message) => Object.assign(new Error(message), { status });
    if ((agent.engine ?? DEFAULT_ENGINE) !== 'claude') throw err(409, 'Only Claude Code sessions open in the Claude desktop app');
    if (agent.isolation === 'container') throw err(409, 'Its session runs in a container; the desktop app cannot reach it');
    if (agent.movedTo) throw err(409, `${agent.name} moved to ${agent.movedTo.machine}; open it in the desktop app there`);
    if (!agent.sessionId) throw err(409, 'It has no session yet: start it first');
    if (!agent.workdir || !fs.existsSync(agent.workdir)) throw err(409, `Working folder ${agent.workdir} no longer exists`);
    if (this.runtimes.get(agent.id)?.pty) await this.stop(agent.id);
    const args = [...(this.config.claudeArgs ?? []), '--desktop', '--resume', agent.sessionId];
    // In a terminal of its own: Claude Code refuses --desktop when its output isn't one.
    const out = await new Promise((resolve) => {
      let child;
      try {
        child = pty.spawn(this.config.claudeBin, args, { name: 'xterm-256color', cols: 120, rows: 30, cwd: agent.workdir, env: { ...process.env, FORCE_COLOR: '0' } });
      } catch (e) {
        return resolve({ code: -1, text: e.message });
      }
      let text = '';
      child.onData((d) => (text = (text + d).slice(-4000)));
      const timer = setTimeout(() => {
        child.kill();
        resolve({ code: null, text });
      }, 30_000);
      child.onExit(({ exitCode }) => {
        clearTimeout(timer);
        resolve({ code: exitCode, text });
      });
    });
    if (out.code !== 0) {
      const why = out.text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').trim().split('\n').filter(Boolean).slice(-3).join(' ') || (out.code === null ? 'it did not finish in 30 seconds' : `exit code ${out.code}`);
      throw err(502, `Couldn't open it in the Claude desktop app: ${why}`);
    }
    this.patch(agent.id, { desktop: { at: now(), sessionId: agent.sessionId } });
    this.changed(this.store.get(agent.id));
    return this.view(this.store.get(agent.id));
  }

  // ------------------------------------------------- sessions started elsewhere

  /** Claude Code sessions started outside AI Agent Manager (in a terminal or the Claude desktop app), to continue here. */
  scanSessions({ days = 30 } = {}) {
    const known = new Set(this.store.list().flatMap((a) => a.sessions.map((x) => x.id)));
    return scanClaudeSessions({ days: Math.max(1, Math.min(365, Number(days) || 30)), known, excludeDir: paths.home });
  }

  /**
   * Continue sessions as agents, in the folder each ran in. One still open in a terminal is
   * refused (two places writing one conversation mixes it up) unless `copy`: then the agent
   * continues a copy under a new session ID and the terminal keeps the original.
   */
  importSessions(list, { start = true, copy = false } = {}) {
    const wanted = new Set((Array.isArray(list) ? list : []).map((x) => String(x?.sessionId ?? x)));
    if (!wanted.size) throw Object.assign(new Error('Pick at least one session'), { status: 400 });
    const found = this.scanSessions({ days: 365 }).filter((x) => wanted.has(x.sessionId));
    const out = [];
    for (const s of found) {
      if (!s.exists) {
        out.push({ sessionId: s.sessionId, error: `Its folder ${s.cwd} no longer exists` });
        continue;
      }
      if (s.inUse && !copy) {
        out.push({ sessionId: s.sessionId, error: `Still open in ${s.source === 'desktop' ? 'the Claude desktop app' : 'a terminal'}: close it there first, or continue a copy` });
        continue;
      }
      let sessionId = s.sessionId;
      if (s.inUse) {
        sessionId = crypto.randomUUID();
        ENGINES.claude.copySession({ fromCwd: s.cwd, toCwd: s.cwd, fromId: s.sessionId, toId: sessionId });
      }
      const intent = (s.title && s.title.length > 8 ? s.title : s.firstAsk).replace(/\s+/g, ' ').slice(0, 300);
      const agent = this.create({
        intent,
        dir: s.cwd,
        worktree: false,
        engine: 'claude',
        start,
        sessionId,
        imported: { from: s.source === 'desktop' ? 'desktop' : 'terminal', sessionId: s.sessionId, copy: sessionId !== s.sessionId, at: now() },
      });
      out.push({ sessionId: s.sessionId, agentId: agent.id, name: agent.name });
    }
    for (const id of wanted) if (!found.some((x) => x.sessionId === id)) out.push({ sessionId: id, error: 'No such session (or it belongs to an agent already)' });
    return out;
  }

  /** Save a file the user attached in the UI, so its path can be handed to Claude. */
  /**
   * A request with its attachments listed, for work that starts several agents from one request
   * (a team, a race): the files are copied once to a shared folder they all read.
   */
  withSharedAttachments(intent, attachments) {
    const staged = stagedFiles(attachments);
    if (!staged.length) return intent;
    const files = copyAttachments(staged, path.join('shared', crypto.randomBytes(4).toString('hex')));
    return [String(intent ?? '').trim(), attachmentNote(files)].filter(Boolean).join('\n\n');
  }

  /** Staged uploads as text, for a model to read (the builder's attachments): name and up to 100 KB each. */
  stagedText(attachments) {
    return stagedFiles(attachments).map((f) => ({ name: path.basename(f).replace(/^\d{4}-\d\d-\d\dT[\d-]+Z-[0-9a-f]{6}-/, ''), text: fs.readFileSync(f, 'utf8').slice(0, 100_000) }));
  }

  /** A file attached before its agent exists (New agents, Ask); create() copies it to the agent. */
  stageUpload(name, data) {
    fs.mkdirSync(stagedDir(), { recursive: true });
    // Staged files nobody used are dropped after 30 days (a backlog item may wait that long).
    const old = Date.now() - 30 * 86_400_000;
    for (const f of fs.readdirSync(stagedDir())) {
      try {
        if (fs.statSync(path.join(stagedDir(), f)).mtimeMs < old) fs.rmSync(path.join(stagedDir(), f), { force: true });
      } catch {}
    }
    const file = path.join(stagedDir(), `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}-${safeName(name)}`);
    fs.writeFileSync(file, data);
    return { path: file, name: safeName(name), size: data.length };
  }

  saveUpload(ref, name, data) {
    const agent = this.mustGet(ref);
    const safe = safeName(name);
    const dir = path.join(paths.uploads, agent.id);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${safe}`);
    fs.writeFileSync(file, data);
    return { path: file, size: data.length };
  }

  // --------------------------------------------------------------- tracking

  addLink(ref, { type, value, title }) {
    const agent = this.mustGet(ref);
    value = (value ?? '').trim();
    if (!value) throw Object.assign(new Error('Link value is required'), { status: 400 });
    if (type === 'pr') {
      const pr = { ...prFromUrl(value, 'manual'), ...(title ? { title } : {}) };
      agent.prs[pr.url] = { ...agent.prs[pr.url], ...pr };
      agent.dismissed = agent.dismissed.filter((k) => k !== pr.url);
    } else if (type === 'bug') {
      const bug = { ...bugFromRef(value, 'manual'), ...(title ? { title } : {}) };
      agent.bugs[bug.key] = { ...agent.bugs[bug.key], ...bug };
      agent.dismissed = agent.dismissed.filter((k) => k !== bug.key);
    } else {
      throw Object.assign(new Error('type must be "pr" or "bug"'), { status: 400 });
    }
    this.store.save();
    this.changed(agent);
    if (type === 'pr') this.refresh(agent.id, { withPrs: true }).catch(() => {});
    return this.view(agent);
  }

  removeLink(ref, { type, key }) {
    const agent = this.mustGet(ref);
    const bag = type === 'pr' ? agent.prs : agent.bugs;
    if (bag[key]) {
      delete bag[key];
      if (!agent.dismissed.includes(key)) agent.dismissed.push(key);
      this.store.save();
      this.changed(agent);
    }
    return this.view(agent);
  }

  mergeLinks(agent, bag, items, keyOf) {
    let changed = false;
    for (const item of items) {
      const key = keyOf(item);
      if (!key || agent.dismissed.includes(key)) continue;
      const cur = bag[key];
      if (!cur) {
        bag[key] = item;
        changed = true;
        continue;
      }
      const merged = { ...cur };
      for (const [k, v] of Object.entries(item)) {
        if (k === 'source') continue;
        if (v != null && merged[k] !== v) merged[k] = v;
      }
      if ((SOURCE_RANK[item.source] ?? 0) > (SOURCE_RANK[cur.source] ?? 0) && key !== agent.reviewing?.url) merged.source = item.source;
      if (JSON.stringify(merged) !== JSON.stringify(cur)) {
        bag[key] = merged;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Claude may switch to a new session ID mid-run (e.g. /clear). Adopt a new
   * transcript in this agent's folder if nothing else claims it.
   */
  adoptSessions(agent) {
    const rt = this.runtimes.get(agent.id);
    if (!rt?.pty) return false;
    const known = new Set(this.store.list().flatMap((a) => a.sessions.map((s) => s.id)));
    const engine = engineOf(agent);
    const candidates = engine.recentSessions(agent.workdir, rt.startedAt - 1000).filter((f) => !known.has(f.sessionId));
    if (candidates.length !== 1) return false;
    const [cand] = candidates;
    // Not someone else's: a headless run (claude -p) in this folder, or a session a claude in a
    // terminal has open (or may have: a plain claude running in this same folder).
    if (agent.engine === 'claude' || !agent.engine) {
      try {
        const fd = fs.openSync(engine.sessionFile(agent.workdir, cand.sessionId), 'r');
        const buf = Buffer.alloc(8192);
        fs.readSync(fd, buf, 0, buf.length, 0);
        fs.closeSync(fd);
        if (/"entrypoint":"(?!cli")/.test(buf.toString('utf8'))) return false;
      } catch {}
      const running = runningClaude();
      let here = agent.workdir;
      try {
        here = fs.realpathSync(agent.workdir);
      } catch {}
      if (running.ids.has(cand.sessionId) || running.cwds.has(here) || running.cwds.has(agent.workdir)) return false;
    }
    let currentMtime = 0;
    try {
      currentMtime = fs.statSync(engine.sessionFile(agent.workdir, agent.sessionId)).mtimeMs;
    } catch {}
    if (currentMtime > cand.mtimeMs) return false;
    agent.sessions.push({ id: cand.sessionId, createdAt: now(), starts: 1, lastStartedAt: now(), adopted: true });
    agent.sessionId = cand.sessionId;
    return true;
  }

  /** The requirement trace of an agent (trace.js), from its proof as it is on disk. */
  /**
   * The scope fence (fence.js), worked out again only when its changes, brief or allowed areas
   * change: { drift: [{ area, files, lines }], allowed }, or null when there is nothing to say.
   */
  fenceFor(agent) {
    const cs = this.changeSets.get(agent.id);
    if (!cs?.files || !Object.keys(cs.files).length) return null;
    const allowed = agent.scope?.allowed ?? [];
    const mtime = (f) => {
      try {
        return fs.statSync(f(agent.id)).mtimeMs;
      } catch {
        return 0;
      }
    };
    const key = `${cs.at}|${agent.brief?.updatedAt}|${allowed.join(',')}|${mtime(intentPath)}|${mtime(specPath)}|${mtime(planPath)}|${agent.acceptance?.points?.length ?? 0}|${agent.intent?.length}|${agent.memo?.agreedAt ?? ''}`;
    const hit = this.fences.get(agent.id);
    if (hit?.key === key) return hit.value;
    const read = (f) => {
      try {
        return fs.readFileSync(f(agent.id), 'utf8');
      } catch {
        return '';
      }
    };
    const b = agent.brief ?? {};
    const text = [agent.intent, read(intentPath), read(specPath), read(planPath), b.problem, b.solution, memoScope(agent.memo?.memo), ...(agent.acceptance?.points ?? []).map((p) => p.text ?? p)].join('\n');
    const f = fenceOf({ files: cs.files, text: withoutLeftOut(text), allowed });
    const value = f.drift.length || allowed.length || f.judged ? { drift: f.drift.map(({ area, files, lines }) => ({ area, files: files.slice(0, 8), lines })), allowed, judged: f.judged } : null;
    this.fences.set(agent.id, { key, value });
    return value;
  }

  /** The person on the fence: `allow` an area (in scope from now on), or `pull` it back (it is told). */
  setFence(ref, { allow, pull } = {}) {
    const agent = this.mustGet(ref);
    if (allow) {
      const area = String(allow).trim();
      if (!area) throw Object.assign(new Error('Which area?'), { status: 400 });
      this.patch(agent.id, { scope: { ...agent.scope, allowed: [...new Set([...(agent.scope?.allowed ?? []), area])] } });
    } else if (pull) {
      const drift = this.fenceFor(agent)?.drift ?? [];
      if (!drift.length) throw Object.assign(new Error('It is not changing anything outside its task'), { status: 409 });
      this.tell(agent.id, pullBackMessage(drift), { source: 'fence' });
      this.patch(agent.id, { scope: { ...agent.scope, pulledAt: now() } });
    } else throw Object.assign(new Error('allow (an area) or pull is required'), { status: 400 });
    return this.view(this.store.get(agent.id));
  }

  /**
   * Why is this line here (blame.js): the moment in its conversation that wrote line `lineNo` of
   * `file` (or the given `text`), from its sessions' transcripts and their subagents'.
   */
  whyLine(ref, { file, line: lineNo, text } = {}) {
    const agent = this.mustGet(ref);
    if ((agent.engine ?? DEFAULT_ENGINE) !== 'claude') throw Object.assign(new Error('Only for Claude Code agents for now'), { status: 409 });
    if (!agent.workdir) throw Object.assign(new Error('It has no folder yet'), { status: 409 });
    file = String(file ?? '').replace(/^\.?\//, '');
    const abs = path.resolve(agent.workdir, file);
    const inside = (p, root) => p.startsWith(`${root}${path.sep}`);
    if (!file || !inside(abs, path.resolve(agent.workdir))) throw Object.assign(new Error('A file in its folder is required'), { status: 400 });
    // A link inside its folder that leads out of it is not followed.
    const root = fs.realpathSync(agent.workdir);
    let real = path.resolve(root, file);
    try {
      real = fs.realpathSync(abs);
    } catch {}
    if (!inside(real, root)) throw Object.assign(new Error('A file in its folder is required'), { status: 400 });
    if (text == null) {
      const n = Number(lineNo);
      if (!Number.isInteger(n) || n < 1) throw Object.assign(new Error('line (a number from 1) or text is required'), { status: 400 });
      let lines;
      try {
        lines = fs.readFileSync(abs, 'utf8').split('\n');
      } catch {
        throw Object.assign(new Error(`No file ${file} in its folder`), { status: 404 });
      }
      if (n > lines.length) throw Object.assign(new Error(`${file} has ${lines.length} lines`), { status: 400 });
      text = lines[n - 1];
    }
    const files = (agent.sessions ?? []).flatMap((s) => [
      { session: s.id, file: transcriptPath(agent.workdir, s.id) },
      ...subagentTranscripts(agent.workdir, s.id).map((f) => ({ session: s.id, file: f })),
    ]);
    return { file, line: lineNo == null ? null : Number(lineNo), text, ...blameLine(readTranscripts(files), { file, line: text, workdir: agent.workdir }) };
  }

  traceFor(agent) {
    if (!this.proof || (agent.acceptance?.status !== 'agreed' && !agent.docs?.scorecard?.data?.criteria?.length)) return null;
    const p = this.proof.forScore(agent);
    return traceOf(agent, p.entries, p.rerun);
  }

  /**
   * Keep an agent's work private, allow sharing it, or go back to what was read (private.js). The
   * person's call. When it becomes private from outside its session, the agent is told.
   */
  setPrivate(ref, { private: keep = null, note = '' } = {}) {
    const agent = this.mustGet(ref);
    const before = keptPrivate(agent);
    this.patch(agent.id, ideaPatch(agent, { private: keep, note }));
    const cur = this.store.get(agent.id);
    if (keep === true && !before && this.runtimes.get(agent.id)?.pty) this.tell(agent.id, PRIVATE_MESSAGE);
    return this.view(cur);
  }

  /** The work as it is when the agent writes its self-review (git.changes' fingerprint). */
  async markChecklist(id) {
    const agent = this.store.get(id);
    if (!agent) return;
    await this.updateChanges(agent, { force: true }).catch(() => {});
    const sig = this.changeSets.get(id)?.sig ?? null;
    if (this.store.get(id)) this.patch(id, { checklistMark: { at: new Date().toISOString(), sig } });
  }

  /** Its "## Skill proposal": { name, folder, description, changed, body, sig, decided } or null. */
  /** Whether this agent is asked to propose skills: on, and the skill policy allows it in its project. */
  proposalsOn(agent) {
    if (this.config.skillProposals === false) return false;
    const allow = skillPolicy(this.config.skillPolicy).proposals;
    if (allow === true) return true;
    if (allow === false) return false;
    const info = this.projectInfo(agent);
    return allow.includes(info.shortcut) || allow.includes(info.key);
  }

  proposalView(agent) {
    const p = agent.brief?.skill;
    if (!p) return null;
    const sig = crypto.createHash('sha1').update(`${p.folder}\0${p.description ?? ''}\0${p.body}`).digest('hex').slice(0, 12);
    const d = agent.skillDecision;
    // Its project's skills folder, when the project has a folder here (else only yours).
    const entry = Object.values(this.store.data.projects ?? {}).find((x) => x.key === projectOf(agent).key);
    const project = entry?.dir && fs.existsSync(entry.dir) ? { place: `project:${entry.shortcut ?? entry.key}`, name: entry.name ?? entry.shortcut } : null;
    // Looked at where it would go: a key in it, what it names that is not there, the skill already there (server.js).
    const check = this.skillCheck?.(p, project?.place ?? 'personal', sig) ?? null;
    // The same as the skill already there: nothing to decide.
    const decided = d?.sig === sig ? d : check?.existing?.same ? { sig, state: 'same', skill: check.existing.id } : null;
    return { ...p, sig, project, check, decided };
  }

  /** You added its proposed skill ('added', with where) or put it off ('dismissed'): the same proposal is not offered again. */
  decideProposal(ref, state, extra = {}) {
    const agent = this.mustGet(ref);
    const p = this.proposalView(agent);
    if (!p) throw Object.assign(new Error(`${agent.name} has not proposed a skill`), { status: 404 });
    this.patch(agent.id, { skillDecision: { sig: p.sig, state, at: new Date().toISOString(), ...extra } });
    return this.view(this.store.get(agent.id));
  }

  /** The person sends the self-review's no's and contradicted answers back to the agent. */
  sendChecklist(ref) {
    const agent = this.mustGet(ref);
    const c = this.view(agent).checklist;
    if (!toFix(c).length) throw Object.assign(new Error('Nothing in its self-review to send: no answer says no or is contradicted'), { status: 400 });
    this.tell(agent.id, checklistMessage(c), { source: 'self-review' });
    this.patch(agent.id, { checklistSent: { at: new Date().toISOString(), keys: toFix(c).map((i) => i.key) } });
    return this.view(this.store.get(agent.id));
  }

  // -------------------------------------------------------------- intent files (intentspec.js)

  /** The language a folder already has; Rattle only while it is on (rattle.js). */
  languageAt(dir) {
    return this.rattle.on && isRattleProject(dir) ? 'Rattle' : projectLanguage(dir);
  }

  /** The intent file among staged attachments, checked (throws 400 with its problems), or null. Its text is `source`. */
  intentIn(attachments) {
    const yaml = stagedFiles(attachments).filter((f) => /\.ya?ml$/i.test(f));
    const hit = yaml.length ? intentFileAmong(yaml.map((f) => [path.basename(f).replace(/^\d{4}-\d\d-\d\dT[\d-]+Z-[0-9a-f]{6}-/, ''), fs.readFileSync(f, 'utf8')])) : null;
    return hit ? { ...hit.spec, source: hit.text } : null;
  }

  /**
   * With your l2 on (l2design.js): run it on an intent file before an agent starts from it, so the
   * agent starts from its design. One it cannot run on is refused, with l2's reason.
   * → the spec with its result (or as it was, when l2 is off).
   */
  async designIntent(spec) {
    if (!spec?.source || !this.l2.settings().on) return spec;
    const r = await this.l2.design(spec.source, spec.file);
    if (!r.ok) throw Object.assign(new Error(`l2 could not run on ${spec.file}: ${r.error}. Fix the file, or turn off "Run l2 first" (agentmgr intent l2 off).`), { status: 400, l2: r });
    return { ...spec, l2: r };
  }

  /** At create: what l2 found for this file ({ l2 }), or that it is still to run ({ l2: { pending } }); {} with l2 off. */
  l2For(spec, source) {
    if (spec.l2) return { l2: spec.l2 };
    if (!source || !this.l2.settings().on) return {};
    return { l2: this.l2.cached(source) ?? { pending: true } };
  }

  /** l2 on an agent's intent file, now (before it starts). One that fails is shown on its page; the agent starts without a design. */
  async finishL2(id) {
    const src = this.l2Sources.get(id);
    this.l2Sources.delete(id);
    const r = src ? await this.l2.design(src.text, src.file) : { ok: false, error: 'the daemon restarted before l2 ran on it' };
    const agent = this.store.get(id);
    if (!agent?.intentSpec) return;
    this.patch(id, { intentSpec: { ...agent.intentSpec, l2: r } });
    if (r.ok) this.copyL2Report(id);
  }

  /** l2's full record next to the agent's brief, for it to read. */
  copyL2Report(id) {
    const from = this.l2.reportPath(this.store.get(id)?.intentSpec?.l2);
    if (!from) return;
    try {
      fs.mkdirSync(briefDir(id), { recursive: true });
      fs.copyFileSync(from, path.join(briefDir(id), L2_REPORT));
    } catch {}
  }

  /** The spec with where each id stands, from its EVIDENCE.md text and its proof entries. */
  withEvidence(spec, text, proof) {
    const rows = evidenceOf(spec, parseEvidence(text), proof, spec.accepted);
    return { ...spec, rows, counts: countsOf(rows), gate: gateOf(spec, rows) };
  }

  /** Read its evidence again when that, its proof or what you accepted changed. */
  reloadIntent(id) {
    if (!this.store.get(id)?.intentSpec) return;
    this.proof?.reload(id); // its runs count only as its proof has them
    const agent = this.store.get(id);
    let text = '';
    let at = null;
    try {
      const file = path.join(briefDir(id), EVIDENCE_FILE);
      at = fs.statSync(file).mtimeMs;
      text = fs.readFileSync(file, 'utf8');
    } catch {}
    const sig = `${at}|${agent.proofDoc?.mtimeMs ?? null}|${(agent.intentSpec.accepted?.ids ?? []).join(',')}`;
    if (agent.intentSpec.sig === sig) return;
    // Given the default but built in another (the request named it): the page says what is there.
    let chosen = agent.intentSpec.chosen;
    const built = chosen?.byDefault ? this.languageAt(agent.workdir) : null;
    if (built && !built.includes(chosen.language)) chosen = { language: built, why: 'what the agent built it in, not the default' };
    this.patch(id, { intentSpec: { ...this.withEvidence({ ...agent.intentSpec, chosen }, text, this.proof?.read(id) ?? []), sig, evidenceAt: at ? new Date(at).toISOString() : null } });
  }

  /** Its intent: each id with where it stands, and whether it may merge. */
  intentOf(ref) {
    const agent = this.mustGet(ref);
    if (!agent.intentSpec) throw Object.assign(new Error('This agent has no intent file'), { status: 404 });
    this.reloadIntent(agent.id);
    const s = this.store.get(agent.id).intentSpec;
    return { id: agent.id, name: agent.name, ...s, language: s.chosen ?? languageFor(s.language, null) };
  }

  /** The person takes the required ids not shown as they are: the work may merge; the agent is told. */
  acceptIntent(ref, { note } = {}) {
    const agent = this.mustGet(ref);
    const v = this.intentOf(agent.id);
    const open = v.rows.filter((r) => r.required && !['shown', 'accepted'].includes(r.state)).map((r) => r.id);
    if (!open.length) throw Object.assign(new Error('Every required id is shown: there is nothing to accept'), { status: 409 });
    note = String(note ?? '').trim().slice(0, 1000) || null;
    this.patch(agent.id, { intentSpec: { ...this.store.get(agent.id).intentSpec, accepted: { ids: [...(v.accepted?.ids ?? []), ...open], note: [v.accepted?.note, note].filter(Boolean).join('\n') || null, at: now() }, sig: null } });
    this.tell(agent.id, `The user accepted these intent ids as they are, without more evidence: ${open.join(', ')}.${note ? `\n\nFrom the user:\n${note}` : ''}`, { source: 'intent' });
    return this.intentOf(agent.id);
  }

  /** Pick up changes to the agent's brief file. */
  reloadBrief(id) {
    const agent = this.store.get(id);
    if (!agent) return;
    const before = agent.brief; // patch() below changes agent.brief in place
    this.proof?.reload(id);
    this.reloadIntent(id);
    const brief = loadBrief(id, before);
    if (brief) {
      this.patch(id, { brief });
      // Its self-review changed: what the work was then, so a later change marks the answers as earlier.
      if (brief.checklist?.length && JSON.stringify(brief.checklist) !== JSON.stringify(before?.checklist ?? [])) this.markChecklist(id);
      const finished = brief.status === 'done' && before?.status !== 'done';
      // Asked to improve: its next update of the brief as done is scored again (also with auto off).
      const improved = brief.status === 'done' && agent.improving && brief.updatedAt !== agent.improving.briefAt;
      // The agent says it is done: have the judge check the work before the person looks.
      if (finished) this.emit('finished', this.store.get(id));
      // A bug hunt's findings are checked one by one instead (bughunt.js).
      if (agent.hunting) return;
      // Reviewed in rounds before a pull request (prereview.js): the review and the score wait for their end.
      const rounds = !NO_REPO.has(agent.kind) && this.changesSource && this.preReview?.brief(agent, { finished });
      // A change under a high-risk path is reviewed by another model, also with review rounds off (standards.js).
      if (finished && !rounds && !NO_REPO.has(agent.kind) && this.changesSource) this.standards?.finished(agent).catch((e) => this.log?.(`standards: ${e.message}`));
      // Links its changes add that break the project's architecture rules are told to it (archrules.js).
      if (finished && !NO_REPO.has(agent.kind) && !agent.reviewing) this.checkArchRules(agent).catch((e) => console.log(`[agentmgr] architecture rules: ${e.message}`));
      if (finished && this.judge.enabled && !rounds) this.requestReview(id, { trigger: 'brief' }).catch(() => {});
      // ...and score it for the reviewer ("scorecard": { "auto": false } in config.json turns this off).
      // The points were agreed (or changed) after the last score: the brief saying done again is checked against them.
      const reagreed = brief.status === 'done' && agent.acceptance?.status === 'agreed' && agent.docs?.scorecard?.data && agent.docs.scorecard.acceptanceAt !== agent.acceptance.agreedAt;
      if ((improved || reagreed || (finished && this.config.scorecard?.auto !== false && !rounds)) && !NO_REPO.has(agent.kind) && this.changesSource) this.summarize(id, 'scorecard').catch(() => {});
      // ...and read it for what it is worth and what kind of idea it is (Insights), so work that may be worth
      // protecting is noticed without anyone asking ("insights": { "auto": false } in config.json turns this off).
      if (finished && this.config.insights?.auto !== false && !NO_REPO.has(agent.kind)) this.summarize(id, 'insights').catch(() => {});
    }
    // Its memo or its prototype's report, written or revised: it waits for the person (memo.js).
    if (agent.memo) this.memos.reload(id);
    if (agent.behavior) this.behaviors.reload(id);
    // Its points for what done means, written or revised in the spec: they wait for the person.
    if (this.acceptanceWaits(agent)) {
      let at = null;
      try {
        at = fs.statSync(specPath(id)).mtime.toISOString();
      } catch {}
      if (at && at !== agent.acceptance.specAt) {
        const points = parseCriteria(readSpecDoc(id, 'spec')?.markdown);
        const cur = this.store.get(id).acceptance;
        this.patch(id, { acceptance: { ...cur, specAt: at, ...(points.length ? { status: 'review', points: points.map((text, i) => ({ id: `A${i + 1}`, text, from: 'agent' })), updatedAt: at } : {}) } });
      }
    }
    if (agent.planReview) {
      const file = loadPlanFile(id, agent.planReview);
      // A new or revised plan waits for review again, unless it was already approved (then it's a progress update).
      if (file) this.patch(id, { planReview: { ...agent.planReview, ...file, status: agent.planReview.status === 'approved' ? 'approved' : 'review' } });
      // Its flow (planflow.js), shown with the plan.
      const flow = loadFlowFile(id, this.store.get(id).planReview);
      if (flow) this.patch(id, { planReview: { ...this.store.get(id).planReview, ...flow } });
    }
    // A debug report written or updated: the page hears, and draws it.
    if (agent.debug) {
      let at = null;
      try {
        at = fs.statSync(debugPath(id)).mtime.toISOString();
      } catch {}
      if (at !== (agent.debug.reportAt ?? null)) this.patch(id, { debug: { ...this.store.get(id).debug, reportAt: at } });
    }
    // And for a security audit.
    if (agent.security) {
      let at = null;
      try {
        at = fs.statSync(securityPath(id)).mtime.toISOString();
      } catch {}
      if (at !== (agent.security.reportAt ?? null)) this.patch(id, { security: { ...this.store.get(id).security, reportAt: at } });
    }
    // The same for a reverse-engineering report.
    if (agent.reverse) {
      let at = null;
      try {
        at = fs.statSync(reversePath(id)).mtime.toISOString();
      } catch {}
      if (at !== (agent.reverse.reportAt ?? null)) this.patch(id, { reverse: { ...this.store.get(id).reverse, reportAt: at } });
    }
  }

  // -------------------------------------------------------------- plan review

  /** The steps of an agent's PLAN.md, with which are done (issues.js planStepList); read again when it changes. */
  planStepsOf(agent) {
    let st;
    try {
      st = fs.statSync(planPath(agent.id));
    } catch {
      return null;
    }
    this.planStepCache ??= new Map();
    const hit = this.planStepCache.get(agent.id);
    if (hit?.mtimeMs === st.mtimeMs) return hit.steps;
    let steps = null;
    try {
      const list = planStepList(fs.readFileSync(planPath(agent.id), 'utf8').slice(0, 200_000));
      steps = list.length ? list : null;
    } catch {}
    this.planStepCache.set(agent.id, { mtimeMs: st.mtimeMs, steps });
    return steps;
  }

  /** The names of an agent's project components, for its instructions: as found by AI, else its top folders. */
  componentNames(agent) {
    const project = this.projectInfo(agent);
    const notes = project && this.store.data.logicalNotes?.[project.key];
    if (notes?.components?.length) return notes.components.map((c) => c.name);
    try {
      return fs
        .readdirSync(agent.workdir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !['node_modules', 'dist', 'build', 'vendor', 'coverage', 'target'].includes(d.name))
        .map((d) => d.name)
        .slice(0, 24);
    } catch {
      return [];
    }
  }

  /** The agent's planned flow, against its code now and the project's architecture rules (planflow.js). */
  async planFlow(ref) {
    const agent = this.mustGet(ref);
    const f = agent.planReview?.flow;
    if (!f) throw Object.assign(new Error("The agent hasn't written its flow"), { status: 404 });
    if (f.error) return { error: f.error, at: agent.planReview.flowAt };
    const project = this.projectInfo(agent);
    const notes = (project && this.store.data.logicalNotes?.[project.key]) ?? null;
    let V = null;
    if (agent.workdir && fs.existsSync(agent.workdir)) V = logicalView(await this.designGraph(agent.workdir), { notes });
    const nameOf = new Map((V?.components ?? []).map((c) => [c.id, c.name]));
    const links = (V?.edges ?? []).filter((e) => !e.guessed).map((e) => ({ from: nameOf.get(e.from), to: nameOf.get(e.to) }));
    return { ...flowMarks(f, { links, names: [...nameOf.values()], rules: project ? this.archRules(project.key) : [] }), at: agent.planReview.flowAt };
  }

  /** Approve the plan (optionally with notes); the agent starts implementing. */
  approvePlan(ref, note, { force = false } = {}) {
    const agent = this.mustGet(ref);
    if (!agent.planReview || agent.planReview.status === 'approved' || (!force && agent.planReview.status !== 'review')) throw Object.assign(new Error('There is no plan waiting for review'), { status: 409 });
    this.patch(agent.id, { planReview: { ...agent.planReview, status: 'approved', decidedAt: now(), note: note?.trim() || null } });
    return this.tell(agent.id, `Plan approved. Go ahead and implement it, ticking each step in the plan file ("- [x]") as you finish it.${note?.trim() ? `\n\nNotes from the review:\n${note.trim()}` : ''}${this.memos.planApproved(agent.id)}`);
  }

  /** Send the plan back with what to change; the agent revises PLAN.md and waits again. */
  requestPlanChanges(ref, note) {
    const agent = this.mustGet(ref);
    if (!agent.planReview || agent.planReview.status === 'approved') throw Object.assign(new Error('There is no plan waiting for review'), { status: 409 });
    if (!note?.trim()) throw Object.assign(new Error('Say what should change'), { status: 400 });
    this.patch(agent.id, { planReview: { ...agent.planReview, status: 'changes', decidedAt: now(), note: note.trim() } });
    return this.tell(agent.id, `Plan changes requested. Revise the plan file and wait for approval again:\n${note.trim()}`);
  }

  // ------------------------------------------------------------ ground rules

  /**
   * Replace the person's ground rules. Sessions started from now on get them with their
   * instructions; with `tell`, the ones running now are told too. Returns the rules and how many
   * sessions were told.
   */
  setGroundRules(input, { tell = false } = {}) {
    const r = this.groundRules.set(input);
    let told = 0;
    if (tell && r.changed) {
      for (const [id, rt] of this.runtimes) {
        const agent = this.store.get(id);
        if (!rt.pty || !agent) continue;
        try {
          this.tell(id, groundRulesMessage(r.rules), { source: 'ground-rules' });
          told++;
        } catch {}
      }
    }
    return { ...r, told };
  }

  // -------------------------------------------------------------- acceptance

  /** Whether the agent is stopped until the person agrees on what done means. */
  acceptanceWaits(agent) {
    return Boolean(agent.acceptance?.wait) && ['writing', 'review'].includes(agent.acceptance.status);
  }

  /**
   * What done means for an agent: the agreed points with what the last scorecard found for each,
   * or (not agreed) the points its spec has now. `stale`: agreed or changed since they were checked.
   */
  acceptanceOf(ref) {
    const agent = this.mustGet(ref);
    const acc = agent.acceptance;
    const draft = acc?.status === 'agreed' ? [] : parseCriteria(readSpecDoc(agent.id, 'spec')?.markdown);
    if (acc?.status !== 'agreed') {
      const status = !acc ? 'none' : draft.length ? 'review' : 'writing';
      return { id: agent.id, name: agent.name, status, wait: this.acceptanceWaits(agent), draft, points: [], results: [], counts: acceptanceCounts([]), agreedAt: null, checkedAt: null, stale: false };
    }
    const sc = agent.docs?.scorecard;
    const current = Boolean(sc?.data) && sc.acceptanceAt === acc.agreedAt;
    const res = acceptanceResults(acc.points, current ? sc.data.criteria : null);
    return {
      id: agent.id,
      name: agent.name,
      status: 'agreed',
      wait: false,
      draft: [],
      points: acc.points,
      results: res,
      counts: acceptanceCounts(res),
      agreedAt: acc.agreedAt,
      checkedAt: current ? sc.at : null,
      // Checked against other points, or the brief moved on since: the result is not of the work as it is.
      stale: Boolean(sc?.data) && (!current || (sc.briefUpdatedAt ?? null) !== (agent.brief?.updatedAt ?? null)),
      scoring: Boolean(sc?.pending),
    };
  }

  /**
   * Agree on the points (as the agent wrote them, or as the person edited them). From here they
   * are kept by the app; an agent that is running is told them, one that was waiting goes ahead.
   */
  agreeAcceptance(ref, list) {
    const agent = this.mustGet(ref);
    if (NO_REPO.has(agent.kind)) throw Object.assign(new Error('Acceptance is for agents that work on a task'), { status: 400 });
    const prev = agent.acceptance;
    const draft = prev?.status === 'agreed' ? prev.points.filter((p) => p.from === 'agent').map((p) => p.text) : parseCriteria(readSpecDoc(agent.id, 'spec')?.markdown);
    const points = cleanPoints(list ?? draft, draft);
    const waiting = this.acceptanceWaits(agent);
    const changed = prev?.status === 'agreed';
    if (changed && prev.points.length === points.length && prev.points.every((p, i) => p.text === points[i].text)) return this.view(agent);
    this.patch(agent.id, { acceptance: { status: 'agreed', wait: false, points, agreedAt: now(), rounds: (prev?.rounds ?? 0) + 1, yours: points.filter((p) => p.from === 'you').length } });
    // A session at work hears now; one that isn't running reads them when it next starts (its work is scored against them either way).
    if (waiting || this.runtimes.get(agent.id)?.pty) return this.tell(agent.id, agreedMessage(points, { waiting, changed, planNext: Boolean(agent.planReview) && agent.planReview.status !== 'approved' }));
    // Already scored against other criteria: score it against these.
    if (agent.docs?.scorecard?.data && this.changesSource) this.summarize(agent.id, 'scorecard').catch(() => {});
    return this.view(this.store.get(agent.id));
  }

  /** Stop waiting for the person: the agent goes ahead with the criteria in its own spec. */
  skipAcceptance(ref) {
    const agent = this.mustGet(ref);
    if (!this.acceptanceWaits(agent)) throw Object.assign(new Error('The agent is not waiting for the acceptance points'), { status: 409 });
    this.patch(agent.id, { acceptance: null });
    return this.tell(agent.id, SKIPPED_MESSAGE);
  }

  /** Turn plan review on (before the agent has implemented anything) or off (no longer waits). */
  setPlanReview(ref, on) {
    const agent = this.mustGet(ref);
    if (on && !agent.planReview) {
      this.patch(agent.id, { planReview: { status: 'writing' } });
      const file = path.join(briefDir(agent.id), path.basename(planPath(agent.id)));
      fs.mkdirSync(briefDir(agent.id), { recursive: true });
      // A running session got its instructions at launch; tell it now.
      if (this.runtimes.get(agent.id)?.pty) return this.tell(agent.id, `Change of process: ${planReviewPrompt(file)} If you already changed files, list them in the plan.`);
    }
    if (!on && agent.planReview && agent.planReview.status !== 'approved') return this.approvePlan(agent.id, null, { force: true });
    return this.view(this.store.get(agent.id));
  }

  /**
   * Plain-language explanation of the intent and the brief's problem / solution, from a
   * separate one-shot Claude call with no tools and no MCP servers. The agent's own
   * session is never touched, so this never interrupts or adds context to its work.
   */
  explain(ref) {
    return this.summarize(ref, 'explain');
  }

  /** Why / What / How / Now in three tidy points each. */
  insights(ref) {
    return this.summarize(ref, 'insights');
  }

  /**
   * Think: the agent's work so far reviewed with ways of thinking (lenses.js), in a separate
   * one-off call like Explain. `lenses` (keys) picks them: those it was started with, else all.
   */
  think(ref, lenses, { background = false } = {}) {
    const agent = this.mustGet(ref);
    const keys = cleanLenses(lenses);
    this.patch(agent.id, { thinkLenses: keys.length ? keys : agent.lenses?.length ? agent.lenses : cleanLenses('all') });
    return background ? this.summarizeInBackground(agent.id, ['think']) : this.summarize(agent.id, 'think');
  }

  runThink(agent, ctx) {
    const cur0 = this.store.get(agent.id) ?? agent;
    const keys = cur0.thinkLenses?.length ? cur0.thinkLenses : cleanLenses('all');
    return this.oneShot(agent, thinkPrompt(ctx, keys), this.writerFor(agent)).then((markdown) => {
      const cur = this.store.get(agent.id);
      if (!cur) return null;
      return this.view(this.patch(agent.id, { thinking: { markdown, lenses: keys, at: now(), briefUpdatedAt: cur.brief?.updatedAt ?? null, pending: false, error: null, sentAt: null } }));
    });
  }

  /** Send to the agent: weigh these lenses now, in its session, with the review's suggestions when there is one. */
  sendThinking(ref, lenses) {
    const agent = this.mustGet(ref);
    const keys = cleanLenses(lenses);
    const use = keys.length ? keys : agent.thinking?.lenses?.length ? agent.thinking.lenses : agent.lenses?.length ? agent.lenses : cleanLenses('all');
    const fresh = agent.thinking?.markdown && String(agent.thinking.lenses) === String(use) ? agent.thinking.markdown : null;
    this.tell(agent.id, lensMessage(use, fresh), { source: 'app' });
    if (agent.thinking) this.patch(agent.id, { thinking: { ...agent.thinking, sentAt: now() } });
    return this.view(this.store.get(agent.id));
  }

  /**
   * At most `summaryConcurrency` one-off Claude calls (documents, explain,
   * insights) at once; the rest wait. Resolves to a release function.
   */
  summarySlot() {
    this.summaryRunning ??= 0;
    this.summaryQueue ??= [];
    const max = this.config.summaryConcurrency ?? 2;
    const release = () => {
      this.summaryRunning--;
      this.summaryQueue.shift()?.();
    };
    if (this.summaryRunning < max) {
      this.summaryRunning++;
      return Promise.resolve(release);
    }
    return new Promise((resolve) =>
      this.summaryQueue.push(() => {
        this.summaryRunning++;
        resolve(release);
      }),
    );
  }

  /** Start one or more summaries without waiting; returns the agent view right away. */
  summarizeInBackground(ref, kinds) {
    const agent = this.mustGet(ref);
    for (const kind of kinds) {
      if (!SUMMARIES[kind]) throw Object.assign(new Error(`Unknown document "${kind}"`), { status: 400 });
    }
    for (const kind of kinds) this.summarize(agent.id, kind).catch(() => {}); // errors are stored on the agent
    return this.view(this.store.get(agent.id));
  }

  /** A stakeholder document: analysis, design, flow, proposal, estimate or documentation. */
  document(ref, kind) {
    if (!SUMMARIES[kind]?.doc) throw Object.assign(new Error(`Unknown document "${kind}"`), { status: 400 });
    return this.summarize(ref, kind);
  }

  summarize(ref, kind) {
    const agent = this.mustGet(ref);
    this.explaining ??= new Map();
    const key = `${kind}:${agent.id}`;
    if (this.explaining.has(key)) return this.explaining.get(key);
    this.patch(agent.id, summaryPatch(agent, kind, { ...getSummary(agent, kind), pending: true, error: null }));
    const run = this.summarySlot()
      .then((release) =>
        this.explainContext(agent)
          .then(async (ctx) => (DOC_KINDS[kind]?.diff ? { ...ctx, diff: await this.docDiff(agent) } : ctx))
          .then((ctx) => (SUMMARIES[kind].run ? this[SUMMARIES[kind].run](agent, ctx) : this.runExplain(agent, { ...ctx, agentName: agent.name }, kind)))
          .finally(release),
      )
      .catch((e) => {
        const cur = this.store.get(agent.id);
        if (cur) this.patch(agent.id, summaryPatch(cur, kind, { ...getSummary(cur, kind), pending: false, error: e.message }));
        throw e;
      })
      .finally(() => this.explaining.delete(key));
    this.explaining.set(key, run);
    return run;
  }

  /** The agent's changes for a document that needs the code itself (Documentation: the API), cut to fit a prompt. */
  async docDiff(agent, max = 80_000) {
    if (!this.changesSource || NO_REPO.has(agent.kind) || !agent.workdir) return null;
    const diff = (await this.changesSource(agent.id).catch(() => null))?.diff ?? '';
    return diff.length > max ? `${diff.slice(0, max)}\n… (the rest of the diff was cut)` : diff;
  }

  /** What the agent is actually doing: its session, repo changes, live status and brief. */
  async explainContext(agent) {
    const v = this.view(agent);
    const file = briefPath(agent.id);
    const briefMarkdown = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const planningOnly = agent.planning && !agent.planning.handedOffAt && !agent.workdir;
    const sessionDir = planningOnly ? agent.planning.dir : agent.workdir;
    const engine = engineOf(agent);
    const { digest } = sessionDir ? engine.digest(engine.sessionFile(sessionDir, agent.sessionId)) : { digest: '' };
    const phase = v.runtime.planning ? 'planning while the workspace is prepared' : agent.status;
    const status = [
      `status: ${phase}${v.runtime.running ? (v.runtime.busy ? ' (working right now)' : ' (idle, waiting for the next instruction)') : ''}`,
      `priority: P${agent.priority ?? 2}`,
      v.runtime.attention ? `blocked on: ${v.runtime.attention} (waiting for the user to answer in the terminal)` : null,
      v.runtime.waiting ? `seems to be waiting on the user: ${v.runtime.waiting.summary}` : null,
      agent.error ? `error: ${agent.error}` : null,
      `last activity: ${v.runtime.lastOutputAt ?? agent.sessions.find((s) => s.id === agent.sessionId)?.lastActivity ?? 'unknown'}`,
      agent.repo ? `repo: ${agent.repo}` : null,
      agent.git?.branch ? `branch: ${agent.git.branch}${agent.baseRef ? ` (branched from ${agent.baseRef})` : ''}` : null,
      v.prs.length ? `PRs: ${v.prs.map((p) => `${p.url}${p.state ? ` [${p.state}]` : ''}${p.title ? ` ${p.title}` : ''}`).join('; ')}` : null,
      v.bugs.length ? `issues: ${v.bugs.map((b) => b.key).join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    let repo = '';
    if (agent.workdir) {
      const sha = agent.baseRef?.split(' @ ')[1];
      const ch = await git.changeSummary(agent.workdir, sha).catch(() => null);
      if (ch) {
        repo = [
          ch.commits.length ? `commits since branching:\n${ch.commits.join('\n')}` : 'no commits since branching',
          ch.uncommitted.length ? `uncommitted changes:\n${ch.uncommitted.join('\n')}` : 'no uncommitted changes',
          ch.diffstat ? `diffstat:\n${ch.diffstat}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
      }
    }
    // The spec and plan go along with the brief: what done means, and how it gets there.
    const extra = ['spec', 'plan'].map((n) => readSpecDoc(agent.id, n)?.markdown.trim()).filter(Boolean);
    // And its proof (proof.js): what it recorded of its checks, and what the app saw when it ran them again.
    const proof = this.proof?.forScore(agent);
    if (proof?.entries.length) extra.push(['# Proof of its checks, as the agent recorded it', ...proofFacts(proof.doc, proof.rerun), '', proofBlock(proof.entries, 4000)].join('\n'));
    return { intent: agent.intent, status, digest, repo, briefMarkdown: [briefMarkdown, ...extra].filter(Boolean).join('\n\n') };
  }

  /** The engine (and model) that writes an agent's summaries: its own when it can make a one-shot call, else Claude Code. */
  writerFor(agent) {
    const engine = engineOf(agent).supports.oneShot ? engineOf(agent) : engineOf(DEFAULT_ENGINE);
    return { engine, model: engine.id === DEFAULT_ENGINE ? this.config.explainModel : this.config.engines?.[engine.id]?.explainModel };
  }

  /**
   * Who double-checks the writer: `critique: { engine, model }` from config.json if set, else
   * another installed engine (a different provider sees different things), else the same
   * engine with another model.
   */
  criticFor(writer) {
    const pick = this.config.critique ?? {};
    const usable = (e) => e?.supports.oneShot && installed(e, this.config);
    if (pick.engine && usable(ENGINES[pick.engine])) return { engine: ENGINES[pick.engine], model: pick.model ?? this.config.engines?.[pick.engine]?.explainModel };
    const other = Object.values(ENGINES).find((e) => e.id !== writer.engine.id && usable(e));
    if (other) return { engine: other, model: other.id === DEFAULT_ENGINE ? this.config.explainModel : this.config.engines?.[other.id]?.explainModel };
    if (writer.engine.id === DEFAULT_ENGINE) return { engine: writer.engine, model: pick.model ?? (/opus/i.test(writer.model ?? '') ? 'sonnet' : 'opus') };
    return { engine: writer.engine, model: pick.model ?? writer.model };
  }

  runExplain(agent, ctx, kind = 'explain') {
    const { prompt } = SUMMARIES[kind];
    return this.oneShot(agent, prompt(ctx), this.writerFor(agent)).then((markdown) => {
      const cur = this.store.get(agent.id);
      if (!cur) return null;
      return this.view(
        this.patch(
          agent.id,
          summaryPatch(cur, kind, { markdown, at: now(), briefUpdatedAt: cur.brief?.updatedAt ?? null, pending: false, error: null }),
        ),
      );
    });
  }

  /** The agent's product, once: `command` in its folder with `input` on stdin; { ok, reply (its stdout), error }. */
  runProduct(agent, command, input, { timeoutMs = 60_000, signal } = {}) {
    return new Promise((resolve) => {
      const child = spawn(process.env.SHELL || '/bin/sh', ['-lc', command], { cwd: agent.workdir, env: this.childEnv(agent), detached: true });
      let out = '';
      let err = '';
      let why = null;
      const kill = (reason) => {
        why ??= reason;
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {}
      };
      const stop = () => kill('stopped');
      const timer = setTimeout(() => kill(`no reply within ${Math.round(timeoutMs / 1000)} seconds`), timeoutMs);
      signal?.addEventListener('abort', stop);
      child.stdout.on('data', (d) => out.length < 100_000 && (out += d));
      child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
      child.stdin.on('error', () => {}); // it doesn't read its input
      const end = (r) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        resolve(r);
      };
      child.on('error', (e) => end({ ok: false, reply: '', error: e.message }));
      child.on('close', (code) => end({ ok: code === 0 && !why, reply: out, error: why ?? (code === 0 ? null : `${err.trim() || out.trim().slice(-400)} (exit ${code})`) }));
      child.stdin.end(input);
    });
  }

  /** What the agent changed, as a hash: in its folder as it is, or in a commit (null when it isn't in the folder). See behavior.js. */
  async changePrint(agent, head) {
    const dir = agent.workdir;
    if (!dir || !fs.existsSync(dir) || !(await git.isGitRepo(dir))) return null;
    const tree = head ? await git.run('git', ['rev-parse', '--verify', '-q', `${head}^{commit}`], { cwd: dir, timeout: 30_000 }).catch(() => null) : (await git.snapshot(dir, 'agentmgr behavior checks'))?.tree;
    if (!tree) return null;
    const base = await this.baseSource?.(agent, head ?? 'HEAD'); // set by the server, as changesSource is
    return base ? changePrint(git.run, dir, base.sha, tree) : null;
  }

  /** One tool-less, read-only call to an engine; resolves to its text output. */
  oneShot(agent, text, { engine, model, timeoutMs = 300_000, tools, web, repoRead, stream, cwd = paths.home }) {
    // Some engines take the prompt as an argument instead of on stdin, and some need their extra
    // arguments after a subcommand (oneShotExtra: they place them). `tools`: Claude Code only, a
    // call that may use just these connector tools (and none of its own). `cwd`: where it runs, which
    // decides the project MCP servers it loads. `web`: Claude Code only, a call that may use just
    // these of its own tools (WebSearch, WebFetch).
    if (this.orgRules) {
      try {
        model = this.orgRules.helper(engine.id, model);
      } catch (e) {
        return Promise.reject(e);
      }
    }
    if (web && !engine.webArgs) return Promise.reject(new Error(`${engine.label} can't search the web here; Claude Code can`));
    // `repoRead`: Claude Code only, a call that may only read the folder it runs in (`cwd`).
    if (repoRead && !engine.repoReadArgs) return Promise.reject(new Error(`${engine.label} can't read a repository here; Claude Code can`));
    const extra = engine.extraArgs(this.config);
    const args = repoRead
      ? [...extra, ...engine.repoReadArgs(this.config, { model })]
      : web
      ? [...extra, ...engine.webArgs(this.config, { model, tools: web })]
      : tools
      ? [...extra, ...engine.connectorArgs(this.config, { model, tools, stream })]
      : engine.oneShotExtra ? engine.oneShotArgs(this.config, { model, prompt: text, extra }) : [...extra, ...engine.oneShotArgs(this.config, { model, prompt: text })];
    return new Promise((resolve, reject) => {
      const child = spawn(engine.bin(this.config), args, { cwd, env: this.childEnv(agent), stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0 && out.trim()) resolve(out.trim());
        else reject(new Error(`${engine.label} one-shot call failed (exit ${code}): ${(err || out).trim().slice(-300)}`));
      });
      child.stdin.end(engine.oneShotStdin === false ? '' : text);
    });
  }

  /**
   * The agent's changes explained one by one for review. `changesSource` (set by the server) gives
   * the same diff the review screen shows; the result is keyed by file and hunk header.
   */
  async runWalkthrough(agent, ctx) {
    if (!this.changesSource) throw new Error('Changes are not available here');
    const data = await this.changesSource(agent.id);
    const { hunks, cut } = walkthroughHunks(parseDiff(data.diff));
    if (!hunks.length) throw Object.assign(new Error('No changes to explain yet'), { status: 400 });
    const writer = this.writerFor(agent);
    const result = walkthroughFrom(parseJsonReply(await this.oneShot(agent, walkthroughPrompt({ ...ctx, hunks }), writer)), hunks);
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    return this.view(
      this.patch(
        agent.id,
        summaryPatch(cur, 'walkthrough', {
          data: result,
          cut,
          diffHash: hash(data.diff),
          markdown: walkthroughMarkdown(result, cur.name),
          writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}`,
          at: now(),
          briefUpdatedAt: cur.brief?.updatedAt ?? null,
          pending: false,
          error: null,
        }),
      ),
    );
  }

  /**
   * The understanding check: two or three questions about what the change does, to answer before
   * approving it. Made from the same diff as the walkthrough; the answers come with them.
   */
  async runUnderstanding(agent, ctx) {
    if (!this.changesSource) throw new Error('Changes are not available here');
    const data = await this.changesSource(agent.id);
    const { hunks } = walkthroughHunks(parseDiff(data.diff), { maxChars: 50_000 });
    if (!hunks.length) throw Object.assign(new Error('No changes to ask about yet'), { status: 400 });
    const writer = this.writerFor(agent);
    const questions = understandingFrom(parseJsonReply(await this.oneShot(agent, understandingPrompt({ ...ctx, hunks }), writer)), hunks);
    if (!questions.length) throw new Error('The model wrote no usable questions: try again');
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    return this.view(
      this.patch(
        agent.id,
        summaryPatch(cur, 'understanding', {
          data: { questions },
          diffHash: hash(data.diff),
          markdown: understandingMarkdown(questions, cur.name),
          writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}`,
          // What the person said about each (understanding.js): { [index]: true (knew it) | false }.
          knew: {},
          at: now(),
          pending: false,
          error: null,
        }),
      ),
    );
  }

  /** The person says whether they knew the answer to a question of the check (never the agent's call). */
  understandingKnew(ref, index, knew) {
    const agent = this.mustGet(ref);
    const u = agent.docs?.understanding;
    const i = Number(index);
    if (!u?.data?.questions?.[i]) throw Object.assign(new Error('No such question: make the check first'), { status: 404 });
    this.patch(agent.id, { docs: { ...agent.docs, understanding: { ...u, knew: { ...u.knew, [i]: knew === null ? undefined : Boolean(knew) } } } });
    return this.view(this.store.get(agent.id));
  }

  /**
   * The review scorecard (see scorecard.js): the same diff the review screen shows, scored against
   * the intent, spec and plan, with the facts the app measures capping what the model says.
   */
  async runScorecard(agent, ctx) {
    if (!this.changesSource) throw new Error('Changes are not available here');
    const data = await this.changesSource(agent.id);
    const { hunks, cut } = walkthroughHunks(parseDiff(data.diff), { maxChars: 50_000 });
    if (!hunks.length) throw Object.assign(new Error('No changes to score yet'), { status: 400 });
    const cur0 = this.store.get(agent.id) ?? agent;
    const doc = (n) => readSpecDoc(agent.id, n)?.markdown ?? '';
    // The repository's standards: its bar is run here, by the app, before the model is asked.
    const standards = (await this.standards?.assess(agent.id, data)) ?? null;
    const proof = this.proof?.forScore(cur0) ?? null;
    const breaks = this.mutate?.forScore(cur0, data.diffHash) ?? null;
    const f = scoreFacts({ files: data.files, prs: Object.values(cur0.prs ?? {}), brief: cur0.brief, plan: doc('plan'), spec: doc('spec'), standards, agreed: cur0.acceptance?.status === 'agreed' ? cur0.acceptance.points : null, proof, breaks, looks: cur0.looks ?? null, drift: this.driftOf(cur0) });
    const writer = this.writerFor(agent);
    const prompt = scorecardPrompt({ ...ctx, briefMarkdown: this.briefFile(agent.id).markdown ?? '', intentDoc: doc('intent'), specDoc: doc('spec'), planDoc: doc('plan'), proofDoc: proof?.entries?.length ? proofBlock(proof.entries) : '', hunks, facts: f, lessons: standards?.lessons ?? [] });
    const sc = combine(parseJsonReply(await this.oneShot(agent, prompt, writer)), f, hunks, { lessons: standards?.lessons ?? [], bar: standards?.bar ?? null });
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    // Each lesson's verdict, kept on the lesson: what tells when one has had its day (standards.js).
    if (sc.lessons?.length) this.standards?.record?.(cur, sc.lessons);
    return this.view(
      this.patch(agent.id, {
        ...summaryPatch(cur, 'scorecard', {
          data: sc,
          cut,
          diffHash: hash(data.diff),
          markdown: scorecardMarkdown(sc, cur.name),
          writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}`,
          postedTo: cur.docs?.scorecard?.postedTo ?? null,
          // After Improve: the score it had, to show how far it moved.
          improvedFrom: cur.improving ? cur.improving.from : null,
          at: now(),
          briefUpdatedAt: cur.brief?.updatedAt ?? null,
          // The agreed points it was checked against (acceptance.js); null when none were agreed then.
          acceptanceAt: f.agreed ? cur0.acceptance.agreedAt : null,
          pending: false,
          error: null,
        }),
        improving: null,
      }),
    );
  }

  /**
   * 4D review (fluency.js): how the person handled the job, scored on the AI Fluency framework's four
   * Ds against what the app counted, and the request rewritten as it could have been.
   */
  async runFluency(agent, ctx) {
    const facts = fluencyFacts(this.view(agent), ctx.digest);
    const writer = this.writerFor(agent);
    const data = parseFluency(parseJsonReply(await this.oneShot(agent, fluencyPrompt(ctx, facts), writer)));
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    const doc = { data, facts, writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}` };
    return this.view(
      this.patch(agent.id, summaryPatch(cur, 'fluency', { ...doc, markdown: fluencyMarkdown(doc, cur.name, cur.intent), at: now(), briefUpdatedAt: cur.brief?.updatedAt ?? null, pending: false, error: null })),
    );
  }

  /** The texts of an agent whose statements can be checked: its brief, and what was written about its work. */
  claimTexts(agent) {
    const brief = this.briefFile(agent.id).markdown ?? '';
    const u = agent.docs?.update;
    const of = {
      brief: { text: brief, at: agent.brief?.updatedAt ?? null },
      update: { text: u?.markdown ? [`Slack:\n${u.parts?.slack ?? ''}`, `Email: ${u.parts?.subject ?? ''}\n${u.parts?.email ?? ''}`, u.markdown].join('\n\n') : '', at: u?.at ?? null },
      explain: { text: agent.explanation?.markdown ?? '', at: agent.explanation?.at ?? null },
      insights: { text: agent.insights?.markdown ?? '', at: agent.insights?.at ?? null },
    };
    return Object.entries(CLAIM_TEXTS)
      .map(([key, label]) => ({ key, label, ...(of[key] ?? { text: agent.docs?.[key]?.markdown ?? '', at: agent.docs?.[key]?.at ?? null }) }))
      .filter((t) => t.text.trim());
  }

  /**
   * The claims check (see claims.js): each statement of fact in the agent's brief and in what was
   * written about its work, traced to a source by another model than the writer, and the app
   * checking the model: the statement is in the text, the quote in the source, the particulars exist.
   */
  async runClaims(agent, ctx) {
    const cur0 = this.store.get(agent.id) ?? agent;
    const texts = this.claimTexts(cur0);
    if (!texts.length) throw Object.assign(new Error('Nothing to check yet: no brief, update or explanation is written'), { status: 400 });
    const doc = (n) => readSpecDoc(agent.id, n)?.markdown ?? '';
    const cut = (s, max) => (s.length > max ? `${s.slice(0, max)}\n… (the rest was cut)` : s);
    const data = this.changesSource && !NO_REPO.has(agent.kind) && agent.workdir ? await this.changesSource(agent.id).catch(() => null) : null;
    const bar = cur0.standards?.bar?.results ?? [];
    const measured = [
      ctx.status,
      // Not the agent's own checks: those are its account, in its brief.
      data ? factLines(scoreFacts({ files: data.files, prs: Object.values(cur0.prs ?? {}), brief: null, plan: doc('plan'), spec: doc('spec'), standards: cur0.standards ?? null })).split('\n').filter((l) => !l.startsWith("the agent's own checks")).join('\n') : '',
      data?.files?.length ? `files changed:\n${data.files.map((f) => `${f.path} (+${f.added ?? 0} -${f.removed ?? 0})`).join('\n')}` : '',
      ...bar.map((r) => `quality bar check "${r.name}": ${r.ok ? 'passed' : 'failed'}`),
    ];
    const briefText = texts.find((t) => t.key === 'brief')?.text ?? '';
    const sources = [
      { name: 'What the app measured', text: measured.filter(Boolean).join('\n') },
      { name: 'The repository: commits and changed files', text: ctx.repo },
      { name: 'The changes themselves (the diff)', text: cut(data?.diff ?? '', 60_000) },
      { name: 'What was asked', text: [ctx.intent, doc('intent')].filter(Boolean).join('\n\n') },
      { name: 'The conversation with the agent', text: cut(ctx.digest ?? '', 30_000), own: true },
      { name: "The agent's spec and plan", text: cut([doc('spec'), doc('plan')].filter(Boolean).join('\n\n'), 20_000), own: true },
      { name: "The agent's brief", text: cut(briefText, 20_000), own: true, brief: true },
    ]
      .filter((s) => s.text?.trim())
      .map((s, i) => ({ ...s, id: `S${i + 1}`, own: Boolean(s.own) }));
    const checker = this.criticFor(this.writerFor(agent));
    const done = [];
    for (const t of texts) {
      // The brief is not a source for itself.
      const from = t.key === 'brief' ? sources.filter((s) => !s.brief) : sources;
      const text = cut(t.text, 20_000);
      try {
        const reply = parseClaims(await this.oneShot(agent, claimsPrompt({ label: t.label, text, sources: from }), { ...checker, timeoutMs: 300_000 }));
        done.push({ key: t.key, label: t.label, at: t.at, ...combineClaims(reply, { text, sources: from }) });
      } catch (e) {
        done.push({ key: t.key, label: t.label, at: t.at, error: e.message.slice(0, 200) });
      }
    }
    if (done.every((t) => t.error)) throw new Error(done[0].error);
    const result = { texts: done, ...claimTotals(done), sources: sources.map((s) => ({ id: s.id, name: s.name, own: s.own })) };
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    return this.view(
      this.patch(
        agent.id,
        summaryPatch(cur, 'claims', {
          data: result,
          markdown: claimsMarkdown(result, cur.name),
          writer: `${checker.engine.label}${checker.model ? ` (${checker.model})` : ''}`,
          at: now(),
          briefUpdatedAt: cur.brief?.updatedAt ?? null,
          pending: false,
          error: null,
        }),
      ),
    );
  }

  /**
   * Improve before review: the agent gets its scorecard's low scores, unmet criteria and where a
   * reviewer would look, and its changes are scored again when it next updates its brief as done.
   * `send` delivers the message (the backlog reopens an item in review); else it is told directly.
   */
  improve(ref, { send } = {}) {
    const agent = this.mustGet(ref);
    const doc = agent.docs?.scorecard;
    if (doc?.pending) throw Object.assign(new Error('The changes are being scored; try again when that is done'), { status: 409 });
    if (!doc?.data) throw Object.assign(new Error('Score the changes first'), { status: 409 });
    const text = improveMessage(doc.data);
    if (send) send(text);
    else this.tell(agent.id, text, { source: 'scorecard' });
    return this.view(this.patch(agent.id, { improving: { from: doc.data.overall, at: now(), briefAt: agent.brief?.updatedAt ?? null } }));
  }

  /** Every document this agent has, for publishing: its brief and files, then the documents written for it. */
  driveDocuments(agent) {
    const file = (name) => readSpecDoc(agent.id, name)?.markdown;
    const md = {
      brief: fs.existsSync(briefPath(agent.id)) ? fs.readFileSync(briefPath(agent.id), 'utf8') : null,
      intent: file('intent'),
      spec: file('spec'),
      plan: file('plan') ?? agent.planReview?.markdown,
      designdoc: file('designdoc'),
      benchmark: file('benchmark'),
    };
    return DRIVE_DOCS.map(([key, label]) => ({ key, label, markdown: (md[key] ?? (key in md ? null : agent.docs?.[key]?.markdown))?.trim() })).filter((d) => d.markdown);
  }

  /**
   * Publish all of an agent's documents to Google Drive (one folder, one Google Doc each) through the
   * Google Drive connector of the Claude account. Again: new versions, the earlier ones to the trash.
   * Returns at once; the result (or error) lands on the agent as `drive`.
   */
  publishToDrive(ref) {
    const agent = this.mustGet(ref);
    mustBeShareable(agent, 'Publishing to Google Drive');
    if (NO_REPO.has(agent.kind)) throw Object.assign(new Error('Only task agents have documents to publish'), { status: 400 });
    if (agent.drive?.pending) return this.view(agent);
    const docs = this.driveDocuments(agent);
    if (!docs.length) throw Object.assign(new Error('Nothing written yet: no brief, spec, plan or documents to publish'), { status: 409 });
    this.patch(agent.id, { drive: { ...agent.drive, pending: true, error: null } });
    (async () => {
      const prev = this.store.get(agent.id)?.drive ?? {};
      const designPage = agent.brief?.references?.find((r) => /design page/i.test(r.label))?.url ?? null;
      const sent = [];
      for (const d of docs) {
        const title = `${d.label}: ${agent.name}`;
        sent.push({ key: d.key, title, light: driveHtml(title, d.markdown, { designPage }), html: driveHtml(title, d.markdown, { designPage, pictures: await this.pictures(d.markdown) }) });
      }
      const trash = sent.filter((d) => prev.files?.[d.key]?.id).map((d) => ({ key: d.key, id: prev.files[d.key].id }));
      const reply = await this.driveSend(agent, { folderTitle: `${agent.name} (AI Agent Manager)`, folderId: prev.folderId ?? null, docs: sent, trash });
      const r = parseDrive(reply, sent.map((d) => d.key));
      if (!r.folderId || !Object.keys(r.files).length) throw new Error(r.errors[0] ?? 'Google Drive returned no documents (is the Google Drive connector linked to your Claude account?)');
      const at = now();
      const files = { ...(r.folderId === prev.folderId ? prev.files : {}) };
      for (const d of sent) if (r.files[d.key]) files[d.key] = { id: r.files[d.key], url: docUrl(r.files[d.key]), title: d.title, at };
      const cur = this.store.get(agent.id);
      if (cur) this.patch(agent.id, { drive: { pending: false, error: r.errors.length ? r.errors.join('; ') : null, at, folderId: r.folderId, folderUrl: folderUrl(r.folderId), files, trashed: r.trashed.length } });
    })().catch((e) => {
      const cur = this.store.get(agent.id);
      if (cur) this.patch(agent.id, { drive: { ...cur.drive, pending: false, error: e.message } });
    });
    return this.view(this.store.get(agent.id));
  }

  /** A document's Mermaid diagrams as pictures; none when they can't be drawn here (they stay as code). */
  async pictures(markdown) {
    const blocks = mermaidBlocks(markdown);
    return blocks.length ? drawMermaid(blocks, { config: this.config }).catch((e) => (console.error(`[agentmgr] diagrams not drawn: ${e.message}`), [])) : [];
  }

  /** The Drive call, with each document (`html`) as a file the tool uploads as it is, and its text without pictures (`light`) in the prompt for when it can't. */
  async driveSend(agent, { docs, ...rest }) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-drive-')));
    try {
      const sent = docs.map((d) => {
        const file = path.join(dir, `${d.key}.html`);
        fs.writeFileSync(file, d.html, { mode: 0o600 });
        return { key: d.key, title: d.title, html: d.light, file: `sha256:${crypto.createHash('sha256').update(d.html).digest('hex')}:${file}` };
      });
      return await this.oneShot(agent, drivePrompt({ ...rest, docs: sent }), { engine: engineOf('claude'), tools: DRIVE_TOOLS, timeoutMs: 600_000, cwd: dir });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /**
   * One Google Doc in a Drive folder (created the first time, `folderId` after that), through the
   * Google Drive connector of the Claude account: { folderId, id, url }.
   */
  async publishDriveDoc({ folderTitle, folderId = null, title, markdown, html = null, light = html }) {
    const sent = html ? { key: 'doc', title, html, light } : { key: 'doc', title, light: driveHtml(title, markdown), html: driveHtml(title, markdown, { pictures: await this.pictures(markdown) }) };
    const reply = await this.driveSend({ id: 'drive' }, { folderTitle, folderId, docs: [sent], trash: [] });
    const r = parseDrive(reply, ['doc']);
    if (!r.files.doc) throw new Error(r.errors[0] ?? 'Google Drive returned no document (is the Google Drive connector linked to your Claude account?)');
    return { folderId: r.folderId, id: r.files.doc, url: docUrl(r.files.doc) };
  }

  /**
   * A Google Docs or Drive file's { title, text, from }, read through the Google Drive connector of
   * the Claude account (a call that may use only the two Drive tools that read).
   */
  async readDriveDoc(link) {
    const id = driveFileId(link);
    if (!id) throw Object.assign(new Error('Not a Google Docs or Google Drive file link'), { status: 400 });
    const out = await this.oneShot({ id: 'drive' }, driveReadPrompt(id), { engine: engineOf('claude'), tools: DRIVE_READ_TOOLS, stream: true, timeoutMs: 300_000 });
    return { ...driveReadFrom(out), from: String(link).trim() };
  }

  /**
   * An update for the people who asked (announce.js): a Slack message and an email to send, kept as
   * `parts`, and the details they point to, kept as the document itself so it reads, prints and
   * publishes like the others.
   */
  async runUpdate(agent, ctx) {
    const writer = this.writerFor(agent);
    const stage = stageOf(this.view(agent));
    const u = parseUpdate(await this.oneShot(agent, updatePrompt({ ...ctx, stage }), writer));
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    return this.view(
      this.patch(
        agent.id,
        summaryPatch(cur, 'update', {
          markdown: `# Update: ${agent.name}\n\n${u.details || 'To be confirmed.'}`,
          parts: { slack: u.slack, to: u.to, subject: u.subject, email: u.email },
          stage,
          writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}`,
          at: now(),
          briefUpdatedAt: cur.brief?.updatedAt ?? null,
          pending: false,
          error: null,
        }),
      ),
    );
  }

  /** What goes with an update besides its text: the link to its details, who it is for, what was sent, set aside. */
  updateState(ref, b = {}) {
    const agent = this.mustGet(ref);
    const next = { ...agent.announce };
    if (b.link !== undefined) {
      const link = String(b.link ?? '').trim();
      if (link && !/^https?:\/\/\S+$/.test(link)) throw Object.assign(new Error('The link starts with https://'), { status: 400 });
      next.link = link || null;
    }
    if (b.to !== undefined) next.to = String(b.to ?? '').trim().slice(0, 500) || null;
    if (['slack', 'email'].includes(b.sent)) next.sent = { ...next.sent, [b.sent]: now() };
    if (b.dismissed !== undefined) next.dismissedAt = b.dismissed ? now() : null;
    return this.view(this.patch(agent.id, { announce: next }));
  }

  /** The update's Slack message as it goes out: the text given (yours, edited) or the written one, with the link. */
  updateSlackText(ref, text = null) {
    const agent = this.mustGet(ref);
    const body = String(text ?? agent.docs?.update?.parts?.slack ?? '').trim();
    if (!body) throw Object.assign(new Error('There is no message to post: write the update first'), { status: 409 });
    return withLink(body.slice(0, 3000), agent.announce?.link);
  }

  /** The update's details as one Google Doc, through the Drive connector; its link then goes under both messages. */
  publishUpdate(ref) {
    const agent = this.mustGet(ref);
    mustBeShareable(agent, 'Publishing the update');
    const markdown = agent.docs?.update?.markdown;
    if (!markdown) throw Object.assign(new Error('Write the update first'), { status: 409 });
    if (agent.announce?.publishing) return this.view(agent);
    this.patch(agent.id, { announce: { ...agent.announce, publishing: true, publishError: null } });
    this.publishDriveDoc({ folderTitle: `${agent.name} (AI Agent Manager)`, folderId: agent.drive?.folderId ?? null, title: `Update: ${agent.name}`, markdown })
      .then((r) => {
        const cur = this.store.get(agent.id);
        if (cur) this.patch(agent.id, { announce: { ...cur.announce, publishing: false, link: r.url, published: { id: r.id, at: now() } } });
      })
      .catch((e) => {
        const cur = this.store.get(agent.id);
        if (cur) this.patch(agent.id, { announce: { ...cur.announce, publishing: false, publishError: e.message } });
      });
    return this.view(this.store.get(agent.id));
  }

  /** Diagrams only: the problem and its solution drawn from the documents already written and the live context. */
  async runDiagrams(agent, ctx) {
    const cur0 = this.store.get(agent.id) ?? agent;
    const written = [
      ...['analysis', 'design', 'flow', 'proposal'].map((k) => [DOC_KINDS[k].title, cur0.docs?.[k]?.markdown]),
      ['Implementation plan', cur0.planReview?.markdown],
      ['Design doc', readSpecDoc(agent.id, 'designdoc')?.markdown],
      ['Explanation', cur0.explanation?.markdown],
    ].filter(([, md]) => md);
    const documents = written.map(([title, md]) => `<document title="${title}">\n${md.slice(0, 12_000)}\n</document>`).join('\n');
    const repoMap = agent.workdir ? await repoLayout(agent.workdir).catch(() => '') : '';
    const writer = this.writerFor(agent);
    const markdown = diagramsOnly(await this.oneShot(agent, diagramsPrompt({ ...ctx, documents, repoMap }), writer));
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    const from = written.map(([title]) => title);
    return this.view(
      this.patch(
        agent.id,
        summaryPatch(cur, 'diagrams', {
          markdown,
          from,
          writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}`,
          at: now(),
          briefUpdatedAt: cur.brief?.updatedAt ?? null,
          pending: false,
          error: null,
        }),
      ),
    );
  }

  /** Human vs AI: the writer splits and answers the open questions, then another model double-checks it. */
  async runHumanAi(agent, ctx) {
    const writer = this.writerFor(agent);
    const data = parseJsonReply(await this.oneShot(agent, humanAiPrompt(ctx), writer));
    if (!Array.isArray(data.human) || !Array.isArray(data.ai)) throw new Error('The reply was missing the "human" or "ai" list');
    data.human = data.human.slice(0, 5);
    data.ai = data.ai.slice(0, 5);
    const critic = this.criticFor(writer);
    const label = `${critic.engine.label}${critic.model ? ` (${critic.model})` : ''}`;
    let critique;
    try {
      critique = { label, data: parseJsonReply(await this.oneShot(agent, critiquePrompt(ctx, data), critic)) };
    } catch (err) {
      critique = { label, error: err.message.slice(0, 300) };
    }
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    const doc = { data, critique, answers: {}, writer: `${writer.engine.label}${writer.model ? ` (${writer.model})` : ''}` };
    return this.view(
      this.patch(
        agent.id,
        summaryPatch(cur, 'humanai', { ...doc, markdown: humanAiMarkdown(doc), at: now(), briefUpdatedAt: cur.brief?.updatedAt ?? null, pending: false, error: null }),
      ),
    );
  }

  /** Keep the person's answers to the Human vs AI questions; with `send`, also tell the agent. */
  humanAiAnswers(ref, answers, { send = false } = {}) {
    const agent = this.mustGet(ref);
    const doc = agent.docs?.humanai;
    if (!doc?.data) throw Object.assign(new Error('Write the Human vs AI review first'), { status: 409 });
    const clean = {};
    for (const [i, v] of Object.entries(answers ?? {})) if (doc.data.human[Number(i)] && typeof v === 'string') clean[i] = v.slice(0, 4000);
    const next = { ...doc, answers: clean };
    next.markdown = humanAiMarkdown(next);
    this.patch(agent.id, summaryPatch(agent, 'humanai', next));
    if (send) {
      if (!Object.values(clean).some((v) => v.trim())) throw Object.assign(new Error('Answer at least one question first'), { status: 400 });
      return this.tell(agent.id, humanAiMessage(next));
    }
    return this.view(this.store.get(agent.id));
  }

  briefFile(ref) {
    const agent = this.mustGet(ref);
    const file = briefPath(agent.id);
    return { path: file, markdown: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null };
  }

  async refresh(ref, { withPrs = false } = {}) {
    const id = this.mustGet(ref).id;
    const running = this.refreshing.get(id);
    if (running) {
      if (!withPrs) return running.promise.then(() => this.store.get(id) && this.view(this.store.get(id)));
      // A pull request check runs again after the one in progress, which may have read PRs from
      // before this request; callers arriving meanwhile share that next run.
      running.next ??= running.promise.catch(() => {}).then(() => this.refresh(id, { withPrs }));
      return running.next;
    }
    // Cleared before anyone waiting on it continues, so the next run starts afresh.
    const entry = { withPrs };
    entry.promise = this.doRefresh(id, { withPrs }).finally(() => {
      if (this.refreshing.get(id) === entry) this.refreshing.delete(id);
    });
    this.refreshing.set(id, entry);
    return entry.promise;
  }

  async doRefresh(id, { withPrs }) {
    this.reloadBrief(id);
    const agent = this.store.get(id);
    // Before handoff, a planning session's transcript lives in the planning folder.
    const planningOnly = agent?.planning && !agent.planning.handedOffAt && !agent.workdir;
    const sessionDir = planningOnly ? agent.planning.dir : agent?.workdir;
    if (!sessionDir) return agent && this.view(agent);
    let changed = agent.workdir ? this.adoptSessions(agent) : false;

    const info = agent.workdir ? await git.gitInfo(agent.workdir) : agent.git;
    if (!this.store.get(id)) return null;
    if (info !== undefined && JSON.stringify({ ...info, updatedAt: 0 }) !== JSON.stringify({ ...agent.git, updatedAt: 0 })) {
      agent.git = info;
      changed = true;
    }

    const engine = engineOf(agent);
    for (const session of agent.sessions) {
      const file = engine.sessionFile(sessionDir, session.id);
      const key = `${session.id}:${file}`; // the transcript moves at handoff; rescan the new copy
      const cursor = this.cursors.get(key) ?? { offset: 0 };
      this.cursors.set(key, cursor);
      const res = engine.scan(file, cursor, this.config.bugPatterns);
      // The engine's plan limits, when its log has them (usage.js).
      if (res.rateLimits) this.emit('usage', { engine: engine.id, ...res.rateLimits });
      const subMaps = engine.subagentFiles(sessionDir, session.id).map((sub) => {
        const c = this.cursors.get(sub) ?? { offset: 0 };
        this.cursors.set(sub, c);
        engine.scan(sub, c);
        return c.usage;
      });
      const usage = sumUsage(cursor.usage, ...subMaps);
      if (usage.requests && JSON.stringify(session.usage) !== JSON.stringify(usage)) {
        session.usage = usage;
        changed = true;
      }
      for (const key of ['title', 'lastPrompt', 'cost', 'lastActivity', 'lastMessageAt']) {
        if (res[key] != null && JSON.stringify(session[key]) !== JSON.stringify(res[key])) {
          session[key] = res[key];
          changed = true;
        }
      }
      const prs = res.prs.map((p) => ({ ...p, sessionId: session.id }));
      changed = this.mergeLinks(agent, agent.prs, prs, (p) => p.url) || changed;
      changed = this.mergeLinks(agent, agent.bugs, res.bugs, (b) => b.key) || changed;
    }

    if (withPrs) {
      this.lastPrCheck.set(id, Date.now());
      // A shared worktree's pull requests belong to the agent that owns it.
      const branchPrs = agent.sharedWith ? [] : await prsForBranch(agent.workdir, info?.branch);
      changed = this.mergeLinks(agent, agent.prs, branchPrs, (p) => p.url) || changed;
      // Fill in title/state for PRs we only know by URL, and keep open ones current.
      const stale = Object.values(agent.prs).filter(
        (p) => p.source !== 'branch' && (!p.state || p.state === 'OPEN'),
      );
      for (const pr of stale.slice(0, 10)) {
        const d = await prDetails(pr.url);
        if (d) changed = this.mergeLinks(agent, agent.prs, [{ ...d, source: pr.source }], (p) => p.url) || changed;
      }
      // Landing reacts to failing checks and requested changes.
      this.emit('prs', agent);
    }

    await this.updateChanges(agent);
    this.updateStuck(agent, sessionDir);

    if (changed && this.store.get(id)) {
      agent.updatedAt = now();
      this.store.save();
      this.changed(agent);
    }
    return this.view(agent);
  }

  // ------------------------------------------------------ telling an agent

  /**
   * Type a message into an agent's session as if the user sent it: queued until the agent
   * is idle (not mid-turn, no prompt open), resuming a closed agent first.
   */
  /** The fields of an agent that policies and audit listeners see. */
  auditView(agent) {
    return {
      id: agent.id,
      name: agent.name,
      kind: agent.kind,
      engine: agent.engine ?? DEFAULT_ENGINE,
      intent: agent.intent,
      repo: agent.repo ?? null,
      workdir: agent.workdir ?? null,
      branch: agent.git?.branch ?? null,
      permissionMode: agent.permissionMode ?? null,
      model: agent.model ?? null,
      project: agent.projectInfo?.name ?? null,
      status: agent.status,
    };
  }

  /** Its change against the system design, counted for Trend: { never, unlisted }, or null when nothing could be checked. */
  driftCount(agent) {
    const d = this.systems?.read(projectOf(agent).key);
    if (!d?.markdown || !agent.workdir || !fs.existsSync(agent.workdir)) return null;
    try {
      const found = driftIn(agent.workdir, this.systems.view(projectOf(agent).key, '').parts, Object.keys(this.changeSets.get(agent.id)?.files ?? {}));
      return { never: found.filter((x) => x.rule === 'never').length, unlisted: found.filter((x) => x.rule === 'unlisted').length };
    } catch {
      return null;
    }
  }

  /** Where its change goes against the project's system design (drift.js): a line, or null. */
  driftOf(agent) {
    const d = this.systems?.read(projectOf(agent).key);
    if (!d?.markdown || !agent.workdir) return null;
    try {
      return driftLine(driftIn(agent.workdir, this.systems.view(projectOf(agent).key, '').parts, Object.keys(this.changeSets.get(agent.id)?.files ?? {})));
    } catch {
      return null;
    }
  }

  /** 🎙 Talk (talk.js): a spoken line to one agent, and what to say back. */
  talk(ref, text) {
    const agent = this.mustGet(ref);
    const v = this.view(agent);
    const intent = talkIntent(text, { waiting: Boolean(v.runtime.attention), busy: Boolean(v.runtime.busy) });
    let say;
    if (intent === 'yes') {
      this.answerPrompt(agent.id, yesKey(v.runtime.prompt));
      say = `Answered yes. ${agent.name} goes on.`;
    } else if (intent === 'no') {
      this.answerPrompt(agent.id, 'esc');
      say = `Answered no. Tell ${agent.name} what to do instead.`;
    } else if (intent === 'stop') {
      this.write(agent.id, '\x1b');
      say = `Stopped ${agent.name}. Say what it should do next.`;
    } else if (intent === 'status') say = statusSpeech(v);
    else if (intent === 'tell') {
      this.tell(agent.id, text, { source: 'voice' });
      say = `Sent to ${agent.name}.`;
    } else say = "I didn't catch that.";
    return { intent, say };
  }

  /** An agent asks for a secret by name (vault.js): already allowed, or waiting in the inbox. */
  askSecret(ref, name, why = '') {
    const agent = this.mustGet(ref);
    const n = checkName(name);
    if (this.vault.allowed(n, agent.id, projectOf(agent).key)) return { name: n, status: 'allowed' };
    const asks = (agent.secretAsks ?? []).filter((s) => s.name !== n);
    this.patch(agent.id, { secretAsks: [...asks, { name: n, why: String(why ?? '').trim().slice(0, 300), at: now() }] });
    return { name: n, status: 'asked' };
  }

  /** The person's answer: `value` (when not kept yet), then allow it for the agent or its project, or say no. */
  answerSecret(ref, name, { value = null, allow = 'agent' } = {}) {
    const agent = this.mustGet(ref);
    const n = checkName(name);
    const left = (agent.secretAsks ?? []).filter((s) => s.name !== n);
    if (allow === 'no') {
      this.patch(agent.id, { secretAsks: left });
      this.tell(agent.id, `The person did not give you the secret ${n}. Go on without it, and say in your brief what could not be done because of that.`, { source: 'app' });
      return { name: n, status: 'declined' };
    }
    if (value) this.vault.set(n, value);
    const project = projectOf(agent).key;
    this.vault.grant(n, allow === 'project' ? { project } : { agent: agent.id });
    this.patch(agent.id, { secretAsks: left });
    this.tell(agent.id, `The secret ${n} is allowed for you${allow === 'project' ? ' (and for this project)' : ''}. Use it inside a command as $(agentmgr secret get ${n}); never print it or write it into a file.`, { source: 'app' });
    return { name: n, status: 'allowed', for: allow === 'project' ? 'project' : 'agent' };
  }

  tell(ref, text, { source = 'user' } = {}) {
    const agent = this.mustGet(ref);
    text = String(text ?? '').trim();
    if (!text) throw Object.assign(new Error('Message is empty'), { status: 400 });
    // What the app says to agents is not yours: kept apart from your corrections (corrections.js).
    if (source !== 'user') {
      const kept = (this.store.data.appSaid ??= []);
      kept.push(saidKey(text));
      if (kept.length > 1000) kept.splice(0, kept.length - 1000);
    }
    this.plugins.check('agent.message', { agent: this.auditView(agent), text, source });
    this.plugins.emit('agent.message', { agent: this.auditView(agent), text, source });
    if (!this.outbox.has(agent.id)) this.outbox.set(agent.id, []);
    this.outbox.get(agent.id).push({ text, source, at: now() });
    // In the Claude desktop app: it waits for Resume here (two places writing one conversation mix it up).
    if (!this.runtimes.get(agent.id)?.pty && agent.workdir && agent.status !== 'preparing' && !agent.desktop) this.start(agent.id);
    this.changed(agent);
    return this.view(this.store.get(agent.id));
  }

  /**
   * An agent asked for a brief that stopped without one, or called its work done without the
   * self-review: told once, after a minute of quiet. Not when it ended on a question to the person.
   */
  remindBrief(t = Date.now()) {
    if (!this.config.brief || this.config.briefReminder === false) return;
    for (const [id, rt] of this.runtimes) {
      if (!rt.turnEndedAt || !rt.pty || rt.busy || rt.attention || rt.waiting || rt.limited || rt.planning || this.outbox.get(id)?.length) continue;
      if (t - (rt.lastOutputAt ?? 0) < BRIEF_REMIND_MS || t - (rt.toldAt ?? 0) < BRIEF_REMIND_MS || this.idleExpected?.(id)) continue;
      const agent = this.store.get(id);
      if (!agent?.briefAsked || agent.desktop || agent.hunting || agent.reviewing) continue;
      const file = briefPath(id);
      const missing = !fs.existsSync(file);
      const done = !missing && (agent.brief?.status === 'done' || ['done', 'partial'].includes(agent.brief?.results?.outcome));
      const kind = missing ? 'brief' : done && agent.selfReviewAsked && !agent.brief?.checklist?.length ? 'selfReview' : null;
      if (!kind || agent.briefReminded?.[kind]) continue;
      if (endsOnQuestion(engineOf(agent), agent)) continue;
      this.patch(id, { briefReminded: { ...agent.briefReminded, [kind]: now() } });
      this.tell(
        id,
        kind === 'brief'
          ? `Before you stop: your brief is not written yet. Write it to ${file} as asked at the start (the Status line, its sections, the Self-review, and a Skill proposal if there is one). If you are still working, or waiting for an answer from the user, carry on and write it when you finish.`
          : `Your brief says the work is done but has no "## Self-review" section. Add it to ${file}: each question answered [x] or [!] with its evidence, as asked at the start.`,
        { source: 'brief' },
      );
    }
  }

  deliverOutbox(t = Date.now()) {
    for (const [id, queue] of this.outbox) {
      const rt = this.runtimes.get(id);
      if (!queue.length) {
        this.outbox.delete(id);
        continue;
      }
      // Idle, no prompt open, and not right after our last message (give it time to react).
      if (this.mutate?.holds(id)) continue; // its files are changed for a moment (mutate.js)
      if (!rt?.pty || rt.busy || rt.attention || rt.planning || t - (rt.startedAt ?? 0) < 2500 || t - (rt.toldAt ?? 0) < 8000) continue;
      const { text } = queue.shift();
      rt.toldAt = t;
      // Bracketed paste keeps a multi-line message as one message instead of submitting each line.
      rt.pty.write(text.includes('\n') ? `\x1b[200~${text}\x1b[201~` : text);
      this.submitTold(rt, text);
      const a = this.store.get(id);
      if (a) this.changed(a);
    }
  }

  /**
   * Press Enter on a message just typed, and again if it is still sitting in the input box. A long
   * message takes the program a moment to take in (Claude Code folds it into "[Pasted text]"), and
   * an Enter that comes before then is lost or becomes a line break. Still in the box a moment
   * later, and the agent not working: Enter again (twice at most).
   */
  submitTold(rt, text, { waits = [4500, 8000] } = {}) {
    // The longer the message, the longer it takes in: 250 ms, up to 1.5 s for a long one.
    const first = 250 + Math.min(1250, Math.round(text.length / 4));
    setTimeout(() => rt.pty?.write('\r'), first);
    // (The box wraps long lines anywhere, so spaces are left out when comparing.)
    const snippet = text.replace(/\s+/g, '').slice(-24);
    const unsent = () => {
      if (!rt.pty || rt.busy || rt.attention) return false;
      // What is in the input box: after its prompt mark, the last one on the screen ("❯", or
      // "│ >" in older versions). The message shown anywhere else (sent, in the conversation) is not.
      const bottom = this.screenText(rt).slice(-600).replace(/\s+/g, '');
      const box = Math.max(bottom.lastIndexOf('❯'), bottom.lastIndexOf('│>'));
      if (box < 0) return false;
      const inBox = bottom.slice(box);
      return /\[Pastedtext#\d+/.test(inBox) || (snippet.length >= 8 && inBox.includes(snippet));
    };
    // (The text's own echo keeps it busy for a few seconds, so the first look is after that. While
    // pressing again, the next queued message waits.)
    for (const ms of waits) {
      setTimeout(() => {
        if (!unsent()) return;
        rt.pty.write('\r');
        rt.toldAt = Date.now();
      }, first + ms);
    }
  }

  // ------------------------------------------------------- conflict radar

  /** Recompute what an agent's branch changed since it branched (needs a base commit). */
  async updateChanges(agent, { force = false } = {}) {
    const baseSha = agent.baseRef?.split(' @ ')[1];
    if (!agent.workdir || !baseSha || NO_REPO.has(agent.kind) || !fs.existsSync(agent.workdir)) return;
    // A full diff against the base is heavier than git status; once a minute is enough for overlaps.
    const prev0 = this.changeSets.get(agent.id);
    if (!force && prev0 && Date.now() - Date.parse(prev0.at) < (this.config.conflictRefreshSec ?? 60) * 1000) return;
    const res = await git.changes(agent.workdir, baseSha).catch(() => null);
    if (!res || !this.store.get(agent.id)) return;
    const prev = this.changeSets.get(agent.id);
    this.changeSets.set(agent.id, { ...res, baseSha, at: now() });
    if (JSON.stringify(prev?.files) !== JSON.stringify(res.files)) this.recomputeConflicts();
    this.readFeatureMap(agent);
  }

  /**
   * Which features each file of an agent's repository is on, for overlaps at the level of features
   * (see conflicts.js featureFiles). Read from its folder while another agent there has changes too,
   * at most every 10 minutes per repository.
   */
  async readFeatureMap(agent) {
    const key = repoKey(agent);
    if (!key || NO_REPO.has(agent.kind) || this.config.featureOverlaps === false) return;
    const others = [...this.changeSets.keys()].some((id) => {
      const o = id !== agent.id && this.store.get(id);
      return o && repoKey(o) === key && !related(o, agent) && Object.keys(this.changeSets.get(id).files ?? {}).length;
    });
    if (!others || !Object.keys(this.changeSets.get(agent.id)?.files ?? {}).length) return;
    this.featureMaps ??= new Map();
    const cur = this.featureMaps.get(key);
    if (cur && (cur.pending || Date.now() - cur.at < (this.config.featureMapSec ?? 600) * 1000)) return;
    this.featureMaps.set(key, { ...cur, at: Date.now(), pending: true });
    let map = cur?.map ?? null;
    try {
      const graph = await this.designGraph(agent.workdir);
      const project = this.projectInfo(agent);
      map = featureFiles(graph, (project && this.store.data.logicalNotes?.[project.key]) ?? null);
    } catch (e) {
      console.log(`[agentmgr] overlaps: couldn't read the features of ${agent.name}'s code: ${e.message}`);
    }
    this.featureMaps.set(key, { at: Date.now(), map, pending: false });
    if (map !== cur?.map) this.recomputeConflicts();
  }

  recomputeConflicts() {
    const entries = [...this.changeSets.entries()]
      .map(([id, c]) => ({ agent: this.store.get(id), changes: c, baseSha: c.baseSha }))
      .filter((e) => e.agent);
    const next = findConflicts(entries);
    for (const [id, list] of findFeatureClashes(entries, (key) => this.featureMaps?.get(key)?.map ?? null)) next.set(id, [...(next.get(id) ?? []), ...list]);
    this.judgeClashes(entries, next);
    const ids = new Set([...this.conflicts.keys(), ...next.keys()]);
    const before = this.conflicts;
    this.conflicts = next;
    for (const id of ids) {
      if (JSON.stringify(before.get(id) ?? []) === JSON.stringify(next.get(id) ?? [])) continue;
      const a = this.store.get(id);
      if (a) this.changed(a);
    }
  }

  /**
   * Ask the judge about pairs of agents in one repo that share a file (the rule's overlaps) or a
   * folder (candidates the rule can't see: the same module changed from different files).
   * Once per pair until their changes move, and at most every 30 minutes.
   */
  judgeClashes(entries, overlaps) {
    if (!this.judge.enabled) return;
    const dirs = (e) => new Set(Object.keys(e.changes.files).map((f) => path.dirname(f)).filter((d) => d !== '.'));
    const byRepo = new Map();
    for (const e of entries) {
      const k = repoKey(e.agent);
      if (k && !NO_REPO.has(e.agent.kind)) (byRepo.get(k) ?? byRepo.set(k, []).get(k)).push(e);
    }
    for (const group of byRepo.values()) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const [x, y] = [group[i], group[j]].sort((p, q) => p.agent.id.localeCompare(q.agent.id));
          if (related(x.agent, y.agent)) continue;
          // A file or a feature in common (overlaps has both).
          const shareFile = (overlaps.get(x.agent.id) ?? []).some((c) => c.with.id === y.agent.id);
          const dy = dirs(y);
          if (!shareFile && ![...dirs(x)].some((d) => dy.has(d))) continue;
          const key = `${x.agent.id}|${y.agent.id}`;
          const h = hash(JSON.stringify([Object.keys(x.changes.files), Object.keys(y.changes.files)]));
          const prev = this.clashVerdicts.get(key);
          if (prev && (prev.hash === h || prev.pending || Date.now() - prev.at < 30 * 60_000)) continue;
          this.clashVerdicts.set(key, { ...prev, at: Date.now(), hash: h, a: x.agent.id, b: y.agent.id, pending: true });
          const side = (e) => ({ name: e.agent.name, intent: e.agent.intent, changes: e.changes, brief: fs.existsSync(briefPath(e.agent.id)) ? fs.readFileSync(briefPath(e.agent.id), 'utf8') : '' });
          this.judge
            .ask(`clash:${key}:${h}`, x.agent, clashPrompt(side(x), side(y), this.judge.examples('clash')), (d) => typeof d.conflict === 'boolean')
            .then((data) => {
              const cur = this.clashVerdicts.get(key);
              this.clashVerdicts.set(key, { ...cur, data: data ?? cur?.data ?? null, pending: false });
              for (const id of [x.agent.id, y.agent.id]) {
                const a = this.store.get(id);
                if (a) this.changed(a);
              }
            });
        }
      }
    }
  }

  /**
   * Overlaps as the person sees them: the rule's file overlaps, with the judge's reason, advice
   * and merge order; an overlap only in different places is dropped when the judge says the work
   * doesn't collide; a collision the rule can't see (same folder, different files) is added.
   */
  conflictGroups(agent) {
    const groups = summarizeConflicts(this.conflicts.get(agent.id));
    if (!this.judge.enabled) return groups;
    const verdictWith = (otherId) => this.clashVerdicts.get([agent.id, otherId].sort().join('|'));
    const ai = (v) => {
      const d = v.data;
      const self = v.a === agent.id ? 'A' : 'B';
      const first = d.mergeFirst === 'A' ? v.a : d.mergeFirst === 'B' ? v.b : null;
      return { first, info: { conflict: d.conflict, confidence: d.confidence, reason: d.reason, orderReason: d.orderReason, advice: self === 'A' ? d.adviceA : d.adviceB } };
    };
    const out = [];
    for (const g of groups) {
      const v = verdictWith(g.agent.id);
      if (!v?.data) {
        out.push(v?.pending ? { ...g, ai: { checking: true } } : g);
        continue;
      }
      const { first, info } = ai(v);
      if (!info.conflict && info.confidence >= 0.6 && !g.lines) continue;
      out.push({ ...g, mergeFirst: first ?? g.mergeFirst, ai: info });
    }
    for (const v of this.clashVerdicts.values()) {
      if (!v.data?.conflict || v.data.confidence < 0.6 || (v.a !== agent.id && v.b !== agent.id)) continue;
      const otherId = v.a === agent.id ? v.b : v.a;
      const other = this.store.get(otherId);
      if (!other || out.some((g) => g.agent.id === otherId)) continue;
      const { first, info } = ai(v);
      out.push({ agent: { id: other.id, name: other.name }, files: [], features: [], lines: 0, mergeFirst: first ?? agent.id, ai: info });
    }
    return out;
  }

  clashFeedback(agent, group, outcome) {
    const what = group.files.length ? group.files.map((f) => f.file).slice(0, 4).join(', ') : group.features?.length ? `the same features: ${group.features.map((f) => f.name).join(', ')}` : group.ai?.reason ?? 'related code';
    this.judge.feedback('clash', { summary: `${agent.name} and ${group.agent.name}: ${what}`, verdict: group.ai?.reason ? `${group.ai.conflict ? 'collide' : 'no collision'} (${group.ai.confidence})` : 'not asked', outcome });
  }

  /** The person says these two don't collide: hide the pair until their changes move. */
  dismissConflict(ref, otherId) {
    const agent = this.mustGet(ref);
    const group = this.conflictGroups(agent).find((g) => g.agent.id === otherId);
    if (!group) throw Object.assign(new Error('No overlap with that agent right now'), { status: 404 });
    this.clashFeedback(agent, group, 'said they do not collide');
    const key = [agent.id, otherId].sort().join('|');
    const [a, b] = key.split('|');
    const cur = this.clashVerdicts.get(key);
    this.clashVerdicts.set(key, { at: Date.now(), hash: cur?.hash ?? null, a, b, pending: false, data: { conflict: false, confidence: 1, reason: 'You said these do not collide', byPerson: true } });
    for (const id of [agent.id, otherId]) {
      const x = this.store.get(id);
      if (x) this.changed(x);
    }
    return this.view(this.store.get(agent.id));
  }

  /** Tell an agent (or both) about an overlap with another agent. */
  warnConflict(ref, otherId) {
    const agent = this.mustGet(ref);
    const group = this.conflictGroups(agent).find((g) => g.agent.id === otherId);
    if (!group) throw Object.assign(new Error('No overlap with that agent right now'), { status: 404 });
    this.clashFeedback(agent, group, 'told the agent about it');
    return this.tell(agent.id, conflictMessage(agent, group), { source: 'conflict' });
  }

  // ------------------------------------------------------- stuck detection

  updateStuck(agent, sessionDir) {
    if (!sessionDir) return;
    const key = `${agent.sessionId}:${sessionDir}`;
    const state = this.activity.get(key) ?? {};
    const engine = engineOf(agent);
    this.activity.set(key, engine.activity(engine.sessionFile(sessionDir, agent.sessionId), state));
    const running = Boolean(this.runtimes.get(agent.id)?.pty);
    const opts = { ...STUCK_DEFAULTS, ...this.config.stuck };
    const strict = running ? detectStuck(state.events, { opts }) : [];
    // With the judge on, looser thresholds only pick candidates; the model decides which are real.
    const loose = running && this.judge.enabled ? detectStuck(state.events, { opts: loosen(opts) }) : [];
    const found = [...strict.map((f) => ({ ...f, rule: true })), ...loose.filter((f) => !strict.some((x) => x.key === f.key))];
    const before = JSON.stringify(this.stuck.get(agent.id) ?? []);
    this.stuck.set(agent.id, found);
    for (const f of found) this.judgeStuck(agent, f, state.events);
    if (before !== JSON.stringify(found)) this.changed(agent);
  }

  /** Ask the judge about a finding, at most once per finding every 15 minutes. */
  judgeStuck(agent, f, events) {
    if (!this.judge.enabled) return;
    const seen = this.stuckVerdicts.get(agent.id) ?? new Map();
    this.stuckVerdicts.set(agent.id, seen);
    const prev = seen.get(f.key);
    if (prev && (prev.since === f.since || Date.now() - prev.at < 15 * 60_000)) return;
    seen.set(f.key, { at: Date.now(), since: f.since, data: prev?.data ?? null, pending: true });
    this.explainContext(agent)
      .then((ctx) => this.judge.ask(`stuck:${agent.id}:${f.key}:${f.since}`, agent, stuckPrompt(ctx, f, events, this.judge.examples('stuck')), (d) => typeof d.stuck === 'boolean'))
      .then((data) => {
        seen.set(f.key, { at: Date.now(), since: f.since, data: data ?? prev?.data ?? null, pending: false });
        const a = this.store.get(agent.id);
        if (a) this.changed(a);
      })
      .catch(() => seen.set(f.key, { ...seen.get(f.key), pending: false }));
  }

  /**
   * Findings as the person sees them: a rule's finding shows until the judge clears it, and the
   * judge's diagnosis and nudge replace the canned ones; a looser candidate shows only when the
   * judge confirms it.
   */
  resolvedStuck(agent) {
    const verdicts = this.stuckVerdicts.get(agent.id);
    const out = [];
    for (const f of this.stuck.get(agent.id) ?? []) {
      const { rule, ...finding } = f;
      const v = verdicts?.get(f.key);
      const d = v?.data;
      if (d && !d.stuck && d.confidence >= 0.5) continue;
      if (d?.stuck) {
        out.push({
          ...finding,
          title: d.title || f.title,
          detail: d.diagnosis || f.detail,
          nudge: d.nudge || f.nudge,
          ai: { verdict: 'stuck', confidence: d.confidence, rule: f.title },
        });
      } else if (rule) out.push(v?.pending ? { ...finding, ai: { verdict: 'checking' } } : finding);
    }
    return out;
  }

  /** Findings the user hasn't dismissed. A dismissal holds until that finding clears. */
  activeStuck(agent) {
    const dismissed = agent.stuckDismissed ?? {};
    return this.resolvedStuck(agent).filter((f) => dismissed[f.key] !== f.since);
  }

  dismissStuck(ref, key, { feedback = 'dismissed it' } = {}) {
    const agent = this.mustGet(ref);
    const f = this.resolvedStuck(agent).find((x) => x.key === key);
    if (!f) return this.view(agent);
    if (feedback) this.judge.feedback('stuck', { summary: `${f.ai?.rule ?? f.title}: ${f.detail}`, verdict: f.ai?.verdict === 'stuck' ? `stuck (${f.ai.confidence})` : 'not asked', outcome: feedback });
    return this.view(this.patch(agent.id, { stuckDismissed: { ...agent.stuckDismissed, [key]: f.since } }));
  }

  nudge(ref, key, text) {
    const agent = this.mustGet(ref);
    const f = this.resolvedStuck(agent).find((x) => x.key === key);
    const message = text?.trim() || f?.nudge;
    if (!message) throw Object.assign(new Error('Nothing to send'), { status: 400 });
    this.tell(agent.id, message, { source: 'nudge' });
    return f ? this.dismissStuck(agent.id, key, { feedback: message === f.nudge ? 'sent the nudge as written' : 'sent an edited nudge' }) : this.view(agent);
  }

  // ------------------------------------------------------------- the AI judge

  /** Engine and model for judge calls: config `judge.engine`/`judge.model`, else Claude's fast model, else the summary writer. */
  judgeModel(agent) {
    const s = this.judge.settings;
    const usable = (e) => e?.supports.oneShot && installed(e, this.config);
    if (s.engine && usable(ENGINES[s.engine])) return { engine: ENGINES[s.engine], model: s.model ?? undefined };
    if (usable(ENGINES[DEFAULT_ENGINE])) return { engine: ENGINES[DEFAULT_ENGINE], model: s.model ?? 'haiku' };
    return this.writerFor(agent);
  }

  /** The models autonomy's own calls run on, best first: config `autonomy.models` on Claude Code, else the summary writer. */
  ladderModels(agent) {
    const usable = (e) => e?.supports.oneShot && installed(e, this.config);
    const out = [];
    for (const m of autonomySettings(this.config).models) {
      const engine = ENGINES[typeof m === 'string' ? DEFAULT_ENGINE : m.engine ?? DEFAULT_ENGINE];
      if (usable(engine)) out.push({ engine, model: typeof m === 'string' ? m : m.model });
    }
    return out.length ? out : [this.writerFor(agent)];
  }

  /**
   * One call for an agent that runs without the person: on the first of the models that answers.
   * Resolves to { text, by } (`by`: the model that answered); rejects when none did.
   */
  async ladderShot(agent, prompt, { timeoutMs = 120_000 } = {}) {
    const r = await callLadder(this.ladderModels(agent), (m) => this.oneShot(agent, prompt, { ...m, timeoutMs }), { down: this.modelsDown, retryMs: autonomySettings(this.config).retryMin * 60_000 });
    return { text: r.text, by: modelName(r.model), tried: r.tried };
  }

  /** The end of the terminal screen as text: cursor moves become spaces or line breaks. */
  screenText(rt) {
    return rt.tail
      .replace(/\x1b\[\d*(;\d*)?[Hf]/g, '\n')
      .replace(/\x1b\[\d*[CG]/g, ' ')
      .replace(ANSI, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .slice(-2500)
      .trim();
  }

  /**
   * An idle agent whose screen matched no known prompt: ask the judge whether it is asking
   * something, finished, or broken. Once per screen.
   */
  async judgeScreen(id, rt) {
    const agent = this.store.get(id);
    if (!agent) return;
    const screen = stripChrome(this.screenText(rt), engineOf(agent).screenChrome);
    if (!screen) return;
    const h = hash(screen);
    if (rt.screenVerdict?.hash === h) return this.applyScreen(id, rt, rt.screenVerdict.data);
    const ctx = await this.explainContext(agent);
    const recent = ctx.digest ? `${screen}\n\n(last part of the conversation:)\n${ctx.digest.slice(-1500)}` : screen;
    const data = await this.judge.ask(`screen:${id}:${h}`, agent, screenPrompt(ctx, recent, this.judge.examples('screen')), (d) => ['question', 'done', 'error', 'idle'].includes(d.state));
    if (!data || !this.runtimes.has(id)) return;
    rt.screenVerdict = { hash: h, data };
    this.applyScreen(id, rt, data);
  }

  applyScreen(id, rt, data) {
    if (!data || rt.busy || !rt.pty) return;
    const sure = data.confidence >= 0.6;
    rt.waiting = sure && (data.state === 'question' || data.state === 'error') ? { ...data, at: now() } : null;
    const a = this.store.get(id);
    if (!a) return;
    this.changed(a);
    if (sure && data.state === 'done' && !NO_REPO.has(a.kind)) this.requestReview(id, { trigger: 'screen' }).catch(() => {});
  }

  /** The person says the agent is not actually waiting on them. */
  dismissWaiting(ref) {
    const agent = this.mustGet(ref);
    const rt = this.runtimes.get(agent.id);
    if (rt?.waiting) {
      this.judge.feedback('screen', { summary: rt.waiting.summary, verdict: `${rt.waiting.state} (${rt.waiting.confidence})`, outcome: 'said it was not waiting on them' });
      rt.waiting = null;
      this.changed(agent);
    }
    return this.view(agent);
  }

  /** Answer what the judge saw the agent ask: typed into the session like any message. */
  answerWaiting(ref, text) {
    const agent = this.mustGet(ref);
    const rt = this.runtimes.get(agent.id);
    if (rt?.waiting) {
      this.judge.feedback('screen', { summary: rt.waiting.summary, verdict: `${rt.waiting.state} (${rt.waiting.confidence})`, outcome: 'answered it' });
      rt.waiting = null;
    }
    return this.tell(agent.id, text, { source: 'answer' });
  }

  /**
   * Review the work against the intent and brief. Triggered when the brief says done or the
   * screen judge sees the agent say it finished; also on request. Skipped when nothing changed
   * since the last review.
   */
  async requestReview(ref, { trigger = 'manual', force = false } = {}) {
    const agent = this.mustGet(ref);
    if (!this.judge.enabled) throw Object.assign(new Error('The AI judge is off (config.json "judge": { "enabled": false })'), { status: 409 });
    const ctx = await this.explainContext(agent);
    const h = hash(`${ctx.repo}\n${ctx.briefMarkdown}\n${ctx.digest.slice(-2000)}`);
    if (!force && agent.aiReview?.hash === h) return this.view(agent);
    this.patch(agent.id, { aiReview: { ...agent.aiReview, pending: true } });
    const data = await this.judge.ask(`review:${agent.id}:${h}`, agent, reviewPrompt(ctx, this.judge.examples('review')), (d) => ['complete', 'partial', 'not_done'].includes(d.verdict));
    const cur = this.store.get(agent.id);
    if (!cur) return null;
    if (!data) return this.view(this.patch(agent.id, { aiReview: cur.aiReview?.verdict ? { ...cur.aiReview, pending: false } : null }));
    const list = (x) => (Array.isArray(x) ? x.map(String).slice(0, 8) : []);
    const m = this.judgeModel(agent);
    const review = {
      verdict: data.verdict,
      confidence: data.confidence,
      summary: String(data.summary ?? ''),
      met: list(data.met),
      missing: list(data.missing),
      risks: list(data.risks),
      trigger,
      hash: h,
      by: `${m.engine.label}${m.model ? ` (${m.model})` : ''}`,
      at: now(),
      seen: false,
      pending: false,
    };
    return this.view(this.patch(agent.id, { aiReview: review }));
  }

  /** "finish": send the agent back with what is missing; "accept": the person is satisfied. */
  ackReview(ref, action) {
    const agent = this.mustGet(ref);
    const r = agent.aiReview;
    if (!r?.verdict) throw Object.assign(new Error('There is no AI review for this agent'), { status: 404 });
    if (action === 'finish') {
      if (!r.missing.length) throw Object.assign(new Error('The review found nothing missing'), { status: 400 });
      this.tell(agent.id, finishMessage(r), { source: 'review' });
    } else if (action !== 'accept') throw Object.assign(new Error('action must be "finish" or "accept"'), { status: 400 });
    this.judge.feedback('review', {
      summary: `${agent.intent?.slice(0, 120) ?? agent.name}: ${r.summary.slice(0, 80)}`,
      verdict: `${r.verdict} (${r.confidence})`,
      outcome: action === 'finish' ? 'sent it back to finish the missing items' : 'accepted the work',
    });
    return this.view(this.patch(agent.id, { aiReview: { ...r, seen: true, outcome: action } }));
  }

  // ------------------------------------------------------- decision inbox

  questionsView(agent) {
    if (NO_REPO.has(agent.kind)) return [];
    const answers = agent.answers ?? {};
    return loadQuestions(agent.id).map((q) => ({ ...q, answer: answers[q.id] ?? null }));
  }

  answerQuestion(ref, qid, text) {
    const agent = this.mustGet(ref);
    const q = loadQuestions(agent.id).find((x) => x.id === qid);
    if (!q) throw Object.assign(new Error('No such question'), { status: 404 });
    text = String(text ?? '').trim();
    if (!text) throw Object.assign(new Error('Answer is empty'), { status: 400 });
    this.patch(agent.id, { answers: { ...agent.answers, [qid]: { text, at: now() } } });
    return this.tell(agent.id, answerMessage(q, text), { source: 'answer' });
  }

  /** Everything waiting on the user, across agents: prompts, questions, stuck agents, overlaps. */
  inbox() {
    const items = [];
    for (const agent of this.store.list()) {
      const v = this.view(agent);
      const base = { agentId: agent.id, agentName: agent.name, project: v.projectInfo?.name ?? null, priority: v.priority };
      if (v.runtime.attention) {
        items.push({ ...base, kind: 'prompt', key: `prompt:${agent.id}`, title: v.runtime.attention, prompt: v.runtime.prompt, at: v.runtime.lastOutputAt });
      }
      if (v.runtime.limited) {
        const l = v.runtime.limited;
        items.push({ ...base, kind: 'limit', key: `limit:${agent.id}`, title: `${engineOf(agent).label} ${l.kind === 'busy' ? 'is busy or failing' : 'hit a limit'}: ${l.text}`, limited: l, at: l.at });
      }
      if (v.runtime.waiting) {
        items.push({ ...base, kind: 'waiting', key: `waiting:${agent.id}`, title: v.runtime.waiting.question || v.runtime.waiting.summary, waiting: v.runtime.waiting, at: v.runtime.waiting.at });
      }
      for (const q of v.questions) if (!q.answer) items.push({ ...base, kind: 'question', key: `q:${agent.id}:${q.id}`, title: q.question, question: q });
      if (agent.aiReview?.verdict && !agent.aiReview.seen) {
        items.push({ ...base, kind: 'review', key: `review:${agent.id}`, title: agent.aiReview.summary, review: agent.aiReview, at: agent.aiReview.at });
      }
      // Review rounds that ended without approval, or failed (prereview.js).
      if (['stalled', 'error'].includes(agent.preReview?.status)) {
        const r = agent.preReview;
        const open = (r.findings ?? []).filter((f) => f.status === 'open' && ['blocker', 'major'].includes(f.severity));
        const title = r.status === 'error' ? `The review before its pull request failed: ${r.error}` : `Not approved after ${r.round} review ${r.round === 1 ? 'round' : 'rounds'}: ${open.length} ${open.length === 1 ? 'finding' : 'findings'} still open`;
        items.push({ ...base, kind: 'prereview', key: `prereview:${agent.id}`, title, open: open.map((f) => `${f.file ? `${f.file}: ` : ''}${f.title}`), at: r.endedAt ?? r.startedAt });
      }
      if (v.followUp) items.push({ ...base, kind: 'reminder', key: `reminder:${agent.id}`, title: v.followUp.title, reminder: v.followUp, at: v.followUp.since });
      for (const f of v.stuck) items.push({ ...base, kind: 'stuck', key: `stuck:${agent.id}:${f.key}`, title: f.title, finding: f, at: f.since });
      for (const g of v.conflicts) {
        // One entry per pair, on the agent that should rebase.
        if (g.mergeFirst === agent.id) continue;
        items.push({ ...base, kind: 'conflict', key: `conflict:${agent.id}:${g.agent.id}`, title: `Overlaps with ${g.agent.name}`, conflict: g });
      }
    }
    // Secrets agents asked for (vault.js): the person gives them, or says no.
    for (const agent of this.store.list()) {
      for (const s of agent.secretAsks ?? []) items.push({ kind: 'secret', key: `secret:${agent.id}:${s.name}`, agentId: agent.id, agentName: agent.name, project: projectOf(agent).name ?? null, priority: agent.priority ?? 2, title: `Asks for the secret ${s.name}: ${s.why || 'no reason given'}`, secret: { ...s, hasValue: Boolean(this.vault?.list().find((x) => x.name === s.name)?.hasValue) }, at: s.at });
    }
    // Commands you keep allowing in a repo: offer to always allow them there.
    for (const r of this.rules.view().suggestions) items.push({ kind: 'rule', key: `rule:${r.repo}:${r.rule}`, title: `Always allow ${r.label}${r.everywhere ? ' in every repo' : ''}?`, priority: 2, ...r });
    // Work read as possibly worth protecting (private.js) that you have not decided on: keep it private, or allow sharing.
    for (const agent of this.store.list()) {
      const kept = keptPrivate(agent);
      if (kept && kept.from !== 'you') items.push({ kind: 'idea', key: `idea:${agent.id}`, agentId: agent.id, agentName: agent.name, priority: agent.priority ?? 2, title: kept.why, from: kept.from, at: agent.insights?.at ?? agent.brief?.updatedAt ?? null });
    }
    // A procedure an agent proposes keeping as a skill, not decided yet (skills.js).
    for (const agent of this.store.list()) {
      const p = this.proposalView(agent);
      if (p && !p.decided) items.push({ kind: 'skill', key: `skill:${agent.id}:${p.sig}`, agentId: agent.id, agentName: agent.name, priority: agent.priority ?? 2, title: `Skill proposed: ${p.folder}`, proposal: p });
    }
    // Others' items (autopilot's held backlog work, skills out of date).
    for (const source of this.inboxSources) items.push(...source());
    const order = { prompt: 0, limit: 1, waiting: 1, question: 1, rule: 2, review: 2, prereview: 2, autopilot: 2, idea: 2, stuck: 3, conflict: 4, reminder: 5, repeat: 5, skill: 4, skilldrift: 5, adapt: 5 };
    return items.sort((a, b) => order[a.kind] - order[b.kind] || a.priority - b.priority);
  }

  /** A live prompt's question and choices, and the tool call it asks about when the transcript says. */
  promptView(agent, rt) {
    const p = engineOf(agent).promptChoices(rt.tail, rt.attention);
    const call = rt.attention === PERMISSION ? this.pendingCall(agent) : null;
    return call ? { ...p, tool: describeTool(call) } : p;
  }

  /**
   * The one tool call a live prompt is waiting on: from the transcript (Claude Code), or from the
   * prompt on screen for engines that show it there (Codex); null when unsure.
   */
  pendingCall(agent) {
    const engine = engineOf(agent);
    if (engine.screenCall) return engine.screenCall(this.runtimes.get(agent.id)?.tail ?? '');
    if (engine.id !== 'claude' || !agent.workdir || !agent.sessionId) return null;
    const key = `${agent.sessionId}:${agent.workdir}`;
    const state = this.activity.get(key) ?? {};
    this.activity.set(key, engine.activity(engine.sessionFile(agent.workdir, agent.sessionId), state));
    return state.calls?.size === 1 ? [...state.calls.values()][0] : null;
  }

  /**
   * Claude Code asks whether to trust a folder it was given: one of the agent's own (its folder, or
   * its brief and the like under the data folder) is answered yes by itself. Pre-trusting usually
   * spares the question, but Claude Code processes starting together rewrite ~/.claude.json and can
   * drop what was just trusted. Any other folder is still left to the person.
   */
  autoTrust(agent, rt) {
    if (!this.config.trustAgentFolders) return false;
    const dir = engineOf(agent).promptChoices(rt.tail, rt.attention)?.dir;
    let real = null;
    try {
      real = dir && fs.realpathSync(dir);
    } catch {}
    if (!real) return false;
    const inside = (root) => {
      try {
        const r = fs.realpathSync(root);
        return real === r || real.startsWith(r + path.sep);
      } catch {
        return false;
      }
    };
    if (!inside(paths.home) && !(rt.cwd && inside(rt.cwd))) return false;
    // Once per folder per run: a screen that keeps asking is left to the person.
    rt.trusted ??= new Set();
    if (rt.trusted.has(real)) return false;
    rt.trusted.add(real);
    this.answerPrompt(agent.id, 'trust');
    rt.attention = null;
    console.log(`[agentmgr] ${agent.id}: trusted its folder ${real} when Claude Code asked`);
    return true;
  }

  /**
   * What you told the agent after its request that reads as a correction ("don't…", "always…",
   * "use X instead"), from its Claude Code sessions: [{ text, at }]. Messages the app sent it are
   * not yours and are left out.
   */
  corrections(agent) {
    if (engineOf(agent).id !== 'claude' || !agent.workdir) return [];
    const app = new Set(this.store.data.appSaid ?? []);
    const intent = String(agent.intent ?? '').trim();
    return (agent.sessions ?? [])
      .flatMap((s) => asksOf(transcriptPath(agent.workdir, s.id)))
      .filter((a) => a.text.trim() !== intent && !app.has(saidKey(a.text)) && isCorrection(a.text))
      .map((a) => ({ text: a.text.trim(), at: a.at }));
  }

  /** A permission prompt for a call one of the repo's allowed rules covers is answered yes by itself. */
  autoAllow(agent, rt) {
    if (this.config.rules?.auto === false) return false;
    const call = this.pendingCall(agent);
    const repo = call ? memoryKey(agent) : null;
    const rule = call && this.rules.allows(repo, call);
    if (!rule) return false;
    const first = engineOf(agent).promptChoices(rt.tail)?.choices?.[0];
    if (first?.key !== '1' || !/^yes\b/i.test(first.label)) return false;
    this.write(agent.id, '1');
    rt.attention = null;
    this.rules.used(repo, rule);
    this.plugins.emit('agent.prompt.allowed', { agent: this.auditView(agent), rule, tool: describeTool(call) });
    return true;
  }

  /** After a rule is allowed: prompts already waiting on a call it covers are answered too. */
  applyRules() {
    for (const [id, rt] of this.runtimes) {
      const agent = this.store.get(id);
      if (agent && rt.pty && !rt.busy && rt.attention === PERMISSION && this.autoAllow(agent, rt)) this.changed(agent);
    }
  }

  /** Send keys to a live prompt (e.g. "1" to pick the first option). */
  answerPrompt(ref, key) {
    const agent = this.mustGet(ref);
    const keys = { esc: '\x1b', enter: '\r', up: '\x1b[A', down: '\x1b[B' };
    // Claude Code's trust questions have no numbers: Yes is one down from the highlighted No, then Enter.
    if (key === 'trust') {
      this.write(agent.id, keys.down);
      setTimeout(() => this.write(agent.id, keys.enter), 300);
      return { ok: true };
    }
    const data = keys[key] ?? (/^\d$/.test(key) ? key : null);
    if (!data) throw Object.assign(new Error('Unsupported key'), { status: 400 });
    // A yes to a permission prompt counts toward offering a rule for it in this repo.
    const rt = this.runtimes.get(agent.id);
    if (rt?.pty && !rt.busy && rt.attention === PERMISSION) {
      const choice = engineOf(agent).promptChoices(rt.tail)?.choices?.find((c) => c.key === key);
      const call = /^yes\b/i.test(choice?.label ?? '') ? this.pendingCall(agent) : null;
      if (call) this.rules.approved(memoryKey(agent), call);
    }
    // Menus that read a line (the ACP client's) take Enter after the choice.
    this.write(agent.id, engineOf(agent).promptKeyEnter && key !== 'enter' ? `${data}\r` : data);
    return { ok: true };
  }

  // ------------------------------------------------------- checkpoints and forks

  /**
   * At the end of a turn, snapshot the working tree (as a commit under refs/agentmgr/<id>/)
   * together with how far the transcript had got, so the agent can be forked from here later.
   */
  async checkpoint(id) {
    const agent = this.store.get(id);
    if (!agent?.workdir || NO_REPO.has(agent.kind) || !agent.branch || this.checkpointing?.has(id)) return null;
    // Output pauses mid-turn too (a slow command); one snapshot per half minute is plenty.
    this.lastCheckpointTry ??= new Map();
    if (Date.now() - (this.lastCheckpointTry.get(id) ?? 0) < 30_000) return null;
    this.lastCheckpointTry.set(id, Date.now());
    (this.checkpointing ??= new Set()).add(id);
    try {
      const snap = await git.snapshot(agent.workdir).catch(() => null);
      const cur = this.store.get(id);
      if (!snap || !cur) return null;
      const list = cur.checkpoints ?? [];
      let bytes = 0;
      try {
        bytes = fs.statSync(engineOf(cur).sessionFile(cur.workdir, cur.sessionId)).size;
      } catch {}
      const last = list.at(-1);
      if (last && last.tree === snap.tree && last.sessionId === cur.sessionId && last.bytes === bytes) return null;
      const n = (last?.n ?? 0) + 1;
      await git.setRef(cur.workdir, `refs/agentmgr/${id}/${n}`, snap.sha);
      const session = cur.sessions.find((s) => s.id === cur.sessionId);
      list.push({ n, at: now(), sha: snap.sha, tree: snap.tree, head: snap.head, sessionId: cur.sessionId, bytes, prompt: session?.lastPrompt?.slice(0, 200) ?? null });
      const max = this.config.maxCheckpoints ?? 40;
      while (list.length > max) {
        const old = list.shift();
        await git.run('git', ['update-ref', '-d', `refs/agentmgr/${id}/${old.n}`], { cwd: cur.workdir }).catch(() => {});
      }
      this.patch(id, { checkpoints: list });
      return list.at(-1);
    } finally {
      this.checkpointing.delete(id);
    }
  }

  /**
   * A new agent that starts where this one is now (or at checkpoint `n`): its own worktree
   * holding the same code (commits and uncommitted work), and a copy of the conversation
   * under a new session ID. The original keeps running untouched.
   */
  async fork(ref, { checkpoint: n, name, instructions } = {}) {
    const src = this.mustGet(ref);
    if (!engineOf(src).supports.fork) throw Object.assign(new Error(`Forking isn't available for ${engineOf(src).label} agents yet`), { status: 409 });
    if (!src.workdir || !src.branch || !(await git.isGitRepo(src.workdir))) {
      throw Object.assign(new Error('Only agents with their own git worktree can be forked'), { status: 409 });
    }
    let point;
    if (n) {
      point = (src.checkpoints ?? []).find((c) => c.n === Number(n));
      if (!point) throw Object.assign(new Error(`No checkpoint ${n}`), { status: 404 });
    } else {
      const snap = await git.snapshot(src.workdir, 'agentmgr fork');
      if (!snap) throw Object.assign(new Error('Nothing to fork yet (no commits)'), { status: 409 });
      let bytes = 0;
      try {
        bytes = fs.statSync(engineOf(src).sessionFile(src.workdir, src.sessionId)).size;
      } catch {}
      point = { sha: snap.sha, head: snap.head, sessionId: src.sessionId, bytes };
    }
    const forks = this.store.list().filter((a) => a.forkOf?.agentId === src.id).length;
    const agent = this.create({
      intent: src.intent,
      name: name || `${src.name}-fork${forks + 1}`,
      repo: src.repo ?? undefined,
      permissionMode: src.permissionMode,
      model: src.model ?? undefined,
      project: src.project ?? undefined,
      priority: src.priority,
      personMerges: src.personMerges,
      start: true,
      workspace: (a, opts) => this.forkWorkspace(a, src, point, opts),
    });
    this.patch(agent.id, { forkOf: { agentId: src.id, name: src.name, checkpoint: n ? Number(n) : null, at: now() }, baseRef: src.baseRef });
    if (instructions?.trim()) this.tell(agent.id, instructions.trim(), { source: 'fork' });
    return this.view(this.store.get(agent.id));
  }

  async forkWorkspace(agent, src, point, { signal, progress }) {
    const root = src.sourceDir || (await git.run('git', ['rev-parse', '--show-toplevel'], { cwd: src.workdir }));
    const workdir = path.join(paths.workspaces, `${path.basename(src.workdir).replace(/-[0-9a-f]{6}$/, '')}-fork-${agent.id}`);
    const branch = `agent/${agent.slug}-${agent.id}`;
    progress({ phase: 'Checking out' });
    await this.withLock(root, () => git.addWorktree(root, workdir, branch, point.head, { signal, onProgress: (p) => progress({ phase: 'Checking out', ...p }) }));
    // Same uncommitted work as the source had at that point.
    await git.restoreSnapshot(workdir, point.sha);
    // Same conversation, under the fork's own session ID.
    engineOf(src).copySession({ fromCwd: src.workdir, toCwd: workdir, fromId: point.sessionId, toId: agent.sessionId, bytes: point.bytes });
    return { workdir, sourceDir: root, branch, worktree: true, repo: src.repo, baseRef: src.baseRef };
  }

  // ------------------------------------------------------- limits

  /** The limit at the end of an idle agent's screen, keeping when it was first seen and resumed. */
  limitOf(id, rt, t = Date.now()) {
    const found = findLimit(this.screenText(rt), t);
    if (!found) return null;
    const prev = rt.limited ?? rt.lastLimit;
    // The same limit seen again before it was resumed (a repaint): keep its times.
    if (prev && !prev.resumedAt && prev.text === found.text) return (rt.lastLimit = prev);
    const agent = this.store.get(id);
    if (agent) console.log(`[agentmgr] ${agent.name}: ${engineOf(agent).label} stopped at a limit (${found.text})${found.resetAt ? `; resets ${found.resetAt}` : ''}`);
    if (agent && found.kind === 'limit') this.emit('limit', { engine: engineOf(agent).id, text: found.text, resetAt: found.resetAt ?? null });
    return (rt.lastLimit = { ...found, at: new Date(t).toISOString(), resumedAt: null });
  }

  /** An engine's limit lifted before the time it gave (usage.js): its agents waiting on it go on now. */
  limitLifted(engineId, t = Date.now()) {
    for (const [id, rt] of this.runtimes) {
      const a = this.store.get(id);
      if (!a || engineOf(a).id !== engineId || !rt.limited || rt.limited.kind !== 'limit' || rt.limited.resumedAt) continue;
      rt.limited.resetAt = new Date(t - 60_000).toISOString(); // due now (resumeLimited waits a minute past a reset)
    }
    this.resumeLimited(t);
  }

  /**
   * Remote Control that gave up (a network outage: "/rc failed") is turned on again: /remote-control,
   * typed like any queued message (idle, no prompt open, nobody typing in it for a minute), at most
   * once every 5 minutes and 3 times an hour per agent. Not while it is still reconnecting by itself,
   * and never when it was ended from another device. config.json "remoteControl": { "autoReconnect": false } turns it off.
   */
  reconnectRemote(t = Date.now()) {
    if (this.config.remoteControl?.autoReconnect === false || held()) return;
    for (const [id, rt] of this.runtimes) {
      const a = this.store.get(id);
      if (!a || !rt.pty || rt.busy || rt.attention || rt.planning || a.desktop || engineOf(a).id !== 'claude' || this.outbox.get(id)?.length) continue;
      if (t - (this.inputAt.get(id) ?? 0) < 60_000 || t - (rt.startedAt ?? 0) < 60_000) continue;
      const screen = this.screenText(rt);
      const state = remoteState(screen.slice(-1200)); // the footer and the line over the input box: now, not before
      if (state === 'lost' && !promptReady(screen)) continue; // a menu or text in the box: not now
      if (state !== 'lost') {
        if (state === 'ok') rt.rcTries = [];
        continue;
      }
      rt.rcTries = (rt.rcTries ?? []).filter((x) => t - x < 3_600_000);
      if (rt.rcTries.length >= 3 || t - (rt.rcTries.at(-1) ?? 0) < 5 * 60_000) continue;
      rt.rcTries.push(t);
      console.log(`[agentmgr] ${a.name}: Remote Control was lost; turning it on again (/remote-control, try ${rt.rcTries.length} this hour)`);
      if (!this.outbox.has(id)) this.outbox.set(id, []);
      this.outbox.get(id).push({ text: '/remote-control', source: 'system', at: now() });
    }
  }

  /**
   * Agents stopped at a limit get "continue" once it resets (a busy service: a few minutes on),
   * at most three times an hour each. config.json "limits": { "autoResume": false } turns it off.
   */
  resumeLimited(t = Date.now()) {
    if (this.config.limits?.autoResume === false || held()) return;
    for (const [id, rt] of this.runtimes) {
      const l = rt.limited;
      if (!rt.pty || rt.busy || !l?.resetAt || l.resumedAt || t < Date.parse(l.resetAt) + (l.kind === 'limit' ? 60_000 : 0)) continue;
      rt.limitResumes = (rt.limitResumes ?? []).filter((x) => t - x < 3_600_000);
      if (rt.limitResumes.length >= 3) continue;
      rt.limitResumes.push(t);
      l.resumedAt = new Date(t).toISOString();
      try {
        this.tell(id, 'Continue where you left off.', { source: 'limit' });
      } catch {}
    }
  }

  /**
   * Carry an agent's work on with another engine: a new agent in the same folder and branch,
   * started with the request, the brief and the end of the conversation (a conversation can't
   * move between engines). The new agent owns the folder from then on; the old one is closed.
   */
  async continueOn(ref, { engine } = {}) {
    const src = this.mustGet(ref);
    const target = engineOf(engine);
    if (target.id === (src.engine ?? DEFAULT_ENGINE)) throw Object.assign(new Error(`${src.name} already runs on ${target.label}`), { status: 400 });
    if (!installed(target, this.config)) throw Object.assign(new Error(notInstalled(target, this.config)), { status: 409 });
    if (!src.workdir || src.sharedWith || NO_REPO.has(src.kind)) throw Object.assign(new Error('Only an agent with its own folder can continue on another engine'), { status: 409 });
    if (this.store.list().some((a) => a.continuesFrom?.agentId === src.id)) {
      throw Object.assign(new Error(`${src.name} already continues as another agent`), { status: 409 });
    }
    const ctx = await this.explainContext(src);
    const limit = this.runtimes.get(src.id)?.limited?.text ?? null;
    const intent = continuePrompt({ from: src.name, engineLabel: engineOf(src).label, limit, intent: src.intent, branch: src.branch ?? src.git?.branch, brief: ctx.briefMarkdown, digest: ctx.digest });
    if (this.runtimes.get(src.id)?.pty) await this.stop(src.id);
    const ws = { workdir: src.workdir, sourceDir: src.sourceDir, branch: src.branch, worktree: src.worktree, repo: src.repo, baseRef: src.baseRef };
    const permissionMode = target.permissionModes.includes(src.permissionMode) ? src.permissionMode : undefined;
    const name = `${src.name.replace(/-(claude|codex|antigravity|muse|acp-[\w-]+)$/, '')}-${target.id}`;
    const agent = this.create({ intent, name, engine: target.id, permissionMode, project: src.project ?? undefined, priority: src.priority, personMerges: src.personMerges, start: true, workspace: async () => ws });
    // The folder is the new agent's now: deleting the old one must not take it.
    this.patch(src.id, { sharedWith: agent.id, worktree: false, continuedOn: { agentId: agent.id, name: agent.name, engine: target.id, label: target.label, at: now() } });
    this.patch(agent.id, { continuesFrom: { agentId: src.id, name: src.name, engine: engineOf(src).id, label: engineOf(src).label, at: now() } });
    this.plugins.emit('agent.continued', { from: this.auditView(this.store.get(src.id)), to: this.auditView(this.store.get(agent.id)) });
    return this.view(this.store.get(agent.id));
  }

  tick() {
    this.tickCount++;
    const t = Date.now();
    // The daemon is up: a pulse saved from here on shows the agents' states lasting until now.
    if (this.tickCount % 30 === 0) for (const a of this.store.list()) if (a.pulse) a.pulse.seen = t;
    for (const [id, rt] of this.runtimes) {
      if (rt.busy && t - rt.lastOutputAt > BUSY_IDLE_MS) {
        rt.busy = false;
        const screen = rt.tail.slice(-1500).replace(ANSI, '').replace(/\s+/g, '');
        const a0 = this.store.get(id);
        rt.attention = (a0 ? engineOf(a0).attention : []).find(([re]) => re.test(screen))?.[1] ?? null;
        if (a0 && rt.attention === PERMISSION) this.autoAllow(a0, rt);
        if (a0 && rt.attention === 'Folder trust prompt') this.autoTrust(a0, rt);
        // Stopped at a usage limit or a busy service: shown, and resumed when it resets.
        rt.limited = a0 && !rt.attention ? this.limitOf(id, rt, t) : null;
        const a = this.store.get(id);
        if (a) this.changed(a);
        // A turn just ended: remember the code and conversation at this point.
        if (a && !rt.planning && !rt.attention) {
          rt.turnEndedAt = t;
          this.checkpoint(id).catch(failedAs('checkpoint'));
        }
      }
    }
    this.resumeLimited(t);
    if (this.tickCount % 30 === 0) this.reconnectRemote(t);
    this.deliverOutbox(t);
    this.remindBrief(t);
    this.memos.tick(t);
    this.firstUse.tick(t);
    this.practiceHost.tick(t);
    this.scanSignIns();
    if (this.judge.enabled) {
      const idleMs = this.judge.settings.idleSec * 1000;
      for (const [id, rt] of this.runtimes) {
        if (!rt.pty || rt.busy || rt.attention || rt.limited || rt.planning || rt.screenChecked || this.outbox.get(id)?.length) continue;
        // A team member that finished its step is meant to sit idle until its next turn.
        if (this.idleExpected?.(id)) continue;
        if (!rt.lastOutputAt || t - rt.lastOutputAt < idleMs) continue;
        // Output only right after launch (a resume repainting its screen) is not a turn worth reading.
        if (rt.lastOutputAt - rt.startedAt < this.judge.settings.warmupSec * 1000) continue;
        rt.screenChecked = true;
        this.judgeScreen(id, rt).catch(failedAs('reading a screen'));
      }
    }
    for (const [id, rt] of this.runtimes) {
      if (rt.pty) this.reloadBrief(id);
    }
    for (const [id, rt] of this.runtimes) {
      if (!rt.pty || !rt.planning) continue;
      const a = this.store.get(id);
      if (a?.workdir && a.status !== 'preparing') this.maybeHandoff(id).catch(failedAs('handoff'));
    }
    if (this.config.flushSec && this.tickCount % this.config.flushSec === 0) this.flush().catch(failedAs('saving terminal history'));
    if (this.tickCount % this.config.gitRefreshSec !== 0) return;
    // A pass still going when the next is due finishes first.
    if (this.refreshPass) return;
    const ids = [...this.runtimes].filter(([id, rt]) => rt.pty && this.store.get(id)).map(([id]) => id);
    this.refreshPass = this.refreshEach(ids, t).finally(() => (this.refreshPass = null));
  }

  /**
   * Refresh these agents a few at a time (each is git calls, and with its pull requests gh calls),
   * not all at once. Pull requests wait while GitHub is rate limiting.
   */
  async refreshEach(ids, t = Date.now()) {
    const queue = [...ids];
    const one = async () => {
      for (let id; (id = queue.shift()); ) {
        if (!this.store.get(id)) continue;
        const withPrs = !ghWaitUntil() && t - (this.lastPrCheck.get(id) ?? 0) > this.config.prRefreshSec * 1000;
        await this.refresh(id, { withPrs }).catch(failedAs('refreshing an agent'));
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(queue.length, this.config.refreshConcurrency ?? 4)) }, one));
  }

  /** One-off refresh of every agent (on daemon start), staggered to avoid a burst of gh calls. */
  async refreshAll({ withPrs = true } = {}) {
    for (const agent of this.store.list()) {
      if (agent.workdir) await this.refresh(agent.id, { withPrs: withPrs && !ghWaitUntil() }).catch(failedAs('refreshing an agent'));
    }
  }
}
