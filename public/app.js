import { Terminal } from '/vendor/xterm/lib/xterm.mjs';
import { FitAddon } from '/vendor/xterm-addon-fit/lib/addon-fit.mjs';
import { marked } from '/vendor/marked/marked.esm.js';
import DOMPurify from '/vendor/dompurify/purify.es.mjs';
import { touchScroll } from '/touchscroll.js';
import { pulseStrip } from '/pulse.js';
import { cancelDialog } from '/back.js';
import { initBackground } from '/background.js';
import { initHold } from '/hold.js';
import { initDictate } from '/dictate.js';
import { initReady } from '/ready.js';
import { openStream, post, REMOTE } from '/transport.js';
import { attachBox } from '/attach.js';
import { initSnippets } from '/snippets.js';
import { initSimplePage } from '/simplepage.js';
import { initSpecialists } from '/specialists.js';
import { initIntentForm, intentRow } from '/intentfile.js';
import { rattleRow } from '/rattle.js';
import { initLenses } from '/lenses.js';
import { initDropZone } from '/dropzone.js';
import { initSide } from '/side.js';
import { openCopy, pasteInto } from '/termclip.js';
import { initBuilt } from '/built.js';
import { addTools, download, htmlFile, initExport } from '/export.js';
import { evalChip, evalHtml } from '/eval.js';
import { claimsHtml, claimsNote } from '/claims.js';
import { fluencyHtml, fluencyLine } from '/fluency.js';
import { badgeHtml as scoreBadge, chipHtml as scoreChip, improveHtml, scorecardHtml, scorecardSpeech } from '/scorecard.js';
import { bindListen, listenHtml, play, speakable, now as speaking, stop as stopSpeaking } from '/speak.js';
import { initReview } from '/review.js';
import { initLand, prChips } from '/land.js';
import { drawFlowMap, planFlowHtml } from '/logical.js';
import { planStepsHtml } from '/plansteps.js';
import { initTriggers } from '/triggers.js';
import { initSpend } from '/spend.js';
import { initGoals } from '/goals.js';
import { initBigTasks } from '/bigtasks.js';
import { initExtras } from '/extras.js';
import { initWorklog } from '/worklog.js';
import { initPlaybooks } from '/playbooks.js';
import { initSetup } from '/setup.js';
import { initUpdate } from '/update.js';
import { initEngineUpdates } from '/engineup.js';
import { initVault } from '/vaultui.js';
import { initShare } from '/shareui.js';
import { initTalk } from '/talk.js';
import { initSlackbot } from '/slackui.js';
import { initCloud } from '/cloudui.js';
import { initDesign, initFocus, needClass } from '/thinking.js';
import { initMenu } from '/menu.js';
import { initComputer } from '/computer.js';
import { initCompany } from '/company.js';
import { initSideChat } from '/sidechat.js';
import { initScreen } from '/screen.js';
import { initSupport } from '/support.js';
import { initCode } from '/code.js';
import { initMachine } from '/machine.js';
import { initWatch } from '/watch.js';
import { initGroups, followSize, scaleToFit, leadSize, ownFont, newFont, sentSize } from '/groups.js';
import { termFont, pinchFont } from '/termfont.js';
import { termFind } from '/termfind.js';
import { initTopNav } from '/topnav.js';
import { initStandup } from '/standup.js';
import { initIssues } from '/issues.js';
import { initActions } from '/actions.js';
import { initToday } from '/today.js';
import { reviewSpeech } from '/prvoice.js';
import { initDesigns } from '/designs.js';
import { initReviews } from '/reviews.js';
import { initBugHunt } from '/bughunt.js';
import { initPrdReview } from '/prdreview.js';
import { initDocReview } from '/docreview.js';
import { initReadiness } from '/readiness.js';
import { drawDiagram } from '/diagram.js';
import { initValue } from '/value.js';
import { initQuality } from '/quality.js';
import { initOps } from '/ops.js';
import { initNews } from '/news.js';
import { initAdapt, suggestionHtml } from '/adapt.js';
import { learningNeedHtml } from '/learning.js';
import { initPlan } from '/plan.js';
import { initSystem } from '/system.js';
import { adviceHtml, initDecide } from '/decide.js';
import { initUsage } from '/usage.js';
import { initSkills } from '/skills.js';
import { initBoard } from '/board.js';
import { initMcp } from '/mcp.js';
import { initCodeMap } from '/codemap.js';
import { initKeys } from '/keys.js';
import { initPalette } from '/palette.js';
import { initFiles } from '/files.js';
import { initUpdateView, updateHtml, updateWaits } from '/announce.js';
import { morph } from '/morph.js';
import { acceptanceRow, acceptanceWaits, initAcceptance } from '/acceptance.js';
import { behaviorNeedHtml, behaviorNeeds, behaviorRow, initBehavior } from '/behavior.js';
import { firstUseNeedHtml, firstUseNeeds, firstUseRow, initFirstUse } from '/firstuse.js';
import { initDocShare } from '/docshare.js';
import { initMemo, memoNeedHtml, memoNeeds, memoRow } from '/memo.js';
import { initOutcome, initTraceability, outcomeRow } from '/outcomeui.js';
import { autoNeedHtml, autonomyNeeds, autonomyRow, initAutonomy, needsPermissionHint } from '/autonomy.js';
import { initProof, proofRows } from '/proof.js';
import { initTimeline } from '/timeline.js';
import { initConversation } from '/conversation.js';
import { initWeekly } from '/weekly.js';
import { initSelfReview } from '/selfreview.js';
import { initSearch } from '/search.js';
import { initPush } from '/push.js';
import { initReadFirst, readFirstRow } from '/readfirst.js';
import { initGlance } from '/glance.js';
import { checklistRows } from '/checklist.js';
import { initColumns } from '/columns.js';
import { initDock } from '/dock.js';
import { initUnderstand } from '/understand.js';
import { richCopy } from '/termcopy.js';
import { kindHtml, optionsRows, parseKind, parsePaths, parseValue, pathsHtml, privateRow, valueHtml } from '/valuelens.js';

const $ = (sel) => document.querySelector(sel);
const agents = new Map();
let backlogState = { items: [], projects: [], autoRun: true, defaultLimit: 2 };
let projectsState = [];
// Set as their modules load (thinking.js, cloudui.js); read by the inbox from the start.
let focusState = { on: false };
let cloudRuns = [];
let sideTab = 'agents';
let showCompleted = false;
const races = new Map(); // race id -> scoreboard
let openRaceId = null;
let raceDiff = null; // { agentId, text }
const teams = new Map(); // team id -> team view
let openTeamId = null;
let teamFile = null; // { name, markdown } shown in the team view
// #<id> selects an agent; #<id>/term also opens its terminal.
// The agent whose More menu in its action bar is open: kept across re-renders.
let moreFor = null;
// Views docked in the pane at the right (dock.js) and the columns shown (columns.js), set up at the end.
let dock = null;
let columns = null;
const loginHash = location.hash.match(/(?:^#|&)login=([\w-]+)/)?.[1] ?? null;
// From the hub: #ticket=<one-time ticket>&go=<agent>/term
const ticketHash = location.hash.match(/(?:^#|&)ticket=([\w-]+)/)?.[1] ?? null;
const goHash = ticketHash ? decodeURIComponent(location.hash.match(/(?:^#|&)go=([^&]*)/)?.[1] ?? '') : '';
const [hashId, hashView] = loginHash ? [null, null] : (ticketHash ? goHash : location.hash.slice(1)).split('/');
// "#watch": the Watch page, not an agent.
const watchOnLoad = hashId === 'watch';
const standupOnLoad = hashId === 'standup';
const mapOnLoad = hashId === 'map' || hashId === 'architecture';
const valueOnLoad = hashId === 'value';
const qualityOnLoad = hashId === 'quality';
const newsOnLoad = hashId === 'news';
// "#plan" or "#plan/<dates|decisions|debt>".
const planOnLoad = hashId === 'plan';
const osOnLoad = hashId === 'os';
const boardOnLoad = hashId === 'board';
// "#decide" or "#decide/<waiting|handled|standing|priority|tradeoffs|lookback>".
const decideOnLoad = hashId === 'decide';
const reviewsOnLoad = hashId === 'reviews';
// "#mcp" or "#mcp/<agent>": the MCP window on its own.
const mcpOnLoad = hashId === 'mcp';
let watchShown = false;
let selectedId = (watchOnLoad || standupOnLoad || mapOnLoad || valueOnLoad || qualityOnLoad || newsOnLoad || planOnLoad || osOnLoad || boardOnLoad || decideOnLoad || reviewsOnLoad || mcpOnLoad ? null : hashId) || null;
let openTermOnLoad = hashView === 'term' || hashView === 'code' || isShell(hashView) || isBrowser(hashView);
let filterText = '';
// Only agents whose session is open (the "running" count above the list, clicked).
let listRunning = false;
// Decide: the recommendations shown on inbox cards come from it (set once the page is wired).
let decideUi = null;
let boardUi = null;
// "Only agents created in the last N days": remembered in this browser.
const recent = (() => {
  try {
    return { on: localStorage.getItem('agentmgr.recentOn') === '1', days: Number(localStorage.getItem('agentmgr.recentDays')) || 7 };
  } catch {
    return { on: false, days: 7 };
  }
})();
const saveRecent = () => {
  try {
    localStorage.setItem('agentmgr.recentOn', recent.on ? '1' : '0');
    localStorage.setItem('agentmgr.recentDays', String(recent.days));
  } catch {}
};
// How the agents list is ordered: recently used (the default) or newest first, one list each; or grouped by project.
// In each, open sessions come first: needing you, working, then waiting for a prompt.
const ORDERS = ['recent', 'created', 'priority', 'project'];
let listOrder = (() => {
  try {
    const v = localStorage.getItem('agentmgr.listOrder');
    return ORDERS.includes(v) ? v : 'recent';
  } catch {
    return 'recent';
  }
})();
// Show only one project's agents ('' = every project).
let listProject = (() => {
  try {
    return localStorage.getItem('agentmgr.listProject') ?? '';
  } catch {
    return '';
  }
})();

// ------------------------------------------------------------------ helpers

// Terminal kinds: 'claude' (the agent's session) or 'shell:N' (shell N in its folder).
function isShell(kind) {
  return /^shell(:\d+)?$/.test(kind ?? '');
}
const shellNum = (kind) => Number((kind ?? '').split(':')[1] || 1);
// 'browser:N' is browser tab N (a page this machine serves); 'browser:new' is the address prompt.
function isBrowser(kind) {
  return /^browser:(\d+|new)$/.test(kind ?? '');
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

async function api(method, route, body) {
  const res = await fetch(`/api${route}`, {
    method,
    // From your own click or key (in the last seconds): counted as your time (Results → Your time).
    headers: { 'content-type': 'application/json', 'x-agentmgr': '1', ...(navigator.userActivation?.isActive ? { 'x-agentmgr-you': '1' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg, ms = 2600, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  if (action) {
    const b = Object.assign(document.createElement('button'), { className: 'small primary', textContent: action.label });
    b.onclick = () => {
      el.remove();
      action.run();
    };
    el.append(' ', b);
  }
  // Over an open window (a modal one leaves the page behind it unclickable), else on the page.
  const top = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
  (top ?? document.body).append(el);
  setTimeout(() => el.remove(), ms);
}

async function act(fn, okMsg) {
  try {
    const res = await fn();
    if (okMsg) toast(okMsg);
    return res;
  } catch (err) {
    toast(`Error: ${err.message}`, 5000);
  }
}

const reviewUi = initReview({ api, esc, toast, agents, $ });
const docShare = initDocShare({ api, esc, toast: (m, ms) => toast(m, ms), ago: (t) => ago(t) });
const memoUi = initMemo({ dialog: $('#memo-dialog'), docShare, api, esc, md: (t) => md(t), toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a) });
const firstUseUi = initFirstUse({ dialog: $('#firstuse-dialog'), api, esc, toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a), openAgent: (id) => select(id) });
const behaviorUi = initBehavior({ dialog: $('#behavior-dialog'), api, esc, toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a) });
const acceptUi = initAcceptance({ dialog: $('#accept-dialog'), api, esc, toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a) });
const outcomeUi = initOutcome({ dialog: $('#outcome-dialog'), api, esc, toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a) });
const traceUi = initTraceability({ dialog: $('#trace-dialog'), api, esc, toast, agentOf: (id) => agents.get(id), openOutcome: (id) => outcomeUi.open(id), md: (t) => md(t), download });
const proofUi = initProof({ dialog: $('#proof-dialog'), api, esc, toast, ago, agentOf: (id) => agents.get(id) });
// Timeline: the agent's asks closed and pull requests, dated, from its start to now.
const timelineUi = initTimeline({ dialog: $('#timeline-dialog'), api, esc, toast, agentOf: (id) => agents.get(id) });
const autoUi = initAutonomy({ dialog: $('#auto-dialog'), api, esc, toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a) });
// Past "Ask me", what done means is agreed first: that is what the answers given for you are checked against.
// And a permission prompt is never answered for you: say so where the mode would stop it at each one.
function syncAutonomyPerm() {
  const f = $('#new-autonomy')?.form;
  const hint = $('#new-autonomy-perm');
  if (!f || !hint) return;
  hint.hidden = !needsPermissionHint(f.autonomy.value, f.permissionMode?.value);
}
// Memo first: the prototype's time shows with it; the memo says what done means, so that box is not needed too.
function syncMemo() {
  const form = $('#new-form');
  const on = form.memoFirst.checked;
  $('#new-prototype').hidden = !on;
  form.acceptance.disabled = on;
}
$('#new-form').memoFirst.addEventListener('change', syncMemo);
$('#new-form').addEventListener('reset', () => setTimeout(syncMemo));
$('#new-autonomy')?.addEventListener('change', (e) => {
  if (['run', 'pr', 'merge'].includes(e.target.value) && e.target.form?.acceptance) e.target.form.acceptance.checked = true;
  syncAutonomyPerm();
});
$('#new-autonomy')?.form?.permissionMode?.addEventListener('change', syncAutonomyPerm);
$('#new-autonomy')?.form?.addEventListener('reset', () => setTimeout(syncAutonomyPerm));
$('#new-autonomy-auto')?.addEventListener('click', () => {
  const f = $('#new-autonomy').form;
  f.permissionMode.value = 'auto';
  syncAutonomyPerm();
  toast('Permission mode: Auto');
});
const triggersUi = initTriggers({ api, esc, toast, $ });
initSpend({ api, esc, toast, $ });
const goalsUi = initGoals({ api, esc, toast, $, ago: (t) => ago(t), getProjects: () => projectsState, rerender: () => renderBacklog() });
const bigUi = initBigTasks({ api, esc, toast, $, getProjects: () => projectsState, rerender: () => renderBacklog() });
initWorklog({ api, esc, toast, $ });
initWeekly({ api, esc, toast, $, md: (t) => md(t) });
const selfReviewUi = initSelfReview({ api, esc, toast, $, md: (t) => md(t) });
const understandUi = initUnderstand({ $, esc, api, toast: (m, ms) => toast(m, ms), openChanges: (id) => (showTab('agents'), select(id), reviewUi.open(id)), agentOf: (id) => agents.get(id) });
const readFirstUi = initReadFirst({ $, esc, md: (t) => md(t), ago: (t) => ago(t), agents, openAgent: (id) => (showTab('agents'), select(id)), openChanges: (id) => (showTab('agents'), select(id), reviewUi.open(id)), projectOf: (a) => a.projectInfo?.name ?? null, api, toast: (m, ms) => toast(m, ms), understand: (id) => understandUi.open(id) });
const glanceUi = initGlance({ $, esc, ago: (t) => ago(t), agents, openAgent: (id) => (showTab('agents'), select(id)), readFirst: () => readFirstUi.open(), api });
initSetup({ api, esc, $ });
const updateUi = initUpdate({ api, esc, toast, $ });
const engineUi = initEngineUpdates({ api, esc, toast, $, restart: () => updateUi.restart() });
initMenu({ api, esc, toast, $ });
const computerUi = initComputer({ api, esc, toast, $ });
// For a company, in Settings: its model gateway, the MCP server and outgoing webhooks (company.js).
const companyUi = initCompany({ api, $, esc, toast: (m, ms) => toast(m, ms) });
const sideChat = initSideChat({ api, $, esc, md: (t) => md(t), toast: (m, ms) => toast(m, ms) });
// Each opening starts from nothing (a new MCP token is shown once); the close event comes a moment
// late, so it doesn't clear an opening that already began.
$('#settings-btn').addEventListener('click', () => (companyUi.forget(), companyUi.load()));
$('#settings-dialog').addEventListener('close', () => !$('#settings-dialog').open && companyUi.forget());
const supportUi = initSupport({ api, $, esc, toast });
$('#support-btn').onclick = () => supportUi.open();
initMachine({ api, esc, toast, $, Terminal, FitAddon });
const screenUi = initScreen({ api, esc, toast, $ });
let sidePane = null; // the split view's right pane (set up once the terminal is)
const codeUi = initCode({ api, esc, toast, $, agents, isOpen: () => term.kind === 'code' || Boolean(sidePane?.showing('code')) });
const playbooksUi = initPlaybooks({ api, esc, toast, $, select: (id) => (showTab('agents'), select(id)) });
$('#new-playbook').onclick = () => {
  const f = $('#new-form');
  $('#new-dialog').close();
  playbooksUi.open({ intent: f.intents.value.trim(), projects: f.project.value.trim() ? [f.project.value.trim()] : [], model: f.model.value.trim(), permissionMode: f.permissionMode.value });
};
$('#triggers-open').onclick = () => triggersUi.open();
let builtReports = []; // agents built with agentkit that report here (runs, approvals)
let repeatsState = { suggestions: [] }; // requests you keep making, offered as playbooks (src/repeats.js)
let skillDriftState = []; // skills out of date with the code, or with a newer version upstream (src/skills.js)
let rulesState = { allowed: [], suggestions: [] }; // approval rules learned from your answers (src/rules.js)
const builtUi = initBuilt({
  api, esc, toast, $,
  isOpen: () => sideTab === 'built',
  setCount: (n) => ($('#built-count').textContent = n),
  reports: () => builtReports,
  openSession: (id) => (showTab('agents'), select(id)),
  onPanel: () => agents.get(selectedId)?.builds && renderDetail(),
});
const landUi = initLand({ api, esc, toast, agents, $, scoreBadge, select: (id) => (showTab('agents'), select(id)), openReview: (id) => reviewUi.open(id), isOpen: () => sideTab === 'land' });

// Watch: running agents' sessions side by side.
const watchUi = initWatch({
  agents,
  $,
  esc,
  Terminal,
  openStream,
  statusOf: (a) => statusOf(a),
  pillText: (st) => pillText(st),
  projectKey: (a) => a.projectInfo?.key ?? 'other',
  projectLabel: (a) => a.projectInfo?.name ?? 'Other',
  openAgent: (id) => (showTab('agents'), select(id), term.open(id)),
});
// The ✕ at the top of a dialog does what its Close at the bottom does, or what Escape does when it has none showing.
document.addEventListener('click', (e) => {
  const x = e.target.closest('[data-dialog-x]');
  if (!x) return;
  const d = x.closest('dialog');
  const close = [...d.querySelectorAll('button')].find((b) => b !== x && b.textContent.trim() === 'Close' && b.offsetParent);
  if (close) return close.click();
  cancelDialog(d);
});

// Split screen: more groups beside the main panel, each with an agent's session (set up once the terminal is).
let groupsUi = null;
$('#watch-btn').onclick = () => (mapUi.isOpen() && mapUi.show(false), watchUi.show(!watchUi.isOpen()));

// Map: where each agent is in the code, and who is about to collide.
const mapUi = initCodeMap({ api, $, esc, agents, toast: (m, ms, a) => toast(m, ms, a), openAgent: (id) => (showTab('agents'), select(id)), openBugs: () => bugsUi.open({ show: 'open' }), openCode: (id, path, line) => (showTab('agents'), select(id), term.openCode(id, { path, line })) });
$('#map-btn').onclick = () => (watchUi.isOpen() && watchUi.show(false), mapUi.isOpen() || columns?.showPage(), mapUi.toggle('map'));
$('#arch-btn').onclick = () => (watchUi.isOpen() && watchUi.show(false), mapUi.isOpen() || columns?.showPage(), mapUi.toggle('arch'));

// The standup: each agent's news read aloud, stopping on the ones that need you.
const standupUi = initStandup({
  api,
  $,
  esc,
  agents,
  needsFor: (a) => needsFor(a),
  needCard: (it, o) => needCard(it, o),
  onNeed: (e) => onNeed(e),
  toast: (m, ms, a) => toast(m, ms, a),
  openAgent: (id) => (showTab('agents'), select(id)),
});
// Jira: every issue an agent works on, the ones waiting for your review first.
const issuesUi = initIssues({
  api,
  $,
  esc,
  ago,
  toast: (m, ms, a) => toast(m, ms, a),
  openAgent: (id) => (showTab('agents'), select(id)),
  openDoc: (id, kind) => (showTab('agents'), select(id), openDoc(id, kind)),
  openChanges: (id) => (showTab('agents'), select(id), reviewUi.open(id)),
});
$('#issues-btn').onclick = () => issuesUi.open();
// Actions: what's asked of you in Slack and meeting notes.
const actionsUi = initActions({
  api,
  $,
  esc,
  ago,
  toast: (m, ms, a) => toast(m, ms, a),
  openAgent: (id) => (showTab('agents'), select(id)),
  projects: () => projectsState.map((p) => ({ key: p.shortcut, name: p.name })),
});
$('#actions-btn').onclick = () => actionsUi.open();
// What you use (Settings): lists you turned off are hidden.
function applyFeatures(f) {
  if (!f) return;
  $('#issues-btn').hidden = !f.jira;
  $('#actions-btn').hidden = !f.slack && !f.gemini;
}
api('GET', '/features').then((r) => applyFeatures(r.features)).catch(() => {});
document.addEventListener('agentmgr:features', (e) => {
  applyFeatures(e.detail);
  actionsUi.load();
  todayUi.load();
});
// Today: what needs you, from every list, most pressing first.
const todayUi = initToday({
  api,
  $,
  esc,
  ago,
  toast: (m, ms, a) => toast(m, ms, a),
  openAgent: (id) => (showTab('agents'), select(id)),
  showInbox: () => showTab('inbox'),
  openActions: () => actionsUi.open(),
  openIssues: () => issuesUi.open(),
  openReviews: () => reviewsUi.open(),
  openBugs: (show = 'open') => bugsUi.open({ show }),
  openChanges: (id) => (showTab('agents'), select(id), reviewUi.open(id)),
  openEval: (id) => (showTab('agents'), select(id), openDoc(id, 'eval')),
  openPlan: (tab) => planUi.open(tab),
  openGrowth: () => selfReviewUi.openGaps(),
  openOps: () => opsUi.open(),
});
$('#today-btn').onclick = () => todayUi.open();
// Designs: every agent's design doc, the ones waiting for your review first.
const designsUi = initDesigns({
  api,
  $,
  esc,
  ago,
  toast: (m, ms, a) => toast(m, ms, a),
  openAgent: (id) => (showTab('agents'), select(id)),
  openDoc: (id) => (showTab('agents'), select(id), openDoc(id, 'designdoc')),
});
$('#designs-btn').onclick = () => designsUi.open();
// Reviews: other people's pull requests, reviewed by agents for you.
const reviewsUi = initReviews({ api, $, esc, ago, toast: (m, ms) => toast(m, ms), openAgent: (id) => (showTab('agents'), select(id)) });
$('#reviews-btn').onclick = () => reviewsUi.open();
// Bugs: background bug hunts and what they found.
const bugsUi = initBugHunt({ api, $, esc, ago, toast: (m, ms, a) => toast(m, ms, a), openAgent: (id) => (showTab('agents'), select(id)) });
$('#bugs-btn').onclick = () => bugsUi.open();
const prdUi = initPrdReview({ api, $, esc, ago, toast: (m, ms, a) => toast(m, ms, a), openAgent: (id) => (showTab('agents'), select(id)) });
$('#prd-btn').onclick = () => prdUi.open();
const docUi = initDocReview({ docShare, api, $, esc, ago, toast: (m, ms, a) => toast(m, ms, a) });
$('#docs-btn').onclick = () => docUi.open();
// Production readiness: each project against your organization's list.
const readinessUi = initReadiness({ api, $, esc, ago, toast: (m, ms, a) => toast(m, ms, a) });
$('#readiness-btn').onclick = () => readinessUi.open();
// Value: what the delivered work is worth, for you and for management.
const valueUi = initValue({ api, $, esc, toast: (m, ms) => toast(m, ms), openAgent: (id) => (showTab('agents'), select(id)) });
$('#value-btn').onclick = () => valueUi.open();
// Quality: what happened to the agents' pull requests after they merged.
const qualityUi = initQuality({ api, $, esc, toast: (m, ms) => toast(m, ms), ago: (t) => ago(t), openAgent: (id) => (showTab('agents'), select(id)) });
$('#quality-btn').onclick = () => qualityUi.open();
const opsUi = initOps({ api, $, esc, toast: (m, ms) => toast(m, ms), ago: (t) => ago(t) });
$('#ops-btn').onclick = () => opsUi.open();
// AI News: the frontier labs' latest releases, summarized.
const newsUi = initNews({ api, $, esc, ago, toast: (m, ms) => toast(m, ms), openAdapt: () => adaptUi.open() });
$('#news-btn').onclick = () => newsUi.open();
// Plan: project dates with their checklists and reminders, the decision log, the tech debt radar.
const planUi = initPlan({
  api,
  $,
  esc,
  ago,
  md: (text) => md(text),
  toast: (m, ms) => toast(m, ms),
  projects: () => projectsState.map((p) => ({ key: p.shortcut, name: p.name })),
  openTab: (what, id) => {
    if (what === 'agent') return showTab('agents'), select(id);
    if (what === 'bugs') return bugsUi.open({ show: 'open' });
    if (what === 'readiness') return readinessUi.open();
    showTab(what);
  },
});
$('#plan-btn').onclick = () => planUi.open();
// OS: this computer and its load right now.
const osUi = initSystem({ api, $, esc, toast: (m, ms) => toast(m, ms), openAgent: (id) => (showTab('agents'), select(id)), openPort: (id, port) => openPort(id, port) });
$('#os-btn').onclick = () => osUi.open();
// Board: every agent as a card in the column for where its work stands.
boardUi = initBoard({ api, $, esc, ago, toast: (m, ms) => toast(m, ms), agents: () => agents, openAgent: (id) => (showTab('agents'), select(id)), upsert: (a) => upsert(a) });
$('#board-btn').onclick = () => boardUi.open();
// Decide: recommendations on what waits for you, standing decisions, impact, trade-offs, looking back.
decideUi = initDecide({
  api,
  $,
  esc,
  ago,
  toast: (m, ms) => toast(m, ms),
  openAgent: (id, { plan } = {}) => (showTab('agents'), select(id), plan && openPlan(id)),
  openRace: (id) => openRace(id),
  openPlan: (tab) => planUi.open(tab),
  // The inbox cards and an open agent's cards show the recommendation as soon as it is written.
  onData: () => (renderInbox(), selectedId && renderDetail()),
});
$('#decide-btn').onclick = () => decideUi.open();
// Usage: each engine's plan limits, used and left (the chip by the connection light opens it).
const usageUi = initUsage({ api, $, esc, ago, toast: (m, ms) => toast(m, ms) });
const backgroundUi = initBackground({ api, $, esc, ago });
const holdUi = initHold({ api, $, ago: (t) => ago(t), toast: (m, ms) => toast(m, ms) });
initDictate({ toast: (m, ms) => toast(m, ms) });
const readyUi = initReady({ api, esc, ago: (t) => ago(t), toast: (m, ms) => toast(m, ms) });
$('#usage-btn').onclick = () => usageUi.open();
const skillsUi = initSkills({
  api, $, esc, ago, md: (t) => md(t), toast: (m, ms) => toast(m, ms), openAgent: (id) => select(id),
  // Agents a skill drafted from photos can be given to: not the assistant, not one in a container.
  agentsList: () => [...agents.values()].filter((a) => a.kind !== 'assistant' && a.isolation !== 'container' && a.status !== 'done').sort((x, y) => String(x.name).localeCompare(String(y.name))),
  // New agents, with the drafted skill filled in under Skills and MCP servers.
  newAgent: (folder, description) => {
    openNewDialog('now');
    const f = $('#new-form');
    f.skills.value = [f.skills.value.trim(), folder].filter(Boolean).join('\n');
    f.skills.closest('details').open = true;
    if (!f.intents.value.trim() && description) f.intents.placeholder = `A task for the skill: ${description}`;
  },
});
$('#skills-btn').onclick = () => skillsUi.open();
// MCP: the MCP servers and tools Claude Code has in a folder, and running one.
const mcpUi = initMcp({ api, $, esc, ago, md: (t) => md(t), toast: (m, ms) => toast(m, ms), agents: () => [...agents.values()] });
const attachUi = initExtras({ api, esc, toast: (m, ms) => toast(m, ms), $, getAgent: (id) => agents.get(id), upsert: (a) => upsert(a) });
$('#mcp-btn').onclick = () => mcpUi.open(selectedId && agents.get(selectedId)?.workdir ? selectedId : null);
// Keyboard shortcuts (keys.js): the same actions as the buttons.
const keysUi = initKeys({ $, esc, run: (act) => shortcut(act) });
// Files on this computer: send one from this device, fetch one to it (files.js).
initFiles({ api, esc, toast, ago, $ });
// Go to (Ctrl+K): the agents that wait for you first.
// Search agents: words in every agent's work (search.js); a hit in a running agent's conversation opens its terminal and finds it there.
const pushUi = initPush({ api, esc, toast: (m, ms) => toast(m, ms), ago, $, onOpen: (id, view) => (showTab('agents'), select(id), view === 'term' && agents.get(id)?.runtime?.running && term.open(id)) });
$('#push-btn').onclick = () => pushUi.open();
const searchUi = initSearch({ api, $, esc, toast: (m, ms) => toast(m, ms), openAgent: (id) => (showTab('agents'), select(id)), findInTerminal: (id, q) => agents.get(id)?.runtime?.running && (term.open(id), findInTerminal(id, q)) });
$('#search-btn').onclick = () => searchUi.open();
initPalette({
  $,
  esc,
  searchAll: (q) => searchUi.open(q),
  select: (id) => (showTab('agents'), select(id)),
  agents: () =>
    [...agents.values()]
      .map((a) => ({ id: a.id, label: a.name, state: statusOf(a), hint: [statusOf(a), a.projectInfo?.name, a.intent?.replace(/\s+/g, ' ').slice(0, 120)].filter(Boolean).join(' · ') }))
      .sort((a, b) => (b.state === 'attention') - (a.state === 'attention')),
});
$('#keys-btn').onclick = () => keysUi.help();

/** The agents in the list as shown (collapsed projects left out), top to bottom. */
const listedIds = () => [...document.querySelectorAll('#agent-list li.agent[data-id]')].filter((li) => li.offsetParent).map((li) => li.dataset.id);

/** The next or previous agent in the list; from a terminal (Ctrl+Shift), its terminal. */
function stepAgent(dir, { withTerm = false } = {}) {
  if (sideTab !== 'agents') showTab('agents');
  const ids = listedIds();
  if (!ids.length) return;
  const i = ids.indexOf(selectedId);
  const id = ids[i < 0 ? (dir > 0 ? 0 : ids.length - 1) : (i + dir + ids.length) % ids.length];
  select(id);
  document.querySelector(`#agent-list li[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  if (withTerm && (agents.get(id)?.runtime.running || convoUi.on())) term.open(id);
  else document.activeElement?.blur();
}

/** Press one of the selected agent's buttons (false when it has none, or it's off). */
function detailAct(name) {
  const b = selectedId && document.querySelector(`#detail [data-act="${name}"]`);
  if (!b || b.disabled) return false;
  b.click();
}

function shortcut(act) {
  if (act === 'next' || act === 'prev') return stepAgent(act === 'next' ? 1 : -1);
  if (act === 'next-term' || act === 'prev-term') return stepAgent(act === 'next-term' ? 1 : -1, { withTerm: true });
  if (act === 'leave') return document.activeElement?.blur();
  if (['terminal', 'changes', 'start', 'stop', 'edit'].includes(act)) return detailAct(act);
  if (act === 'new') return $('#new-btn').click();
  if (act === 'ask') return $('#ask-btn').click();
  if (act === 'filter') {
    $('#filter').focus();
    return $('#filter').select();
  }
  if (act === 'watch') return $('#watch-btn') ? $('#watch-btn').click() : false;
  if (act === 'standup') return standupUi.open();
  if (act === 'map') return $('#map-btn').click();
  if (act === 'architecture') return $('#arch-btn').click();
  if (act === 'issues') return $('#issues-btn').hidden ? false : issuesUi.open();
  if (act === 'actions') return $('#actions-btn').hidden ? false : actionsUi.open();
  if (act === 'assistant') return $('#assistant-btn').click();
  if (act === 'settings') return $('#settings-btn').click();
  if (act === 'results') return $('#spend-btn').click();
  if (act === 'designs') return designsUi.open();
  if (act === 'reviews') return reviewsUi.open();
  if (act === 'bugs') return bugsUi.open();
  if (act === 'value') return valueUi.open();
  if (act === 'quality') return qualityUi.open();
  if (act === 'news') return newsUi.open();
  if (act === 'plan') return planUi.open();
  if (act === 'os') return osUi.open();
  if (act === 'board') return boardUi.open();
  if (act === 'decide') return decideUi.open();
  if (act === 'usage') return usageUi.open();
  if (act === 'skills') return skillsUi.open();
  if (act === 'today') return todayUi.open();
  if (act === 'screen') return $('#screen-btn').click();
  if (act === 'machine') return $('#machine-btn').click();
  if (act.startsWith('tab:')) return showTab(act.slice(4));
  return false;
}

function statusOf(a) {
  if (a.runtime.planning) return a.runtime.attention ? 'attention' : 'planning';
  if (a.status === 'running') {
    if (a.runtime.attention) return 'attention';
    return a.runtime.busy ? 'working' : 'waiting';
  }
  return a.status;
}

/** 1234 -> "1.2k", 3456789 -> "3.5M" */
function fmtTokens(n) {
  if (!n) return '0';
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)}M`;
}

const ioOf = (u) => (u ? (u.io ?? u.input + u.output) : 0);

// One formatter for all: n.toLocaleString() builds a new one per call, slow on every card of every redraw.
const num = new Intl.NumberFormat().format;

function usageTitle(u) {
  return `I/O ${num(ioOf(u))} (input ${num(u.input)} + output ${num(u.output)}) · cache write ${num(u.cacheCreation)} · cache read ${num(u.cacheRead)} · total incl. cache ${num(u.total)} · ${u.requests} API requests`;
}

const tokensOpen = new Set(); // agents whose token breakdown is expanded

// ------------------------------------------------------------------ brief

// Agent-written Markdown: render, then sanitize (this page also drives terminals).
const md = (text) => DOMPurify.sanitize(marked.parse(text || '', { gfm: true, breaks: false }));

const CHECK_ICON = { passed: '✓', failed: '✗', running: '◔', pending: '○' };

function checksSummary(b) {
  if (!b?.summary?.total) return '';
  const { passed, failed, running, pending } = b.summary;
  return [passed && `${passed} passed`, failed && `${failed} failed`, running && `${running} running`, pending && `${pending} pending`]
    .filter(Boolean)
    .join(' · ');
}

const diagrams = new Map(); // mermaid source -> rendered SVG (or an error)
/** Whether the page is dark: the menu's choice, else this device's setting. */
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
};
// SVG text labels rather than HTML ones: a diagram then exports to PNG (the browser won't turn
// HTML-in-SVG into an image).
// suppressErrorRendering: a diagram that fails shows our message, not Mermaid's error picture.
const mermaidConfig = () => ({ startOnLoad: false, suppressErrorRendering: true, securityLevel: 'strict', theme: isDark() ? 'dark' : 'default', htmlLabels: false, flowchart: { htmlLabels: false } });
// Diagrams are drawn in the theme's colors: redraw them when it changes.
window.addEventListener('agentmgr-theme', () => {
  diagrams.clear();
  mermaidLib?.initialize(mermaidConfig());
  for (const el of document.querySelectorAll('[data-mermaid][data-filled]')) delete el.dataset.filled;
  renderDiagrams(document);
});
const expanded = new Set(); // "<agent id>:<section>" the user opened with Show more

/** Long sections are clamped; Show more toggles them. */
const clamp = (a, key, html) =>
  `<div class="clamp ${expanded.has(`${a.id}:${key}`) ? 'open' : ''}" data-clamp="${a.id}:${key}"><div class="md">${html}</div>` +
  `<button class="link more" data-more="${a.id}:${key}"></button></div>`;

function markOverflow(root) {
  for (const el of root.querySelectorAll('.clamp')) {
    const inner = el.querySelector('.md');
    el.classList.toggle('overflowing', el.classList.contains('open') || inner.scrollHeight > inner.clientHeight + 4);
    el.querySelector('.more').textContent = el.classList.contains('open') ? 'Show less' : 'Show more';
  }
}
let mermaidLib = null;

async function renderDiagrams(root) {
  const slots = [...root.querySelectorAll('[data-mermaid]')];
  if (!slots.length) return;
  for (const slot of slots) {
    const src = slot.dataset.mermaid;
    if (!diagrams.has(src)) {
      try {
        if (!mermaidLib) {
          mermaidLib = (await import('/vendor/mermaid/mermaid.esm.min.mjs')).default;
          mermaidLib.initialize(mermaidConfig());
        }
        const { svg } = await drawDiagram(mermaidLib, `mmd-${diagrams.size}-${Date.now()}`, src);
        diagrams.set(src, { svg });
      } catch (err) {
        diagrams.set(src, { error: String(err?.message || err).split('\n')[0] });
      }
    }
    const out = diagrams.get(src);
    // The detail pane may have re-rendered while we were drawing; fill whichever slot is current.
    for (const el of document.querySelectorAll('[data-mermaid]')) {
      if (el.dataset.mermaid !== src || el.dataset.filled) continue;
      el.dataset.filled = '1';
      if (out.svg) {
        el.innerHTML = out.svg;
        addTools(el);
      }
      else el.innerHTML = `<div class="hint">Diagram could not be drawn (${esc(out.error)}). Source:</div><pre>${esc(src)}</pre>`;
    }
  }
}

function explainBox(a) {
  const ex = a.explanation;
  const label = ex?.pending ? 'Explaining…' : ex?.markdown ? 'Explain again' : 'Explain';
  const button = `<button class="small ${ex?.markdown ? '' : 'primary'}" data-act="explain" ${ex?.pending ? 'disabled' : ''}
    title="What this agent is doing: the ask, where it stands, planned work, solution, conclusions and what it needs from you. Built from its live session by a separate one-off Claude call (does not interrupt the agent)">${label}</button>`;
  if (!ex?.markdown && !ex?.error) return { button, box: '' };
  const stale = ex.markdown && a.brief?.updatedAt && ex.briefUpdatedAt !== a.brief.updatedAt;
  const box = `<div class="explain">
      ${ex.error ? `<p class="error">Couldn't explain: ${esc(ex.error)}</p>` : ''}
      ${ex.markdown
        ? `${stale ? '<p class="hint">The brief has changed since this explanation; use <b>Explain again</b> to refresh it.</p>' : ''}
           ${clamp(a, 'explain', md(ex.markdown))}
           <p class="hint explain-foot">Explained ${ago(ex.at)}. ${listenHtml(`explain:${a.id}`, { title: 'Read the explanation aloud' })}</p>`
        : ''}
    </div>`;
  return { button, box };
}

/** Think (lenses.js): its work reviewed with ways of thinking, aside; Send to the agent has it weigh them itself. */
const LENS_SHORT = { critical: 'Critical', systems: 'Systems', strategic: 'Differently' };
const thinkTicks = new Map(); // agent id -> the lenses you ticked, kept across redraws
document.addEventListener('change', (e) => {
  if (!e.target.matches?.('input[data-think-lens]')) return;
  const box = e.target.closest('.thinking');
  const id = selectedId;
  if (box && id) thinkTicks.set(id, [...box.querySelectorAll('input[data-think-lens]:checked')].map((i) => i.dataset.thinkLens));
});
function thinkBox(a) {
  const t = a.thinking;
  const label = t?.pending ? 'Thinking it through…' : t?.markdown ? 'Think again' : 'Think';
  const button = `<button class="small" data-act="think" ${t?.pending ? 'disabled' : ''}
    title="Its work so far through critical thinking, systems thinking and thinking differently, with what to do differently. A separate one-off call: the agent is not interrupted until you send it">${label}</button>`;
  const started = a.lenses?.length ? `<span class="hint">started with ${a.lenses.map((k) => LENS_SHORT[k] ?? k).join(', ')}</span>` : '';
  if (!t?.markdown && !t?.error) return { button, box: '' };
  const on = new Set(thinkTicks.get(a.id) ?? (t.lenses?.length ? t.lenses : Object.keys(LENS_SHORT)));
  const stale = t.markdown && a.brief?.updatedAt && t.briefUpdatedAt !== a.brief.updatedAt;
  const box = `<div class="explain thinking">
      <div class="snippet-row lens-row"><span>Lenses</span>${Object.entries(LENS_SHORT)
        .map(([k, l]) => `<label class="check snippet-chip"><input type="checkbox" data-think-lens="${k}" ${on.has(k) ? 'checked' : ''} /> ${l}</label>`)
        .join('')}${started}</div>
      ${t.error ? `<p class="error">Couldn't think it through: ${esc(t.error)}</p>` : ''}
      ${t.markdown
        ? `${stale ? '<p class="hint">The brief has changed since; <b>Think again</b> for the latest.</p>' : ''}
           ${clamp(a, 'think', md(t.markdown))}
           <p class="hint explain-foot">Thought through ${ago(t.at)}.${t.sentAt ? ` Sent to the agent ${ago(t.sentAt)}.` : ''}
             <button class="small primary" data-act="think-send" title="Ask the agent to weigh these lenses and the suggestions above in its session: it checks each against the code, makes those that hold, and asks you before changing direction">Send to the agent</button></p>`
        : ''}
    </div>`;
  return { button, box };
}

/** Review rounds before a pull request (prereview.js): where they stand, each round, and what was found. */
const ROUNDS_HOLD = new Set(['blocker', 'major']);
function roundsBox(a) {
  const r = a.preReview;
  if (noRepo(a) || !r) return '';
  const open = (r.findings ?? []).filter((f) => f.status === 'open');
  const hold = open.filter((f) => ROUNDS_HOLD.has(f.severity));
  const state = {
    reviewing: `<span class="verdict partial">Round ${r.round} of ${r.max}</span> Critics are reading the changes…`,
    fixing: `<span class="verdict partial">Round ${r.round} of ${r.max}</span> The agent is fixing ${hold.length} ${hold.length === 1 ? 'finding' : 'findings'}; the critics look again when it says done.`,
    approved: `<span class="verdict complete">✓ Approved in round ${r.round}</span> ${r.pr ? `<a href="${esc(r.pr)}" target="_blank" rel="noopener">Pull request opened</a>` : r.prError ? `The pull request was not opened: ${esc(r.prError)}` : ''}`,
    stalled: `<span class="verdict not_done">✗ Not approved after ${r.round} ${r.round === 1 ? 'round' : 'rounds'}</span> ${hold.length} still open.`,
    opened: `<span class="verdict partial">Not approved after ${r.round} rounds</span> ${r.pr ? `<a href="${esc(r.pr)}" target="_blank" rel="noopener">Opened anyway</a>` : 'Opened anyway.'}`,
    stopped: '<span class="verdict">Review rounds stopped</span>',
    error: `<span class="verdict not_done">The review failed</span> ${esc(r.error ?? '')}`,
  }[r.status] ?? esc(r.status);
  const finding = (f) => `<li class="${f.status === 'open' ? (ROUNDS_HOLD.has(f.severity) ? 'failed' : 'pending') : 'passed'}" title="${esc([f.why, f.fix && `Fix: ${f.fix}`, f.by?.length && `Raised by ${f.by.join(', ')}`].filter(Boolean).join('\n'))}">
    <span class="icon">${f.status === 'open' ? (ROUNDS_HOLD.has(f.severity) ? '✗' : '○') : '✓'}</span><span><b>${esc(f.severity)}</b>${f.file ? ` <code>${esc(f.file)}</code>` : ''} ${esc(f.title)}</span></li>`;
  const rounds = (r.rounds ?? []).map((rd) => `Round ${rd.n}: ${rd.critics.map((c) => `${esc(c.by)} ${c.error ? 'failed' : c.verdict === 'approve' ? 'approves' : 'asks for changes'}`).join(', ')}`).join(' · ');
  const actions = [
    ['stalled', 'error'].includes(r.status) ? '<button class="small primary" data-act="rounds-again" title="One more round: what is open goes to the agent first">Another round</button>' : '',
    r.status === 'stalled' || (r.status === 'approved' && !r.pr) ? `<button class="small" data-act="rounds-open" title="Commit, push and open the pull request${r.status === 'stalled' ? ', with what is still open in its description' : ''}">Open the pull request${r.status === 'stalled' ? ' anyway' : ''}</button>` : '',
    ['reviewing', 'fixing'].includes(r.status) ? '<button class="small ghost" data-act="rounds-stop" title="No more rounds for this work">Stop</button>' : '<button class="small ghost" data-act="rounds-start" title="Review the changes again, from round one">Review again</button>',
  ].join('');
  return `<div class="explain rounds"><p>${state}</p>
    ${scopeWarning(r.scope)}
    ${r.findings?.length ? `<ul class="checks">${r.findings.map(finding).join('')}</ul>` : ''}
    ${rounds ? `<p class="hint">Reviewed before a pull request. ${rounds}.</p>` : '<p class="hint">Reviewed before a pull request, by other models.</p>'}
    <div class="need-actions">${actions}</div></div>`;
}

/** More than one use case in one change (prereview.js scopeOf): a warning, with how to split it. */
function scopeWarning(scope) {
  const u = scope?.usecases ?? [];
  if (u.length < 2) return '';
  return `<div class="scope-warn" role="note"><p><b>⚠ ${u.length} use cases in one change.</b> Each could be reviewed, shipped and reverted on its own:</p>
    <ul>${u.map((x) => `<li>${esc(x.title)}${x.files.length ? ` <span class="hint">${x.files.slice(0, 3).map((f) => `<code>${esc(f)}</code>`).join(' ')}${x.files.length > 3 ? ` +${x.files.length - 3}` : ''}</span>` : ''}</li>`).join('')}</ul>
    <p class="hint">Suggestion: a pull request per use case. <b>Split into a stack…</b> in Review changes splits it by these.${scope.by?.length ? ` Found by ${esc(scope.by.join(', '))}.` : ''}</p>
    <div class="need-actions"><button class="small" data-act="changes" title="Review changes, where Split into a stack… splits it by these use cases">Split it…</button></div></div>`;
}

const REVIEW_VERDICT = { complete: '✓ Complete', partial: '≈ Partly done', not_done: '✗ Not done' };
/** The AI judge's review of the work against the intent and brief: button, and the last result once handled. */
function reviewBox(a) {
  if (noRepo(a)) return { button: '', box: '' };
  const r = a.aiReview;
  const button = `<button class="small" data-act="review" ${r?.pending ? 'disabled' : ''}
    title="Check the work against the intent and brief: what is met, missing or risky. A separate one-off model call; runs by itself when the agent says it is done">${r?.pending ? 'Reviewing…' : 'Review with AI'}</button>${
    a.preReview || !a.workdir ? '' : '<button class="small" data-act="rounds-start" title="Before a pull request: critics on other models read the changes, the agent fixes what they find, and they look again until they approve. Runs by itself when the agent says it is done, if review rounds are on">Review rounds</button>'
  }${
    r?.verdict || a.prs?.some((p) => p.source !== 'mentioned' && p.state)
      ? listenHtml(`prvoice:${a.id}`, { title: 'Explain the review aloud: the PR, its checks, the AI review, the riskiest changes and what is left', label: 'Explain review' })
      : ''
  }`;
  // An unhandled review shows as a card above the brief; a handled one stays here, compact.
  if (!r?.verdict || !r.seen) return { button, box: '' };
  return {
    button,
    box: `<div class="explain ai-review"><p><span class="verdict ${esc(r.verdict)}">${REVIEW_VERDICT[r.verdict] ?? esc(r.verdict)}</span> ${esc(r.summary)}</p>
      ${r.missing.length ? `<p class="hint">Missing: ${r.missing.map(esc).join('; ')}</p>` : ''}
      <p class="hint">AI review by ${esc(r.by)} ${ago(r.at)}${r.outcome === 'finish' ? '; sent back to finish' : r.outcome === 'accept' ? '; you accepted it' : ''}.</p></div>`,
  };
}

const INSIGHT_ICONS = { why: '🎯', what: '📦', how: '🛠', now: '📍' };
// The decision side of Insights (valuelens.js): worth now against later, the kind of idea, the ways ranked.
const INSIGHT_WIDE = { value: ['⚖️', 'Value: now and later'], kind: ['💡', 'Kind of idea'], paths: ['🧭', 'Paths, preferred first'] };

// ------------------------------------------------------------------ stakeholder documents

const DOCS = { analysis: 'Analysis', design: 'Design', flow: 'Flow', proposal: 'Proposal', humanai: 'Human vs AI', estimate: 'Estimate', documentation: 'Documentation', diagrams: 'Diagrams', scorecard: 'Scorecard', update: 'Update', claims: 'Claims', fluency: '4D review' };
// What a document is before it's written, where "Write a … document for stakeholders" doesn't say it.
const DOC_HINTS = {
  fluency: 'How you handled this job, scored on the AI Fluency framework (Delegation, Description, Discernment, Diligence) with what showed each, and your request rewritten as it could have been, with how the run could have gone',
  claims: 'Check what the brief and the documents written about this work say against the work itself: each statement of fact traced to a source by another model, and the app checking the quotes, files, links and numbers are really there',
  update: 'What to tell the people who asked: a short Slack message and a short email for you to send, and the details they point to. Written by itself when the agent finishes or opens a pull request',
  estimate: 'For planning: how long a person would take to do this work by hand, split into tasks with optimistic, likely and pessimistic hours, a suggested split into tickets, the roles needed and the risks',
  documentation: 'The documentation for this change: what is new, how to use it, configuration, upgrade notes, which docs to add or update, and an OpenAPI spec of any API changes',
};
/** The OpenAPI spec in a Documentation document (its ```yaml block), if the change has API changes. */
const openApiOf = (markdown) => (markdown ?? '').match(/```ya?ml\s*\n((?:#.*\n|\s*\n)*openapi:[\s\S]*?)```/)?.[1] ?? null;
// Optional extras that "Write all" leaves out.
const DOC_EXTRAS = new Set(['diagrams', 'scorecard', 'update', 'claims', 'fluency']);
const DOC_TITLES = { ...DOCS, estimate: 'Human time estimate', eval: 'Eval', plan: 'Plan', intent: 'Intent', spec: 'Spec', designdoc: 'Design doc', benchmark: 'Benchmark' };
// The agent's intent, spec and plan files (read from the daemon when opened; kept here by agent and kind).
const SPEC_KINDS = { intent: 'Intent', spec: 'Spec', plan: 'Plan', designdoc: 'Design doc', benchmark: 'Benchmark' };
// What each optional file is, for its button before it's written.
const SPEC_PENDING = {
  designdoc: 'The agent writes it once its plan is settled, publishes it as an Artifact (the link is in its brief) and updates it when done',
  benchmark: 'The agent times the code it changed, before and after, once the change works',
};
const specCache = new Map(); // "<agent>:<kind>" -> { markdown, at }
const isSpecKind = (a, kind) => Boolean(SPEC_KINDS[kind]) && !(kind === 'plan' && a?.planReview);
async function loadSpec(agentId, kind) {
  const r = await api('GET', `/agents/${agentId}/specs/${kind}`).catch(() => null);
  specCache.set(`${agentId}:${kind}`, { markdown: r?.markdown ?? null, at: r?.updatedAt ?? null, loaded: true });
}
/** What the document dialog shows: a stakeholder document, or the agent's plan under review. */
const docOf = (a, kind) =>
  kind === 'eval' ? (a?.eval?.markdown ? { markdown: a.eval.markdown, at: a.eval.at } : null) : isSpecKind(a, kind) ? specCache.get(`${a?.id}:${kind}`) : kind === 'plan' ? a?.planReview && { markdown: a.planReview.markdown, at: a.planReview.updatedAt } : a?.docs?.[kind];

const VERDICT = { agree: '✓ Agrees', partly: '≈ Partly agrees', disagree: '✗ Disagrees', keep: '✓ Keep', ai: '🤖 AI could answer', reword: '✎ Reword' };
const CONFIDENCE = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

/** Human vs AI: your questions with answer boxes, the AI's answers, and the second model's checks. */
function humanAiHtml(d) {
  const c = d.critique?.data;
  const second = (v) =>
    v ? `<p class="second ${esc(v.verdict)}"><span class="verdict">${VERDICT[v.verdict] ?? esc(v.verdict)}</span> <span class="hint">${esc(d.critique.label)}:</span> ${esc(v.note)}</p>` : '';
  const evidence = (e) => (Array.isArray(e) ? e.join('; ') : e ?? '');
  const human = (d.data.human ?? [])
    .map(
      (q, i) => `<section class="ha-card human">
      <h4>${i + 1}. ${esc(q.question)}</h4>
      ${q.why_human ? `<p><b>Why you:</b> ${esc(q.why_human)}</p>` : ''}
      ${q.stakes ? `<p><b>Stakes:</b> ${esc(q.stakes)}</p>` : ''}
      ${q.options?.length ? `<p class="ha-options">${q.options.map((o) => `<button type="button" class="small" data-ha-pick="${i}" data-text="${esc(o)}">${esc(o)}</button>`).join(' ')}</p>` : ''}
      ${q.lean ? `<p class="hint">The work so far suggests: ${esc(q.lean)}</p>` : ''}
      ${second(c?.human?.[i])}
      <textarea data-ha="${i}" rows="2" placeholder="Your answer…">${esc(d.answers?.[i] ?? '')}</textarea>
    </section>`,
    )
    .join('');
  const ai = (d.data.ai ?? [])
    .map(
      (q, i) => `<section class="ha-card ai">
      <h4>${i + 1}. ${esc(q.question)} <span class="tag conf-${esc(q.confidence)}">${CONFIDENCE[q.confidence] ?? esc(q.confidence)}</span></h4>
      <div class="md">${md(q.answer ?? '')}</div>
      ${q.evidence ? `<p class="hint"><b>Evidence:</b> ${esc(evidence(q.evidence))}</p>` : ''}
      ${q.check ? `<p class="hint"><b>How to check:</b> ${esc(q.check)}</p>` : ''}
      ${second(c?.ai?.[i])}
    </section>`,
    )
    .join('');
  const missing = c?.missing?.length
    ? `<ul>${c.missing.map((m) => `<li><b>${m.for === 'human' ? 'For you' : 'For AI'}:</b> ${esc(m.question)} <span class="hint">${esc(m.why)}</span></li>`).join('')}</ul>`
    : '';
  const review = c
    ? `<section class="ha-second"><h3>Second opinion · ${esc(d.critique.label)}</h3><p>${esc(c.summary ?? '')}</p>${missing ? `<p class="hint">Questions both lists missed:</p>${missing}` : ''}</section>`
    : d.critique?.error
      ? `<p class="error">Second opinion not available (${esc(d.critique.label)}): ${esc(d.critique.error)}</p>`
      : '';
  return `<h1>Human vs AI: ${esc(d.data.title ?? '')}</h1>
    <h2>🧑 For you to decide</h2><p class="hint">Judgment calls the agent shouldn't make for you. Answer what you can and send them to the agent.</p>${human}
    <h2>🤖 Answered by AI</h2><p class="hint">Reasoning and evaluation from the agent's session and changes, each checked by a second model.</p>${ai}
    ${review}`;
}

/** Markdown with ```mermaid blocks drawn as diagrams (everything else sanitized). */
function docHtml(markdown) {
  const blocks = [];
  const text = (markdown ?? '').replace(/```mermaid\s*\n([\s\S]*?)```/g, (_, src) => {
    blocks.push(src.trim());
    return `\n\nMERMAIDBLOCK${blocks.length - 1}\n\n`;
  });
  return md(text).replace(/<p>MERMAIDBLOCK(\d+)<\/p>/g, (_, i) => `<div class="diagram" data-mermaid="${esc(blocks[Number(i)])}"></div>`);
}

function docButtons(a) {
  const missing = Object.keys(DOCS).filter((k) => !DOC_EXTRAS.has(k) && !a.docs?.[k]?.markdown && !a.docs?.[k]?.pending);
  const all = missing.length
    ? `<button class="small ghost" data-doc-all title="Write ${missing.map((k) => DOCS[k]).join(', ')} in the background; you'll be told when each is ready">Write all in background</button>`
    : '';
  return `<span class="doc-buttons" title="Documents to share with stakeholders">${all}${Object.entries(DOCS)
    .map(([k, label]) => {
      const d = a.docs?.[k];
      const stale = d?.markdown && a.brief?.updatedAt && d.briefUpdatedAt !== a.brief.updatedAt;
      return `<button class="small doc-btn ${d?.markdown ? 'has' : ''}" data-doc="${k}" ${d?.pending ? 'disabled' : ''}
        title="${k === 'fluency' && d?.data ? `Open the 4D review: ${fluencyLine(d.data)}` : k === 'claims' && d?.data ? `Open the claims check: ${claimsLine(d.data)}` : k === 'scorecard' ? (d?.markdown ? `Open the review scorecard: ${d.data?.overall ?? '—'}/100` : 'Score the changes for review: intent, spec, scope, plan, tests and safety, with an overall readiness and where to look') : k === 'diagrams' ? (d?.markdown ? `Open the diagrams${stale ? ' (the brief changed since)' : ''}` : 'Draw the problem and its solution for a quick grasp: architecture, design, data flow (animated) and the key interaction, diagrams only. Built from the documents already written and the agent\'s work') : d?.markdown ? `Open the ${label.toLowerCase()} document${stale ? ' (the brief changed since)' : ''}` : DOC_HINTS[k] ?? `Write a ${label.toLowerCase()} document for stakeholders`}">${d?.pending ? `${label}…` : label}${d?.markdown ? (k === 'claims' && d.data?.verdict !== 'backed' ? ' !' : stale ? ' •' : ' ✓') : ''}</button>`;
    })
    .join('')}</span>${specButtons(a)}${driveButton(a)}`;
}

/** Publish to Google Drive: all the agent's documents, one Google Doc each, in one folder (again: replaced). */
function driveButton(a) {
  if (!a.specDocs) return '';
  const d = a.drive ?? {};
  const n = Object.keys(d.files ?? {}).length;
  const tip = 'Put all of this agent\'s documents (brief, intent, spec, plan, design doc and any documents written) in a Google Drive folder, one Google Doc each, through the Google Drive connector of your Claude account. Publishing again replaces them with the latest (the earlier ones go to the trash)';
  return `<span class="doc-buttons drive-buttons">${d.folderUrl ? `<a class="small doc-btn has" href="${esc(d.folderUrl)}" target="_blank" rel="noopener" title="${n} document${n === 1 ? '' : 's'} published ${ago(d.at)}">Google Drive ↗</a>` : ''}<button class="small doc-btn" data-act="drive" ${d.pending ? 'disabled' : ''} title="${esc(tip)}">${d.pending ? 'Publishing…' : d.folderUrl ? 'Publish again' : 'Publish to Google Drive'}</button>${d.error && !d.pending ? `<span class="hint error" title="${esc(d.error)}">Publish: ${esc(d.error.slice(0, 80))}</span>` : ''}</span>`;
}

/** Intent · Spec · Plan: the files kept for reviewers (and put in the pull request's description). */
function specButtons(a) {
  if (!a.specDocs) return '';
  return `<span class="doc-buttons spec-buttons" title="For reviewers, people and agents: what was asked, what done means, and the plan. Push & open PR puts them in the description">${Object.entries(SPEC_KINDS)
    .filter(([k]) => (k === 'designdoc' ? a.designDoc : k === 'benchmark' ? a.benchmarks : true) || a.specDocs[k])
    .map(([k, label]) => {
      const at = a.specDocs[k] ?? (k === 'plan' ? a.planReview?.updatedAt : null);
      return `<button class="small doc-btn ${at ? 'has' : ''}" data-doc="${k}" title="${at ? `Open ${label} (updated ${ago(at)})` : k === 'intent' ? 'Written when the agent is created' : SPEC_PENDING[k] ?? `The agent writes it ${k === 'spec' ? 'before changing code' : 'and keeps it current'}`}">${label}${at ? ' ✓' : ''}</button>`;
    })
    .join('')}${demoButton(a)}</span>`;
}

/** The sample demo page: opens in its own tab, sandboxed. */
function demoButton(a) {
  if (!a.demoPage && !a.specDocs.demo) return '';
  const at = a.specDocs.demo;
  return at
    ? `<a class="small doc-btn has" href="/api/agents/${a.id}/demo" target="_blank" rel="noopener" title="Open the demo page (updated ${ago(at)}); the published copy is linked in the brief">Demo page ↗</a>`
    : '<button class="small doc-btn" disabled title="The agent makes it once the change works and publishes it as an Artifact">Demo page</button>';
}

/** "1 contradicted, 2 not backed, 5 backed" for a tooltip. */
const claimsLine = (c) => [c.counts.contradicted && `${c.counts.contradicted} contradicted`, (c.counts.not_backed || c.missing) && `${c.counts.not_backed + c.missing} not backed`, `${c.counts.backed} backed`].filter(Boolean).join(', ');

let docView = null; // { agentId, kind }

function renderDocDialog() {
  if (!docView) return;
  const a = agents.get(docView.agentId);
  const d = docOf(a, docView.kind);
  const label = DOC_TITLES[docView.kind];
  // The plan under review (approve / send back); otherwise a plain file to read.
  const plan = docView.kind === 'plan' && Boolean(a?.planReview);
  const specKind = isSpecKind(a, docView.kind);
  $('#doc-title').textContent = `${label} · ${a?.name ?? ''}`;
  const body = $('#doc-body');
  if (docView.kind === 'eval') return renderEval(a, body, d);
  body.classList.toggle('diagrams-view', docView.kind === 'diagrams');
  if (d?.pending) {
    body.innerHTML = `<p class="hint">${docView.kind === 'humanai' ? 'Splitting the open questions and answering the AI ones, then asking a second model to check…' : docView.kind === 'diagrams' ? "Drawing the diagrams from the documents and the agent's work so far…" : docView.kind === 'claims' ? 'Checking each statement of the brief and the documents against the work, with another model… a minute or two.' : docView.kind === 'fluency' ? 'Scoring how the job went on the four Ds and rewriting the request… about a minute.' : `Writing the ${label.toLowerCase()} document from the agent's work so far…`}</p>`;
    body.dataset.rendered = '';
  } else if (d?.error) body.innerHTML = `<p class="error">Couldn't ${docView.kind === 'claims' ? 'check' : 'write'} it: ${esc(d.error)}</p>`;
  else if (plan && !d?.markdown) body.innerHTML = '<p class="hint">The agent is investigating and hasn\'t written its plan yet. You\'ll see it here (and in the inbox) when it has.</p>';
  else if (specKind && !d?.loaded) body.innerHTML = '<p class="hint">Loading…</p>';
  else if (specKind && !d?.markdown) body.innerHTML = `<p class="hint">${docView.kind === 'intent' ? 'No intent file for this agent (agents created before 1.9 have none).' : `The agent hasn't written its ${label.toLowerCase()} yet. It writes ${docView.kind === 'spec' ? 'the spec before changing code' : docView.kind === 'designdoc' ? 'the design doc once its plan is settled and publishes it as an Artifact' : docView.kind === 'benchmark' ? 'the benchmark results once the change works' : 'the plan and keeps it current'}.`}</p>`;
  else if (d?.markdown) {
    // The scorecard's Improve button follows the agent being improved.
    // The plan's flow (Flow before code) is drawn above it, and again when the agent revises it.
    const flowed = plan && a.planReview.flowAt;
    const version = docView.kind === 'scorecard' ? `${d.at}:${Boolean(a.improving)}` : flowed ? `${d.at}:${a.planReview.flowAt}` : d.at;
    if (body.dataset.rendered !== version) {
      body.innerHTML = docView.kind === 'scorecard' ? scorecardHtml(d, esc, { actions: improveHtml(a) }) : docView.kind === 'update' ? updateHtml(a, d, { esc, docHtml }) : docView.kind === 'claims' ? claimsHtml(d, esc) : docView.kind === 'fluency' ? fluencyHtml(d, a, esc, { auto: fluencyAuto }) : d.data ? humanAiHtml(d) : `${flowed ? '<div data-plan-flow-slot><p class="hint">Reading its flow against the code…</p></div>' : ''}${docHtml(d.markdown)}`;
      body.dataset.rendered = version;
      renderDiagrams(body);
      if (flowed) loadPlanFlow(a.id, body);
    }
    if (docView.kind === 'update') announceUi.refresh(a);
  }
  const stale = !plan && d?.markdown && a.brief?.updatedAt && d.briefUpdatedAt !== a.brief.updatedAt;
  const by = d?.writer ? ` by ${d.writer}${d.critique ? `, checked by ${d.critique.label}` : ''}${d.from ? ` from ${d.from.length ? d.from.join(', ') : "the agent's work"}` : ''}` : '';
  $('#doc-meta').textContent = d?.markdown ? `${plan ? `Plan · ${PLAN_LABEL[a.planReview.status]} · updated` : specKind ? 'Updated' : docView.kind === 'diagrams' ? 'Drawn' : docView.kind === 'claims' ? 'Checked' : docView.kind === 'fluency' ? 'Scored' : 'Written'} ${ago(d.at)}${by}${stale && !specKind ? ' · the brief has changed since; Regenerate for the latest' : ''}${specKind ? ' · goes into the pull request description' : ''}` : '';
  for (const id of ['doc-copy', 'doc-download', 'doc-print']) $(`#${id}`).disabled = !d?.markdown;
  // Diagrams: the whole document as one HTML file with every diagram (each also has Copy / PNG / SVG).
  $('#doc-html').hidden = !/```mermaid/.test(d?.markdown ?? '');
  $('#doc-openapi').hidden = docView.kind !== 'documentation' || !openApiOf(d?.markdown);
  $('#doc-listen').innerHTML = d?.markdown && docView.kind !== 'diagrams' ? listenHtml(docView.kind === 'scorecard' ? `score:${docView.agentId}` : `doc:${docView.agentId}:${docView.kind}`, { title: 'Read the document aloud' }) : '';
  $('#doc-print').hidden = plan || specKind;
  // The design doc to hand to others, its diagrams drawn.
  const shares = docView.kind === 'designdoc' && d?.markdown ? `${docView.agentId}|${d.at}` : '';
  if ($('#doc-share').dataset.of !== shares) {
    $('#doc-share').dataset.of = shares;
    $('#doc-share').innerHTML = shares ? docShare.html('design', docView.agentId, { fresh: true }) : '';
  }
  $('#doc-regen').hidden = plan || specKind;
  $('#doc-regen').disabled = Boolean(d?.pending);
  $('#doc-bg').hidden = !d?.pending;
  // Footer: send your answers (Human vs AI), or approve / send back the plan.
  const foot = $('#doc-foot');
  const reviewing = plan && ['review', 'changes'].includes(a?.planReview?.status) && d?.markdown;
  foot.hidden = !(reviewing || (docView.kind === 'humanai' && d?.data));
  if (foot.dataset.mode !== (plan ? 'plan' : 'humanai')) {
    foot.dataset.mode = plan ? 'plan' : 'humanai';
    foot.innerHTML = plan
      ? `<textarea id="plan-note" rows="2" placeholder="Notes for the agent (required to request changes, optional when approving)"></textarea>
         <div class="doc-foot-actions"><button type="button" class="small" data-plan="changes">Request changes</button><button type="button" class="small primary" data-plan="approve">Approve and implement</button></div>`
      : `<span class="hint">Your answers are kept with the agent.</span><div class="doc-foot-actions"><button type="button" class="small" data-ha-act="save">Save</button><button type="button" class="small primary" data-ha-act="send">Send my answers to the agent</button></div>`;
  }
}

/** The agent's planned flow, against its code and the architecture rules, into the plan's view. */
async function loadPlanFlow(id, body) {
  const slot = body.querySelector('[data-plan-flow-slot]');
  try {
    const data = await api('GET', `/agents/${id}/plan-flow`);
    if (!slot?.isConnected) return;
    slot.innerHTML = planFlowHtml(data, esc);
    for (const el of slot.querySelectorAll('[data-flow-map]')) drawFlowMap(el, data.flows[Number(el.dataset.flowMap)], data.components, esc);
  } catch (err) {
    if (slot?.isConnected) slot.innerHTML = `<p class="hint fail">Couldn't read its flow: ${esc(err.message)}</p>`;
  }
}

function openDoc(agentId, kind) {
  docView = { agentId, kind };
  $('#doc-body').dataset.rendered = '';
  $('#doc-dialog').showModal();
  const a = agents.get(agentId);
  if (kind === 'eval') {
    if (!a?.eval?.items) api('POST', `/agents/${agentId}/eval`).catch((e) => toast(e.message, 6000));
  } else if (isSpecKind(a, kind)) {
    specCache.delete(`${agentId}:${kind}`);
    loadSpec(agentId, kind).then(() => docView?.agentId === agentId && docView.kind === kind && renderDocDialog());
  } else if (kind !== 'plan' && !a.docs?.[kind]?.markdown && !a.docs?.[kind]?.pending) generateDoc();
  renderDocDialog();
}

/** The Eval in the document dialog: drawn again when it or its test run changes. */
function renderEval(a, body, d) {
  body.classList.remove('diagrams-view');
  const ev = a?.eval;
  const version = `${ev?.at}:${ev?.rerun?.at}:${Boolean(ev?.rerun?.running)}`;
  if (body.dataset.rendered !== version) {
    body.innerHTML = evalHtml(ev, esc, { canPost: Object.values(a?.prs ?? {}).some((p) => p.state === 'OPEN') });
    body.dataset.rendered = version;
  }
  $('#doc-meta').textContent = ev?.at ? `Worked out ${ago(ev.at)}${ev.postedTo ? ' · posted on the pull request' : ''}` : '';
  for (const id of ['doc-copy', 'doc-download', 'doc-print']) $(`#${id}`).disabled = !d?.markdown;
  $('#doc-html').hidden = true;
  $('#doc-openapi').hidden = true;
  $('#doc-listen').innerHTML = '';
  $('#doc-print').hidden = true;
  $('#doc-regen').hidden = true;
  $('#doc-bg').hidden = true;
  $('#doc-foot').hidden = true;
}

$('#doc-body').addEventListener('click', (e) => {
  const b = e.target.closest('[data-eval]');
  if (!b || docView?.kind !== 'eval') return;
  const id = docView.agentId;
  const what = b.dataset.eval;
  if (what === 'copy') {
    return navigator.clipboard.writeText(agents.get(id)?.eval?.markdown ?? '').then(
      () => toast('Eval copied as Markdown; paste it in the Jira issue'),
      () => toast('Copy failed: your browser blocked clipboard access'),
    );
  }
  if (what === 'verify') return act(() => api('POST', `/agents/${id}/eval/verify`), 'Running the tests again on the change');
  if (what === 'gaps') return act(() => api('POST', `/agents/${id}/eval/gaps`), 'Sent the gaps to the agent; the Eval is worked out again when it is done');
  if (what === 'post') return act(async () => toast((await api('POST', `/agents/${id}/eval/post`)).edited ? 'Eval updated on the pull request' : 'Eval posted on the pull request', 4000));
});
$('#doc-body').addEventListener('submit', (e) => {
  const f = e.target.closest('[data-eval-command]');
  if (!f || docView?.kind !== 'eval') return;
  e.preventDefault();
  const id = docView.agentId;
  act(async () => {
    const r = await api('PUT', `/agents/${id}/eval/command`, { command: f.command.value, runs: Number(f.runs.value) || 1 });
    await api('POST', `/agents/${id}/eval/verify`);
    toast(r.testCommand ? `Saved; running ${r.testCommand}${r.testRuns > 1 ? ` ${r.testRuns} times` : ''}` : 'Saved', 4000);
  });
});

// The Update document's own buttons: copy, open in mail, post to Slack, the link to its details.
const announceUi = initUpdateView({ body: $('#doc-body'), api, toast, ago, agentOf: (id) => agents.get(id), upsert: (a) => upsert(a), claimsNote: (a) => claimsNote(a, 'update', a.docs?.update?.at ?? null, esc) });

function generateDoc() {
  const { agentId, kind } = docView;
  act(async () => upsert(await api('POST', `/agents/${agentId}/docs/${kind}`)));
}

$('#doc-close').onclick = () => {
  if (speaking()?.id.startsWith('doc:')) stopSpeaking();
  docView = null;
  $('#doc-dialog').close();
};
$('#doc-bg').onclick = () => {
  toast(`Writing ${DOCS[docView.kind].toLowerCase()} in the background; you'll be told when it's ready`, 3500);
  docView = null;
  $('#doc-dialog').close();
};

// Tell the user when a document finishes while they're not looking at it.
const docsSeen = new Map(); // "<agent>:<kind>" -> pending?
function watchDocs(a) {
  for (const k of Object.keys(DOCS)) {
    const key = `${a.id}:${k}`;
    const d = a.docs?.[k];
    const was = docsSeen.get(key);
    docsSeen.set(key, Boolean(d?.pending));
    if (!was || d?.pending) continue;
    const viewing = docView && docView.agentId === a.id && docView.kind === k;
    if (viewing) continue;
    if (d?.markdown && !d.error) toast(`${DOCS[k]} for ${a.name} is ready`, 10000, { label: 'Open', run: () => openDoc(a.id, k) });
    else if (d?.error) toast(`${DOCS[k]} for ${a.name} failed: ${d.error}`, 8000);
  }
}
$('#doc-regen').onclick = () => generateDoc();
$('#doc-copy').onclick = async () => {
  const d = docOf(agents.get(docView.agentId), docView.kind);
  await navigator.clipboard.writeText(d.markdown).then(
    () => toast('Markdown copied; paste into Confluence, Google Docs, Slack or a PR'),
    () => toast('Copy failed: your browser blocked clipboard access'),
  );
};
$('#doc-download').onclick = () => {
  const a = agents.get(docView.agentId);
  const blob = new Blob([docOf(a, docView.kind).markdown], { type: 'text/markdown' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${a.slug}-${docView.kind}.md` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$('#doc-openapi').onclick = () => {
  const a = agents.get(docView.agentId);
  const blob = new Blob([openApiOf(docOf(a, docView.kind)?.markdown)], { type: 'application/yaml' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${a.slug}-openapi.yaml` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
// From one document to another (an update to its claims check); "run" checks again when it is of an earlier text.
$('#doc-body').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-doc]');
  if (!b || !docView) return;
  const had = Boolean(agents.get(docView.agentId)?.docs?.[b.dataset.doc]?.markdown);
  openDoc(docView.agentId, b.dataset.doc);
  if (had && 'run' in b.dataset) generateDoc();
});
// 4D review: copy the rewritten request, start a new agent with it, or have every finished job reviewed.
let fluencyAuto = false;
api('GET', '/fluency/settings').then((r) => (fluencyAuto = r.auto)).catch(() => {});
$('#doc-body').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fl-act]');
  if (!b || !docView) return;
  const a = agents.get(docView.agentId);
  const text = a?.docs?.fluency?.data?.rewrite ?? '';
  if (b.dataset.flAct === 'copy') return navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Couldn’t copy'));
  docView = null;
  $('#doc-dialog').close();
  openNewDialog('now');
  const form = $('#new-form');
  form.split.value = 'one';
  form.intents.value = text;
  const project = editProject(a);
  if (project) form.project.value = project;
  syncIntentPlaceholder();
  syncIntentCount();
});
$('#doc-body').addEventListener('change', (e) => {
  if (!('flAuto' in e.target.dataset)) return;
  const auto = e.target.checked;
  act(async () => (fluencyAuto = (await api('PUT', '/fluency/settings', { auto })).auto), auto ? 'Every finished job gets a 4D review' : 'Finished jobs are not reviewed by themselves');
});
const haAnswers = () => Object.fromEntries([...document.querySelectorAll('#doc-body [data-ha]')].map((t) => [t.dataset.ha, t.value]));
$('#doc-body').addEventListener('click', (e) => {
  const pick = e.target.closest('[data-ha-pick]');
  if (!pick) return;
  const box = $(`#doc-body [data-ha="${pick.dataset.haPick}"]`);
  box.value = box.value.trim() ? `${box.value.trim()} ${pick.dataset.text}` : pick.dataset.text;
  box.focus();
});
$('#doc-body').addEventListener('change', (e) => {
  if (e.target.dataset.ha === undefined || !docView) return;
  api('POST', `/agents/${docView.agentId}/humanai/answers`, { answers: haAnswers() }).then(upsert).catch(() => {});
});
$('#doc-foot').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ha-act], [data-plan]');
  if (!b || !docView) return;
  const id = docView.agentId;
  if (b.dataset.haAct) {
    const send = b.dataset.haAct === 'send';
    return act(async () => upsert(await api('POST', `/agents/${id}/humanai/answers`, { answers: haAnswers(), send })), send ? 'Sent to the agent' : 'Saved');
  }
  const note = $('#plan-note').value;
  act(async () => {
    upsert(await api('POST', `/agents/${id}/plan/${b.dataset.plan}`, { note }));
    $('#plan-note').value = '';
    if (b.dataset.plan === 'approve') $('#doc-close').click();
  }, b.dataset.plan === 'approve' ? 'Approved; the agent is implementing it' : 'Sent back to the agent');
});
function openPlan(agentId) {
  docView = { agentId, kind: 'plan' };
  $('#doc-body').dataset.rendered = '';
  $('#doc-dialog').showModal();
  renderDocDialog();
}

/** An agent's spend against its budget as a small meter: yellow from 80%, red at the budget. */
function budgetMeter(cost, budget) {
  const pct = Math.min(100, (100 * cost) / budget);
  return `<span class="chip-gauge budget-gauge ${pct >= 100 ? 'heavy' : pct >= 80 ? 'busy' : 'light'}" role="img" aria-label="${Math.round(pct)}% of its budget"><i style="width:${pct.toFixed(0)}%"></i></span>`;
}

// Plan steps and the intent's ids, opened, stay open when the detail is drawn again.
const stepsOpen = new Set();
const intentOpen = new Set();
// The Proofs row (rattle.js): opened or not, and its contracts as last read, read again after a check or a commit.
const rattleOpen = new Set();
function rattleHtml(a) {
  const open = rattleOpen.has(a.id);
  if (open) setTimeout(() => readRattle(a.id));
  return rattleRow(a, esc, { open, detail: rattleDetail.get(a.id)?.v });
}
const rattleDetail = new Map(); // agent id -> { key, v }
async function readRattle(id) {
  const a = agents.get(id);
  if (!a) return;
  const key = JSON.stringify([a.rattle ?? null, a.git?.head ?? a.updatedAt]);
  if (rattleDetail.get(id)?.key === key) return;
  rattleDetail.set(id, { key, v: rattleDetail.get(id)?.v });
  const v = await api('GET', `/agents/${id}/rattle`).catch((e) => ({ error: e.message }));
  if (rattleDetail.get(id)?.key !== key) return; // a later read is on its way
  rattleDetail.set(id, { key, v });
  const box = id === selectedId && document.querySelector('[data-rattle-box]');
  const note = box?.querySelector('[data-rattle-note]')?.value;
  if (!box) return;
  box.outerHTML = rattleRow(agents.get(id) ?? a, esc, { open: true, detail: v });
  if (note) document.querySelector('[data-rattle-note]')?.setRangeText(note);
}
// Kept from the click, before the browser's own "toggle": a redraw in between would lose that one.
document.addEventListener(
  'click',
  (e) => {
    const box = e.target.closest?.('summary')?.parentElement;
    const kept = box?.matches('[data-intent-box]') ? intentOpen : box?.matches('[data-rattle-box]') ? rattleOpen : null;
    if (!kept || !selectedId) return;
    if (box.open) kept.delete(selectedId);
    else kept.add(selectedId);
  },
  true,
);
document.addEventListener(
  'toggle',
  (e) => {
    if (e.target.matches?.('[data-intent-box]') && selectedId) {
      if (e.target.open) intentOpen.add(selectedId);
      else intentOpen.delete(selectedId);
      return;
    }
    if (e.target.matches?.('[data-rattle-box]') && selectedId) {
      if (e.target.open) {
        rattleOpen.add(selectedId);
        readRattle(selectedId);
      } else rattleOpen.delete(selectedId);
      return;
    }
    if (!e.target.matches?.('[data-plan-steps]') || !selectedId) return;
    if (e.target.open) stepsOpen.add(selectedId);
    else stepsOpen.delete(selectedId);
  },
  true,
);
const PLAN_LABEL = { writing: 'being written', review: 'waiting for your review', changes: 'changes requested', approved: 'approved' };
/** The plan-review row in the brief card: status, open, approve; or the switch to turn review on. */
function planRow(a) {
  if (noRepo(a)) return '';
  const p = a.planReview;
  if (!p) {
    return a.status === 'done' ? '' : `<div class="plan-row"><button class="small ghost" data-act="plan-on" title="The agent writes an implementation plan and waits for your approval before changing anything">Review its plan first</button></div>`;
  }
  return `<div class="plan-row ${p.status}"><b>Plan</b> <span class="tag plan-${p.status}">${PLAN_LABEL[p.status]}</span>
    <button class="small ${p.status === 'review' ? 'primary' : ''}" data-act="plan-open" ${p.markdown ? '' : 'disabled'}>${p.status === 'review' ? 'Review plan' : 'Open plan'}</button>
    ${p.status !== 'approved' ? '<button class="small ghost" data-act="plan-skip" title="Stop waiting for review; the agent goes ahead">Skip review</button>' : ''}</div>`;
}
$('#doc-print').onclick = () => window.open(`/share.html#${docView.agentId}/${docView.kind}`, '_blank', 'noopener');
$('#doc-html').onclick = () => {
  const a = agents.get(docView.agentId);
  download(htmlFile($('#doc-body'), `${DOC_TITLES[docView.kind]}: ${a?.name ?? ''}`), `${a?.slug ?? 'agent'}-${docView.kind}.html`);
};

// Diagram export: files named after the agent they belong to.
initExport({ toast, base: (slot) => (slot.closest('#doc-body') && docView ? agents.get(docView.agentId)?.slug : agents.get(term.agentId)?.slug ?? agents.get(selectedId)?.slug) ?? '' });

// Listening: what each Listen control reads.
bindListen((id) => {
  const [what, agentId, kind] = id.split(':');
  const a = agents.get(agentId);
  let parts = null;
  if (what === 'explain') parts = [speakable(a?.explanation?.markdown)];
  else if (what === 'doc') parts = [speakable(kind === 'explain' ? a?.explanation?.markdown : docOf(a, kind)?.markdown)];
  else if (what === 'walk') parts = reviewUi.listenParts();
  else if (what === 'score') parts = a?.docs?.scorecard?.data ? scorecardSpeech(a.docs.scorecard) : null;
  else if (what === 'sidewalk') parts = sidePane?.listenParts();
  else if (what === 'prvoice') parts = reviewSpeech(a, issuesUi.about(agentId));
  else if (what === 'reviewer') parts = reviewsUi.speech(agentId);
  else if (what === 'today') parts = todayUi.speech();
  if (!parts?.length || !play(id, parts)) toast('Nothing to read aloud here (or this browser has no speech)');
});

/** Why / What / How / Now as four cards. */
function insightsBox(a) {
  const ins = a.insights;
  const button = `<button class="small ${ins?.markdown ? '' : 'primary'}" data-act="insights" ${ins?.pending ? 'disabled' : ''}
    title="Why, What, How and Now in three memorable points each; then what it is worth now against later, what kind of idea it is, and the ways to go ranked. From the agent's ask and live session (a separate one-off Claude call)">${ins?.pending ? 'Thinking…' : ins?.markdown ? 'Refresh insights' : 'Insights'}</button>`;
  if (!ins?.markdown && !ins?.error) return { button, box: '' };
  const sections = {};
  const wide = {};
  for (const part of (ins.markdown ?? '').split(/^###\s+/m).slice(1)) {
    const [head, ...rest] = part.split('\n');
    const key = head.trim().toLowerCase().replace(/[^a-z]/g, '');
    if (INSIGHT_ICONS[key]) sections[key] = rest.join('\n').trim();
    if (INSIGHT_WIDE[key]) wide[key] = rest.join('\n').trim();
  }
  const lens = { value: valueHtml(parseValue(wide.value), esc), kind: kindHtml(parseKind(wide.kind), esc), paths: pathsHtml(parsePaths(wide.paths), esc) };
  const stale = ins.markdown && a.brief?.updatedAt && ins.briefUpdatedAt !== a.brief.updatedAt;
  const box = `<div class="insights">
      ${ins.error ? `<p class="error">Couldn't get insights: ${esc(ins.error)}</p>` : ''}
      ${ins.markdown
        ? Object.keys(sections).length
          ? `<div class="insight-grid">${Object.keys(INSIGHT_ICONS)
              .map((k) => `<section class="insight ${k}"><h4>${INSIGHT_ICONS[k]} ${k[0].toUpperCase()}${k.slice(1)}</h4><div class="md">${md(sections[k] || 'Unclear yet')}</div></section>`)
              .join('')}</div>${
              Object.keys(INSIGHT_WIDE).some((k) => wide[k])
                ? `<div class="insight-grid insight-wide">${Object.keys(INSIGHT_WIDE)
                    .filter((k) => wide[k])
                    .map((k) => `<section class="insight ${k}"><h4>${INSIGHT_WIDE[k][0]} ${INSIGHT_WIDE[k][1]}</h4>${lens[k] || `<div class="md">${md(wide[k])}</div>`}</section>`)
                    .join('')}</div>${a.keptPrivate ? '' : '<p class="hint">If this may be worth protecting, <button class="link" data-act="idea-keep" title="The app then publishes and sends nothing of it until you allow it, and the agent is told">keep this work private</button>.</p>'}`
                : ''
            }`
          : `<div class="md">${md(ins.markdown)}</div>`
        : ''}
      ${ins.markdown ? `<p class="hint">${stale ? 'The brief has changed since; refresh for the latest. · ' : ''}From ${ago(ins.at)}.</p>` : ''}
    </div>`;
  return { button, box };
}

const OUTCOME = { done: 'Done', partial: 'Partial', blocked: 'Blocked', 'in progress': 'In progress' };

/** The scorecard before you review: the score, Improve, and the full card. */
function scoreStrip(a) {
  const ev = a.eval?.items || a.eval?.rerun?.running ? `${evalChip(a.eval, esc, 'data-doc="eval"')}` : '';
  if (!a.docs?.scorecard?.data && !a.improving && !ev) return '';
  return `<div class="sc-strip">${ev} ${scoreBadge(a.docs?.scorecard, esc, { improving: a.improving })} ${improveHtml(a)} ${a.docs?.scorecard?.data ? '<button class="small ghost" data-doc="scorecard">Scorecard</button>' : ''}${ev ? '<button class="small ghost" data-doc="eval">Eval</button>' : ''}</div>`;
}

/** End result, status and blockers: first thing a reviewer reads. */
function resultsCard(a) {
  const r = a.results;
  if (!r) return '';
  const label = OUTCOME[r.outcome] ?? r.outcome;
  const item = (x, cls) => `<li class="${cls}">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${md(x.text).replace(/^<p>|<\/p>\s*$/g, '')}</a>` : md(x.text).replace(/^<p>|<\/p>\s*$/g, '')}</li>`;
  return `<div class="results ${r.outcome.replace(' ', '-')}">
    <h4>Results <span class="outcome">${esc(label)}</span>${r.fromAgent ? '' : ' <span class="hint">(from what AI Agent Manager can see; the agent adds its own when it next updates its brief)</span>'}</h4>
    ${scoreStrip(a)}
    ${r.confidence ? `<p class="own-conf"><span class="tag conf-${esc(r.confidence.level)}" title="The agent's own confidence in what it built, as it wrote it in its brief. The review scorecard is the separate check.">Its own confidence: ${r.confidence.percent}%</span> ${esc(r.confidence.why)}</p>` : r.fromAgent && ['done', 'partial'].includes(r.outcome) ? '<p class="hint own-conf">The agent has not said how confident it is in this.</p>' : ''}
    ${r.blockers.length ? `<ul class="blockers">${r.blockers.map((x) => item(x, 'blocker')).join('')}</ul>` : ''}
    ${readFirstRow(a, esc)}
    ${checklistRows(a, esc)}
    ${fenceRow(a)}
    ${echoRow(a)}
    ${privateRow(a, esc)}
    ${optionsRows(a, esc, pathTries(a))}
    ${proofRows(a, esc)}
    ${r.delivered.length ? `<ul class="delivered">${r.delivered.map((x) => item(x, 'delivered')).join('')}</ul>` : '<p class="hint">Nothing delivered yet.</p>'}
    ${r.notes ? `<div class="md">${md(r.notes)}</div>` : ''}
  </div>`;
}

function briefPanel(a) {
  if (noRepo(a)) return '';
  const b = a.brief;
  const ex = explainBox(a);
  const th = thinkBox(a);
  const rv = reviewBox(a);
  const ins = insightsBox(a);
  if (!b) {
    return `<div class="card brief">
      <h3>Brief <span class="brief-actions">${ins.button} ${ex.button} ${th.button} ${rv.button}</span></h3>
      ${noRepo(a) ? '' : memoRow(a, esc) + behaviorRow(a, esc) + firstUseRow(a, esc)}
      ${noRepo(a) ? '' : acceptanceRow(a, esc)}
    ${intentRow(a, esc, { open: intentOpen.has(a.id) })}
    ${rattleHtml(a)}
      ${noRepo(a) ? '' : outcomeRow(a, esc)}
      ${noRepo(a) ? '' : autonomyRow(a, esc)}
      ${planRow(a)}
      ${planStepsHtml(a, esc, { open: stepsOpen.has(a.id) })}
      <div class="share-row"><span class="hint">Share for review:</span> ${docButtons(a)}</div>
      ${resultsCard(a)}
      ${ins.box}
      ${ex.box}
      ${th.box}
      ${roundsBox(a)}
      ${rv.box}
      <p class="hint">Problem, solution, diagram and checks appear here once the agent writes its brief.
      ${a.lastStartedAt && !a.runtime.running ? ' Agents started before this feature write one after their next resume.' : ''}</p>
    </div>`;
  }
  const checks = b.checks.length
    ? `<ul class="checks">${b.checks
        .map((c) => `<li class="${c.state}"><span class="icon" title="${c.state}">${CHECK_ICON[c.state]}</span><span>${md(c.text).replace(/^<p>|<\/p>\s*$/g, '')}</span></li>`)
        .join('')}</ul>`
    : '<p class="hint">No checks yet.</p>';
  return `<div class="card brief">
    <h3>Brief <span class="brief-actions"><span title="${esc(b.updatedAt)}">updated ${ago(b.updatedAt)}</span> ${ins.button} ${ex.button} ${th.button} ${rv.button}</span></h3>
    ${noRepo(a) ? '' : memoRow(a, esc) + behaviorRow(a, esc) + firstUseRow(a, esc)}
    ${noRepo(a) ? '' : acceptanceRow(a, esc)}
    ${intentRow(a, esc, { open: intentOpen.has(a.id) })}
    ${rattleHtml(a)}
      ${noRepo(a) ? '' : outcomeRow(a, esc)}
    ${noRepo(a) ? '' : autonomyRow(a, esc)}
    ${planRow(a)}
    ${planStepsHtml(a, esc, { open: stepsOpen.has(a.id) })}
    <div class="share-row"><span class="hint">Share for review:</span> ${docButtons(a)}</div>
    ${resultsCard(a)}
    ${ins.box}
    ${ex.box}
    ${th.box}
    ${roundsBox(a)}
      ${rv.box}
    <div class="brief-grid">
      <section><h4>Problem</h4>${b.problem ? clamp(a, 'problem', md(b.problem)) : '<p class="hint">—</p>'}</section>
      <section><h4>Solution</h4>${b.solution ? clamp(a, 'solution', md(b.solution)) : '<p class="hint">—</p>'}</section>
      ${b.references?.length
        ? `<section class="wide"><h4>References <span class="hint">from the linked issue</span></h4>
            <ul class="refs">${b.references
              .map(
                (r) => `<li class="${r.key ? 'key' : ''} ${r.missing ? 'missing' : ''}">
                  <span class="ref-label">${esc(r.label)}</span>
                  ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title || r.url)}</a>` : ''}
                  ${r.highlight ? `<span class="ref-hl">${md(r.highlight).replace(/^<p>|<\/p>\s*$/g, '')}</span>` : ''}
                </li>`,
              )
              .join('')}</ul>
          </section>`
        : ''}
      <section class="wide"><h4>Design / flow</h4>
        ${b.diagram ? `<div class="diagram" data-mermaid="${esc(b.diagram)}"></div>` : '<p class="hint">No diagram yet.</p>'}
        ${b.diagramNotes ? `<div class="md">${md(b.diagramNotes)}</div>` : ''}
      </section>
      <section class="wide"><h4>Checks <span class="hint">${esc(checksSummary(b))}</span></h4>${checks}</section>
    </div>
  </div>`;
}

const pillText = (st) => (st === 'attention' ? 'needs input' : st);

/** "Cloning · Receiving objects 45% · 2.10 GiB · 2.40 MiB/s" */
function progressText(p) {
  if (!p) return '';
  const parts = [p.phase];
  if (p.step) parts.push(`${p.step} ${p.percent}%`);
  if (p.size) parts.push(p.size);
  if (p.rate) parts.push(p.rate);
  return parts.join(' · ');
}

function ago(iso) {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const copyBtn = (value) => `<button class="link" data-copy="${esc(value)}" title="Copy">⧉</button>`;

// ------------------------------------------------------------------ list

/** Agents needing you first, then working ones, then open sessions waiting for a prompt, then the rest. */
const rank = (a) => (a.runtime.attention ? 0 : a.runtime.running && a.runtime.busy ? 1 : a.runtime.running ? 2 : 3);

// Agents with no work and no input from you for a day sink below the active ones.
const ACTIVE_MS = 24 * 3600 * 1000;
const isActive = (a) =>
  Boolean(a.runtime.attention || a.runtime.busy || a.status === 'preparing' || (a.activeAt && Date.now() - Date.parse(a.activeAt) < ACTIVE_MS));

// Projects the user collapsed in the tree (kept per browser).
const collapsed = new Set(
  (() => {
    try {
      return JSON.parse(localStorage.getItem('agentmgr.collapsed') || '[]');
    } catch {
      return [];
    }
  })(),
);
function saveCollapsed() {
  try {
    localStorage.setItem('agentmgr.collapsed', JSON.stringify([...collapsed]));
  } catch {}
}

/** P0 solid red, P1 red outline, P3 muted; P2 (the default) only shown where asked. */
const prioChip = (p, { always = false } = {}) =>
  p === 2 && !always ? '' : `<span class="prio p${p}" title="Priority P${p}">P${p}</span>`;

const noRepo = (a) => a.kind === 'general' || a.kind === 'assistant';

// A project's color, the same everywhere and every time (shown with a palette on: ☰ → Colors).
const PROJECT_HUES = [205, 325, 150, 32, 265, 185, 355, 95, 235, 295, 60, 15];
const projectHue = (key) => PROJECT_HUES[[...String(key ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PROJECT_HUES.length];

function agentItem(a, { project = false } = {}) {
  const st = statusOf(a);
  const idle = !isActive(a);
  const p = project && a.projectInfo && !['other', 'general', 'assistant'].includes(a.projectInfo.key) ? a.projectInfo : null;
  return `<li data-id="${a.id}" style="--ph:${projectHue(a.projectInfo?.name)}" ${a.kind === 'general' || a.kind === 'assistant' ? '' : 'draggable="true" '}class="agent pr${a.priority ?? 2} ${a.id === selectedId ? 'selected' : ''} ${idle ? 'idle' : ''} ${a.runtime.running ? `running ${st}` : ''}">
    <div class="line1">${prioChip(a.priority ?? 2, { always: listOrder === 'priority' })}${a.results?.outcome === 'blocked' ? '<span class="outcome-mark blocked" title="Blocked" aria-label="Blocked"></span>' : a.results?.outcome === 'done' ? '<span class="outcome-mark done" title="Done" aria-label="Done"></span>' : ''}<span class="name" title="${esc(describeTitle(a) || (a.kind === 'assistant' ? 'Finds new work and starts agents for it' : 'General session'))}">${esc(a.name)}</span>${flags(a)}<span class="pill ${st}">${pillText(st)}</span></div>
    ${a.status === 'preparing' && a.progress ? `<div class="progress-line">${esc(progressText(a.progress))}</div>` : ''}
    <div class="meta">
      <span class="mono">${a.id}</span>
      ${a.builds ? `<span class="tag assistant" title="Develops the agent ${esc(a.builds.name)} (Built tab)">⚙ builds agent</span> ` : ''}${a.practicing ? `<span class="tag assistant" title="Does a finished task again, to see whether a lesson helps (Quality → Learning)">practice: ${esc(a.practicing.name)}</span> ` : a.trying ? `<span class="tag assistant" title="Tries what ${esc(a.trying.name)} built, as a new user">tries ${esc(a.trying.name)}</span> ` : a.kind === 'general' ? '<span class="tag">general</span> ' : a.kind === 'assistant' ? '<span class="tag assistant">assistant</span> ' : a.startedBy ? '<span class="tag assistant" title="Started by the assistant">🤖 by assistant</span> ' : a.trigger ? `<span class="tag assistant" title="Started from ${a.trigger.source === 'github' ? 'a labeled GitHub issue' : 'the webhook'}${a.trigger.url ? `: ${esc(a.trigger.url)}` : ''}">⚡ ${a.trigger.source === 'github' ? 'GitHub' : 'webhook'}</span> ` : a.playbook ? `<span class="tag assistant" title="Started by the playbook ${esc(a.playbook.name)}">▶ ${esc(a.playbook.name)}</span> ` : ''}${a.engine && a.engine !== 'claude' ? `<span class="tag engine">${esc(ENGINE_LABEL[a.engine] ?? a.engine)}</span> ` : ''}${a.isolation === 'container' ? '<span class="tag engine" title="Runs in its own Docker container: it sees only its own folder">📦 container</span> ' : ''}
      ${!idle && project && a.activeAt ? `<span title="Last used">${ago(a.activeAt)}</span>` : ''}
      ${idle && a.activeAt ? `<span title="Idle: no work and no input from you for over a day">💤 ${ago(a.activeAt)}</span>` : ''}
      ${p ? `<span class="branch proj-name" title="Project: ${esc(p.full || p.name)}${a.git?.branch ? ` · branch ${esc(a.git.branch)}` : ''}">${esc(p.name)}</span>` : ''}
      ${a.prs.length ? `<span>${a.prs.length} PR</span>` : ''}
      ${a.bugs.length ? `<span>${a.bugs.length} bug</span>` : ''}
      ${a.usage?.total ? `<span title="${esc(usageTitle(a.usage))}">${fmtTokens(ioOf(a.usage))} tok</span>` : ''}
      ${scoreChip(a, esc)}${evalChip(a.eval, esc)}
      ${(a.brief?.references ?? []).filter((r) => r.key && r.url).map((r) => `<span class="tag key-ref" title="${esc(r.title || r.url)}">${esc(r.label)}</span>`).join('')}
      ${a.brief?.summary?.total
        ? `<span class="${a.brief.summary.failed ? 'fail' : ''}" title="${esc(checksSummary(a.brief))}">✓${a.brief.summary.passed}/${a.brief.summary.total}${a.brief.summary.failed ? ` ✗${a.brief.summary.failed}` : ''}</span>`
        : ''}
      ${a.runtime.clients ? `<span title="terminals attached">◉ ${a.runtime.clients}</span>` : ''}
    </div>
    ${pulseStrip(a.pulse)}
  </li>`;
}

/** Agents grouped into projects, busiest and most urgent first. */
// Dragging an agent onto another project moves it there (as Edit → Project does). The list
// doesn't redraw mid-drag (updates arrive every few seconds), so the drag isn't lost.
let dragging = null;
let listStale = false;
/** What a drop on this project sends as the agent's project: its shortcut, else its name. */
const dropRef = (g) => (['assistant', 'general', 'other'].includes(g.key) ? '' : g.shortcut || g.name || '');

function projectGroups(list) {
  const groups = new Map();
  for (const a of list) {
    const p = a.projectInfo ?? { key: 'other', name: 'Other' };
    if (!groups.has(p.key)) groups.set(p.key, { ...p, agents: [] });
    if (p.shortcut) groups.get(p.key).shortcut = p.shortcut;
    groups.get(p.key).agents.push(a);
  }
  const out = [...groups.values()];
  for (const g of out) {
    // Open sessions first (needing you, working, waiting); then active in the last day, highest priority, most recent.
    g.agents.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        isActive(b) - isActive(a) ||
        (a.priority ?? 2) - (b.priority ?? 2) ||
        (b.activeAt ?? b.createdAt).localeCompare(a.activeAt ?? a.createdAt),
    );
    g.active = g.agents.filter(isActive).length;
    g.top = Math.min(...g.agents.map((a) => a.priority ?? 2));
    g.running = g.agents.filter((a) => a.runtime.running).length;
    g.waiting = g.agents.filter((a) => a.runtime.attention).length;
    g.tokens = g.agents.reduce((n, a) => n + (a.usage?.total ?? 0), 0);
  }
  // Two different repos with the same name: show org/name to tell them apart.
  const byName = Map.groupBy ? Map.groupBy(out, (g) => g.name) : null;
  for (const g of out) {
    const same = byName ? byName.get(g.name).length : out.filter((x) => x.name === g.name).length;
    g.label = same > 1 && g.full ? g.full : g.name;
  }
  const special = (g) => (g.key === 'assistant' ? -1 : g.key === 'general' ? 1 : g.key === 'other' ? 2 : 0);
  return out.sort(
    (a, b) =>
      special(a) - special(b) ||
      (b.waiting + b.running > 0) - (a.waiting + a.running > 0) ||
      (b.active > 0) - (a.active > 0) ||
      a.top - b.top ||
      b.waiting - a.waiting ||
      b.running - a.running ||
      a.label.localeCompare(b.label),
  );
}

/** One list: open sessions first (needing you, working, waiting), then most recently used (Newest first: by
 *  creation). By priority: P0 first, and within each priority the same as Recently used. */
const usedAt = (a) => a.activeAt ?? a.createdAt ?? '';
function orderedAgents(list) {
  const at = listOrder === 'created' ? (a) => a.createdAt ?? '' : usedAt;
  const prio = listOrder === 'priority' ? (a) => a.priority ?? 2 : () => 0;
  return [...list].sort((a, b) => prio(a) - prio(b) || rank(a) - rank(b) || at(b).localeCompare(at(a)));
}

/** The project picker: every project with agents, by name; a project that's gone falls back to all. */
function renderProjectPicker(all) {
  const groups = projectGroups(all).sort((a, b) => a.label.localeCompare(b.label));
  if (listProject && !groups.some((g) => g.key === listProject)) listProject = '';
  const sel = $('#list-project');
  sel.hidden = groups.length < 2 && !listProject;
  const html = `<option value="">All projects</option>${groups.map((g) => `<option value="${esc(g.key)}">${esc(g.label)} (${g.agents.length})</option>`).join('')}`;
  if (sel.dataset.html !== html) {
    sel.innerHTML = html;
    sel.dataset.html = html;
  }
  sel.value = listProject;
}

function renderList() {
  if (dragging) return void (listStale = true);
  const waiting = [...agents.values()].filter((a) => a.runtime.attention).length;
  computerUi.title(waiting);
  syncNextWaiting();
  // "@cc" shows one project; any other text also matches shortcuts.
  const at = filterText.startsWith('@') ? filterText.slice(1) : null;
  renderProjectPicker([...agents.values()]);
  const list = [...agents.values()].filter((a) =>
    listRunning && !a.runtime.running
      ? false
      : listProject && (a.projectInfo?.key ?? 'other') !== listProject
      ? false
      : !filterText
      ? true
      : at !== null
        ? (a.projectInfo?.shortcut ?? '') === at || (at && (a.projectInfo?.shortcut ?? '').startsWith(at))
        : `${a.name} ${a.intent} ${a.repo ?? ''} ${a.workdir ?? ''} ${a.id} ${a.projectInfo?.name ?? ''} ${a.projectInfo?.shortcut ?? ''}`
            .toLowerCase()
            .includes(filterText),
  );
  // The open agent, and agents with an open session, stay in the list even when they're older.
  const since = recent.on ? Date.now() - recent.days * 86_400_000 : 0;
  const shown = since ? list.filter((a) => a.id === selectedId || rank(a) < 3 || (Date.parse(a.createdAt) || 0) >= since) : list;
  const hidden = list.length - shown.length;
  $('#recent-bar').hidden = agents.size === 0;
  $('#recent-on').checked = recent.on;
  $('#recent-hidden').innerHTML = hidden ? `${hidden} older ${hidden === 1 ? 'agent' : 'agents'} hidden · <button class="link" id="recent-off">Show all</button>` : '';
  $('#empty').hidden = agents.size > 0;

  const all = [...agents.values()];
  const projects = new Set(all.map((a) => a.projectInfo?.key ?? 'other')).size;
  const running = all.filter((a) => a.runtime.running).length;
  const open = all.filter((a) => a.runtime.running && a.kind !== 'assistant').length;
  $('#counts').innerHTML = agents.size
    ? `<span title="Projects">${projects} project${projects === 1 ? '' : 's'}</span><span>${agents.size} agents</span><button class="link count-running${listRunning ? ' active' : ''}" id="running-btn" aria-pressed="${listRunning}" title="${listRunning ? 'Showing only agents whose session is open. Click to show all' : 'Show only the agents whose session is open'}">${running} running${listRunning ? ' ✕' : ''}</button>
       ${waiting ? `<span class="fail">${waiting} need${waiting === 1 ? 's' : ''} input</span>` : ''}
       <span class="spacer"></span><button class="link" id="import-btn" title="Continue Claude sessions you started in a terminal or the Claude desktop app on this machine">Import</button>${open ? `<button class="link" id="close-all-btn" title="Close every open agent session (the assistant's stays); they resume when you open them">Close all</button>` : ''}<button class="link" id="flush-btn" title="Save session IDs, terminal scrollback and state to disk now (also automatic every 30s)">Save now</button>`
    : '';

  // Every agent a project has, also the ones a filter hides.
  const totals = new Map();
  for (const a of all) totals.set(a.projectInfo?.key ?? 'other', (totals.get(a.projectInfo?.key ?? 'other') ?? 0) + 1);

  $('#list-order').value = listOrder;
  if (listOrder !== 'project') return void morph($('#agent-list'), orderedAgents(shown).map((a) => agentItem(a, { project: true })).join(''));
  morph($('#agent-list'), projectGroups(shown)
    .map((g) => {
      const total = totals.get(g.key) ?? g.agents.length;
      const n = g.agents.length;
      // While filtering, show every match; otherwise respect collapsed projects.
      const open = filterText || listRunning || !collapsed.has(g.key) || g.agents.some((a) => a.id === selectedId);
      return `<li class="project ${open ? 'open' : ''}" style="--ph:${projectHue(g.name)}" data-key="${esc(g.key)}" data-move="${esc(dropRef(g))}">
        <button class="project-head" data-toggle="${esc(g.key)}" aria-expanded="${open}" title="${esc(g.full || g.name)}">
          <span class="caret">${open ? '▾' : '▸'}</span>
          ${g.shortcut ? `<span class="shortcut" data-rename="${esc(g.shortcut)}" title="Shortcut: type @${esc(g.shortcut)} to filter, or use it as the project when adding agents (click to rename)">${esc(g.shortcut)}</span>` : ''}
          <span class="pname">${esc(g.label)}</span>
          ${g.shortcut ? `<span class="pready" data-ready-project="${esc(g.shortcut)}" title="Ready worktrees: a setup command for new agents' worktrees, and one kept ready">⚙</span>` : ''}
          <span class="pcounts">
            ${g.top <= 1 ? prioChip(g.top) : ''}
            ${g.waiting ? `<span class="pill attention" title="needs input">${g.waiting}</span>` : ''}
            ${g.running ? `<span class="prun" title="${g.running} running">● ${g.running}</span>` : ''}
            <span class="pcount" title="${total} agent${total === 1 ? '' : 's'} in this project${n < total ? `, ${n} shown` : ''}">${n < total ? `${n} of ${total}` : total} agent${total === 1 ? '' : 's'}</span>
          </span>
        </button>
        ${open ? `<ul class="project-agents">${g.agents.map(agentItem).join('')}</ul>` : ''}
      </li>`;
    })
    .join(''));
}

// ------------------------------------------------------------------ backlog

const ITEM_ACTIONS = {
  queued: [['up', '▲', 'Move up'], ['down', '▼', 'Move down'], ['start', 'Start now', 'Start now, even if the project is at its limit'], ['cancel', 'Cancel', '']],
  active: [['open', 'Open', 'Open its agent'], ['accept', 'Done', 'Mark done now'], ['cancel', 'Cancel', '']],
  review: [['accept', 'Accept', 'Accept the work: done'], ['ship', 'Ship it', 'Commit, push and open its pull request (and merge it, at the Merge autopilot level)'], ['reopen', 'Reopen', 'Send it back to the same agent with a note'], ['open', 'Open', 'Open its agent']],
  blocked: [['start', 'Retry', 'Retry the agent'], ['open', 'Open', 'Open its agent'], ['cancel', 'Cancel', '']],
  done: [['reopen', 'Reopen', ''], ['open', 'Open', ''], ['remove', '✕', 'Remove from the list']],
  cancelled: [['remove', '✕', 'Remove from the list']],
};

function renderBacklog() {
  const open = backlogState.items.filter((i) => ['queued', 'active', 'review', 'blocked'].includes(i.status));
  const review = backlogState.items.filter((i) => i.status === 'review').length;
  $('#backlog-count').textContent = open.length ? String(open.length) : '';
  $('#backlog-count').className = `badge ${review ? 'attention' : ''}`;
  if (sideTab !== 'backlog') return;

  const items = backlogState.items.filter((i) => showCompleted || !['done', 'cancelled'].includes(i.status));
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.projectKey)) groups.set(it.projectKey, { key: it.projectKey, name: it.projectName, items: [] });
    groups.get(it.projectKey).items.push(it);
  }
  const proj = Object.fromEntries(backlogState.projects.map((p) => [p.key, p]));
  const count = (s) => backlogState.items.filter((i) => i.status === s).length;
  morph($('#backlog-view'), `
    <div class="counts">
      <span>${count('queued')} queued</span><span>${count('active')} active</span>
      ${count('review') ? `<span class="fail">${count('review')} to review</span>` : '<span>0 to review</span>'}
      <span class="spacer"></span>
      <button class="link" data-bl="toggle-run" title="${backlogState.autoRun ? 'Stop starting new items (running ones continue)' : 'Start picking up queued items again'}">${backlogState.autoRun ? '⏸ Pause' : '▶ Resume'}</button>
      <button class="link" data-bl="add">+ Add</button>
      <button class="link" data-bl="playbooks" title="Saved requests you run again, by hand or on a schedule">Playbooks</button>
    </div>
    ${!backlogState.autoRun ? '<p class="hint bl-paused">Paused: queued items wait until you resume.</p>' : ''}
    ${goalsUi.html()}
    ${bigUi.html()}
    ${items.length
      ? `<ul class="agent-list">${[...groups.values()]
          .map((g) => {
            const p = proj[g.key] ?? { limit: backlogState.defaultLimit };
            return `<li class="project open">
              <div class="project-head bl-head">
                ${p.shortcut ? `<span class="shortcut">${esc(p.shortcut)}</span>` : ''}
                <span class="pname">${esc(g.name)}</span>
                <button class="link" data-bl="limit" data-project="${esc(g.key)}" data-name="${esc(g.name)}" title="How many items of this project agents work on at once">${p.limit} at a time ✎</button>
                <label class="bl-autopilot" title="${esc(AUTOPILOT_HINT)}">🛫 <select aria-label="Autopilot" data-bl-autopilot="${esc(g.key)}">${Object.entries(AUTOPILOT_LEVELS).map(([v, l]) => `<option value="${v}" ${(p.autopilot ?? 'off') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${(p.autopilot ?? 'off') !== 'off' ? ` <select aria-label="Ships at" title="${esc(TARGET_HINT)}" data-bl-target="${esc(g.key)}">${AUTOPILOT_TARGETS.map((n) => `<option value="${n}" ${(p.target ?? 0) === n ? 'selected' : ''}>${n ? `at ${n}+` : 'when ready'}</option>`).join('')}</select>` : ''}</label>
              </div>
              <ul class="project-agents">${g.items.map(itemRow).join('')}</ul>
            </li>`;
          })
          .join('')}</ul>`
      : `<div class="empty"><p>The backlog is empty.</p><p>Add asks with <b>+ Add</b> (or <b>+ New agents</b> → Queue in backlog). Agents pick them up one by one, ${backlogState.defaultLimit} at a time per project, until each is done.</p></div>`}
    <p class="hint bl-foot"><label><input type="checkbox" data-bl="completed" ${showCompleted ? 'checked' : ''}/> Show done and cancelled</label></p>`);
}

const AUTOPILOT_LEVELS = { off: 'Off', pr: 'Open PRs', merge: 'Merge' };
const AUTOPILOT_HINT = 'When an item is done and its review scorecard says ready: Open PRs commits, pushes and opens the pull request; Merge also merges it once checks pass. Not-ready work goes back to the agent; anything else waits for you in the inbox.';
const AUTOPILOT_TARGETS = [0, 80, 85, 90, 95];
const TARGET_HINT = 'When it ships. At a score: work goes back to its agent to improve until the scorecard says ready and rates it at least that, a few times at most, stopping early when a try no longer raises the score.';
const AUTOPILOT_STATE = { queued: 'going ahead', scoring: 'scoring the changes', shipping: 'opening the pull request', pr: 'pull request open', landing: 'waiting for checks to merge', merging: 'merging', returned: 'sent back to the agent', held: 'waiting for you', merged: 'merged' };
/** Where autopilot stands on an item, under it in the backlog. */
function autopilotLine(it) {
  const ap = it.autopilot;
  if (!ap?.state || !['review', 'active', 'done'].includes(it.status) || (it.status === 'active' && ap.state !== 'returned')) return '';
  const pr = ap.pr ? ` <a href="${esc(ap.pr)}" target="_blank" rel="noopener">#${esc(ap.pr.split('/').pop())} ↗</a>` : '';
  const trail = ap.scores?.length > (ap.state === 'returned' ? 1 : 0) ? ` · scores ${ap.scores.map((n) => n ?? '?').join(' → ')}` : '';
  return `<p class="hint bl-ai bl-ap ${ap.state === 'held' ? 'held' : ''}">🛫 Autopilot: ${AUTOPILOT_STATE[ap.state] ?? esc(ap.state)}${pr}${ap.note ? ` · ${esc(ap.note)}` : ''}${trail}</p>`;
}

function itemRow(it) {
  const a = it.agent;
  const st = it.status === 'active' && a?.attention ? 'attention' : it.status;
  return `<li class="agent bl-item ${it.status}" data-item="${it.id}">
    <div class="line1">
      <button class="prio p${it.priority}" data-bl="prio" title="Priority (click to change)">P${it.priority}</button>
      <span class="name">${esc(it.title)}</span>
      <span class="pill ${st === 'review' ? 'waiting' : st === 'active' ? 'working' : st}">${st === 'attention' ? 'needs input' : st}</span>
    </div>
    <div class="meta">
      <span class="mono">${it.id}</span>
      ${a ? `<span>agent <a href="#${a.id}" data-bl="open">${esc(a.name)}</a>${a.briefStatus ? ` · brief: ${esc(a.briefStatus)}` : ''}</span>` : ''}
      ${it.base ? `<span>⎇ from ${esc(it.base)}</span>` : ''}
      ${['review', 'active'].includes(it.status) ? scoreChip(agents.get(it.agentId), esc) : ''}
      ${it.doneAt ? `<span>done ${ago(it.doneAt)}</span>` : it.reviewAt ? `<span>ready ${ago(it.reviewAt)}</span>` : it.startedAt ? `<span>started ${ago(it.startedAt)}</span>` : `<span>added ${ago(it.createdAt)}</span>`}
    </div>
    ${autopilotLine(it)}
    ${it.spilled && it.status !== 'done' ? `<p class="hint">Started on ${esc(it.spilled.to)}: ${esc(it.spilled.from)} was held for new work at its usage limit</p>` : ''}
    ${it.status === 'queued' && it.aiHold ? `<p class="hint bl-ai">🤖 Waits for <b>${esc(it.aiHold.afterTitle)}</b>${it.aiHold.reason ? `: ${esc(it.aiHold.reason)}` : ''}</p>` : ''}
    ${it.status === 'queued' && it.aiSplit ? `<div class="hint bl-ai">🤖 Could be split${it.aiSplit.reason ? ` (${esc(it.aiSplit.reason)})` : ''}:<ul>${it.aiSplit.parts.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <button class="small" data-bl="split">Split into ${it.aiSplit.parts.length}</button> <button class="small ghost" data-bl="keep-whole">Keep whole</button></div>` : ''}
    <div class="bl-actions">${(ITEM_ACTIONS[it.status] ?? []).filter(([act]) => act !== 'ship' || !['pr', 'landing', 'merging', 'shipping'].includes(it.autopilot?.state)).map(([act, label, title]) => `<button class="small" data-bl="${act}" title="${esc(title)}">${label}</button>`).join('')}${it.status === 'review' ? improveHtml(agents.get(it.agentId)).replace('small primary', 'small') : ''}</div>
  </li>`;
}

function showTab(tab) {
  sideTab = tab;
  for (const b of document.querySelectorAll('.side-tab')) b.classList.toggle('active', b.dataset.tab === tab);
  $('#agents-view').hidden = tab !== 'agents';
  $('#backlog-view').hidden = tab !== 'backlog';
  $('#inbox-view').hidden = tab !== 'inbox';
  $('#land-view').hidden = tab !== 'land';
  $('#built-view').hidden = tab !== 'built';
  if (tab === 'built') builtUi.load();
  if (tab === 'inbox') loadJudge();
  if (tab === 'land') landUi.load();
  renderBacklog();
  renderInbox();
}
for (const b of document.querySelectorAll('.side-tab')) b.onclick = () => showTab(b.dataset.tab);

$('#backlog-view').addEventListener('change', (e) => {
  const tkey = e.target.dataset?.blTarget;
  if (tkey) {
    const n = Number(e.target.value);
    return act(() => api('POST', '/backlog/settings', { project: tkey, target: n || null }), n ? `Autopilot ships at ${n}/100 or more` : 'Autopilot ships when the scorecard says ready');
  }
  const key = e.target.dataset?.blAutopilot;
  if (!key) return;
  const level = e.target.value;
  act(() => api('POST', '/backlog/settings', { project: key, autopilot: level }), level === 'off' ? 'Autopilot off' : `Autopilot: ${AUTOPILOT_LEVELS[level]}`);
});
$('#backlog-view').addEventListener('click', async (e) => {
  if (e.target.closest('[data-goal-act]')) return goalsUi.onClick(e);
  if (e.target.closest('[data-big-act]')) return bigUi.onClick(e);
  const el = e.target.closest('[data-bl]');
  if (!el) return;
  const what = el.dataset.bl;
  const id = el.closest('[data-item]')?.dataset.item;
  const it = backlogState.items.find((x) => x.id === id);
  if (what === 'completed') {
    showCompleted = el.checked;
    return renderBacklog();
  }
  e.preventDefault();
  const blApi = (method, route, body) => act(() => api(method, route, body));
  switch (what) {
    case 'toggle-run':
      return blApi('POST', '/backlog/settings', { autoRun: !backlogState.autoRun });
    case 'add':
      return openNewDialog('backlog');
    case 'playbooks':
      return playbooksUi.open();
    case 'limit': {
      const n = prompt(`How many "${el.dataset.name}" items should agents work on at once?`, el.textContent.split(' ')[0]);
      if (n === null) return;
      return blApi('POST', '/backlog/settings', { project: el.dataset.project, limit: Number(n) });
    }
    case 'prio':
      return blApi('PATCH', `/backlog/${id}`, { priority: (it.priority + 1) % 4 });
    case 'up':
    case 'down':
      return blApi('POST', `/backlog/${id}/move`, { where: what });
    case 'start':
      return blApi('POST', `/backlog/${id}/start`);
    case 'accept':
      return blApi('POST', `/backlog/${id}/accept`);
    case 'reopen': {
      const note = prompt('What still needs doing? (sent to the same agent)', '');
      if (note === null) return;
      return blApi('POST', `/backlog/${id}/reopen`, { note });
    }
    case 'cancel':
      if (!confirm('Cancel this item? Its agent (if any) keeps its session; close or delete it separately.')) return;
      return blApi('POST', `/backlog/${id}/cancel`);
    case 'remove':
      return blApi('DELETE', `/backlog/${id}`);
    case 'split':
      return blApi('POST', `/backlog/${id}/split`, { parts: it.aiSplit.parts });
    case 'keep-whole':
      return blApi('POST', `/backlog/${id}/keep-whole`);
    case 'ship':
      return act(() => api('POST', `/backlog/${id}/ship`), 'Shipping: opening its pull request');
    case 'open': {
      const agentId = it?.agent?.id;
      if (!agentId) return;
      showTab('agents');
      return select(agentId);
    }
  }
});

// ------------------------------------------------------------------ needs you (inbox)

/** Small markers in the agent list: stuck, overlapping, asking, racing, forked. */
function flags(a) {
  const q = (a.questions ?? []).filter((x) => !x.answer).length;
  return [
    a.stuck?.length ? `<span class="flag warn" title="May be stuck: ${esc(a.stuck[0].title)}">↻</span>` : '',
    a.conflicts?.length ? `<span class="flag warn" title="Changes the same files or features as ${esc(a.conflicts.map((c) => c.agent.name).join(', '))}">⚔</span>` : '',
    a.archBreaks?.breaks?.length ? `<span class="flag warn" title="${esc(`Its changes break architecture rules: ${a.archBreaks.breaks.map((b) => b.name).join(', ')}. It was told.`)}">⛔</span>` : '',
    q ? `<span class="flag ask" title="${q} open question${q > 1 ? 's' : ''}">?${q > 1 ? q : ''}</span>` : '',
    a.raceId ? `<span class="flag" title="Race attempt${a.variant?.label ? `: ${esc(a.variant.label)}` : ''}">🏁</span>` : '',
    a.team ? `<span class="flag role" title="Team ${esc(teams.get(a.team.id)?.name ?? '')}: ${esc(teamRole(a))}">👥 ${esc(teamRole(a))}${a.team.n && teams.get(a.team.id)?.settings.critics > 1 ? ` ${a.team.n}` : ''}</span>` : '',
    a.forkOf ? `<span class="flag" title="Fork of ${esc(a.forkOf.name)}">⑂</span>` : '',
  ].join('');
}

const TRIAGED = { now: 'sent (AI: urgent)', digest: 'held for the digest', skip: 'dropped by the AI judge' };
// Engines a limited agent can carry on with (installed ones), loaded once when a limit card shows.
let limitEngines = null;
function loadLimitEngines() {
  limitEngines = [];
  api('GET', '/engines')
    .then((list) => {
      limitEngines = list;
      renderInbox();
    })
    .catch(() => (limitEngines = null));
}
// Secrets kept (vault.js): names and who may read them, never values; for the inbox's secret asks.
let vaultState = [];
let vaultKept = 'the keychain';
async function loadVault() {
  try {
    const r = await api('GET', '/vault');
    vaultState = r.secrets;
    vaultKept = r.kept;
  } catch {}
}
loadVault();
const shareUi = initShare({ api, esc, toast });
const talkUi = initTalk({ api, esc, toast, nameOf: (id) => agents.get(id)?.name ?? 'Agent' });
const vaultUi = initVault({ api, esc, ago, toast, onChange: () => loadVault().then(renderInbox) });
$('#vault-btn').onclick = () => vaultUi.open();
// Cloud runs (cloud.js): the screen, and a card in the inbox when one finishes.
const cloudUi = initCloud({ api, esc, ago, toast, projects: () => projectsState });
$('#cloud-btn').onclick = () => cloudUi.open();
// Time for thinking (thinking.js): the system design, focus blocks, and judgement apart from chores.
const designUi = initDesign({ api, esc, ago, toast, md, projects: () => projectsState });
$('#design-btn').onclick = () => designUi.open();
initFocus({ api, esc, toast, $, onChange: (s) => ((focusState = s), renderInbox()) });
let inboxClass = 'all'; // all | judgement | chore
// Adapt: suggestions from what is new in working with agents (src/adapt.js), as cards in the inbox.
let adaptState = { open: [] };
const adaptUi = initAdapt({ api, esc, ago, toast, onChange: (v) => ((adaptState = v), renderInbox()) });
$('#adapt-btn').onclick = () => adaptUi.open();
// Learning: lessons that did better in practice, to teach the agents or not (src/learning.js).
let learningReady = [];
const learningNeeds = () => learningReady.map((s) => ({ a: { id: 'learning', name: s.repo, priority: 3 }, kind: 'learning', key: `learning:${s.lesson.id}`, s }));
api('GET', '/learning/ready').then((v) => ((learningReady = v), renderInbox()), () => {});
const adaptNeeds = () => adaptState.open.map((s) => ({ a: { id: 'adapt', name: s.trend.title, priority: 3 }, kind: 'adapt', key: `adapt:${s.id}`, s }));
const loadCloud = () => cloudUi.load().then((list) => ((cloudRuns = list), renderInbox()), () => {});
loadCloud();
setInterval(loadCloud, 60_000);
const NEED_ORDER = { learning: 2, cloud: 2, secret: 1, approval: 0, prompt: 0, limit: 1, waiting: 1, plan: 1, memo: 1, prototype: 1, behavior: 1, behaviorrun: 2, firstuse: 2, acceptance: 1, question: 1, team: 1, rule: 2, auto: 2, review: 2, prereview: 2, autopilot: 2, stuck: 3, conflict: 4, reminder: 5, close: 5, repeat: 5, update: 4 , idea: 2, skill: 4, skilldrift: 5, adapt: 5 };
/** What an agent needs from the user. `both`: overlaps on both agents (detail), else only the one that should rebase (inbox). */
function needsFor(a, { both = false } = {}) {
  const items = [];
  if (a.runtime.attention) items.push({ a, kind: 'prompt', key: `prompt:${a.id}` });
  if (a.runtime.limited) items.push({ a, kind: 'limit', key: `limit:${a.id}` });
  if (a.runtime.waiting) items.push({ a, kind: 'waiting', key: `waiting:${a.id}` });
  items.push(...memoNeeds(a), ...behaviorNeeds(a), ...firstUseNeeds(a));
  if (acceptanceWaits(a)) items.push({ a, kind: 'acceptance', key: `acceptance:${a.id}` });
  if (a.planReview?.status === 'review') items.push({ a, kind: 'plan', key: `plan:${a.id}` });
  if (a.aiReview?.verdict && !a.aiReview.seen) items.push({ a, kind: 'review', key: `review:${a.id}` });
  if (['stalled', 'error'].includes(a.preReview?.status)) items.push({ a, kind: 'prereview', key: `prereview:${a.id}` });
  for (const q of a.questions ?? []) if (!q.answer) items.push({ a, kind: 'question', key: `q:${a.id}:${q.id}`, q });
  items.push(...autonomyNeeds(a));
  // Read as possibly worth protecting, and not decided by you yet (private.js).
  if (a.keptPrivate && a.keptPrivate.from !== 'you') items.push({ a, kind: 'idea', key: `idea:${a.id}` });
  for (const f of a.stuck ?? []) items.push({ a, kind: 'stuck', key: `stuck:${a.id}:${f.key}`, f });
  if (updateWaits(a)) items.push({ a, kind: 'update', key: `update:${a.id}` });
  if (a.followUp) items.push({ a, kind: a.followUp.kind === 'close' ? 'close' : 'reminder', key: `reminder:${a.id}`, r: a.followUp });
  for (const g of a.conflicts ?? []) if (both || g.mergeFirst !== a.id) items.push({ a, kind: 'conflict', key: `conflict:${a.id}:${g.agent.id}`, g });
  // A procedure it proposes keeping as a skill, not decided yet (skills.js).
  if (a.skillProposal && !a.skillProposal.decided) items.push({ a, kind: 'skill', key: `skill:${a.id}:${a.skillProposal.sig}`, p: a.skillProposal });
  // Notes people left on its shared page (pagenotes.js): sent to it only when you say.
  const notes = (a.pageNotes ?? []).filter((n) => n.state === 'new');
  if (notes.length) items.push({ a, kind: 'pagenote', key: `pagenote:${a.id}:${notes.at(-1).id}`, notes });
  // A secret it asked for by name (vault.js): you give it, or say no.
  for (const s of a.secretAsks ?? []) items.push({ a, kind: 'secret', key: `secret:${a.id}:${s.name}`, s });
  return items;
}
/** Teams waiting on you (approved, or stuck on a disagreement), shown on the lead or the implementer. */
const teamOwner = (t) => t.members.find((m) => ['lead', 'implementer', 'builder'].includes(m.role))?.id;
function teamNeeds() {
  return [...teams.values()]
    .filter((t) => ['ready', 'blocked', 'plan-ready'].includes(t.stage) && agents.has(teamOwner(t)))
    .map((t) => ({ a: agents.get(teamOwner(t)), kind: 'team', key: `team:${t.id}`, t }));
}
/** Tools that built agents (agentkit) wait to run until someone approves. */
function approvalNeeds() {
  return builtReports.flatMap((r) => r.pending.map((p) => ({ a: { id: r.key, name: r.title, priority: 1 }, kind: 'approval', key: `approval:${r.key}:${p.id}`, r, p })));
}
/** The repo a rule belongs to, short: its last two path parts. */
const repoLabel = (k) => (k === '*' ? 'every repo' : String(k).replace(/^dir:/, '').split('/').filter(Boolean).slice(-2).join('/'));
/** Commands you keep allowing in a repo, offered as a standing rule. */
function ruleNeeds() {
  return rulesState.suggestions.map((r) => ({ a: { id: 'rules', name: repoLabel(r.repo), priority: 2 }, kind: 'rule', key: `rule:${r.repo}:${r.rule}`, r }));
}
/** Backlog work autopilot held for you. */
function autopilotNeeds() {
  return backlogState.items
    .filter((it) => it.status === 'review' && it.autopilot?.state === 'held' && it.autopilot.round === it.reviewAt)
    .map((it) => ({ a: { id: it.agentId ?? '', name: it.agent?.name ?? it.projectName, priority: it.priority }, kind: 'autopilot', key: `autopilot:${it.id}`, it }));
}
/** Requests you keep making, offered as a playbook. */
function repeatNeeds() {
  return repeatsState.suggestions.map((r) => ({ a: { id: 'repeats', name: r.projects.join(', ') || 'Requests', priority: 3 }, kind: 'repeat', key: `repeat:${r.key}`, r }));
}
/** Skills that name what is gone from their project, or have a newer version. */
function skillDriftNeeds() {
  return skillDriftState.map((d) => ({ a: { id: 'skills', name: d.placeLabel, priority: 3 }, kind: 'skilldrift', key: `skilldrift:${d.id}`, d }));
}
/** Cloud runs that finished and you haven't looked at (cloud.js). */
function cloudNeeds() {
  return cloudRuns.filter((r) => ['completed', 'failed', 'cancelled'].includes(r.status) && !r.seen).map((r) => ({ a: { id: `cloud-${r.id}`, name: `☁ ${r.slug}`, priority: 2 }, kind: 'cloud', key: `cloud:${r.id}`, r }));
}
function inboxItems() {
  return [...cloudNeeds(), ...approvalNeeds(), ...[...agents.values()].flatMap((a) => needsFor(a)), ...teamNeeds(), ...ruleNeeds(), ...autopilotNeeds(), ...repeatNeeds(), ...skillDriftNeeds(), ...adaptNeeds(), ...learningNeeds()]
    .sort((x, y) => NEED_ORDER[x.kind] - NEED_ORDER[y.kind] || (x.a.priority ?? 2) - (y.a.priority ?? 2));
}

const NEED_LABEL = { learning: 'Teach the agents?', cloud: 'Cloud run', secret: 'Secret', update: 'Update to send', limit: 'Limit', reminder: 'Follow up', close: 'Close session?', repeat: 'Make it a playbook?', skill: 'Skill proposal', pagenote: 'Page notes', skilldrift: 'Skill out of date', adapt: 'Suggestion', autopilot: 'Autopilot held', rule: 'Always allow?', approval: 'Approval', team: 'Team', prompt: 'Needs input', waiting: 'Waiting on you', memo: 'Memo', prototype: 'Prototype', behavior: 'Behavior', behaviorrun: 'Behavior checked', firstuse: 'First use', acceptance: 'Done means', auto: 'Done for you', plan: 'Plan review', question: 'Question', review: 'AI review', prereview: 'Not approved', stuck: 'Stuck?', conflict: 'Overlap' , idea: 'Possibly patentable' };
/** Why the AI judge thinks so, as a small tag. */
const aiTag = (confidence, what = 'AI') => `<span class="tag ai" title="Judged by a model from the agent's activity; your reactions tune later calls">🤖 ${what}${confidence != null ? ` ${Math.round(confidence * 100)}%` : ''}</span>`;
/** What a permission prompt asks about: the command, file or tool. */
const toolLine = (t) => (t.name === 'Bash' ? `Wants to run <code>${esc(t.text)}</code>` : `Wants to use ${esc(t.name)}${t.text ? ` <code>${esc(t.text)}</code>` : ''}`);
/** Agents waiting on the same command, answered together. */
function promptGroups(items) {
  const groups = new Map();
  for (const it of items) {
    const p = it.kind === 'prompt' && it.a.runtime.prompt;
    if (!p?.tool || p.choices?.[0]?.key !== '1' || !/^yes\b/i.test(p.choices[0].label)) continue;
    const k = `${p.tool.name}\0${p.tool.text}`;
    (groups.get(k) ?? groups.set(k, []).get(k)).push(it);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
function groupCard(g) {
  const t = g[0].a.runtime.prompt.tool;
  const names = g.map((it) => `<a href="#${it.a.id}" data-goto="${it.a.id}">${esc(it.a.name)}</a>`).join(', ');
  return `<div class="need prompt group" data-need="group:${esc(g.map((it) => it.a.id).join(','))}" data-agents="${esc(g.map((it) => it.a.id).join(','))}">
    <div class="need-head"><span class="need-kind prompt">${g.length} agents</span></div>
    <p class="need-title">${toolLine(t)}</p><p class="hint">${names}</p>
    <div class="need-actions"><button class="small primary" data-ib="yes-all">Yes to all ${g.length}</button></div></div>`;
}
const FOLLOW_UP = "Where are you on this? Carry on with the next step, or update the brief with what's left and what's blocking you.";
function needCard(it, { inDetail = false } = {}) {
  const { a } = it;
  const who = inDetail
    ? ''
    : it.kind === 'approval'
    ? `<a href="#" class="need-agent" data-ib="built-open">⚙ ${esc(a.name)}</a> <span class="hint">${esc(it.r.host)}</span>`
    : it.kind === 'rule'
    ? `<span class="need-agent" title="${esc(it.r.repo)}">${esc(a.name)}</span>`
    : it.kind === 'adapt'
    ? '<span class="hint">Adapt</span>'
    : it.kind === 'learning'
    ? '<span class="hint">Learning</span>'
    : it.kind === 'repeat' || it.kind === 'skilldrift'
    ? `<span class="need-agent">${esc(a.name)}</span>`
    : `<a href="#${a.id}" class="need-agent" data-goto="${a.id}">${prioChip(a.priority ?? 2)}${esc(a.name)}</a>${a.projectInfo?.name ? ` <span class="hint">${esc(a.projectInfo.name)}</span>` : ''}`;
  const head = `<div class="need-head"><span class="need-kind ${it.kind}">${NEED_LABEL[it.kind]}</span>${who}</div>`;
  const draft = (k, fallback = '') => esc(needDrafts.get(`${it.key}:${k}`) ?? fallback);
  let body = '';
  if (it.kind === 'approval') {
    const p = it.p;
    body = `<p class="need-title">Wants to run <code>${esc(p.tool)}</code> <span class="hint">asked ${ago(p.at)}</span></p>
      <pre class="need-input">${esc(JSON.stringify(p.input, null, 2).slice(0, 1500))}</pre>
      <div class="need-actions"><button class="small primary" data-ib="approve" data-allow="1">Approve</button><button class="small" data-ib="approve">Deny</button>${it.r.chat ? `<a class="button small ghost" href="${esc(it.r.chat)}" target="_blank" rel="noopener">Its chat ↗</a>` : ''}</div>`;
  } else if (it.kind === 'repeat') {
    const r = it.r;
    body = `<p class="need-title">You've asked for this ${r.count} times: <code>${esc(r.intent)}</code></p>
      <ul class="need-files">${r.examples.map((x) => `<li>${esc(x.length > 140 ? `${x.slice(0, 140)}…` : x)}</li>`).join('')}</ul>
      <p class="hint">Save it as a playbook to run it again in one click, or on a schedule.</p>
      <div class="need-actions"><button class="small primary" data-ib="repeat-save">Save as playbook…</button><button class="small" data-ib="repeat-dismiss">Not now</button></div>`;
  } else if (it.kind === 'learning') {
    body = learningNeedHtml(it, { esc });
  } else if (it.kind === 'adapt') {
    body = suggestionHtml(it.s, esc, { draft: needDrafts.get(`${it.key}:note`) ?? '', key: it.key });
  } else if (it.kind === 'cloud') {
    const r = it.r;
    body = `<p class="need-title">${r.status === 'completed' ? 'Finished in the cloud' : r.status === 'cancelled' ? 'Cancelled in the cloud' : 'Failed in the cloud'}${r.outcome ? ` (${esc(r.outcome)})` : ''}: ${esc(r.intent.length > 140 ? `${r.intent.slice(0, 140)}…` : r.intent)}</p>
      <p class="hint">${r.pr ? `<a href="${esc(r.pr)}" target="_blank" rel="noopener">Its pull request</a>` : esc(r.result ?? 'No pull request')}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">The run</a>` : ''}</p>
      <div class="need-actions">${['completed', 'failed'].includes(r.status) && !r.continuedBy ? '<button class="small primary" data-ib="cloud-continue">Continue here</button>' : ''}<button class="small" data-ib="cloud-seen">OK</button></div>`;
  } else if (it.kind === 'secret') {
    const s = it.s;
    const kept = vaultState.find((x) => x.name === s.name)?.hasValue;
    const project = a.projectInfo?.name;
    body = `<p class="need-title">Asks for the secret <code>${esc(s.name)}</code></p>
      <p class="hint">${s.why ? `For: ${esc(s.why)}. ` : ''}It reads it inside its commands as <code>$(agentmgr secret get ${esc(s.name)})</code>, on this computer only; it is kept in ${esc(vaultKept)}, never in the repository or the chat.</p>
      ${kept ? `<p class="hint">You already keep ${esc(s.name)}.</p>` : `<label class="secret-value">Value <input type="password" data-secret-value data-draft="${esc(it.key)}:value" value="${draft('value')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste or type it"></label>`}
      <div class="need-actions"><button class="small primary" data-ib="secret-agent">Allow for this agent</button>${project ? `<button class="small" data-ib="secret-project" title="Every agent in ${esc(project)}, now and later">Allow for ${esc(project)}</button>` : ''}<button class="small" data-ib="secret-no">No</button></div>`;
  } else if (it.kind === 'pagenote') {
    const n = it.notes.length;
    const where = (x) => (x.selector ? `${esc(x.tag || 'element')}${x.text ? ` “${esc(x.text.length > 60 ? `${x.text.slice(0, 60)}…` : x.text)}”` : ''}` : 'the whole page');
    body = `<p class="need-title">${n} note${n === 1 ? '' : 's'} on its shared page</p>
      <p class="hint">Left with 💬 Note by people you shared the link with. Anyone with the link can write one, so read them before the agent does.</p>
      <ul class="pn-list">${it.notes.map((x) => `<li><label class="check"><input type="checkbox" data-pn="${esc(x.id)}" checked /> <span><span class="hint"><code>${esc(x.path)}</code> · ${where(x)}${x.name ? ` · ${esc(x.name)}` : ''}</span><br>${esc(x.note)}</span></label></li>`).join('')}</ul>
      <div class="need-actions"><button class="small primary" data-ib="pagenote-send" title="Typed into its session, with where each note points">Send to the agent</button><button class="small" data-ib="pagenote-dismiss">Dismiss</button></div>`;
  } else if (it.kind === 'skill') {
    const p = it.p;
    const c = p.check ?? {};
    const places = c.places ?? ['project', 'personal'];
    const mine = places.includes('project') ? p.project?.name : null;
    const yours = places.includes('personal');
    const pr = mine && c.via === 'pr';
    const where = mine ? (pr ? `a pull request to ${esc(mine)}` : `${esc(mine)} (a file in the repository, to commit)`) : 'your own skills';
    body = `<p class="need-title">Proposed skill: <b>${esc(p.folder)}</b></p>
      <p class="hint">${p.description ? `Use when: ${esc(p.description)}` : 'No description of when to use it.'}</p>
      ${p.changed ? `<p class="hint">Changes: ${esc(p.changed)}</p>` : ''}
      <pre class="need-input skill-steps">${esc(p.body)}</pre>
      ${c.secrets?.length ? `<p class="hint warn">Contains what looks like ${esc(c.secrets.join(', '))}. It can't be added until that is removed; ask the agent to remove it.</p>` : ''}
      ${c.drift?.length ? `<p class="hint warn">References not found in the project: ${c.drift.slice(0, 4).map((x) => `<code>${esc(x.ref)}</code> (${esc(x.why)})`).join(', ')}${c.drift.length > 4 ? ` and ${c.drift.length - 4} more` : ''}.</p>` : ''}
      ${c.existing ? `<p class="hint">Replaces the existing skill <b>${esc(c.existing.id)}</b>.</p>` : ''}
      ${!mine && !yours ? '<p class="hint warn">The skill policy allows no place to add it.</p>' : `<p class="hint">Saved as <code>.claude/skills/${esc(p.folder)}/SKILL.md</code> in ${where}. Review the steps before adding: agents follow them.</p>`}
      <div class="need-actions">${mine && yours ? `<select data-skill-to aria-label="Where to add it"><option value="">This project (${esc(mine)})${pr ? ': pull request' : ''}</option><option value="personal">Your own skills (every project)</option></select>` : ''}<label class="check"><input type="checkbox" data-skill-replace ${c.existing ? 'checked' : ''} /> Replace an existing skill with this name</label><button class="small primary" data-ib="skill-add" data-skill-place="${mine ? '' : 'personal'}" ${c.secrets?.length || (!mine && !yours) ? 'disabled' : ''}>${pr ? 'Open pull request' : 'Add skill'}</button><button class="small" data-ib="skill-dismiss">Dismiss</button></div>`;
  } else if (it.kind === 'skilldrift') {
    const d = it.d;
    // A pull request with a change to it is open: not a second one.
    const fixable = d.pending ? 0 : d.drift.filter((x) => x.to).length;
    const proj = d.place.startsWith('project:');
    body = `<p class="need-title"><b>${esc(d.name)}</b> ${d.drift.length ? 'references things no longer in the project' : 'has a newer version in its source repository'}</p>
      ${d.drift.length ? `<ul class="need-files">${d.drift.slice(0, 6).map((x) => `<li><code>${esc(x.ref)}</code> <span class="hint">${esc(x.why)}</span></li>`).join('')}${d.drift.length > 6 ? `<li class="hint">and ${d.drift.length - 6} more</li>` : ''}</ul>` : ''}
      ${d.newer ? `<p class="hint">${d.newer.gone ? 'It is no longer in its source repository.' : `A newer version is available${d.newer.latest ? ` (${esc(d.newer.latest)})` : ''}${d.edited ? '; updating replaces local edits' : ''}.`}</p>` : ''}
      ${d.pending ? `<p class="hint">A pull request with a change to it is open${d.pending.pr ? `: <a href="${esc(d.pending.pr)}" target="_blank" rel="noopener">${esc(d.pending.pr.replace(/^https:\/\/github\.com\//, ''))}</a>` : ` (${esc(d.pending.branch)})`}.</p>` : ''}
      <p class="hint">Agents that follow it may run commands or open files that no longer exist. ${fixable ? 'Renamed paths can be fixed automatically. ' : ''}${proj ? 'An agent can work out what is correct now and propose a corrected skill.' : 'Edit the skill, or ask an agent to propose a corrected one.'}</p>
      <div class="need-actions">${fixable ? `<button class="small primary" data-ib="skilldrift-fix">Fix ${fixable} renamed path${fixable === 1 ? '' : 's'}</button>` : ''}${d.drift.length && proj ? `<button class="small${fixable ? '' : ' primary'}" data-ib="skilldrift-agent">Ask an agent…</button>` : ''}<button class="small" data-ib="skilldrift-open">Open Skills</button><button class="small" data-ib="skilldrift-dismiss">Dismiss</button></div>`;
  } else if (it.kind === 'autopilot') {
    body = `<p class="need-title">${esc(it.it.title)}</p>
      <p class="hint">${esc(it.it.autopilot.note ?? '')}</p>
      <div class="need-actions"><button class="small primary" data-ib="ap-review">Review changes</button><button class="small" data-ib="ap-ship" title="Commit, push and open its pull request (and merge it, at the Merge level)">Ship it</button><button class="small" data-ib="ap-reopen">Send back…</button>${improveHtml(agents.get(it.it.agentId)).replace('small primary', 'small')}</div>`;
  } else if (it.kind === 'rule') {
    body = it.r.everywhere
      ? `<p class="need-title">You always allow <code>${esc(it.r.label)}</code> in ${it.r.n} repos. Allow it in every repo?</p>
      <p class="hint">Agents in any repo won't ask about it again. Remove it any time in Settings → Approval rules.</p>`
      : `<p class="need-title">You've allowed <code>${esc(it.r.label)}</code> ${it.r.n} times in this repo. Always allow it here?</p>
      <p class="hint">Agents in ${esc(a.name)} won't ask about it again. Remove it any time in Settings → Approval rules.</p>
      <div class="need-actions"><button class="small primary" data-ib="rule-accept">Always allow</button><button class="small" data-ib="rule-dismiss">Not now</button></div>`;
  } else if (it.kind === 'prompt') {
    const p = a.runtime.prompt;
    body = `${p?.tool ? `<p class="need-title">${toolLine(p.tool)}</p><p class="hint">${esc(p.question || a.runtime.attention)}</p>` : `<p class="need-title">${esc(p?.question || a.runtime.attention)}</p>`}
      <div class="need-actions">
        ${(p?.choices ?? []).map((c) => `<button class="small ${c.key === '1' || c.key === 'trust' ? 'primary' : ''}" data-ib="key" data-key="${esc(c.key)}"${c.hint ? ` title="${esc(c.hint)}"` : ''}>${/^\d$/.test(c.key) ? `${c.key}. ` : ''}${esc(c.label)}</button>`).join('')}
        ${(p?.choices ?? []).some((c) => c.key === 'esc') ? '' : '<button class="small" data-ib="key" data-key="esc" title="Escape">Esc</button>'}
        <button class="small ghost" data-ib="terminal">Open terminal</button>
      </div>`;
  } else if (it.kind === 'limit') {
    const l = a.runtime.limited;
    const when = l.resetAt ? new Date(l.resetAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : null;
    const others = (limitEngines ?? []).filter((e) => e.installed && e.id !== (a.engine ?? 'claude'));
    if (!limitEngines) loadLimitEngines();
    body = `<p class="need-title">${esc(l.text)}</p>
      <p class="hint">${l.resumedAt ? `Told it to continue ${ago(l.resumedAt)}.` : when ? `It continues by itself ${l.kind === 'busy' ? 'at' : 'after the reset,'} ${esc(when)}.` : 'No reset time on screen: continue it yourself, or carry the work on with another engine.'}${others.length ? ' Another engine picks up the same folder and branch, with the request, the brief and the end of the conversation.' : ''}</p>
      <div class="need-actions"><button class="small" data-ib="limit-resume" title="Type &quot;continue&quot; now">Continue now</button>${others.map((e) => `<button class="small" data-ib="limit-switch" data-engine="${esc(e.id)}">Continue on ${esc(e.label)}</button>`).join('')}<button class="small ghost" data-ib="terminal">Open terminal</button></div>`;
  } else if (it.kind === 'waiting') {
    const w = a.runtime.waiting;
    body = `<p class="need-title">${esc(w.question || w.summary)} ${aiTag(w.confidence, w.state === 'error' ? 'looks like an error' : 'read from its screen')}</p>
      ${w.question && w.summary !== w.question ? `<p class="hint">${esc(w.summary)}</p>` : ''}
      ${w.choices?.length ? `<div class="need-actions">${w.choices.slice(0, 6).map((c) => `<button class="small" data-ib="waiting-choice" data-text="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      <form class="need-reply" data-ib-form="waiting">
        <input data-draft="${esc(it.key)}:text" placeholder="${w.state === 'error' ? 'Tell it what to do…' : 'Type an answer…'}" value="${draft('text')}" />
        <button class="small primary">Send</button>
      </form>
      <div class="need-actions"><button class="small ghost" data-ib="terminal">Open terminal</button><button class="small ghost" data-ib="waiting-dismiss" title="It isn't waiting on you; the judge learns from this">Not waiting</button></div>`;
  } else if (it.kind === 'review') {
    const r = a.aiReview;
    body = `<p class="need-title"><span class="verdict ${esc(r.verdict)}">${REVIEW_VERDICT[r.verdict] ?? esc(r.verdict)}</span> ${esc(r.summary)} ${aiTag(r.confidence, 'review')}</p>
      ${r.met.length ? `<p class="hint">Met: ${r.met.map(esc).join('; ')}</p>` : ''}
      ${r.missing.length ? `<ul class="need-files">${r.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
      ${r.risks.length ? `<p class="hint">Risks: ${r.risks.map(esc).join('; ')}</p>` : ''}
      <div class="need-actions">
        ${r.missing.length ? '<button class="small primary" data-ib="review-finish" title="Send the missing items to the agent">Send back to finish</button>' : ''}
        <button class="small ${r.missing.length ? '' : 'primary'}" data-ib="review-accept">Looks good</button>
        ${improveHtml(a).replace('small primary', 'small')}
      </div>`;
  } else if (it.kind === 'prereview') {
    const r = a.preReview;
    const hold = (r.findings ?? []).filter((f) => f.status === 'open' && ROUNDS_HOLD.has(f.severity));
    body = `<p class="need-title">${r.status === 'error' ? `The review before its pull request failed: ${esc(r.error ?? '')}` : `Its changes were not approved after ${r.round} review ${r.round === 1 ? 'round' : 'rounds'}: ${hold.length} ${hold.length === 1 ? 'finding' : 'findings'} still open`}</p>
      ${hold.length ? `<ul class="need-files">${hold.slice(0, 6).map((f) => `<li>${f.file ? `<code>${esc(f.file)}</code> ` : ''}${esc(f.title)}</li>`).join('')}</ul>` : ''}
      <div class="need-actions">
        <button class="small primary" data-ib="rounds-again" title="One more round: what is open goes to the agent first">Another round</button>
        ${r.status === 'stalled' ? '<button class="small" data-ib="rounds-open" title="Commit, push and open the pull request, with what is still open in its description">Open the pull request anyway</button>' : ''}
        <button class="small ghost" data-ib="rounds-stop">Leave it</button>
      </div>`;
  } else if (it.kind === 'team') {
    const t = it.t;
    body = `<p class="need-title">${t.stage === 'plan-ready' ? `The specialists' plan for <b>${esc(t.name)}</b> is ready. Nothing is built until you approve it.` : t.stage === 'ready' ? `✓ The ${t.mode === 'specialists' ? 'specialists' : 'reviewer'} approved <b>${esc(t.name)}</b>${t.gaps ? ', with parts still missing: run a gap round?' : ''}` : `<b>${esc(t.name)}</b> needs a decision: ${esc(t.blocked?.reason ?? '')}`}</p>
      <p class="hint">${esc(t.intent.split('\n')[0].slice(0, 140))}</p>
      <div class="need-actions"><button class="small primary" data-ib="team-open" data-team="${t.id}">${t.stage === 'plan-ready' ? 'Read the plan' : t.stage !== 'ready' ? 'Decide' : t.gaps ? 'See the gaps' : 'Review and finalize'}</button></div>`;
  } else if (it.kind === 'auto') {
    body = autoNeedHtml(it, { esc, ago });
  } else if (it.kind === 'idea') {
    body = `<p class="need-title">🔒 ${esc(a.keptPrivate.why)}</p>
      <p class="hint">Kept private until you decide: the app does not publish or send it, and opens no pull request. Publishing before filing can cost the right to a patent. This is a first read without a search for prior art, not a finding.</p>
      <div class="need-actions"><button class="small primary" data-ib="idea-keep" title="It stays private until you allow sharing; this card goes away">Keep it private</button><button class="small" data-ib="idea-allow" title="It is not worth protecting, or it is already filed: the holds are lifted">Allow sharing</button></div>`;
  } else if (it.kind === 'memo' || it.kind === 'prototype') {
    body = memoNeedHtml(it, { esc, ago });
  } else if (it.kind === 'behavior' || it.kind === 'behaviorrun') {
    body = behaviorNeedHtml(it, { esc, ago });
  } else if (it.kind === 'firstuse') {
    body = firstUseNeedHtml(it, { esc, ago });
  } else if (it.kind === 'acceptance') {
    const pts = a.acceptance.points;
    body = `<p class="need-title">What done means: ${pts.length} point${pts.length === 1 ? '' : 's'}</p>
      <ol class="acc-need">${pts.map((p) => `<li>${esc(p.text)}</li>`).join('')}</ol>
      <p class="hint">Written ${ago(a.acceptance.updatedAt)}. The agent changes nothing until you agree; its work is then checked against these.</p>
      <div class="need-actions"><button class="small primary" data-ib="accept-open">Change points</button><button class="small" data-ib="accept-agree">Agree as written</button></div>`;
  } else if (it.kind === 'plan') {
    const title = a.planReview.markdown?.match(/^#\s+(.+)$/m)?.[1] ?? 'Implementation plan';
    body = `<p class="need-title">${esc(title)}</p>
      <p class="hint">Written ${ago(a.planReview.updatedAt)}. The agent waits for your approval before changing anything.</p>
      ${adviceHtml(decideUi?.brief(it.key), esc)}
      <div class="need-actions"><button class="small ${decideUi?.brief(it.key)?.options.length ? '' : 'primary'}" data-ib="plan-open">Review plan</button>${decideUi?.brief(it.key)?.options.length ? '' : '<button class="small" data-ib="plan-approve">Approve as is</button>'}</div>`;
  } else if (it.kind === 'question') {
    const q = it.q;
    body = `<p class="need-title">${esc(q.question)}</p>
      ${q.context ? `<p class="hint">${esc(q.context)}</p>` : ''}
      ${q.default ? `<p class="hint">Proceeding with <b>${esc(q.default)}</b> until you answer.</p>` : ''}
      ${adviceHtml(decideUi?.brief(it.key), esc)}
      ${decideUi?.brief(it.key)?.options.length ? '' : `<div class="need-actions">${q.options.map((o) => `<button class="small" data-ib="answer" data-text="${esc(o)}">${esc(o)}</button>`).join('')}</div>`}
      <form class="need-reply" data-ib-form="answer" data-q="${q.id}">
        <input data-draft="${esc(it.key)}:text" placeholder="Or type an answer…" value="${draft('text')}" />
        <button class="small primary">Send</button>
      </form>`;
  } else if (it.kind === 'reminder' || it.kind === 'close') {
    const r = it.r;
    const later = `<button type="button" class="small ghost" data-ib="remind-later" title="Remind me again in a few hours">Later</button><button type="button" class="small ghost" data-ib="remind-dismiss" title="No reminder until it's used again">Not needed</button>`;
    body = `<p class="need-title">${esc(r.title)} <span class="hint">last used ${ago(r.since)}</span></p>
      ${r.detail ? `<p class="hint">${esc(r.detail)}</p>` : ''}
      ${it.kind === 'close'
        ? `<div class="need-actions"><button class="small primary" data-ib="remind-close">Close session</button><button class="small ghost" data-ib="terminal">Open terminal</button>${later}</div>`
        : r.closed
          ? `<div class="need-actions"><button class="small primary" data-ib="remind-resume">Resume</button>${later}</div>`
          : `<form class="need-reply col" data-ib-form="remind">
        <textarea rows="2" data-draft="${esc(it.key)}:text">${draft('text', FOLLOW_UP)}</textarea>
        <div class="need-actions"><button class="small primary">Send</button><button type="button" class="small ghost" data-ib="terminal">Open terminal</button><button type="button" class="small ghost" data-ib="remind-close">Close session</button>${later}</div>
      </form>`}`;
  } else if (it.kind === 'update') {
    const d = a.docs.update;
    const why = a.announce.auto.milestone === 'done' ? 'It is finished' : 'It opened a pull request';
    body = `<p class="need-title">${esc(d.parts?.subject || 'An update for the people who asked')}</p>
      <p class="hint">${why}: what to tell the people who asked is written (${ago(d.at)}), a Slack message and an email. Nothing is sent until you send it.</p>
      <div class="need-actions"><button class="small primary" data-ib="update-open">Read and send</button><button class="small ghost" data-ib="update-dismiss" title="This one is not needed">Not needed</button></div>`;
  } else if (it.kind === 'stuck') {
    const f = it.f;
    const judged = f.ai?.verdict === 'stuck' ? aiTag(f.ai.confidence, 'confirmed') : f.ai?.verdict === 'checking' ? '<span class="tag ai">🤖 checking…</span>' : '';
    body = `<p class="need-title">${esc(f.title)} <span class="hint">since ${ago(f.since)}</span> ${judged}</p>
      <p class="hint">${esc(f.detail)}</p>
      ${f.ai?.rule && f.ai.rule !== f.title ? `<p class="hint">Flagged by: ${esc(f.ai.rule)}</p>` : ''}
      <form class="need-reply col" data-ib-form="nudge" data-k="${esc(f.key)}">
        <textarea rows="3" data-draft="${esc(it.key)}:text">${draft('text', f.nudge)}</textarea>
        <div class="need-actions"><button class="small primary">Send nudge</button><button type="button" class="small ghost" data-ib="dismiss">Dismiss</button></div>
      </form>`;
  } else {
    const g = it.g;
    const lines = g.files.filter((f) => f.severity === 'lines').length;
    const first = g.mergeFirst === a.id ? `${esc(a.name)} lands first; ${esc(g.agent.name)} rebases onto it` : `${esc(g.agent.name)} lands first; ${esc(a.name)} rebases onto it`;
    const other = `<a href="#${g.agent.id}" data-goto="${g.agent.id}">${esc(g.agent.name)}</a>`;
    const tag = g.ai?.checking ? '<span class="tag ai">🤖 checking…</span>' : g.ai?.reason ? aiTag(g.ai.confidence, g.ai.conflict ? 'collision' : 'no collision') : '';
    const feats = g.features ?? [];
    const files = (xs) => xs.map((f) => `<code>${esc(f)}</code>`).join(', ');
    body = `<p class="need-title">${g.files.length ? `Changes the same ${g.files.length === 1 ? 'file' : 'files'} as ${other}` : feats.length ? `Changes the same ${feats.length === 1 ? 'feature' : 'features'} as ${other}, from other files` : `May collide with ${other}`}${lines ? ` <span class="tag fail">${lines} on the same lines</span>` : ''} ${tag}</p>
      ${g.ai?.reason ? `<p class="hint">${esc(g.ai.reason)}</p>` : ''}
      ${g.files.length ? `<ul class="need-files">${g.files.slice(0, 8).map((f) => `<li><code>${esc(f.file)}</code>${f.severity === 'lines' ? ' <span class="hint">same lines</span>' : ''}</li>`).join('')}${g.files.length > 8 ? `<li class="hint">…and ${g.files.length - 8} more</li>` : ''}</ul>` : ''}
      ${feats.length ? `<ul class="need-files need-features">${feats.slice(0, 5).map((f) => `<li><b>${esc(f.name)}</b>: ${esc(a.name)} in ${files(f.mine)}; ${esc(g.agent.name)} in ${files(f.theirs)}</li>`).join('')}${feats.length > 5 ? `<li class="hint">…and ${feats.length - 5} more</li>` : ''}</ul>` : ''}
      <p class="hint">Suggested order: ${first}.${g.ai?.orderReason ? ` ${esc(g.ai.orderReason)}` : ''}</p>
      <div class="need-actions">
        <button class="small" data-ib="warn" data-with="${g.agent.id}" title="Tell ${esc(a.name)} about the overlap">Tell ${esc(a.name)}</button>
        <button class="small" data-ib="warn-both" data-with="${g.agent.id}" title="Tell both agents">Tell both</button>
        ${g.ai && !g.ai.checking ? `<button class="small ghost" data-ib="clash-dismiss" data-with="${g.agent.id}" title="They don't collide; the judge learns from this">Not a clash</button>` : ''}
      </div>`;
  }
  return `<div class="need ${it.kind}" data-need="${esc(it.key)}" data-agent="${a.id}">${head}${body}</div>`;
}

const needDrafts = new Map(); // typed text survives live re-renders
document.addEventListener('input', (e) => {
  if (e.target.dataset?.draft) needDrafts.set(e.target.dataset.draft, e.target.value);
});

/** The AI judge's state for the switch at the top of the inbox: it spends calls on the user's own plan. */
let judgeStatus = null;
async function loadJudge() {
  try {
    judgeStatus = await api('GET', '/judge');
  } catch {
    judgeStatus = null;
  }
  roundsStatus = await api('GET', '/prereview').catch(() => null);
  renderInbox();
}

/** Review rounds before a pull request (prereview.js): the switch, with what a round costs. */
let roundsStatus = null;
// Settings saved them: the switches show the new state.
document.addEventListener('agentmgr:review-settings', () => loadJudge());
/**
 * The switches at the top of the inbox: review rounds and the AI judge, each with what it costs
 * (the whole of it in the tooltip). The numbers are in Settings.
 */
function inboxSwitches() {
  const r = roundsStatus;
  const j = judgeStatus;
  if (!r && !j) return '';
  const one = (key, on, text, title) => `<span class="inbox-switch ${on ? '' : 'off'}" title="${esc(title)}">${esc(text)} <button class="small ghost" data-${key}="${on ? 'off' : 'on'}">${on ? 'Turn off' : 'Turn on'}</button></span>`;
  const rounds = !r
    ? ''
    : r.enabled
      ? one('rounds', true, `🔎 Review rounds on · ${r.critics} ${r.critics === 1 ? 'critic' : 'critics'}, up to ${r.rounds} ${r.rounds === 1 ? 'round' : 'rounds'}`, `When an agent says it is done, ${r.critics} ${r.critics === 1 ? 'critic' : 'critics'} on other models read its changes, it fixes what they find, and they look again (up to ${r.rounds} rounds). ${r.openPr ? 'The pull request is opened when they approve. ' : ''}Each round is ${r.critics === 1 ? 'a call' : `${r.critics} calls`} on your own plan.`)
      : one('rounds', false, '🔎 Review rounds off', 'Changes are not reviewed by other models before a pull request.');
  const judge = !j
    ? ''
    : j.enabled
      ? one('judge', true, `🤖 AI judge on · ${j.calls} of ${j.cap} calls today`, 'On your own Claude or Codex plan. It checks stuck agents, idle screens, finished work, overlaps, backlog order and alerts.')
      : one('judge', false, '🤖 AI judge off', 'Stuck agents, idle screens and alerts use fixed rules only.');
  return `<div class="inbox-switches hint">${rounds}${judge}<button class="link" data-inbox-settings title="Rounds, critics and the pull request: in Settings">Settings…</button></div>`;
}

// One at a time: on a phone the inbox is a long scroll of cards. Shown one by one instead, each
// fills the screen with its buttons under the thumb; answered, the next takes its place. A swipe
// (or ‹ ›) steps through them. The choice is kept in this browser; a narrow screen starts with it.
let inboxOne = (() => {
  try {
    const kept = localStorage.getItem('agentmgr.inboxOne');
    return kept === null ? matchMedia('(max-width: 800px)').matches : kept === '1';
  } catch {
    return false;
  }
})();
let inboxAt = { key: null, i: 0 }; // the card shown: by its key, or where it was once it is gone

function inboxStep(step, count) {
  inboxAt = { key: null, i: (inboxAt.i + step + count) % Math.max(1, count) };
  renderInbox();
}

function renderInbox() {
  const every = inboxItems();
  // In a focus block only judgement shows; otherwise the filter you picked.
  const focusing = Boolean(focusState.on);
  const showing = focusing ? 'judgement' : inboxClass;
  const judgementCount = every.filter((i) => needClass(i.kind) === 'judgement').length;
  const items = showing === 'all' ? every : every.filter((i) => needClass(i.kind) === showing);
  const urgent = items.filter((i) => i.kind === 'approval' || i.kind === 'prompt' || i.kind === 'question' || i.kind === 'waiting').length;
  $('#inbox-count').textContent = (focusing ? items : every).length ? String((focusing ? items : every).length) : '';
  $('#inbox-count').className = `badge ${urgent ? 'attention' : ''}`;
  if (sideTab !== 'inbox') return;
  const view = $('#inbox-view');
  if (view.contains(document.activeElement) && document.activeElement.dataset.draft) return; // don't yank the field being typed in
  const cards = [...promptGroups(items).map((g) => [`group:${g.map((it) => it.a.id).join(',')}`, groupCard(g)]), ...items.map((it) => [it.key, needCard(it)])];
  const found = cards.findIndex(([key]) => key === inboxAt.key);
  const now = Math.max(0, found >= 0 ? found : Math.min(inboxAt.i, cards.length - 1));
  inboxAt = { key: cards[now]?.[0] ?? null, i: now };
  const steps = inboxOne && cards.length > 1 ? `<span class="inbox-step"><button class="small ghost" data-inbox-step="-1" aria-label="The one before">‹</button><span>${now + 1} of ${cards.length}</span><button class="small ghost" data-inbox-step="1" aria-label="The next one">›</button></span>` : '';
  morph(
    view,
    inboxSwitches() +
      (items.length
        ? `${classSwitch(every.length, judgementCount, showing, focusing)}<div class="counts inbox-counts" data-inbox-cards="${cards.length}"><span>${items.length} waiting on you</span><span class="spacer"></span>${steps}<button class="link" data-inbox-one title="${inboxOne ? 'The whole list again' : 'One card at a time, the next when it is answered; swipe to step through them'}">${inboxOne ? 'Show all' : 'One at a time'}</button></div><div class="needs inbox${inboxOne ? ' one' : ''}">${cards.map(([, html], n) => (inboxOne && n === now ? html.replace('class="need ', 'class="need now ') : html)).join('')}</div>`
        : every.length || focusing ? `${classSwitch(every.length, judgementCount, showing, focusing)}<div class="empty"><p>${showing === 'judgement' ? 'Nothing needs your judgement right now.' : 'No chores right now.'}</p></div>` : `<div class="empty"><p>Nothing needs you right now.</p><p>Prompts waiting for an answer, questions agents ask, agents that seem stuck and agents editing the same files show up here.</p></div>`),
  );
}

/** All · Needs your judgement · Chores, above the inbox; in a focus block, what is held. */
function classSwitch(all, judgement, showing, focusing) {
  if (focusing) return `<div class="inbox-class hint">◐ Focus: only what needs your judgement (${judgement}). ${all - judgement} chore${all - judgement === 1 ? '' : 's'} wait for the end.</div>`;
  const b = (k, label, n) => `<button type="button" class="link${showing === k ? ' on' : ''}" data-inbox-class="${k}">${label} <span class="badge">${n}</span></button>`;
  return `<div class="inbox-class">${b('all', 'All', all)}${b('judgement', 'Needs your judgement', judgement)}${b('chore', 'Chores', all - judgement)}</div>`;
}

async function onNeed(e) {
  const cls = e.target.closest('[data-inbox-class]')?.dataset.inboxClass;
  if (cls) {
    inboxClass = cls;
    return renderInbox();
  }
  // A recommendation's own buttons (Decide draws them on plan and question cards).
  if (decideUi?.handle(e)) return e.preventDefault();
  if (e.target.closest('[data-inbox-settings]')) return $('#settings-btn').click();
  if (e.target.closest('[data-inbox-one]')) {
    inboxOne = !inboxOne;
    inboxAt = { key: null, i: 0 }; // from the first, the most pressing
    try {
      localStorage.setItem('agentmgr.inboxOne', inboxOne ? '1' : '0');
    } catch {}
    return renderInbox();
  }
  const stepBtn = e.target.closest('[data-inbox-step]');
  if (stepBtn) return inboxStep(Number(stepBtn.dataset.inboxStep), Number(stepBtn.closest('[data-inbox-cards]').dataset.inboxCards));
  const judge = e.target.closest('[data-judge]');
  if (judge) {
    e.preventDefault();
    return act(async () => {
      judgeStatus = await api('PUT', '/judge', { enabled: judge.dataset.judge === 'on' });
      renderInbox();
    }, judge.dataset.judge === 'on' ? 'AI judge on' : 'AI judge off');
  }
  const rounds = e.target.closest('[data-rounds]');
  if (rounds) {
    e.preventDefault();
    return act(async () => {
      roundsStatus = await api('PUT', '/prereview', { enabled: rounds.dataset.rounds === 'on' });
      renderInbox();
    }, rounds.dataset.rounds === 'on' ? 'Review rounds on' : 'Review rounds off');
  }
  const goto = e.target.closest('[data-goto]');
  if (goto) {
    e.preventDefault();
    showTab('agents');
    return select(goto.dataset.goto);
  }
  const el = e.target.closest('[data-ib]');
  if (!el) return;
  e.preventDefault();
  const card = el.closest('[data-need]');
  const id = card.dataset.agent;
  const key = card.dataset.need;
  switch (el.dataset.ib) {
    case 'built-open':
      return showTab('built');
    case 'approve': {
      const [, , pid] = key.match(/^approval:(.+):([^:]+)$/);
      return act(async () => {
        await api('POST', `/agentkit/agents/${encodeURIComponent(id)}/approvals/${encodeURIComponent(pid)}`, { allow: el.dataset.allow === '1' });
      }, el.dataset.allow === '1' ? 'Approved; the agent goes on' : 'Declined');
    }
    case 'key':
      return act(() => api('POST', `/agents/${id}/prompt-key`, { key: el.dataset.key }), 'Sent');
    case 'yes-all': {
      const ids = card.dataset.agents.split(',');
      return act(() => Promise.all(ids.map((x) => api('POST', `/agents/${x}/prompt-key`, { key: '1' }))), `Allowed for ${ids.length} agents`);
    }
    case 'repeat-save': {
      const r = repeatsState.suggestions.find((x) => `repeat:${x.key}` === key);
      return r && playbooksUi.open({ name: r.name, intent: r.intent, projects: r.projects });
    }
    case 'skill-add': {
      const place = card.querySelector('[data-skill-to]')?.value || card.querySelector('[data-skill-place]')?.dataset.skillPlace || undefined;
      const replace = Boolean(card.querySelector('[data-skill-replace]')?.checked);
      return act(async () => {
        const r = await api('POST', `/agents/${id}/skill-proposal`, { place, replace });
        upsert(r.agent);
        renderInbox();
        toast(r.via === 'pr' ? `Pull request opened${r.pr ? `: ${r.pr}` : ''}. Agents get the skill once it is merged.` : 'Skill added. Agents started from now on will use it.', 6000);
      });
    }
    case 'pagenote-send':
    case 'pagenote-dismiss': {
      const ids = [...card.querySelectorAll('[data-pn]:checked')].map((x) => x.dataset.pn);
      if (!ids.length) return toast('Tick the notes first');
      const send = el.dataset.ib === 'pagenote-send';
      return act(async () => {
        upsert(await api('POST', `/agents/${id}/page-notes/${send ? 'send' : 'dismiss'}`, { ids }));
        renderInbox();
      }, send ? `Sent ${ids.length} note${ids.length === 1 ? '' : 's'} to the agent` : 'Dismissed');
    }
    case 'skill-dismiss':
      return act(async () => {
        upsert(await api('POST', `/agents/${id}/skill-proposal/dismiss`, {}));
        renderInbox();
      }, 'Dismissed. It is offered again only if the agent changes it');
    case 'skilldrift-open':
      return skillsUi.open();
    case 'skilldrift-fix':
      return act(async () => {
        const r = await api('POST', '/skills/fix', { id: key.slice('skilldrift:'.length) });
        skillDriftState = await api('GET', '/skills/drift');
        renderInbox();
        toast(r.via === 'pr' ? `Pull request opened${r.pr ? `: ${r.pr}` : ''}` : `Fixed: ${r.fixed.map((f) => `${f.ref} → ${f.to}`).join(', ')}`, 6000);
      });
    case 'skilldrift-agent': {
      const d = skillDriftState.find((x) => `skilldrift:${x.id}` === key);
      const proj = d && projectsState.find((p) => d.place === `project:${p.shortcut ?? p.key}` || d.place === `project:${p.key}`);
      if (!d) return;
      openNewDialog('now');
      dialog.querySelector('textarea[name="intents"]').value = staleSkillIntent(d);
      if (proj) {
        dialog.querySelector('input[name="project"]').value = proj.shortcut ?? '';
        if (proj.dir && !dialog.querySelector('input[name="dir"]').value) dialog.querySelector('input[name="dir"]').value = proj.dir;
      }
      syncIntentCount();
      return;
    }
    case 'skilldrift-dismiss':
      return act(async () => {
        skillDriftState = await api('POST', '/skills/drift/dismiss', { id: key.slice('skilldrift:'.length) });
        renderInbox();
      }, 'Dismissed until what is found changes');
    case 'learning-open': {
      const s = learningReady.find((x) => x.lesson.id === key.slice('learning:'.length));
      return qualityUi.openLearning(s?.key, s?.practice.id);
    }
    case 'learning-teach':
    case 'learning-later':
    case 'learning-no': {
      const s = learningReady.find((x) => x.lesson.id === key.slice('learning:'.length));
      const what = el.dataset.ib.slice('learning-'.length);
      if (!s) return;
      return act(async () => {
        if (what === 'no') await api('DELETE', `/standards/lessons/${s.lesson.id}?key=${encodeURIComponent(s.key)}`);
        else await api('POST', `/learning/${what}`, { key: s.key, id: s.lesson.id });
        learningReady = await api('GET', '/learning/ready');
        renderInbox();
      }, { teach: 'Taught: later agents start with it, and those at work there were told', later: 'It stays in Quality → Learning', no: 'Dismissed' }[what]);
    }
    case 'adapt-yes':
    case 'adapt-later':
    case 'adapt-no': {
      const taken = await adaptUi.answer(el.dataset.adaptId, el.dataset.ib.slice('adapt-'.length), card.querySelector('.adapt-note')?.value.trim());
      if (taken) needDrafts.delete(`${key}:note`);
      return;
    }
    case 'repeat-dismiss':
      return act(async () => {
        repeatsState = await api('POST', '/repeats/dismiss', { key: key.slice('repeat:'.length) });
        renderInbox();
      }, "Won't suggest it again");
    case 'ap-review':
      showTab('agents');
      select(id);
      return reviewUi.open(id);
    case 'ap-ship':
      return act(() => api('POST', `/backlog/${key.split(':')[1]}/ship`), 'Shipping: opening its pull request');
    case 'ap-reopen': {
      const note = prompt('What still needs doing? (sent to the same agent)', '');
      if (note === null) return;
      return act(() => api('POST', `/backlog/${key.split(':')[1]}/reopen`, { note }), 'Sent back');
    }
    case 'cloud-continue':
    case 'cloud-seen': {
      const rid = key.split(':')[1];
      return act(async () => {
        if (el.dataset.ib === 'cloud-continue') {
          const a = await api('POST', `/cloud/runs/${rid}/continue`);
          agents.set(a.id, a);
        }
        await api('POST', `/cloud/runs/${rid}/seen`);
        cloudRuns = await cloudUi.load();
        renderInbox();
      }, el.dataset.ib === 'cloud-continue' ? 'Continued here' : 'OK');
    }
    case 'secret-agent':
    case 'secret-project':
    case 'secret-no': {
      const name = key.split(':').slice(2).join(':');
      const allow = { 'secret-agent': 'agent', 'secret-project': 'project', 'secret-no': 'no' }[el.dataset.ib];
      const input = card.querySelector('[data-secret-value]');
      const value = input?.value ?? '';
      if (allow !== 'no' && input && !value) return toast(`Type the value of ${name} first`, 4000);
      return act(async () => {
        await api('POST', `/agents/${id}/secrets/${encodeURIComponent(name)}/answer`, { allow, value: value || undefined });
        needDrafts.delete(`${key}:value`); // kept in memory only while typed; gone once given
        if (input) input.value = '';
        await loadVault();
      }, allow === 'no' ? 'Told it no' : `${name} allowed${allow === 'project' ? ' for the project' : ''}; the agent was told`);
    }
    case 'rule-accept':
    case 'rule-dismiss': {
      const [, repo, rule] = key.match(/^rule:(.+?):((?:Bash|WebFetch|mcp__).*)$/) ?? [];
      const accept = el.dataset.ib === 'rule-accept';
      return act(async () => {
        rulesState = await api('POST', `/rules/${accept ? 'accept' : 'dismiss'}`, { repo, rule });
        renderInbox();
      }, accept ? (repo === '*' ? "Allowed in every repo; agents won't ask again" : 'Allowed in this repo; agents there won\'t ask again') : 'Won\'t suggest it again');
    }
    case 'limit-resume':
      return act(async () => upsert(await api('POST', `/agents/${id}/tell`, { text: 'Continue where you left off.' })), 'Told it to continue');
    case 'limit-switch': {
      const label = el.textContent.replace(/^Continue on /, '');
      return act(async () => {
        const n = await api('POST', `/agents/${id}/continue-on`, { engine: el.dataset.engine });
        upsert(n);
        showTab('agents');
        select(n.id);
      }, `Continuing on ${label}`);
    }
    case 'terminal':
      showTab('agents');
      select(id);
      return term.open(id);
    case 'answer': {
      const q = key.split(':')[2];
      return act(async () => upsert(await api('POST', `/agents/${id}/answer`, { question: q, text: el.dataset.text })), 'Answer sent');
    }
    case 'team-open':
      return openTeam(el.dataset.team);
    case 'plan-open':
      return openPlan(id);
    case 'accept-open':
      return acceptUi.open(id);
    case 'idea-keep':
      return act(async () => upsert(await api('POST', `/agents/${id}/private`, { private: true })), 'Kept private until you allow sharing');
    case 'idea-allow':
      return act(async () => upsert(await api('POST', `/agents/${id}/private`, { private: false })), 'Sharing allowed');
    case 'auto-ok':
      return autoUi.ok(id, el.dataset.entry);
    case 'auto-change':
      return autoUi.change(id, el.dataset.entry);
    case 'memo-open':
      return memoUi.open(id);
    case 'behavior-open':
      return behaviorUi.open(id);
    case 'behavior-send':
      return act(async () => upsert(await api('POST', `/agents/${id}/behavior/send`, {})), 'Sent to the agent, with failed examples');
    case 'behavior-seen':
      return act(async () => upsert(await api('POST', `/agents/${id}/behavior/seen`, {})));
    case 'firstuse-open':
      return firstUseUi.open(id);
    case 'firstuse-send':
      return act(async () => upsert(await api('POST', `/agents/${id}/firstuse/send`, {})), 'Sent to the agent');
    case 'firstuse-seen':
      return act(async () => upsert(await api('POST', `/agents/${id}/firstuse/seen`, {})));
    case 'memo-agree':
      return act(async () => upsert(await api('POST', `/agents/${id}/memo/agree`, {})), 'Agreed; the agent goes ahead');
    case 'accept-agree':
      return act(async () => upsert(await api('POST', `/agents/${id}/acceptance/agree`, {})), 'Agreed; the agent goes ahead');
    case 'plan-approve':
      return act(async () => upsert(await api('POST', `/agents/${id}/plan/approve`, {})), 'Approved; the agent is implementing it');
    case 'clash-dismiss':
      return act(async () => upsert(await api('POST', `/agents/${id}/conflicts/dismiss`, { with: el.dataset.with })));
    case 'waiting-choice':
      return act(async () => upsert(await api('POST', `/agents/${id}/waiting/answer`, { text: el.dataset.text })), 'Answer queued');
    case 'remind-close':
      return act(async () => upsert(await api('POST', `/agents/${id}/stop`)), 'Session closed; resume it any time');
    case 'remind-resume':
      return act(async () => upsert(await api('POST', `/agents/${id}/start`, {})), 'Resumed');
    case 'update-open':
      return openDoc(id, 'update');
    case 'update-dismiss':
      return act(async () => upsert(await api('PUT', `/agents/${id}/announce`, { dismissed: true })));
    case 'remind-later':
      return act(async () => upsert(await api('POST', `/agents/${id}/reminder`, { action: 'later' })), 'Reminding you later');
    case 'remind-dismiss':
      return act(async () => upsert(await api('POST', `/agents/${id}/reminder`, { action: 'dismiss' })));
    case 'waiting-dismiss':
      return act(async () => upsert(await api('POST', `/agents/${id}/waiting/dismiss`)));
    case 'rounds-again':
      return act(async () => upsert(await api('POST', `/agents/${id}/prereview/again`)), 'Another review round');
    case 'rounds-open':
      return act(async () => upsert(await api('POST', `/agents/${id}/prereview/open`)), 'Pull request opened');
    case 'rounds-stop':
      return act(async () => upsert(await api('DELETE', `/agents/${id}/prereview`)));
    case 'review-finish':
      return act(async () => upsert(await api('POST', `/agents/${id}/review/ack`, { action: 'finish' })), 'Sent back with the missing items');
    case 'review-accept':
      return act(async () => upsert(await api('POST', `/agents/${id}/review/ack`, { action: 'accept' })));
    case 'dismiss':
      return act(async () => upsert(await api('POST', `/agents/${id}/stuck/dismiss`, { key: card.querySelector('[data-k]').dataset.k })));
    case 'warn':
      return act(async () => upsert(await api('POST', `/agents/${id}/conflicts/warn`, { with: el.dataset.with })), 'Queued for the agent');
    case 'warn-both':
      return act(async () => {
        upsert(await api('POST', `/agents/${id}/conflicts/warn`, { with: el.dataset.with }));
        upsert(await api('POST', `/agents/${el.dataset.with}/conflicts/warn`, { with: id }));
      }, 'Queued for both agents');
  }
}
async function onNeedSubmit(e) {
  const form = e.target.closest('[data-ib-form]');
  if (!form) return;
  e.preventDefault();
  const card = form.closest('[data-need]');
  const id = card.dataset.agent;
  const field = form.querySelector('[data-draft]');
  const text = field.value.trim();
  if (!text) return;
  const done = () => needDrafts.delete(field.dataset.draft);
  if (form.dataset.ibForm === 'waiting') {
    await act(async () => upsert(await api('POST', `/agents/${id}/waiting/answer`, { text })), 'Answer queued');
  } else if (form.dataset.ibForm === 'remind') {
    await act(() => api('POST', `/agents/${id}/tell`, { text }), 'Sent');
  } else if (form.dataset.ibForm === 'answer') {
    await act(async () => upsert(await api('POST', `/agents/${id}/answer`, { question: form.dataset.q, text })), 'Answer sent');
  } else {
    await act(async () => upsert(await api('POST', `/agents/${id}/stuck/nudge`, { key: form.dataset.k, text })), 'Nudge queued');
  }
  done();
}
// One at a time: a swipe to the left is the next card, to the right the one before.
{
  let from = null;
  const inbox = $('#inbox-view');
  inbox.addEventListener('touchstart', (e) => {
    from = inboxOne && e.touches.length === 1 && !e.target.closest('input, textarea, select') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  inbox.addEventListener('touchend', (e) => {
    const was = from;
    from = null;
    const t = e.changedTouches[0];
    const count = Number(inbox.querySelector('[data-inbox-cards]')?.dataset.inboxCards ?? 0);
    if (!was || !t || count < 2) return;
    const dx = t.clientX - was.x;
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(t.clientY - was.y)) inboxStep(dx < 0 ? 1 : -1, count);
  }, { passive: true });
}
for (const root of [$('#inbox-view'), $('#detail-body'), $('#needs-body')]) {
  root.addEventListener('click', onNeed);
  root.addEventListener('submit', onNeedSubmit);
}

// ------------------------------------------------------------------ overview, questions and overlaps panels

const openQuestions = (a) => (a.questions ?? []).filter((q) => !q.answer).length;
let needsOpen = null; // { id, kind: 'overview' | 'questions' | 'overlaps' }
const NEEDS_TITLE = { overview: 'Overview', questions: 'Questions', overlaps: 'Overlaps' };

function openNeeds(id, kind) {
  needsOpen = { id, kind };
  renderNeeds();
  if (!$('#needs-dialog').open) $('#needs-dialog').showModal();
}

/** The open panel's cards, redrawn as the agent changes (an answer sent, the review marked seen). */
function renderNeeds() {
  if (!needsOpen) return;
  const a = agents.get(needsOpen.id);
  if (!a) return $('#needs-dialog').close();
  $('#needs-title').textContent = `${NEEDS_TITLE[needsOpen.kind]}: ${a.name}`;
  let html;
  if (needsOpen.kind === 'overview') {
    html = a.aiReview?.verdict ? needCard({ a, kind: 'review', key: `review:${a.id}` }, { inDetail: true }) : '<p class="hint">No AI review yet.</p>';
  } else if (needsOpen.kind === 'overlaps') {
    // Every overlap, also the ones where the other agent is the one to rebase.
    const items = needsFor(a, { both: true }).filter((it) => it.kind === 'conflict');
    html = items.length ? items.map((it) => needCard(it, { inDetail: true })).join('') : '<p class="hint">No overlaps with other agents now.</p>';
  } else {
    const open = (a.questions ?? []).filter((q) => !q.answer);
    const answered = (a.questions ?? []).filter((q) => q.answer);
    html = (open.length ? `<div class="needs">${open.map((q) => needCard({ a, kind: 'question', key: `q:${a.id}:${q.id}`, q }, { inDetail: true })).join('')}</div>` : '<p class="hint">No open questions.</p>') +
      (answered.length ? `<h4>Answered</h4><ul class="answered">${answered.map((q) => `<li><b>${esc(q.question)}</b><br>${esc(q.answer.text ?? q.answer)} <span class="hint">${q.answer.at ? ago(q.answer.at) : ""}</span></li>`).join('')}</ul>` : '');
  }
  morph($('#needs-body'), `<div class="needs">${html}</div>`);
}
$('#needs-close').onclick = () => $('#needs-dialog').close();
$('#needs-dialog').addEventListener('close', () => !$('#needs-dialog').open && (needsOpen = null));

// ------------------------------------------------------------------ checkpoints and forks

function checkpointsCard(a) {
  if (noRepo(a) || !a.git?.branch) return '';
  const cps = [...(a.checkpoints ?? [])].reverse();
  const forks = [...agents.values()].filter((x) => x.forkOf?.agentId === a.id);
  return `<div class="card">
    <h3>Checkpoints <span>${cps.length || ''}</span> <span class="spacer"></span><button class="small" data-act="checkpoint" title="Save the code and conversation as they are now">Save now</button></h3>
    <p class="hint">Saved at the end of each turn: the code (including uncommitted work) and the conversation up to that point. Fork from one to try a different direction from there.</p>
    ${cps.length
      ? `<ul class="links checkpoints">${cps
          .slice(0, 12)
          .map((c) => `<li><span class="mono">#${c.n}</span><span class="grow" title="${esc(c.prompt ?? '')}">${esc(c.prompt ?? 'checkpoint')}</span><span class="hint">${ago(c.at)}</span><button class="small" data-fork-cp="${c.n}">Fork from here</button></li>`)
          .join('')}</ul>`
      : '<p class="none">None yet: the first one is saved when the agent finishes a turn.</p>'}
    ${forks.length ? `<p class="hint">Forks: ${forks.map((f) => `<a href="#${f.id}" data-goto="${f.id}">${esc(f.name)}</a>`).join(', ')}</p>` : ''}
  </div>`;
}

$('#detail-body').addEventListener('click', (e) => {
  const cp = e.target.closest('[data-fork-cp]');
  if (cp) forkAgent(selectedId, Number(cp.dataset.forkCp));
  const race = e.target.closest('[data-race-open]');
  if (race) openRace(race.dataset.raceOpen);
  const team = e.target.closest('[data-team-open]');
  if (team) openTeam(team.dataset.teamOpen);
});

function forkAgent(id, checkpoint) {
  const how = prompt(
    `Fork ${agents.get(id)?.name}${checkpoint ? ` from checkpoint ${checkpoint}` : ''}: a new agent with the same code and conversation.\n\nWhat should the fork do differently? (optional, sent as its first message)`,
    '',
  );
  if (how === null) return;
  act(async () => {
    const fork = await api('POST', `/agents/${id}/fork`, { checkpoint, instructions: how || undefined });
    upsert(fork);
    select(fork.id);
  }, 'Fork created');
}

// ------------------------------------------------------------------ teams

const TEAM_STEPS = [['analyze', 'Analyze'], ['discuss', 'Discuss'], ['implement', 'Implement'], ['test', 'Test'], ['review', 'Review'], ['ready', 'Your call'], ['done', 'Done']];
const SPEC_STEPS = [['study', 'Study'], ['plan', 'Plan'], ['plan-ready', 'Your OK'], ['implement', 'Build'], ['check', 'Check'], ['ready', 'Your call'], ['done', 'Done']];
const STAGE_TEXT = { study: 'the specialists are studying it', plan: 'the lead is writing the plan', 'plan-ready': 'the plan is waiting for you', check: 'the specialists are checking it', analyze: 'analyzing', discuss: 'discussing the analysis', implement: 'implementing', test: 'testing', review: 'reviewing', ready: 'approved, waiting for you', gaps: 'starting a round for the gaps', finalizing: 'opening the PR', done: 'done; ready for the next request', blocked: 'waiting for your decision', stopped: 'stopped' };
const GOOD = new Set(['ready', 'agree', 'done', 'pass', 'approve']);
/** What an agent is on its team: a specialist's own name, or the role. */
const teamRole = (a) => teams.get(a.team.id)?.members.find((m) => m.id === a.id)?.label ?? a.team.role;
const ROLE_NAME = (m) => m.label ? esc(m.label) : `${m.role[0].toUpperCase()}${m.role.slice(1)}${m.n && teams.get(openTeamId)?.settings.critics > 1 ? ` ${m.n}` : ''}`;

function teamBanner(a) {
  if (!a.team) return '';
  const t = teams.get(a.team.id);
  const turn = t?.waiting?.some((w) => w.member === a.id && !w.verdict);
  return `<div class="bl-banner team">👥 <b>${esc(teamRole(a))}</b> on team <b>${esc(t?.name ?? a.team.id)}</b>${t?.mode === 'lead' ? ` · quest ${t.quest ?? 1}` : ''}${t ? ` · ${esc(STAGE_TEXT[t.stage] ?? t.stage)}${t.loop > 1 ? ` · round ${t.loop}` : ''}` : ''}${turn ? ' · <b>its turn</b>' : ''}
    <span class="spacer"></span><button class="small primary" data-team-open="${a.team.id}">Open team</button></div>`;
}

function openTeam(id) {
  openTeamId = id;
  teamFile = null;
  renderTeam();
  if (!$('#team-dialog').open) $('#team-dialog').showModal();
  act(async () => teams.set(id, await api('GET', `/teams/${id}`)));
}

function teamSteps(t) {
  const steps = t.mode === 'specialists' ? SPEC_STEPS : TEAM_STEPS;
  const at = ['finalizing', 'gaps'].includes(t.stage) ? 'ready' : t.stage;
  const idx = steps.findIndex(([k]) => k === at);
  const stopped = ['blocked', 'stopped'].includes(t.stage);
  // Where a blocked or stopped team got to: the last step anyone finished.
  const reached = stopped ? Math.max(0, ...t.history.map((h) => steps.findIndex(([k]) => k === h.stage))) : idx;
  return steps.filter(([k]) => k !== 'discuss' || t.settings.critics)
    .map(([k, label]) => {
      const i = steps.findIndex(([x]) => x === k);
      const cls = stopped ? (i < reached ? 'done' : i === reached ? 'stop' : '') : i < idx || t.stage === 'done' ? 'done' : i === idx ? 'now' : '';
      return `<span class="team-step ${cls}">${label}</span>`;
    })
    .join('<span class="team-arrow">→</span>');
}

function renderTeam() {
  const dlg = $('#team-dialog');
  if (!dlg.open && !openTeamId) return;
  const t = teams.get(openTeamId);
  if (!t) {
    $('#team-body').innerHTML = '<p class="hint">Loading…</p>';
    return;
  }
  if ($('#team-body').contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return;
  const openQuests = new Set([...$('#team-body').querySelectorAll('details.team-quest[open] summary b')].map((b) => b.textContent));
  $('#team-title').textContent = `Team: ${t.name}`;
  $('#team-stop').hidden = ['done', 'stopped'].includes(t.stage);
  const memberOf = (id) => t.members.find((m) => m.id === id);
  const gate =
    t.stage === 'plan-ready'
      ? `<div class="team-gate"><b>The plan. Nothing is built until you approve it.</b>
          <article class="md team-plan">${md(t.plan ?? '')}</article>
          <textarea id="team-note" rows="2" placeholder="A note for the lead, or what should change in the plan"></textarea>
          <div class="need-actions"><button class="small primary" data-team-act="plan-ok" title="The lead builds it, with your note if you wrote one">Approve and build</button><button class="small" data-team-act="plan-change" title="The lead writes a new plan from your note">Ask for changes</button></div></div>`
      : t.stage === 'ready'
      ? `<div class="team-gate">${t.mode === 'specialists' ? `${t.open?.length ? `<b>The specialists are done. ${t.open.length} point${t.open.length > 1 ? 's' : ''} left open:</b><ul class="team-open">${t.open.map((p) => `<li><b>${esc(p.label)}</b> ${md(p.text)}</li>`).join('')}</ul><div class="need-actions"><button class="small" data-team-act="fix-open" title="The lead fixes them, with your note if you wrote one, and the specialists check again">Have ${t.open.length > 1 ? 'them' : 'it'} fixed</button></div>Or take it as it is:` : '<b>✓ The specialists approved it.</b> Look at their checks and the changes, then:'}` : t.gaps
          ? `<b>✓ The reviewer approved the work so far, but parts of the request aren't built yet:</b>
             ${t.gapList ? `<article class="md team-gaps">${md(t.gapList)}</article>` : ''}
             <div class="need-actions"><button class="small primary" data-team-act="fix-gaps" title="Another round, from analysis to review, for what is missing (and your note below)">Run a gap round</button></div>
             <p class="hint">Or take the work as it is:</p>`
          : '<b>✓ The reviewer approved it.</b> Look at the review and the changes, then:'}
          <div class="need-actions">${t.remote
            ? `<button class="small${t.gaps ? '' : ' primary'}" data-team-act="pr">Open a pull request</button>`
            : `<button class="small${t.gaps ? '' : ' primary'}" data-team-act="merge" title="Fast-forward ${esc(t.folder ?? '')} to the team's branch">Merge into main</button>
               <button class="small" data-team-act="publish" title="The implementer creates a private GitHub repository, pushes and opens a pull request">Publish to GitHub</button>`}
            <button class="small" data-team-act="keep">Keep the branch${t.remote ? ', no PR' : ''}</button></div>
          <textarea id="team-note" rows="2" placeholder="${t.gaps ? 'A note for the gap round, or' : 'Or say'} what should change; ${t.mode === 'specialists' ? 'the lead fixes it and the specialists check it again' : 'the implementer fixes it and it goes through test and review again'}"></textarea>
          <div class="need-actions"><button class="small" data-team-act="send-back">Send back</button></div></div>`
      : t.stage === 'blocked'
        ? `<div class="team-gate blocked"><b>${esc(t.blocked.reason)}</b>
            <textarea id="team-note" rows="2" placeholder="Optional note for the next round"></textarea>
            <div class="need-actions">
              ${t.blocked.at !== 'member' ? `<button class="small primary" data-team-act="continue">${t.blocked.at === 'discuss' ? 'One more round' : 'One more fix round'}</button>` : ''}
              ${t.blocked.at === 'discuss' ? '<button class="small" data-team-act="skip" title="Implement the latest analysis as it is">Implement the latest analysis</button>' : ''}
              ${t.blocked.at === 'loops' ? '<button class="small" data-team-act="skip" title="Move to your final review without another round">Accept as is</button>' : ''}
            </div></div>`
        : t.stage === 'done' && t.gaps
          ? `<div class="team-gate"><b>The last review lists parts of the request that aren't built yet:</b>
              ${t.gapList ? `<article class="md team-gaps">${md(t.gapList)}</article>` : ''}
              <textarea id="team-note" rows="2" placeholder="Optional note for the gap round"></textarea>
              <div class="need-actions"><button class="small primary" data-team-act="fix-gaps">Run a gap round</button></div></div>`
          : '';
  const quest = t.mode === 'lead' || t.quest > 1 ? `<p class="hint">Quest ${t.quest ?? 1}${t.gapRound ? ` · gap round ${t.gapRound}` : ''}${t.quests?.length ? ` · ${t.quests.length} earlier` : ''}</p>` : '';
  const handoffs = (list) =>
    `<ul class="team-timeline">${list.slice().reverse().map((h) => {
      const m = memberOf(h.member);
      const who = t.mode === 'lead' ? `${h.role[0].toUpperCase()}${h.role.slice(1)}${h.n && t.settings.critics > 1 ? ` ${h.n}` : ''}` : m ? ROLE_NAME(m) : esc(h.role);
      return `<li><span><b>${who}</b> <span class="hint">${ago(h.at)}${h.loop > 1 && ['implement', 'test', 'review', 'check'].includes(h.stage) ? ` · r${h.loop}` : ''}</span></span>
        <span><span class="verdict-word ${GOOD.has(h.verdict) ? 'good' : 'bad'}">${esc(h.verdict)}</span></span>
        <span><a href="#" data-team-file="${esc(h.file)}">${esc(h.file.split('/').pop())}</a> <span class="summary">${esc(h.summary)}</span></span></li>`;
    }).join('')}</ul>`;
  const asking = t.mode === 'lead' && t.stage !== 'stopped'
    ? `<form class="team-ask" id="team-ask"><b>New request</b> <span class="hint">The lead runs it through the team as the next quest. You can also just type it in the lead's terminal.</span>
        <textarea id="team-ask-text" rows="2" placeholder="Now add a --json flag to the output"></textarea>
        <div class="need-actions"><button class="small${['ready', 'done'].includes(t.stage) ? ' primary' : ''}">Give to the team</button></div></form>`
    : '';
  $('#team-body').innerHTML = `
    ${quest}
    <p>${esc(t.request ?? t.intent)}</p>
    ${t.touched ? `<p class="hint team-touched">⚠ The working copy changed while the specialists ${t.touched.stage === 'study' ? 'studied' : 'checked'} it (${ago(t.touched.at)}). The lead was told to look and undo what isn't its own.</p>` : ''}
    <div class="team-steps">${teamSteps(t)}</div>
    <p class="hint">${esc(STAGE_TEXT[t.stage] ?? t.stage)}${t.settings.critics ? ` · analysis round ${t.round}` : ''} · build round ${t.loop}${t.newProject ? ` · new project in <code>${esc(t.newProject)}</code>` : ''}${t.branch ? ` · branch <code>${esc(t.branch)}</code>` : ''}${t.outcome === 'merged' ? ' · merged into main' : ''}${t.costUsd ? ` · ${fmtCost(t.costUsd)}` : ''}
      ${t.prs.map((p) => ` · <a href="${esc(p.url)}" target="_blank" rel="noopener">PR #${p.number ?? ''}</a>`).join('')}</p>
    ${gate}
    <div class="race-table-wrap"><table class="race-table">
      <tr><th>Role</th><th>Agent</th><th>Status</th><th>Model</th><th>Cost</th></tr>
      ${t.members.map((m) => {
        const a = agents.get(m.id);
        const st = a ? statusOf(a) : m.status;
        return `<tr class="${m.turn ? 'diffing' : ''}"><td><b>${ROLE_NAME(m)}</b>${m.turn ? ' <span class="tag open">its turn</span>' : ''}</td>
          <td>${a ? `<a href="#${m.id}" data-team-goto="${m.id}">${esc(m.name)}</a>` : '<span class="hint">deleted</span>'}</td>
          <td><span class="pill ${st}">${pillText(st)}</span></td><td>${m.model ? esc(m.model) : '<span class="hint">default</span>'}</td><td>${fmtCost(m.costUsd)}${t.mode === 'lead' ? ' <span class="hint">with sub-agents</span>' : ''}</td></tr>`;
      }).join('')}
      ${t.subagents.map((r) => {
        const last = t.history.findLast((h) => h.role === r.role);
        return `<tr><td>${r.role[0].toUpperCase()}${r.role.slice(1)}</td><td><span class="hint">sub-agent of the lead</span></td>
          <td>${last ? `<span class="verdict-word ${GOOD.has(last.verdict) ? 'good' : 'bad'}">${esc(last.verdict)}</span> <span class="hint">${ago(last.at)}</span>` : '<span class="hint">—</span>'}</td>
          <td>${r.model ? esc(r.model) : '<span class="hint">lead\'s</span>'}</td><td></td></tr>`;
      }).join('')}
    </table></div>
    <h3>Handoffs</h3>
    ${t.history.length ? handoffs(t.history) : `<p class="hint">Nothing handed off yet. ${t.mode === 'specialists' ? 'The specialists are' : 'The analyst is'} reading the code.</p>`}
    ${asking}
    ${t.quests?.length
      ? `<h3>Earlier requests</h3>${t.quests.slice().reverse().map((q) => `<details class="team-quest"><summary><b>Quest ${q.n}</b> ${esc(q.request.split('\n')[0].slice(0, 100))} <span class="hint">· ${esc(q.outcome)}</span></summary>${q.history.length ? handoffs(q.history) : '<p class="hint">No handoffs.</p>'}</details>`).join('')}`
      : ''}
    ${teamFile ? `<div class="need-head"><b>${esc(teamFile.name.split('/').pop())}</b><span class="spacer"></span><button class="small ghost" data-team-file-close>Close</button></div><article class="md team-file">${md(teamFile.markdown)}</article>` : ''}`;
  for (const d of $('#team-body').querySelectorAll('details.team-quest')) if (openQuests.has(d.querySelector('summary b').textContent)) d.open = true;
}

$('#team-body').addEventListener('submit', (e) => {
  if (e.target.id !== 'team-ask') return;
  e.preventDefault();
  const text = $('#team-ask-text').value.trim();
  if (!text) return;
  const id = openTeamId;
  act(async () => {
    teams.set(id, await api('POST', `/teams/${id}/ask`, { text }));
    $('#team-ask-text').value = '';
    renderTeam();
  }, 'Given to the lead');
});

$('#team-close').onclick = () => {
  openTeamId = null;
  $('#team-dialog').close();
};
$('#team-stop').onclick = () => {
  if (!confirm("Stop the team? Its agents close (you can resume them); nothing is deleted.")) return;
  act(async () => teams.set(openTeamId, await api('POST', `/teams/${openTeamId}/stop`)), 'Team stopped');
};
$('#team-delete').onclick = () => {
  const id = openTeamId;
  const all = confirm('Also delete the team\'s agents and its worktree?\n\nOK: delete them too. Cancel: keep the agents, forget only the team.');
  act(async () => {
    await api('DELETE', `/teams/${id}${all ? '?agents=1' : ''}`);
    teams.delete(id);
    openTeamId = null;
    $('#team-dialog').close();
    render();
  });
};
$('#team-body').addEventListener('click', (e) => {
  const t = e.target;
  const go = t.closest('[data-team-goto]');
  if (go) {
    e.preventDefault();
    openTeamId = null;
    $('#team-dialog').close();
    showTab('agents');
    return select(go.dataset.teamGoto);
  }
  const file = t.closest('[data-team-file]');
  if (file) {
    e.preventDefault();
    return act(async () => {
      teamFile = await api('GET', `/teams/${openTeamId}/files/${encodeURIComponent(file.dataset.teamFile)}`);
      renderTeam();
      $('#team-body .team-file')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }
  if (t.closest('[data-team-file-close]')) {
    teamFile = null;
    return renderTeam();
  }
  const b = t.closest('[data-team-act]');
  if (!b) return;
  const note = $('#team-note')?.value.trim() || undefined;
  const id = openTeamId;
  const calls = {
    pr: () => api('POST', `/teams/${id}/finalize`, { mode: 'pr' }),
    publish: () => api('POST', `/teams/${id}/finalize`, { mode: 'publish' }),
    merge: () => api('POST', `/teams/${id}/finalize`, { mode: 'merge' }),
    keep: () => api('POST', `/teams/${id}/finalize`, { mode: 'keep' }),
    'plan-ok': () => api('POST', `/teams/${id}/plan`, { action: 'ok', note }),
    'plan-change': () => api('POST', `/teams/${id}/plan`, { action: 'change', note }),
    'fix-open': () => api('POST', `/teams/${id}/send-back`, { note: `Fix these points the specialists left open:\n${(teams.get(id)?.open ?? []).map((p) => `- ${p.label}: ${p.text}`).join('\n')}${note ? `\n\n${note}` : ''}` }),
    'send-back': () => api('POST', `/teams/${id}/send-back`, { note }),
    'fix-gaps': () => api('POST', `/teams/${id}/fix-gaps`, { note }),
    continue: () => api('POST', `/teams/${id}/resume`, { action: 'continue', note }),
    skip: () => api('POST', `/teams/${id}/resume`, { action: 'skip', note }),
  };
  const done = { 'fix-open': 'The lead is fixing them', 'plan-ok': 'Approved: the lead is building it', 'plan-change': 'The lead is writing a new plan', pr: 'The implementer is opening the PR', publish: 'The implementer is publishing it to GitHub', merge: 'Merged into main', keep: 'Done; the branch is kept', 'send-back': 'Sent back to the implementer', 'fix-gaps': 'A gap round started', continue: 'Another round started', skip: 'Moving on' };
  act(async () => {
    teams.set(id, await calls[b.dataset.teamAct]());
    renderTeam();
  }, done[b.dataset.teamAct]);
});

// ------------------------------------------------------------------ races

function raceBanner(a) {
  if (!a.raceId) return '';
  const r = races.get(a.raceId);
  const n = r?.rows.length ?? 0;
  return `<div class="bl-banner race">🏁 Race attempt${a.variant?.label ? ` <b>${esc(a.variant.label)}</b>` : ''}${n ? ` · ${n} attempts` : ''}${r?.winner === a.id ? ' · <b>winner</b>' : ''}
    <span class="spacer"></span><button class="small primary" data-race-open="${a.raceId}">Compare</button></div>`;
}

/** In its Results: a lesson of the repository its changes look like they repeat (echo.js). */
function echoRow(a) {
  const open = Object.entries(a.echoes ?? {}).filter(([, e]) => e.repeats && e.state === 'open');
  if (!open.length) return '';
  return `<div class="fence-row echo-row"><b>Repeats a past mistake?</b> <span class="hint">A lesson of this repository, learned from a change that went wrong; a model read its changes against it.</span>
    <ul>${open.map(([id, e]) => `<li><span>${esc(e.lesson)}</span>${e.where ? ` <code>${esc(e.where)}</code>` : ''}${e.why ? `<div class="hint">${esc(e.why)}</div>` : ''}
      <button class="small" data-act="echo-tell" data-lesson="${esc(id)}" title="Send it the lesson and where it looks repeated">Tell it</button> <button class="small ghost" data-act="echo-dismiss" data-lesson="${esc(id)}">Not the same</button></li>`).join('')}</ul></div>`;
}

/** In its Results: changing code outside its task (fence.js), with Allow and Pull it back. */
function fenceRow(a) {
  const drift = a.fence?.drift ?? [];
  if (!drift.length) return '';
  return `<div class="fence-row"><b>Outside its task</b> <span class="hint">It changes code that what it was asked and planned does not name.</span>
    <ul>${drift.map((d) => `<li><code>${esc(d.area)}</code> <span class="hint">${d.files.length} file${d.files.length === 1 ? '' : 's'}, ${d.lines} lines: ${esc(d.files.slice(0, 3).join(', '))}${d.files.length > 3 ? '…' : ''}</span> <button class="small" data-act="fence-allow" data-area="${esc(d.area)}" title="It belongs to the task: in scope from now on">Allow</button></li>`).join('')}</ul>
    <button class="small" data-act="fence-pull" title="Tell it to stay within the task and undo those changes unless they are needed">Pull it back</button></div>`;
}

/**
 * Its other paths being tried ({ n: { id, name } }), for Try this path in its Results; null when
 * none can be tried here (no repository, in a race of another kind, or itself trying a path).
 */
function pathTries(a) {
  const own = /^path-(\d+)$/.exec(a.variant?.label ?? '');
  if (a.kind !== 'task' || a.team || !(a.repo || a.workdir) || (a.raceId && !own) || (own && own[1] !== '1')) return null;
  const tries = {};
  for (const o of agents.values()) {
    const m = o.id !== a.id && a.raceId && o.raceId === a.raceId && /^path-(\d+)$/.exec(o.variant?.label ?? '');
    if (m) tries[m[1]] = { id: o.id, name: o.name };
  }
  return tries;
}

function openRace(id) {
  openRaceId = id;
  raceDiff = null;
  renderRace();
  renderTeam();
  if (!$('#race-dialog').open) $('#race-dialog').showModal();
  act(async () => races.set(id, await api('GET', `/races/${id}`)));
}

const fmtCost = (c) => (c ? `$${c.toFixed(2)}` : '—');
const testCell = (t) =>
  !t ? '<span class="hint">—</span>' : `<span class="test ${t.status}" title="${esc(t.output ?? '')}">${{ passed: t.runs > 1 ? `✓ passed ${t.runs}×` : '✓ passed', failed: t.runs > 1 ? `✗ failed ${t.runs}×` : '✗ failed', flaky: `≈ flaky ${t.passes}/${t.runs}`, running: '… running', queued: 'queued', error: '⚠ error' }[t.status] ?? t.status}${t.seconds != null ? ` <span class="hint">${t.seconds}s</span>` : ''}</span>`;

function renderRace() {
  const dlg = $('#race-dialog');
  if (!dlg.open && !openRaceId) return;
  const r = races.get(openRaceId);
  if (!r) {
    $('#race-body').innerHTML = '<p class="hint">Loading…</p>';
    return;
  }
  if ($('#race-body').contains(document.activeElement) && ['testCommand', 'testRuns'].includes(document.activeElement.name)) return;
  $('#race-title').textContent = `Race: ${r.intent.split('\n')[0].slice(0, 80)}`;
  // Tag a row only when it is strictly the best of several.
  const uniqueMin = (vals) => {
    const v = vals.filter((x) => x != null && x > 0);
    const m = Math.min(...v);
    return v.length > 1 && v.filter((x) => x === m).length === 1 ? m : null;
  };
  const cheapest = uniqueMin(r.rows.map((x) => x.costUsd));
  const smallest = uniqueMin(r.rows.map((x) => x.added + x.removed));
  $('#race-body').innerHTML = `
    <form class="race-tests" id="race-tests">
      <label>Test command <input name="testCommand" value="${esc(r.testCommand ?? '')}" placeholder="npm test" /></label>
      <label title="How many times it is run in each attempt. More than one shows a flaky test: one that passes in some runs and fails in others. With 1, a run that fails is run once more">Runs <input name="testRuns" type="number" min="1" max="5" value="${r.testRuns ?? 1}" /></label>
      <button class="small primary">Run in every attempt</button>
    </form>
    <div class="race-table-wrap"><table class="race-table">
      <tr><th>Attempt</th><th>Status</th><th>Outcome</th><th>Checks</th><th>Change</th><th>Tests</th><th>Cost</th><th>Time</th><th></th></tr>
      ${r.rows
        .map((x) => {
          const a = agents.get(x.id);
          const st = a ? statusOf(a) : x.status;
          return `<tr class="${r.winner === x.id ? 'winner' : ''} ${raceDiff?.agentId === x.id ? 'diffing' : ''}">
            <td><a href="#${x.id}" data-race-goto="${x.id}"><b>${esc(x.variant?.label ?? x.name)}</b></a>${x.variant?.model ? ` <span class="tag">${esc(x.variant.model)}</span>` : ''}${x.variant?.instructions ? `<div class="hint">${esc(x.variant.instructions)}</div>` : ''}</td>
            <td><span class="pill ${st}">${pillText(st)}</span></td>
            <td>${x.outcome ? esc(x.outcome) : '<span class="hint">—</span>'}</td>
            <td>${x.checks.total ? `✓${x.checks.passed}/${x.checks.total}${x.checks.failed ? ` <span class="fail">✗${x.checks.failed}</span>` : ''}` : '<span class="hint">—</span>'}</td>
            <td>${x.files ? `${x.files} file${x.files > 1 ? 's' : ''} <span class="add">+${x.added}</span> <span class="del">−${x.removed}</span>${x.added + x.removed === smallest ? ' <span class="tag">smallest</span>' : ''}` : '<span class="hint">no changes</span>'}</td>
            <td>${testCell(x.tests)}</td>
            <td>${fmtCost(x.costUsd)}${x.costUsd === cheapest ? ' <span class="tag">cheapest</span>' : ''}</td>
            <td>${x.minutes != null ? `${x.minutes} min` : '—'}</td>
            <td class="race-acts">
              <button class="small" data-race-diff="${x.id}">Diff</button>
              ${r.winner === x.id ? '<span class="tag open">winner</span>' : `<button class="small" data-race-pick="${x.id}">Pick</button>`}
            </td>
          </tr>`;
        })
        .join('')}
    </table></div>
    ${raceDiff
      ? `<div class="race-diff"><div class="need-head"><b>Changes in ${esc(r.rows.find((x) => x.id === raceDiff.agentId)?.variant?.label ?? '')}</b><span class="spacer"></span><button class="small ghost" data-race-diff-close>Close diff</button></div>
         <pre class="diff">${raceDiff.text ? diffHtml(raceDiff.text) : '<span class="hint">No changes yet.</span>'}</pre></div>`
      : '<p class="hint">Pick a winner when you have seen enough. You can delete the other attempts and their worktrees at the same time.</p>'}`;
}

function diffHtml(text) {
  return text
    .split('\n')
    .map((l) => {
      const cls = l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') ? 'meta' : l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '';
      return `<span class="${cls}">${esc(l)}</span>`;
    })
    .join('\n');
}

$('#race-close').onclick = () => {
  openRaceId = null;
  $('#race-dialog').close();
};
$('#race-delete').onclick = () => {
  if (!confirm('Forget this race? Its agents stay; only the comparison is removed.')) return;
  const id = openRaceId;
  act(async () => {
    await api('DELETE', `/races/${id}`);
    races.delete(id);
    openRaceId = null;
    $('#race-dialog').close();
    render();
  });
};
$('#race-body').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  act(async () => races.set(openRaceId, await api('POST', `/races/${openRaceId}/tests`, { command: f.get('testCommand'), runs: Number(f.get('testRuns')) || 1 })), 'Running tests');
});
$('#race-body').addEventListener('click', (e) => {
  const t = e.target;
  const go = t.closest('[data-race-goto]');
  if (go) {
    e.preventDefault();
    openRaceId = null;
    $('#race-dialog').close();
    showTab('agents');
    return select(go.dataset.raceGoto);
  }
  if (t.closest('[data-race-diff-close]')) {
    raceDiff = null;
    return renderRace();
  }
  const d = t.closest('[data-race-diff]');
  if (d) {
    return act(async () => {
      raceDiff = { agentId: d.dataset.raceDiff, text: (await api('GET', `/races/${openRaceId}/diff/${d.dataset.raceDiff}`)).diff };
      renderRace();
    });
  }
  const p = t.closest('[data-race-pick]');
  if (p) {
    const r = races.get(openRaceId);
    const label = r.rows.find((x) => x.id === p.dataset.racePick)?.variant?.label;
    if (!confirm(`Pick "${label}" as the winner?`)) return;
    const cleanup = r.rows.length > 1 && confirm('Also close and delete the other attempts, including their worktrees? (Cancel keeps them.)');
    return act(async () => races.set(openRaceId, await api('POST', `/races/${openRaceId}/pick`, { agent: p.dataset.racePick, cleanup })), 'Winner picked');
  }
});

// ------------------------------------------------------------------ detail

function prRow(a, p) {
  const state = p.isDraft ? 'draft' : (p.state ?? '').toLowerCase();
  const label = p.number ? `#${p.number}` : 'PR';
  return `<li>
    ${state ? `<span class="tag ${state}">${state}</span>` : ''}
    <a class="grow" href="${esc(p.url)}" target="_blank" rel="noopener" title="${esc(p.url)}">${label} ${esc(p.title ?? p.repo ?? p.url)}</a>
    <span class="tag" title="How this was found">${esc(p.source)}</span>
    <button class="link" data-unlink="pr" data-key="${esc(p.url)}" title="Remove">✕</button>
    ${p.state === 'OPEN' && (p.checks || p.review || p.mergeState) ? `<div class="pr-chips">${prChips(p, esc)}</div>` : ''}
  </li>`;
}

function bugRow(a, b) {
  const inner = b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.key)}</a>` : esc(b.key);
  return `<li>
    <span class="grow">${inner}${b.title ? ` <span class="hint">${esc(b.title)}</span>` : ''}</span>
    <span class="tag">${esc(b.source)}</span>
    <button class="link" data-unlink="bug" data-key="${esc(b.key)}" title="Remove">✕</button>
  </li>`;
}

// The drift row on an agent's page (drift.js): asked when its changes change, shown when there is a design.
const driftSeen = new Map(); // agent id → the change it was asked for
async function fillDrift(a) {
  const sig = `${a.id}|${Object.keys(a.changed ?? {}).length}|${a.lastChangeAt ?? ''}|${a.brief?.updatedAt ?? ''}`;
  let d = driftSeen.get(a.id);
  if (!d || d.sig !== sig) {
    d = { sig, v: await api('GET', `/agents/${a.id}/drift`).catch(() => null) };
    driftSeen.set(a.id, d);
  }
  const rows = document.querySelectorAll(`.drift-row[data-drift-for="${CSS.escape(a.id)}"]`);
  if (!d.v?.design || rows.length < 2) return;
  rows.forEach((r) => (r.hidden = false));
  const never = d.v.found.filter((x) => x.rule === 'never').length;
  rows[1].className = `drift-row${never ? ' bad' : ''}`;
  rows[1].textContent = d.v.found.length ? d.v.line : 'Follows the system design (no imports against it)';
}

// The simple view of the page below (simplepage.js), when chosen under ☰ → Agent page.
const simplePage = initSimplePage({ $, esc, redraw: () => renderDetail() });

function renderDetail() {
  renderNeeds();
  const a = agents.get(selectedId);
  $('#placeholder').hidden = Boolean(a);
  const body = $('#detail-body');
  body.hidden = !a;
  if (!a) return;
  setTimeout(() => fillDrift(a).catch(() => {}), 0); // once the page below is drawn

  // Keep whatever the user is typing across live re-renders.
  const active = document.activeElement;
  const keepAttr = active?.dataset?.field ? 'field' : active?.dataset?.draft ? 'draft' : null;
  const keep = body.contains(active) && keepAttr ? { attr: keepAttr, field: active.dataset[keepAttr], value: active.value, pos: active.selectionStart } : null;
  const drafts = Object.fromEntries([...body.querySelectorAll('[data-field]')].map((el) => [el.dataset.field, el.value]));

  const st = statusOf(a);
  const running = a.runtime.running;
  const totalCost = a.costUsd ?? 0;
  const u = a.usage ?? { total: 0 };
  const current = a.sessions.find((s) => s.id === a.sessionId);

  const html = `
    <div class="d-head">
      <div class="d-title">
        <h2>
          <select class="prio-select p${a.priority ?? 2}" data-priority="${a.id}" title="Priority: P0 most urgent … P3 lowest">
            ${[0, 1, 2, 3].map((p) => `<option value="${p}" ${p === (a.priority ?? 2) ? 'selected' : ''}>P${p}</option>`).join('')}
          </select>
          <span class="d-name">${esc(a.name)}</span> <span class="pill ${st}">${pillText(st)}</span>${a.kind === 'general' ? ' <span class="tag">general</span>' : ''}</h2>
        <p class="intent">${a.synopsis?.text ? `<b>${esc(a.synopsis.text)}</b>${a.synopsis.source === 'jira' ? ` <span class="hint">· ${esc(a.synopsis.key)}</span>` : ''}<br><span class="hint">${esc(a.intent)}</span>` : esc(a.intent || (a.kind === 'general' ? 'General session: ask Claude anything in the terminal.' : a.kind === 'assistant' ? 'Your assistant: it checks for new work every few minutes and starts agents for it. Settings and activity: Assistant in the top bar.' : ''))}</p>
      </div>
      <div class="d-actions">
        ${a.status === 'error' && !a.workdir
          ? `<button class="primary" data-act="start" title="Run the clone / worktree setup again">Retry setup</button>
             ${running ? '<button data-act="terminal">Open terminal</button>' : ''}`
          : a.status === 'preparing' && !running
            ? `<button class="primary" data-act="plan" title="Talk the task through with Claude while the workspace is prepared">Plan while it clones</button>`
            : `<button class="primary" data-act="terminal">${running ? 'Open' : 'Resume & open'} ${convoUi.on() ? 'conversation' : 'terminal'}</button>`}
        ${running
          ? `<button data-act="stop" title="Close the claude process; the session ID is kept">Close session</button>`
          : a.status === 'error' && !a.workdir
            ? ''
            : `<button data-act="start" ${a.status === 'preparing' ? 'disabled' : ''}>Resume in background</button>`}
        <button data-act="shell" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="A separate terminal in this agent's folder for running commands by hand">Open shell</button>
        ${a.kind === 'assistant' ? '' : '<button data-act="side" title="A quick conversation about this agent with an AI buddy, while it keeps working. Send what matters to the agent when you like">Ask on the side</button>'}
        ${noRepo(a) ? '' : `<button data-act="changes" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="Read its changes, comment on lines for the agent, commit and open a pull request">Review changes${a.git?.dirtyFiles ? ` <span class="count">${a.git.dirtyFiles}</span>` : ''}</button>`}
        ${a.aiReview?.verdict ? `<button data-act="overview" title="The AI review: what's done, what's missing, the risks">Overview${a.aiReview.seen ? '' : ' <span class="count">new</span>'}</button>` : ''}
        ${a.questions?.length ? `<button data-act="questions" title="What the agent asked you, and your answers">Questions${openQuestions(a) ? ` <span class="count">${openQuestions(a)}</span>` : ''}</button>` : ''}
        ${a.conflicts?.length ? `<button data-act="overlaps" title="Other agents changing the same files or features: which, who should merge first, and what to do">⚔ Overlaps <span class="count">${a.conflicts.length}</span></button>` : ''}
        ${a.workdir && !(running && convoUi.on()) ? '<button data-act="conversation" title="What you asked and what it said, as messages, with its steps folded; a closed session is not resumed">Conversation</button>' : ''}
        ${noRepo(a) ? '' : '<button data-act="timeline" title="Its work from the start to now: each ask closed and each pull request, dated, with what it changed">Timeline</button>'}
        <button data-act="edit" title="Change its name, request, project, priority, permission mode or model">Edit</button>
        <div class="menu-wrap d-more">
          <button type="button" data-act="more" aria-haspopup="menu" aria-expanded="${moreFor === a.id}" title="More for this agent: a new session, the desktop app, Debug, Security audit, Reverse engineer, MCP tools, Fork, Refresh, Keep, Delete">More ▾</button>
          <div class="menu" role="menu" ${moreFor === a.id ? '' : 'hidden'}>
            <button data-act="fresh" ${running || a.status === 'preparing' ? 'disabled' : ''} title="Start over with a new session ID (old ones are kept)">New session</button>
            ${noRepo(a) ? '' : `<button data-act="design-map" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="Architecture's Code view at the folder holding its changes: where they sit in the code, and what else uses what it changed">Where its changes sit</button>`}
            ${(a.engine ?? 'claude') === 'claude' && a.isolation !== 'container' && !a.movedTo && !REMOTE ? `<button data-act="desktop" ${a.sessionId && a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="Continue this conversation in the Claude desktop app. Its session here closes; Resume here later picks up what was said there">Open in Claude desktop</button>` : ''}
            <button data-act="debug" class="desk-only" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="Debug with this agent: say what to debug (a failure, instability at scale, slowness under load). It investigates in its session and writes a report beside it: animated diagrams of the code path and data flow, findings and recommended fixes">Debug${a.specDocs?.debug ? ' <span class="count">report</span>' : ''}</button>
            <button data-act="security" class="desk-only" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="Security audit with this agent: it maps where untrusted input comes in, follows it through the code, checks each finding a second time, and writes a report beside its session: the attack surface, findings by severity with evidence and fixes, and what was not covered. It changes no code until you ask for fixes">Security audit${a.specDocs?.security ? ' <span class="count">report</span>' : ''}</button>
            <button data-act="reverse" class="desk-only" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="Reverse engineer with this agent and REA's tools: name a target (an app's folder, a binary, a website) and what you want to understand. It investigates in its session and writes a report beside it: how it works with animated diagrams, the evidence, what could not be determined, and a plan to build your own version">Reverse engineer${a.specDocs?.reverse ? ' <span class="count">report</span>' : ''}</button>
            <button data-act="mcp" ${a.workdir && a.status !== 'preparing' ? '' : 'disabled'} title="The MCP servers and tools Claude Code has in this agent's folder; run one in its session or once in the workspace">MCP tools</button>
            ${a.isolation === 'container' ? '' : `<button data-act="attach" title="Skills and MCP servers of its own, on top of what Claude Code has here: add them while it works">Skills and MCP servers…${a.attached?.skills?.length || a.attached?.servers?.length ? ` <span class="count">${(a.attached.skills?.length ?? 0) + (a.attached.servers?.length ?? 0)}</span>` : ''}</button>`}
            ${noRepo(a) ? '' : '<button data-act="trace" title="Its work as one chain: the request, what done means point by point with the code, tests and checks behind each, the pull request, and the outcome after it shipped">Traceability</button>'}
            ${noRepo(a) ? '' : `<button data-act="outcome-open" title="The one number this work is for, read before it merges and again days after">${a.outcome ? 'Outcome' : 'Measure the outcome…'}</button>`}
            ${noRepo(a) || a.cloud || !a.worktree ? '' : `<button data-act="cloud-move" ${a.workdir && a.git?.branch && a.status !== 'preparing' ? '' : 'disabled'} title="Before this computer goes off: its changes are committed and pushed to its branch, its session here closes, and an agent on GitHub Actions carries on from there. Continue here brings the work back">Move to cloud…</button>`}
            <button data-act="fork" ${a.workdir && a.git?.branch ? '' : 'disabled'} title="A new agent with this one's code and conversation, in its own worktree, to try another approach">Fork</button>
            <button data-act="refresh" title="Re-scan git, PRs and transcripts">Refresh</button>
            <button data-act="keep" class="${a.keep ? 'on' : ''}" title="${a.keep ? 'Kept: clean up never closes or deletes it. Click to let clean up handle it again' : 'Clean up never closes or deletes an agent marked Keep'}">${a.keep ? 'Kept' : 'Keep'}</button>
            <div class="menu-sep"></div>
            <button class="danger" data-act="delete">Delete</button>
          </div>
        </div>
      </div>
    </div>
    ${(() => {
      const it = a.backlogItem && backlogState.items.find((x) => x.id === a.backlogItem);
      if (!it) return '';
      return `<div class="bl-banner ${it.status}">Backlog item <code>${it.id}</code>: <b>${esc(it.status)}</b>
        ${it.status === 'review' ? `<span class="spacer"></span><button class="small primary" data-backlog-accept="${it.id}">Accept</button> <button class="small" data-backlog-reopen="${it.id}">Reopen</button>` : ''}</div>`;
    })()}
    ${a.error ? `<div class="error-box">${esc(a.error)}</div>` : ''}
    ${a.desktop && !running ? `<p class="hint">Continued in the <b>Claude desktop app</b> ${ago(a.desktop.at)}. Messages for it wait here; <b>Resume</b> picks up what was said there (close it in the desktop app first).</p>` : ''}
    ${a.cloud ? `<p class="hint">☁ <b>Working in the cloud</b> (GitHub Actions, run <code>${esc(a.cloud.runId)}</code>) since ${ago(a.cloud.at)}, from its branch ${esc(a.cloud.branch)}. When the run is done, <button type="button" class="small" data-act="cloud-back">Continue here</button> brings its work back to this agent, which resumes. ☰ → Cloud runs follows it.</p>` : ''}
    ${a.movedTo ? `<p class="hint">Moved to <b>${esc(a.movedTo.machine)}</b> ${ago(a.movedTo.at)}: it continues there with the same conversation and work. This copy stays closed; delete it when you no longer need its folder.</p>` : ''}
    ${a.movedFrom ? `<p class="hint">Moved here from <b>${esc(a.movedFrom.machine ?? 'another machine')}</b> ${ago(a.movedFrom.at)}, with its conversation and uncommitted work.</p>` : ''}
    ${a.continuedOn ? `<p class="hint">Continued on ${esc(a.continuedOn.label ?? a.continuedOn.engine)} as <a href="#${a.continuedOn.agentId}" data-goto="${a.continuedOn.agentId}">${esc(a.continuedOn.name)}</a> ${ago(a.continuedOn.at)}, in the same folder and branch.</p>` : ''}
    ${a.continuesFrom ? `<p class="hint">Carries on <a href="#${a.continuesFrom.agentId}" data-goto="${a.continuesFrom.agentId}">${esc(a.continuesFrom.name)}</a>'s work (it ran on ${esc(a.continuesFrom.label ?? a.continuesFrom.engine)}), from ${ago(a.continuesFrom.at)}.</p>` : ''}
    ${!running && a.closedBy === 'cap' ? `<p class="hint">Closed ${ago(a.closedAt)} to stay under the limit on open agents (Settings), as the one idle longest. Resume it any time${a.keep ? '' : ', or mark it Keep'}.</p>` : ''}
    ${!running && a.closedBy === 'idle' ? `<p class="hint">Closed ${ago(a.closedAt)} after a few hours with no activity (Settings). Resume it any time, with its conversation${a.keep ? '' : ', or mark it Keep'}.</p>` : ''}
    ${!running && a.closedBy === 'cleanup' ? `<p class="hint">Closed by clean up ${ago(a.closedAt)}, after a while with no activity. Resume it any time${a.keep ? '' : ', or mark it Keep'}.</p>` : ''}
    ${a.status === 'preparing'
      ? `<div class="progress-box">
          <div>${esc(progressText(a.progress) || 'Preparing workspace…')}</div>
          ${a.progress?.step ? `<div class="bar"><span style="width:${a.progress.percent}%"></span></div>` : ''}
          <div class="hint">${a.runtime.planning
            ? 'A planning session is running in the terminal. It moves into the repo, with the whole conversation, once the workspace is ready.'
            : 'Claude starts as soon as the workspace is ready. Use <b>Plan while it clones</b> to clarify the task with Claude meanwhile. Deleting the agent cancels setup.'}</div>
        </div>`
      : ''}
    ${a.runtime.planning && a.workdir && a.status !== 'preparing'
      ? `<div class="ready-box">
          <span>The workspace is ready. The planning session moves into the repo as soon as Claude is idle and you pause typing, or now:</span>
          <button class="primary small" data-act="handoff">Continue in repo</button>
        </div>`
      : ''}
    ${a.runtime.attention ? `<div class="error-box">${esc(a.runtime.attention)}: the agent is waiting for an answer. Open its terminal to respond.</div>` : ''}
    ${raceBanner(a)}
    ${teamBanner(a)}
    ${a.builds ? builtUi.panel(a) : ''}
    ${a.forkOf ? `<div class="bl-banner">⑂ Forked from <a href="#${a.forkOf.agentId}" data-goto="${a.forkOf.agentId}">${esc(a.forkOf.name)}</a>${a.forkOf.checkpoint ? ` at checkpoint ${a.forkOf.checkpoint}` : ''} ${ago(a.forkOf.at)}</div>` : ''}
    ${(() => {
      // The AI review, the questions and the overlaps have their own panels (Overview, Questions, Overlaps).
      const items = needsFor(a, { both: true }).filter((it) => !['review', 'question', 'conflict'].includes(it.kind));
      return items.length ? `<div class="needs">${items.map((it) => needCard(it, { inDetail: true })).join('')}</div>` : '';
    })()}
    ${a.outbox ? `<div class="hint outbox-note">✉ ${a.outbox} message${a.outbox > 1 ? 's' : ''} waiting to be typed into the session when the agent is idle</div>` : ''}

    ${briefPanel(a)}

    <div class="grid">
      <div class="card">
        <h3>Session</h3>
        <dl class="kv">
          <dt>Session ID</dt><dd><code>${esc(a.sessionId)}</code>${copyBtn(a.sessionId)}</dd>
          <dt>Title</dt><dd>${esc(current?.title ?? '—')}</dd>
          <dt>Agent ID</dt><dd><code>${a.id}</code></dd>
          <dt>Last output</dt><dd>${a.runtime.lastOutputAt ? ago(a.runtime.lastOutputAt) : current?.lastActivity ? ago(current.lastActivity) : '—'}</dd>
          <dt>Tokens</dt><dd class="tokens">${u.total
            ? `<button class="link tok-toggle" data-tokens="${a.id}" title="Input + output tokens. Click for the full breakdown.">${fmtTokens(ioOf(u))} I/O ${tokensOpen.has(a.id) ? '▾' : '▸'}</button>
               ${tokensOpen.has(a.id)
                 ? `<div class="tok-detail">${fmtTokens(u.input)} in · ${fmtTokens(u.output)} out · ${fmtTokens(u.cacheRead)} cache read · ${fmtTokens(u.cacheCreation)} cache write
                    <br>${fmtTokens(u.total)} total incl. cache · ${u.requests} requests</div>`
                 : ''}`
            : '—'}</dd>
          <dt>Cost</dt><dd>${totalCost ? `$${totalCost.toFixed(2)}${a.budgetUsd ? ` of its $${a.budgetUsd.toFixed(2)} budget ${budgetMeter(totalCost, a.budgetUsd)}` : ''} <span class="hint">(reported by Claude Code)</span>` : a.budgetUsd ? `— <span class="hint">budget $${a.budgetUsd.toFixed(2)}</span>` : '—'}${a.budgetHit ? ' <span class="tag fail" title="Its session was closed at its budget; raise it in Edit to continue">budget reached</span>' : ''}</dd>
          <dt>Mode</dt><dd>${esc(a.permissionMode)}${a.model ? ` · ${esc(a.model)}` : ''}</dd>
        </dl>
      </div>

      <div class="card">
        <h3>Workspace</h3>
        <dl class="kv">
          <dt>Folder</dt><dd><code>${esc(a.workdir ?? (a.status === 'preparing' ? 'preparing…' : '—'))}</code>${a.workdir ? copyBtn(a.workdir) : ''}</dd>
          <dt>Project</dt><dd>${esc(a.projectInfo?.full || a.projectInfo?.name || '—')} ${noRepo(a) ? '' : '<button class="link" data-act="project" title="Move this agent under another project">✎ Move</button>'}</dd>
          <dt>Repo</dt><dd>${a.repo ? `<code>${esc(a.repo)}</code>` : '—'}</dd>
          <dt>Branch</dt><dd>${a.git?.branch ? `<code>${esc(a.git.branch)}</code>` : '—'}${a.git?.dirtyFiles ? ` <span class="tag">${a.git.dirtyFiles} changed</span>` : ''}</dd>
          <dt>Head</dt><dd>${a.git?.head ? `<code>${esc(a.git.head.sha)}</code> ${esc(a.git.head.subject)}` : '—'}</dd>
          ${a.baseRef ? `<dt>Branched from</dt><dd><code>${esc(a.baseRef)}</code></dd>` : ''}
          ${a.worktree ? `<dt>Worktree of</dt><dd><code>${esc(a.sourceDir)}</code></dd>` : ''}
          <dt class="drift-row" data-drift-for="${esc(a.id)}" hidden title="Its change against the project's system design (☰ → System design), read from the imports of the files it changed">Design</dt><dd class="drift-row" data-drift-for="${esc(a.id)}" hidden></dd>
          ${a.ready?.summary ? `<dt title="What was in its worktree before it started: copied from your checkout, cloned, or set up by the project's setup command (⚙ on the project)">Ready</dt><dd${a.ready.setup && !a.ready.setup.ok ? ' class="bad"' : ''}>${esc(a.ready.summary)}${a.ready.setup?.log ? ` · <span class="muted" title="${esc(a.ready.setup.tail ?? '')}">log: <code>${esc(a.ready.setup.log)}</code></span>` : ''}</dd>` : ''}
          ${a.laneInfo ? `<dt title="Its own ports and name ending, in its environment and instructions, so what it starts doesn't collide with another agent's. What it listens on now is in OS">Lane</dt><dd>ports <code>${a.laneInfo.first}–${a.laneInfo.last}</code> · names end with <code>${esc(a.laneInfo.suffix)}</code></dd>` : ''}
          ${noRepo(a) ? '' : `<dt>Repo memory</dt><dd><button class="link" data-act="memory" title="What agents learned working in this repo; every agent here gets it">View and edit</button></dd>`}
        </dl>
      </div>

      <div class="card">
        <h3>Pull requests <span>${a.prs.length || ''}</span></h3>
        <ul class="links">${a.prs.length ? a.prs.map((p) => prRow(a, p)).join('') : '<li class="none">None detected yet</li>'}</ul>
        <form class="add-link" data-link="pr">
          <input data-field="pr" placeholder="Link a PR URL" value="${esc(drafts.pr ?? '')}" />
          <button class="small">Add</button>
        </form>
      </div>

      <div class="card">
        <h3>Bugs <span>${a.bugs.length || ''}</span></h3>
        <ul class="links">${a.bugs.length ? a.bugs.map((b) => bugRow(a, b)).join('') : '<li class="none">None detected yet</li>'}</ul>
        <form class="add-link" data-link="bug">
          <input data-field="bug" placeholder="Bug key or URL, e.g. PROJ-123" value="${esc(drafts.bug ?? '')}" />
          <button class="small">Add</button>
        </form>
      </div>

      <div class="card">
        <h3>Session history <span>${a.sessions.length}</span></h3>
        <table class="sessions">
          <tr><th>ID</th><th>Title</th><th title="Input + output tokens">I/O tokens</th><th>Active</th><th></th></tr>
          ${[...a.sessions]
            .reverse()
            .map(
              (s) => `<tr class="${s.id === a.sessionId ? 'current' : ''}">
              <td><code title="${esc(s.id)}">${s.id.slice(0, 8)}</code>${copyBtn(s.id)}</td>
              <td>${esc(s.title ?? '')}</td>
              <td title="${s.usage ? esc(usageTitle(s.usage)) : ''}">${s.usage ? fmtTokens(ioOf(s.usage)) : ''}</td>
              <td>${ago(s.lastActivity ?? s.lastStartedAt)}</td>
              <td>${s.id === a.sessionId ? 'current' : running ? '' : `<button class="small" data-resume-session="${s.id}">Resume</button>`}</td>
            </tr>`,
            )
            .join('')}
        </table>
      </div>

      ${checkpointsCard(a)}

      <div class="card">
        <h3>Notes</h3>
        <textarea class="notes" data-field="notes" placeholder="Anything worth remembering about this agent">${esc(drafts.notes ?? a.notes ?? '')}</textarea>
      </div>
    </div>`;
  const changed = morph(body, simplePage.page(html, a));
  if (!changed) return;

  renderDiagrams(body);
  markOverflow(body);

  if (keep) {
    const el = body.querySelector(`[data-${keep.attr}="${CSS.escape(keep.field)}"]`);
    if (el) {
      el.value = keep.value;
      el.focus();
      el.setSelectionRange?.(keep.pos, keep.pos);
    }
  }
}

const VIEWS = {
  list: () => renderList(),
  backlog: () => renderBacklog(),
  land: () => landUi.render(),
  inbox: () => renderInbox(),
  race: () => renderRace(),
  team: () => renderTeam(),
  doc: () => renderDocDialog(),
  detail: () => renderDetail(),
  overlay: () => term.syncOverlay(),
  watch: () => watchUi?.render(),
  groups: () => groupsUi?.render(),
  standup: () => standupUi?.render(),
  glance: () => glanceUi?.render(),
  readfirst: () => readFirstUi.render(),
};
const ALL_VIEWS = Object.keys(VIEWS);

function render() {
  dirty.clear();
  perf.draw(ALL_VIEWS);
}

// Live updates come many times a second when many agents work. They mark the views they touch,
// and those are drawn once in the next frame, so typing never waits behind a run of redraws.
const dirty = new Set();
let drawQueued = false;

function invalidate(views = ALL_VIEWS) {
  for (const v of views) dirty.add(v);
  if (drawQueued) return;
  drawQueued = true;
  const draw = () => {
    if (!drawQueued) return;
    drawQueued = false;
    const views = ALL_VIEWS.filter((v) => dirty.has(v));
    dirty.clear();
    perf.draw(views);
  };
  requestAnimationFrame(draw);
  // A background tab gets no frames; it still keeps its title ("(2) needs input") current.
  setTimeout(draw, 500);
}

// ?perf: how long redraws take, in a corner of the page.
const perf = {
  on: new URLSearchParams(location.search).has('perf'),
  runs: [], // [at, ms, { view: ms }] over the last 5 seconds
  draw(views) {
    boardUi?.refresh();
    if (!this.on) {
      for (const v of views) VIEWS[v]();
      return;
    }
    const each = {};
    const t = performance.now();
    for (const v of views) {
      const t0 = performance.now();
      VIEWS[v]();
      each[v] = performance.now() - t0;
    }
    const now = performance.now();
    this.runs = [...this.runs.filter(([at]) => now - at < 5000), [now, now - t, each]];
    const ms = this.runs.map(([, d]) => d).sort((x, y) => x - y);
    const by = {};
    for (const [, , e] of this.runs) for (const [v, d] of Object.entries(e)) by[v] = (by[v] ?? 0) + d;
    const top = Object.entries(by).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([v, d]) => `${v} ${Math.round((d / ms.reduce((x, y) => x + y, 0)) * 100)}%`);
    const el = $('#perf') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'perf', className: 'perf' }));
    el.textContent = `redraw ${ms[ms.length >> 1].toFixed(1)} ms · p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(1)} ms · ${(ms.length / 5).toFixed(1)}/s · ${top.join(' ')}`;
  },
};

function select(id) {
  // An agent picked from the list or a view takes the pane a docked view was in.
  if (id) {
    dock?.closeAll();
    columns?.showPage();
  }
  selectedId = id;
  // Closing the terminal puts its agent in the address; the one switched to goes there after.
  if (term.agentId && term.agentId !== id) term.close();
  history.replaceState(null, '', id ? `#${id}` : '#');
  render();
}

// ------------------------------------------------------------------ terminal

/**
 * Find `q` in an agent's terminal once it is open with its output: a search result from its
 * conversation. Its earlier output may be gone from the terminal; then the find bar says None.
 */
function findInTerminal(id, q, tries = 20, typed = false) {
  if (selectedId !== id) return;
  if (term.agentId === id && term.reading()) term.read(false, { keep: false });
  const open = term.agentId === id && term.xterm && term.find;
  if (open) {
    const input = $('#term-find input');
    // Once typed in, it is the person's: changed since, it is left alone.
    if (typed && input.value !== q) return;
    input.value = q;
    typed = true;
    term.find.open();
    // Found, or its output has had time to come: done. Otherwise look again as it arrives.
    if ($('#term-find .term-find-n').textContent !== 'None' || tries <= 0) return;
  } else if (tries <= 0) return;
  setTimeout(() => findInTerminal(id, q, tries - 1, typed), 250);
}

const term = {
  agentId: null,
  ws: null,
  xterm: null,
  fit: null,

  ensure() {
    if (this.xterm) return;
    this.xterm = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: termFont(),
      scrollback: 10000,
      theme: { background: '#0f1117' },
      allowProposedApi: true,
    });
    this.fit = new FitAddon();
    this.xterm.loadAddon(this.fit);
    this.xterm.open($('#terminal'));
    // A table copied from it pastes as a table in an email or a document (termcopy.js).
    richCopy($('#terminal'), () => this.xterm?.getSelection());
    // On a phone, tapping the terminal doesn't bring up the keyboard over it (and puts it away if
    // it is up): you write in the reply box below, and the key bar has the keys. A keyboard
    // attached to a tablet still types into it.
    if (matchMedia('(pointer: coarse)').matches) this.xterm.textarea?.setAttribute('inputmode', 'none');
    this.xterm.onData((d) => {
      // Replaying the backlog makes xterm answer the color and cursor queries in it again; those
      // answers are stale, and the program would get them as typing.
      if (this.replaying) return;
      lastTyped = Date.now();
      this.lead();
      this.send({ t: 'i', d });
    });
    // Shown in a split-screen group too (or another window): the view typed in sets the size.
    this.xterm.onResize(({ cols, rows }) => !this.follow && (sentSize(this, cols, rows), this.send({ t: 'r', cols, rows })));
    new ResizeObserver(() => (this.follow ? scaleToFit(this, $('#terminal')) : this.refit())).observe($('#terminal'));
    window.addEventListener('agentmgr-termfont', () => newFont(this, () => this.refit(), $('#terminal')));
    touchScroll($('#terminal'), this.xterm);
    pinchFont($('#terminal'));
    // Find (Cmd+F in it on a Mac; Ctrl+Shift+F elsewhere, as Ctrl+F is the agent's), and ↓ Latest
    // while scrolled up from the newest output.
    this.find = termFind($('#term-find'), () => this.xterm);
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    this.xterm.attachCustomKeyEventHandler((e) => {
      const findKey = e.key.toLowerCase() === 'f' && !e.altKey && (mac ? e.metaKey && !e.ctrlKey && !e.shiftKey : e.ctrlKey && e.shiftKey);
      if (e.type !== 'keydown' || !findKey) return true;
      e.preventDefault();
      this.find.open();
      return false;
    });
    const latest = () => {
      const b = this.xterm.buffer.active;
      $('#term-latest').hidden = b.viewportY >= b.baseY;
    };
    this.xterm.onScroll(latest);
    this.xterm.onWriteParsed(latest);
    $('#term-latest').onclick = () => {
      this.xterm.scrollToBottom();
      latest();
    };
  },

  send(msg) {
    this.conn?.send(msg);
  },

  follow: false,
  lead() {
    leadSize(this, () => this.fit.fit(), (m) => this.send(m));
  },

  refit() {
    if (!this.agentId || this.follow) return;
    try {
      this.fit.fit();
    } catch {}
  },

  kind: 'claude', // 'claude' = the agent's session, 'shell:N' = shell N in its folder
  shellExited: false,

  open(id, kind = 'claude') {
    if (kind === 'code') return this.openCode(id);
    $('#term-wrap').classList.remove('coding');
    if (isBrowser(kind)) return this.openBrowser(id, kind);
    liveView.close();
    $('#term-wrap').classList.remove('browsing');
    if (isShell(kind)) kind = `shell:${shellNum(kind)}`;
    history.replaceState(null, '', `#${id}/${isShell(kind) ? kind : 'term'}`);
    $('#term-wrap').hidden = false;
    $('#detail').classList.add('with-term');
    this.ensure();
    if (this.agentId === id && this.kind === kind && this.conn) {
      this.xterm.focus();
      return;
    }
    this.disconnect();
    this.agentId = id;
    this.kind = kind;
    loadDraft();
    this.shellExited = false;
    ownFont(this);
    this.xterm.reset();
    if (!$('#term-find').hidden) this.find.close();
    $('#term-latest').hidden = true;
    this.syncOverlay();
    requestAnimationFrame(() => this.refit());
    this.connect(id, kind);
  },

  /**
   * The terminal's stream. Dropped (the daemon restarted, the network went, the phone slept), it
   * connects again by itself, waiting 1 s and doubling up to 15 s, at once when the page is back
   * in view or online; the daemon's hello then redraws the screen.
   */
  connect(id, kind, attempt = 0) {
    clearTimeout(this.retry);
    this.retry = null;
    let opened = false;
    const conn = openStream(
      { agentId: id, kind },
      {
        onOpen: () => {
          opened = true;
          this.refit();
          this.send({ t: 'r', cols: this.xterm.cols, rows: this.xterm.rows });
        },
        onMessage: (msg) => this.conn === conn && this.onMessage(msg),
        onClose: (ev) => {
          if (this.conn !== conn) return;
          this.conn = null;
          if (ev.code === 1008) return toast(`Terminal unavailable: ${ev.reason}`, 5000);
          if (ev.reason === 'agent removed') return;
          const next = opened ? 0 : attempt + 1;
          if (opened) this.xterm.write('\r\n\x1b[2m[connection lost; connecting again…]\x1b[0m\r\n');
          this.retryNow = () => this.agentId === id && this.kind === kind && !this.conn && this.connect(id, kind, next);
          this.retry = setTimeout(this.retryNow, Math.min(15_000, 1000 * 2 ** next));
        },
        onInputLost: () => this.conn === conn && toast('Some typing did not reach the computer (connection lost); check the terminal before going on', 8000),
      },
    );
    this.conn = conn;
  },

  onMessage(msg) {
    {
      if (msg.t === 'hello') {
        // Also sent again after a reconnect: start from a clean screen and replay.
        this.xterm.reset();
        this.replaying = true;
        this.xterm.write(msg.backlog, () => (this.replaying = false));
        // Not while you work in a split-screen group, or in another text box or a window over the
        // page (a reconnect would take the keyboard from there).
        const at = document.activeElement;
        const elsewhere = at && !$('#terminal').contains(at) && (at.matches('input, textarea, select, [contenteditable]') || at.closest('dialog[open]'));
        if (!matchMedia('(pointer: coarse)').matches && !groupsUi?.activeSplit() && !elsewhere) this.xterm.focus();
      } else if (msg.t === 'size') {
        return followSize(this, msg.cols, msg.rows, $('#terminal'));
      } else if (msg.t === 'error') {
        toast(`Terminal unavailable: ${msg.error}`, 5000);
      } else if (msg.t === 'o') {
        // Output is most of what arrives (every keystroke's echo): nothing else on the page changes.
        return this.xterm.write(msg.d);
      } else if (msg.t === 'exit') {
        if (isShell(this.kind)) this.shellExited = true;
        else this.xterm.write(`\r\n\x1b[2m[claude exited with code ${msg.code}; session kept]\x1b[0m\r\n`);
      }
      this.syncOverlay();
    }
  },

  /** The agent's session shown as messages (conversation.js), over its terminal. */
  reading() {
    return Boolean(this.agentId && this.kind === 'claude' && convoUi.on());
  },
  /** Conversation (true) or terminal, for the agent's own session. */
  read(on, how) {
    convoUi.set(on, how);
    this.syncOverlay();
    render(); // Open terminal, or Open conversation
    if (!on && this.agentId && !matchMedia('(pointer: coarse)').matches) this.xterm?.focus();
  },

  syncOverlay() {
    if (isBrowser(this.kind)) return this.renderTabs();
    if (this.kind === 'code') {
      $('#term-overlay').hidden = true;
      return this.renderTabs();
    }
    const a = this.agentId && agents.get(this.agentId);
    const shell = isShell(this.kind);
    const closed = shell ? this.shellExited : a && !a.runtime.running && a.status !== 'preparing';
    $('#term-overlay').hidden = !a || !closed || this.reading();
    $('#term-overlay-msg').textContent = shell ? 'The shell has exited.' : "This agent's session is closed.";
    $('#term-resume').textContent = shell ? 'Start a new shell' : 'Resume session';
    this.renderTabs();
    if (a) {
      $('#term-title').textContent = shell ? `shell ${shellNum(this.kind)} · ${a.workdir}` : `${a.name} · session ${a.sessionId}`;
    }
  },

  /** One tab per running shell, plus the one being viewed even if it has exited. */
  renderTabs() {
    renderSignIn();
    const a = this.agentId && agents.get(this.agentId);
    // Whose session this is, for when the detail above is out of view (expanded, full screen, phone).
    Object.assign($('#term-agent'), { textContent: a?.name ?? '', title: a ? `${a.name}${a.intent && a.intent !== a.name ? `\n${a.intent}` : ''}` : '' });
    // The agent's own session tab is named after its engine (Codex, Muse Code, …).
    $('.term-tab[data-kind="claude"]').textContent = ENGINE_LABEL[a?.engine] ?? 'Claude';
    sidePane?.follow(this.agentId);
    const reading = this.reading();
    $('#term-wrap').classList.toggle('reading', reading);
    $('#term-wrap').classList.toggle('session-closed', !a?.runtime.running);
    $('#convo-flip').textContent = reading ? 'Terminal' : 'Conversation';
    $('#convo-flip').hidden = this.kind !== 'claude';
    if (reading) convoUi.show(this.agentId);
    else convoUi.hide();
    renderAnswers(a, this.kind);
    syncNextWaiting();
    const nums = new Set(a?.runtime.shells ?? []);
    if (isShell(this.kind)) nums.add(shellNum(this.kind));
    $('#shell-tabs').innerHTML = [...nums]
      .sort((x, y) => x - y)
      .map((n) => `<button class="term-tab" data-kind="shell:${n}" role="tab" title="Shell ${n} in the agent's folder">Shell ${n}<span class="x" data-close="${n}" title="Close this shell">×</span></button>`)
      .join('');
    $('#browser-tabs').innerHTML = (a?.browsers ?? [])
      .map((t) => `<button class="term-tab" data-kind="browser:${t.n}" role="tab" title="${esc(t.url)}">🌐 ${esc(browserLabel(t.url))}<span class="x" data-drop-browser="${t.n}" title="Close this browser tab">×</span></button>`)
      .join('');
    for (const tab of document.querySelectorAll('.term-tab[data-kind]')) tab.classList.toggle('active', tab.dataset.kind === this.kind && !reading);
    $('#convo-tab').classList.toggle('active', reading);
    $('#browser-new').classList.toggle('active', this.kind === 'browser:new');
    $('#shell-new').disabled = !a?.workdir || a.status === 'preparing';
    $('#preview-open').disabled = $('#share-open').disabled = !a?.workdir || a.status === 'preparing';
    if (isBrowser(this.kind) && this.kind !== 'browser:new' && !a?.browsers?.some((t) => `browser:${t.n}` === this.kind)) {
      // Closed on another device, or a popup that closed itself: back to the page that opened it.
      const back = liveView.opener && a?.browsers?.find((t) => t.n === liveView.opener);
      liveView.opener = null;
      this.kind = null;
      this.open(this.agentId, back ? `browser:${back.n}` : 'claude');
    }
  },

  // Browser tabs: one iframe per tab, kept while the panel is open so switching back doesn't reload it.
  frames: new Map(), // "<agent>:<n>" -> iframe

  // Code: the agent's files in an editor, in place of the terminal (like a browser tab).
  openCode(id, at = {}) {
    history.replaceState(null, '', `#${id}/code`);
    liveView.close();
    $('#term-wrap').hidden = false;
    $('#detail').classList.add('with-term');
    $('#term-wrap').classList.remove('browsing');
    sidePane?.mainShowsCode();
    $('#term-wrap').classList.add('coding');
    this.ensure();
    this.disconnect();
    this.agentId = id;
    this.kind = 'code';
    $('#term-overlay').hidden = true;
    this.renderTabs();
    $('#term-title').textContent = agents.get(id)?.workdir ?? '';
    codeUi.open(id, at);
  },

  openBrowser(id, kind) {
    history.replaceState(null, '', `#${id}/${kind}`);
    $('#term-wrap').hidden = false;
    $('#detail').classList.add('with-term');
    $('#term-wrap').classList.add('browsing');
    this.ensure();
    if (this.agentId !== id) this.dropFrames();
    this.disconnect();
    this.agentId = id;
    this.kind = kind;
    $('#term-overlay').hidden = true;
    this.renderTabs();
    const tab = agents.get(id)?.browsers?.find((t) => `browser:${t.n}` === kind);
    const mode = tab ? modeOf(tab) : null;
    $('#term-wrap').classList.toggle('live-mode', mode === 'live');
    Object.assign($('#browser-mode'), {
      hidden: !tab || !liveAvailable,
      textContent: mode === 'live' ? 'Live' : 'Lite',
      title: mode === 'live'
        ? "Live: a real browser on this machine, streamed here. Sign-ins and localhost work from any device. Click for Lite (the page loads in this browser, faster but some sites refuse)"
        : 'Lite: the page loads in this browser (relayed from other devices). Click for Live: a real browser on this machine, streamed here',
    });
    for (const [key, f] of this.frames) f.hidden = mode === 'live' || key !== `${id}:${tab?.n}`;
    $('#browser-start').hidden = Boolean(tab);
    if (mode === 'live') {
      $('#browser-cert').hidden = true;
      $('#browser-hint').hidden = true;
      $('#browser-pop').hidden = true;
      if (document.activeElement !== $('#browser-url')) $('#browser-url').value = tab.url;
      $('#term-title').textContent = tab.url;
      return liveView.open(id, tab);
    }
    liveView.close();
    $('#browser-cert').hidden = true;
    const open = tab && this.frames.get(`${id}:${tab.n}`);
    Object.assign($('#browser-pop'), { href: open?.dataset.src ?? '#', hidden: !open });
    // Here the tab loads the site itself, so its own "don't frame me" header applies; the relay
    // used from other devices drops that header.
    $('#browser-hint').hidden = REMOTE || !tab || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(tab.url);
    $('#browser-url').value = tab?.url ?? '';
    $('#term-title').textContent = tab ? tab.url : 'Open a page as this machine sees it';
    if (!tab) {
      $('#browser-pop').hidden = true;
      this.suggest(id);
      requestAnimationFrame(() => $('#browser-url').focus());
      return;
    }
    this.loadFrame(id, tab);
  },

  async loadFrame(id, tab, force = false) {
    const key = `${id}:${tab.n}`;
    let frame = this.frames.get(key);
    if (frame && frame.dataset.url === tab.url && !force) return;
    let src;
    try {
      ({ src } = await api('POST', '/preview', { url: tab.url }));
    } catch (err) {
      return toast(`Can't open ${tab.url}: ${err.message}`, 5000);
    }
    const viewing = () => this.kind === `browser:${tab.n}` && this.agentId === id && modeOf(tab) !== 'live';
    if (viewing()) Object.assign($('#browser-pop'), { href: src, hidden: false });
    // From another device the tab goes through its own relay port. A browser accepts a
    // self-signed certificate per port and can't ask inside a frame, so check first and
    // offer to accept it in a tab of its own instead of showing a blank page.
    if (REMOTE && !(await reachable(src))) {
      frame?.remove();
      this.frames.delete(key);
      if (viewing()) {
        $('#browser-cert-open').href = src;
        $('#browser-cert').hidden = false;
      }
      return;
    }
    if (viewing()) $('#browser-cert').hidden = true;
    if (!frame) {
      frame = Object.assign(document.createElement('iframe'), { className: 'browser-frame', title: tab.url });
      frame.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
      $('#browser-frames').append(frame);
      this.frames.set(key, frame);
    }
    frame.dataset.url = tab.url;
    frame.dataset.src = src;
    frame.hidden = !viewing();
    frame.src = src;
  },

  dropFrames(key) {
    for (const [k, f] of this.frames) {
      if (key && k !== key) continue;
      f.remove();
      this.frames.delete(k);
    }
  },

  async suggest(id) {
    const { listening = [], seen: urls = [] } = await api('GET', `/agents/${id}/preview`).catch(() => ({}));
    if (this.agentId !== id || this.kind !== 'browser:new') return;
    const buttons = (list) => list.map((u) => `<button type="button" class="small" data-url="${esc(u)}">${esc(u)}</button>`).join(' ');
    $('#browser-suggest').innerHTML = listening.length || urls.length
      ? [
          listening.length ? `<span class="muted">Listening now:</span> ${listening.map((p) => `<button type="button" class="small" data-url="${esc(p.url)}" title="${esc(p.name ?? '')}${p.inLane ? ' · in its lane' : ''}">${esc(p.url)}</button>`).join(' ')}` : '',
          urls.length ? `<span class="muted">Seen in this agent's terminals:</span> ${buttons(urls)}` : '',
        ].filter(Boolean).join('<br>')
      : '<span class="muted">Type a port (5173) or an address (localhost:3000/app, example.com). Local addresses the agent prints, like a dev server\'s, show up here.</span>';
  },

  /** Upload files to the daemon and paste their paths, the way a native terminal pastes a dropped file. */
  async attachFiles(files) {
    const id = this.agentId;
    if (!id || !files.length) return;
    const saved = [];
    for (const file of files) {
      const name = file.name || `pasted-${Date.now()}.${(file.type.split('/')[1] || 'bin').replace(/\W/g, '')}`;
      try {
        const res = await fetch(`/api/agents/${id}/upload?name=${encodeURIComponent(name)}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' },
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        saved.push(data.path);
      } catch (err) {
        toast(`Could not attach ${name}: ${err.message}`, 5000);
      }
    }
    if (!saved.length || this.agentId !== id) return;
    // Backslash-escape like a terminal drop, so Claude Code (and shells) read each as one path.
    const paths = saved.map((p) => p.replace(/([\s'"\\()&;|<>$`!*?[\]{}#~])/g, '\\$1')).join(' ') + ' ';
    if (this.reading()) {
      // The terminal is out of sight: into the reply box, to be sent with the message.
      const box = $('#compose-text');
      box.setRangeText(`${box.selectionStart && !/\s$/.test(box.value.slice(0, box.selectionStart)) ? ' ' : ''}${paths}`, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.focus();
    } else {
      this.xterm.paste(paths);
      this.xterm.focus();
    }
    toast(saved.length === 1 ? 'Attached 1 file' : `Attached ${saved.length} files`);
  },

  disconnect() {
    clearTimeout(this.retry);
    this.retry = null;
    this.retryNow = null;
    this.conn?.close();
    this.conn = null;
  },

  close() {
    if (this.agentId) history.replaceState(null, '', `#${this.agentId}`);
    this.disconnect();
    liveView.close();
    this.dropFrames();
    this.agentId = null;
    convoUi.hide();
    $('#term-wrap').hidden = true;
    $('#detail').classList.remove('with-term');
    if (document.body.classList.contains('term-max')) setExpanded(false);
    if (document.fullscreenElement) document.exitFullscreen();
  },
};

const convoUi = initConversation({
  api, $, esc, md, toast,
  agentOf: (id) => agents.get(id),
  shown: () => term.reading() && !$('#term-wrap').hidden,
  resume: (id) => act(async () => upsert(await api('POST', `/agents/${id}/start`, {}))),
  stop: () => term.send({ t: 'i', d: '\x1b' }),
  openTerminal: () => term.read(false, { keep: false }),
});
$('#convo-flip').onclick = () => term.read(!convoUi.on());

$('#term-close').onclick = () => term.close();
$('#term-fit').onclick = () => term.refit();
$('#term-find-open').onclick = () => (term.ensure(), term.find.open());
// The find bar sits just under the terminal's bar, however tall that is.
new ResizeObserver(() => ($('#term-find').style.top = `${$('.term-bar').offsetHeight + 6}px`)).observe($('.term-bar'));

// ------------------------------------------------------------------ resizing, expanding, full screen

sidePane = initSide({
  api,
  esc,
  toast,
  $,
  agents,
  codeUi,
  docHtml,
  renderDiagrams,
  listenHtml,
  mainKind: () => term.kind,
  setMain: (kind) => term.agentId && term.open(term.agentId, kind),
  refit: () => requestAnimationFrame(() => term.refit()),
});

const layoutPref = {
  get(key) {
    try {
      return localStorage.getItem(`agentmgr.${key}`);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      value == null ? localStorage.removeItem(`agentmgr.${key}`) : localStorage.setItem(`agentmgr.${key}`, value);
    } catch {}
  },
};

function applyLayout() {
  const side = layoutPref.get('sideWidth');
  const brief = layoutPref.get('briefHeight');
  document.documentElement.style.setProperty('--side-w', side ? `${side}px` : '340px');
  const pane = layoutPref.get('paneWidth');
  document.documentElement.style.setProperty('--pane-w', pane ? `${pane}%` : '45%');
  if (brief) document.documentElement.style.setProperty('--brief-h', `${brief}px`);
  else document.documentElement.style.removeProperty('--brief-h');
  $('#detail').classList.toggle('brief-sized', Boolean(brief));
}
applyLayout();

/** Drag a handle; `move` gets the pointer position and returns the value to keep. */
function dragHandle(el, axis, move, key) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    document.body.classList.add('resizing', axis);
    let value = null;
    const onMove = (ev) => {
      value = move(ev);
      applyLayout();
    };
    const onUp = () => {
      el.classList.remove('dragging');
      document.body.classList.remove('resizing', axis);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      if (value != null) layoutPref.set(key, Math.round(value));
      term.refit();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  });
  el.addEventListener('dblclick', () => {
    layoutPref.set(key, null);
    applyLayout();
    requestAnimationFrame(() => term.refit());
  });
}

dragHandle($('#split-side'), 'cols', (ev) => {
  const w = Math.min(Math.max(ev.clientX, 220), window.innerWidth * 0.6);
  layoutPref.set('sideWidth', Math.round(w));
  return w;
}, 'sideWidth');

// The split view's divider: the right pane's share of the panel, in percent.
dragHandle($('#split-pane'), 'cols', (ev) => {
  const r = $('#term-split').getBoundingClientRect();
  const pct = Math.min(Math.max(((r.right - ev.clientX) / r.width) * 100, 20), 75);
  layoutPref.set('paneWidth', Math.round(pct));
  return pct;
}, 'paneWidth');

dragHandle($('#split-term'), 'rows', (ev) => {
  const top = $('#detail').getBoundingClientRect().top;
  const h = Math.min(Math.max(ev.clientY - top, 60), $('#detail').clientHeight - 160);
  layoutPref.set('briefHeight', Math.round(h));
  return h;
}, 'briefHeight');

function setExpanded(on) {
  document.body.classList.toggle('term-max', on);
  $('#term-max').classList.toggle('on', on);
  $('#term-max').innerHTML = on ? '⤡<span class="lbl"> Restore</span>' : '⤢<span class="lbl"> Expand</span>';
  $('#term-max').setAttribute('aria-label', on ? 'Restore' : 'Expand');
  requestAnimationFrame(() => term.refit());
}
$('#term-max').onclick = () => setExpanded(!document.body.classList.contains('term-max'));
$('#term-full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('#term-wrap').requestFullscreen?.().catch(() => setExpanded(true));
};
document.addEventListener('fullscreenchange', () => {
  const on = document.fullscreenElement === $('#term-wrap');
  $('#term-full').classList.toggle('on', on);
  $('#term-full').innerHTML = on ? '⛶<span class="lbl"> Exit full screen</span>' : '⛶<span class="lbl"> Full screen</span>';
  $('#term-full').setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  requestAnimationFrame(() => term.refit());
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyE' && !$('#term-wrap').hidden) {
    e.preventDefault();
    setExpanded(!document.body.classList.contains('term-max'));
  }
}, true);
$('#term-resume').onclick = () => {
  const id = term.agentId;
  if (isShell(term.kind)) {
    term.disconnect();
    return term.open(id, term.kind);
  }
  act(async () => {
    upsert(await api('POST', `/agents/${id}/start`, {}));
    term.xterm.focus();
  });
};
$('.term-tabs').addEventListener('click', async (e) => {
  const id = term.agentId;
  if (!id) return;
  const dropBrowser = e.target.closest('[data-drop-browser]');
  if (dropBrowser) {
    e.stopPropagation();
    const n = Number(dropBrowser.dataset.dropBrowser);
    return act(async () => {
      await api('DELETE', `/agents/${id}/browsers/${n}`);
      term.dropFrames(`${id}:${n}`);
      if (term.kind === `browser:${n}`) {
        term.kind = null;
        term.open(id, 'claude');
      }
    });
  }
  if (e.target.closest('#browser-new')) return term.open(id, 'browser:new');
  if (e.target.closest('#preview-open')) return openPreview(id);
  if (e.target.closest('#share-open')) return shareUi.open(id);
  if (e.target.closest('#talk-open')) return talkUi.start(id);
  const close = e.target.closest('[data-close]');
  if (close) {
    e.stopPropagation();
    const n = Number(close.dataset.close);
    const viewing = term.kind === `shell:${n}`;
    await act(async () => {
      await api('POST', `/agents/${id}/shell/drop`, { n });
      if (viewing) {
        const rest = (agents.get(id)?.runtime.shells ?? []).filter((x) => x !== n);
        term.kind = null; // force a reconnect
        term.open(id, rest.length ? `shell:${rest[0]}` : 'claude');
      } else term.renderTabs();
    });
    return;
  }
  if (e.target.closest('#shell-new')) {
    return act(async () => term.open(id, `shell:${(await api('POST', `/agents/${id}/shell/new`)).n}`));
  }
  if (e.target.closest('#convo-tab')) {
    convoUi.set(true);
    if (term.kind !== 'claude') term.open(id, 'claude');
    return term.read(true);
  }
  const tab = e.target.closest('.term-tab[data-kind]');
  if (!tab) return;
  const a = agents.get(id);
  if (tab.dataset.kind === 'claude') term.read(false);
  if (tab.dataset.kind === 'claude' && a && !a.runtime.running) {
    await act(async () => upsert(await api('POST', `/agents/${id}/start`, {})));
  }
  term.open(id, tab.dataset.kind);
});

const browserLabel = (url) => {
  const u = new URL(url);
  return u.host + (u.pathname === '/' ? '' : u.pathname);
};
/** What an agent listens on, in a browser tab beside its session. */
async function openPort(id, port) {
  showTab('agents');
  select(id);
  await act(async () => {
    const tab = await api('POST', `/agents/${id}/browsers`, { url: `localhost:${port}`, mode: liveAvailable ? 'live' : 'lite' });
    upsertBrowsers(id, tab.n, tab.url, tab.mode);
    term.open(id, `browser:${tab.n}`);
  });
}
const sameAddress = (a, b) => String(a).replace(/\/$/, '').replace('127.0.0.1', 'localhost') === String(b).replace(/\/$/, '').replace('127.0.0.1', 'localhost');
/** Preview: what the agent runs now (what its session, shells or lane listen on) in a browser tab. */
async function openPreview(id) {
  await act(async () => {
    const { listening, seen } = await api('GET', `/agents/${id}/preview`);
    const url = listening[0]?.url ?? seen[0];
    if (!url) {
      term.open(id, 'browser:new');
      const lane = agents.get(id)?.laneInfo;
      return toast(`Nothing of this agent listens on a port yet. Start its dev server${lane ? ` (its ports are ${lane.first}–${lane.last}; PORT is ${lane.first})` : ''}, or ask the agent to.`, 6000);
    }
    const have = (agents.get(id)?.browsers ?? []).find((t) => sameAddress(t.url, url));
    if (have) return term.open(id, `browser:${have.n}`);
    const tab = await api('POST', `/agents/${id}/browsers`, { url, mode: liveAvailable ? 'live' : 'lite' });
    upsertBrowsers(id, tab.n, tab.url, tab.mode);
    term.open(id, `browser:${tab.n}`);
  });
}
async function openAddress(url) {
  const id = term.agentId;
  if (!id || !url.trim()) return;
  // A CLI's sign-in link can't work inside a page: open it in a window and watch for its callback.
  if (SIGNIN_LINK.test(url) && !liveAvailable) {
    window.open(url.trim(), '_blank');
    return act(async () => upsert(await api('POST', `/agents/${id}/signin`, { url: url.trim() })), 'Sign-in opened in a new window');
  }
  // The callback address pasted here from another device: hand it to the CLI on this machine.
  const s = agents.get(id)?.signIn;
  if (REMOTE && s && url.trim().startsWith(s.callback)) return finishSignIn(id, url.trim());
  await act(async () => {
    if (term.kind === 'browser:new') {
      const tab = await api('POST', `/agents/${id}/browsers`, { url, mode: liveAvailable ? 'live' : 'lite' });
      upsertBrowsers(id, tab.n, tab.url, tab.mode);
      const n = tab.n;
      term.open(id, `browser:${n}`);
    } else {
      const n = Number(term.kind.split(':')[1]);
      const tab = await api('PATCH', `/agents/${id}/browsers/${n}`, { url });
      upsertBrowsers(id, n, tab.url);
      term.open(id, term.kind);
    }
  });
}
// ------------------------------------------------------------------ CLI sign-in links

const SIGNIN_LINK = /^https?:\/\/[^\s]+[?&][^=&]*(redirect|callback|return)[^=&]*=https?(%3A|:)(%2F|\/){2}(127\.0\.0\.1|localhost|%5B%3A%3A1%5D)/i;
let lastTyped = 0; // the person's last keystroke in a terminal: a link printed right after may open by itself
const autoOpened = new Set();
const signInHidden = new Set();

/** Above the terminal: the sign-in link a CLI printed, and (from another device) finishing its callback. */
function renderSignIn() {
  const bar = $('#signin-bar');
  const s = agents.get(term.agentId)?.signIn;
  const wasHidden = bar.hidden;
  // The terminal gives up or takes back the bar's height.
  const refit = () => wasHidden !== bar.hidden && term.xterm && requestAnimationFrame(() => term.refit());
  if (!s || signInHidden.has(s.at)) {
    bar.hidden = true;
    return refit();
  }
  if (!autoOpened.has(s.at) && !s.finished) {
    autoOpened.add(s.at);
    if (document.visibilityState === 'visible' && Date.now() - lastTyped < 15_000) {
      // Live: in a browser on that machine, where the callback reaches the CLI. Otherwise a window
      // here (browsers allow one shortly after a keystroke; else the button below does it).
      if (liveAvailable) return openSignInLive(term.agentId, s.url);
      window.open(s.url, '_blank');
    }
  }
  if (bar.contains(document.activeElement)) return; // keep what is being typed
  let host = '';
  try {
    host = new URL(s.url).host;
  } catch {}
  const f = s.finished;
  bar.hidden = false;
  const pasteForm = `<form class="signin-finish">After you approve, your browser goes to <code>${esc(s.callback)}…</code>, which can't load on this device. Paste that address here:
      <input name="url" placeholder="${esc(s.callback)}?code=…" autocomplete="off" />
      <button class="small primary">Finish sign-in</button></form>`;
  const here = `<a class="button small ${liveAvailable ? 'ghost' : 'primary'}" href="${esc(s.url)}" target="_blank" rel="noopener" title="Open it in a window on this device">${liveAvailable ? 'On this device ↗' : 'Open sign-in ↗'}</a>`;
  bar.innerHTML = `<div class="signin-head">🔑 <b>${esc(s.terminal)}</b> printed a sign-in link (${esc(host)})
      ${liveAvailable ? '<button class="small primary" data-signin="live" title="In a live browser tab on that machine: the sign-in finishes by itself">Open sign-in</button>' : ''}
      ${here}
      <button class="small ghost" data-signin="copy">Copy link</button>
      <button class="small ghost" data-signin="dismiss" title="Hide">✕</button></div>
    ${f?.ok
      ? `<p class="signin-ok">✓ Sent to the CLI on this machine${f.text ? `: ${esc(f.text)}` : ''}. Check the terminal.</p>`
      : `${liveAvailable ? '<p class="hint"><b>Open sign-in</b> uses a live browser tab on that machine, so the CLI gets the sign-in by itself. Sign in to the provider there once; it is remembered.</p>' : ''}
        ${REMOTE ? `${liveAvailable ? '<details class="signin-other"><summary>Signed in on this device instead?</summary>' : ''}${pasteForm}${liveAvailable ? '</details>' : ''}` : liveAvailable ? '' : '<p class="hint">After you approve, the browser returns to the CLI by itself.</p>'}
        ${f ? `<p class="error">${esc(f.text || `HTTP ${f.status}`)}</p>` : ''}`}`;
  refit();
}

/** Open a sign-in link in a live browser tab: its callback lands on the machine the CLI runs on. */
function openSignInLive(id, url) {
  const s = agents.get(id)?.signIn;
  if (s) signInHidden.add(s.at);
  return act(async () => {
    const tab = await api('POST', `/agents/${id}/browsers`, { url, mode: 'live' });
    upsertBrowsers(id, tab.n, tab.url, 'live');
    term.open(id, `browser:${tab.n}`);
    api('POST', `/agents/${id}/signin/dismiss`).catch(() => {});
  });
}

async function finishSignIn(id, url) {
  await act(async () => {
    const a = await api('POST', `/agents/${id}/signin/finish`, { url });
    upsert(a);
    if (!a.signIn?.finished?.ok) throw new Error(a.signIn?.finished?.text || 'The CLI did not accept it');
  }, 'Signed in: the CLI got the callback');
}

$('#signin-bar').addEventListener('click', (e) => {
  const el = e.target.closest('[data-signin]');
  if (!el) return;
  const s = agents.get(term.agentId)?.signIn;
  if (!s) return;
  if (el.dataset.signin === 'copy') return navigator.clipboard?.writeText(s.url).then(() => toast('Link copied'));
  if (el.dataset.signin === 'live') return openSignInLive(term.agentId, s.url);
  signInHidden.add(s.at);
  act(async () => upsert(await api('POST', `/agents/${term.agentId}/signin/dismiss`)));
});
$('#signin-bar').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = e.target.querySelector('input').value.trim();
  if (url) finishSignIn(term.agentId, url);
});

// Don't wait for the change event to show a tab that was just opened.
function upsertBrowsers(id, n, url, mode) {
  const a = agents.get(id);
  if (!a) return;
  const old = (a.browsers ?? []).find((t) => t.n === n);
  const tabs = (a.browsers ?? []).filter((t) => t.n !== n);
  a.browsers = [...tabs, { ...old, n, url, ...(mode ? { mode } : {}) }].sort((x, y) => x.n - y.n);
}
$('#browser-bar').addEventListener('submit', (e) => {
  e.preventDefault();
  openAddress($('#browser-url').value);
});
$('#browser-suggest').addEventListener('click', (e) => {
  const b = e.target.closest('[data-url]');
  if (b) openAddress(b.dataset.url);
});
/** Whether this device can load `src` at all (a no-cors probe fails on an untrusted certificate). */
async function reachable(src) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    await fetch(src, { mode: 'no-cors', credentials: 'include', cache: 'no-store', signal: ctl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
$('#browser-cert-retry').onclick = () => $('#browser-reload').click();
const currentTab = () => agents.get(term.agentId)?.browsers?.find((t) => `browser:${t.n}` === term.kind);
$('#browser-reload').onclick = () => {
  const tab = currentTab();
  if (!tab) return;
  if (modeOf(tab) === 'live') return liveView.go('reload');
  term.loadFrame(term.agentId, tab, true);
};
$('#browser-back').onclick = () => liveView.go('back');
$('#browser-fwd').onclick = () => liveView.go('forward');
$('#browser-mode').onclick = () => {
  const tab = currentTab();
  if (!tab) return;
  const mode = modeOf(tab) === 'live' ? 'lite' : 'live';
  act(async () => {
    const t = await api('PATCH', `/agents/${term.agentId}/browsers/${tab.n}`, { mode });
    upsertBrowsers(term.agentId, t.n, t.url, t.mode);
    term.dropFrames(`${term.agentId}:${t.n}`);
    term.open(term.agentId, `browser:${t.n}`);
  });
};

// ------------------------------------------------------------------ importing terminal sessions

let importSessions = [];
const importPicked = new Set();
async function openImport() {
  importPicked.clear();
  $('#import-filter').value = '';
  $('#import-dialog').showModal();
  await loadImport();
}
async function loadImport() {
  $('#import-list').innerHTML = '<p class="hint">Looking for sessions…</p>';
  try {
    importSessions = await api('GET', `/sessions/scan?days=${$('#import-days').value}`);
  } catch (err) {
    $('#import-list').innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  renderImport();
}
function renderImport() {
  const q = $('#import-filter').value.trim().toLowerCase();
  const home = /^\/(Users|home)\/[^/]+/;
  const shown = importSessions.filter((s) => !q || `${s.cwd} ${s.title ?? ''} ${s.firstAsk} ${s.lastAsk ?? ''}`.toLowerCase().includes(q));
  const byDir = new Map();
  for (const s of shown) (byDir.get(s.cwd) ?? byDir.set(s.cwd, []).get(s.cwd)).push(s);
  $('#import-list').innerHTML = shown.length
    ? [...byDir]
        .map(
          ([dir, list]) => `<div class="import-dir"><h4><code>${esc(dir.replace(home, '~'))}</code>${list[0].exists ? '' : ' <span class="tag fail">folder gone</span>'}</h4>
          ${list
            .map(
              (s) => `<label class="import-row ${s.exists ? '' : 'off'}">
              <input type="checkbox" data-sid="${s.sessionId}" ${importPicked.has(s.sessionId) ? 'checked' : ''} ${s.exists ? '' : 'disabled'}>
              <span class="import-main"><b>${esc(s.title || s.firstAsk.slice(0, 80))}</b>
                ${s.source === 'desktop' ? `<span class="tag" title="Started in the Claude desktop app${s.archived ? '; archived there' : ''}">Claude desktop${s.archived ? ' · archived' : ''}</span>` : s.source === 'editor' ? '<span class="tag" title="Started in an editor (VS Code, JetBrains)">editor</span>' : ''}
                ${s.inUse ? `<span class="tag warn" title="${s.inUse === 'open' ? 'A claude process has this session open' : 'A claude process runs in this folder and the session was active minutes ago'}">${s.inUse === 'open' ? 'open' : 'maybe open'} ${s.source === 'desktop' ? 'in the desktop app' : 'in a terminal'}</span>` : ''}
                <span class="hint">${s.title ? `${esc(s.firstAsk.slice(0, 120))}${s.lastAsk ? ` … last: ${esc(s.lastAsk.slice(0, 80))}` : ''}` : s.lastAsk ? `last: ${esc(s.lastAsk.slice(0, 100))}` : ''}</span>
                <span class="hint">${ago(s.lastActivity)}${s.branch ? ` · ⎇ ${esc(s.branch)}` : ''} · ${Math.max(1, Math.round(s.bytes / 1024))} KB · <code>${s.sessionId.slice(0, 8)}</code></span>
              </span></label>`,
            )
            .join('')}</div>`,
        )
        .join('')
    : `<p class="hint">${importSessions.length ? 'Nothing matches.' : 'No Claude sessions started in a terminal or the Claude desktop app in this period (AI Agent Manager\'s own agents are left out).'}</p>`;
  const picked = importSessions.filter((s) => importPicked.has(s.sessionId));
  const open = picked.filter((s) => s.inUse).length;
  Object.assign($('#import-go'), {
    disabled: !picked.length,
    textContent: picked.length ? `Continue ${picked.length} session${picked.length > 1 ? 's' : ''}${open ? ` (${open} as a copy)` : ''}` : 'Continue',
    title: open ? 'Sessions still open in a terminal or the desktop app continue as a copy, so the original stays there' : '',
  });
}
$('#import-list').addEventListener('change', (e) => {
  const sid = e.target.dataset?.sid;
  if (!sid) return;
  if (e.target.checked) importPicked.add(sid);
  else importPicked.delete(sid);
  renderImport();
});
$('#import-filter').addEventListener('input', renderImport);
$('#import-days').addEventListener('change', loadImport);
$('#import-close').onclick = () => $('#import-dialog').close();
$('#import-go').onclick = async () => {
  const picked = importSessions.filter((s) => importPicked.has(s.sessionId));
  const plain = picked.filter((s) => !s.inUse).map((s) => s.sessionId);
  const copies = picked.filter((s) => s.inUse).map((s) => s.sessionId);
  await act(async () => {
    const start = $('#import-start').checked;
    const res = [
      ...(plain.length ? await api('POST', '/sessions/import', { sessions: plain, start }) : []),
      ...(copies.length ? await api('POST', '/sessions/import', { sessions: copies, start, copy: true }) : []),
    ];
    const ok = res.filter((r) => r.agentId);
    const bad = res.filter((r) => r.error);
    $('#import-dialog').close();
    if (ok.length) {
      showTab('agents');
      select(ok[0].agentId);
    }
    toast(`${ok.length} session${ok.length === 1 ? '' : 's'} continued here${bad.length ? `; ${bad.length} not: ${bad[0].error}` : ''}`, bad.length ? 7000 : 3000);
  });
};

// ------------------------------------------------------------------ live browser tabs

let liveAvailable = false;
api('GET', '/browser')
  .then((b) => {
    liveAvailable = b.available;
    // A browser tab opened before we knew: show it the way it should be.
    if (liveAvailable && term.agentId && isBrowser(term.kind)) {
      term.dropFrames();
      term.open(term.agentId, term.kind);
    }
  })
  .catch(() => {});
/** Live (a real browser on the daemon's machine, streamed) unless the tab was set to Lite or none is installed. */
const modeOf = (tab) => (liveAvailable ? tab.mode ?? 'live' : 'lite');
const MODS = (e) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
const SPECIAL_KEYS = new Set(['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** The stream of one live tab, and the person's mouse, touch, keys and paste going back. */
/**
 * The page's sound: 16-bit stereo PCM chunks, scheduled back to back a little ahead (about
 * 0.3 s) so they play smoothly; if they fall behind by more than 1.5 s, skip ahead.
 */
const liveSound = {
  on: false,
  ctx: null,
  next: 0,

  toggle() {
    this.on = !this.on;
    if (this.on) {
      // Browsers (iPhones especially) start sound only from a tap: create and resume it here.
      this.ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      this.ctx.resume();
      this.next = 0;
    } else this.ctx?.suspend();
    this.button();
    // Ask for the sound (or stop it) on the stream.
    if (liveView.id) {
      const tab = agents.get(liveView.id)?.browsers?.find((t) => t.n === liveView.n);
      liveView.close();
      if (tab) liveView.open(term.agentId, tab);
    }
  },

  button() {
    Object.assign($('#browser-sound'), {
      textContent: this.on ? '🔊' : '🔇',
      title: this.on ? 'Sound on: playing what this page plays on that machine. Click to mute' : 'Hear the page: sound from videos and audio playing on that machine',
    });
  },

  play(b64, rate) {
    if (!this.on || !this.ctx) return;
    const bin = atob(b64);
    const frames = bin.length >> 2;
    if (!frames) return;
    const buf = this.ctx.createBuffer(2, frames, rate);
    const l = buf.getChannelData(0);
    const r = buf.getChannelData(1);
    for (let i = 0, j = 0; i < frames; i++, j += 4) {
      const a = (bin.charCodeAt(j) | (bin.charCodeAt(j + 1) << 8)) << 16 >> 16;
      const b = (bin.charCodeAt(j + 2) | (bin.charCodeAt(j + 3) << 8)) << 16 >> 16;
      l[i] = a / 32768;
      r[i] = b / 32768;
    }
    const now = this.ctx.currentTime;
    if (this.next < now + 0.05 || this.next > now + 1.5) this.next = now + 0.3;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    src.start(this.next);
    this.next += buf.duration;
  },
};

const liveView = {
  es: null,
  key: null,
  frame: { w: 1280, h: 800 },
  queue: [],
  inflight: false,

  open(id, tab) {
    const key = `${id}:${tab.n}`;
    if (this.key === key && this.es) return void ($('#browser-live').hidden = false);
    this.close();
    $('#browser-live').hidden = false;
    this.key = key;
    this.id = id;
    this.n = tab.n;
    $('#browser-live-img').removeAttribute('src');
    this.message('Starting the browser on this machine…');
    const el = $('#browser-live');
    const size = new URLSearchParams({ width: el.clientWidth || 1280, height: el.clientHeight || 800, mobile: this.mobile(el) ? '1' : '', scale: devicePixelRatio || 1, audio: liveSound.on ? '1' : '' });
    const es = new EventSource(`/api/agents/${id}/browsers/${tab.n}/live/stream?${size}`);
    this.es = es;
    es.onmessage = (ev) => this.onMessage(JSON.parse(ev.data));
    es.onerror = () => es.readyState === EventSource.CLOSED && this.es === es && this.message('Disconnected from the browser. Reopen the tab to reconnect.');
    this.resize(true);
  },

  close() {
    this.es?.close();
    this.es = null;
    this.key = null;
    $('#browser-live').hidden = true;
  },

  img: () => $('#browser-live-img'),

  message(text) {
    const el = $('#browser-live-msg');
    el.hidden = !text;
    el.textContent = text ?? '';
  },

  onMessage(m) {
    if (m.t === 'frame') {
      // A frame of the old size is about to be replaced; showing it invites clicks in the wrong place.
      if (this.sized && Date.now() - this.sized.at < 1500 && Math.abs(m.w - this.sized.w) > 2 && this.img()?.src) return;
      this.frame = { w: m.w, h: m.h };
      $('#browser-live-img').src = `data:image/jpeg;base64,${m.d}`;
      this.message(null);
    } else if (m.t === 'state') {
      if (m.url && document.activeElement !== $('#browser-url')) $('#browser-url').value = m.url;
      $('#term-title').textContent = m.title && m.title !== m.url ? `${m.title} · ${m.url}` : m.url ?? '';
      if (m.url) upsertBrowsers(this.id, this.n, m.url);
    } else if (m.t === 'popup') {
      // A sign-in window and the like: follow it; it comes back here when it closes.
      this.opener = this.n;
      const id = this.id;
      setTimeout(() => term.open(id, `browser:${m.n}`), 150);
    } else if (m.t === 'closed') {
      const id = this.id;
      const back = this.opener;
      setTimeout(() => {
        const tabs = agents.get(id)?.browsers ?? [];
        if (term.agentId !== id || tabs.some((t) => `browser:${t.n}` === term.kind)) return;
        const to = tabs.find((t) => t.n === back) ?? tabs[0];
        term.open(id, to ? `browser:${to.n}` : 'browser:new');
      }, 400);
    } else if (m.t === 'audio') {
      liveSound.play(m.d, m.rate);
    } else if (m.t === 'download') {
      toast(`Downloaded ${m.name} to ${m.dir} on that machine`, 6000);
    } else if (m.t === 'error') {
      this.message(m.error);
    }
  },

  /** Page CSS pixels for a point on the shown image (it is letterboxed to keep its shape). */
  point(e) {
    const r = $('#browser-live-img').getBoundingClientRect();
    const k = Math.min(r.width / this.frame.w, r.height / this.frame.h) || 1;
    const ox = (r.width - this.frame.w * k) / 2;
    const oy = (r.height - this.frame.h * k) / 2;
    return { x: Math.round((e.clientX - r.left - ox) / k), y: Math.round((e.clientY - r.top - oy) / k) };
  },

  /** Events go out in order, a batch at a time; mouse moves and wheel turns are merged. */
  send(ev) {
    if (!this.es) return;
    const last = this.queue.at(-1);
    if (ev.type === 'mouse' && ev.action === 'move' && last?.type === 'mouse' && last.action === 'move') this.queue[this.queue.length - 1] = ev;
    else if (ev.type === 'wheel' && last?.type === 'wheel') Object.assign(last, { dx: last.dx + ev.dx, dy: last.dy + ev.dy, x: ev.x, y: ev.y });
    else this.queue.push(ev);
    setTimeout(() => this.pump(), 16);
  },

  async pump() {
    if (this.inflight || !this.queue.length || !this.id) return;
    this.inflight = true;
    const events = this.queue.splice(0);
    const touch = this.touchTap;
    this.touchTap = false;
    try {
      const r = await api('POST', `/agents/${this.id}/browsers/${this.n}/live/input`, { events });
      // The tap opened the keyboard already (phones only allow that during the tap itself);
      // put it away again if the tap wasn't on a text field.
      if (touch && !r.editable && !this.keyboardPinned) $('#browser-live-keys').blur();
    } catch {
    } finally {
      this.inflight = false;
      if (this.queue.length) this.pump();
    }
  },

  go(where) {
    if (this.id) act(() => api('POST', `/agents/${this.id}/browsers/${this.n}/live/go`, { where }));
  },

  mobile: (el) => matchMedia('(pointer: coarse)').matches && el.clientWidth < 700,

  resize(now) {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      const el = $('#browser-live');
      if (!this.id || el.hidden || !el.clientWidth) return;
      api('POST', `/agents/${this.id}/browsers/${this.n}/live/resize`, {
        width: el.clientWidth,
        height: el.clientHeight,
        mobile: this.mobile(el),
        scale: devicePixelRatio || 1,
      }).catch(() => {});
      this.sized = { w: el.clientWidth, h: el.clientHeight, at: Date.now() };
    }, now ? 0 : 200);
  },
};

{
  const el = $('#browser-live');
  const keys = $('#browser-live-keys');
  new ResizeObserver(() => liveView.resize()).observe(el);
  let touch = null; // { x, y, scrolled }
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    if (e.target === keys) return;
    e.preventDefault();
    if (e.pointerType === 'touch') {
      touch = { x: e.clientX, y: e.clientY, scrolled: false };
      return;
    }
    keys.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    liveView.send({ type: 'mouse', action: 'down', ...liveView.point(e), button: ['left', 'middle', 'right'][e.button] ?? 'left', clicks: e.detail || 1, modifiers: MODS(e) });
  });
  // Phones show the keyboard only for a focus during the tap's own touchend.
  el.addEventListener('touchend', () => {
    if (Date.now() - (liveView.tapAt ?? 0) < 400) keys.focus({ preventScroll: true });
  });
  $('#browser-sound').addEventListener('click', () => liveSound.toggle());
  $('#browser-keys').addEventListener('click', () => {
    liveView.keyboardPinned = document.activeElement !== keys;
    if (liveView.keyboardPinned) keys.focus({ preventScroll: true });
    else keys.blur();
  });
  keys.addEventListener('blur', () => (liveView.keyboardPinned = false));
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      if (!touch) return;
      const dx = touch.x - e.clientX;
      const dy = touch.y - e.clientY;
      if (!touch.scrolled && Math.hypot(dx, dy) < 8) return;
      touch.scrolled = true;
      const k = liveView.frame.w / el.clientWidth || 1;
      liveView.send({ type: 'wheel', ...liveView.point(e), dx: dx * k, dy: dy * k });
      Object.assign(touch, { x: e.clientX, y: e.clientY });
      return;
    }
    liveView.send({ type: 'mouse', action: 'move', ...liveView.point(e), button: e.buttons & 1 ? 'left' : 'none', buttons: e.buttons, modifiers: MODS(e) });
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') {
      if (touch && !touch.scrolled) {
        const p = liveView.point(e);
        liveView.touchTap = true;
        liveView.tapAt = Date.now();
        liveView.send({ type: 'mouse', action: 'down', ...p, button: 'left', clicks: 1 });
        liveView.send({ type: 'mouse', action: 'up', ...p, button: 'left', clicks: 1 });
      }
      touch = null;
      return;
    }
    liveView.send({ type: 'mouse', action: 'up', ...liveView.point(e), button: ['left', 'middle', 'right'][e.button] ?? 'left', clicks: e.detail || 1, modifiers: MODS(e) });
  });
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const line = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      liveView.send({ type: 'wheel', ...liveView.point(e), dx: e.deltaX * line, dy: e.deltaY * line, modifiers: MODS(e) });
    },
    { passive: false },
  );
  // Keys: special keys and shortcuts here; text comes through beforeinput (works with phone keyboards and IMEs).
  keys.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const mods = MODS(e);
    if (e.metaKey || e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (k === 'v') return; // the paste event brings the text
      if (k === 'c' || k === 'x') {
        e.preventDefault();
        api('GET', `/agents/${liveView.id}/browsers/${liveView.n}/live/selection`)
          .then((r) => r.text && navigator.clipboard?.writeText(r.text))
          .catch(() => {});
        if (k === 'x') liveView.send({ type: 'key', key: 'Delete' });
        return;
      }
      if (e.key.length === 1) {
        e.preventDefault();
        liveView.send({ type: 'key', key: e.key, modifiers: mods });
      }
      return;
    }
    if (SPECIAL_KEYS.has(e.key)) {
      e.preventDefault();
      liveView.send({ type: 'key', key: e.key, modifiers: mods });
    }
  });
  keys.addEventListener('beforeinput', (e) => {
    e.preventDefault();
    if (e.inputType === 'insertText' || e.inputType === 'insertReplacementText') {
      if (e.data) liveView.send({ type: [...e.data].length === 1 && e.inputType === 'insertText' ? 'char' : 'text', text: e.data });
    } else if (e.inputType === 'deleteContentBackward') liveView.send({ type: 'key', key: 'Backspace' });
    else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') liveView.send({ type: 'key', key: 'Enter' });
  });
  keys.addEventListener('compositionend', (e) => {
    if (e.data) liveView.send({ type: 'text', text: e.data });
    keys.value = '';
  });
  keys.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain');
    if (text) liveView.send({ type: 'text', text });
  });
}

// Attachments: the 📎 button, dropping files on the terminal, or pasting a file / screenshot.
$('#term-attach').onclick = () => $('#term-file').click();
$('#term-file').onchange = (e) => {
  term.attachFiles([...e.target.files]);
  e.target.value = '';
};
{
  const wrap = $('#term-wrap');
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  wrap.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    $('#term-drop').hidden = false;
  });
  wrap.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  wrap.addEventListener('dragleave', () => {
    if (--depth <= 0) {
      depth = 0;
      $('#term-drop').hidden = true;
    }
  });
  wrap.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $('#term-drop').hidden = true;
    term.attachFiles([...e.dataTransfer.files]);
  });
  // Capture phase, so it runs before xterm turns the paste into (empty) text.
  $('#terminal').addEventListener(
    'paste',
    (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      term.attachFiles(files);
    },
    true,
  );
}

// ------------------------------------------------------------------ events

function upsert(a) {
  agents.set(a.id, a);
  render();
  agentChanged(a);
}

/** Views that show one agent's details outside the main render: keep them current. */
function agentChanged(a) {
  understandUi.agentChanged(a);
  if (a.id === term.agentId) term.renderTabs();
  // An open intent / spec / plan that the agent just updated: read it again.
  if (docView?.agentId === a.id && isSpecKind(a, docView.kind) && specCache.get(`${a.id}:${docView.kind}`)?.at !== (a.specDocs?.[docView.kind] ?? null)) {
    loadSpec(a.id, docView.kind).then(renderDocDialog);
  }
  reviewUi.agentChanged(a);
  acceptUi.agentChanged(a);
  memoUi.agentChanged(a);
  behaviorUi.agentChanged(a);
  firstUseUi.agentChanged(a);
  autoUi.agentChanged(a);
  proofUi.agentChanged(a);
  timelineUi.agentChanged(a);
  convoUi.agentChanged(a);
  sidePane?.agentChanged(a);
}

/** Close all: every open session but the assistant's; agents working right now only when you say so. */
async function closeAll(working = false) {
  const open = [...agents.values()].filter((a) => a.runtime.running && a.kind !== 'assistant');
  const busy = open.filter((a) => a.runtime.busy).length;
  if (!working && !confirm(`Close ${open.length - busy} open session${open.length - busy === 1 ? '' : 's'}? They resume when you open them.${busy ? `\n\n${busy} working right now stay open.` : ''}`)) return;
  const r = await act(() => api('POST', '/agents/close-all', { working }));
  if (!r) return;
  const msg = `Closed ${r.closed.length} session${r.closed.length === 1 ? '' : 's'}${r.failed.length ? `; ${r.failed.length} couldn't be closed` : ''}`;
  if (r.working.length) toast(`${msg}. ${r.working.length} still working: ${r.working.map((x) => x.name).slice(0, 3).join(', ')}${r.working.length > 3 ? '…' : ''}`, 10000, { label: 'Close them too', run: () => closeAll(true) });
  else toast(msg);
}

$('#counts').addEventListener('click', (e) => {
  if (e.target.id === 'import-btn') return openImport();
  if (e.target.id === 'running-btn') {
    listRunning = !listRunning;
    return renderList();
  }
  if (e.target.id === 'close-all-btn') return closeAll();
  if (e.target.id !== 'flush-btn') return;
  act(async () => {
    const r = await api('POST', '/flush');
    toast(`Saved ${r.agents} agents · scrollback for ${r.scrollback}`);
  });
});

// Improve (agent details, scorecard, backlog, inbox): its scorecard goes back to the agent to fix.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-sc-improve]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  btn.disabled = true;
  act(async () => upsert(await api('POST', `/agents/${btn.dataset.scImprove}/scorecard/improve`)), 'Sent to the agent to improve; scored again when it is done').finally(() => (btn.disabled = false));
});

$('#agent-list').addEventListener('click', (e) => {
  const ready = e.target.closest('[data-ready-project]');
  if (ready) {
    e.stopPropagation();
    return readyUi.open(ready.dataset.readyProject).catch((err) => toast(err.message, 5000));
  }
  const rename = e.target.closest('[data-rename]');
  if (rename) {
    e.stopPropagation();
    const old = rename.dataset.rename;
    const next = prompt(`New shortcut for this project (lowercase letters, digits, "-"):`, old);
    if (!next || next === old) return;
    return act(() => api('PATCH', `/projects/${encodeURIComponent(old)}`, { shortcut: next.trim().toLowerCase() }), `Shortcut is now ${next}`);
  }
  const head = e.target.closest('[data-toggle]');
  if (head) {
    const key = head.dataset.toggle;
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    saveCollapsed();
    return renderList();
  }
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  // With the screen split, the active group opens it (as in VS Code); the main one shows its details.
  const group = groupsUi?.activeSplit();
  if (group && agents.get(li.dataset.id)?.workdir) return groupsUi.load(group, li.dataset.id);
  select(li.dataset.id);
});

const dropTarget = (e) => {
  const li = e.target.closest?.('li.project[data-move]');
  const a = dragging && agents.get(dragging);
  return li && li.dataset.move && a && (a.projectInfo?.key ?? 'other') !== li.dataset.key ? li : null;
};
const clearDrop = () => document.querySelectorAll('li.project.drop-target').forEach((x) => x.classList.remove('drop-target'));
$('#agent-list').addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('li[data-id][draggable="true"]');
  if (!li) return;
  dragging = li.dataset.id;
  e.dataTransfer.effectAllowed = 'copyMove'; // move: to another project; copy: into a split-screen group
  e.dataTransfer.setData('text/plain', agents.get(dragging)?.name ?? dragging);
  li.classList.add('dragging');
  document.body.classList.add('dragging-agent');
});
$('#agent-list').addEventListener('dragover', (e) => {
  const li = dropTarget(e);
  if (!li) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (!li.classList.contains('drop-target')) {
    clearDrop();
    li.classList.add('drop-target');
  }
});
$('#agent-list').addEventListener('dragleave', (e) => {
  const li = e.target.closest?.('li.project');
  if (li && !li.contains(e.relatedTarget)) li.classList.remove('drop-target');
});
$('#agent-list').addEventListener('drop', (e) => {
  const li = dropTarget(e);
  if (!li) return;
  e.preventDefault();
  const a = agents.get(dragging);
  const to = li.dataset.move;
  const label = li.querySelector('.pname')?.textContent ?? to;
  act(async () => upsert(await api('PATCH', `/agents/${a.id}`, { project: to })), `Moved ${a.name} to ${label}`);
});
document.addEventListener('dragend', () => {
  if (!dragging) return;
  dragging = null;
  clearDrop();
  document.body.classList.remove('dragging-agent');
  document.querySelector('li.agent.dragging')?.classList.remove('dragging');
  if (listStale) {
    listStale = false;
    renderList();
  }
});

// The agent whose More menu (in its action bar) is open (moreFor, declared at the top); a click elsewhere or Escape closes it.
function closeMore() {
  if (moreFor == null) return;
  moreFor = null;
  const m = $('#detail-body .d-more');
  m?.querySelector('.menu')?.setAttribute('hidden', '');
  m?.querySelector('[data-act="more"]')?.setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('.d-more')) closeMore();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMore();
});

// The title goes home: the Agents tab with no agent open, and Map, Architecture, Watch or a
// docked view closed. Which columns are shown stays as you set it.
$('#home-link').onclick = (e) => {
  e.preventDefault();
  closeMap();
  if (watchUi.isOpen()) watchUi.show(false);
  dock?.closeAll();
  showTab('agents');
  select(null);
  scrollTo(0, 0);
};

$('#detail-body').addEventListener('click', async (e) => {
  const a = agents.get(selectedId);
  if (!a) return;
  const btn = e.target.closest('button');
  if (!btn) return;
  // More in the action bar: open or closed across re-renders; picking an item closes it.
  if (btn.dataset.act === 'more') {
    moreFor = moreFor === a.id ? null : a.id;
    return renderDetail();
  }
  if (btn.closest('.d-more .menu')) closeMore();

  if (btn.dataset.backlogAccept) return act(() => api('POST', `/backlog/${btn.dataset.backlogAccept}/accept`), 'Accepted: done');
  if (btn.dataset.backlogReopen) {
    const note = prompt('What still needs doing? (sent to this agent)', '');
    if (note === null) return;
    return act(() => api('POST', `/backlog/${btn.dataset.backlogReopen}/reopen`, { note }), 'Reopened');
  }
  if (btn.dataset.doc) return openDoc(a.id, btn.dataset.doc);
  if ('docAll' in btn.dataset) {
    return act(async () => {
      upsert(await api('POST', `/agents/${a.id}/docs/all?background=1`));
      toast(`Writing the documents for ${a.name} in the background (2 at a time); you'll be told as each is ready`, 4500);
    });
  }
  if (btn.dataset.tokens) {
    const id = btn.dataset.tokens;
    if (tokensOpen.has(id)) tokensOpen.delete(id);
    else tokensOpen.add(id);
    return renderDetail();
  }
  if (btn.dataset.more) {
    const key = btn.dataset.more;
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
    return renderDetail();
  }
  if (btn.dataset.copy) {
    await navigator.clipboard.writeText(btn.dataset.copy).catch(() => {});
    return toast('Copied');
  }
  if (btn.dataset.unlink) {
    return act(async () =>
      upsert(await api('DELETE', `/agents/${a.id}/links?type=${btn.dataset.unlink}&key=${encodeURIComponent(btn.dataset.key)}`)),
    );
  }
  if (btn.dataset.resumeSession) {
    return act(async () => {
      upsert(await api('POST', `/agents/${a.id}/start`, { sessionId: btn.dataset.resumeSession }));
      term.open(a.id);
    });
  }

  switch (btn.dataset.act) {
    case 'terminal':
      if (!a.runtime.running) await act(async () => upsert(await api('POST', `/agents/${a.id}/start`, {})));
      term.open(a.id);
      break;
    case 'plan':
      act(async () => {
        upsert(await api('POST', `/agents/${a.id}/plan`));
        term.open(a.id);
      });
      break;
    case 'handoff':
      act(async () => {
        upsert(await api('POST', `/agents/${a.id}/handoff`));
        term.open(a.id);
      }, 'Moved into the repository');
      break;
    case 'project':
      return openEdit(a, 'project');
    case 'edit':
      return openEdit(a);
    case 'plan-open':
      return openPlan(a.id);
    case 'accept-open':
      return acceptUi.open(a.id);
    case 'outcome-open':
      return outcomeUi.open(a.id);
    case 'trace':
      return traceUi.open(a.id);
    case 'idea-allow':
    case 'idea-keep':
    case 'idea-reset':
      return act(async () => {
        upsert(await api('POST', `/agents/${a.id}/private`, { private: btn.dataset.act === 'idea-keep' ? true : btn.dataset.act === 'idea-allow' ? false : null }));
        toast(btn.dataset.act === 'idea-allow' ? 'Sharing allowed' : btn.dataset.act === 'idea-keep' ? 'Kept private: nothing of it is published or sent' : 'Back to what was read');
      });
    case 'readfirst-open':
      return readFirstUi.open(a.id);
    case 'try-path':
      return act(async () => {
        const race = await api('POST', `/agents/${a.id}/try-path`, { path: Number(btn.dataset.path) });
        toast(`${race.rows.at(-1)?.name ?? 'An agent'} takes path ${btn.dataset.path}: compare them in the race`);
        openRace(race.id);
      });
    case 'echo-tell':
    case 'echo-dismiss':
      return act(async () => {
        upsert(await api('POST', `/agents/${a.id}/echo`, { lesson: btn.dataset.lesson, act: btn.dataset.act === 'echo-tell' ? 'tell' : 'dismiss' }));
        toast(btn.dataset.act === 'echo-tell' ? 'Told: it checks and fixes it' : 'Marked as not the same');
      });
    case 'checklist-send':
      return act(async () => {
        upsert(await api('POST', `/agents/${a.id}/checklist/send`));
        toast('Sent: it looks at those answers again');
      });
    case 'fence-allow':
    case 'fence-pull':
      return act(async () => {
        upsert(await api('POST', `/agents/${a.id}/fence`, btn.dataset.act === 'fence-allow' ? { allow: btn.dataset.area } : { pull: true }));
        toast(btn.dataset.act === 'fence-allow' ? `${btn.dataset.area} is in scope for it now` : 'Told to stay within its task');
      });
    case 'try-path-open':
      return select(btn.dataset.agent);
    case 'proof-open':
      return proofUi.open(a.id);
    case 'conversation':
      convoUi.set(true);
      term.open(a.id);
      return term.read(true);
    case 'timeline':
      return timelineUi.open(a.id);
    case 'design-map':
      return mapUi.showDesign(a.id);
    case 'auto-open':
      return autoUi.open(a.id);
    case 'intent-accept':
      return act(async () => {
        await api('POST', `/agents/${a.id}/intent/accept`, { note: btn.closest('details')?.querySelector('[data-intent-note]')?.value });
        upsert(await api('GET', `/agents/${a.id}`));
      }, 'Accepted as it is; the agent is told');
    case 'rattle-check':
      return act(async () => {
        await api('POST', `/agents/${a.id}/rattle/check`);
        upsert(await api('GET', `/agents/${a.id}`));
      }, 'Checking its proofs; this can take minutes');
    case 'rattle-accept':
      return act(async () => {
        await api('POST', `/agents/${a.id}/rattle/accept`, { note: btn.closest('details')?.querySelector('[data-rattle-note]')?.value });
        upsert(await api('GET', `/agents/${a.id}`));
      }, 'Taken as it is; its next commit is checked again');
    case 'memo-open':
      return memoUi.open(a.id);
    case 'behavior-open':
      return behaviorUi.open(a.id);
    case 'firstuse-open':
      return firstUseUi.open(a.id);
    case 'accept-skip':
      return act(async () => upsert(await api('POST', `/agents/${a.id}/acceptance/skip`)), 'Not waiting; the agent goes ahead with its own criteria');
    case 'plan-on':
      return act(async () => upsert(await api('POST', `/agents/${a.id}/plan/review`, { on: true })), 'The agent will write a plan and wait for your review');
    case 'plan-skip':
      return act(async () => upsert(await api('POST', `/agents/${a.id}/plan/review`, { on: false })), 'Review skipped; the agent goes ahead');
    case 'insights':
      btn.disabled = true;
      btn.textContent = 'Thinking…';
      act(async () => upsert(await api('POST', `/agents/${a.id}/insights`)));
      break;
    case 'rounds-start':
      act(async () => upsert(await api('POST', `/agents/${a.id}/prereview`)), 'Critics are reading the changes');
      break;
    case 'rounds-again':
      act(async () => upsert(await api('POST', `/agents/${a.id}/prereview/again`)), 'Another review round');
      break;
    case 'rounds-open':
      btn.disabled = true;
      act(async () => upsert(await api('POST', `/agents/${a.id}/prereview/open`)), 'Pull request opened');
      break;
    case 'rounds-stop':
      act(async () => upsert(await api('DELETE', `/agents/${a.id}/prereview`)));
      break;
    case 'review':
      btn.disabled = true;
      btn.textContent = 'Reviewing…';
      act(async () => upsert(await api('POST', `/agents/${a.id}/review`)));
      break;
    case 'drive':
      btn.disabled = true;
      btn.textContent = 'Publishing…';
      act(async () => {
        upsert(await api('POST', `/agents/${a.id}/drive`));
        toast('Publishing to Google Drive: the documents appear in its folder in a minute or two');
      });
      break;
    case 'think':
    case 'think-send': {
      const ticked = [...(btn.closest('.card')?.querySelectorAll('input[data-think-lens]:checked') ?? [])].map((i) => i.dataset.thinkLens);
      const lenses = btn.closest('.card')?.querySelector('input[data-think-lens]') ? ticked : undefined;
      if (lenses && !lenses.length) return toast('Tick at least one lens');
      btn.disabled = true;
      if (btn.dataset.act === 'think') {
        btn.textContent = 'Thinking it through…';
        act(async () => upsert(await api('POST', `/agents/${a.id}/think`, { lenses })));
      } else
        act(async () => {
          upsert(await api('POST', `/agents/${a.id}/think/send`, { lenses }));
          toast('Sent to the agent: it weighs them in its session');
        });
      break;
    }
    case 'explain':
      btn.disabled = true;
      btn.textContent = 'Explaining…';
      act(async () => upsert(await api('POST', `/agents/${a.id}/explain`)));
      break;
    case 'side':
      return sideChat.open(a);
    case 'shell':
      term.open(a.id, 'shell:1');
      break;
    case 'changes':
      return reviewUi.open(a.id);
    case 'overview':
    case 'questions':
    case 'overlaps':
      return openNeeds(a.id, btn.dataset.act);
    case 'debug':
      term.open(a.id);
      return sidePane.open('debug');
    case 'reverse':
      term.open(a.id);
      return sidePane.open('reverse');
    case 'security':
      term.open(a.id);
      return sidePane.open('security');
    case 'mcp':
      return mcpUi.open(a.id);
    case 'attach':
      return attachUi.open(a.id);
    case 'memory':
      return openMemory(a);
    case 'fork':
      forkAgent(a.id);
      break;
    case 'cloud-move': {
      const busy = Boolean(a.runtime?.busy);
      if (!confirm(`Move ${a.name} to the cloud?\n\nIts changes are committed and pushed to its branch (${a.git?.branch ?? 'its branch'}), its session here closes, and an agent on GitHub Actions carries on from there with its request, brief and recent conversation. When the run is done, Continue here brings the work back to this agent.${busy ? `\n\n${a.name} is working right now: moving it interrupts its current step.` : ''}`)) return;
      act(async () => {
        const r = await api('POST', `/agents/${a.id}/cloud`, { force: busy });
        upsert(await api('GET', `/agents/${a.id}`));
        return r;
      }, 'Moved to the cloud: it carries on on GitHub Actions');
      break;
    }
    case 'cloud-back':
      act(async () => upsert(await api('POST', `/cloud/runs/${a.cloud.runId}/continue`)), 'Back here: it resumes with the cloud agent\'s work');
      break;
    case 'checkpoint':
      act(async () => upsert(await api('POST', `/agents/${a.id}/checkpoint`)), 'Checkpoint saved');
      break;
    case 'start':
      act(
        async () => upsert(await api('POST', `/agents/${a.id}/start`, {})),
        a.workdir ? 'Resumed in the background' : 'Retrying setup',
      );
      break;
    case 'fresh':
      if (!confirm('Start a new claude session for this agent? Earlier session IDs are kept and can be resumed.')) return;
      act(async () => {
        upsert(await api('POST', `/agents/${a.id}/start`, { fresh: true }));
        term.open(a.id);
      });
      break;
    case 'desktop':
      btn.disabled = true;
      btn.textContent = 'Opening…';
      act(async () => upsert(await api('POST', `/agents/${a.id}/desktop`)), 'Opened in the Claude desktop app; Resume here picks it back up').finally(() => {
        btn.disabled = false;
        btn.textContent = 'Open in Claude desktop';
      });
      break;
    case 'stop':
      btn.disabled = true;
      act(async () => upsert(await api('POST', `/agents/${a.id}/stop`)), 'Session closed; the ID is kept for resuming');
      break;
    case 'refresh':
      act(async () => upsert(await api('POST', `/agents/${a.id}/refresh`)), 'Refreshed');
      break;
    case 'keep':
      act(async () => upsert(await api('PATCH', `/agents/${a.id}`, { keep: !a.keep })), a.keep ? 'Clean up may close or delete it again' : 'Kept: clean up leaves it alone');
      break;
    case 'delete': {
      const cancelNote = a.status === 'preparing' ? '\n\nThis also cancels the workspace setup (clone / checkout) in progress.' : '';
      if (!confirm(`Delete agent "${a.name}"? Its session IDs will be forgotten by AI Agent Manager.${cancelNote}`)) return;
      const del = a.worktree && confirm('Also remove the git worktree AI Agent Manager created for it?\n(Uncommitted changes there will be lost.)');
      act(async () => {
        const res = await api('DELETE', `/agents/${a.id}${del ? '?deleteWorkspace=1' : ''}`);
        if (res.warnings?.length) toast(res.warnings.join('; '), 6000);
      });
      break;
    }
  }
});

$('#detail-body').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target.closest('form[data-link]');
  const input = form.querySelector('input');
  const value = input.value.trim();
  if (!value) return;
  act(async () => {
    upsert(await api('POST', `/agents/${selectedId}/links`, { type: form.dataset.link, value }));
    form.querySelector('input').value = '';
    renderDetail();
  });
});

let notesTimer;
$('#detail-body').addEventListener('change', (e) => {
  const id = e.target.dataset.priority;
  if (!id) return;
  act(async () => upsert(await api('PATCH', `/agents/${id}`, { priority: Number(e.target.value) })), `Priority set to P${e.target.value}`);
});

$('#detail-body').addEventListener('input', (e) => {
  if (e.target.dataset.field !== 'notes') return;
  const id = selectedId;
  const notes = e.target.value;
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => act(() => api('PATCH', `/agents/${id}`, { notes })), 600);
});

$('#filter').addEventListener('input', (e) => {
  filterText = e.target.value.trim().toLowerCase();
  renderList();
});

$('#list-order').addEventListener('change', (e) => {
  listOrder = ORDERS.includes(e.target.value) ? e.target.value : 'recent';
  try {
    localStorage.setItem('agentmgr.listOrder', listOrder);
  } catch {}
  renderList();
});
$('#list-project').addEventListener('change', (e) => {
  listProject = e.target.value;
  try {
    localStorage.setItem('agentmgr.listProject', listProject);
  } catch {}
  renderList();
});
$('#recent-days').value = recent.days;
$('#recent-on').addEventListener('change', (e) => {
  recent.on = e.target.checked;
  saveRecent();
  renderList();
});
$('#recent-days').addEventListener('input', (e) => {
  const n = Math.floor(Number(e.target.value));
  if (!(n >= 1)) return;
  recent.days = Math.min(3650, n);
  recent.on = true;
  saveRecent();
  renderList();
});
$('#recent-bar').addEventListener('click', (e) => {
  if (e.target.id !== 'recent-off') return;
  recent.on = false;
  saveRecent();
  renderList();
});

// ------------------------------------------------------------------ new agents dialog

const dialog = $('#new-dialog');
const newIntent = initIntentForm({ api, $, esc });
const newFiles = attachBox({ slot: $('#new-attach'), form: $('#new-form'), paste: $('#new-form').intents, esc, toast, onChange: (paths) => newIntent.check(paths) });
const newSnippets = initSnippets({ api, $, esc, toast });
const newSpecialists = initSpecialists({ api, $, esc, toast, morph, openBig: (text) => (dialog.close(), bigUi.openNew(text)), changed: () => syncIntentCount() });
const newLenses = initLenses({ api, $, esc });
function renderProjectOptions() {
  $('#project-options').innerHTML = projectsState
    .map((p) => `<option value="${esc(p.shortcut)}">${esc(p.name)}${p.repo ? ` · ${esc(p.repo)}` : p.dir ? ` · ${esc(p.dir)}` : ''}</option>`)
    .join('');
}

/** The task for an agent to put a skill right: find what works now, and propose it (the person adds it). */
const staleSkillIntent = (d) =>
  `The skill "${d.name}" (.claude/skills/${d.id.split('/').pop()}/SKILL.md) is out of date with the code: ${d.drift.map((x) => `${x.ref} (${x.why})`).join('; ')}. ` +
  'Read it, find what works in the project now by running it, and propose its corrected version under "## Skill proposal" in your brief, with a "Changed:" line. Do not edit the skill yourself.';

/**
 * Policies from the hub this machine joined (src/orgrules.js), said in the dialog; what they don't
 * allow can't be picked. The daemon checks them whatever the page sends.
 */
async function showOrgRules(form, line) {
  const v = await api('GET', '/org-rules').catch(() => null);
  line.hidden = !v;
  line.textContent = !v ? '' : v.broken ?? `${v.watch ? 'Watched by' : 'Set by'} ${v.hubName ? `the hub ${v.hubName}` : 'your hub'}. ${v.lines.join('. ')}.`;
  const r = v && !v.broken && !v.watch ? v.rules : null;
  const mark = (sel, ok) => {
    for (const o of sel?.options ?? []) o.disabled = Boolean(r) && !ok(o.value);
    if (sel?.selectedOptions[0]?.disabled) sel.value = [...sel.options].find((o) => !o.disabled)?.value ?? '';
  };
  // Empty is "Default": the daemon fills in an allowed one.
  mark(form.permissionMode, (m) => !m || !r.modes || r.modes.includes(m));
  mark(form.engine, (e) => !r.engines || r.engines.includes(e || 'claude') || (e.startsWith('local-') && r.engines.includes('local')));
}

function openNewDialog(mode = 'now') {
  showOrgRules($('#new-form'), $('#new-org-rules'));
  renderProjectOptions();
  newDrop.reset();
  $('#new-error').hidden = true;
  dialog.querySelector(`input[name="when"][value="${mode}"]`).checked = true;
  restoreIntentSplit();
  loadIsolation();
  syncWhen();
  newSnippets.open();
  newLenses.open();
  newSpecialists.open();
  dialog.showModal();
  dialog.querySelector('textarea').focus();
}
// A race, a team or specialists: one problem, the whole text.
const ONE_AGENT = ['worktree', 'container', 'plan', 'acceptance', 'memoFirst', 'prototype', 'behaviors', 'firstUse', 'outcome', 'discussDesign', 'planReview', 'designDoc', 'demoPage', 'benchmarks', 'skills', 'guessFinish'];
const WHOLE = new Set(['race', 'team', 'specialists']);
function syncWhen() {
  const when = dialog.querySelector('input[name="when"]:checked').value;
  dialog.querySelector('.now-only').hidden = when !== 'now';
  dialog.querySelector('.race-only').hidden = when !== 'race';
  dialog.querySelector('.team-only').hidden = when !== 'team';
  dialog.querySelector('.spec-only').hidden = when !== 'specialists';
  // Specialists have a plan you approve and checks of their own: these are for single agents.
  for (const name of ONE_AGENT) {
    const el = $('#new-form').elements[name];
    (el.closest('details') ?? el.closest('label')).classList.toggle('spec-off', when === 'specialists');
  }
  // A race or a team always works on the whole text.
  dialog.querySelector('.intent-split').hidden = WHOLE.has(when);
  // Snippets go on agents' requests, not a race's or a team's.
  $('#new-snippets').hidden = WHOLE.has(when);
  $('#new-lenses').hidden = WHOLE.has(when);
  syncIntentPlaceholder();
  syncIntentCount();
}

/** The form's intents: one per line, or the whole text as one (kept as written, blank lines and all). */
function formIntents(form) {
  const text = form.intents.value;
  const whole = form.split.value === 'one' || WHOLE.has(form.when.value);
  if (whole) return text.trim() ? [text.trim()] : [];
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function syncIntentCount() {
  const form = $('#new-form');
  const when = form.when.value;
  const n = formIntents(form).length;
  const split = !WHOLE.has(when);
  $('#intent-count').textContent = split && n ? (when === 'backlog' ? `${n} item${n > 1 ? 's' : ''}` : `${n} agent${n > 1 ? 's' : ''}`) : '';
  const submit = dialog.querySelector('button[type=submit]');
  submit.textContent = { backlog: n > 1 ? `Add ${n} to backlog` : 'Add to backlog', race: 'Start race', team: 'Start team', specialists: newSpecialists.count() >= 2 ? `Start ${newSpecialists.count() + 1} agents` : 'Start specialists' }[when] ?? (n > 1 ? `Create ${n} agents` : 'Create agent');
}
$('#new-form').intents.addEventListener('input', syncIntentCount);
for (const r of dialog.querySelectorAll('input[name="split"]')) {
  r.addEventListener('change', () => {
    try {
      localStorage.setItem('agentmgr.intentSplit', r.value);
    } catch {}
    syncIntentPlaceholder();
    syncIntentCount();
  });
}
const LINES_PLACEHOLDER = $('#new-form').intents.placeholder;
const WHOLE_PLACEHOLDER = 'Describe the work in as much detail as you like: the problem, what done looks like, constraints, links. It all goes to one agent.';
/** The remembered choice (a form reset forgets it), and a placeholder to match. */
function restoreIntentSplit() {
  const form = $('#new-form');
  try {
    form.split.value = localStorage.getItem('agentmgr.intentSplit') === 'one' ? 'one' : 'lines';
  } catch {}
  syncIntentPlaceholder();
}
function syncIntentPlaceholder() {
  const form = $('#new-form');
  form.intents.placeholder = form.split.value === 'one' || WHOLE.has(form.when.value) ? WHOLE_PLACEHOLDER : LINES_PLACEHOLDER;
}
for (const r of dialog.querySelectorAll('input[name="when"]')) r.addEventListener('change', syncWhen);
// Tickets, requirements, designs and files dropped on the page or on the form fill it in (dropzone.js).
const newDrop = initDropZone({
  form: $('#new-form'),
  zone: $('#new-drop'),
  overlay: $('#drop-overlay'),
  attach: newFiles,
  open: () => openNewDialog('now'),
  isOpen: () => dialog.open,
  sync: () => {
    syncIntentPlaceholder();
    syncIntentCount();
  },
  toast,
});
$('#new-btn').onclick = () => openNewDialog('now');
$('#new-cancel').onclick = () => dialog.close();
$('#new-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const intents = formIntents(e.target);
  if (newFiles.pending()) {
    $('#new-error').textContent = 'Still uploading the attached files; try again in a moment';
    $('#new-error').hidden = false;
    return;
  }
  const attachments = newFiles.paths().length ? newFiles.paths() : undefined;
  if (newIntent.blocker()) {
    $('#new-error').textContent = newIntent.blocker();
    $('#new-error').hidden = false;
    return;
  }
  // The language asked for; empty: Rust for a new project, its own for one with code.
  const language = f.get('language') || undefined;
  if (f.get('when') === 'team') {
    // "analyst=opus reviewer=opus"
    const models = Object.fromEntries(
      String(f.get('roleModels') || '')
        .split(/[\s,]+/)
        .map((p) => p.split('='))
        .filter(([k, v]) => k && v),
    );
    try {
      const team = await api('POST', '/teams', {
        attachments,
        language,
        intent: intents.join('\n'),
        critics: Number(f.get('critics')),
        mode: f.get('teamMode') || undefined,
        testCommand: f.get('teamTest') || undefined,
        // Empty: the defaults (3 rounds each; gap rounds 0, so it asks first).
        ...Object.fromEntries(['maxRounds', 'maxLoops', 'gapRounds'].filter((k) => String(f.get(k) ?? '') !== '').map((k) => [k, Number(f.get(k))])),
        models,
        repo: f.get('repo') || undefined,
        dir: f.get('dir') || undefined,
        base: f.get('base') || undefined,
        project: f.get('project') || undefined,
        permissionMode: f.get('permissionMode') || undefined,
        model: f.get('model') || undefined,
        engine: f.get('engine') || undefined,
        priority: Number(f.get('priority')),
      });
      teams.set(team.id, team);
      dialog.close();
      e.target.reset();
      newFiles.clear();
      newIntent.clear();
      syncWhen();
      openTeam(team.id);
      toast(team.mode === 'lead' ? 'Team started: one lead session with sub-agents' : `Team started: ${team.members.length} agents`);
    } catch (err) {
      $('#new-error').textContent = err.message;
      $('#new-error').hidden = false;
    }
    return;
  }
  if (f.get('when') === 'specialists') {
    try {
      const team = await api('POST', '/teams', {
        attachments,
        language,
        intent: intents.join('\n'),
        specialists: newSpecialists.chosen(),
        testCommand: f.get('specTest') || undefined,
        autonomy: f.get('autonomy') || undefined,
        repo: f.get('repo') || undefined,
        dir: f.get('dir') || undefined,
        base: f.get('base') || undefined,
        project: f.get('project') || undefined,
        permissionMode: f.get('permissionMode') || undefined,
        model: f.get('model') || undefined,
        engine: f.get('engine') || undefined,
        priority: Number(f.get('priority')),
      });
      teams.set(team.id, team);
      dialog.close();
      e.target.reset();
      newFiles.clear();
      newIntent.clear();
      syncWhen();
      openTeam(team.id);
      toast(`${team.members.length - 1} specialists are studying it; the plan comes to you`);
    } catch (err) {
      $('#new-error').textContent = err.message;
      $('#new-error').hidden = false;
    }
    return;
  }
  if (f.get('when') === 'race') {
    // "model", "model | approach" or "| approach", one attempt per line.
    const variants = String(f.get('variants') || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [model, ...rest] = l.split('|');
        return { model: model.trim() || undefined, instructions: rest.join('|').trim() || undefined };
      });
    try {
      const race = await api('POST', '/races', {
        attachments,
        language,
        intent: intents.join('\n'),
        variants,
        testCommand: f.get('testCommand') || undefined,
        repo: f.get('repo') || undefined,
        dir: f.get('dir') || undefined,
        base: f.get('base') || undefined,
        project: f.get('project') || undefined,
        permissionMode: f.get('permissionMode') || undefined,
        model: f.get('model') || undefined,
        priority: Number(f.get('priority')),
      });
      races.set(race.id, race);
      dialog.close();
      e.target.reset();
      newFiles.clear();
      newIntent.clear();
      syncWhen();
      openRace(race.id);
      toast(`Race started: ${race.rows.length} attempts`);
    } catch (err) {
      $('#new-error').textContent = err.message;
      $('#new-error').hidden = false;
    }
    return;
  }
  if (f.get('when') === 'backlog') {
    try {
      const added = await api('POST', '/backlog', {
        attachments,
        language,
        items: intents,
        repo: f.get('repo') || undefined,
        dir: f.get('dir') || undefined,
        base: f.get('base') || undefined,
        project: f.get('project') || undefined,
        permissionMode: f.get('permissionMode') || undefined,
        model: f.get('model') || undefined,
        engine: f.get('engine') || undefined,
        worktree: f.get('worktree') ? true : undefined,
        ...containerChoice(e.target),
        plan: Boolean(f.get('plan')),
        planReview: Boolean(f.get('planReview')),
        acceptance: Boolean(f.get('acceptance')),
      ...(f.get('memoFirst') ? { memoFirst: true, prototype: f.get('prototype') || undefined } : {}),
      ...(f.get('behaviors') ? { behaviors: true } : {}),
      ...(f.get('firstUse') ? { firstUse: true } : {}),
        outcome: Boolean(f.get('outcome')),
        autonomy: f.get('autonomy') || undefined,
        designDoc: Boolean(f.get('designDoc')),
      demoPage: Boolean(f.get('demoPage')),
      benchmarks: Boolean(f.get('benchmarks')),
        demoPage: Boolean(f.get('demoPage')),
        benchmarks: Boolean(f.get('benchmarks')),
        skills: f.get('skills') || undefined,
        mcp: f.get('mcp') || undefined,
        snippets: await newSnippets.chosen(),
        lenses: newLenses.chosen(),
        priority: Number(f.get('priority')),
      });
      dialog.close();
      e.target.reset();
      newFiles.clear();
      newIntent.clear();
      showTab('backlog');
      toast(`Queued ${added.length} item${added.length > 1 ? 's' : ''}`);
    } catch (err) {
      $('#new-error').textContent = err.message;
      $('#new-error').hidden = false;
    }
    return;
  }
  try {
    const created = await api('POST', '/agents', {
        attachments,
        language,
      priority: Number(f.get('priority')),
      intents,
      repo: f.get('repo') || undefined,
      dir: f.get('dir') || undefined,
      permissionMode: f.get('permissionMode') || undefined,
      model: f.get('model') || undefined,
      engine: f.get('engine') || undefined,
      worktree: f.get('worktree') ? true : undefined,
      base: f.get('base') || undefined,
      project: f.get('project') || undefined,
      plan: Boolean(f.get('plan')),
      planReview: Boolean(f.get('planReview')),
      acceptance: Boolean(f.get('acceptance')),
      ...(f.get('memoFirst') ? { memoFirst: true, prototype: f.get('prototype') || undefined } : {}),
      ...(f.get('behaviors') ? { behaviors: true } : {}),
      ...(f.get('firstUse') ? { firstUse: true } : {}),
      outcome: Boolean(f.get('outcome')),
      autonomy: f.get('autonomy') || undefined,
      designDoc: Boolean(f.get('designDoc')),
      // Discussing the design first: nothing starts until the design is settled and you say Build it.
      start: f.get('discussDesign') ? false : Boolean(f.get('start')),
      skills: f.get('skills') || undefined,
      mcp: f.get('mcp') || undefined,
      snippets: await newSnippets.chosen(),
      lenses: newLenses.chosen(),
      guess: f.get('guessFinish') || f.get('guessHours') || f.get('guessReview') ? { finish: f.get('guessFinish') || undefined, hours: f.get('guessHours') || undefined, review: f.get('guessReview') || undefined } : undefined,
      ...containerChoice(e.target),
    });
    created.forEach((a) => agents.set(a.id, a));
    dialog.close();
    e.target.reset();
      newFiles.clear();
      newIntent.clear();
    select(created[0].id);
    toast(`Created ${created.length} agent${created.length > 1 ? 's' : ''}`);
    if (f.get('discussDesign')) sideChat.open(created[0], { design: true, start: created[0].intent });
    else if (created.length === 1 && created[0].runtime.planning) term.open(created[0].id);
  } catch (err) {
    $('#new-error').textContent = err.message;
    $('#new-error').hidden = false;
  }
});

// ------------------------------------------------------------------ ask (general session)

// ---------------------------------------------------------------- about
const aboutDialog = $('#about-dialog');
let aboutInfo = null;
async function loadAbout() {
  aboutInfo = await api('GET', '/about');
  $('#about-btn').textContent = `v${aboutInfo.version}`;
  return aboutInfo;
}
loadAbout().catch(() => {});

// After an update the old daemon keeps answering (with the old version and old pages) while it
// closes its agents, so a reload then still shows the old one. Whenever the event stream
// connects again, a daemon running a different version means this page is stale: reload it.
async function reloadIfUpdated() {
  if (!aboutInfo) return;
  const was = aboutInfo.version;
  try {
    if ((await loadAbout()).version !== was) location.reload();
  } catch {}
}
function renderAbout(a) {
  const link = (url, text = url.replace(/^https:\/\//, '')) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  const when = (iso) => new Date(iso).toLocaleString();
  const rows = [
    ['Version', `${esc(a.version)}${a.releaseDate ? ` <span class="hint">released ${esc(a.releaseDate)}</span>` : ''}`],
    ['Author', esc(a.author ?? '—')],
    ['License', esc(a.license ?? '—')],
    ['Install', `<code>npm install -g ${esc(a.package)}</code>, then <code>${esc(a.command ?? 'agentmgr')}</code>`],
    ['Code', a.links.repository ? link(a.links.repository) : '—'],
    ['Releases', a.links.releases ? link(a.links.releases, 'Release notes') : '—'],
    ['Report a problem', a.links.issues ? link(a.links.issues, 'GitHub issues') : '—'],
    null,
    ['Daemon', `pid ${esc(a.daemon.pid)} · port ${esc(a.daemon.port ?? '—')} · running since ${esc(when(a.daemon.startedAt))}`],
    ['Data folder', `<code>${esc(a.daemon.home ?? '—')}</code>`],
    ['Node.js', esc(a.daemon.node)],
    ['System', esc(a.daemon.platform)],
    ['Claude Code', `<code>${esc(a.daemon.claudeBin ?? 'claude')}</code>`],
  ];
  $('#about-list').innerHTML = rows.map((r) => (r ? `<dt>${r[0]}</dt><dd>${r[1]}</dd>` : '<div class="sep"></div>')).join('');
}
$('#about-btn').onclick = async () => {
  $('#about-update').hidden = true;
  if (aboutInfo) renderAbout(aboutInfo);
  else $('#about-list').innerHTML = '<dt>Loading…</dt><dd></dd>';
  aboutDialog.showModal();
  engineUi.load();
  loadHistory();
  try {
    renderAbout(await loadAbout()); // fresh daemon details (uptime, pid) each time it opens
  } catch (err) {
    $('#about-list').innerHTML = `<dt>Error</dt><dd>${esc(err.message)}</dd>`;
  }
};
$('#about-close').onclick = () => aboutDialog.close();
// Restarts and updates with their times (src/history.js): folded to the latest, the latest few
// when opened, the rest on All.
let historyOpen = false;
async function loadHistory(all = false) {
  const box = $('#about-history');
  let list = [];
  try {
    list = await api('GET', '/history');
  } catch {} // an older daemon keeps none
  const shown = all ? list : list.slice(0, 6);
  const when = (e) => new Date(e.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  box.innerHTML = list.length
    ? `<details class="about-fold"${historyOpen || all ? ' open' : ''}><summary><h3>History</h3> <span class="hint">${list.length} · last ${esc(ago(list[0].at))}</span></summary><ul class="eng-list">${shown.map((e) => `<li><span class="eng-name hist-at" title="${esc(ago(e.at))}">${esc(when(e))}</span> <span class="${e.ok === false ? 'warn' : ''}">${esc(e.text)}</span></li>`).join('')}</ul>${list.length > shown.length ? '<p class="hint"><button type="button" class="link" data-hist-all>All ' + list.length + '</button></p>' : ''}</details>`
    : '';
  box.querySelector('details')?.addEventListener('toggle', (e) => (historyOpen = e.target.open));
}
$('#about-history').addEventListener('click', (e) => e.target.closest('[data-hist-all]') && loadHistory(true));
$('#about-check').onclick = async () => {
  const out = $('#about-update');
  out.hidden = false;
  out.textContent = 'Checking…';
  try {
    // The daemon checks and can install it (from this computer or a signed-in phone); an older
    // daemon without /update gets the manual steps.
    const local = await updateUi.check().catch((e) => {
      if (!/^HTTP 404$/.test(e.message)) throw e;
    });
    if (local) return void (out.innerHTML = local);
    const r = await api('GET', '/about/latest');
    out.innerHTML = r.newer
      ? `Version ${esc(r.latest)} is available. Update with <code>npm install -g ${esc(aboutInfo?.package ?? 'ai-agentmanager')}@latest</code>, then <code>agentmgr restart</code>.`
      : `You have the latest version (${esc(r.current)}).`;
  } catch (err) {
    out.textContent = `Couldn't check: ${err.message}`;
    // A release found by an earlier check can still be installed.
    const known = updateUi.known();
    if (known) out.append(` ${known.latest} was found earlier; Update and restart installs it.`);
  }
};

const askDialog = $('#ask-dialog');
$('#ask-btn').onclick = () => {
  $('#ask-error').hidden = true;
  askDialog.showModal();
  askDialog.querySelector('textarea').focus();
};
$('#ask-cancel').onclick = () => askDialog.close();
const askFiles = attachBox({ slot: $('#ask-attach'), form: $('#ask-form'), paste: $('#ask-form textarea'), esc, toast });
$('#ask-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (askFiles.pending()) {
    $('#ask-error').textContent = 'Still uploading the attached files; try again in a moment';
    $('#ask-error').hidden = false;
    return;
  }
  try {
    const a = await api('POST', '/general', {
      question: String(f.get('question') || '').trim() || undefined,
      name: String(f.get('name') || '').trim() || undefined,
      engine: f.get('engine') || undefined,
      model: (String(f.get('engine') || '').startsWith('local-') && String(f.get('model') || '').trim()) || undefined,
      attachments: askFiles.paths().length ? askFiles.paths() : undefined,
    });
    agents.set(a.id, a);
    askDialog.close();
    // Keep the engine for the next question; clear the rest.
    const engine = e.target.engine.value;
    e.target.reset();
    e.target.engine.value = engine;
    askFiles.clear();
    select(a.id);
    // The shared general folder is ready almost immediately; open the terminal once it runs.
    const t0 = Date.now();
    const wait = setInterval(() => {
      const cur = agents.get(a.id);
      if (cur?.runtime.running || Date.now() - t0 > 10000) {
        clearInterval(wait);
        if (cur?.runtime.running && selectedId === a.id) term.open(a.id);
      }
    }, 150);
  } catch (err) {
    $('#ask-error').textContent = err.message;
    $('#ask-error').hidden = false;
  }
});
$('#ask-form textarea').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#ask-form').requestSubmit();
});

// ------------------------------------------------------------------ live updates

function handleEvent(msg) {
  if (msg.t === 'snapshot') {
    agents.clear();
    msg.agents.forEach((a) => agents.set(a.id, a));
    if (msg.backlog) backlogState = msg.backlog;
    if (msg.goals) goalsUi.set(msg.goals);
    if (msg.big) bigUi.set(msg.big);
    if (msg.projects) projectsState = msg.projects;
    if ('background' in msg) backgroundUi.set(msg.background);
    holdUi.set(msg.hold);
    races.clear();
    for (const r of msg.races ?? []) races.set(r.id, r);
    teams.clear();
    for (const t of msg.teams ?? []) teams.set(t.id, t);
    builtReports = msg.built ?? [];
    if (msg.rules) rulesState = msg.rules;
    if (msg.repeats) repeatsState = msg.repeats;
    skillDriftState = msg.skillDrift ?? [];
    builtUi.render();
    msg.agents.forEach(watchDocs);
    if (selectedId && !agents.has(selectedId)) selectedId = null;
    if (openTermOnLoad && selectedId) {
      if (isShell(hashView) || isBrowser(hashView) || hashView === 'code') term.open(selectedId, hashView);
      else if (agents.get(selectedId).runtime.running || convoUi.on()) term.open(selectedId);
    }
    openTermOnLoad = false;
    if (mapOnLoad && !watchShown) {
      watchShown = true;
      mapUi.show(true, hashId === 'architecture' ? 'arch' : 'map');
    }
    if (reviewsOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      reviewsUi.open();
    }
    if (valueOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      valueUi.open();
    }
    if (qualityOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      qualityUi.open();
    }
    if (planOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      planUi.open(hashView || 'dates');
    }
    if (decideOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      decideUi.open(hashView || 'waiting');
    }
    if (osOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      osUi.open();
    }
    if (boardOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      boardUi.open();
    }
    if (newsOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      newsUi.open();
    }
    if (standupOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      standupUi.open();
    }
    if (mcpOnLoad && !watchShown) {
      watchShown = true;
      history.replaceState(null, '', '#');
      mcpUi.open(agents.has(hashView) ? hashView : null);
    }
    if (watchOnLoad && !watchUi.isOpen() && !watchShown) {
      watchShown = true;
      watchUi.show(true);
    }
  } else if (msg.t === 'agent') {
    const id = msg.agent.id;
    agents.set(id, msg.agent);
    watchDocs(msg.agent);
    agentChanged(msg.agent);
    if (msg.agent.builds) builtUi.sessionChanged(msg.agent);
    issuesUi.changed();
    todayUi.changed();
    designsUi.changed();
    if (msg.agent.reviewing) reviewsUi.changed();
    if (msg.agent.hunting?.mode === 'prd') prdUi.changed();
    else if (msg.agent.hunting) bugsUi.changed();
    // The detail, terminal and document views show one agent; another agent's update leaves them be.
    return invalidate([
      'list', 'backlog', 'land', 'inbox', 'race', 'team', 'glance', 'readfirst',
      ...(watchUi.isOpen() ? ['watch'] : []),
      ...(groupsUi?.count() ? ['groups'] : []),
      ...(standupUi.isOpen() ? ['standup'] : []),
      ...(docView?.agentId === id ? ['doc'] : []),
      ...(id === selectedId || msg.agent.forkOf?.agentId === selectedId ? ['detail'] : []),
      ...(id === term.agentId ? ['overlay'] : []),
    ]);
  } else if (msg.t === 'removed') {
    agents.delete(msg.id);
    groupsUi?.removed(msg.id);
    if (selectedId === msg.id) select(null);
  } else if (msg.t === 'race') {
    races.set(msg.race.id, msg.race);
  } else if (msg.t === 'race-removed') {
    races.delete(msg.id);
  } else if (msg.t === 'team') {
    teams.set(msg.team.id, msg.team);
  } else if (msg.t === 'team-removed') {
    teams.delete(msg.id);
  } else if (msg.t === 'docshare') {
    docShare.changed(msg);
  } else if (msg.t === 'docreview') {
    docUi.changed();
  } else if (msg.t === 'readiness') {
    readinessUi.changed();
  } else if (msg.t === 'skilldrafts') {
    skillsUi.changed(msg.id);
  } else if (msg.t === 'value') {
    valueUi.changed();
  } else if (msg.t === 'quality') {
    qualityUi.changed();
  } else if (msg.t === 'learning') {
    learningReady = msg.ready;
    renderInbox();
    qualityUi.learningChanged();
  } else if (msg.t === 'news') {
    newsUi.changed();
  } else if (msg.t === 'adapt') {
    adaptUi.changed();
  } else if (msg.t === 'hold') {
    holdUi.set(msg.hold);
  } else if (msg.t === 'train') {
    landUi.setTrain(msg.train);
  } else if (msg.t === 'background') {
    backgroundUi.set(msg.background);
  } else if (msg.t === 'usage') {
    usageUi.changed();
  } else if (msg.t === 'advisor') {
    decideUi.changed();
  } else if (msg.t === 'plan') {
    planUi.changed();
    todayUi.changed();
  } else if (msg.t === 'ops') {
    opsUi.changed();
    todayUi.changed();
  } else if (msg.t === 'screen') {
    screenUi.viewers(msg.viewers);
  } else if (msg.t === 'standup') {
    standupUi.set(msg.latest);
    if (msg.latest?.reason === 'scheduled' && msg.latest.items.length) toast('Standup ready: press Standup (or p) to play it', 8000);
  } else if (msg.t === 'rules') {
    rulesState = msg.rules;
  } else if (msg.t === 'repeats') {
    repeatsState = msg.repeats;
  } else if (msg.t === 'skilldrift') {
    skillDriftState = msg.skillDrift;
  } else if (msg.t === 'built') {
    builtReports = msg.reports;
    builtUi.render();
  } else if (msg.t === 'backlog') {
    backlogState = msg.backlog;
  } else if (msg.t === 'goals') {
    goalsUi.set(msg.goals);
  } else if (msg.t === 'big') {
    bigUi.set(msg.big);
  } else if (msg.t === 'projects') {
    projectsState = msg.projects;
    renderProjectOptions();
  }
  invalidate();
}

// A terminal waiting to connect again goes at once when the page is back in view or online.
const termBack = () => term.retry && document.visibilityState === 'visible' && term.retryNow?.();
document.addEventListener('visibilitychange', termBack);
addEventListener('online', termBack);

function connectEvents() {
  openStream(
    { events: true },
    {
      onOpen: () => {
        $('#conn').textContent = $('#conn').title = REMOTE ? 'Connected (remote)' : 'Connected';
        $('#conn').className = 'conn ok';
        reloadIfUpdated();
      },
      onMessage: handleEvent,
      onClose: async () => {
        $('#conn').textContent = $('#conn').title = 'daemon offline, retrying…';
        $('#conn').className = 'conn bad';
        if (REMOTE && !(await sessionOk())) return showLogin();
        setTimeout(connectEvents, 2000);
      },
    },
  );
}

// ------------------------------------------------------------------ phone keys and reply box

const KEYS = {
  esc: '\x1b', tab: '\t', stab: '\x1b[Z', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D',
  enter: '\r', ctrlc: '\x03', 1: '1', 2: '2', 3: '3', 4: '4',
};
$('#keybar').addEventListener('click', (e) => {
  // Copy / Paste: a phone can't select xterm's text or paste into it directly (termclip.js).
  const clip = e.target.closest('[data-clip-act]')?.dataset.clipAct;
  if (clip === 'copy') return openCopy(term.xterm, { esc, toast });
  if (clip === 'paste') return pasteInto(term.xterm, { toast });
  const key = e.target.closest('[data-key]')?.dataset.key;
  if (key) term.send({ t: 'i', d: KEYS[key] });
});
// Keep the on-screen keyboard from popping up when tapping keybar buttons.
$('#keybar').addEventListener('mousedown', (e) => e.preventDefault());

// On a phone the reply box is where you write, as in Claude's app: Return starts a new line and
// Send sends; while you type, the keys and tabs step aside, the box grows, and the panel is the
// part of the screen above the keyboard. What you haven't sent is kept per agent and session, so a
// reply started for one agent never goes to another.
const touchScreen = matchMedia('(pointer: coarse)').matches;
if (touchScreen) $('#compose-text').setAttribute('enterkeyhint', 'enter');
const draftKey = () => (term.agentId ? `agentmgr.draft.${term.agentId}.${term.kind}` : null);
function saveDraft() {
  const k = draftKey();
  try {
    if (k && $('#compose-text').value) localStorage.setItem(k, $('#compose-text').value);
    else if (k) localStorage.removeItem(k);
  } catch {}
}
function loadDraft() {
  let text = '';
  try {
    text = (draftKey() && localStorage.getItem(draftKey())) || '';
  } catch {}
  $('#compose-text').value = text;
  growCompose();
}
function growCompose() {
  const box = $('#compose-text');
  const vv = window.visualViewport;
  // Up to about 40% of what's visible while typing (the keyboard takes the rest), else 140px.
  const max = $('#term-wrap').classList.contains('typing') ? Math.max(120, Math.round((vv?.height ?? innerHeight) * 0.4)) : 140;
  box.style.height = '';
  if (box.value) box.style.height = `${Math.min(box.scrollHeight + 2, max)}px`;
  box.style.maxHeight = `${max}px`;
}
// The phone's keyboard covers the lower part of the screen, and the terminal panel is fixed to the
// whole of it: while it is up, the panel is the part above it, so the box stays in view.
function aboveKeyboard() {
  const wrap = $('#term-wrap');
  const vv = window.visualViewport;
  const up = vv && getComputedStyle(wrap).position === 'fixed' && innerHeight - vv.height > 120;
  wrap.style.height = up ? `${Math.round(vv.height)}px` : '';
  wrap.style.top = up ? `${Math.round(vv.offsetTop)}px` : '';
  wrap.style.bottom = up ? 'auto' : '';
}
window.visualViewport?.addEventListener('resize', () => (aboveKeyboard(), growCompose()));
window.visualViewport?.addEventListener('scroll', aboveKeyboard);
$('#compose-text').addEventListener('focus', () => {
  $('#term-wrap').classList.add('typing');
  aboveKeyboard();
  growCompose();
});
$('#compose-text').addEventListener('blur', () => {
  $('#term-wrap').classList.remove('typing');
  aboveKeyboard();
  growCompose();
});
// A swipe down over the terminal, the keys or the reply box puts the keyboard away (the terminal
// still scrolls with it), as in Messages. Not in the box's own text, which scrolls by itself.
{
  let startY = null;
  $('#term-wrap').addEventListener('touchstart', (e) => (startY = e.touches.length === 1 && e.target !== $('#compose-text') ? e.touches[0].clientY : null), { passive: true });
  $('#term-wrap').addEventListener(
    'touchmove',
    (e) => {
      if (startY === null || e.touches[0].clientY - startY < 40) return;
      startY = null;
      if (document.activeElement === $('#compose-text')) $('#compose-text').blur();
    },
    { passive: true },
  );
}
// Tapping Send keeps the keyboard up (the box keeps focus), so the layout doesn't move under the tap.
$('#compose-send').addEventListener('mousedown', (e) => e.preventDefault());

// The keys under the terminal (Copy, Paste, Esc, arrows…) can be put away for more of the
// session, and back with Keys; the choice is kept on this device.
function showKeys(on) {
  $('#term-wrap').classList.toggle('keys-hidden', !on);
  $('#keys-toggle').setAttribute('aria-pressed', String(on));
}
try {
  showKeys(localStorage.getItem('agentmgr.keys') !== 'hidden');
} catch {}
$('#keys-toggle').addEventListener('mousedown', (e) => e.preventDefault());
// What the agent waits on (a permission, a menu), answered from above the reply box with its own
// words, as in the inbox: the same choices read from its screen. Gone once it moves on.
function renderAnswers(a, kind) {
  const box = $('#term-answers');
  const p = a?.runtime.attention && kind === 'claude' ? a.runtime.prompt : null;
  const choices = p?.choices ?? [];
  const html = choices.length
    ? `<div class="term-q">${p.tool ? toolLine(p.tool) : esc(p.question || a.runtime.attention)}</div>${choices
        .map((c) => `<button type="button" class="${c.key === '1' || c.key === 'trust' ? 'primary' : ''}" data-answer-key="${esc(c.key)}"${c.hint ? ` title="${esc(c.hint)}"` : ''}>${esc(c.label)}</button>`)
        .join('')}${choices.some((c) => c.key === 'esc') ? '' : '<button type="button" data-answer-key="esc" title="Escape">Esc</button>'}`
    : '';
  // Drawn again only when it changed, so a tap isn't lost to a redraw.
  if (box.dataset.html !== html) {
    box.dataset.html = html;
    box.innerHTML = html;
  }
  // One just answered ({ id, html }) stays away until the agent moves on, though an update may
  // still show it.
  if (box.answered && (box.answered.id !== a?.id || box.answered.html !== html)) box.answered = null;
  box.hidden = !html || Boolean(box.answered);
}
$('#term-answers').addEventListener('mousedown', (e) => e.preventDefault());
$('#term-answers').addEventListener('click', (e) => {
  const key = e.target.closest('[data-answer-key]')?.dataset.answerKey;
  const id = term.agentId;
  if (!key || !id) return;
  $('#term-answers').hidden = true;
  $('#term-answers').answered = { id, html: $('#term-answers').dataset.html };
  api('POST', `/agents/${id}/prompt-key`, { key }).catch((err) => {
    $('#term-answers').answered = null;
    toast(`Not sent: ${err.message}`, 6000);
    renderAnswers(agents.get(id), term.kind);
  });
});

// On a phone the terminal's bar is one row: ⋯ shows the tabs, Attach, Fit and Find for a moment.
$('#term-more').addEventListener('click', () => {
  const open = $('#term-wrap').classList.toggle('bar-open');
  $('#term-more').setAttribute('aria-expanded', String(open));
});
$('.term-bar').addEventListener('click', (e) => {
  if (!e.target.closest('.term-tab, #term-attach, #term-fit, #term-find-open') || !$('#term-wrap').classList.contains('bar-open')) return;
  setTimeout(() => {
    $('#term-wrap').classList.remove('bar-open');
    $('#term-more').setAttribute('aria-expanded', 'false');
  });
});

// The next agent waiting for you, without going back to the list: in the order of the list, after
// the one shown. A swipe across the bar (not its tabs) goes to the next or the one before.
function waitingAfter(id) {
  const ids = listedIds();
  const waiting = ids.filter((x) => x !== id && agents.get(x)?.runtime.attention);
  const at = ids.indexOf(id);
  return waiting.find((x) => ids.indexOf(x) > at) ?? waiting[0] ?? null;
}
function syncNextWaiting() {
  const btn = $('#term-next');
  if (!btn) return;
  const n = [...agents.values()].filter((a) => a.id !== term.agentId && a.runtime.attention).length;
  btn.hidden = !term.agentId || !n;
  btn.textContent = `${n} waiting ›`;
}
function showAgent(id) {
  select(id);
  term.open(id);
}
$('#term-next').addEventListener('click', () => {
  const id = waitingAfter(term.agentId);
  if (id) showAgent(id);
});
{
  let start = null;
  $('.term-bar').addEventListener('touchstart', (e) => (start = e.touches.length === 1 && !e.target.closest('.term-tabs') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null), { passive: true });
  $('.term-bar').addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    if (!start || !t || !term.agentId) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    start = null;
    if (Math.abs(dx) < 60 || Math.abs(dy) > 40) return;
    const ids = listedIds();
    const i = ids.indexOf(term.agentId);
    if (ids.length < 2 || i < 0) return;
    showAgent(ids[(i + (dx < 0 ? 1 : -1) + ids.length) % ids.length]);
  });
}

$('#keys-toggle').addEventListener('click', () => {
  const on = $('#term-wrap').classList.contains('keys-hidden');
  showKeys(on);
  try {
    localStorage.setItem('agentmgr.keys', on ? 'shown' : 'hidden');
  } catch {}
});

$('#compose').addEventListener('submit', (e) => {
  e.preventDefault();
  const box = $('#compose-text');
  const text = box.value;
  if (!text.trim()) return;
  if (!term.agentId) return;
  // The daemon types it and presses Enter once the program has taken it in, and again if it is
  // still in the input box (manager.typeIn): sent from here as two keystrokes, the Enter could
  // arrive too early and a long message stayed unsent.
  const id = term.agentId;
  const kind = term.kind;
  box.value = '';
  saveDraft();
  growCompose();
  const unsent = term.reading() ? convoUi.sent(text) : null;
  api('POST', `/agents/${id}/term/send`, { text, kind }).catch((err) => {
    if (term.agentId === id) unsent?.();
    if (term.agentId === id && term.kind === kind) {
      box.value ||= text;
      saveDraft();
      growCompose();
    }
    toast(`Not sent: ${err.message}`, 6000);
  });
});
$('#compose-text').addEventListener('keydown', (e) => {
  // A keyboard attached to a tablet still sends with Cmd or Ctrl+Enter.
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (!touchScreen || e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    $('#compose').requestSubmit();
  }
});
$('#compose-text').addEventListener('input', () => {
  saveDraft();
  growCompose();
});

// ------------------------------------------------------------------ remote access (from this computer)

async function renderRemote() {
  const box = $('#remote-content');
  let st;
  try {
    st = await api('GET', '/remote');
  } catch (err) {
    box.textContent = err.message;
    return;
  }
  const phoneUrls = st.urls.filter((u) => !u.vpn);
  const vpnUrls = st.urls.filter((u) => u.vpn);
  box.innerHTML = `
    <p class="remote-state">
      ${st.enabled && st.running ? `<span class="pill working">on</span> HTTPS on port <b>${st.port}</b>` : '<span class="pill">off</span> Not reachable from other devices.'}
      <button id="remote-toggle" class="${st.enabled ? '' : 'primary'}">${st.enabled ? 'Turn off' : 'Turn on'}</button>
    </p>
    ${st.enabled && st.running
      ? `${phoneUrls.length
          ? phoneUrls
              .map(
                (u) => `<div class="remote-url">
                  <div class="qr">${u.qr}</div>
                  <div>
                    <div><b>Scan with your phone's camera</b> to open and sign in.</div>
                    <code>${esc(u.url)}</code> <span class="hint">(${esc(u.iface)})</span>
                    <div><button class="small" data-copy="${esc(u.loginUrl)}">Copy sign-in link</button></div>
                  </div>
                </div>`,
              )
              .join('')
          : '<p class="error">This computer has no network address a phone can reach. Join Wi-Fi or your phone\'s Personal Hotspot.</p>'}
        ${vpnUrls.length ? `<p class="hint">Over the VPN only (a phone usually can't reach these): ${vpnUrls.map((u) => `<code>${esc(u.url)}</code>`).join(' ')}</p>` : ''}
        <ul class="remote-notes hint">
          <li>The phone must be on the <b>same network</b> as this computer: the same Wi-Fi, or this computer joined to the phone's <b>Personal Hotspot</b>. Office Wi-Fi often blocks device-to-device traffic.</li>
          <li>The first visit warns about the certificate (it's self-signed). Check the fingerprint below, then choose <i>Show Details → visit this website</i> (Safari) or <i>Advanced → Proceed</i> (Chrome).</li>
          <li>If macOS asks whether <b>node</b> may accept incoming connections, choose Allow.</li>
        </ul>
        <p class="hint">Certificate SHA-256: <code class="fp">${esc(st.fingerprint ?? '')}</code></p>
        <h3>Signed-in devices</h3>
        ${st.devices.length
          ? `<table class="devices"><tr><th>Device</th><th>Address</th><th>Last seen</th><th></th></tr>${st.devices
              .map(
                (d) => `<tr><td title="${esc(d.ua)}">${esc(deviceName(d.ua))}</td><td>${esc(d.ip ?? '')}</td><td>${ago(d.lastSeen)}</td>
                  <td><button class="small danger" data-revoke="${esc(d.id)}">Sign out</button></td></tr>`,
              )
              .join('')}</table>`
          : '<p class="hint">None yet.</p>'}
        <p><button id="remote-rotate" class="danger">New access token</button> <span class="hint">Signs out every device; scan the new QR code to sign in again.</span></p>`
      : ''}`;
}

function deviceName(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Device';
  const browser = /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ');
}

$('#remote-btn').onclick = () => {
  $('#remote-dialog').showModal();
  renderRemote();
};
$('#remote-close').onclick = () => $('#remote-dialog').close();
$('#remote-content').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.copy) {
    await navigator.clipboard.writeText(btn.dataset.copy).catch(() => {});
    return toast('Sign-in link copied. It contains the access token; share it only with your own devices.', 4000);
  }
  if (btn.id === 'remote-toggle') {
    const on = btn.textContent === 'Turn on';
    await act(() => api('POST', on ? '/remote/enable' : '/remote/disable'), on ? 'Remote access on' : 'Remote access off');
  } else if (btn.id === 'remote-rotate') {
    if (!confirm('Create a new access token? Every signed-in device is signed out.')) return;
    await act(() => api('POST', '/remote/rotate'), 'New token created; all devices signed out');
  } else if (btn.dataset.revoke) {
    await act(() => api('DELETE', `/remote/devices/${btn.dataset.revoke}`), 'Device signed out');
  }
  renderRemote();
});

// ------------------------------------------------------------------ clean up old agents

const CLEANUP_TEXT = {
  'close-delete': 'Checked every few hours: idle agents are closed, and closed ones deleted, on their own.',
  close: 'Checked every few hours: idle agents are closed on their own. Deleting waits for you.',
  manual: 'Nothing happens on its own. Use the buttons below when you want to clean up.',
  off: 'Nothing happens on its own.',
};

async function loadCleanup() {
  const c = await api('GET', '/cleanup');
  const f = $('#cleanup-form');
  f.strategy.value = c.strategy;
  f.closeAfterDays.value = c.closeAfterDays;
  f.deleteAfterDays.value = c.deleteAfterDays;
  const list = (rows, age) => `<ul>${rows.map((x) => `<li><a href="#${x.id}" data-cleanup-goto="${x.id}">${esc(x.name)}</a><span class="hint">${age(x)}${x.reason ? ` · ${esc(x.reason)}` : ''}</span></li>`).join('')}</ul>`;
  $('#cleanup-plan').innerHTML = `<p class="hint" id="cleanup-what">${CLEANUP_TEXT[c.strategy]}</p>
    ${c.close.length ? `<h4>Due to close (${c.close.length})</h4>${list(c.close, (x) => `idle ${x.idleDays} days`)}` : ''}
    ${c.delete.length ? `<h4>Due to delete (${c.delete.length})</h4>${list(c.delete, (x) => `closed ${x.closedDays} days`)}` : ''}
    ${c.kept.length ? `<h4>Old, but left alone (${c.kept.length})</h4>${list(c.kept, (x) => (x.closedDays != null ? `closed ${x.closedDays} days` : `idle ${x.idleDays} days`))}` : ''}
    ${!c.close.length && !c.delete.length && !c.kept.length ? '<p>Nothing is due.</p>' : ''}
    ${c.lastRun ? `<p class="hint">Last run ${ago(c.lastRun.at)} (${c.lastRun.by === 'schedule' ? 'on its own' : 'by you'}): closed ${c.lastRun.closed.length}, deleted ${c.lastRun.deleted.length}${c.lastRun.failed?.length ? `, ${c.lastRun.failed.length} failed` : ''}.</p>` : ''}`;
  $('#cleanup-run-close').disabled = !c.close.length;
  $('#cleanup-run').disabled = !c.close.length && !c.delete.length;
  $('#cleanup-error').hidden = true;
  return c;
}

$('#cleanup-btn').onclick = async () => {
  $('#cleanup-dialog').showModal();
  await loadCleanup().catch((err) => toast(err.message));
};
$('#cleanup-close').onclick = () => $('#cleanup-dialog').close();
$('#cleanup-form').strategy.addEventListener('change', (e) => {
  if ($('#cleanup-what')) $('#cleanup-what').textContent = `${CLEANUP_TEXT[e.target.value]} (Save to apply.)`;
});
$('#cleanup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api('PUT', '/cleanup', { strategy: f.strategy.value, closeAfterDays: Number(f.closeAfterDays.value), deleteAfterDays: Number(f.deleteAfterDays.value) });
    toast('Clean up settings saved');
    await loadCleanup();
  } catch (err) {
    $('#cleanup-error').textContent = err.message;
    $('#cleanup-error').hidden = false;
  }
});
async function runCleanup(del) {
  const c = await loadCleanup();
  const n = c.close.length + (del ? c.delete.length : 0);
  if (!n) return;
  if (del && c.delete.length && !confirm(`Delete ${c.delete.length} agent${c.delete.length > 1 ? 's' : ''} and their worktrees${c.close.length ? `, and close ${c.close.length}` : ''}?\n\n${c.delete.map((x) => x.name).join('\n')}`)) return;
  const r = await api('POST', '/cleanup/run', { delete: del });
  toast(`Closed ${r.closed.length}, deleted ${r.deleted.length}${r.failed.length ? `; ${r.failed.length} failed: ${r.failed[0].reason}` : ''}`);
  await loadCleanup();
}
$('#cleanup-run-close').onclick = () => runCleanup(false).catch((err) => toast(err.message));
$('#cleanup-run').onclick = () => runCleanup(true).catch((err) => toast(err.message));
$('#cleanup-plan').addEventListener('click', (e) => {
  const go = e.target.closest('[data-cleanup-goto]');
  if (!go) return;
  e.preventDefault();
  $('#cleanup-dialog').close();
  select(go.dataset.cleanupGoto);
});

// ------------------------------------------------------------------ edit an agent

let editing = null;
let enginesCache = null;
// The project picked in the dialog: "" while it is listed under its own repo or folder.
const editProject = (a) => (a.projectMove || a.project ? (a.projectInfo?.shortcut ?? '') : '');

let memoryAgent = null;
async function openMemory(a) {
  memoryAgent = a.id;
  const f = $('#memory-form');
  $('#memory-error').hidden = true;
  try {
    const m = await api('GET', `/agents/${a.id}/memory`);
    $('#memory-repo').textContent = a.projectInfo?.full || a.projectInfo?.name || a.repo || 'this repo';
    showMemory(m);
    $('#memory-dialog').showModal();
  } catch (err) {
    toast(`Error: ${err.message}`, 5000);
  }
}
$('#memory-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('PUT', `/agents/${memoryAgent}/memory`, { text: $('#memory-form').text.value });
    $('#memory-dialog').close();
    toast('Saved; agents get it from their next start');
  } catch (err) {
    $('#memory-error').hidden = false;
    $('#memory-error').textContent = err.message;
  }
});
$('#memory-close').onclick = () => $('#memory-dialog').close();
function showMemory(m) {
  $('#memory-form').text.value = m.text;
  const full = m.bytes / m.max;
  $('#memory-meta').textContent = `${m.entries} learning${m.entries === 1 ? '' : 's'} · ${(m.bytes / 1000).toFixed(1)} of ${m.max / 1000} KB${full >= 0.9 ? ' (nearly full: Tidy, or older ones move to the archive by themselves)' : ''}${m.archived ? ` · ${m.archived} older in the archive (${m.archiveFile.split('/').pop()})` : ''}${m.tidying ? ' · tidying now…' : ''}`;
}
// Tidy: an AI pass that merges duplicates and drops what is out of date; what it removes is archived.
$('#memory-tidy').onclick = async () => {
  const b = $('#memory-tidy');
  const typed = $('#memory-form').text.value;
  b.disabled = true;
  b.textContent = 'Tidying…';
  $('#memory-error').hidden = true;
  try {
    const cur = await api('GET', `/agents/${memoryAgent}/memory`);
    if (typed !== cur.text && !confirm('Tidy what is saved? What you typed here and have not saved yet is left out.')) return;
    const r = await api('POST', `/agents/${memoryAgent}/memory/tidy`);
    showMemory(r);
    toast(r.removed ? `Tidied: ${r.before} learnings → ${r.after}; what was dropped is kept in the archive` : 'Nothing to tidy', 6000);
  } catch (err) {
    $('#memory-error').hidden = false;
    $('#memory-error').textContent = err.message;
  } finally {
    b.disabled = false;
    b.textContent = 'Tidy';
  }
};

async function openEdit(a, focus) {
  editing = a;
  const f = $('#edit-form');
  f.name.value = a.name;
  f.intent.value = a.intent ?? '';
  f.tell.checked = false;
  f.priority.value = String(a.priority ?? 2);
  f.model.value = a.model ?? '';
  if ((a.engine ?? 'claude') === 'claude') f.model.setAttribute('list', 'claude-models-list');
  else f.model.removeAttribute('list');
  f.budgetUsd.value = a.budgetUsd ?? '';
  $('#edit-project-row').hidden = noRepo(a);
  $('#edit-tell-row').hidden = !a.intent;
  // Its own repo or folder, every known project, or a new name.
  f.project.innerHTML = [
    '<option value="">Its own repo or folder</option>',
    ...projectsState.map((p) => `<option value="${esc(p.shortcut)}">${esc(p.name)} (@${esc(p.shortcut)})</option>`),
    '<option value="__new">New project name…</option>',
  ].join('');
  f.project.value = editProject(a);
  $('#edit-newproject-row').hidden = true;
  f.newProject.value = '';
  enginesCache ??= await api('GET', '/engines').catch(() => []);
  const modes = enginesCache.find((e) => e.id === (a.engine ?? 'claude'))?.permissionModes ?? [];
  f.permissionMode.innerHTML = ['<option value="">As configured</option>', ...modes.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`)].join('');
  f.permissionMode.value = a.permissionMode ?? '';
  $('#edit-error').hidden = true;
  $('#edit-dialog').showModal();
  (focus === 'project' ? f.project : f.name).focus();
}

$('#edit-form').project.addEventListener('change', (e) => {
  $('#edit-newproject-row').hidden = e.target.value !== '__new';
  if (e.target.value === '__new') $('#edit-form').newProject.focus();
});
$('#edit-close').onclick = () => $('#edit-dialog').close();
$('#edit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const a = editing;
  const f = e.target;
  const patch = {};
  if (f.name.value.trim() !== a.name) patch.name = f.name.value.trim();
  if (f.intent.value.trim() !== (a.intent ?? '')) patch.intent = f.intent.value.trim();
  if (Number(f.priority.value) !== (a.priority ?? 2)) patch.priority = Number(f.priority.value);
  if ((f.permissionMode.value || null) !== (a.permissionMode ?? null)) patch.permissionMode = f.permissionMode.value || null;
  if ((f.model.value.trim() || null) !== (a.model ?? null)) patch.model = f.model.value.trim() || null;
  if ((f.budgetUsd.value === '' ? null : Number(f.budgetUsd.value)) !== (a.budgetUsd ?? null)) patch.budgetUsd = f.budgetUsd.value === '' ? null : Number(f.budgetUsd.value);
  if (!noRepo(a)) {
    const target = f.project.value === '__new' ? f.newProject.value.trim() : f.project.value;
    const was = editProject(a);
    if (f.project.value === '__new' && !target) {
      $('#edit-error').textContent = 'Give the new project a name';
      $('#edit-error').hidden = false;
      return;
    }
    if (target !== was) patch.project = target;
  }
  try {
    if (Object.keys(patch).length) upsert(await api('PATCH', `/agents/${a.id}`, patch));
    if (patch.intent && f.tell.checked) await api('POST', `/agents/${a.id}/tell`, { text: `The request changed. It is now:\n${patch.intent}` });
    $('#edit-dialog').close();
    const relaunch = 'permissionMode' in patch || 'model' in patch;
    toast(!Object.keys(patch).length ? 'Nothing changed' : `Saved${patch.project !== undefined ? '; moved' : ''}${relaunch ? '. Permission mode and model apply from its next launch' : ''}`);
  } catch (err) {
    $('#edit-error').textContent = err.message;
    $('#edit-error').hidden = false;
  }
});

// ------------------------------------------------------------------ assistant

const ASSISTANT_SOURCES = ['jira', 'comments', 'reviews', 'ci', 'slack', 'linear', 'actions'];
let assistantState = null;

function renderAssistantDot() {
  const a = assistantState;
  const dot = $('#assistant-dot');
  dot.hidden = !a?.agentId;
  if (a) {
    dot.className = `assistant-dot ${a.on ? (a.busy ? 'busy' : 'on') : 'off'}`;
    dot.title = a.on ? (a.busy ? 'Checking now' : 'On') : 'Paused';
  }
}

async function loadAssistant({ fill = true } = {}) {
  const a = await api('GET', '/assistant');
  assistantState = a;
  renderAssistantDot();
  const f = $('#assistant-form');
  if (fill) {
    for (const k of ASSISTANT_SOURCES) f[`src_${k}`].checked = a.sources.includes(k);
    f.everyMin.value = a.everyMin;
    f.maxPerDay.value = a.maxPerDay;
    f.maxRunning.value = a.maxRunning;
    f.notes.value = a.notes ?? '';
    f.pickIssues.checked = Boolean(a.pickIssues);
  }
  const state = !a.agentId ? 'Not set up yet. Start it to create its session.' : a.on ? (a.busy ? 'On: checking now.' : 'On.') : 'Paused: not checking.';
  $('#assistant-status').innerHTML = `<p><b>${esc(state)}</b>
    ${a.lastCheckAt ? ` Last check ${ago(a.lastCheckAt)}.` : ''}${a.nextAt && a.on ? ` Next ${new Date(a.nextAt) <= new Date() ? 'when it is free' : `at ${new Date(a.nextAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}.` : ''}
    ${a.agentId ? ` Started ${a.startedToday} agent${a.startedToday === 1 ? '' : 's'} today, ${a.startedTotal} in all.` : ''}</p>
    ${a.started.length ? `<ul class="assistant-started">${a.started.slice(0, 8).map((x) => `<li><a href="#${x.id}" data-assistant-goto="${x.id}">${esc(x.name)}</a> <span class="hint">${ago(x.createdAt)} · ${esc(x.intent.slice(0, 90))}</span></li>`).join('')}</ul>` : ''}`;
  $('#assistant-activity').innerHTML = a.activity ? `<h4>Activity</h4><div class="md">${md(a.activity.split(/\n(?=## )/).reverse().slice(0, 10).join('\n').replace(/([^\n])\n(?=[^\n#\-*])/g, '$1  \n'))}</div>` : a.agentId ? '<p class="hint">No activity yet. Its first check writes here.</p>' : '';
  $('#assistant-start').hidden = Boolean(a.on);
  $('#assistant-start').textContent = a.agentId ? 'Turn on' : 'Start';
  $('#assistant-pause').hidden = !a.on;
  $('#assistant-check').hidden = !a.on;
  $('#assistant-open').hidden = !a.agentId;
  $('#assistant-error').hidden = true;
  return a;
}

const assistantPatch = (f) => ({
  sources: ASSISTANT_SOURCES.filter((k) => f[`src_${k}`].checked),
  everyMin: Number(f.everyMin.value),
  maxPerDay: Number(f.maxPerDay.value),
  maxRunning: Number(f.maxRunning.value),
  notes: f.notes.value,
  pickIssues: f.pickIssues.checked,
});
const assistantError = (err) => {
  $('#assistant-error').textContent = err.message;
  $('#assistant-error').hidden = false;
};
$('#assistant-btn').onclick = async () => {
  $('#assistant-dialog').showModal();
  await loadAssistant().catch(assistantError);
};
$('#assistant-close').onclick = () => $('#assistant-dialog').close();
$('#assistant-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('PUT', '/assistant', assistantPatch(e.target));
    toast(assistantState?.running ? 'Saved. A running assistant uses the new watch list and notes after Pause and Turn on.' : 'Assistant settings saved');
    await loadAssistant();
  } catch (err) {
    assistantError(err);
  }
});
$('#assistant-start').onclick = async () => {
  try {
    if (!assistantState?.agentId) await api('PUT', '/assistant', assistantPatch($('#assistant-form')));
    await api('POST', '/assistant/start');
    toast('Assistant on: its first check starts in a moment');
    await loadAssistant({ fill: false });
  } catch (err) {
    assistantError(err);
  }
};
$('#assistant-pause').onclick = async () => {
  try {
    await api('POST', '/assistant/pause');
    await loadAssistant({ fill: false });
  } catch (err) {
    assistantError(err);
  }
};
$('#assistant-check').onclick = async () => {
  try {
    await api('POST', '/assistant/check');
    toast('Asked the assistant to check now');
    await loadAssistant({ fill: false });
  } catch (err) {
    assistantError(err);
  }
};
$('#assistant-open').onclick = () => {
  $('#assistant-dialog').close();
  if (assistantState?.agentId) select(assistantState.agentId);
};
$('#assistant-dialog').addEventListener('click', (e) => {
  const go = e.target.closest('[data-assistant-goto]');
  if (!go) return;
  e.preventDefault();
  $('#assistant-dialog').close();
  select(go.dataset.assistantGoto);
});
loadAssistant({ fill: false }).catch(() => {});
setInterval(() => loadAssistant({ fill: false }).catch(() => {}), 60_000);

// ------------------------------------------------------------------ Alerts: Slack and the phone (from this computer)

async function loadAlerts() {
  const n = await api('GET', '/notify');
  const f = $('#alerts-form');
  f.webhookUrl.value = '';
  f.botToken.value = '';
  f.channel.value = n.slack.channel ?? '';
  f.webhookUrl.placeholder = n.slack.webhookUrl ?? 'https://hooks.slack.com/services/…';
  f.botToken.placeholder = n.slack.botToken ?? 'xoxb-…';
  f.phoneTopic.value = n.phone.topic ?? '';
  f.phoneServer.value = n.phone.server === 'https://ntfy.sh' ? '' : n.phone.server;
  for (const k of Object.keys(n.events)) if (f[`ev_${k}`]) f[`ev_${k}`].checked = n.events[k];
  f.needsInputDelaySec.value = n.needsInputDelaySec;
  f.waitingDelaySec.value = n.waitingDelaySec;
  f.skipWhenWatching.checked = n.skipWhenWatching;
  f.includeIntent.checked = n.includeIntent;
  f.enabled.checked = n.enabled;
  const to = [n.slackConfigured ? `Slack (${n.slack.channel ? `bot token → ${n.slack.channel}` : `webhook ${n.slack.webhookUrl}`}; leave its fields empty to keep it)` : null, n.devices ? `${n.devices} device${n.devices === 1 ? '' : 's'}` : null, n.phone.topic ? 'the phone through ntfy' : null].filter(Boolean);
  $('#alerts-devices').textContent = n.devices ? `${n.devices} device${n.devices === 1 ? ' has' : 's have'} them now.` : '';
  $('#alerts-current').textContent = to.length ? `Alerts go to ${to.join(' and ')}.` : 'Not configured yet.';
  $('#alerts-recent').innerHTML = n.recent.length
    ? `Recent: ${n.recent.slice(0, 5).map((r) => `${esc(r.kind)} · ${esc(r.agent)} · ${r.error ? `<span class="error">${esc(r.error)}</span>` : TRIAGED[r.urgency] ?? 'sent'} · ${ago(r.at)}`).join('<br>')}`
    : '';
  $('#alerts-recent').innerHTML += n.judge
    ? `<p>🤖 The AI judge decides which stuck, overlap, idle, blocked and review alerts go out now, wait for the digest (every ${n.judge.digestMin} min${n.judge.pending ? `; ${n.judge.pending} waiting` : ''}) or are dropped. Prompts, questions and errors always go out at once.</p>`
    : '';
  $('#alerts-error').hidden = true;
}

const slackbotUi = initSlackbot({ api, esc, toast, box: $('#slackbot-box') });
$('#alerts-btn').onclick = async () => {
  $('#alerts-dialog').showModal();
  slackbotUi.load();
  await loadAlerts().catch((err) => toast(err.message));
};
$('#alerts-close').onclick = () => $('#alerts-dialog').close();
$('#alerts-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {
    events: Object.fromEntries([...f.querySelectorAll('input[name^="ev_"]')].map((el) => [el.name.slice(3), el.checked])),
    needsInputDelaySec: Number(f.needsInputDelaySec.value),
    waitingDelaySec: Number(f.waitingDelaySec.value),
    skipWhenWatching: f.skipWhenWatching.checked,
    includeIntent: f.includeIntent.checked,
    enabled: f.enabled.checked,
    channel: f.channel.value.trim() || undefined,
    phone: { topic: f.phoneTopic.value.trim() || null, server: f.phoneServer.value.trim() },
  };
  if (f.webhookUrl.value.trim()) body.webhookUrl = f.webhookUrl.value.trim();
  if (f.botToken.value.trim()) body.botToken = f.botToken.value.trim();
  try {
    await api('POST', '/notify', body);
    toast('Alert settings saved');
    await loadAlerts();
  } catch (err) {
    $('#alerts-error').textContent = err.message;
    $('#alerts-error').hidden = false;
  }
});
$('#alerts-phone-new').onclick = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  $('#alerts-form').phoneTopic.value = `agentmgr-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
};
$('#alerts-test').onclick = async () => {
  try {
    await api('POST', '/notify/test');
    toast('Test message sent');
  } catch (err) {
    $('#alerts-error').textContent = err.message;
    $('#alerts-error').hidden = false;
  }
};

// ------------------------------------------------------------------ remote sign-in

async function sessionOk() {
  try {
    return (await (await fetch('/api/session', { credentials: 'same-origin' })).json()).authenticated;
  } catch {
    return true; // offline, not signed out: keep retrying
  }
}

async function login(token, kind = 'token') {
  const res = await post('/api/login', { [kind]: token });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
}

function showLogin(message) {
  const dlg = $('#login-dialog');
  $('#login-error').hidden = !message;
  $('#login-error').textContent = message ?? '';
  if (!dlg.open) dlg.showModal();
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = new FormData(e.target).get('token').trim().replace(/^.*#login=/, '');
  try {
    await login(token);
    $('#login-dialog').close();
    connectEvents();
  } catch (err) {
    showLogin(err.message);
  }
});

// Engines this machine can run; the New agent form offers a choice once there's more than Claude.
/** What an agent is about: the issue's summary when its request starts with an issue link, else the request. */
const describe = (a) => a.synopsis?.text || a.intent;
const describeTitle = (a) => (a.synopsis?.text ? `${a.synopsis.source === 'jira' ? `${a.synopsis.key} in Jira` : `${a.synopsis.key} (summary not fetched; your words after the link)`}. Request: ${a.intent}` : a.intent);

const ENGINE_LABEL = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', muse: 'Muse Code' };
// Containers: offered when Docker runs here; Claude Code and Codex only.
let isolationInfo = null;
const containerChoice = (form) => (isolationInfo?.available && !$('#container-field').hidden ? { isolation: form.container.checked ? 'container' : '' } : {});
function syncContainerField() {
  const form = $('#new-form');
  const engine = form.engine?.value || 'claude';
  const ok = isolationInfo?.available && isolationInfo.engines.includes(engine);
  $('#container-field').hidden = !isolationInfo?.available;
  form.container.disabled = !ok || !isolationInfo.imageBuilt;
  if (!ok) form.container.checked = false;
  $('#container-hint').textContent = !ok ? '(Claude Code and Codex only)' : !isolationInfo.imageBuilt ? '(build the image first: ☰ → Settings → Containers)' : !isolationInfo.hasClaudeToken && engine === 'claude' ? '(add the Claude token in ☰ → Settings → Containers)' : '(Docker: it sees only its own folder)';
}
async function loadIsolation() {
  try {
    isolationInfo = await api('GET', '/isolation');
  } catch {
    isolationInfo = null;
  }
  const form = $('#new-form');
  form.container.checked = isolationInfo?.default === 'container';
  syncContainerField();
}
$('#new-form').engine?.addEventListener('change', syncContainerField);

/** The Claude models offered under the Model boxes (Opus 5.6, Sonnet 5.6 and so on, with prices); typing any other name still works. */
async function loadRattle(v) {
  v ??= await api('GET', '/rattle').catch(() => null);
  const o = document.querySelector('#new-form [data-rattle]');
  o.hidden = o.disabled = !v?.on;
  if (!v?.on && o.selected) $('#new-form').language.value = '';
}
document.addEventListener('rattle', (e) => loadRattle(e.detail));
async function loadClaudeModels() {
  const v = await api('GET', '/claude-models').catch(() => null);
  $('#claude-models-list').replaceChildren(...(v?.models ?? []).map((m) => Object.assign(document.createElement('option'), { value: m.id, label: m.label })));
}

async function loadEngines() {
  try {
    const all = await api('GET', '/engines');
    // Engine names for tags and tabs, ACP agents included.
    for (const e of all) ENGINE_LABEL[e.id] ??= e.label;
    const list = all.filter((e) => e.installed && e.id !== 'claude');
    // Something to know before choosing an engine (Muse Code in contributor mode, say).
    const notices = Object.fromEntries(list.filter((e) => e.notice).map((e) => [e.id, e.notice]));
    for (const [field, notice] of [['#engine-field', '#engine-notice'], ['#ask-engine-field', '#ask-engine-notice']]) {
      const sel = document.querySelector(`${field} select`);
      for (const e of list) sel.append(Object.assign(document.createElement('option'), { value: e.id, textContent: e.label }));
      $(field).hidden = !list.length;
      const show = () => {
        $(notice).textContent = notices[sel.value] ?? '';
        $(notice).hidden = !notices[sel.value];
      };
      sel.addEventListener('change', show);
      show();
      sel.addEventListener('change', () => syncLocalModel(sel.form));
    }
  } catch {}
}

/**
 * A local engine (Codex, OpenCode or Claude Code as the harness) takes a model served on this computer ("ollama/qwen3-coder:30b"): the
 * form's model field then offers the ones found, and starts on the default or the first.
 */
async function syncLocalModel(form) {
  const input = form.model;
  if (!input) return;
  const local = form.engine.value.startsWith('local-');
  const field = form.id === 'ask-form' ? $('#ask-model-field') : null;
  if (field) field.hidden = !local;
  if (!local) {
    if (input.dataset.placeholder !== undefined) input.placeholder = input.dataset.placeholder;
    // Claude Code takes the Claude models; another engine has its own names.
    if (form.engine.value) input.removeAttribute('list');
    else input.setAttribute('list', 'claude-models-list');
    if (input.dataset.local === input.value) input.value = '';
    return;
  }
  input.dataset.placeholder ??= input.placeholder;
  input.setAttribute('list', 'local-models-list');
  input.placeholder = '<server>/<model>';
  const v = await api('GET', '/local-models').catch(() => null);
  const models = (v?.servers ?? []).flatMap((s) => s.models.filter((m) => m.usable).map((m) => ({ ...m, server: s.label })));
  $('#local-models-list').replaceChildren(...models.map((m) => Object.assign(document.createElement('option'), { value: m.id, label: [m.server, m.sizeBytes ? `${(m.sizeBytes / 1024 ** 3).toFixed(1)} GB` : '', m.params, ...m.notes].filter(Boolean).join(' · ') })));
  if (!form.engine.value.startsWith('local-')) return;
  if (!input.value.includes('/')) input.value = input.dataset.local = (v?.default && models.some((m) => m.id === v.default) ? v.default : models[0]?.id) ?? '';
}

async function boot() {
  if (REMOTE) {
    document.body.classList.add('remote');
    if (loginHash) {
      history.replaceState(null, '', location.pathname); // drop the token from the address bar
      try {
        await login(loginHash);
      } catch (err) {
        return showLogin(err.message);
      }
    }
    if (ticketHash) {
      history.replaceState(null, '', location.pathname + (goHash ? `#${goHash}` : '')); // the ticket is single-use anyway
      if (!(await sessionOk())) {
        try {
          await login(ticketHash, 'ticket');
        } catch (err) {
          return showLogin(err.message);
        }
      }
    }
    if (!(await sessionOk())) return showLogin();
  }
  connectEvents();
  loadEngines();
  loadClaudeModels();
  loadRattle();
}

groupsUi = initGroups({
  $,
  esc,
  agents,
  Terminal,
  FitAddon,
  openStream,
  api,
  upsert: (a) => upsert(a),
  toast: (m, ms) => toast(m, ms),
  statusOf: (a) => statusOf(a),
  pillText: (st) => pillText(st),
  engineLabel: (e) => ENGINE_LABEL[e] ?? 'Claude',
  dragged: () => dragging,
  openInMain: (id, kind = 'claude') => {
    showTab('agents');
    select(id);
    if (kind !== 'claude' || agents.get(id)?.runtime.running) term.open(id, kind);
  },
  refitMain: () => term.refit(),
  mainActive: () => term.xterm && term.lead(),
  focusMain: () => (term.agentId && !$('#term-wrap').hidden ? term.xterm.focus() : $('#detail').focus?.()),
});
$('#group-split').onclick = () => groupsUi.split('row');
const topNav = initTopNav({ $ });
// The columns (views, agent list, page) hidden or shown by their buttons by the logo (columns.js).
columns = initColumns({
  $,
  onChange: (k) => {
    if (k === 'nav') {
      topNav.fit();
      dock.closeAll();
    }
  },
});
// Map takes the same pane in the three columns; a view or an agent picked there closes it.
const closeMap = () => mapUi.isOpen() && mapUi.show(false);
dock = initDock({ $, onDock: () => (columns.showPage(), closeMap()), onCloseAll: () => dock.columns() && closeMap() });

boot();
setInterval(renderDetail, 30_000); // keep "x ago" labels fresh
setInterval(renderList, 60_000); // and the pulse strips moving with the clock
