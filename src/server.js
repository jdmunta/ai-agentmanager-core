import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import express from 'express';
import { WebSocketServer } from 'ws';
import { ensureHome, expandHome, HOST, loadConfig, paths, PORT, saveConfig } from './config.js';
import { changeL2 } from './l2design.js';
import { changeRattle } from './rattle.js';
import { AgentManager, MACHINE, NO_REPO, projectOf, repoCacheDir, shellNumber } from './manager.js';
import { Backlog } from './backlog.js';
import { Races } from './races.js';
import { Review } from './review.js';
import { Teams } from './teams.js';
import { Assistant, FEATURES, featuresOf } from './assistant.js';
import { Cleanup } from './cleanup.js';
import { Landing } from './landing.js';
import { Train } from './train.js';
import { held, holdEvents, holdView, initHold, setHold } from './hold.js';
import { PreReview } from './prereview.js';
import { Screen } from './screen.js';
import { Awake } from './awake.js';
import { Files } from './files.js';
import { Announcer } from './announce.js';
import { Autonomy, LEVELS as AUTONOMY_LEVELS, parseLevel } from './autonomy.js';
import { Autopilot } from './autopilot.js';
import { Goals, goalMarkdown } from './goals.js';
import { BigTasks, bigMarkdown, placesOf } from './bigtasks.js';
import { Budgets } from './budgets.js';
import { stats } from './stats.js';
import { Playbooks } from './playbooks.js';
import { Repeats } from './repeats.js';
import { Updates } from './update.js';
import { EngineUpdates } from './engineupdate.js';
import { historyView, record as recordHistory, recordStart } from './history.js';
import { identity } from './identity.js';
import { WorkLog, summaryMarkdown } from './worklog.js';
import { YourTime, termReply } from './yourtime.js';
import { todayAside, todayItems, todaySpeech } from './today.js';
import { Studio } from './studio.js';
import { Memory, learnCommand } from './memory.js';
import { doctor } from './doctor.js';
import { health, healthView, trimLog } from './health.js';
import { Triggers, tokenMatches } from './triggers.js';
import { installed, listEngines, localEngineId, registerAcpEngines, registerEngine } from './engines/index.js';
import { LOCAL_ENGINES } from './engines/local.js';
import { OrgRules, repoKey } from './orgrules.js';
import { Plugins, pluginSpecs } from './plugins.js';
import { HubLink, linkUrls } from './hublink.js';
import { Notifier, isWorkflowUrl, loadNotify, newTopic, publicNotify, saveNotify, sendAlert, sendSlack, announceSlack, useComputerName, useDevices } from './notify.js';
import { Computer } from './computer.js';
import { WebPush } from './webpush.js';
import { Previews, parseUrl } from './preview.js';
import { LiveBrowser } from './livebrowser.js';
import * as remote from './remote.js';
import * as service from './service.js';
import { assignedIssues, jiraProblem, jiraView, prdFromLink, saveJira, searchIssues } from './jira.js';
import { ProposedIssues, issuesMarkdown } from './issues.js';
import { MyActions } from './actions.js';
import { designsMarkdown } from './designs.js';
import { Reviews, requestedReviews, reviewDraft, reviewMarkdown } from './reviews.js';
import { CONTAINER_ENGINES, buildImage, claudeToken, dockerStatus, dockerStatusCached, isBuilding, saveSecrets } from './container.js';
import { AgentkitReports } from './agentkit-reports.js';
import { Builder } from './builder.js';
import { Standup } from './standup.js';
import { Value, valueSlack } from './value.js';
import { Quality } from './quality.js';
import { recordMarkdown } from './record.js';
import { Weekly } from './weekly.js';
import { SelfReview } from './selfreview.js';
import { Productivity } from './productivity.js';
import { Search } from './search.js';
import { queueMarkdown, readQueue } from './readfirst.js';
import { blameMarkdown } from './blame.js';
import { checklistMarkdown } from '../public/checklist.js';
import { Echo } from './echo.js';
import { calibration, calibrationLines, calibrationMarkdown, cleanGuess } from './calibration.js';
import { NightWatch, nightMarkdown, nightSettings } from './nightwatch.js';
import { Outcomes } from './outcome.js';
import { TEST_FILE, chainMarkdown, chainOf } from './traceability.js';
import { glance, glanceLine, glanceMarkdown } from '../public/glance.js';
import { traceMarkdown, traceOf } from './trace.js';
import { conversation } from './conversation.js';
import { timelineMarkdown, timelineOf } from './timeline.js';
import { PRIVATE_MESSAGE, keptPrivate, mustBeShareable } from './private.js';
import { Standards } from './standards.js';
import { Learning } from './learning.js';
import { SignedRecords } from './signedrecord.js';
import { Practice } from './practice.js';
import { checkRunner, sandboxStatus, patchSandbox } from './sandbox.js';
import { Proof, proofMarkdown } from './proof.js';
import { Looks } from './look.js';
import { forProject, Snippets } from './snippets.js';
import { cleanLenses, LENS_KEYS, LENSES } from './lenses.js';
import { Vault } from './vault.js';
import { Shares } from './share.js';
import { PageNotes } from './pagenotes.js';
import { Stacks } from './stack.js';
import { servePage, workSnapshot } from './workshare.js';
import { Slackbot } from './slackbot.js';
import { Cloud } from './cloud.js';
import { SystemDesigns } from './systemdesign.js';
import { Focus } from './focus.js';
import { driftIn, driftLine, partOf } from './drift.js';
import { Mutate, breaksMarkdown } from './mutate.js';
import { News } from './news.js';
import { Adapt } from './adapt.js';
import { System } from './system.js';
import { Advisor } from './advisor.js';
import { Releases } from './releases.js';
import { Ops } from './ops.js';
import { Runbooks } from './runbooks.js';
import { reaStatus } from './rea.js';
import { EngineUsage, codexWindows } from './usage.js';
import { leanSettings, leanStats, leanSweep } from './lean.js';
import { laneOf, laneSettings, listeners, previewPorts, processes } from './lanes.js';
import { LocalModels } from './localmodels.js';
import { Skills } from './skills.js';
import { SkillDrafts } from './skillmedia.js';
import { applyGateway, gatewaySettings, gatewayView } from './gateway.js';
import { OutHooks } from './outhooks.js';
import { Capture, looksLikeText } from './capture.js';
import { Stalls, cpuProfile } from './stalls.js';
import { SideChat } from './sidechat.js';
import { aikidoServerFor, scanAgent } from './aikido.js';
import { scanModels } from './modelscan.js';
import { PriceBook, modelsReport, claudeModelChoices } from './modeladvice.js';
import { BugBoard } from './bugboard.js';
import { TOOLS as MCP_TOOLS, answer as mcpAnswer, apiCaller, mcpHandler } from './mcpserver.js';
const TOOL_NAMES = MCP_TOOLS.map((t) => t.name);
import { Milestones } from './milestones.js';
import { Decisions } from './decisions.js';
import { Debt } from './debt.js';
import { Feedback } from './feedback.js';
import { Trend } from './trend.js';
import { Calendar } from './calendar.js';
import { loadQuestions } from './inbox.js';
import { designPath, parseJsonReply, readSpecDoc } from './brief.js';
import { Store } from './store.js';
import { about, latestRelease } from './about.js';
import { Support } from './support.js';
import { ghBin, leadingJiraKey } from './tracker.js';
import { BugHunts, failingTests } from './bughunt.js';
import { PrdReviews, textOf } from './prdreview.js';
import { DocReviews } from './docreview.js';
import { DocShares, DOC_CSP } from './docshare.js';
import { Readiness } from './readiness.js';
import { failureLine, installLogRedaction } from './redact.js';
import { driveFileId } from './drive.js';
import { documentText } from './doctext.js';
import { ModuleBenchmarks } from './benchmarks.js';
import { Evals, readTail, stateHash } from './eval.js';
import { engineOf } from './engines/index.js';
import { Mcp } from './mcp.js';
import * as git from './git.js';
import { hubApi, joinedHub } from './hubclient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const CLIENT_HEADER = 'x-agentmgr';

/**
 * The API drives real terminals, so callers are restricted.
 *
 * Local listener (127.0.0.1): Host must be loopback (blocks DNS rebinding), a
 * browser Origin must be this server (blocks cross-site WebSockets), and writes
 * need a custom header (browsers cannot send one cross-origin without a CORS
 * preflight we never grant).
 *
 * Remote listener (opt-in HTTPS on the LAN): the same, with this machine's own
 * addresses as the only valid Host, and a signed-in device session on every API
 * call except login. Managing remote access and shutting down stay local-only.
 */
function isLocalHost(host, port) {
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host);
}
function isAllowedOrigin(origin, port) {
  return !origin || [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`].includes(origin);
}

const PUBLIC_REMOTE_API = new Set(['POST /api/login', 'GET /api/session']);
// Updates are not here: a signed-in device (a phone) can install the newest release too. It only
// ever installs an official release from where this copy came from (git tag or npm) and restarts.
const LOCAL_ONLY_API = /^\/api\/(remote(\/|$)|notify(\/|$)|hub(\/|$)|triggers(\/|$)|service$|jira(\/check)?$|isolation\/|screen\/settings$|announce\/slack$|editors$|agentkit\/connect$|agents\/[\w-]+\/open-in$|local-models\/settings$|shutdown$)/;
const HOOK_PATH = '/api/hooks/agents';
// AI Agent Manager as an MCP server over HTTP (mcpserver.js): a bearer token instead of a sign-in.
const MCP_PATH = '/mcp';
// Capture from anywhere (capture.js): an iPhone Shortcut posts here with a capture token.
const CAPTURE_PATHS = new Set(['/api/capture', '/api/capture/file']);
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const REPORT_PATH = '/api/agentkit/report';
const NO_REPO_KINDS = new Set(['general', 'assistant']);

export async function startServer({ port = PORT, host = HOST, evalTimer = true } = {}) {
  // Secrets kept out of the log: everything the daemon prints is redacted (redact.js).
  installLogRedaction();
  ensureHome();
  const config = loadConfig();
  const store = new Store(paths.state);
  initHold(store);
  const plugins = await new Plugins({ log: (m) => console.log(`[agentmgr] ${m}`) }).load(pluginSpecs(config), { config, base: paths.home });
  for (const { def } of plugins.engines) registerEngine(def);
  // ACP agents (Gemini CLI, OpenCode, Goose, … and config's "acp") become engines.
  registerAcpEngines(config);
  // Policies from the hub this machine joined, kept for when the hub can't be reached (orgrules.js).
  const orgRules = new OrgRules({ file: path.join(paths.home, 'org-rules.json'), log: (m) => console.log(`[agentmgr] ${m}`) });
  const manager = new AgentManager({ store, config, plugins, orgRules });
  manager.setMaxListeners(40); // each feature below listens for changes
  // A company's model gateway (gateway.js): in this process's environment before anything is started,
  // so agents, the app's own model calls and terminals all go through it. Keys come from the vault.
  const vaultSecret = (name) => {
    try {
      return manager.vault?.store.get(name) ?? null;
    } catch {
      return null;
    }
  };
  const useGateway = () => {
    const r = applyGateway(gatewaySettings(config.modelGateway), vaultSecret);
    if (r.vars.length) console.log(`[agentmgr] model gateway: ${r.vars.join(', ')}${r.missing.length ? `; not in the vault: ${r.missing.join(', ')}` : ''}`);
    return r;
  };
  try {
    useGateway();
  } catch (e) {
    console.log(`[agentmgr] model gateway not used: ${e.message}`);
  }
  // Outgoing webhooks (outhooks.js): every event plugins hear, posted to the addresses that want it.
  const outHooks = new OutHooks({ config, secret: vaultSecret, save: () => saveConfig({ webhooks: config.webhooks }), log: (m) => console.log(`[agentmgr] ${m}`) });
  plugins.listeners.push({ name: 'webhooks', fn: outHooks.listener() });
  const localModels = new LocalModels({ config, save: saveConfig });
  localModels.view().catch(() => {});
  const backlog = new Backlog({ manager, store, config });
  const proposed = new ProposedIssues({ store, manager });
  const myActions = new MyActions({ store, manager });
  const reviews = new Reviews({ manager, store, log: (m) => console.log(`[agentmgr] ${m}`) });
  // Bug hunts: the judge checks each finding when it's on (else only failing tests are kept).
  // Fixing automatically: the change, the tests, a commit and a draft pull request, or an issue.
  const huntGit = {
    diff: async (id) => {
      const a = manager.mustGet(id);
      const base = await review.base(a);
      return base ? git.fullDiff(a.workdir, base.sha) : '';
    },
    commit: (id, message) => review.commit(id, { message }),
    pr: (id, opts) => review.pr(id, opts),
    test: (id, command) => runCommand(manager.mustGet(id), command),
    fileIssue: async (project, { title, body }) => {
      const p = manager.resolveProject(project);
      const slug = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(p?.repo ?? '')?.[1];
      if (!slug && !p?.dir) throw new Error('The project has no GitHub repository to file in');
      const out = await git.run(ghBin(), ['issue', 'create', ...(slug ? ['-R', slug] : []), '--title', title, '--body', body, '--label', 'bug'], { cwd: p?.dir ?? undefined, timeout: 60_000 }).catch((e) =>
        // A repository without a "bug" label: file it without one.
        /label/i.test(e.message) ? git.run(ghBin(), ['issue', 'create', ...(slug ? ['-R', slug] : []), '--title', title, '--body', body], { cwd: p?.dir ?? undefined, timeout: 60_000 }) : Promise.reject(e),
      );
      return /https:\/\/\S+\/issues\/\d+/.exec(out)?.[0] ?? null;
    },
    // GitHub Actions runs that passed on a later attempt (the newest few), with the tests their
    // first attempt failed: flaky, as far as CI can tell.
    flakes: async (project, { max = 5 } = {}) => {
      const p = manager.resolveProject(project);
      const slug = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(p?.repo ?? '')?.[1];
      if (!slug || process.env.AGENTMGR_NO_GH) return [];
      const gh = (args) => git.run(ghBin(), [...args, '--repo', slug], { cwd: os.tmpdir(), timeout: 60_000 });
      const runs = JSON.parse((await gh(['run', 'list', '--limit', '100', '--json', 'databaseId,attempt,conclusion,headBranch,url,createdAt,workflowName'])) || '[]')
        .filter((r) => r.attempt > 1 && r.conclusion === 'success')
        .slice(0, max);
      const out = [];
      for (const r of runs) {
        const log = await gh(['run', 'view', String(r.databaseId), '--attempt', '1', '--log-failed']).catch(() => '');
        const job = /^([^\t]+)\t/.exec(log)?.[1] ?? '';
        out.push({ where: `${r.workflowName}${job ? ` · ${job}` : ''}`, what: `${r.headBranch}, passed on attempt ${r.attempt}`, tests: failingTests(log), url: r.url, at: r.createdAt, runId: r.databaseId, workflow: r.workflowName });
      }
      return out;
    },
    // The project's recent GitHub Actions runs (a quiet spell counts only if CI ran).
    ciRuns: async (project) => {
      const slug = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(manager.resolveProject(project)?.repo ?? '')?.[1];
      if (!slug || process.env.AGENTMGR_NO_GH) return [];
      const runs = JSON.parse((await git.run(ghBin(), ['run', 'list', '--repo', slug, '--limit', '200', '--json', 'createdAt,workflowName,status'], { cwd: os.tmpdir(), timeout: 60_000 })) || '[]');
      return runs.filter((r) => r.status === 'completed').map((r) => ({ at: r.createdAt, workflow: r.workflowName }));
    },
    // A flaky test's issue (flakytrack.js): find one by its title, create, comment, close, reopen, or its state.
    issue: async (project, op, { url, title, body } = {}) => {
      const slug = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(manager.resolveProject(project)?.repo ?? '')?.[1];
      if (!slug) throw new Error('The project has no GitHub repository');
      if (process.env.AGENTMGR_NO_GH) throw new Error('GitHub is off (AGENTMGR_NO_GH)');
      const gh = (args) => git.run(ghBin(), args, { cwd: os.tmpdir(), timeout: 60_000 });
      const mine = (u) => {
        if (!new RegExp(`^https://github\\.com/${slug.replace(/[.]/g, '\\.')}/issues/\\d+$`, 'i').test(u ?? '')) throw new Error(`Not an issue of ${slug}: ${u}`);
        return u;
      };
      if (op === 'find') {
        const list = JSON.parse((await gh(['issue', 'list', '-R', slug, '--state', 'all', '--limit', '20', '--search', `in:title "${title.replace(/"/g, '')}"`, '--json', 'url,title,state'])) || '[]');
        return list.find((i) => i.title === title) ?? null;
      }
      if (op === 'create') {
        const out = await gh(['issue', 'create', '-R', slug, '--title', title, '--body', body, '--label', 'flaky']).catch((e) =>
          // A repository without a "flaky" label: filed without one.
          /label/i.test(e.message) ? gh(['issue', 'create', '-R', slug, '--title', title, '--body', body]) : Promise.reject(e),
        );
        const made = /https:\/\/\S+\/issues\/\d+/.exec(out)?.[0];
        if (!made) throw new Error('gh did not say where the issue is');
        return made;
      }
      if (op === 'state') return (await gh(['issue', 'view', mine(url), '--json', 'state', '-q', '.state'])).trim();
      if (op === 'comment') return gh(['issue', 'comment', mine(url), '--body', body]);
      if (op === 'close') return gh(['issue', 'close', mine(url), '--comment', body]);
      if (op === 'reopen') return gh(['issue', 'reopen', mine(url), '--comment', body]);
      throw new Error(`No such issue step: ${op}`);
    },
  };
  /** A shell command in an agent's folder: { passed, output } (the last lines), killed after 15 minutes. */
  const runCommand = (agent, command) =>
    new Promise((resolve) => {
      const child = spawn(process.env.SHELL || '/bin/sh', ['-lc', command], { cwd: agent.workdir, env: manager.childEnv(agent), detached: true });
      let out = '';
      const keep = (d) => (out = (out + d).slice(-4000));
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {}
      }, 15 * 60_000);
      child.on('error', (e) => (clearTimeout(timer), resolve({ passed: false, output: e.message })));
      child.on('close', (code) => (clearTimeout(timer), resolve({ passed: code === 0 && !timedOut, output: out, timedOut })));
    });
  // PRD review (prdreview.js): a PRD checked against the work, item by item with its evidence.
  const prdReviews = new PrdReviews({ manager, store, log: (m) => console.log(`[agentmgr] ${m}`) });
  // Docs review (docreview.js): a document reviewed on its own, its quotes checked against it.
  const docReviews = new DocReviews({ manager, store, log: (m) => console.log(`[agentmgr] ${m}`) });
  docReviews.onChange = (id) => broadcast({ t: 'docreview', id });
  // A memo or a docs review as a PDF or a Google Doc (docshare.js).
  const docShares = new DocShares({ manager, store, config, reviewOf: (id) => docReviews.get(id), onChange: (d) => broadcast({ t: 'docshare', ...d }), log: (m) => console.log(`[agentmgr] ${m}`) });
  const hunts = new BugHunts({ manager, store, judge: manager.judge, git: huntGit, log: (m) => console.log(`[agentmgr] ${m}`) });
  hunts.startTimer();
  // Micro benchmarks of the modules where speed matters, for the Jira issues that change them.
  const benches = new ModuleBenchmarks({
    manager,
    store,
    changedFiles: async (a) => {
      const base = await review.base(a);
      return base ? Object.keys((await git.changes(a.workdir, base.sha))?.files ?? {}) : [];
    },
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  // Eval: the tests run, the checks done and what's pending for each Jira change, with a confidence.
  const evals = new Evals({
    manager,
    store,
    benches,
    run: (a, command) => runCommand(a, command),
    state: async (a) => {
      const opts = { cwd: a.workdir, timeout: 30_000 };
      const [head, status, diff] = await Promise.all([git.run('git', ['rev-parse', 'HEAD'], opts), git.run('git', ['status', '--porcelain'], opts), git.run('git', ['diff', 'HEAD'], opts)]);
      return stateHash(head.trim(), status, diff);
    },
    commit: async (a) => {
      const opts = { cwd: a.workdir, timeout: 30_000 };
      const [head, status] = await Promise.all([git.run('git', ['rev-parse', 'HEAD'], opts), git.run('git', ['status', '--porcelain'], opts)]);
      return { head: head.trim(), clean: !status.trim() };
    },
    changes: (a) => review.get(a.id),
    // Claude Code's session: the test runs in it. Other engines keep theirs differently.
    transcript: (a) => (engineOf(a).id === 'claude' && a.workdir ? readTail(engineOf(a).sessionFile(a.workdir, a.sessionId)) : null),
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  if (evalTimer) evals.startTimer();
  const races = new Races({ manager, store });
  const review = new Review({ manager });
  // The walkthrough explains the same diff the review screen shows.
  manager.changesSource = (id) => review.get(id);
  manager.baseSource = (agent, at) => review.base(agent, at);
  const mcp = new Mcp({ manager });
  const studio = new Studio({ manager, review });
  const teams = new Teams({ manager, store, config });
  const cleanup = new Cleanup({ manager, store, config, teams });
  const landing = new Landing({ manager, store, config });
  // A big change opened as a stack of small pull requests (stack.js); merged bottom first.
  const stacks = (manager.stacks = new Stacks({ manager, review, run: checkRunner('stack', { config }), log: (m) => console.log(`[agentmgr] ${m}`) }));
  setInterval(() => stacks.tick().catch(() => {}), 3 * 60_000).unref();
  // Pull requests you put on the train merged one after another per repository (train.js).
  const train = new Train({ manager, store, landing });
  /** Commit what's left, push and open the agent's pull request, titled after the issue or request. */
  const shipAgent = async (ref, { title = '', body = '' } = {}) => {
    const a = manager.mustGet(ref);
    mustBeShareable(a, 'Opening the pull request');
    const key = leadingJiraKey(a.intent);
    const words = a.synopsis?.text ?? a.brief?.title ?? String(a.intent ?? '').replace(/^<?https?:\/\/\S+>?\s*/, '').split('\n')[0];
    title = String(title ?? '').trim() || `${key ? `${key}: ` : ''}${words || a.name}`.slice(0, 100);
    try {
      await review.commit(a.id, { message: title });
    } catch (e) {
      if (e.status !== 409 || !/nothing to commit/i.test(e.message)) throw e;
    }
    const r = await review.pr(a.id, { title, body });
    await manager.refresh(a.id, { withPrs: true }).catch(() => {});
    return { url: r.url ?? null, title };
  };
  // An agent's changes are reviewed in rounds, by other models, before they become a pull request.
  // Backlog work on autopilot is opened by autopilot, once the rounds are over.
  const preReview = new PreReview({
    manager,
    config,
    ship: shipAgent,
    // Opened by autopilot, or landed by a big task (here, or a part sent to this machine by a hub): never a pull request of its own.
    managed: (id) => manager.store.get(id)?.startedBy === 'big-task' || backlog.items().some((it) => it.agentId === id && (String(it.owner ?? '').startsWith('big:') || (['active', 'review'].includes(it.status) && backlog.levelFor(it) !== 'off'))),
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  manager.on('prototype-goes-on', (agent) => backlog.goesOn(agent.id));
  // Backlog work the scorecard calls ready goes on to a pull request (and merged) by itself.
  const autopilot = new Autopilot({ manager, store, backlog, review, landing, config });
  manager.inboxSources.push(() => autopilot.inbox());
  // Agents that run without you (autonomy.js): routine questions answered from what is decided,
  // nudges and follow-ups sent, and at "merge" the pull request merged when everything says ready.
  const autonomy = new Autonomy({ manager, store, config, review, landing, backlog });
  manager.proof = new Proof({ manager, store, run: checkRunner('proof', { config }), log: (m) => console.log(`[agentmgr] ${m}`) });
  manager.looks = new Looks({ manager, config, log: (m) => console.log(`[agentmgr] ${m}`) });
  manager.snippets = new Snippets();
  manager.vault = new Vault({ log: (m) => console.log(`[agentmgr] ${m}`) });
  // Notes left on an agent's shared page (pagenotes.js): they wait in the inbox until you send or dismiss them.
  const pageNotes = new PageNotes({ manager, log: (m) => console.log(`[agentmgr] ${m}`) });
  manager.inboxSources.push(() =>
    store.list().flatMap((a) => {
      const w = pageNotes.waiting(a);
      return w.length ? [{ kind: 'pagenote', key: `pagenote:${a.id}:${w.at(-1).id}`, agentId: a.id, agentName: a.name, priority: a.priority ?? 2, title: `${w.length} note${w.length === 1 ? '' : 's'} on its shared page`, notes: w, at: w.at(-1).at }] : [];
    }),
  );
  const shares = new Shares({ config, log: (m) => console.log(`[agentmgr] ${m}`), pidFile: path.join(paths.home, 'share-tunnels.json'), onNote: (s, note) => pageNotes.add(s.agentId, note, { link: s.id }) });
  const slackbot = new Slackbot({ manager, log: (m) => console.log(`[agentmgr] ${m}`) });
  // Cloud runs (cloud.js): gh with what it needs on stdin (the token), never on a command line.
  const runIn = (cmd, args, { cwd, input, timeout = 120_000 } = {}) =>
    new Promise((resolve, reject) => {
      const c = execFile(cmd, args, { cwd, timeout, maxBuffer: 16 << 20, env: process.env }, (e, out, errOut) => (e ? reject(new Error(`${path.basename(cmd)} ${args.slice(0, 3).join(' ')}: ${String(errOut || e.message).trim().split('\n').pop()}`)) : resolve(out)));
      if (input != null) c.stdin.end(input);
    });
  const cloudToken = () => {
    try {
      return manager.vault.store.get('CLAUDE_CODE_OAUTH_TOKEN') || claudeToken();
    } catch {
      return claudeToken();
    }
  };
  // The end of an agent's conversation, for a cloud agent it hands its work to (cloud.js move).
  const recentSaid = (a) =>
    search
      .filesOf(a)
      .filter((f) => !f.sub)
      .flatMap((f) => search.entriesOf(f))
      .slice(-14)
      .map((e) => `${{ you: 'Person', agent: 'Agent', action: 'Did' }[e.who]}: ${e.text.replace(/\s+/g, ' ').slice(0, 600)}`)
      .join('\n')
      .slice(-6000);
  const cloud = new Cloud({ manager, run: runIn, gh: ghBin(), token: cloudToken, log: (m) => console.log(`[agentmgr] ${m}`), recent: recentSaid });
  manager.mutate = new Mutate({ manager, store, run: checkRunner('mutate', { config }), changes: (id) => review.get(id), config: config.testTheTests ?? {}, log: (m) => console.log(`[agentmgr] ${m}`) });
  manager.mutate.recover();
  // Read as possibly patentable by Insights: the agent is told once to keep it inside the repository (private.js).
  manager.on('change', (v) => {
    if (v.keptPrivate?.from !== 'insights' || v.idea?.toldAt || !manager.runtimes.get(v.id)?.pty) return;
    manager.patch(v.id, { idea: { ...v.idea, toldAt: new Date().toISOString() } });
    manager.tell(v.id, PRIVATE_MESSAGE);
  });
  manager.inboxSources.push(() => autonomy.inbox());
  // How far an agent goes without the person is the person's to set: never an agent's own call.
  const yourLevel = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'How far an agent goes without the person is set by the person, not by an agent');
  };
  // What an agent is given beyond what Claude Code has here (attach.js) is the person's to give.
  const yourAttach = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Skills and MCP servers are attached by the person, not by an agent');
  };
  // Daily or weekly goals across projects, planned into backlog tasks and seen through (goals.js).
  const goals = new Goals({ manager, store, backlog, config });
  // One large piece of work, a graph of tasks run by many agents at once on one shared branch (bigtasks.js).
  // Parts on other machines, when a big task allows them: cloud runs, and the hub as its admin
  // (the token from $AGENTMGR_HUB_TOKEN, `agentmgr secret set AGENTMGR_HUB_TOKEN`, or the hub on this Mac).
  const hubToken = () => {
    try {
      return manager.vault.store.get('AGENTMGR_HUB_TOKEN') || null;
    } catch {
      return null;
    }
  };
  const bigTasks = new BigTasks({ manager, store, backlog, review, config, cloud, hub: (method, route, body) => hubApi({ token: hubToken(), timeoutMs: 60_000 }, method, route, body), machine: () => joinedHub()?.runnerId ?? null });
  // What agents got done, appended to a CSV for reviews (worklog.js).
  const me = identity().then((i) => i.display, () => '');
  const worklog = new WorkLog({ manager, store, config, who: me });
  // Your time against the agents' and what merged (yourtime.js): your clicks and typing, their pulses.
  const yourTime = new YourTime({ store, projectOf: (a) => manager.projectInfo(a)?.name ?? null });
  const countTime = setInterval(() => yourTime.count(), 10 * 60_000);
  countTime.unref?.();
  const assistant = new Assistant({ manager, store, config });
  // Your devices that take notifications (webpush.js); tests point it at a push service of their own.
  const devices = new WebPush(process.env.AGENTMGR_PUSH_ALLOW ? { allow: new RegExp(process.env.AGENTMGR_PUSH_ALLOW) } : {});
  useDevices(devices);
  const computer = new Computer();
  useComputerName(() => computer.name);
  // Alerts link to the phone address when remote access is on, else the local UI.
  const notifier = new Notifier({
    manager,
    teams,
    backlog,
    linkFor: (id) => {
      const phone = remoteServer ? remote.remoteUrls(remotePort).find((u) => !u.vpn) : null;
      return `${phone ? phone.url : `http://127.0.0.1:${port}/`}#${id}/term`;
    },
  });
  // A daily standup: each agent's news, worded for listening; the page plays it (standup.js).
  let pushStandup = () => {};
  // This computer's screen, relayed to signed-in pages (screen.js); off until turned on here.
  let pushScreen = () => {};
  /** Who looks at the screen, for the note on the computer: the kind of device and its address. */
  const viewer = (req) => {
    if (!req.remote) return 'this computer';
    const kind = /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(req.device?.ua ?? '')?.[0].replace('Macintosh', 'Mac');
    return `${kind ? (/^[AEIOU]/i.test(kind) ? `an ${kind}` : `a ${kind}`) : 'a signed-in device'}${req.device?.ip ? ` (${String(req.device.ip).replace(/^::ffff:/, '')})` : ''}`;
  };
  const screen = new Screen({ config, onChange: (viewers) => pushScreen(viewers), log: (m) => console.log(`[agentmgr] ${m}`) });
  // Announce (announce.js): when an agent finishes or opens a pull request, what to tell the people
  // who asked is written and waits for you to send; the alert says it is ready.
  const announcer = new Announcer({
    manager,
    config,
    log: (m) => console.log(`[agentmgr] ${m}`),
    prepare: async (id, milestone) => {
      await manager.summarize(id, 'update');
      const cur = store.get(id);
      if (!cur?.docs?.update?.markdown) return;
      manager.patch(id, { announce: { ...cur.announce, auto: { milestone, at: new Date().toISOString() }, sent: {}, dismissedAt: null } });
      // Its statements are checked against the work before you are told it is ready (claims.js).
      if (config.claims?.auto !== false) await manager.summarize(id, 'claims').catch((e) => console.log(`[agentmgr] claims check for ${cur.name}: ${e.message.slice(0, 160)}`));
      const checked = store.get(id)?.docs?.claims?.data?.texts.find((t) => t.key === 'update' && t.at === store.get(id).docs.update?.at && !t.error);
      const doubt = checked ? checked.counts.contradicted + checked.counts.not_backed + checked.missing.length : 0;
      notifier.send('announce', manager.get(id), `${milestone === 'done' ? 'is finished' : 'opened a pull request'}: an update for the people who asked is ready for you to send${doubt ? ` (${doubt} of its statements ${doubt === 1 ? 'is' : 'are'} not backed by the work: see Claims)` : ''}`);
    },
  });
  // Awake (awake.js): the computer kept from sleeping, always or while an agent works.
  const awake = new Awake({ config, working: () => manager.list().some((a) => a.runtime?.busy), log: (m) => console.log(`[agentmgr] ${m}`) });
  const standup = new Standup({
    manager,
    store,
    config,
    onChange: (latest) => pushStandup(latest),
    notify: (latest) => {
      const n = loadNotify();
      if (!n.enabled || !n.events.standup) return;
      const phone = remoteServer ? remote.remoteUrls(remotePort).find((u) => !u.vpn) : null;
      const link = `${phone ? phone.url : `http://127.0.0.1:${port}/`}#standup`;
      const need = latest.items.filter((i) => i.needs).length;
      const what = `${latest.items.length} agent${latest.items.length === 1 ? '' : 's'} with news${need ? `, ${need} need you` : ''}`;
      sendAlert(`:sunrise: *Standup ready*: ${what}\n<${link}|Play it>`, n, `Standup ready: ${what}\nPlay it: ${link}`).catch(() => {});
    },
  });
  // Value: what delivered work is worth, and the pull requests merged, by day, week, month, quarter and year, with scheduled reports (value.js).
  let pushValue = () => {};
  const value = new Value({
    manager,
    store,
    config,
    who: me,
    onChange: () => pushValue(),
    notify: async (period, s) => {
      const n = loadNotify();
      if (!n.enabled || !n.events.value) throw new Error('Alerts are off');
      const phone = remoteServer ? remote.remoteUrls(remotePort).find((u) => !u.vpn) : null;
      const link = `${phone ? phone.url : `http://127.0.0.1:${port}/`}#value`;
      const msg = valueSlack(period, s, link);
      await sendAlert(msg.text, n, msg.plain);
    },
    publishDrive: async (title, markdown) => {
      const st = store.data.value;
      const r = await manager.publishDriveDoc({ folderTitle: 'Value reports (AI Agent Manager)', folderId: st.driveFolderId ?? null, title, markdown });
      st.driveFolderId = r.folderId ?? st.driveFolderId;
      store.save();
      return r;
    },
  });
  // Quality: what happened to the agents' pull requests after they merged (quality.js).
  let pushQuality = () => {};
  const quality = new Quality({ manager, store, config, who: me, onChange: () => pushQuality() });
  // Standards per repository: lessons from what went wrong, high-risk paths, and the quality bar (standards.js).
  const standards = new Standards({ manager, store, config, quality, onChange: () => pushQuality() });
  // Night watch: merged work's recorded commands run again against the latest main (nightwatch.js). Off until turned on.
  const nightWatch = new NightWatch({ manager, store, quality, run: checkRunner('nightwatch', { config }), config, log: (m) => console.log(`[agentmgr] ${m}`) });
  setInterval(() => nightWatch.tick(), 10 * 60_000).unref();
  // Outcome proof: the number the work was for, read before it merges and some days after (outcome.js).
  const outcomes = new Outcomes({
    manager,
    store,
    run: checkRunner('outcome', { config }),
    readSpec: (a) => readSpecDoc(a.id, 'spec')?.markdown ?? '',
    // When its own pull request merged: Quality's record, else the first time it was seen merged.
    mergedAt: (a) => {
      const ours = Object.values(a.prs ?? {}).filter((p) => p.source !== 'mentioned' && p.state === 'MERGED');
      if (!ours.length) return null;
      const item = quality.view().items.find((it) => it.agentId === a.id && it.mergedAt);
      return item?.mergedAt ?? ours.map((p) => p.mergedAt).filter(Boolean).sort()[0] ?? new Date().toISOString();
    },
    held,
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  manager.outcomes = outcomes;
  setInterval(() => outcomes.tick().catch(() => {}), 10 * 60_000).unref();
  // Bug echo: a lesson accepted, the agents at work in that repository checked for the same mistake (echo.js).
  const echo = new Echo({ manager, standards, review, log: (m) => console.log(`[agentmgr] ${m}`) });
  const echoLesson = (key, lesson) => {
    if (config.echo?.enabled === false || config.standards?.enabled === false || lesson?.state !== 'accepted') return lesson;
    echo.run(key, lesson).catch((e) => console.log(`[agentmgr] bug echo: ${e.message}`));
    return lesson;
  };
  // Learning: what each agent's work teaches the others (learning.js), tried in practice first (practice.js). Off until turned on.
  let pushLearning = () => {};
  const practice = new Practice({
    manager,
    store,
    standards,
    host: manager.practiceHost,
    mergedAs: (id) => quality.view().items.find((it) => it.agentId === id)?.facts?.mergeCommit ?? null,
    check: checkRunner('practice', { config }),
    judge: (prompt) => manager.oneShot(null, prompt, { ...manager.writerFor({}), timeoutMs: 300_000 }),
    hub: (method, route, body) => hubApi({ token: hubToken(), timeoutMs: 60_000 }, method, route, body),
    me: () => joinedHub()?.runnerId ?? null,
    onChange: () => pushLearning(),
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  const learning = new Learning({
    manager,
    store,
    config,
    standards,
    practice,
    ask: (prompt) => manager.oneShot(null, prompt, { ...manager.writerFor({}), timeoutMs: 300_000 }),
    verdict: (id) => quality.view().items.find((it) => it.agentId === id)?.verdict ?? null,
    echo: (key, lesson) => echoLesson(key, lesson),
    save: (v) => saveConfig({ learning: v }),
    onChange: () => (pushLearning(), pushQuality()),
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  manager.learning = learning;
  manager.on('finished', (a) => a && learning.finished(a));
  setInterval(() => learning.tick(), 1000).unref();
  manager.inboxSources.push(() => learning.inbox());
  // A week's work and achievements on one page, for management (weekly.js); written as a draft file when the week is over.
  const weekly = new Weekly({ manager, store, worklog, value, quality, who: me, config });
  // A self review for a year, a half or a quarter (selfreview.js): your commits in every repository,
  // GitHub, the app's record and other computers' exported facts, in a review form's sections. A draft.
  const productivity = new Productivity({ store });
  const selfReview = new SelfReview({ manager, store, worklog, quality, config, who: me, gitEmail: identity().then((i) => i.git?.email ?? null, () => null), log: (m) => console.log(`[agentmgr] ${m}`) });
  // Search every agent's work (search.js): transcripts are read once, a minute after starting, so the first search is quick.
  const search = new Search({ agents: () => store.list() });
  setTimeout(() => search.warm().catch(() => {}), 60_000).unref?.();
  // AI News: the frontier labs' latest releases, summarized (news.js).
  let pushNews = () => {};
  const news = new News({
    store,
    config,
    onChange: () => pushNews(),
    oneShot: (prompt, { web, timeoutMs } = {}) => manager.oneShot(null, prompt, { ...manager.writerFor({}), web, timeoutMs }),
  });
  // Adapt: what is new in working with agents, compared with what is here; suggestions wait for you (adapt.js).
  let pushAdapt = () => {};
  const appDir = path.join(__dirname, '..');
  const appPkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  const repoPath = (u) => /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(String(u ?? ''))?.[1].toLowerCase() ?? null;
  const adapt = new Adapt({
    store,
    config,
    save: () => saveConfig({ adapt: config.adapt }),
    onChange: () => pushAdapt(),
    web: (prompt, { timeoutMs }) => manager.oneShot(null, prompt, { ...manager.writerFor({ engine: 'claude' }), web: ['WebSearch', 'WebFetch'], timeoutMs }),
    read: (prompt, { timeoutMs }) => manager.oneShot(null, prompt, { ...manager.writerFor({ engine: 'claude' }), repoRead: true, cwd: appDir, timeoutMs }),
    // Agent Manager's own repository among the projects: by its GitHub address, or a folder whose package is this one.
    project: () =>
      manager.listProjects().find((p) => {
        if (repoPath(p.repo) && repoPath(p.repo) === repoPath(appPkg.repository?.url)) return true;
        try {
          return Boolean(p.dir) && JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8')).name === appPkg.name;
        } catch {
          return false;
        }
      }) ?? null,
    queue: (p, text) => backlog.add([text], { project: p.shortcut, personMerges: true })[0],
  });
  manager.inboxSources.push(() => adapt.inbox());
  // Plan: a project's dates with their reminders and checklists, the decision log, the tech debt
  // radar, and the calendar Today is planned around (milestones.js, decisions.js, debt.js, calendar.js).
  let pushPlan = () => {};
  const openFindings = (p) => hunts.list().findings.filter((f) => ['open', 'fixing', 'pr'].includes(f.status) && manager.resolveProject(f.project)?.key === p.key);
  const queueTask = (p, title) => backlog.add([title], { project: p.shortcut })[0];
  const milestones = new Milestones({
    store,
    projects: () => manager.listProjects(),
    onChange: () => pushPlan(),
    queue: queueTask,
    facts: (p) => {
      const mine = store.list().filter((a) => projectOf(a).key === p.key && !NO_REPO.has(a.kind) && !a.hunting && !a.reviewing);
      const views = mine.map((a) => manager.view(a));
      const prs = mine.flatMap((a) => Object.values(a.prs ?? {}).filter((x) => x.state === 'OPEN' && x.source !== 'mentioned'));
      return {
        working: views.filter((v) => ['planning', 'working', 'blocked'].includes(v.brief?.status) || (v.runtime.running && v.brief?.status !== 'done')),
        backlog: backlog.view().items.filter((it) => it.projectKey === p.key && ['queued', 'active', 'review', 'blocked'].includes(it.status)),
        waiting: views.filter((v) => v.runtime.attention || v.runtime.waiting || v.planReview?.status === 'review' || v.memo?.status === 'review' || v.prototype?.status === 'review' || v.behavior?.status === 'review' || (v.acceptance?.status === 'review' && v.acceptance.wait) || (v.questions ?? []).some((q) => !q.answer)),
        prs,
        failing: prs.filter((x) => x.checks?.state === 'failed'),
        bugs: openFindings(p).filter((f) => ['critical', 'high'].includes(f.severity)),
        readiness: readiness.status(p.key),
      };
    },
    notify: async (text, plain) => {
      const n = loadNotify();
      if (!n.enabled || !n.events.milestone) return;
      await sendAlert(text, n, plain);
    },
  });
  const decisions = new Decisions({
    store,
    agents: () => store.list(),
    projectOf,
    questions: (a) => (NO_REPO.has(a.kind) ? [] : loadQuestions(a.id)),
    designDoc: (id) => readSpecDoc(id, 'designdoc'),
    onChange: () => pushPlan(),
  });
  // Signed work records (signedrecord.js): who asked, what did the work, what it was allowed, checked and
  // decided, signed by this computer for each pull request. Off until turned on.
  const signed = new SignedRecords({
    dir: path.join(paths.home, 'signed'),
    config,
    keep: manager.vault.store,
    agentOf: (ref) => manager.mustGet(ref),
    prsOf: (a) => (NO_REPO.has(a.kind) ? [] : Object.values(a.prs ?? {}).filter((p) => p.source !== 'mentioned')),
    patch: (id, fields) => manager.patch(id, fields),
    gh: (args) => git.run(ghBin(), args, { timeout: 60_000 }),
    check: (a, url) => manager.plugins.check('agent.pr', { agent: manager.auditView(a), url, title: 'signed record comment', draft: false }),
    save: (v) => saveConfig({ signedRecords: v }),
    onChange: (a) => a && manager.changed(manager.store.get(a.id) ?? a),
    log: (m) => console.log(`[agentmgr] ${m}`),
    // Where its folder is now, or has been (the reflog is the folder's own, not the shared clone's).
    holds: async (a, sha) => {
      if (!a.workdir || !fs.existsSync(a.workdir)) return false;
      const at = { cwd: a.workdir, timeout: 30_000 };
      if (await git.run('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], at).then(() => true, () => false)) return true;
      return (await git.run('git', ['log', '-g', '--format=%H', 'HEAD'], at).catch(() => '')).split('\n').includes(sha);
    },
    facts: async (a, pr) => {
      const there = Boolean(a.workdir && fs.existsSync(a.workdir));
      const ask = (...args) => git.run('git', args, { cwd: a.workdir, timeout: 30_000 }).catch(() => null);
      const base = a.baseRef?.split(' @ ')[1];
      const [head, dirty, data, fork] = there
        ? await Promise.all([ask('rev-parse', 'HEAD'), ask('status', '--porcelain'), review.get(a.id).catch(() => null), base ? ask('merge-base', base, pr.head) : null])
        : [];
      const files = fork ? (await ask('-c', 'core.quotepath=off', 'diff', '--name-only', `${fork}..${pr.head}`))?.split('\n').filter(Boolean) : null;
      // What was checked was this commit only when the folder is at it, clean, and unchanged since the check.
      const here = there && head === pr.head && dirty === '' && Boolean(data?.diffHash);
      const sc = a.docs?.scorecard;
      const p = manager.proof.forScore(a);
      const rules = orgRules.view();
      return {
        agent: a,
        pr,
        commit: pr.head,
        repo: repoKey(pr.url.replace(/\/pull\/\d+.*$/, '')),
        at: new Date().toISOString(),
        version: pkgVersion,
        person: await me,
        issue: manager.issueOf(a),
        rows: traceOf(a, p.entries, p.rerun).rows,
        proof: p.entries.map((e) => ({ ...e, rerun: p.rerun && !p.rerun.stale ? (p.rerun.results ?? []).find((r) => r.command && r.command === e.command && r.title === e.title)?.status : null })),
        bar: a.standards?.bar ? { ...a.standards.bar, onThisCode: here && a.standards.diffHash === data.diffHash } : null,
        scorecard: sc?.data ? { overall: sc.data.overall ?? null, recommendation: sc.data.recommendation ?? null, onThisCode: here && sc.diffHash === data.diffHash } : null,
        networkLimited: Boolean(manager.projectEntry(a)?.network),
        policies: rules && !rules.broken ? { version: rules.version, watch: Boolean(rules.watch) } : null,
        decisions: (decisions.sync(), Object.values(decisions.state.items))
          .filter((d) => d.agentId === a.id && !d.superseded && d.kind !== 'design')
          .sort((x, y) => String(x.at).localeCompare(String(y.at)))
          .map((d) => ({ at: d.at, title: d.title, decision: d.decision, by: d.by === 'auto' || (d.kind === 'answer' && a.answers?.[d.id.split(':').slice(2).join(':')]?.by === 'autonomy') ? 'a model, for the person' : 'the person' })),
        changes: files ? { files: files.length, tests: files.filter((f) => TEST_FILE.test(f)).length } : null,
      };
    },
  });
  manager.signed = signed;
  manager.on('prs', (a) => a && signed.seen(a));
  // Decide: a recommendation on what waits for you, standing decisions, impact, trade-offs (advisor.js).
  let pushAdvisor = () => {};
  const advisor = new Advisor({
    store,
    manager,
    backlog,
    milestones,
    decisions,
    races,
    projectOf,
    questions: (a) => (NO_REPO.has(a.kind) ? [] : loadQuestions(a.id)),
    bugs: (key) => hunts.list().findings.filter((f) => ['open', 'fixing', 'pr'].includes(f.status) && ['critical', 'high'].includes(f.severity) && manager.resolveProject(f.project)?.key === key).length,
    enabled: () => config.decide?.enabled !== false,
    // Agents that run without you (autonomy.js): "most things" may be decided for them, never what cannot be taken back.
    autonomous: (id) => autonomy.autonomous(id),
    guard: (item) => (autonomy.autonomous(item.agentId) ? autonomy.guard(item) : null),
    context: (item) => autonomy.briefContext(item),
    onAuto: (h) => autonomy.decided(h),
    onChange: () => pushAdvisor(),
    notify: async (text, plain) => {
      const n = loadNotify();
      if (!n.enabled || !n.events.decided) return;
      await sendAlert(text, n, plain);
    },
  });
  // Usage: each engine's plan limits, used and left (usage.js).
  let pushUsage = () => {};
  const usage = new EngineUsage({
    store,
    config,
    // Models served on this computer have no plan and no limits to show.
    engines: () => listEngines(config).filter((e) => !e.local),
    probe: () => manager.readUsage(),
    onChange: () => pushUsage(),
    // A limit that lifted early (a reset): agents waiting on it go on now, not at the time it gave.
    onLifted: (engineId) => manager.limitLifted(engineId),
    notify: async (text, plain) => {
      const n = loadNotify();
      if (!n.enabled || !n.events.usage) return;
      await sendAlert(text, n, plain);
    },
  });
  manager.on('usage', ({ engine, limits, at }) => engine === 'codex' && usage.record('codex', codexWindows(limits, Date.parse(at) || Date.now()), { at: at ?? undefined, source: 'Codex session log' }));
  manager.on('limit', ({ engine, text, resetAt }) => usage.limited(engine, { text, resetAt }));
  manager.plugins.api('usage', config).policy((action, details) => usage.policy(action, details));
  // Backlog work whose engine is held starts on another one, when that is turned on (usage.js).
  backlog.spillTo = (from) => usage.spillTo(from);
  usage.tick();
  // Skills: Claude Code's Agent Skills here, and adding more from a repository (skills.js).
  const skills = new Skills({
    store,
    policy: () => config.skillPolicy,
    plugins: manager.plugins,
    openPr: async ({ dir, branch, base, title, body }) => git.run(ghBin(), ['pr', 'create', '--head', branch, '--base', base, '--title', title, '--body', body], { cwd: dir, timeout: 120_000 }),
    projects: () => manager.listProjects().filter((p) => p.dir).map((p) => ({ key: p.shortcut ?? p.key, name: p.name ?? p.shortcut, dir: p.dir })),
    sessions: () => manager.store.list().filter((a) => engineOf(a).id === 'claude' && a.workdir && a.sessionId).map((a) => ({ id: a.id, name: a.name, file: engineOf(a).sessionFile(a.workdir, a.sessionId) })),
  });
  // Skills from what you show: photos and screen recordings drafted into a skill by a read-only Claude Code (skillmedia.js).
  const skillDrafts = new SkillDrafts({
    store,
    skills,
    // Read-only, in the draft's folder: it opens the pictures there and nothing else.
    look: (prompt, dir) => manager.oneShot(null, prompt, { ...manager.writerFor({ engine: 'claude' }), repoRead: true, cwd: dir, timeoutMs: 900_000 }),
    give: (agent, dir) => manager.addExtras(agent, { skills: [dir] }),
    onChange: (id) => broadcast({ t: 'skilldrafts', id }),
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  // Capture from anywhere: the capture page, an iPhone Shortcut, a script (capture.js).
  const capture = new Capture({ manager, backlog, skillDrafts, config, save: () => saveConfig({ capture: config.capture }) });
  // The daemon blocked (stalls.js): said in the log with what it was last asked, and shown in doctor.
  const stalls = new Stalls().start();
  // The bugs dashboard: Jira's bugs at a glance, with the agents on them, and the same made in Jira (bugboard.js).
  const bugBoard = new BugBoard({ config, save: () => saveConfig({ bugBoard: config.bugBoard }), agents: () => store.list(), capture });
  // Runbooks for the support team, from a release ticket, an epic, or the code changes of a time frame (runbooks.js).
  const runbooks = new Runbooks({
    store,
    write: (prompt) => manager.oneShot(null, prompt, { ...manager.writerFor({}), timeoutMs: 600_000 }),
    search: (jql, opts) => searchIssues(jql, opts),
    projects: () => manager.listProjects(),
    dirOf: (p) => p.dir ?? (p.repo && git.isRemoteUrl(p.repo) ? repoCacheDir(p.repo) : p.repo ?? null),
    onChange: () => pushPlan(),
  });
  // A project's next version: notes drafted from what merged, then on your approval its pull request, checks, merge, tag, GitHub release and publish (releases.js).
  const releases = new Releases({
    store,
    config,
    projects: () => manager.listProjects(),
    dirOf: (p) => p.dir ?? (p.repo && git.isRemoteUrl(p.repo) ? repoCacheDir(p.repo) : p.repo ?? null),
    write: async (prompt) => {
      const w = manager.writerFor({});
      return { text: await manager.oneShot(null, prompt, { ...w, timeoutMs: 300_000 }), by: [w.engine.label, w.model].filter(Boolean).join(' · ') };
    },
    onChange: () => pushPlan(),
  });
  setInterval(() => releases.tick().catch((e) => console.log(`[agentmgr] releases: ${e.message}`)), 60_000).unref();
  let pushOps = () => {};
  // Ops: the deployed app, CI on main, security alerts, dependencies, stale pull requests, Jira and reviews, checked by themselves (ops.js).
  const ops = new Ops({
    store,
    config,
    projects: () => manager.listProjects(),
    dirOf: (p) => p.dir ?? (p.repo && git.isRemoteUrl(p.repo) ? repoCacheDir(p.repo) : p.repo ?? null),
    jira: () => assignedIssues({ timeoutMs: 15_000 }),
    reviews: () => requestedReviews(),
    notify: async (text, plain) => {
      const n = loadNotify();
      if (!n.enabled || !n.events.ops) return;
      await sendAlert(text, n, plain);
    },
    queue: async (p, title) => queueTask(p, title),
    onChange: () => pushOps(),
  });
  setInterval(() => ops.tick().catch((e) => console.log(`[agentmgr] ops: ${e.message}`)), 60_000).unref();
  // Production readiness: a project against your organization's list, each item checked by the app, an agent with evidence, or a person's sign-off (readiness.js).
  const readiness = new Readiness({
    store,
    projects: () => manager.listProjects(),
    dirOf: (p) => p.dir ?? (p.repo && git.isRemoteUrl(p.repo) ? repoCacheDir(p.repo) : p.repo ?? null),
    facts: async (p) => {
      const ov = ops.view();
      const on = (k) => ov.monitors.find((m) => m.key === k)?.on ?? false;
      const open = (k) => ov.findings.filter((f) => f.kind === k && f.project === p.key && f.status === 'open');
      const last = (k) => ops.state.last[`${k}:${p.key}`] ?? null;
      const mine = store.list().filter((a) => projectOf(a).key === p.key);
      return {
        ops: Object.fromEntries(['ci', 'security', 'deps'].map((k) => [k, { on: on(k), checkedAt: last(k), open: open(k) }])),
        health: on('health') ? (ov.projects.find((x) => x.key === p.key)?.urls ?? []).map((u) => ({ url: u.url, ok: u.at ? u.ok : null })) : [],
        bugs: openFindings(p).filter((f) => ['critical', 'high'].includes(f.severity)).map((f) => f.title),
        failingPrs: mine.flatMap((a) => Object.values(a.prs ?? {})).filter((x) => x.state === 'OPEN' && x.source !== 'mentioned' && x.checks?.state === 'failed').map((x) => `#${x.number ?? '?'} ${x.title ?? ''}`.trim()),
        runbooks: Object.values(store.data.runbooks ?? {}).filter((r) => r.project?.key === p.key && r.status !== 'failed').length,
      };
    },
    // Read-only: Claude Code's Read, Grep and Glob, inside the repository only; nothing else and no MCP servers.
    check: (prompt, dir) => manager.oneShot(null, prompt, { ...manager.writerFor({ engine: 'claude' }), repoRead: true, cwd: dir, timeoutMs: 900_000 }),
    queue: async (p, title) => queueTask(p, title),
    onChange: (key) => (pushPlan(), broadcast({ t: 'readiness', key: key ?? null })),
    log: (m) => console.log(`[agentmgr] ${m}`),
  });
  const debt = new Debt({
    store,
    config,
    projects: () => manager.listProjects(),
    // The project's folder, or the shared clone its agents' worktrees come from.
    dirOf: (p) => p.dir ?? (p.repo && git.isRemoteUrl(p.repo) ? repoCacheDir(p.repo) : p.repo ?? null),
    bugs: (p) => openFindings(p).map((f) => f.file),
    queue: queueTask,
    // A file's part of the system design, so files that change together are compared across parts.
    area: (p) => {
      const parts = (manager.systems?.view(p.key, '').parts ?? []).filter((x) => x.code?.length);
      return parts.length ? (f) => partOf(f, parts)?.name ?? null : null;
    },
    onChange: () => pushPlan(),
  });
  // Feedback from the people who use what is built (feedback.js): grouped, then proposed as backlog items.
  const feedback = new Feedback({
    store,
    config,
    projects: () => manager.listProjects(),
    queue: queueTask,
    issues: async (p, label) => {
      const slug = await cloud.slugOf(p);
      return JSON.parse((await runIn(ghBin(), ['issue', 'list', '--repo', slug, '--label', label, '--state', 'open', '--limit', '200', '--json', 'number,title,body,url,createdAt'], { timeout: 60_000 })) || '[]');
    },
    onChange: () => pushPlan(),
  });
  const calendar = new Calendar({ config });
  // Focus blocks (focus.js): held alerts go out as one digest at the end; a calendar event can start one.
  const focus = new Focus({ store, onEnd: () => notifier.flushDigest(true), log: (m) => console.log(`[agentmgr] ${m}`) });
  manager.focus = focus;
  const focusTick = setInterval(() => calendar.todayEvents().then((ev) => focus.tick(ev), () => focus.tick([])), 60_000);
  focusTick.unref?.();
  const triggers = new Triggers({ manager, store, config, notifier });
  const budgets = new Budgets({ manager, store, config, notifier });
  const playbooks = new Playbooks({ manager, store });
  // Requests you keep typing, offered as a playbook.
  const repeats = new Repeats({
    suggestAfter: config.repeats?.suggestAfter,
    enabled: config.repeats?.enabled !== false,
    playbooks: () => playbooks.list(),
    projects: () => Object.fromEntries(Object.values(store.data.projects ?? {}).map((p) => [p.key, p.shortcut || p.name])),
  });
  manager.inboxSources.push(() => repeats.inbox());
  // Skills that name what is gone from the project, or have a newer version upstream (skills.js).
  const driftOn = config.skillDrift?.enabled !== false;
  // Read again every half hour and after each change to skills; the inbox uses the last reading.
  let drift = [];
  if (driftOn) manager.inboxSources.push(() => skills.inbox(drift));
  const pushDrift = () => {
    if (!driftOn) return [];
    const items = skills.drifted();
    if (JSON.stringify(items) !== JSON.stringify(drift)) broadcast({ t: 'skilldrift', skillDrift: items });
    drift = items;
    return items;
  };
  setInterval(pushDrift, 30 * 60_000).unref();
  // Told to each agent at its start: the out-of-date skills it may use (yours, and its project's).
  manager.driftFor = (a) => {
    if (!driftOn) return [];
    const info = manager.projectInfo(a);
    // Read now: its project may be new here since the last reading.
    return pushDrift().filter((d) => d.drift.length && (d.place === 'personal' || d.place === `project:${info.shortcut ?? info.key}`));
  };
  // Once a day, a look at the repositories skills came from (one fetch each).
  if (driftOn && config.skillDrift?.upstream !== false) setInterval(() => skills.checkAll().then(pushDrift, () => {}), 24 * 3_600_000).unref();
  // The skills an agent's session used, with what is out of date in each: its self-review's Conventions.
  const factsCache = new Map(); // agent id -> { key, at, facts }
  manager.skillFacts = (a) => {
    if (engineOf(a).id !== 'claude' || !a.workdir || !a.sessionId) return null;
    const file = engineOf(a).sessionFile(a.workdir, a.sessionId);
    let key;
    try {
      const st = fs.statSync(file);
      key = `${st.mtimeMs}:${st.size}`;
    } catch {
      return null;
    }
    const hit = factsCache.get(a.id);
    if (hit?.key === key && Date.now() - hit.at < 60_000) return hit.facts;
    const info = manager.projectInfo(a);
    const facts = skills.usedIn(file, info.shortcut ?? info.key);
    factsCache.set(a.id, { key, at: Date.now(), facts });
    return facts;
  };
  // A proposal looked at once for where it would go, until the skill there changes (skills.checkProposal).
  const proposalChecks = new Map();
  manager.skillCheck = (p, place, sig) => {
    let mtime = 0;
    try {
      mtime = fs.statSync(path.join(skills.place(place).dir, p.folder, 'SKILL.md')).mtimeMs;
    } catch {}
    const key = `${sig}:${place}:${mtime}`;
    const hit = proposalChecks.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.check;
    let check = null;
    try {
      check = skills.checkProposal(p, place);
    } catch {}
    proposalChecks.set(key, { at: Date.now(), check });
    if (proposalChecks.size > 500) proposalChecks.delete(proposalChecks.keys().next().value);
    return check;
  };
  const memory = new Memory({ manager, config });
  // Ask on the side (sidechat.js): the buddy reads the agent's folder, changes nothing, and never types into its session.
  const sideChat = new SideChat({
    manager,
    parse: parseJsonReply,
    designFile: designPath,
    bin: learnCommand().replace(/ learn$/, ''),
    // Aikido (aikido.js): its MCP server, signed in with AIKIDO_API_KEY from the vault or its own browser sign-in.
    scan: (agent) => scanAgent(agent, { command: config.aikido?.command, apiKey: vaultSecret('AIKIDO_API_KEY'), repoName: agent.repo ? git.repoNameFromUrl(agent.repo) : null }),
    aikidoServer: (agent) => aikidoServerFor(agent),
    // Models scan: the code read here; prices looked up on the providers' pages (web search); advice read in the repo.
    models: (agent, { advise }) => {
      const writer = manager.writerFor({ engine: 'claude' });
      return modelsReport(agent, {
        scan: scanModels,
        parse: parseJsonReply,
        book: new PriceBook({ home: paths.home }),
        advise,
        repoName: agent.repo ? git.repoNameFromUrl(agent.repo) : null,
        webShot: (prompt) => manager.oneShot(null, prompt, { ...writer, web: ['WebSearch', 'WebFetch'], timeoutMs: 600_000 }),
        repoShot: (prompt) => manager.oneShot(agent, prompt, { ...writer, ...(writer.engine.repoReadArgs ? { repoRead: true, cwd: agent.workdir } : {}), timeoutMs: 600_000 }),
      });
    },
    addTasks: (agent, texts) => {
      const shortcut = manager.projectInfo(agent)?.shortcut;
      return backlog.add(texts, { ...(shortcut ? { project: shortcut } : agent.repo ? { repo: agent.repo } : { dir: agent.workdir }), priority: 2 });
    },
    ask: (prompt, agent) => {
      const writer = manager.writerFor(agent);
      const read = agent.workdir && writer.engine.repoReadArgs ? { repoRead: true, cwd: agent.workdir } : {};
      return manager.oneShot(agent, prompt, { ...writer, ...read, timeoutMs: 180_000 });
    },
  });
  const updates = new Updates({ config, history: recordHistory });
  // The page's files as this daemon started with them, once an update starts replacing them on disk.
  let keptPage = null;
  const keepPage = () => {
    if (keptPage) return;
    const files = new Map();
    const walk = (dir, rel) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}/${e.name}`);
        else if (e.isFile()) files.set(`${rel}/${e.name}`, fs.readFileSync(path.join(dir, e.name)));
      }
    };
    walk(path.join(__dirname, '..', 'public'), '');
    keptPage = files;
  };
  const engineUpdates = new EngineUpdates({ config, log: (m) => console.log(`[agentmgr] ${m}`), sessions: (ids, before) => manager.sessionsBefore(ids, before), history: recordHistory });
  let remoteServer = null;
  let remotePort = null;
  // Live browser tabs: what a page does is saved on the agent's tab; popups become new tabs.
  const live = new LiveBrowser({
    config,
    onNavigate: (id, n, url) => {
      try {
        manager.setBrowser(id, n, url, { raw: true });
      } catch {}
    },
    onPopup: (id, url) => {
      try {
        return manager.addBrowser(id, url, { mode: 'live', raw: true }).n;
      } catch {
        return null;
      }
    },
    onClosed: (id, n) => {
      try {
        manager.dropBrowser(id, n);
      } catch {}
    },
  });
  const previews = new Previews({
    tls: () => {
      const { key, cert } = remote.certificatePaths();
      return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
    },
    allowedHosts: (p) => remote.allowedRemoteHosts(p),
    signedIn: (cookies) => Boolean(remote.checkSession(remote.parseCookies(cookies)[remote.SESSION_COOKIE])),
    cookieName: remote.SESSION_COOKIE,
    reserved: () => [port, remotePort].filter(Boolean),
    savedPorts: () => remote.loadSettings().relayPorts,
    savePorts: (relayPorts) => remote.saveSettings({ relayPorts }),
    ownHosts: () => new Set([...remote.lanAddresses().map((a) => a.address), remote.localHostname(), ...remote.loadSettings().extraHosts].map((h) => h.toLowerCase())),
  });
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
  // "Open on this machine" links from the hub point at remote access, when it's on.
  // OS: this computer and its load right now, and what each open session takes (system.js).
  const system = new System({
    agents: () => store.list().map((x) => ({ id: x.id, name: x.name, pid: x.pid, lane: laneSettings(config).enabled ? laneOf(x.lane, laneSettings(config)) : null })),
    lanes: () => laneSettings(config),
    folders: () => [['Home', os.homedir()], ['Agents and data', paths.home]],
    version: pkgVersion,
  });
  const hubLink = new HubLink({ manager, config, backlog, rules: orgRules, version: pkgVersion, urls: () => (remoteServer ? linkUrls(remote.remoteUrls(remotePort)) : []) });

  /** Returns an error string if the request may not proceed, else null. Sets req.device for remote sessions. */
  function denied(req) {
    const host = (req.headers.host ?? '').toLowerCase();
    const origin = req.headers.origin;
    if (!req.remote) {
      if (!isLocalHost(host, port) || !isAllowedOrigin(origin, port)) return 'Forbidden';
      return null;
    }
    if (!remote.allowedRemoteHosts(remotePort).has(host)) return 'Unknown host';
    if (origin && origin !== `https://${host}`) return 'Forbidden origin';
    const pathname = req.url.split('?')[0];
    const isApi = pathname.startsWith('/api/') || pathname.startsWith('/ws/');
    if (!isApi) return null; // page, scripts and styles: no secrets
    if (LOCAL_ONLY_API.test(pathname)) return 'Only available on this computer';
    if (PUBLIC_REMOTE_API.has(`${req.method} ${pathname}`)) return null;
    const cookie = remote.parseCookies(req.headers.cookie)[remote.SESSION_COOKIE];
    req.device = remote.checkSession(cookie);
    return req.device ? null : 'Sign in required';
  }

  const reports = new AgentkitReports();
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // The webhook signs in with its token instead of a device session or the client header.
    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const hook = req.method === 'POST' && req.url.split('?')[0] === HOOK_PATH && tokenMatches(req.headers['x-agentmgr-token'] ?? bearer, config.triggers?.webhook?.enabled ? config.triggers.webhook.token : null);
    // So do agents built with agentkit reporting in (from this computer or another one).
    const reportPath = req.method === 'POST' && req.url.split('?')[0] === REPORT_PATH;
    const reporting = reportPath && tokenMatches(bearer, reports.token);
    // And MCP clients, with the token `agentmgr mcp-server --new-token` made (its hash is kept).
    const capturePath = req.method === 'POST' && CAPTURE_PATHS.has(req.url.split('?')[0]);
    req.captureToken = capturePath && Boolean(bearer) && tokenMatches(sha256(bearer), config.capture?.tokenHash ?? null);
    const mcpPath = req.url.split('?')[0] === MCP_PATH;
    const mcpIn = mcpPath && Boolean(bearer) && tokenMatches(sha256(bearer), config.mcpServer?.enabled ? config.mcpServer.tokenHash : null);
    const why = denied(req);
    if (why && !((hook || reporting || mcpIn || req.captureToken) && why === 'Sign in required')) return res.status(why === 'Sign in required' ? 401 : 403).json({ error: why });
    if (req.url.split('?')[0] === HOOK_PATH && !hook) return res.status(401).json({ error: 'Bad or missing token' });
    if (reportPath && !reporting) return res.status(401).json({ error: 'Bad or missing report token' });
    if (mcpPath && !mcpIn) return res.status(401).set('www-authenticate', 'Bearer').json({ error: config.mcpServer?.enabled ? 'Bad or missing token' : 'The MCP server is off: agentmgr mcp-server --new-token turns it on' });
    if (!hook && !reporting && !mcpIn && !req.captureToken && !['GET', 'HEAD'].includes(req.method) && req.headers[CLIENT_HEADER] !== '1') {
      return res.status(403).json({ error: `Missing ${CLIENT_HEADER} header` });
    }
    next();
  });
  // Another computer's facts for a self review can run to megabytes: a year of commits.
  app.use('/api/self-review/others', express.json({ limit: '40mb' }));
  // A capture can carry photos as base64.
  app.use('/api/capture', express.json({ limit: '60mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Package root, found from its entry point (not every package exports package.json).
  const pkgDir = (name) => {
    let dir = path.dirname(require.resolve(name));
    while (!fs.existsSync(path.join(dir, 'package.json')) || JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name !== name) {
      const up = path.dirname(dir);
      if (up === dir) throw new Error(`Cannot find package root for ${name}`);
      dir = up;
    }
    return dir;
  };
  app.use('/vendor/xterm', express.static(pkgDir('@xterm/xterm')));
  app.use('/vendor/xterm-addon-fit', express.static(pkgDir('@xterm/addon-fit')));
  app.use('/vendor/marked', express.static(path.join(pkgDir('marked'), 'lib')));
  app.use('/vendor/dompurify', express.static(path.join(pkgDir('dompurify'), 'dist')));
  app.use('/vendor/mermaid', express.static(path.join(pkgDir('mermaid'), 'dist')));
  app.use('/vendor/novnc', express.static(pkgDir('@novnc/novnc')));
  // Once an update starts installing, the page this daemon serves is kept as it is: the files on disk
  // become the new version, which an open page (or one loaded before the restart) must not mix with
  // this daemon. Kept in memory (about 2 MB) until the restart; the new daemon serves the new page.
  app.use((req, res, next) => {
    if (!keptPage || !['GET', 'HEAD'].includes(req.method)) return next();
    let key;
    try {
      key = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const buf = keptPage.get(key.endsWith('/') ? `${key}index.html` : key);
    if (!buf) return next();
    res.type(path.extname(key.endsWith('/') ? 'index.html' : key) || 'html');
    res.set('Cache-Control', 'no-cache');
    return res.send(buf);
  });
  app.get('/manifest.webmanifest', (req, res, next) => {
    if (!computer.name) return next();
    res.set('Cache-Control', 'no-cache').type('application/manifest+json').send(JSON.stringify(computer.manifest(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'manifest.webmanifest'), 'utf8')))));
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const api = express.Router();
  const wrap = (fn) => async (req, res) => {
    try {
      res.json(await fn(req, res));
    } catch (err) {
      const status = err.status || 500;
      // A failure of the app's own (not a refusal it meant): in the log with where it happened and its stack.
      if (status >= 500) console.error(failureLine(req, err, status));
      res.status(status).json({ error: err.message });
    }
  };
  const fail = (status, message) => Object.assign(new Error(message), { status });
  // What the daemon is answering, named in the log if it stalls (stalls.js).
  api.use((req, _res, next) => {
    stalls.doing(`${req.method} /api${req.path}`);
    next();
  });
  // A request the page made from your own click or key (it says so; an agent's never counts).
  api.use((req, _res, next) => {
    if (req.headers['x-agentmgr-you'] && !req.headers['x-agentmgr-agent']) yourTime.touch(/^\/agents\/([^/]+)/.exec(req.path)?.[1] ?? null);
    next();
  });

  // `closing` while shutting down: it still answers until every agent is closed, then exits;
  // `closingStep` says what it is doing (a restart that waits shows it).
  api.get('/health', wrap(() => ({ ok: true, pid: process.pid, home: paths.home, claudeBin: config.claudeBin, closing, closingStep })));
  // GitHub's state and background jobs that failed, for the chip by the connection light (health.js).
  api.get('/background', wrap(() => healthView()));
  api.get('/agents', wrap(() => manager.list()));
  api.get('/org-rules', wrap(() => orgRules.view()));
  api.get('/engines', wrap(async () => {
    await localModels.view(); // the "Local model" engine is offered while a server runs here
    return listEngines(config);
  }));
  api.post(
    '/agents',
    wrap(async (req) => {
      const { intents, intent, startedBy, trying, practicing, ...opts } = req.body ?? {};
      if (opts.kind === 'assistant') throw fail(400, 'Start the assistant with POST /assistant/start');
      // With your l2 on: it runs on an attached intent file first, and the agent is not started when it cannot (l2design.js).
      if (manager.l2.settings().on && opts.attachments && !NO_REPO.has(opts.kind) && !opts.builds && !opts.reviewing && !opts.hunting) await manager.designIntent(manager.intentIn(opts.attachments));
      if (opts.autonomy) yourLevel(req);
      if (opts.skills || opts.mcp) yourAttach(req);
      const list = (Array.isArray(intents) ? intents : [intent]).map((i) => String(i ?? '').trim()).filter(Boolean);
      // Agents the assistant's own session starts: its limits apply, and they are marked as its.
      const extra = assistant.admit(req.headers['x-agentmgr-agent'], list, opts);
      if (extra.startedBy) proposed.refuseSetAside(list);
      // Your guess (calibration.js): yours only, so not on the ones the assistant starts. Checked first.
      const guess = extra.startedBy ? null : cleanGuess(opts.guess);
      let created = manager.createMany(list, { ...opts, ...extra });
      if (guess) {
        for (const a of created) manager.patch(a.id, { guess });
        created = created.map((a) => manager.view(store.get(a.id) ?? a));
      }
      // Your words only, not the snippets added to them (they would make every ask look alike).
      if (!extra.startedBy) repeats.record(created.map((a, i) => ({ text: list[i] ?? a.intent, projectKey: projectOf(store.get(a.id) ?? a).key })));
      if (extra.startedBy) {
        for (const a of created) notifier.send('assistant', a, `was started by the assistant: ${a.intent.replace(/\s+/g, ' ').slice(0, 160)}`);
      }
      return created;
    }),
  );
  api.post('/general', wrap((req) => manager.createGeneral(req.body ?? {})));
  api.get('/agents/:id/brief', wrap((req) => manager.briefFile(req.params.id)));
  // ?background=1 starts the work and returns at once (watch the agent's events for the result).
  const bg = (req) => req.query.background === '1' || req.body?.background === true;
  api.post('/agents/:id/explain', wrap((req) => (bg(req) ? manager.summarizeInBackground(req.params.id, ['explain']) : manager.explain(req.params.id))));
  // Think (lenses.js): its work reviewed with ways of thinking, aside like Explain; Send asks the agent itself.
  api.get('/lenses', wrap(() => ({ list: LENS_KEYS.map((key) => ({ key, ...LENSES[key], on: cleanLenses(manager.config.lenses).includes(key) })) })));
  api.post('/agents/:id/think', wrap((req) => manager.think(req.params.id, req.body?.lenses, { background: bg(req) })));
  api.post('/agents/:id/think/send', wrap((req) => manager.sendThinking(req.params.id, req.body?.lenses)));
  api.post('/agents/:id/insights', wrap((req) => (bg(req) ? manager.summarizeInBackground(req.params.id, ['insights']) : manager.insights(req.params.id))));
  // Kept private (private.js): yours to set and to lift, never the agent's.
  api.post('/agents/:id/private', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Whether work is kept private is decided by the person, not by an agent');
    const b = req.body ?? {};
    if (![true, false, null].includes(b.private ?? null)) throw fail(400, 'private is true (keep it private), false (allow sharing) or null (what was read)');
    return manager.setPrivate(req.params.id, { private: b.private ?? null, note: b.note ?? '' });
  }));
  // Understanding check: whether you knew the answer. Yours to say, not the agent's.
  api.post('/agents/:id/understanding/knew', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Whether you knew an answer is said by the person, not by an agent');
    return manager.understandingKnew(req.params.id, req.body?.question, req.body?.knew ?? null);
  }));
  const DOC_LIST = ['analysis', 'design', 'flow', 'proposal', 'humanai', 'estimate', 'documentation'];
  api.post('/agents/:id/humanai/answers', wrap((req) => manager.humanAiAnswers(req.params.id, req.body?.answers, { send: req.body?.send === true })));
  api.post(
    '/agents/:id/docs/:kind',
    wrap((req) => {
      const kinds = req.params.kind === 'all' ? DOC_LIST : [req.params.kind];
      if (bg(req) || kinds.length > 1) return manager.summarizeInBackground(req.params.id, kinds);
      return manager.document(req.params.id, req.params.kind);
    }),
  );
  // An update for the people who asked: its link and recipients, what was sent, and the posting itself.
  const announceView = () => ({ ...announcer.settings, slack: announceSlack()?.where ?? null, webhookUrl: publicNotify().announce.webhookUrl });
  api.get('/announce/settings', wrap(() => announceView()));
  api.put('/announce/settings', wrap((req) => {
    saveConfig({ announce: announcer.change(req.body ?? {}) });
    return announceView();
  }));
  // Where they are posted is a way out of this computer: set here only (local only, like the alerts).
  api.put('/announce/slack', wrap((req) => {
    const url = String(req.body?.webhookUrl ?? '').trim();
    if (url && !okUrl(url)) throw fail(400, 'The webhook URL must be https://…');
    saveNotify({ announce: { webhookUrl: url || null } });
    return announceView();
  }));
  // Claims check: whether an update written by itself is checked by itself too.
  api.get('/claims/settings', wrap(() => ({ auto: config.claims?.auto !== false })));
  api.put('/claims/settings', wrap((req) => {
    if (typeof req.body?.auto !== 'boolean') throw fail(400, 'auto is true or false');
    config.claims = { ...config.claims, auto: req.body.auto };
    saveConfig({ claims: config.claims });
    return { auto: config.claims.auto };
  }));
  // The sandbox (sandbox.js): the checks Agent Manager runs by itself, in a throwaway Linux machine.
  api.get('/sandbox', wrap(() => sandboxStatus(config)));
  api.put('/sandbox', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Where checks run is set by the person, not by an agent');
    saveConfig({ sandbox: patchSandbox(config, req.body ?? {}) });
    return sandboxStatus(config);
  }));
  // 4D review (fluency.js): written by itself when an agent finishes, when asked here (off by default: it costs a call).
  api.get('/fluency/settings', wrap(() => ({ auto: config.fluency?.auto === true })));
  api.put('/fluency/settings', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'How your work with agents is reviewed is set by the person, not by an agent');
    if (typeof req.body?.auto !== 'boolean') throw fail(400, 'auto is true or false');
    config.fluency = { ...config.fluency, auto: req.body.auto };
    saveConfig({ fluency: config.fluency });
    return { auto: config.fluency.auto };
  }));
  manager.on('finished', (a) => {
    if (config.fluency?.auto !== true || !a || a.hunting || a.reviewing || a.docs?.fluency?.pending) return;
    manager.summarizeInBackground(a.id, ['fluency']);
  });
  api.put('/agents/:id/announce', wrap((req) => manager.updateState(req.params.id, req.body ?? {})));
  api.post('/agents/:id/announce/publish', wrap((req) => manager.publishUpdate(req.params.id)));
  api.post('/agents/:id/announce/slack', wrap(async (req) => {
    mustBeShareable(manager.mustGet(req.params.id), 'Posting the update to Slack');
    const to = announceSlack();
    if (!to) throw fail(409, 'Slack is not set up: give a webhook for updates (agentmgr announce --webhook <url>), or set up Slack alerts');
    const text = manager.updateSlackText(req.params.id, req.body?.text ?? null);
    await sendSlack(text, to, text);
    return { ...manager.updateState(req.params.id, { sent: 'slack' }), postedTo: to.where };
  }));
  api.get('/agents/:id/specs/:name', wrap((req) => manager.specDoc(req.params.id, req.params.name)));
  // The agent's demo page, sandboxed: no access to this page's origin, and nothing loaded from elsewhere.
  api.get('/agents/:id/demo', (req, res) => {
    try {
      const html = manager.demoPage(req.params.id);
      res.set('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-modals; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:");
      res.set('X-Content-Type-Options', 'nosniff');
      res.type('html').send(html);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });
  // All of an agent's documents to Google Drive (through the Claude account's Google Drive connector).
  api.post('/agents/:id/drive', wrap((req) => manager.publishToDrive(req.params.id)));
  // The changes explained, each with its code, on the pull request: the person's click (private agents are refused).
  api.post('/agents/:id/walkthrough/post', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Posting on a pull request is for the person, not an agent');
    mustBeShareable(manager.mustGet(req.params.id), 'Posting the explanations on the pull request');
    return review.postWalkthrough(req.params.id);
  }));
  api.post('/agents/:id/scorecard/post', wrap((req) => (mustBeShareable(manager.mustGet(req.params.id), 'Posting the scorecard on the pull request'), review.postScorecard(req.params.id))));
  // Improve: its scorecard goes back to the agent; a backlog item in review is reopened with it.
  api.post(
    '/agents/:id/scorecard/improve',
    wrap((req) => {
      const id = manager.mustGet(req.params.id).id;
      const it = backlog.items().find((i) => i.agentId === id && i.status === 'review');
      return manager.improve(id, it ? { send: (note) => backlog.reopen(it.id, { note }) } : {});
    }),
  );
  api.post('/agents/:id/plan', wrap((req) => manager.startPlanning(req.params.id)));
  api.get('/agents/:id/plan-flow', wrap((req) => manager.planFlow(req.params.id)));
  api.post('/agents/:id/plan/approve', wrap((req) => manager.approvePlan(req.params.id, req.body?.note)));
  api.post('/agents/:id/plan/changes', wrap((req) => manager.requestPlanChanges(req.params.id, req.body?.note)));
  api.post('/agents/:id/plan/review', wrap((req) => manager.setPlanReview(req.params.id, req.body?.on === true)));
  // Acceptance: what done means, agreed with the person; the scorecard checks each point (acceptance.js).
  api.get('/agents/:id/acceptance', wrap((req) => manager.acceptanceOf(req.params.id)));
  // The points are the person's to agree on: an agent's own calls can read them, not set or skip them.
  const person = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'What done means is agreed by the person, not by an agent');
  };
  api.post('/agents/:id/acceptance/agree', wrap((req) => (person(req), manager.agreeAcceptance(req.params.id, req.body?.points))));
  api.post('/agents/:id/acceptance/skip', wrap((req) => (person(req), manager.skipAcceptance(req.params.id))));
  // Memo first and the prototype (memo.js): read by anyone, decided by the person.
  const decides = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'The memo and the prototype are decided by the person, not by an agent');
  };
  api.get('/agents/:id/memo', wrap((req) => manager.memos.view(req.params.id)));
  api.post('/agents/:id/memo/agree', wrap((req) => (decides(req), manager.memos.agree(req.params.id, req.body?.memo))));
  api.post('/agents/:id/memo/changes', wrap((req) => (decides(req), manager.memos.changes(req.params.id, req.body?.note))));
  api.post('/agents/:id/memo/skip', wrap((req) => (decides(req), manager.memos.skip(req.params.id))));
  api.post('/agents/:id/prototype/decide', wrap((req) => (decides(req), manager.memos.decide(req.params.id, req.body ?? {}))));
  api.post('/agents/:id/prototype/extend', wrap((req) => (decides(req), manager.memos.extend(req.params.id, req.body?.time))));
  // Behavior checks (behavior.js): read by anyone; the list, the runs (they cost model calls) and what is cut are the person's.
  const yourChecks = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Behavior checks are agreed on and run by the person, not by an agent');
  };
  api.get('/agents/:id/behavior', wrap((req) => manager.behaviors.fresh(req.params.id)));
  api.post('/agents/:id/behavior/ask', wrap((req) => (yourChecks(req), manager.behaviors.ask(req.params.id))));
  api.post('/agents/:id/behavior/off', wrap((req) => (yourChecks(req), manager.behaviors.off(req.params.id))));
  api.post('/agents/:id/behavior/agree', wrap((req) => (yourChecks(req), manager.behaviors.agree(req.params.id, req.body ?? {}))));
  api.post('/agents/:id/behavior/changes', wrap((req) => (yourChecks(req), manager.behaviors.changes(req.params.id, req.body?.note))));
  api.post('/agents/:id/behavior/run', wrap((req) => (yourChecks(req), manager.behaviors.start(req.params.id, req.body ?? {}))));
  api.post('/agents/:id/behavior/stop', wrap((req) => (yourChecks(req), manager.behaviors.stop(req.params.id))));
  api.post('/agents/:id/behavior/send', wrap((req) => (yourChecks(req), manager.behaviors.sendToAgent(req.params.id, req.body?.note))));
  api.post('/agents/:id/behavior/cut', wrap((req) => (yourChecks(req), manager.behaviors.cut(req.params.id, req.body ?? {}))));
  api.post('/agents/:id/behavior/seen', wrap((req) => (yourChecks(req), manager.behaviors.seen(req.params.id))));
  // First use (firstuse.js): read by anyone; the person has it tried, and decides what to do about it.
  const yourTry = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Having it tried as a new user is asked by the person, not by an agent');
  };
  api.get('/agents/:id/firstuse', wrap((req) => manager.firstUse.view(req.params.id)));
  api.post('/agents/:id/firstuse/run', wrap((req) => (yourTry(req), manager.firstUse.start(req.params.id, { task: req.body?.task }))));
  api.post('/agents/:id/firstuse/stop', wrap((req) => (yourTry(req), manager.firstUse.stop(req.params.id))));
  api.post('/agents/:id/firstuse/send', wrap((req) => (yourTry(req), manager.firstUse.send(req.params.id, req.body?.note))));
  api.post('/agents/:id/firstuse/seen', wrap((req) => (yourTry(req), manager.firstUse.seen(req.params.id, { accept: req.body?.accept === true }))));
  api.post('/agents/:id/firstuse/auto', wrap((req) => (yourTry(req), manager.firstUse.setAuto(req.params.id, req.body?.on === true))));
  // Outcome proof (outcome.js): what is measured, read before and after it ships. Yours to agree on.
  api.get('/agents/:id/outcome', wrap((req) => outcomes.view(req.params.id)));
  api.put('/agents/:id/outcome', wrap((req) => (person(req), outcomes.agree(req.params.id, req.body ?? {}))));
  api.delete('/agents/:id/outcome', wrap((req) => (person(req), outcomes.remove(req.params.id))));
  api.post('/agents/:id/outcome/measure', wrap(async (req) => (person(req), outcomes.measure(req.params.id, ['baseline', 'after'].includes(req.body?.which) ? req.body.which : null))));
  api.get('/outcomes', wrap(() => outcomes.summary()));
  // Traceability (traceability.js): request → what done means → code and tests → checks → pull request → outcome.
  api.get(
    '/agents/:id/traceability',
    wrap(async (req) => {
      const a = manager.mustGet(req.params.id);
      const p = manager.proof.forScore(a);
      const files = await review.get(a.id).then((d) => (d?.files ?? []).map((f) => f.path ?? f), () => []);
      const c = chainOf({ agent: a, trace: traceOf(a, p.entries, p.rerun), files, prs: Object.values(a.prs ?? {}), issue: manager.issueOf(a), outcome: outcomes.view(a.id) });
      return req.query.format === 'md' ? { markdown: chainMarkdown(c) } : c;
    }),
  );
  // Signed work records (signedrecord.js): read by anyone; made, trusted and put on a pull request by the person.
  const yourRecords = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Signed work records are made and shared by the person, not by an agent');
    return req.body ?? {};
  };
  api.get('/signed', wrap((req) => ({ ...signed.view(), records: signed.list().slice(0, Math.min(Number(req.query.last) || 20, 500)) })));
  api.put('/signed', wrap((req) => signed.set(yourRecords(req))));
  api.get('/signed/check', wrap(() => signed.checkLog()));
  api.post('/signed/key', wrap((req) => (yourRecords(req), signed.newKey())));
  api.post('/signed/trust', wrap((req) => signed.trust(yourRecords(req))));
  api.delete('/signed/trust/:name', wrap((req) => (yourRecords(req), signed.untrust(req.params.name))));
  api.get('/signed/:number', wrap((req) => signed.get(req.params.number)));
  api.get('/agents/:id/signed', wrap((req) => signed.of(req.params.id)));
  api.post('/agents/:id/signed', wrap(async (req) => (yourRecords(req), await signed.make(manager.mustGet(req.params.id).id), signed.of(req.params.id))));
  api.post('/agents/:id/signed/post', wrap((req) => signed.post(req.params.id, yourRecords(req).number)));
  // Proof (proof.js): what the agent recorded of its checks. Running the commands again is the
  // person's call: they were written by the agent, and here they run without its permission prompts.
  api.get('/agents/:id/proof', wrap((req) => {
    const v = manager.proof.view(req.params.id);
    return req.query.format === 'md' ? { markdown: proofMarkdown(v) } : v;
  }));
  api.post('/agents/:id/proof/run', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Running the proof again is asked by the person, not by an agent');
    return manager.proof.rerun(req.params.id);
  }));
  // Looks (look.js): an agent checks its own page in a headless Chrome, for itself only; the
  // screenshots go on its pull request when the person asks.
  api.post('/agents/:id/look', wrap((req) => {
    const by = req.headers['x-agentmgr-agent'];
    const a = manager.mustGet(req.params.id);
    if (by && by !== a.id) throw fail(403, "An agent looks at its own pages, not another agent's");
    const { url, steps, label, before, phone, full, device, video, flag, flagVia } = req.body ?? {};
    return manager.looks.look(a.id, { url, steps, label, before, phone, full, device, video, flag, flagVia });
  }));
  api.get('/agents/:id/looks', wrap((req) => {
    const a = manager.mustGet(req.params.id);
    return { list: manager.looks.list(a.id), summary: a.looks ?? null, pr: a.looksPr ?? null, canPr: Object.values(a.prs ?? {}).some((p) => p.state === 'OPEN' && /github\.com/.test(p.url ?? '')) };
  }));
  api.get('/agents/:id/looks/:file', (req, res) => {
    try {
      res.type(req.params.file.endsWith('.webm') ? 'video/webm' : 'image/png').sendFile(manager.looks.file(manager.mustGet(req.params.id).id, req.params.file));
    } catch (e) {
      res.status(e.status ?? 500).json({ error: e.message });
    }
  });
  api.post('/agents/:id/looks/pr', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'What goes on the pull request is the person\'s call, not an agent\'s');
    return manager.looks.toPr(req.params.id, { run: git.run, gh: ghBin() });
  }));
  // The vault (vault.js): secrets agents ask for by name and the person gives. A value is read
  // only by the agent it is allowed for, on this computer; giving, allowing and removing is the person's.
  const yoursOnly = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `${what} is the person's to do, not an agent's`);
  };
  api.post('/agents/:id/secrets/request', wrap((req) => {
    const a = manager.mustGet(req.params.id);
    const by = req.headers['x-agentmgr-agent'];
    if (by && by !== a.id) throw fail(403, 'An agent asks for its own secrets');
    return manager.askSecret(a.id, req.body?.name, req.body?.why);
  }));
  api.get('/agents/:id/secrets/:name', wrap((req) => {
    const a = manager.mustGet(req.params.id);
    if (req.headers['x-agentmgr-agent'] !== a.id || req.remote) throw fail(403, 'A secret is read only by the agent it is allowed for, on this computer');
    return { value: manager.vault.read(req.params.name, a.id, projectOf(a).key) };
  }));
  api.post('/agents/:id/secrets/:name/answer', wrap((req) => (yoursOnly(req, 'Giving a secret'), manager.answerSecret(req.params.id, req.params.name, { value: req.body?.value || null, allow: req.body?.allow }))));
  // The system design (systemdesign.js): the person writes it; AI critiques; changes become proposed work.
  const designAsk = (prompt) => manager.oneShot(null, prompt, { engine: engineOf(config.explain?.engine ?? 'claude'), model: config.explain?.model ?? null, timeoutMs: 180_000 });
  manager.systems = new SystemDesigns({ ask: config.design?.ai === false ? null : designAsk, log: (m) => console.log(`[agentmgr] ${m}`) });
  const projectFor = (ref) => {
    const p = manager.resolveProject(ref);
    if (!p) throw fail(404, `No project "${ref}"`);
    return p;
  };
  api.get('/systems/:project', wrap((req) => {
    const p = projectFor(req.params.project);
    return { ...manager.systems.view(p.key, p.name), shortcut: p.shortcut, history: manager.systems.versions(p.key) };
  }));
  api.put('/systems/:project', wrap(async (req) => {
    yoursOnly(req, 'Writing the system design');
    const p = projectFor(req.params.project);
    const v = await manager.systems.save(p.key, p.name, req.body?.markdown, { thinkingMs: req.body?.thinkingMs });
    focus.addThinking(req.body?.thinkingMs);
    return { ...v, shortcut: p.shortcut };
  }));
  api.get('/systems/:project/versions/:i', wrap((req) => manager.systems.version(projectFor(req.params.project).key, req.params.i)));
  api.post('/systems/:project/critique', wrap((req) => (yoursOnly(req, 'Asking for a critique'), manager.systems.critique(projectFor(req.params.project).key, projectFor(req.params.project).name))));
  api.post('/systems/:project/proposal', wrap((req) => {
    yoursOnly(req, 'Turning the design into work');
    const p = projectFor(req.params.project);
    const items = manager.systems.takeProposal(p.key, req.body?.picks);
    return items.length ? backlog.add(items.map((i) => i.intent), { project: p.shortcut }) : [];
  }));
  api.get('/agents/:id/drift', wrap((req) => {
    const a = manager.mustGet(req.params.id);
    const d = manager.systems.read(projectOf(a).key);
    if (!d?.markdown || !a.workdir) return { found: [], line: null, design: Boolean(d?.markdown) };
    const found = driftIn(a.workdir, manager.systems.view(projectOf(a).key, '').parts, Object.keys(manager.changeSets.get(a.id)?.files ?? {}));
    return { found, line: driftLine(found), design: true };
  }));
  // Focus blocks: only judgement reaches you; the rest waits.
  api.get('/focus', wrap(() => focus.view()));
  api.post('/focus', wrap((req) => (yoursOnly(req, 'Starting a focus block'), focus.start({ minutes: req.body?.minutes, why: req.body?.why }))));
  api.delete('/focus', wrap((req) => (yoursOnly(req, 'Ending a focus block'), focus.stop())));
  // Cloud runs (cloud.js): set up, started and continued by the person.
  api.get('/cloud/runs', wrap(() => cloud.list()));
  api.get('/cloud/status/:project', wrap((req) => cloud.status(req.params.project)));
  api.post('/cloud/setup/:project', wrap((req) => (yoursOnly(req, 'Setting up cloud runs'), cloud.setup(req.params.project))));
  api.post('/cloud/update/:project', wrap((req) => (yoursOnly(req, 'Updating the cloud workflow'), cloud.update(req.params.project))));
  api.get('/cloud/runs/:id/looks/:file', (req, res) => {
    try {
      res.type(req.params.file.endsWith('.webm') ? 'video/webm' : 'image/png').sendFile(cloud.lookFile(req.params.id, req.params.file));
    } catch (e) {
      res.status(e.status ?? 500).json({ error: e.message });
    }
  });
  api.post('/cloud/runs', wrap((req) => (yoursOnly(req, 'Starting a cloud run'), cloud.start(req.body?.project, req.body?.intent, { base: req.body?.base ?? '' }))));
  api.post('/cloud/runs/:id/continue', wrap((req) => (yoursOnly(req, 'Continuing a cloud run'), cloud.continueHere(req.params.id))));
  api.post('/agents/:id/cloud', wrap((req) => (yoursOnly(req, 'Moving an agent to the cloud'), cloud.move(req.params.id, { force: req.body?.force === true }))));
  api.post('/cloud/runs/:id/seen', wrap((req) => cloud.seen(req.params.id)));
  // Agents from Slack (slackbot.js): the tokens, the people allowed and the default project.
  api.get('/slackbot', wrap(() => slackbot.view()));
  api.put('/slackbot', wrap((req) => (yoursOnly(req, 'Setting up Slack'), slackbot.change(req.body ?? {}))));
  api.post('/agents/:id/talk', wrap((req) => (yoursOnly(req, 'Talking to an agent'), manager.talk(req.params.id, req.body?.text))));
  api.get('/vault', wrap(() => ({ secrets: manager.vault.list(), kept: manager.vault.store.kind })));
  api.put('/vault/:name', wrap((req) => (yoursOnly(req, 'Setting a secret'), manager.vault.set(req.params.name, req.body?.value))));
  api.delete('/vault/:name', wrap((req) => (yoursOnly(req, 'Removing a secret'), manager.vault.remove(req.params.name))));
  api.post('/vault/:name/revoke', wrap((req) => (yoursOnly(req, 'Taking back a secret'), manager.vault.revoke(req.params.name, { agent: req.body?.agent ?? null, project: req.body?.project ?? null }))));
  // Requirement trace (trace.js): each point of what done means, followed to the scorecard's finding and the recorded checks.
  api.get('/agents/:id/trace', wrap((req) => {
    const a = manager.mustGet(req.params.id);
    const p = manager.proof.forScore(a);
    const t = traceOf(a, p.entries, p.rerun);
    return req.query.format === 'md' ? { markdown: traceMarkdown(a.name, t) } : t;
  }));
  // The conversation as messages (conversation.js): its end, a page before it, or what was added since.
  api.get('/agents/:id/conversation', wrap((req) => {
    const { before, from, seen } = Object.fromEntries(Object.entries(req.query).filter(([, v]) => typeof v === 'string'));
    return conversation(manager.mustGet(req.params.id), { before, from, seen, appSaid: store.data.appSaid ?? [] });
  }));
  // Timeline (timeline.js): the asks closed and pull requests, dated, from its start to now.
  api.get('/agents/:id/timeline', wrap(async (req) => {
    const a = manager.mustGet(req.params.id);
    const rt = manager.runtimes.get(a.id);
    const tl = await timelineOf(a, { busy: Boolean(rt?.pty && rt.busy) });
    return req.query.format === 'md' ? { markdown: timelineMarkdown(tl) } : tl;
  }));
  // Test the tests (mutate.js): changed lines broken one at a time, the tests run on each. The
  // person's call only: it runs commands here and changes the agent's files for a moment.
  api.get('/agents/:id/breaks', wrap(async (req) => {
    const v = await manager.mutate.view(req.params.id);
    return req.query.format === 'md' ? { markdown: breaksMarkdown(v) } : v;
  }));
  api.post('/agents/:id/breaks/run', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Testing the tests is asked by the person, not by an agent');
    return manager.mutate.start(req.params.id, { command: req.body?.command, max: req.body?.max });
  }));
  api.post('/agents/:id/breaks/send', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Testing the tests is asked by the person, not by an agent');
    return manager.mutate.send(req.params.id);
  }));
  // Autonomy (autonomy.js): the default level and the models its calls run on; one agent's level;
  // and what was done for the person: seen ("ack"), or an answer changed to their own ("correct").
  api.get('/autonomy', wrap(() => autonomy.status()));
  api.put('/autonomy', wrap((req) => {
    yourLevel(req);
    saveConfig({ autonomy: autonomy.change(req.body ?? {}) });
    return autonomy.status();
  }));
  api.post('/agents/:id/autonomy', wrap((req) => (yourLevel(req), autonomy.setLevel(req.params.id, req.body?.level))));
  api.post('/agents/:id/autonomy/ack', wrap((req) => (yourLevel(req), autonomy.ack(req.params.id, String(req.body?.entry ?? '')))));
  api.post('/agents/:id/autonomy/correct', wrap((req) => (yourLevel(req), autonomy.correct(req.params.id, String(req.body?.entry ?? ''), req.body?.text))));
  // Ground rules: the person's own rules for every session (groundrules.js). Agents can read them, not change them.
  // Snippets (snippets.js): saved text added to new agents' requests. With ?project, ?repo or ?dir,
  // each says whether it goes in by itself for that project (New agent ticks those).
  api.get('/snippets', wrap((req) => {
    const { project, repo, dir } = req.query;
    const entry = project ? manager.resolveProject(project) : null;
    const info = entry ? { key: entry.key, name: entry.name, shortcut: entry.shortcut } : project || repo || dir ? manager.projectInfo({ kind: 'task', project: project || null, repo: repo || null, requestedDir: dir ? expandHome(String(dir)) : null }) : null;
    return { list: manager.snippets.list().map((x) => ({ ...x, on: info ? forProject(x, info) : x.when === 'always' })), project: info?.name ?? null };
  }));
  const yoursSnippets = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Snippets are set by the person, not by an agent');
  };
  api.post('/snippets', wrap((req) => (yoursSnippets(req), manager.snippets.save(req.body ?? {}))));
  api.put('/snippets/:id', wrap((req) => (yoursSnippets(req), manager.snippets.save(req.body ?? {}, req.params.id))));
  api.delete('/snippets/:id', wrap((req) => (yoursSnippets(req), manager.snippets.remove(req.params.id))));
  api.get('/ground-rules', wrap(() => manager.groundRules.view()));
  api.put('/ground-rules', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Ground rules are set by the person, not by an agent');
    const b = req.body ?? {};
    return manager.setGroundRules(b.rules ?? b.text ?? '', { tell: b.tell === true });
  }));
  api.post('/agents/:id/handoff', wrap((req) => manager.maybeHandoff(manager.mustGet(req.params.id).id, { force: true })));
  // ---------------------------------------------------------- studio: files and editor
  api.get('/agents/:id/files', wrap((req) => studio.list(req.params.id, req.query.dir ?? '')));
  api.post('/agents/:id/files', wrap((req) => studio.create(req.params.id, req.body?.path, req.body?.type)));
  api.post('/agents/:id/files/rename', wrap((req) => studio.rename(req.params.id, req.body?.from, req.body?.to)));
  api.get('/agents/:id/file', wrap((req) => studio.read(req.params.id, req.query.path)));
  api.put('/agents/:id/file', wrap((req) => studio.write(req.params.id, req.body?.path, req.body?.content, { mtimeMs: req.body?.mtimeMs ?? null, force: Boolean(req.body?.force) })));
  api.delete('/agents/:id/file', wrap((req) => studio.remove(req.params.id, req.query.path)));
  api.get('/agents/:id/file/original', wrap((req) => studio.original(req.params.id, req.query.path)));
  api.get('/agents/:id/search', wrap((req) => studio.search(req.params.id, req.query.q)));
  // Opening VS Code or Cursor happens on this computer, so only from it.
  api.get('/editors', wrap(() => studio.editors()));
  api.post('/agents/:id/open-in', wrap((req) => studio.openIn(req.params.id, req.body?.editor, req.body?.path ?? null)));
  // Files (files.js): this computer's folders, to send it a file and fetch one. As far as its
  // terminal reaches, and allowed where that is.
  const files = new Files();
  const filesAllowed = () => manager.plugins.check('terminal.open', { agent: null, kind: 'machine' });
  api.get('/machine/files', wrap((req) => (filesAllowed(), files.list(req.query.dir, { hidden: req.query.hidden === '1' }))));
  api.post(
    '/machine/files',
    express.raw({ type: () => true, limit: '250mb' }),
    wrap((req) => {
      filesAllowed();
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw fail(400, 'Empty file');
      return files.save(req.query.name, req.body, req.query.dir || null);
    }),
  );
  api.get('/machine/file', async (req, res) => {
    try {
      filesAllowed();
      const f = await files.file(req.query.path);
      res.download(f.path, f.name, { dotfiles: 'allow' });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });
  // The machine terminal: shells in the home folder, not tied to an agent (Open Terminal).
  api.get('/machine/shells', wrap(() => ({ shells: manager.shellNumbers(MACHINE), home: os.homedir() })));
  api.post('/machine/shell/new', wrap(() => ({ n: manager.nextShellNumber(MACHINE) })));
  api.post('/machine/shell/close', wrap((req) => manager.closeShell(MACHINE, req.body?.n ? Number(req.body.n) : undefined)));
  api.post('/machine/shell/drop', wrap((req) => manager.dropShell(MACHINE, Number(req.body?.n) || 1)));
  api.post('/agents/:id/shell/close', wrap((req) => manager.closeShell(req.params.id, req.body?.n ? Number(req.body.n) : undefined)));
  api.post('/agents/:id/shell/new', wrap((req) => ({ n: manager.nextShellNumber(manager.mustGet(req.params.id).id) })));
  api.post('/agents/:id/shell/drop', wrap((req) => manager.dropShell(req.params.id, Number(req.body?.n) || 1)));
  // A file attached before its agent exists (New agents, Ask). Raw body, name in the query.
  api.post(
    '/uploads',
    express.raw({ type: () => true, limit: '50mb' }),
    wrap((req) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw fail(400, 'Empty file');
      return manager.stageUpload(req.query.name, req.body);
    }),
  );
  // Raw file body; the name comes in the query. Returns the saved path to paste into a terminal.
  api.post(
    '/agents/:id/upload',
    express.raw({ type: () => true, limit: '50mb' }),
    wrap((req) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw fail(400, 'Empty file');
      return manager.saveUpload(req.params.id, req.query.name, req.body);
    }),
  );
  api.get(
    '/agents/:id',
    wrap((req) => {
      const agent = manager.get(req.params.id);
      if (!agent) throw fail(404, `No agent matches "${req.params.id}"`);
      return agent;
    }),
  );
  api.patch('/agents/:id', wrap((req) => {
    if ('autonomy' in (req.body ?? {})) yourLevel(req);
    return manager.update(req.params.id, req.body ?? {});
  }));
  api.post('/agents/:id/browsers', wrap((req) => manager.addBrowser(req.params.id, req.body?.url, { mode: req.body?.mode })));
  api.patch(
    '/agents/:id/browsers/:n',
    wrap(async (req) => {
      const n = Number(req.params.n);
      const tab = manager.setBrowser(req.params.id, n, req.body?.url, { mode: req.body?.mode });
      // A live tab that is open goes there now; one that isn't opens there next time.
      if (req.body?.url !== undefined && live.tabs.has(live.key(req.params.id, n))) await live.navigate(req.params.id, n, tab.url).catch(() => {});
      return tab;
    }),
  );
  api.delete(
    '/agents/:id/browsers/:n',
    wrap(async (req) => {
      await live.close(req.params.id, Number(req.params.n));
      return manager.dropBrowser(req.params.id, Number(req.params.n));
    }),
  );

  // Live browser tabs: a real browser on this machine, streamed (see livebrowser.js).
  api.get('/browser', wrap(() => live.status()));
  const liveArgs = (req) => {
    const agent = manager.mustGet(req.params.id);
    const n = Number(req.params.n);
    if (!(agent.browsers ?? []).some((t) => t.n === n)) throw fail(404, `No browser tab ${n}`);
    return [agent.id, n];
  };
  api.post('/agents/:id/browsers/:n/live/input', wrap(async (req) => ({ ok: true, ...(await live.input(...liveArgs(req), req.body?.events)) })));
  api.post('/agents/:id/browsers/:n/live/resize', wrap(async (req) => (await live.resize(...liveArgs(req), req.body ?? {}), { ok: true })));
  api.post('/agents/:id/browsers/:n/live/go', wrap(async (req) => (await live.go(...liveArgs(req), String(req.body?.where ?? '')), { ok: true })));
  api.get('/agents/:id/browsers/:n/live/selection', wrap((req) => live.selection(...liveArgs(req))));
  api.get('/agents/:id/browsers/:n/live/stream', async (req, res) => {
    let args;
    try {
      args = liveArgs(req);
    } catch (err) {
      return res.status(err.status ?? 400).json({ error: err.message });
    }
    const tab = manager.mustGet(args[0]).browsers.find((t) => t.n === args[1]);
    const write = sse(req, res);
    // Frames are big: while the connection is backed up, keep only the newest and send it after.
    let held = null;
    res.on('drain', () => {
      if (held) write(held);
      held = null;
    });
    const client = {
      audio: req.query.audio === '1', // this viewer wants the page's sound
      send: (msg) => {
        if (msg.t === 'frame' && res.writableNeedDrain) held = msg;
        else write(msg);
      },
    };
    let detach = null;
    req.on('close', () => detach?.());
    try {
      const q = req.query;
      detach = await live.view(args[0], args[1], tab.url, client, q.width ? { width: q.width, height: q.height, mobile: q.mobile, scale: q.scale } : undefined);
      if (req.destroyed) detach();
    } catch (err) {
      write({ t: 'error', error: err.message });
      res.end();
    }
  });
  // Claude Code sessions started in a terminal, continued here.
  api.get('/sessions/scan', wrap((req) => manager.scanSessions({ days: req.query.days })));
  api.post('/sessions/import', wrap((req) => manager.importSessions(req.body?.sessions, { start: req.body?.start !== false, copy: Boolean(req.body?.copy) })));
  api.get('/agents/:id/local-urls', wrap((req) => manager.localUrls(req.params.id)));
  // Preview: what this agent's work can be looked at on now (what its session, shells and lane listen
  // on), and the addresses its terminals printed. The page opens the first in a browser tab.
  api.get('/agents/:id/preview', wrap(async (req) => {
    const a = manager.mustGet(req.params.id);
    const settings = laneSettings(config);
    const [procs, listening] = await Promise.all([processes(), listeners()]);
    const ports = previewPorts({ roots: manager.sessionPids(a.id), lane: settings.enabled ? laneOf(a.lane, settings) : null, procs, listeners: listening, skip: [port, remotePort].filter(Boolean) });
    const seen = manager.localUrls(a.id).filter((u) => !ports.some((p) => u.replace(/\/$/, '') === p.url));
    return { listening: ports, seen };
  }));
  // Share links (share.js): public addresses to an agent's pages, made and stopped by the person only.
  // An agent's open pull requests, which a link can be posted on.
  const openPrs = (agentId) => Object.values(manager.get(agentId)?.prs ?? {}).filter((p) => p.url && p.source !== 'mentioned' && (!p.state || p.state === 'OPEN'));
  api.get('/shares', wrap((req) => shares.list(req.query.agent ? String(req.query.agent) : null).map((s) => ({ ...s, openPr: openPrs(s.agentId)[0]?.url ?? null }))));
  api.post('/agents/:id/share', wrap(async (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'A public link is made by the person, not by an agent');
    const a = manager.mustGet(req.params.id);
    if ([port, remotePort].includes(Number(req.body?.port))) throw fail(400, "That is Agent Manager's own port: it is never shared");
    return shares.create({ agentId: a.id, agentName: a.name, port: req.body?.port, minutes: req.body?.minutes });
  }));
  // The agent's work, read-only (workshare.js): a page of its own behind the same kind of link.
  api.post('/agents/:id/share/work', wrap(async (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'A public link is made by the person, not by an agent');
    const a = manager.mustGet(req.params.id);
    mustBeShareable(a, 'Sharing the work');
    // The vault's values, hidden wherever they show up (read once: the keychain is slow to ask).
    const secrets = manager.vault.list().map((v) => manager.vault.store.get(v.name)).filter(Boolean);
    const snapshot = async () => {
      const cur = manager.mustGet(a.id);
      mustBeShareable(cur, 'Showing the work'); // marked private after the link was made
      const said = search.filesOf(cur).filter((f) => !f.sub).flatMap((f) => search.entriesOf(f));
      const changes = cur.workdir ? await review.get(cur.id).catch(() => null) : null;
      return workSnapshot({ agent: cur, project: manager.projectInfo(cur)?.name ?? null, brief: manager.briefFile(cur.id).markdown ?? '', said, changes, secrets });
    };
    await snapshot(); // fails here, not on the first visit
    return shares.create({ agentId: a.id, agentName: a.name, minutes: req.body?.minutes, page: await servePage(snapshot) });
  }));
  // Post a live link on the agent's pull request: the person's click.
  api.post('/shares/:id/post', wrap(async (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'A link is posted by the person, not by an agent');
    const s = shares.list().find((x) => x.id === req.params.id);
    if (!s) throw fail(404, 'No such link (it may have ended already)');
    const a = manager.mustGet(s.agentId);
    const open = openPrs(a.id);
    const pr = req.body?.pr ? open.find((p) => p.url === req.body.pr) : open[0];
    if (!pr) throw fail(409, `${a.name} has no open pull request to post it on`);
    return shares.post(s.id, pr.url);
  }));
  // A stack of pull requests from one agent's change: planned, checked and opened by the person only.
  const stackAsk = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `A stack is ${what} by the person, not by an agent`);
    return req.body ?? {};
  };
  api.post('/agents/:id/stack/plan', wrap((req) => (stackAsk(req, 'planned'), stacks.plan(req.params.id))));
  api.put('/agents/:id/stack', wrap((req) => stacks.edit(req.params.id, stackAsk(req, 'changed').parts)));
  api.post('/agents/:id/stack/check', wrap((req) => stacks.check(req.params.id, stackAsk(req, 'checked').command)));
  api.post('/agents/:id/stack/open', wrap((req) => {
    const b = stackAsk(req, 'opened');
    return stacks.openStack(req.params.id, { replace: b.replace === true, anyway: b.anyway === true });
  }));
  // Every open part on the landing train: merged bottom first, each after the one below (train.js waits).
  api.post('/agents/:id/stack/land', wrap((req) => {
    stackAsk(req, 'landed');
    const a = manager.mustGet(req.params.id);
    if (a.stack?.state !== 'opened') throw fail(409, 'Its change is not open as a stack');
    const open = a.stack.parts.filter((p) => p.url && Object.values(a.prs ?? {}).some((x) => x.url === p.url && x.state === 'OPEN'));
    if (!open.length) throw fail(409, 'No part is open');
    for (const p of open) train.add(a.id, p.url);
    return train.view();
  }));
  api.post('/agents/:id/stack/update', wrap((req) => (stackAsk(req, 'updated'), stacks.update(req.params.id))));
  api.delete('/agents/:id/stack', wrap((req) => (stackAsk(req, 'discarded'), stacks.discard(req.params.id))));
  // Notes from a shared page: sent to the agent or dismissed, by the person only.
  const notesFor = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `Notes from a shared page are ${what} by the person, not by an agent`);
    return Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
  };
  api.post('/agents/:id/page-notes/send', wrap((req) => {
    const ids = notesFor(req, 'sent');
    const a = manager.mustGet(req.params.id);
    const live = shares.list(a.id).find((x) => x.kind === 'page');
    return pageNotes.send(a.id, ids, { url: live ? `http://localhost:${live.port}` : null });
  }));
  api.post('/agents/:id/page-notes/dismiss', wrap((req) => pageNotes.dismiss(req.params.id, notesFor(req, 'dismissed'))));
  api.delete('/shares/:id', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'A public link is stopped by the person, not by an agent');
    return shares.stop(req.params.id);
  }));
  // A CLI's sign-in link: opened in a real browser window; its callback finished on this machine.
  api.post('/agents/:id/signin', wrap((req) => manager.addSignIn(req.params.id, req.body?.url)));
  api.post('/agents/:id/signin/finish', wrap((req) => manager.finishSignIn(req.params.id, req.body?.url)));
  api.post('/agents/:id/signin/dismiss', wrap((req) => manager.dismissSignIn(req.params.id)));
  // Where a browser tab loads an address: directly on this computer, through a relay from another device.
  api.post(
    '/preview',
    wrap(async (req) => {
      if (!req.remote) return { src: parseUrl(req.body?.url).href };
      return { src: await previews.frameUrl(req.body?.url, req.headers.host) };
    }),
  );

  api.delete(
    '/agents/:id',
    wrap((req) => manager.remove(req.params.id, { deleteWorkspace: req.query.deleteWorkspace === '1' })),
  );
  api.post('/agents/:id/start', wrap((req) => manager.start(req.params.id, req.body ?? {})));
  api.post('/agents/:id/stop', wrap((req) => manager.stop(req.params.id)));
  api.post('/agents/:id/extras', wrap((req) => (yourAttach(req), manager.addExtras(req.params.id, req.body ?? {}))));
  api.delete('/agents/:id/extras/:kind/:name', wrap((req) => (yourAttach(req), manager.removeExtra(req.params.id, req.params.kind, req.params.name))));
  api.post('/agents/close-all', wrap((req) => manager.closeAll({ working: Boolean(req.body?.working) })));
  api.post('/agents/:id/reminder', wrap((req) => manager.remind(req.params.id, req.body?.action)));
  api.post('/agents/:id/desktop', wrap((req) => manager.openInDesktop(req.params.id)));
  api.post('/agents/:id/refresh', wrap((req) => manager.refresh(req.params.id, { withPrs: true })));
  api.post('/agents/:id/links', wrap((req) => manager.addLink(req.params.id, req.body ?? {})));
  api.delete('/agents/:id/links', wrap((req) => manager.removeLink(req.params.id, req.query)));
  api.post('/flush', wrap(() => manager.flush()));

  // ---------------------------------------------------------- alerts: Slack, and the phone through ntfy (local only)
  const okUrl = (u) => /^https:\/\/[\w.-]+\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u);
  api.get('/notify', wrap(() => ({ ...publicNotify(), workflow: isWorkflowUrl(loadNotify().slack.webhookUrl), recent: notifier.log, judge: judgeAlerts() })));
  const judgeAlerts = () => (manager.judge.enabled ? { digestMin: manager.judge.settings.digestMin, pending: notifier.digest.length } : null);
  api.post(
    '/notify',
    wrap((req) => {
      const b = req.body ?? {};
      const slack = {};
      if (b.webhookUrl !== undefined) {
        if (b.webhookUrl && !okUrl(b.webhookUrl)) throw fail(400, 'The webhook URL must be https://…');
        slack.webhookUrl = b.webhookUrl || null;
      }
      if (b.botToken !== undefined) slack.botToken = b.botToken || null;
      if (b.channel !== undefined) slack.channel = b.channel || null;
      const patch = { slack };
      // The phone, through ntfy: `create` makes a topic nobody can guess; an empty topic turns it off.
      const p = b.phone && typeof b.phone === 'object' ? b.phone : null;
      if (p) {
        patch.phone = {};
        if (p.server !== undefined) {
          const server = String(p.server || 'https://ntfy.sh').replace(/\/+$/, '');
          if (!/^https:\/\/[\w.-]+(:\d+)?(\/|$)/.test(server) && !okUrl(`${server}/`)) throw fail(400, 'The ntfy server must be https://…');
          patch.phone.server = server;
        }
        if (p.topic !== undefined) {
          if (p.topic && !/^[\w-]{1,64}$/.test(p.topic)) throw fail(400, 'A topic is up to 64 letters, digits, - and _');
          patch.phone.topic = p.topic || null;
        }
        if (p.token !== undefined) patch.phone.token = p.token || null;
        if (p.create && !patch.phone.topic) patch.phone.topic = loadNotify().phone.topic ?? newTopic();
      }
      for (const k of ['enabled', 'skipWhenWatching', 'includeIntent']) if (typeof b[k] === 'boolean') patch[k] = b[k];
      for (const k of ['needsInputDelaySec', 'waitingDelaySec']) if (Number(b[k]) >= 0) patch[k] = Number(b[k]);
      if (b.events && typeof b.events === 'object') patch.events = b.events;
      const next = saveNotify(patch);
      // Configuring Slack or the phone for the first time turns alerts on.
      if (b.enabled === undefined && (slack.webhookUrl || (slack.botToken && (b.channel ?? next.slack.channel)) || patch.phone?.topic)) saveNotify({ enabled: true });
      return { ...publicNotify(), recent: notifier.log };
    }),
  );
  api.post(
    '/notify/test',
    wrap(async () => {
      await sendAlert(':wave: Test from AI Agent Manager: alerts will arrive here when an agent needs you.', loadNotify());
      return { ok: true };
    }),
  );

  // ---------------------------------------------------------- notifications on your devices (Web Push)
  // Not local-only: a signed-in phone turns them on for itself, which is the point.
  api.get('/push', wrap(() => ({ publicKey: devices.publicKey(), devices: devices.list(), alertsOn: loadNotify().enabled })));
  api.post(
    '/push/devices',
    wrap((req) => {
      personOnly(req, 'Turning on notifications');
      const dev = devices.add(req.body?.subscription, { name: req.body?.name, ua: req.headers['user-agent'] });
      // A device asked for alerts: they go out (an explicit "Alerts on" left off stays a choice made in Alerts).
      if (!loadNotify().enabled && !publicNotify().slackConfigured && !loadNotify().phone.topic) saveNotify({ enabled: true });
      return { device: dev, alertsOn: loadNotify().enabled };
    }),
  );
  api.delete('/push/devices/:id', wrap((req) => (personOnly(req, 'Removing a device'), devices.remove(req.params.id))));
  api.post(
    '/push/devices/:id/test',
    wrap(async (req) => {
      personOnly(req, 'Sending a test');
      return devices.sendAll({ title: 'AI Agent Manager', body: 'Test: alerts will arrive here when an agent needs you.', url: '/', tag: 'test' }, { only: req.params.id });
    }),
  );

  // ---------------------------------------------------------- project shortcuts
  api.get('/projects', wrap(() => manager.listProjects()));
  api.post('/projects', wrap((req) => manager.addProject(req.body ?? {})));
  api.patch('/projects/:ref', wrap((req) => {
    // A setup command runs on this computer by itself: only the person sets it.
    if (req.headers['x-agentmgr-agent'] && ['setup', 'spare', 'network'].some((k) => k in (req.body ?? {}))) throw fail(403, "A project's setup and network limits are the person's to set, not an agent's");
    return manager.updateProject(req.params.ref, req.body ?? {});
  }));
  api.delete('/projects/:ref', wrap((req) => manager.removeProject(req.params.ref)));

  // ---------------------------------------------------------- backlog
  api.get('/backlog', wrap(() => backlog.view()));
  api.post(
    '/backlog',
    wrap((req) => {
      const { items, item, ...opts } = req.body ?? {};
      if (opts.skills || opts.mcp) yourAttach(req);
      if (opts.autonomy) {
        yourLevel(req);
        opts.autonomy = parseLevel(opts.autonomy);
        if (!opts.autonomy) throw fail(400, `autonomy is one of ${AUTONOMY_LEVELS.join(', ')}`);
      }
      const added = backlog.add(Array.isArray(items) ? items : [item], opts);
      repeats.record(added.map((it) => ({ text: it.title, projectKey: it.projectKey })));
      return added;
    }),
  );
  // Everything waiting on the user: live prompts, agents' questions, stuck agents, overlaps.
  api.get('/inbox', wrap(() => manager.inbox()));
  // Approval rules learned from your answers (src/rules.js): allowed per repo, and suggestions.
  const ruleArgs = (req) => {
    const { repo, rule } = req.body ?? {};
    if (typeof repo !== 'string' || typeof rule !== 'string') throw Object.assign(new Error('repo and rule are required'), { status: 400 });
    return [repo, rule];
  };
  api.get('/rules', wrap(() => manager.rules.view()));
  api.post('/rules/accept', wrap((req) => (manager.rules.accept(...ruleArgs(req)), manager.applyRules(), manager.rules.view())));
  api.post('/rules/dismiss', wrap((req) => (manager.rules.dismiss(...ruleArgs(req)), manager.rules.view())));
  api.post('/rules/remove', wrap((req) => (manager.rules.remove(...ruleArgs(req)), manager.rules.view())));
  api.post('/agents/:id/tell', wrap((req) => manager.tell(req.params.id, req.body?.text)));
  // Reverse engineer: a target and what to understand (or a follow-up), or `build` to build our own from the report; the report is /specs/reverse.
  api.post('/agents/:id/reverse', wrap((req) => manager.reverse(req.params.id, { target: req.body?.target, question: req.body?.question, build: req.body?.build ?? null })));
  // Whether REA is registered with Claude Code for this agent's folder (read from Claude Code's files; nothing is run).
  api.get('/agents/:id/reverse/rea', wrap((req) => reaStatus(manager.mustGet(req.params.id).workdir ?? null)));
  // Security audit: what to audit (nothing: the whole project) or a follow-up, or `fix` to fix the report's findings; the report is /specs/security.
  api.post('/agents/:id/security', wrap((req) => manager.security(req.params.id, { question: req.body?.question, fix: req.body?.fix ?? null })));
  // Debug: what to debug (or a follow-up), or `fix` to apply the report's fixes; the report is /specs/debug.
  api.post('/agents/:id/debug', wrap((req) => manager.debug(req.params.id, { question: req.body?.question, fix: req.body?.fix ?? null })));
  api.post('/agents/:id/answer', wrap((req) => manager.answerQuestion(req.params.id, req.body?.question, req.body?.text)));
  api.post('/agents/:id/prompt-key', wrap((req) => manager.answerPrompt(req.params.id, String(req.body?.key ?? ''))));
  api.post('/agents/:id/stuck/dismiss', wrap((req) => manager.dismissStuck(req.params.id, req.body?.key)));
  api.post('/agents/:id/stuck/nudge', wrap((req) => manager.nudge(req.params.id, req.body?.key, req.body?.text)));
  // The AI judge: what it read on an idle screen, and its review of finished work.
  api.post('/agents/:id/conflicts/dismiss', wrap((req) => manager.dismissConflict(req.params.id, req.body?.with)));
  api.post('/agents/:id/waiting/answer', wrap((req) => manager.answerWaiting(req.params.id, req.body?.text)));
  api.post('/agents/:id/waiting/dismiss', wrap((req) => manager.dismissWaiting(req.params.id)));
  api.post('/agents/:id/review', wrap((req) => manager.requestReview(req.params.id, { force: true })));
  api.post('/agents/:id/review/ack', wrap((req) => manager.ackReview(req.params.id, req.body?.action)));
  api.get('/about', wrap(() => ({ ...about({ port, config: { home: paths.home, claudeBin: config.claudeBin } }), closing: closing ? closingStep : null })));
  api.get('/about/latest', wrap(() => latestRelease()));
  api.get('/history', wrap(() => historyView()));
  // What you call this computer, to tell its Agent Manager from your others (computer.js).
  api.get('/computer', wrap(() => computer.view()));
  api.put('/computer', wrap((req) => (personOnly(req, 'Naming this computer'), computer.change(req.body ?? {}))));
  api.get('/me', wrap(async (req) => ({ ...(await identity()), remote: Boolean(req.remote) })));
  // The agents in the middle of a turn (not waiting or stopped): a restart would cut it off.
  const working = () => store.list().filter((a) => manager.runtimes.get(a.id)?.pty && manager.runtimes.get(a.id).busy).map((a) => ({ id: a.id, name: a.name }));
  const workingWhy = (w) => `${w.length === 1 ? `${w[0].name} is` : `${w.length} agents are`} working`;
  // A restart asked from the app while an agent works needs `force` (the page's "Restart anyway").
  const unlessWorking = (req) => {
    const w = working();
    if (w.length && req.body?.force !== true) throw fail(409, `${workingWhy(w)}; restarting now interrupts ${w.length === 1 ? 'it' : 'them'}`);
  };
  // Updating runs npm or git here and restarts the daemon, so only from this computer.
  api.get('/update', wrap(() => ({ ...updates.status(), working: working() })));
  api.post('/update/check', wrap(async () => (await updates.refresh(), updates.status())));
  api.post('/update', wrap((req) => (req.body?.restart !== false && unlessWorking(req), updates.apply({ restartAfter: req.body?.restart !== false, beforeInstall: keepPage, by: req.body?.by === 'terminal' ? 'terminal' : 'app' }))));
  // Updating by itself (update.js): the restart waits until no agent is working.
  updates.startAuto({
    beforeInstall: keepPage,
    quiet: () => {
      const w = working();
      return w.length ? { ok: false, why: workingWhy(w) } : { ok: true };
    },
  });
  const personOnly = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `${what} is the person's to do, not an agent's`);
  };
  api.post('/restart', wrap((req) => (personOnly(req, 'Restarting Agent Manager'), unlessWorking(req), updates.restartNow())));
  // Why it is slow: the stalls lately, and a CPU profile of the next few seconds (stalls.js).
  api.get('/diagnostics', wrap(() => ({ pid: process.pid, uptimeSec: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576), stalls: stalls.view() })));
  api.post(
    '/diagnostics/profile',
    wrap((req) => (personOnly(req, 'Profiling Agent Manager'), cpuProfile({ seconds: req.body?.seconds, dir: path.join(paths.home, 'profiles'), root: path.resolve(fileURLToPath(new URL('..', import.meta.url))) + '/' }))),
  );
  // The engines' own versions (Claude Code, Codex…) and updating one the way it was installed.
  api.get('/engines/versions', wrap((req) => engineUpdates.list({ fresh: req.query.fresh === '1' })));
  api.post('/engines/:id/update', wrap((req) => (personOnly(req, 'Updating an engine'), engineUpdates.update(req.params.id))));
  api.put(
    '/update',
    wrap((req) => {
      const b = req.body ?? {};
      if ('check' in b || !('auto' in b)) saveConfig({ updates: updates.setCheck(b.check !== false) });
      if ('auto' in b) saveConfig({ updates: updates.setAuto(b.auto === true) });
      return updates.status();
    }),
  );
  api.get('/judge', wrap(() => manager.judge.status()));
  // On or off for this daemon, kept in config.json. The judge spends calls on your own engine plan.
  api.put('/judge', wrap((req) => {
    const enabled = Boolean(req.body?.enabled);
    manager.config.judge = { ...manager.config.judge, enabled };
    saveConfig({ judge: { enabled } });
    return manager.judge.status();
  }));
  api.post('/agents/:id/conflicts/warn', wrap((req) => manager.warnConflict(req.params.id, req.body?.with)));
  api.post('/agents/:id/checkpoint', wrap(async (req) => {
    const id = manager.mustGet(req.params.id).id;
    manager.lastCheckpointTry?.delete(id); // on demand: skip the throttle
    await manager.checkpoint(id);
    return manager.get(id);
  }));
  api.get('/agents/:id/changes', wrap((req) => review.get(req.params.id)));
  api.post('/agents/:id/changes/comments', wrap((req) => review.comment(req.params.id, req.body ?? {})));
  api.post('/agents/:id/changes/commit', wrap((req) => review.commit(req.params.id, req.body ?? {})));
  api.post('/agents/:id/changes/pr', wrap((req) => review.pr(req.params.id, req.body ?? {})));
  // Done but no pull request: commit what's left, push and open one, titled after the issue or request.
  api.post('/agents/:id/ship', wrap((req) => shipAgent(req.params.id, { title: req.body?.title })));
  // Review rounds before a pull request (prereview.js).
  api.get('/prereview', wrap(() => preReview.view()));
  api.put('/prereview', wrap((req) => {
    saveConfig({ preReview: preReview.change(req.body ?? {}) });
    return preReview.view();
  }));
  api.post('/agents/:id/prereview', wrap((req) => preReview.start(req.params.id)));
  api.post('/agents/:id/prereview/again', wrap((req) => preReview.again(req.params.id)));
  api.post('/agents/:id/prereview/open', wrap((req) => preReview.open(req.params.id)));
  api.delete('/agents/:id/prereview', wrap((req) => preReview.stop(req.params.id)));
  api.post('/agents/:id/fork', wrap((req) => manager.fork(req.params.id, req.body ?? {})));
  api.post('/agents/:id/continue-on', wrap((req) => manager.continueOn(req.params.id, { engine: req.body?.engine })));

  api.get('/races', wrap(() => races.list()));
  // Attachments: copied once to a shared folder and listed in the request every attempt gets.
  // One intent file (intentspec.js) read once for all the agents a team or race starts.
  // With your l2 on, it runs on the file first, and one it cannot run on is refused (l2design.js).
  const withFiles = async ({ attachments, ...body } = {}) => ({ ...body, intentSpec: (await manager.designIntent(manager.intentIn(attachments))) ?? undefined, intent: manager.withSharedAttachments(body.intent, attachments) });
  api.post('/races', wrap(async (req) => races.create(await withFiles(req.body ?? {}))));
  // Try the other path: the path it weighed and did not take, raced against the one it took (races.js).
  api.post('/agents/:id/try-path', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Another path is tried when the person asks, not an agent');
    return races.tryPath(req.params.id, req.body?.path);
  }));
  api.get('/races/:id', wrap((req) => races.view(req.params.id)));
  api.post('/races/:id/tests', wrap((req) => races.runTests(req.params.id, req.body ?? {})));
  api.get('/races/:id/diff/:agent', wrap((req) => races.diff(req.params.id, req.params.agent)));
  api.post('/races/:id/pick', wrap((req) => races.pick(req.params.id, req.body?.agent, { cleanup: Boolean(req.body?.cleanup) })));
  api.delete('/races/:id', wrap((req) => races.remove(req.params.id)));

  // Clean up old agents: the strategy and days (kept in config.json), what a run would do, run now.
  api.get('/assistant', wrap(() => assistant.status()));
  api.put('/assistant', wrap((req) => {
    const next = assistant.update(req.body ?? {});
    saveConfig({ assistant: next });
    return assistant.status();
  }));
  api.post('/assistant/start', wrap(() => assistant.start()));
  api.post('/assistant/pause', wrap(() => assistant.pause()));
  api.post('/assistant/check', wrap(() => assistant.check()));
  api.get('/triggers', wrap(() => triggers.view()));
  api.put('/triggers', wrap((req) => {
    const { saved, token } = triggers.update(req.body ?? {});
    saveConfig({ triggers: saved });
    return { ...triggers.view(), ...(token ? { token } : {}) };
  }));
  api.post('/triggers/poll', wrap(async () => ({ ...(await triggers.poll()), ...triggers.view() })));
  api.post('/hooks/agents', wrap((req) => triggers.hook(req.body ?? {})));
  // For a company: its model gateway, outgoing webhooks and the MCP server's token. The person's to set; an agent can't.
  const yourSetting = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `${what} is set by the person, not by an agent`);
  };
  api.get('/gateway', wrap((req) => (yourSetting(req, 'The model gateway'), gatewayView(gatewaySettings(config.modelGateway), vaultSecret))));
  api.put('/gateway', wrap((req) => {
    yourSetting(req, 'The model gateway');
    const body = req.body ?? {};
    const next = body.off ? null : gatewaySettings({ claude: body.claude ?? null, codex: body.codex ?? null });
    if (next && !next.claude && !next.codex) throw fail(400, 'Give claude, codex or both; or off');
    // Replaced whole, not merged with what was there.
    config.modelGateway = next ? { claude: next.claude, codex: next.codex } : undefined;
    saveConfig({ modelGateway: null });
    if (next) saveConfig({ modelGateway: config.modelGateway });
    const r = useGateway();
    return { ...gatewayView(gatewaySettings(config.modelGateway), vaultSecret), applied: r.vars, note: next ? 'Agents and sessions started from now on use it; running ones keep what they started with.' : 'Off: agents started from now on use Claude Code and Codex as they are set up here.' };
  }));
  // A one-word answer through the gateway: the address, the key and the model work.
  api.post('/gateway/test', wrap(async (req) => {
    yourSetting(req, 'Testing the model gateway');
    const t0 = Date.now();
    const text = await manager.oneShot(null, 'Reply with the single word OK and nothing else.', { ...manager.writerFor({ engine: 'claude' }), timeoutMs: 120_000 });
    return { ok: /\bOK\b/i.test(String(text)), answer: String(text ?? '').trim().slice(0, 300), ms: Date.now() - t0, vars: gatewayView(gatewaySettings(config.modelGateway), vaultSecret).vars };
  }));
  api.get('/webhooks/out', wrap((req) => (yourSetting(req, 'Outgoing webhooks'), outHooks.list())));
  api.post('/webhooks/out', wrap((req) => (yourSetting(req, 'Outgoing webhooks'), outHooks.add(req.body ?? {}))));
  api.patch('/webhooks/out/:id', wrap((req) => (yourSetting(req, 'Outgoing webhooks'), outHooks.change(req.params.id, req.body ?? {}))));
  api.delete('/webhooks/out/:id', wrap((req) => (yourSetting(req, 'Outgoing webhooks'), outHooks.remove(req.params.id))));
  api.post('/webhooks/out/:id/test', wrap((req) => (yourSetting(req, 'Outgoing webhooks'), outHooks.test(req.params.id))));
  api.put('/webhooks/out-hosts', wrap((req) => {
    yourSetting(req, 'Outgoing webhooks');
    const hosts = (Array.isArray(req.body?.hosts) ? req.body.hosts : []).map((h) => String(h).trim().toLowerCase()).filter((h) => /^\.?[a-z0-9.-]+$/.test(h));
    outHooks.settings.allowedHosts = [...new Set(hosts)];
    saveConfig({ webhooks: config.webhooks });
    return outHooks.list();
  }));
  // Capture from anywhere (capture.js). Yours: an agent can't capture into your backlog. A Shortcut
  // asks for ?reply=text and shows the one line that comes back.
  const yourCapture = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Capturing is for the person, not an agent');
  };
  const captureReply = (req, res, fn) => {
    try {
      const r = fn();
      if (req.query.reply === 'text') return res.type('text/plain').send(r.message);
      res.json(r);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(failureLine(req, e, status));
      if (req.query.reply === 'text') return res.status(status).type('text/plain').send(`Not captured: ${e.message}`);
      res.status(status).json({ error: e.message });
    }
  };
  const stagedOnly = (list) => {
    const dir = path.join(paths.uploads, 'staged') + path.sep;
    return (Array.isArray(list) ? list : []).map(String).filter((f) => path.resolve(f).startsWith(dir) && fs.existsSync(f));
  };
  api.post('/capture', (req, res) =>
    captureReply(req, res, () => {
      yourCapture(req);
      const b = req.body ?? {};
      const files = [...stagedOnly(b.attachments), ...(Array.isArray(b.files) ? b.files : []).filter((f) => f?.data).map((f) => manager.stageUpload(f.name || 'capture.bin', Buffer.from(String(f.data), 'base64')).path)];
      return capture.take({ text: b.text, url: b.url, project: b.project, action: b.action, priority: b.priority, name: b.name, files });
    }),
  );
  // One file as the body (what a Shortcut's Share Sheet input sends): text and links are read as words, the rest attached.
  api.post('/capture/file', express.raw({ type: () => true, limit: '250mb' }), (req, res) =>
    captureReply(req, res, () => {
      yourCapture(req);
      const q = req.query;
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const name = String(q.name || '').trim();
      let text = String(q.text ?? '');
      const files = [];
      if (buf.length && looksLikeText(buf, { name, type: req.headers['content-type'] ?? '' })) text = [text, buf.toString('utf8').slice(0, 8000)].filter((x) => x.trim()).join('\n');
      else if (buf.length) {
        const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/heic': '.heic', 'video/quicktime': '.mov', 'video/mp4': '.mp4', 'application/pdf': '.pdf' }[String(req.headers['content-type'] ?? '').split(';')[0]] ?? '';
        files.push(manager.stageUpload(name || `capture${ext || '.bin'}`, buf).path);
      }
      return capture.take({ text, project: q.project, action: q.action, priority: q.priority != null ? Number(q.priority) : undefined, name: q.title, files });
    }),
  );
  // The bugs dashboard (bugboard.js): anyone here can read it; its scope, fixing a bug and making it in Jira are the person's.
  const yourBugBoard = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `${what} is for the person, not an agent`);
  };
  api.get('/bugboard', wrap((req) => bugBoard.view({ fresh: req.query.fresh === '1' })));
  api.get('/bugboard/markdown', wrap(async () => ({ markdown: await bugBoard.markdown() })));
  api.put('/bugboard/settings', wrap((req) => (yourBugBoard(req, 'Changing the bugs dashboard'), bugBoard.change(req.body ?? {}))));
  api.post('/bugboard/fix', wrap((req) => (yourBugBoard(req, 'Handing a bug to an agent'), bugBoard.fix(req.body ?? {}))));
  api.post('/bugboard/jira', wrap(async (req) => (yourBugBoard(req, 'Making a dashboard in Jira'), bugBoard.createInJira(req.body ?? {}))));
  api.get('/capture/settings', wrap((req) => (yourCapture(req), capture.view())));
  api.put('/capture/settings', wrap((req) => (yourCapture(req), capture.setDefaults(req.body ?? {}))));
  api.post('/capture/token', wrap((req) => {
    yourCapture(req);
    return { token: capture.newToken(), ...capture.view() };
  }));
  api.delete('/capture/token', wrap((req) => (yourCapture(req), capture.dropToken())));
  api.get('/mcp-server', wrap(() => ({ enabled: Boolean(config.mcpServer?.enabled && config.mcpServer?.tokenHash), url: `http://127.0.0.1:${port}${MCP_PATH}`, since: config.mcpServer?.createdAt ?? null, tools: TOOL_NAMES })));
  // A new token turns it on (an old one stops working); shown once, only its hash is kept.
  api.post('/mcp-server/token', wrap((req) => {
    yourSetting(req, 'The MCP server');
    const token = `amcp_${crypto.randomBytes(24).toString('base64url')}`;
    config.mcpServer = { enabled: true, tokenHash: sha256(token), createdAt: new Date().toISOString() };
    saveConfig({ mcpServer: config.mcpServer });
    return { token, url: `http://127.0.0.1:${port}${MCP_PATH}` };
  }));
  api.delete('/mcp-server/token', wrap((req) => {
    yourSetting(req, 'The MCP server');
    config.mcpServer = { enabled: false, tokenHash: null, createdAt: null };
    saveConfig({ mcpServer: config.mcpServer });
    return { enabled: false };
  }));
  api.get('/agents/:id/memory', wrap((req) => memory.read(req.params.id)));
  api.put('/agents/:id/memory', wrap((req) => memory.write(req.params.id, req.body?.text)));
  api.get('/agents/:id/side', wrap((req) => sideChat.thread(req.params.id)));
  api.post('/agents/:id/side', wrap((req) => (personOnly(req, 'Asking on the side'), sideChat.askAbout(req.params.id, req.body?.text, { mode: req.body?.mode }))));
  api.post('/agents/:id/side/settle', wrap((req) => (personOnly(req, 'Settling the design'), sideChat.settle(req.params.id, { choice: req.body?.choice, note: req.body?.note, build: req.body?.build === true }))));
  // An Aikido scan: background or in the agent's session (the person's to start); "wait" also for an agent scanning its own work.
  // Which Aikido server a scan of this agent uses: its own (where it is set up), or Aikido's from npm.
  api.get(
    '/agents/:id/aikido',
    wrap((req) => {
      const s = aikidoServerFor(manager.mustGet(req.params.id));
      return { server: s ? { name: s.name, source: s.source, remote: Boolean(s.url) } : null, vaultKey: Boolean(vaultSecret('AIKIDO_API_KEY')) };
    }),
  );
  api.post(
    '/agents/:id/aikido',
    wrap((req) => {
      const mode = req.body?.mode ?? 'background';
      const caller = req.headers['x-agentmgr-agent'];
      if (caller && !(mode === 'wait' && manager.mustGet(req.params.id).id === manager.mustGet(caller).id)) throw fail(403, 'An agent may only run an Aikido scan of its own work');
      return sideChat.aikido(req.params.id, { mode });
    }),
  );
  // Models scan of the agent's repository: in the background (the side panel) or waited for (the CLI).
  api.post('/agents/:id/models-scan', wrap((req) => (personOnly(req, 'A models scan'), sideChat.modelsScan(req.params.id, { wait: req.body?.wait === true, advise: req.body?.advise !== false }))));
  api.post('/agents/:id/models-scan/tasks', wrap((req) => (personOnly(req, 'Adding tasks from a models scan'), sideChat.modelsTasks(req.params.id, { turn: req.body?.turn, ids: req.body?.ids }))));
  api.post('/agents/:id/side/build', wrap((req) => (personOnly(req, 'Building the settled design'), sideChat.build(req.params.id))));
  api.post('/agents/:id/side/draft', wrap((req) => (personOnly(req, 'Drafting a message for the agent'), sideChat.draft(req.params.id))));
  api.post('/agents/:id/side/send', wrap((req) => (personOnly(req, 'Sending to the agent from the side conversation'), sideChat.send(req.params.id, req.body?.text))));
  api.delete('/agents/:id/side', wrap((req) => (personOnly(req, 'Clearing the side conversation'), sideChat.clear(req.params.id))));
  api.post('/agents/:id/memory/tidy', wrap((req) => (personOnly(req, 'Tidying the repo memory'), memory.tidy(req.params.id))));
  api.post('/agents/:id/learn', wrap((req) => memory.learn(req.params.id, req.body?.text, { by: req.headers['x-agentmgr-agent'] ? undefined : 'you' })));
  // The agent builder (agentkit agents built from a task, each developed in an agent session
  // working in its folder): build, change, test, run, package, download. Agents started here
  // report to this daemon (runs, cost, approvals).
  const sessions = {
    create: (opts) => manager.create({ ...opts, worktree: false }),
    get: (id) => {
      const a = manager.get(id);
      return a ? manager.view(a) : null;
    },
    tell: (id, text) => manager.tell(id, text),
    stop: (id) => manager.stop(id).catch(() => {}),
  };
  const builder = new Builder({ sessions, oneShot: (prompt) => manager.oneShot(null, prompt, { ...manager.writerFor({}), timeoutMs: 300_000 }), reportEnv: () => ({ AGENTKIT_REPORT_URL: `http://127.0.0.1:${port}`, AGENTKIT_REPORT_TOKEN: reports.reportToken() }) });
  api.post('/agentkit/report', wrap((req) => reports.report(req.body ?? {})));
  api.get('/agentkit/agents', wrap(() => reports.list()));
  api.post('/agentkit/agents/:key/approvals/:id', wrap((req) => reports.decide(req.params.key, req.params.id, req.body?.allow === true, req.device ? `${req.device.name ?? 'a signed-in device'}` : 'you')));
  api.delete('/agentkit/agents/:key', wrap((req) => reports.forget(req.params.key)));
  // What an agent elsewhere needs to report here (this computer only: it shows the token).
  api.get('/agentkit/connect', wrap(() => ({ token: reports.reportToken(), local: `http://127.0.0.1:${port}`, remote: remoteServer ? remote.remoteUrls(remotePort).map((u) => u.url) : [], cert: remoteServer ? remote.certificateFingerprint() : null })));
  api.get('/builder', wrap(() => builder.list()));
  api.post('/builder', wrap((req) => builder.design({ task: req.body?.task, engine: req.body?.engine || 'claude', name: req.body?.name || undefined, attachments: req.body?.attachments, permissionMode: req.body?.permissionMode || undefined, model: req.body?.model || undefined })));
  api.post('/builder/:name/change', wrap((req) => builder.change(req.params.name, req.body?.text)));
  api.get('/builder/:name', wrap((req) => builder.view(req.params.name)));
  api.put('/builder/:name', wrap((req) => builder.update(req.params.name, req.body ?? {})));
  api.post('/builder/:name/test', wrap((req) => {
    builder.test(req.params.name).catch(() => {}); // in the background; the view says when it's done
    return new Promise((r) => setTimeout(() => r(builder.view(req.params.name)), 50));
  }));
  api.post('/builder/:name/package', wrap((req) => {
    builder.package(req.params.name, req.body?.platform || undefined).catch(() => {}); // checks first, then builds in the background
    return new Promise((r) => setTimeout(() => r(builder.view(req.params.name)), 50));
  }));
  api.get('/builder/:name/executable/:platform', (req, res) => {
    let file;
    try {
      file = builder.executable(req.params.name, req.params.platform);
    } catch (e) {
      return res.status(e.status ?? 500).json({ error: e.message });
    }
    res.download(file, path.basename(file));
  });
  api.post('/builder/:name/start', wrap((req) => builder.start(req.params.name)));
  api.post('/builder/:name/stop', wrap((req) => builder.stop(req.params.name)));
  api.delete('/builder/:name', wrap((req) => builder.remove(req.params.name)));
  // The agent's folder as a .tar.gz (its own files; not its runs, memory or log).
  api.get('/builder/:name/download', (req, res) => {
    let dir;
    try {
      dir = builder.view(req.params.name).dir;
    } catch (e) {
      return res.status(e.status ?? 500).json({ error: e.message });
    }
    res.setHeader('content-type', 'application/gzip');
    res.setHeader('content-disposition', `attachment; filename="${req.params.name}.tar.gz"`);
    const tar = spawn('tar', ['-czf', '-', '--exclude', '.agentkit', '--exclude', 'agent.log', '--exclude', 'build.json', '--exclude', 'work', '--exclude', 'dist', '-C', path.dirname(dir), path.basename(dir)]);
    tar.stdout.pipe(res);
    tar.on('error', () => res.end());
  });
  // Isolation: Docker, the agent image, the Claude token for containers, and the default for new agents.
  let buildError = null;
  const isolationView = async ({ fresh = false } = {}) => ({ ...(await (fresh ? dockerStatus(config) : dockerStatusCached(config))), building: isBuilding(), buildError, hasClaudeToken: Boolean(claudeToken()), engines: [...CONTAINER_ENGINES], default: config.isolation?.default ?? null });
  api.get('/isolation', wrap(() => isolationView()));
  api.post(
    '/isolation/build',
    wrap(async () => {
      buildError = null;
      buildImage(config).catch((err) => (buildError = err.message));
      return isolationView({ fresh: true });
    }),
  );
  api.put('/isolation/token', wrap(async (req) => (saveSecrets({ claudeOauthToken: String(req.body?.token ?? '').trim() || null }), isolationView())));
  api.put(
    '/isolation/default',
    wrap(async (req) => {
      const value = req.body?.container ? 'container' : null;
      config.isolation = { ...config.isolation, default: value };
      saveConfig({ isolation: config.isolation });
      return isolationView();
    }),
  );
  // Jira: the site and API token used to show an issue's summary for agents created from its link.
  api.get('/jira', wrap(() => jiraView()));
  // Whether the saved settings work: how many open issues are yours, or why Jira can't be used.
  api.get(
    '/jira/check',
    wrap(async () => {
      const view = jiraView();
      if (!view.site || !view.hasToken) return { assigned: null, problem: 'Add the site and API token first' };
      const mine = await assignedIssues({ timeoutMs: 8000 });
      return { assigned: mine ? mine.length : null, problem: mine ? null : jiraProblem()?.reason ?? 'Jira could not be reached' };
    }),
  );
  api.put(
    '/jira',
    wrap(async (req) => {
      const view = saveJira(req.body ?? {});
      // Agents already created from links get their summaries now (in the background).
      manager.refreshSynopses().catch(() => {});
      // Tried at once, so Settings can say whether it works: how many issues are yours, or why not.
      const mine = view.site && view.hasToken ? await assignedIssues({ timeoutMs: 8000 }) : null;
      return { ...view, assigned: mine ? mine.length : null, problem: view.site && view.hasToken && !mine ? jiraProblem()?.reason ?? 'Jira could not be reached' : null };
    }),
  );
  // Start at login: the login service (launchd or systemd) that brings the daemon back after a reboot.
  const serviceSupported = ['darwin', 'linux'].includes(process.platform);
  const serviceView = async () => ({ supported: serviceSupported, ...(serviceSupported ? await service.status().catch(() => ({ installed: false, loaded: false })) : { installed: false, loaded: false }) });
  api.get('/service', wrap(serviceView));
  api.put(
    '/service',
    wrap(async (req) => {
      if (!serviceSupported) throw fail(400, `Start at login isn't supported on ${process.platform}`);
      // Installing loads it; its own copy finds this daemon running and exits cleanly (no restart),
      // so it takes over at the next login.
      const res = req.body?.enabled === true ? await service.install() : await service.uninstall();
      return { ...(await serviceView()), note: res.note ?? null };
    }),
  );
  // The first-run checklist: what is set up, and what this machine is missing.
  api.get('/setup', wrap(async () => {
    const checks = (await doctor().catch(() => [])).filter((c) => c.status === 'fail' || c.status === 'warn').filter((c) => c.name !== 'Daemon');
    const agentsNow = store.list();
    return {
      checks,
      steps: {
        agent: agentsNow.some((a) => !NO_REPO_KINDS.has(a.kind)),
        alerts: Boolean(loadNotify().enabled),
        assistant: agentsNow.some((a) => a.kind === 'assistant') || Boolean(config.triggers?.github?.enabled || config.triggers?.webhook?.enabled),
        remote: Boolean(remote.loadSettings().enabled),
        budget: Boolean(config.budgets?.perAgentUsd || config.budgets?.perDayUsd),
        // Only where it can be set up (macOS, Linux); elsewhere there's nothing to do.
        service: serviceSupported ? Boolean((await service.status().catch(() => ({}))).installed) : true,
      },
    };
  }));
  api.get('/playbooks', wrap(() => playbooks.list()));
  // Saving a playbook can answer a repeated-request suggestion.
  const withRepeats = (fn) => (req) => {
    const out = fn(req);
    repeats.changed();
    return out;
  };
  api.post('/playbooks', wrap(withRepeats((req) => playbooks.create(req.body ?? {}))));
  api.put('/playbooks/:id', wrap(withRepeats((req) => playbooks.update(req.params.id, req.body ?? {}))));
  api.delete('/playbooks/:id', wrap(withRepeats((req) => playbooks.remove(req.params.id))));
  api.get('/repeats', wrap(() => repeats.view()));
  api.post('/repeats/dismiss', wrap((req) => repeats.dismiss(String(req.body?.key ?? ''))));
  api.post('/playbooks/:id/run', wrap((req) => playbooks.run(req.params.id, { vars: req.body?.vars ?? {} })));
  // Read first (readfirst.js): finished work waiting for review, the pieces that need reading most first.
  // At a glance: every agent on one line, grouped by what it needs from you (public/glance.js).
  api.get('/glance', wrap((req) => {
    const g = glance(store.list().map((a) => manager.view(a)));
    return { ...g, line: glanceLine(g), markdown: glanceMarkdown(g, { all: req.query.all === '1' }) };
  }));
  // Scope fence: allow an area it changes outside its task, or pull it back (fence.js).
  api.post('/agents/:id/fence', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'What is in scope is said by the person, not by an agent');
    return manager.setFence(req.params.id, req.body ?? {});
  }));
  // Your calibration: your guesses at the start against what happened (calibration.js).
  // The Read first level is gone once the work is reviewed: it is kept with the guess first.
  const keepActual = (v) => {
    if (v?.guess && v.readFirst && v.guess.actual?.review !== v.readFirst.level) manager.patch(v.id, { guess: { ...v.guess, actual: { review: v.readFirst.level } } });
  };
  api.put('/agents/:id/guess', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'A guess is yours, not an agent\'s');
    const a = manager.mustGet(req.params.id);
    const guess = cleanGuess(req.body ?? {});
    manager.patch(a.id, { guess: guess ? { ...guess, ...(a.guess?.actual ? { actual: a.guess.actual } : {}) } : null });
    return manager.view(manager.get(a.id));
  }));
  api.get('/calibration', wrap((req) => {
    const views = store.list().map((a) => manager.view(a));
    for (const v of views) keepActual(v);
    const c = calibration(store.list().map((a) => manager.view(a)));
    return { ...c, lines: calibrationLines(c), ...(req.query.format === 'md' ? { markdown: calibrationMarkdown(c) } : {}) };
  }));
  // Why is this line here: the moment in the agent's conversation that wrote it (blame.js).
  api.get('/agents/:id/why', wrap((req) => {
    const b = manager.whyLine(req.params.id, { file: req.query.file, line: req.query.line, text: req.query.text });
    return req.query.format === 'md' ? { ...b, markdown: blameMarkdown(b, { file: b.file, lineNo: b.line, line: b.text }) } : b;
  }));
  // Its self-review: the first-principles checklist it wrote, each answer set against what the app measured (public/checklist.js).
  api.get('/agents/:id/checklist', wrap((req) => {
    const v = manager.view(manager.mustGet(req.params.id));
    return { name: v.name, checklist: v.checklist, ...(req.query.format === 'md' ? { markdown: checklistMarkdown(v.checklist, v.name) } : {}) };
  }));
  // Send the answers that say no, and the ones the facts contradict, back to the agent. The person's call.
  api.post('/agents/:id/checklist/send', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Sending a self-review back is for the person, not an agent');
    return manager.sendChecklist(req.params.id);
  }));
  api.get('/read-first', wrap((req) => {
    const items = readQueue(store.list(), (a) => manager.view(a));
    return req.query.format === 'md' ? { markdown: queueMarkdown(items) } : { items };
  }));
  // Reviewed: the person has read it, so it leaves the queue until the agent changes its brief again. `olderThanDays` marks every one finished longer ago.
  api.post('/read-first/reviewed', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Whether work was reviewed is said by the person, not by an agent');
    const b = req.body ?? {};
    const at = new Date().toISOString();
    let ids = [];
    if (b.agent) ids = [manager.mustGet(b.agent).id];
    else if (Number(b.olderThanDays) > 0) ids = readQueue(store.list(), (a) => manager.view(a)).filter((i) => Date.parse(i.finishedAt) < Date.now() - Number(b.olderThanDays) * 86_400_000).map((i) => i.agentId);
    else throw fail(400, 'Give agent, or olderThanDays');
    for (const id of ids) {
      keepActual(manager.view(manager.get(id)));
      manager.patch(id, { reviewed: b.reviewed === false ? null : { at } });
    }
    return { marked: ids.length, items: readQueue(store.list(), (a) => manager.view(a)) };
  }));
  // Weekly summary (weekly.js): a week's work and achievements on one page, for management. A draft: nothing is sent.
  api.get('/weekly', wrap((req) => weekly.report({ kind: String(req.query.kind ?? 'week'), current: req.query.current === '1' })));
  api.post('/weekly/save', wrap((req) => weekly.save({ kind: String(req.body?.kind ?? 'week'), current: req.body?.current === true })));
  // Search (search.js): a word or phrase in every agent's conversations and record, closed agents too.
  api.get('/search', wrap((req) => search.query(String(req.query.q ?? ''), { agent: req.query.agent ? manager.mustGet(String(req.query.agent)).id : null, project: req.query.project ? String(req.query.project) : null })));
  // Self review (selfreview.js): your inputs, the review for a period, a first draft worded on your engine,
  // and facts exported from or added from another computer. Nothing is sent to anyone.
  api.get('/self-review', wrap(() => selfReview.view()));
  api.put('/self-review/settings', wrap((req) => selfReview.change(req.body ?? {})));
  api.get('/self-review/report', wrap(async (req) => (await worklog.record().catch(() => {}), selfReview.report(String(req.query.period ?? '')))));
  api.post('/self-review/draft', wrap((req) => selfReview.write(String(req.body?.period ?? ''))));
  api.delete('/self-review/draft', wrap((req) => selfReview.forget(String(req.query.period ?? ''))));
  api.post('/self-review/save', wrap((req) => selfReview.save(String(req.body?.period ?? ''))));
  api.get('/self-review/facts', wrap((req) => selfReview.localFacts(String(req.query.period ?? ''))));
  api.post('/self-review/others', wrap((req) => selfReview.addImport(req.body)));
  api.delete('/self-review/others/:machine', wrap((req) => selfReview.removeImport(req.params.machine)));
  // Reminders toward the next level: a gap to close by a date, shown in Today when it comes.
  api.post('/self-review/reminders', wrap((req) => ({ reminders: selfReview.remind(req.body ?? {}) })));
  api.post('/self-review/reminders/:id', wrap((req) => ({ reminders: selfReview.setReminder(req.params.id, req.body ?? {}) })));
  api.delete('/self-review/reminders/:id', wrap((req) => ({ reminders: selfReview.removeReminder(req.params.id) })));
  api.get('/worklog', wrap(async (req) => (await worklog.record(), worklog.view({ days: Number(req.query.days ?? 30) || 0 }))));
  api.get('/worklog/summary', wrap(async (req) => {
    await worklog.record();
    return { markdown: summaryMarkdown(worklog.view({ days: Number(req.query.days ?? 30) || 0 }), { who: await me }) };
  }));
  for (const [name, which] of [['worklog.csv', 'events'], ['worklog-weekly.csv', 'weekly']]) {
    api.get(`/worklog/${name}`, async (req, res) => {
      await worklog.record().catch(() => {});
      const file = worklog.files[which];
      if (!fs.existsSync(file)) return res.status(404).json({ error: 'Nothing recorded yet' });
      res.download(file, name);
    });
  }
  api.get('/your-time', wrap((req) => {
    const days = req.query.days === undefined ? 30 : Math.max(0, Math.min(365, Math.floor(Number(req.query.days)) || 0));
    // Thinking: focus blocks and time in the design space (focus.js).
    return { ...yourTime.view({ days }), thinkingMs: focus.thinkingMs(days || 1) };
  }));
  api.get('/stats', wrap((req) => {
    const days = req.query.days === undefined ? 30 : Math.max(0, Math.min(3650, Math.floor(Number(req.query.days)) || 0));
    return stats(store.list(), { days, projectOf: (a) => manager.projectInfo(a)?.name ?? null });
  }));
  // ?layer=bugs adds where the bug hunts found bugs: heat per folder, and the paths through the code.
  // Design layers (layers.js): the project's code as nested boxes, with an agent's changes lit up.
  api.get('/layers', wrap((req) => manager.codeLayers(req.query.project ? String(req.query.project) : null, { agentId: req.query.agent ? String(req.query.agent) : null, at: req.query.focus ? null : req.query.at ? String(req.query.at) : '' })));
  api.get('/logical', wrap((req) => manager.logicalLayer(req.query.project ? String(req.query.project) : null, { agentId: req.query.agent ? String(req.query.agent) : null, feature: req.query.feature ? String(req.query.feature) : null })));
  api.post('/logical/describe', wrap((req) => manager.describeLogical(req.body?.project ? String(req.body.project) : null, { agentId: req.body?.agent ? String(req.body.agent) : null, feature: req.body?.feature ? String(req.body.feature) : null })));
  // Architecture rules: set by you, not by an agent (archrules.js).
  api.put('/logical/rules', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw Object.assign(new Error('Architecture rules are set by the person, not by an agent'), { status: 403 });
    return manager.setArchRules(String(req.body?.project ?? ''), req.body?.rules);
  }));
  api.post('/logical/request', wrap((req) => {
    const b = req.body ?? {};
    return manager.logicalRequest(b.project ? String(b.project) : null, { agentId: b.agent ? String(b.agent) : null, target: b.target, words: b.words, to: b.to ? String(b.to) : null, text: b.text ? String(b.text).slice(0, 20_000) : null, preview: b.preview === true });
  }));
  api.delete('/logical/request/:id', wrap((req) => manager.dismissLogicalRequest(req.params.id)));
  api.post('/layers/describe', wrap((req) => manager.describeLayer(req.body?.project ? String(req.body.project) : null, { agentId: req.body?.agent ? String(req.body.agent) : null, at: req.body?.at ? String(req.body.at) : '' })));
  // Changes drawn on a layer, as a request to an agent: preview gives its text; sent, it is kept and its progress shown.
  const layerArgs = (b) => [b?.project ? String(b.project) : null, { agentId: b?.agent ? String(b.agent) : null, at: b?.at ? String(b.at) : '', to: b?.to ? String(b.to) : null }];
  api.post('/layers/request', wrap((req) => {
    const [project, opts] = layerArgs(req.body);
    return manager.designRequest(project, { ...opts, changes: req.body?.changes, text: req.body?.text ? String(req.body.text).slice(0, 20_000) : null, preview: req.body?.preview === true });
  }));
  api.delete('/layers/request/:id', wrap((req) => manager.dismissDesignRequest(req.params.id)));
  // Jump in at a box: ask an agent about it, or start Debug there.
  api.post('/layers/ask', wrap((req) => {
    const [project, opts] = layerArgs(req.body);
    return manager.designAsk(project, { ...opts, id: req.body?.id ? String(req.body.id) : null, kind: req.body?.kind === 'debug' ? 'debug' : 'ask', text: req.body?.text });
  }));
  api.get('/codemap', wrap((req) => manager.codeMap(req.query.project ? String(req.query.project) : null, { bugs: req.query.layer === 'bugs' ? { findings: hunts.findings, hunts: hunts.hunts } : null, speed: req.query.layer === 'speed' ? benches : null })));
  // Modules to benchmark, and what their benchmarks found (benchmarks.js).
  api.post('/benchmodules', wrap((req) => benches.watch(req.body ?? {})));
  api.delete('/benchmodules/:id', wrap((req) => benches.unwatch(req.params.id)));
  api.post('/benchruns/:id/accept', wrap((req) => benches.accept(req.params.id, req.body?.accepted !== false)));
  api.post('/benchruns/:id/fix', wrap((req) => benches.askToFix(req.params.id)));
  api.get('/agents/:id/eval', wrap(async (req) => (manager.mustGet(req.params.id).eval ? evals.view(manager.mustGet(req.params.id).id) : evals.compute(manager.mustGet(req.params.id).id))));
  api.post('/agents/:id/eval', wrap((req) => evals.compute(manager.mustGet(req.params.id).id)));
  api.post('/agents/:id/eval/verify', wrap(async (req) => {
    const a = manager.mustGet(req.params.id);
    // Answered at once; the run's result comes with the agent's next update.
    evals.verify(a.id).catch((e) => console.log(`[agentmgr] eval: ${e.message}`));
    return { started: true };
  }));
  api.put('/agents/:id/eval/command', wrap((req) => evals.setTestCommand(req.params.id, req.body?.command, req.body?.runs)));
  api.post('/agents/:id/eval/gaps', wrap((req) => evals.closeGaps(req.params.id)));
  api.post('/agents/:id/eval/seen', wrap((req) => evals.seen(req.params.id, req.body?.seen !== false)));
  api.post('/agents/:id/eval/post', wrap((req) => review.postEval(req.params.id, evals.view(manager.mustGet(req.params.id).id)?.markdown)));
  // Issues agents work on, for the summary; ?group=you|agent|done and ?format=markdown to paste.
  api.get('/issues', wrap(async (req) => {
    // ?fresh=1 (the ↻ button) asks Jira again: the issues assigned to you and each issue's status.
    if (req.query.fresh === '1') {
      manager.assignedAt = 0;
      manager.jiraCache?.clear();
    }
    manager.jiraOff = !featuresOf(config).jira;
    const v = await manager.issues(proposed.listed(), proposed.actions);
    const group = req.query.group ? String(req.query.group) : null;
    // "all" is everything still on the list: removed ones only when asked for.
    const rows = !group ? v.rows : group === 'all' ? v.rows.filter((r) => r.group !== 'removed') : v.rows.filter((r) => r.group === group);
    return req.query.format === 'markdown' ? { markdown: issuesMarkdown(rows) } : { ...v, rows };
  }));
  // Issues proposed for agents (the assistant, when you pick): start the ticked ones, or dismiss them.
  api.post('/issues/proposed', wrap((req) => proposed.add({ ...req.body, by: req.headers['x-agentmgr-agent'] ? 'assistant' : 'you' })));
  api.post('/issues/start', wrap((req) => proposed.start(Array.isArray(req.body?.keys) ? req.body.keys.map(String) : [])));
  api.post('/issues/dismiss', wrap((req) => proposed.dismiss(Array.isArray(req.body?.keys) ? req.body.keys.map(String) : [])));
  // My actions: what's asked of you in Slack and meeting notes (the assistant adds them).
  api.get('/actions', wrap(() => ({ rows: myActions.rows(), features: featuresOf(config) })));
  api.post('/actions', wrap((req) => myActions.add({ ...req.body, by: req.headers['x-agentmgr-agent'] ? 'assistant' : 'you' })));
  api.post('/actions/set', wrap((req) => myActions.set(Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [], String(req.body?.state ?? ''), { project: req.body?.project ?? null, until: req.body?.until ?? null })));
  // The draft answer to a question: the assistant's (from its session) or yours, edited.
  api.put('/actions/:id/answer', wrap((req) => myActions.answer(req.params.id, { text: req.body?.text, sources: req.body?.sources ?? null, by: req.headers['x-agentmgr-agent'] ? 'assistant' : 'you' })));
  // A session that researches the question and records a draft answer.
  api.post('/actions/:id/draft', wrap((req) => myActions.draft(req.params.id, `node ${JSON.stringify(path.join(__dirname, '..', 'bin', 'agentmgr.js'))}`, manager.listProjects().map((p) => ({ name: p.name ?? p.shortcut, dir: p.dir ?? null, repo: p.repo ?? null })))));
  api.post('/actions/:id/discuss', wrap((req) => myActions.discuss(req.params.id, `node ${JSON.stringify(path.join(__dirname, '..', 'bin', 'agentmgr.js'))}`)));
  // The parts you use: Jira, Slack, meeting notes. Off hides its list and the assistant skips it.
  api.get('/features', wrap(() => ({ features: featuresOf(config), me: assistant.settings.me })));
  api.put('/features', wrap((req) => {
    const next = {};
    for (const k of Object.keys(FEATURES)) if (typeof req.body?.features?.[k] === 'boolean') next[k] = req.body.features[k];
    config.features = { ...config.features, ...next };
    saveConfig({ features: config.features });
    if (typeof req.body?.me === 'string') saveConfig({ assistant: assistant.update({ me: req.body.me.trim() }) });
    return { features: featuresOf(config), me: assistant.settings.me };
  }));
  // Your action on issues: assign (starts an agent from the proposal), skip, done, remove, or null to clear.
  api.post('/issues/action', wrap((req) => proposed.setAction(Array.isArray(req.body?.keys) ? req.body.keys.map(String) : [], req.body?.action ?? null, { until: req.body?.until ?? null })));
  // Design docs of all agents; the same ?group= and ?format=markdown.
  // MCP servers and their tools as Claude Code sees them in an agent's folder (or the home folder), in that
  // folder's own MCP session: listing, signing in, reconnecting one, and running a tool.
  api.get('/mcp', wrap((req) => mcp.list(req.query.agent, { refresh: req.query.refresh === '1' })));
  api.post('/mcp/run', wrap((req) => mcp.run(req.body?.agent, req.body ?? {})));
  api.post('/mcp/reconnect', wrap((req) => mcp.reconnect(req.body?.agent, req.body?.server)));
  // Signing in: Claude Code runs the OAuth flow and keeps the tokens; this only hands over the address to open.
  api.post('/mcp/signin', wrap((req) => mcp.signIn(req.body?.agent, req.body?.server)));
  api.post('/mcp/signin/callback', wrap((req) => mcp.signInCallback(req.body?.agent, req.body?.server, req.body?.url)));
  api.get('/designs', wrap((req) => {
    const v = manager.designs();
    const group = req.query.group ? String(req.query.group) : null;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const rows = v.rows
      .filter((r) => !group || group === 'all' || r.group === group)
      .filter((r) => !q || [r.title, r.summary, r.agent.name, r.agent.project, r.issue?.key].some((s) => String(s ?? '').toLowerCase().includes(q)));
    return req.query.format === 'markdown' ? { markdown: designsMarkdown(rows) } : { rows };
  }));
  // Reviews: reviewer agents on other people's PRs, and PRs where your review is requested.
  api.get('/reviews', wrap(async (req) => {
    const rows = await reviews.rows({ fresh: req.query.fresh === '1' });
    return req.query.format === 'markdown' ? { markdown: rows.filter((r) => r.agent).map(reviewMarkdown).join('\n\n---\n\n') || 'No reviews.' } : { rows };
  }));
  api.post('/reviews', wrap((req) => {
    // Started by the assistant's own session: its limits apply, and it's marked as its.
    const extra = assistant.admit(req.headers['x-agentmgr-agent'], [String(req.body?.url ?? '')]);
    return reviews.start({ url: req.body?.url, project: req.body?.project, notes: req.body?.notes, startedBy: extra.startedBy ?? null });
  }));
  api.post('/reviews/dismiss', wrap((req) => reviews.dismiss(Array.isArray(req.body?.urls) ? req.body.urls.map(String) : [])));
  api.get('/reviews/:id', wrap((req) => {
    const row = reviews.row(req.params.id);
    return { ...row, markdown: reviewMarkdown(row), draft: row.review ? reviewDraft(row.review) : null };
  }));
  api.post('/reviews/:id/post', wrap((req) => reviews.post(req.params.id, { ids: Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null })));
  // Value: totals by period, items with estimates you can correct, reports.
  api.get('/value', wrap((req) => value.view({ period: String(req.query.period ?? 'week') })));
  api.put('/value', wrap((req) => {
    const next = value.update(req.body ?? {});
    saveConfig({ value: next });
    return value.view({ period: String(req.query.period ?? 'week') });
  }));
  api.get('/quality', wrap((req) => quality.view({ period: String(req.query.period ?? 'week') })));
  api.put('/quality', wrap((req) => {
    saveConfig({ quality: quality.update(req.body ?? {}) });
    return quality.view({ period: String(req.query.period ?? 'week') });
  }));
  // A pull request is named by its link, so it travels in the body.
  // Track record (record.js): what was said at the merge against what held, and the level each project's record supports.
  api.get('/quality/record', wrap((req) => {
    const r = quality.record();
    return req.query.format === 'md' ? { markdown: recordMarkdown(r) } : r;
  }));
  // Production signal: an incident from any monitoring tool, a script or you, linked to the merged pull request it belongs to.
  api.post('/quality/incident', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Incidents are reported by the person or their tools, not by an agent');
    return quality.incident({ ...(req.body ?? {}), source: req.body?.source ?? 'api' });
  }));
  api.post('/quality/incident/drop', wrap((req) => quality.dropIncident(String(req.body?.url ?? ''), String(req.body?.key ?? ''))));
  api.post('/quality/mark', wrap((req) => quality.mark(String(req.body?.url ?? ''), { verdict: req.body?.verdict ?? null, note: req.body?.note ?? '' })));
  api.post('/quality/check', wrap((req) => quality.check(String(req.body?.url ?? ''), { fresh: true })));
  // Standards are the person's to set: an agent's own calls can read them, not change them.
  const yours = (req) => {
    if (req.headers['x-agentmgr-agent']) throw Object.assign(new Error('Standards are set by the person, not by an agent'), { status: 403 });
    return req.body ?? {};
  };
  api.get('/standards', wrap(() => standards.view()));
  api.put('/standards/repo', wrap((req) => standards.update(standards.find(String(yours(req).key ?? '')), { risk: req.body.risk, bar: req.body.bar })));
  api.post('/standards/lessons', wrap((req) => {
    const key = standards.find(String(yours(req).key ?? ''));
    return echoLesson(key, standards.addLesson(key, req.body.text));
  }));
  api.put('/standards/lessons/:id', wrap((req) => {
    const key = standards.find(String(yours(req).key ?? ''));
    const was = standards.lesson(key, req.params.id).state;
    const l = standards.setLesson(key, req.params.id, { state: req.body.state, text: req.body.text, keep: req.body.keep === true });
    return (was === 'accepted' && req.body.text === undefined) || l.state !== 'accepted' ? l : echoLesson(key, l);
  }));
  // Learning (learning.js) and Practice (practice.js): read by anyone; what is learned, practiced and taught is the person's to say.
  const yourLearning = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'What agents are taught is decided by the person, not by an agent');
    return req.body ?? {};
  };
  api.get('/learning', wrap(() => learning.view()));
  api.get('/learning/ready', wrap(() => learning.ready()));
  api.get('/learning/hosts', wrap(async () => ({ hosts: await practice.hosts().catch((e) => [{ id: null, name: 'The hub', can: false, why: e.message.split('\n')[0].slice(0, 200) }]) })));
  api.put('/learning', wrap((req) => learning.set(yourLearning(req))));
  api.post('/learning/teach', wrap((req) => {
    const b = yourLearning(req);
    return learning.teach(standards.find(String(b.key ?? '')), String(b.id ?? ''), { text: b.text, tellNow: b.tellNow !== false });
  }));
  api.post('/learning/later', wrap((req) => learning.later(standards.find(String(yourLearning(req).key ?? '')), String(req.body.id ?? ''))));
  api.post('/learning/from/:id', wrap(async (req) => (yourLearning(req), { lessons: await learning.learnFrom(manager.mustGet(req.params.id).id) })));
  api.post('/practice/options', wrap((req) => practice.options(standards.find(String(req.body?.key ?? '')), { lessonId: req.body?.lessonId, skillFrom: req.body?.skillFrom })));
  api.post('/practice', wrap((req) => {
    const b = yourLearning(req);
    return practice.start(standards.find(String(b.key ?? '')), { lessonId: b.lessonId, skillFrom: b.skillFrom, tasks: Array.isArray(b.tasks) ? b.tasks.map(String) : undefined, repeats: b.repeats, command: b.command, hosts: b.hosts === true });
  }));
  api.get('/practice/:id', wrap((req) => practice.view(req.params.id)));
  api.get('/practice/:id/diff/:n', wrap((req) => practice.diff(req.params.id, req.params.n)));
  api.post('/practice/:id/stop', wrap((req) => (yourLearning(req), practice.stop(req.params.id))));
  // Check the agents at work against an accepted lesson again (bug echo), or act on one flagged.
  api.post('/standards/lessons/:id/echo', wrap(async (req) => {
    const key = standards.find(String(yours(req).key ?? ''));
    const l = standards.lesson(key, req.params.id);
    if (l.state !== 'accepted') throw fail(409, 'Only an accepted lesson is checked against the agents at work');
    return { checked: await echo.run(key, l) };
  }));
  api.get('/night-watch', wrap((req) => {
    const v = nightWatch.view();
    return req.query.format === 'md' ? { ...v, markdown: nightMarkdown(v) } : v;
  }));
  api.post('/night-watch/run', wrap(async (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, "Night watch runs agents' commands: the person starts it, not an agent");
    const p = nightWatch.runAll();
    if (req.body?.wait !== false) return p;
    p.catch((e) => console.log(`[agentmgr] night watch: ${e.message}`));
    return nightWatch.view();
  }));
  api.put('/night-watch', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Night watch is set by the person, not by an agent');
    const b = req.body ?? {};
    const next = { ...config.nightWatch };
    if (typeof b.enabled === 'boolean') next.enabled = b.enabled;
    for (const k of ['hour', 'days']) if (b[k] !== undefined) next[k] = Number(b[k]);
    config.nightWatch = nightSettings({ nightWatch: next });
    saveConfig({ nightWatch: config.nightWatch });
    return nightWatch.view();
  }));
  api.post('/agents/:id/echo', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'The person acts on a flagged mistake, not an agent');
    return echo.act(req.params.id, String(req.body?.lesson ?? ''), req.body?.act);
  }));
  api.delete('/standards/lessons/:id', wrap((req) => (yours(req), standards.removeLesson(standards.find(String(req.query.key ?? '')), req.params.id))));
  api.post('/standards/lessons/:id/draft', wrap((req) => standards.draft(standards.find(String(yours(req).key ?? '')), req.params.id)));
  api.get('/agents/:id/standards', wrap((req) => standards.assess(req.params.id)));
  api.post('/agents/:id/standards', wrap((req) => (yours(req), standards.assess(req.params.id, null, { fresh: true }))));
  api.get('/quality/report', wrap((req) => quality.report(String(req.query.kind ?? 'week'), { current: req.query.current === '1' })));
  api.patch('/value/items/:id', wrap((req) => value.edit(req.params.id, req.body ?? {})));
  api.post('/value/items/:id/estimate', wrap((req) => value.estimate(req.params.id).then((it) => value.itemView(it))));
  api.post('/value/items/:id/exclude', wrap((req) => value.exclude(req.params.id, req.body?.excluded !== false)));
  // Plan → Dates: a project's code complete, RC and GA dates, their checklists and reminders.
  api.get('/milestones', wrap(() => milestones.view()));
  api.put('/milestones/:project', wrap((req) => milestones.set(req.params.project, req.body ?? {})));
  api.post('/milestones/:project/check', wrap((req) => milestones.check(req.params.project, req.body?.stage, req.body?.item, req.body?.done !== false)));
  api.post('/milestones/:project/reach', wrap((req) => milestones.reach(req.params.project, req.body?.stage, req.body?.reached !== false)));
  api.post('/milestones/:project/task', wrap((req) => milestones.task(req.params.project, req.body?.stage, req.body?.item)));
  // Plan → Decisions: the log (?project=<key>&q=<words>; ?format=markdown), one of your own, and removal.
  // Lean output (lean.js) rides with Usage: whether it is on, and what trimming has saved.
  const leanHome = path.join(paths.home, 'lean');
  const usageView = (v = usage.view()) => ({ ...v, lean: { enabled: leanSettings(config).enabled, ...leanStats(leanHome) } });
  leanSweep(leanHome);
  setInterval(() => leanSweep(leanHome), 6 * 3_600_000).unref();
  api.get('/usage', wrap(() => usageView()));
  // A reading taken now (a one-word Claude Code session, so its status line reports).
  api.post('/usage/refresh', wrap(async () => usageView(await usage.refresh())));
  api.put('/usage', wrap((req) => {
    const b = req.body ?? {};
    const next = usage.update(b);
    const patch = { usage: next };
    // The engine new agents start on, when none is named.
    if (typeof b.engine === 'string') {
      if (!listEngines(config).some((e) => e.id === b.engine && e.installed)) throw fail(400, 'No such engine installed');
      config.engine = b.engine;
      patch.engine = b.engine;
    }
    // Lean output: on or off, for the sessions started from now on.
    if ('lean' in b) {
      config.lean = { ...config.lean, enabled: b.lean === true || b.lean === 'on' };
      patch.lean = config.lean;
    }
    saveConfig(patch);
    pushUsage();
    return usageView();
  }));
  // Skills: the list; one to read (?id=); what a repository offers; adding, checking, updating and removing.
  // Each change, and each look at the list, brings the inbox's out-of-date skills up to date.
  const andDrift = (fn) => async (req) => {
    const r = await fn(req);
    pushDrift();
    return r;
  };
  // Who made a change to skills, for their history: the person here, and from where. Agents may not.
  const skillBy = async (req, what = 'Changing skills') => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `${what} is for the person, not an agent`);
    return { person: (await me) || null, from: viewer(req) };
  };
  api.get('/skills', wrap(andDrift(() => skills.list())));
  api.get('/skills/one', wrap((req) => skills.show(String(req.query.id ?? ''))));
  api.get('/skills/history', wrap((req) => skills.history({ limit: req.query.limit })));
  api.post('/skills/preview', wrap((req) => skills.preview(req.body?.repo)));
  api.post('/skills', wrap(andDrift(async (req) => skills.install({ ...(req.body ?? {}), by: await skillBy(req, 'Installing skills') }))));
  api.post('/skills/check', wrap(andDrift((req) => skills.check(String(req.body?.id ?? '')))));
  api.post('/skills/update', wrap(andDrift(async (req) => skills.update(String(req.body?.id ?? ''), { by: await skillBy(req, 'Updating a skill') }))));
  api.delete('/skills', wrap(andDrift(async (req) => skills.remove(String(req.query.id ?? ''), { by: await skillBy(req, 'Removing a skill') }))));
  // Skills out of date: what each names that is gone, or a newer version upstream; Not now; look upstream now.
  api.get('/skills/drift', wrap(() => skills.drifted()));
  api.post('/skills/drift/dismiss', wrap(async (req) => {
    skills.dismissDrift(String(req.body?.id ?? ''), { by: await skillBy(req, 'Dismissing a skill alert') });
    return pushDrift();
  }));
  // Paths it names that git saw renamed, put right in the skill.
  api.post('/skills/fix', wrap(andDrift(async (req) => skills.fixDrift(String(req.body?.id ?? ''), { by: await skillBy(req, 'Changing a skill') }))));
  api.post('/skills/check-all', wrap(async () => {
    await skills.checkAll();
    return pushDrift();
  }));
  // Skills from photos and videos: anyone may draft one; adding it, giving it to an agent or putting it away is the person's.
  api.post(
    '/skills/drafts/upload',
    express.raw({ type: () => true, limit: '500mb' }),
    wrap((req) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw fail(400, 'Empty file');
      return manager.stageUpload(req.query.name, req.body);
    }),
  );
  api.get('/skills/drafts', wrap(() => skillDrafts.list()));
  api.post('/skills/drafts', wrap(async (req) => skillDrafts.create({ ...(req.body ?? {}), by: req.headers['x-agentmgr-agent'] ? { agent: String(req.headers['x-agentmgr-agent']) } : { person: (await me) || null, from: viewer(req) } })));
  api.get('/skills/drafts/:id', wrap((req) => skillDrafts.one(req.params.id)));
  api.get('/skills/drafts/:id/frame/:file', (req, res) => {
    try {
      res.type(req.params.file.endsWith('.png') ? 'image/png' : req.params.file.endsWith('.gif') ? 'image/gif' : req.params.file.endsWith('.webp') ? 'image/webp' : 'image/jpeg').sendFile(skillDrafts.frame(req.params.id, req.params.file));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  api.post('/skills/drafts/:id/again', wrap((req) => skillDrafts.again(req.params.id)));
  api.patch('/skills/drafts/:id', wrap(async (req) => (await skillBy(req, 'Changing a skill draft'), skillDrafts.edit(req.params.id, req.body ?? {}))));
  api.post('/skills/drafts/:id/add', wrap(andDrift(async (req) => skillDrafts.add(req.params.id, { place: req.body?.place, replace: req.body?.replace === true, references: req.body?.references !== false, by: await skillBy(req, 'Adding a skill') }))));
  api.post('/skills/drafts/:id/give', wrap(async (req) => {
    yourAttach(req);
    return skillDrafts.give(req.params.id, String(req.body?.agent ?? ''));
  }));
  api.delete('/skills/drafts/:id', wrap(async (req) => (await skillBy(req, 'Putting a skill draft away'), skillDrafts.dismiss(req.params.id))));
  // An agent's proposed skill: add it (to its project, or yours) or put it off. The person's call.
  const proposalOf = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Adding a skill is for the person, not an agent');
    const a = manager.mustGet(req.params.id);
    const p = manager.view(a).skillProposal;
    if (!p) throw fail(404, `${a.name} has not proposed a skill`);
    return { a, p };
  };
  api.post('/agents/:id/skill-proposal', wrap(async (req) => {
    const { a, p } = proposalOf(req);
    const by = await skillBy(req, 'Adding a skill');
    const place = String(req.body?.place ?? p.project?.place ?? 'personal');
    const added = await skills.add({ place, folder: p.folder, description: p.description, body: p.body, replace: req.body?.replace === true, from: { agentId: a.id, agentName: a.name, changed: p.changed }, by });
    pushDrift();
    return { ...added, agent: manager.decideProposal(a.id, 'added', { place: added.place, skill: added.id, via: added.via, pr: added.pr }) };
  }));
  api.post('/agents/:id/skill-proposal/dismiss', wrap(async (req) => {
    const { a, p } = proposalOf(req);
    skills.audit('proposal.dismissed', { folder: p.folder, from: { agentId: a.id, agentName: a.name } }, await skillBy(req, 'Dismissing a skill proposal'));
    skills.store.save();
    return manager.decideProposal(a.id, 'dismissed');
  }));
  // Releases are the person's: an agent can read them, not plan, start or change one.
  const yourRelease = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Releases are started by the person, not by an agent');
  };
  api.get('/releases', wrap(() => releases.list()));
  api.get('/releases/:project', wrap((req) => releases.view(releases.project(req.params.project).key)));
  api.put('/releases/:project/settings', wrap((req) => {
    yourRelease(req);
    const v = releases.change(req.params.project, req.body ?? {});
    saveConfig({ releases: config.releases });
    return v;
  }));
  api.post('/releases/:project/plan', wrap((req) => (yourRelease(req), releases.plan(req.params.project, req.body ?? {}))));
  api.put('/releases/:project', wrap((req) => (yourRelease(req), releases.edit(req.params.project, req.body ?? {}))));
  api.post('/releases/:project/start', wrap((req) => (yourRelease(req), releases.start(req.params.project))));
  api.post('/releases/:project/retry', wrap((req) => (yourRelease(req), releases.retry(req.params.project))));
  api.delete('/releases/:project', wrap((req) => (yourRelease(req), releases.cancel(req.params.project))));
  // Ops: yours to set (it reads your app's URLs, GitHub and Jira); an agent can read what it found.
  const yourOps = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Ops is set by the person, not by an agent');
  };
  api.get('/ops', wrap(() => ops.view()));
  api.put('/ops', wrap((req) => {
    yourOps(req);
    const v = ops.change(req.body ?? {});
    saveConfig({ ops: config.ops });
    return v;
  }));
  api.post('/ops/run', wrap((req) => (yourOps(req), ops.runNow())));
  // Production readiness: the list and sign-offs are the person's; an agent can read where a project stands.
  const yourReadiness = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Production readiness is set and signed off by the person, not by an agent');
    return req.body ?? {};
  };
  api.get('/readiness', wrap(() => readiness.list()));
  api.get('/readiness/template', wrap(() => readiness.templateView()));
  api.put('/readiness/template', wrap((req) => readiness.setTemplate(yourReadiness(req))));
  api.get('/readiness/:project', wrap((req) => readiness.view(readiness.project(req.params.project).key)));
  api.get('/readiness/:project/markdown', wrap((req) => ({ markdown: readiness.markdown(req.params.project) })));
  api.put('/readiness/:project', wrap((req) => readiness.change(req.params.project, yourReadiness(req))));
  api.post('/readiness/:project/run', wrap((req) => (yourReadiness(req), readiness.start(req.params.project))));
  api.post('/readiness/:project/fix', wrap((req) => readiness.fix(req.params.project, String(yourReadiness(req).key ?? ''))));
  api.post('/ops/fix', wrap((req) => (yourOps(req), ops.fix(String(req.body?.key ?? '')))));
  api.post('/ops/dismiss', wrap((req) => (yourOps(req), ops.dismiss(String(req.body?.key ?? '')))));
  api.get('/runbooks', wrap(() => runbooks.list()));
  api.post('/runbooks', wrap((req) => runbooks.create(req.body ?? {})));
  api.get('/runbooks/:id', (req, res) => {
    try {
      const r = runbooks.get(req.params.id);
      if (req.query.format === 'markdown') return res.type('text/markdown').attachment(`${r.title.replace(/[^\w.-]+/g, '-').slice(0, 80) || 'runbook'}.md`).send(r.markdown);
      res.json(r);
    } catch (e) {
      res.status(e.status ?? 500).json({ error: e.message });
    }
  });
  api.put('/runbooks/:id', wrap((req) => runbooks.update(req.params.id, req.body ?? {})));
  api.post('/runbooks/:id/regenerate', wrap((req) => runbooks.regenerate(req.params.id, req.body ?? {})));
  api.delete('/runbooks/:id', wrap((req) => runbooks.remove(req.params.id)));
  api.get('/advisor', wrap((req) => advisor.view({ think: req.query.think === '1' })));
  api.post('/advisor/briefs/apply', wrap((req) => advisor.apply(String(req.body?.key ?? ''), Number(req.body?.option), { text: typeof req.body?.text === 'string' ? req.body.text : null })));
  api.post('/advisor/briefs/race', wrap((req) => advisor.race(String(req.body?.key ?? ''))));
  api.post('/advisor/briefs/refresh', wrap((req) => advisor.refresh(String(req.body?.key ?? ''))));
  api.put('/advisor/autonomy', wrap((req) => advisor.setAutonomy(manager.resolveProject(req.body?.project)?.key ?? req.body?.project, req.body?.level)));
  api.post('/advisor/standing', wrap((req) => advisor.addStanding(req.body ?? {})));
  api.post('/advisor/standing/:id', wrap((req) => advisor.updateStanding(req.params.id, req.body ?? {})));
  api.delete('/advisor/standing/:id', wrap((req) => advisor.removeStanding(req.params.id)));
  api.post('/advisor/offers/:id/accept', wrap((req) => advisor.acceptOffer(req.params.id)));
  api.post('/advisor/offers/:id/dismiss', wrap((req) => advisor.dismissOffer(req.params.id)));
  api.post('/advisor/impact/apply', wrap((req) => advisor.applyImpact(manager.resolveProject(req.body?.project)?.key ?? req.body?.project)));
  api.post('/advisor/tradeoffs/apply', wrap((req) => advisor.applyTradeoff(String(req.body?.key ?? ''), String(req.body?.option ?? ''))));
  api.post('/advisor/lookback', wrap(() => advisor.lookBack({ force: true })));
  api.post('/advisor/learn', wrap(async () => ({ offers: await advisor.learn({ force: true }) })));
  api.post('/advisor/seen', wrap(() => advisor.seen()));
  api.get('/decisions', (req, res) => {
    try {
      const project = req.query.project ? String(req.query.project) : null;
      if (req.query.format === 'markdown') return res.type('text/markdown').send(decisions.markdown({ project }));
      res.json(decisions.view({ project, q: String(req.query.q ?? '') }));
    } catch (e) {
      res.status(e.status ?? 500).json({ error: e.message });
    }
  });
  api.post('/decisions', wrap((req) => {
    const p = manager.resolveProject(req.body?.project) ?? manager.listProjects().find((x) => x.key === req.body?.project);
    return decisions.add({ ...req.body, project: p ? { key: p.key, name: p.name } : null });
  }));
  api.delete('/decisions/:id', wrap((req) => decisions.remove(req.params.id)));
  // Plan → Debt: each project's hot spots; a scan answers at once and the page hears when it's done.
  api.get('/debt', wrap(() => debt.view()));
  api.post('/debt/:project/scan', wrap((req) => {
    debt.project(req.params.project);
    debt.scan(req.params.project).catch(() => {});
    return debt.view();
  }));
  api.post('/debt/:project/queue', wrap((req) => debt.queueSpot(req.params.project, String(req.body?.file ?? ''))));
  api.post('/debt/:project/dismiss', wrap((req) => debt.dismiss(req.params.project, String(req.body?.file ?? ''), req.body?.dismissed !== false)));
  // Plan → Trend: where each codebase is heading (trend.js), from Quality, Test the tests, drift and the Debt scan.
  const trend = new Trend({
    quality,
    debt,
    projects: () => manager.listProjects(),
    projectKeyOf: (it) => {
      const a = store.get(it.agentId);
      return a ? projectOf(a).key : (manager.listProjects().find((p) => p.name === it.project)?.key ?? null);
    },
    partsOf: (p) => manager.systems?.view(p.key, '').parts ?? [],
  });
  api.get('/trend', wrap(() => trend.view()));
  // Plan → Feedback: reports pasted, dropped or brought in from GitHub issues, grouped into proposals.
  api.get('/feedback', wrap(() => feedback.view()));
  api.post('/feedback/:project', wrap((req) => feedback.add(req.params.project, { text: String(req.body?.text ?? '').slice(0, 5_000_000), name: String(req.body?.name ?? ''), source: String(req.body?.source ?? '') })));
  api.post('/feedback/:project/github', wrap((req) => feedback.fromGitHub(req.params.project)));
  api.post('/feedback/:project/queue', wrap((req) => feedback.queueGroup(req.params.project, String(req.body?.key ?? ''))));
  api.post('/feedback/:project/dismiss', wrap((req) => feedback.dismiss(req.params.project, String(req.body?.key ?? ''), req.body?.dismissed !== false)));
  api.delete('/feedback/:project/items/:id', wrap((req) => feedback.removeItem(req.params.project, req.params.id)));
  // The calendar Today is planned around: its private iCal addresses (never sent back) and working hours.
  api.get('/calendar', wrap(() => calendar.status()));
  api.put('/calendar', wrap((req) => calendar.set(req.body ?? {}, saveConfig)));
  // AI News: the entries, a refresh now (answers at once; the page hears when it's done), and "seen".
  api.get('/system', wrap(() => system.view()));
  // Lanes: every agent's own ports and name ending (lanes.js), and the settings for them. A change
  // reaches a session the next time it starts.
  const lanesView = () => {
    const settings = laneSettings(config);
    return { ...settings, agents: store.list().filter((a) => laneOf(a.lane, settings)).map((a) => ({ id: a.id, name: a.name, running: Boolean(a.pid), ...laneOf(a.lane, settings) })).sort((x, y) => x.n - y.n) };
  };
  api.get('/lanes', wrap(() => lanesView()));
  api.put('/lanes', wrap((req) => {
    const b = req.body ?? {};
    const on = (v) => v === true || v === 'on';
    const next = { ...config.lanes };
    if ('enabled' in b) next.enabled = on(b.enabled);
    if ('port' in b) next.port = on(b.port);
    for (const k of ['base', 'size']) {
      if (!(k in b)) continue;
      if (laneSettings({ lanes: { [k]: b[k] } })[k] !== Number(b[k])) throw fail(400, k === 'base' ? 'The first port is a number from 1024 to 32667' : 'A lane has 1 to 100 ports');
      next[k] = Number(b[k]);
    }
    config.lanes = next;
    saveConfig({ lanes: next });
    for (const a of store.list()) manager.changed?.(a);
    return lanesView();
  }));
  // Local models: the servers running on this computer and their models (localmodels.js). The
  // settings are changed from this computer only: an address added here is one the daemon asks.
  // The harnesses that can drive a local model, with the one "local" stands for.
  const localView = async (opts) => {
    const v = await localModels.view(opts);
    const engines = listEngines(config);
    return { ...v, harness: LOCAL_ENGINES.find((e) => e.id === localEngineId(config)).harness, harnesses: LOCAL_ENGINES.map((e) => ({ id: e.harness, engine: e.id, label: e.label.replace(/^Local · /, ''), installed: installed(e, config), offered: Boolean(engines.find((x) => x.id === e.id)?.installed) })) };
  };
  api.get('/local-models', wrap((req) => localView({ fresh: req.query.fresh === '1' })));
  api.get('/claude-models', wrap(() => claudeModelChoices()));
  api.put('/local-models/settings', wrap((req) => {
    localModels.change(req.body ?? {});
    return localView({ fresh: true });
  }));
  api.get('/news', wrap(() => news.view()));
  api.post('/news/refresh', wrap((req) => {
    news.refresh({ search: req.body?.search === true ? true : null }).catch(() => {});
    return news.view();
  }));
  api.post('/news/seen', wrap(() => news.seen()));
  // Adapt (adapt.js): checks, and your answers. An agent can read them, never answer or switch it on.
  const yourAdapt = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Adapt is turned on, run and answered by the person, not by an agent');
  };
  api.get('/adapt', wrap(() => adapt.view()));
  api.put('/adapt', wrap((req) => (yourAdapt(req), adapt.setEnabled(req.body?.enabled === true))));
  api.post('/adapt/check', wrap(async (req) => {
    yourAdapt(req);
    // Refused at once when it can't start; otherwise it goes on, and the page is told when it is done.
    const going = adapt.check();
    going.catch(() => {});
    if (!adapt.running) await going;
    return adapt.view();
  }));
  api.post('/adapt/:id/answer', wrap((req) => (yourAdapt(req), adapt.answer(req.params.id, req.body ?? {}))));
  // Agents and you (productivity.js): merged work by the agents, and by you with an AI assistant or by hand.
  api.get('/productivity', wrap((req) => productivity.view({ weeks: req.query.weeks, refresh: req.query.refresh === '1' })));
  api.get('/value/report', wrap((req) => value.report(String(req.query.kind ?? 'week'), { current: req.query.current === '1' })));
  api.post('/value/report', wrap((req) => value.sendReport(String(req.body?.kind ?? 'week'), { current: req.body?.current === true })));
  api.get('/value/value.csv', (req, res) => {
    try {
      res.download(value.writeCsv(), 'value.csv');
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  // Today: what needs you, from every list, most pressing first (today.js). A list that's off or
  // can't be had right now is left out, and said so.
  api.get('/today', wrap(async (req) => {
    const f = featuresOf(config);
    // ?fresh=1 (↻ or r) asks Jira again rather than using what was fetched in the last few minutes.
    if (req.query.fresh === '1') {
      manager.assignedAt = 0;
      manager.jiraCache?.clear();
    }
    manager.jiraOff = !f.jira;
    const errors = [];
    const got = async (name, fn) => {
      try {
        return await fn();
      } catch (e) {
        errors.push({ source: name, error: e.message });
        return [];
      }
    };
    const [inbox, issues, actions, prs] = await Promise.all([
      got('inbox', () => manager.inbox()),
      f.jira
        ? got('jira', async () => {
            const v = await manager.issues(proposed.listed(), proposed.actions);
            if (v.jira.problem) errors.push({ source: 'jira', error: v.jira.problem });
            return v.rows;
          })
        : [],
      f.slack || f.gemini ? got('actions', () => myActions.rows()) : [],
      got('reviews', () => reviews.rows()),
    ]);
    const findings = hunts.list().findings.filter((x) => x.status === 'open' || x.status === 'pr');
    const items = todayItems({ inbox, issues, actions, reviews: prs, findings, slower: benches.slower(), milestones: milestones.todayItems(), growth: selfReview.todayItems(), releases: releases.todayItems(), ops: ops.todayItems(), unsure: evals.unsure().map((a) => ({ id: a.id, name: a.name, issue: manager.issueKey(a), confidence: a.eval.confidence, pending: a.eval.pending, at: a.eval.at })) });
    // The day around your meetings: what needs you, placed in the free time (calendar.js).
    const day = await calendar
      .day({ items, agents: store.list().filter((a) => !NO_REPO.has(a.kind)).map((a) => ({ id: a.id, name: a.name, status: a.status, issue: manager.issueKey(a), prs: Object.values(a.prs ?? {}), project: projectOf(a).name })) })
      .catch((e) => ({ connected: true, error: e.message }));
    return { items, day, aside: todayAside({ issues, actions }), speech: todaySpeech(items), features: f, errors };
  }));
  // Support tickets: kept on this computer, each with a filled-in link to a new GitHub issue.
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const support = new Support({
    issuesUrl: pkg.bugs?.url ?? 'https://github.com/jdmunta/ai-agentmanager-core/issues',
    about: () => ({ version: pkgVersion, features: featuresOf(config), agents: store.list().length }),
  });
  api.get('/support', wrap(() => ({ tickets: support.list() })));
  api.post('/support', wrap((req) => support.create({ ...req.body, browser: req.headers['user-agent'] ?? null })));
  // The screenshot comes as the image itself (not JSON): up to 10 MB.
  api.put('/support/:id/screenshot', express.raw({ type: 'image/*', limit: '10mb' }), wrap((req) => support.addScreenshot(req.params.id, req.body, req.headers['content-type'])));
  api.get('/support/:id/screenshot', (req, res) => {
    try {
      const { file, type } = support.screenshot(req.params.id);
      res.type(type).sendFile(file);
    } catch (e) {
      res.status(e.status ?? 500).json({ error: e.message });
    }
  });
  // Bug hunts and what they found.
  api.get('/hunts', wrap(async () => {
    await hunts.sweep();
    return hunts.list();
  }));
  // Keeping flaky test issues writes to GitHub by itself: the person turns it on, not an agent.
  const noAgentTrack = (req) => {
    if (req.headers['x-agentmgr-agent'] && req.body?.track) throw fail(403, 'Keeping issues on GitHub is set by the person, not by an agent');
  };
  api.post('/hunts', wrap((req) => (noAgentTrack(req), hunts.add(req.body ?? {}))));
  api.put('/hunts/:id', wrap((req) => (noAgentTrack(req), hunts.update(req.params.id, req.body ?? {}))));
  api.delete('/hunts/:id', wrap((req) => hunts.remove(req.params.id)));
  api.post('/hunts/:id/run', wrap((req) => hunts.start(req.params.id)));
  // Write tests now (Bugs → 🧪 Write tests, agentmgr write-tests): the project's test writing hunt, started.
  api.post('/hunts/tests', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Writing tests at a cost, and filing what they find, is asked by the person, not by an agent');
    return hunts.writeTests(req.body ?? {});
  }));
  // Flaky test issues kept on GitHub (flakytrack.js): turned on or off by the person, since it writes there.
  api.post('/hunts/flaky/track', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Keeping issues on GitHub is set by the person, not by an agent');
    return hunts.trackIssues(req.body ?? {});
  }));
  api.post('/hunts/flaky', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Steadying flaky tests at a cost, and filing what it finds, is asked by the person, not by an agent');
    return hunts.steadyTests(req.body ?? {});
  }));
  // PRD reviews: started, changed and removed by the person; an agent may read them.
  const prdOnly = (req, what) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, `${what} is the person's to do, not an agent's`);
  };
  api.get('/prd-reviews', wrap(async () => {
    await prdReviews.sweep();
    return prdReviews.list();
  }));
  api.get('/prd-reviews/:id', wrap((req) => prdReviews.get(req.params.id)));
  // A PRD from a Jira issue or a Confluence page on your Atlassian site (jira.js prdFromLink).
  // A Google Docs or Drive link is read through the Drive connector of your Claude account instead.
  const docFromLink = async (url) => {
    if (driveFileId(url)) return { ...(await manager.readDriveDoc(url)), viaIssue: null };
    const got = await prdFromLink(url);
    return { title: got.title, from: got.from, viaIssue: got.viaIssue ?? null, text: got.html ? textOf('page.html', got.html) : got.text };
  };
  api.post('/prd-reviews/link', wrap((req) => docFromLink(req.body?.url)));
  // A dropped PDF or Word file's text, read here (doctext.js); the name comes in the query.
  api.post('/prd-reviews/text', express.raw({ type: () => true, limit: '20mb' }), wrap(async (req) => ({ name: String(req.query.name ?? ''), text: await documentText(String(req.query.name ?? ''), req.body) })));
  api.get('/prd-reviews/:id/markdown', wrap((req) => ({ markdown: prdReviews.markdown(req.params.id) })));
  api.post('/prd-reviews', wrap((req) => (prdOnly(req, 'Starting a PRD review at a cost'), prdReviews.start(req.body ?? {}))));
  api.post('/prd-reviews/:id/run', wrap((req) => (prdOnly(req, 'Starting a PRD review at a cost'), prdReviews.start({ id: req.params.id }))));
  api.put('/prd-reviews/:id', wrap((req) => (prdOnly(req, 'Changing a PRD review'), prdReviews.update(req.params.id, req.body ?? {}))));
  api.delete('/prd-reviews/:id', wrap((req) => (prdOnly(req, 'Deleting a PRD review'), prdReviews.remove(req.params.id))));
  // Docs reviews: started and removed by the person; an agent may read them.
  api.get('/doc-reviews', wrap(() => docReviews.list()));
  api.get('/doc-reviews/:id', wrap((req) => docReviews.get(req.params.id)));
  api.get('/doc-reviews/:id/markdown', wrap((req) => ({ markdown: docReviews.markdown(req.params.id) })));
  api.post('/doc-reviews/link', wrap((req) => (prdOnly(req, 'Reading a doc from a link'), docFromLink(req.body?.url))));
  api.post('/doc-reviews/text', express.raw({ type: () => true, limit: '20mb' }), wrap(async (req) => ({ name: String(req.query.name ?? ''), text: await documentText(String(req.query.name ?? ''), req.body) })));
  api.post('/doc-reviews', wrap((req) => (prdOnly(req, 'Starting a docs review'), docReviews.start(req.body ?? {}))));
  api.post('/doc-reviews/:id/run', wrap((req) => (prdOnly(req, 'Starting a docs review'), docReviews.start({ ...(req.body ?? {}), id: req.params.id }))));
  api.delete('/doc-reviews/:id', wrap((req) => (prdOnly(req, 'Deleting a docs review'), docReviews.remove(req.params.id))));
  // To hand to a team: the PDF is made here; the Google Doc is the person's to ask for.
  api.post('/agents/:id/design-page', wrap((req) => docShares.designPage(req.params.id)));
  api.get('/doc-share/:kind/:id', wrap((req) => docShares.view(req.params.kind, req.params.id)));
  api.post('/doc-share/:kind/:id/google', wrap((req) => (prdOnly(req, 'Making a Google Doc'), docShares.google(req.params.kind, req.params.id))));
  api.get('/doc-share/:kind/:id/pdf', async (req, res) => {
    try {
      const f = await docShares.file(req.params.kind, req.params.id);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'no-store');
      if (f.pdf) return res.set('Content-Disposition', `inline; filename="${f.name}"`).type('application/pdf').send(f.pdf);
      res.set('Content-Security-Policy', DOC_CSP);
      res.set('X-Agentmgr-No-Pdf', encodeURIComponent(f.why).slice(0, 500));
      res.type('html').send(f.html);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });
  api.post('/prd-reviews/:id/fix', wrap((req) => (prdOnly(req, 'Starting an agent on the gaps'), prdReviews.fixGaps(req.params.id))));
  api.post('/findings/set', wrap((req) => hunts.set(Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [], req.body?.status, { until: req.body?.until ?? null })));
  api.post('/findings/:id/fix', wrap((req) => hunts.fix(req.params.id)));
  api.get('/findings/:id/issue', wrap((req) => hunts.issue(req.params.id)));
  api.get('/standup', wrap(() => standup.view()));
  api.post('/standup', wrap(async () => ({ ...standup.view(), latest: await standup.make({ reason: 'asked' }) })));
  api.put('/standup', wrap((req) => {
    const next = standup.update(req.body ?? {});
    saveConfig({ standup: next.settings });
    return next;
  }));
  api.get('/budgets', wrap(() => budgets.status()));
  api.put('/budgets', wrap((req) => {
    const next = budgets.update(req.body ?? {});
    saveConfig({ budgets: next });
    return budgets.status();
  }));
  api.get('/landing', wrap(() => landing.list()));
  api.put('/landing', wrap((req) => {
    const next = landing.update(req.body ?? {});
    saveConfig({ landing: next });
    return landing.list();
  }));
  api.post('/agents/:id/land/update', wrap((req) => landing.updateBranch(req.params.id, req.body ?? {})));
  api.post('/agents/:id/land/fix', wrap((req) => landing.fix(req.params.id, req.body ?? {})));
  api.get('/agents/:id/pr-impact', wrap((req) => manager.prImpact(req.params.id, req.query.url)));
  api.post('/agents/:id/pr-impact/post', wrap((req) => manager.postPrImpact(req.params.id, req.body?.url)));
  // Merged by the person unless an agent asks (an intent file can allow only that, intentspec.js).
  api.post('/agents/:id/land/merge', wrap((req) => landing.merge(req.params.id, { ...(req.body ?? {}), person: !req.headers['x-agentmgr-agent'] })));
  // Intent files (intentspec.js): check one before starting, see where an agent's ids stand, accept the rest as they are.
  api.post('/intent/check', wrap(async (req) => {
    const l2Setting = manager.l2.settings();
    let found;
    try {
      found = manager.intentIn(req.body?.attachments);
    } catch (e) {
      // A file that breaks the schema: its problems, all of them, to show beside it.
      if (e.problems) return { error: e.message, problems: e.problems, l2Setting };
      throw e;
    }
    if (!found) return { none: true, l2Setting };
    const { source, ...spec } = found;
    // With your l2 on: what it decides for this file, or why it could not run (l2design.js).
    return { ...spec, l2Setting, ...(l2Setting.on ? { l2: await manager.l2.design(source, spec.file) } : {}) };
  }));
  // Your l2 on intent files before an agent builds them: off unless you turn it on (l2design.js).
  api.get('/intent/l2', wrap(() => manager.l2.settings()));
  api.put('/intent/l2', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Whether l2 runs, and which program, is the person\'s setting, not an agent\'s');
    config.intentDesign = changeL2(config, req.body ?? {});
    saveConfig({ intentDesign: config.intentDesign });
    return manager.l2.settings();
  }));
  // Rattle (rattle.js): off unless you turn it on. Whether it is on, checking a commit's proofs and
  // taking one as it is are the person's: the check builds what an agent wrote.
  api.get('/rattle', wrap(() => manager.rattle.view()));
  api.put('/rattle', wrap((req) => {
    personOnly(req, 'Changing Rattle settings');
    config.rattle = changeRattle(config, req.body ?? {});
    saveConfig({ rattle: config.rattle });
    manager.rattle.built = false;
    return manager.rattle.view();
  }));
  api.get('/agents/:id/rattle', wrap((req) => manager.rattle.report(manager.mustGet(req.params.id).id)));
  api.post('/agents/:id/rattle/check', wrap(async (req) => {
    personOnly(req, 'The proof check');
    const { id } = manager.mustGet(req.params.id);
    if (req.body?.wait === true) return manager.rattle.check(id);
    // It can take minutes: what stops it from starting is answered, the rest shows on the page.
    const can = await manager.rattle.ready();
    if (manager.rattle.on && !can.ok) throw fail(409, can.why);
    const early = await Promise.race([manager.rattle.check(id).then((r) => ({ r }), (e) => ({ e })), new Promise((r) => setTimeout(r, 400, null))]);
    if (early?.e) throw early.e;
    return early?.r ?? { started: true };
  }));
  api.post('/agents/:id/rattle/accept', wrap((req) => {
    personOnly(req, 'Taking work that is not proved');
    return manager.rattle.accept(manager.mustGet(req.params.id).id, req.body ?? {});
  }));
  api.get('/agents/:id/intent', wrap((req) => manager.intentOf(req.params.id)));
  api.post('/agents/:id/intent/accept', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Ids are accepted without evidence by the person, not by an agent');
    return manager.acceptIntent(req.params.id, req.body ?? {});
  }));
  // On the train is your approval to merge: never an agent's own call.
  const yourTrain = (req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'What goes on the landing train is decided by the person, not by an agent');
  };
  api.get('/train', wrap(() => train.view()));
  api.post('/train', wrap((req) => {
    yourTrain(req);
    if (req.body?.all) return { added: train.addAll({ repo: req.body.repo ?? null }).length, ...train.view() };
    if (!req.body?.agent) throw fail(400, 'agent (and url) are required, or all: true');
    train.add(String(req.body.agent), req.body.url ? String(req.body.url) : null);
    return train.view();
  }));
  api.delete('/train', wrap((req) => {
    yourTrain(req);
    return train.remove(String(req.query.url ?? ''));
  }));
  // Hold: nothing starts, lands or is said for you by itself (hold.js). The person's switch.
  api.get('/hold', wrap(() => holdView()));
  api.put('/hold', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'Holding is the person\'s switch, not an agent\'s');
    if (typeof req.body?.on !== 'boolean') throw fail(400, 'on: true or false');
    const v = setHold(req.body.on);
    console.log(`[agentmgr] ${v.on ? 'on hold: nothing starts, lands or is sent by itself' : 'hold released'}`);
    // Released: each goes on now, not at its next turn.
    if (!v.on) {
      train.kick();
      backlog.dispatch().catch(() => {});
    }
    return v;
  }));
  api.get('/cleanup', wrap(() => cleanup.status()));
  api.put('/cleanup', wrap(async (req) => {
    const next = cleanup.update(req.body ?? {});
    saveConfig({ cleanup: next });
    return cleanup.status();
  }));
  api.post('/cleanup/run', wrap(async (req) => {
    const b = req.body ?? {};
    return cleanup.run({ close: b.close !== false, delete: b.delete !== false, ids: Array.isArray(b.ids) ? b.ids : null });
  }));
  api.get('/teams', wrap(() => teams.list()));
  // Roles you wrote are kept for next time; one an agent made up for its own team is not.
  api.post('/teams', wrap(async (req) => teams.create({ ...(await withFiles(req.body ?? {})), remember: !req.headers['x-agentmgr-agent'] })));
  api.get('/team-roles', wrap(() => teams.roles()));
  api.delete('/team-roles/:key', wrap((req) => teams.forgetRole(req.params.key)));
  api.post('/teams/:id/plan', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, 'The plan is approved by the person, not by an agent');
    return teams.decidePlan(req.params.id, req.body ?? {});
  }));
  api.get('/teams/:id', wrap((req) => teams.view(req.params.id)));
  api.get('/teams/:id/files/:name', wrap((req) => teams.file(req.params.id, req.params.name)));
  api.post('/teams/:id/resume', wrap((req) => teams.resume(req.params.id, req.body ?? {})));
  api.post('/teams/:id/send-back', wrap((req) => teams.sendBack(req.params.id, req.body?.note)));
  api.post('/teams/:id/fix-gaps', wrap((req) => teams.fixGaps(req.params.id, req.body?.note)));
  api.post('/teams/:id/finalize', wrap((req) => teams.finalize(req.params.id, { mode: req.body?.mode, pr: req.body?.pr, person: !req.headers['x-agentmgr-agent'] })));
  api.post('/teams/:id/stop', wrap((req) => teams.stop(req.params.id)));
  api.post('/teams/:id/ask', wrap((req) => teams.ask(req.params.id, req.body?.text)));
  api.delete('/teams/:id', wrap((req) => teams.remove(req.params.id, { agents: req.query.agents === '1' })));

  api.post('/backlog/settings', wrap((req) => backlog.settings(req.body ?? {})));
  api.patch('/backlog/:id', wrap((req) => backlog.update(req.params.id, req.body ?? {})));
  api.delete('/backlog/:id', wrap((req) => backlog.remove(req.params.id)));
  api.post('/backlog/:id/start', wrap((req) => backlog.start(req.params.id)));
  api.post('/backlog/:id/accept', wrap((req) => backlog.accept(req.params.id)));
  api.post('/backlog/:id/reopen', wrap((req) => backlog.reopen(req.params.id, req.body ?? {})));
  api.post('/backlog/:id/cancel', wrap((req) => backlog.cancel(req.params.id)));
  api.post('/backlog/:id/move', wrap((req) => backlog.move(req.params.id, req.body?.where)));
  api.post('/backlog/:id/split', wrap((req) => backlog.split(req.params.id, req.body?.parts)));
  api.post('/backlog/:id/keep-whole', wrap((req) => backlog.keepWhole(req.params.id)));
  api.get('/goals', wrap(() => goals.list()));
  api.post('/goals', wrap((req) => goals.create(req.body ?? {})));
  api.post('/goals/:id/approve', wrap((req) => goals.approve(req.params.id, req.body ?? {})));
  api.post('/goals/:id/replan', wrap((req) => goals.replan(req.params.id)));
  api.post('/goals/:id/extend', wrap((req) => goals.extend(req.params.id)));
  api.post('/goals/:id/stop', wrap((req) => goals.stop(req.params.id)));
  api.delete('/goals/:id', wrap((req) => goals.remove(req.params.id)));
  api.get('/goals/:id/summary', wrap((req) => ({ markdown: goalMarkdown(goals.view(goals.get(req.params.id))) })));
  api.get('/big', wrap(() => bigTasks.list()));
  api.post(
    '/big',
    wrap((req) => {
      if (req.body?.skills || req.body?.mcp) yourAttach(req);
      // Other machines push the shared branch and use cloud minutes or your machines: the person's call.
      if (req.body?.elsewhere && placesOf(req.body.elsewhere) && req.headers['x-agentmgr-agent']) throw fail(403, "Running a big task's parts on other machines is set by the person, not by an agent");
      return bigTasks.create(req.body ?? {});
    }),
  );
  api.post('/big/:id/approve', wrap((req) => bigTasks.approve(req.params.id, req.body ?? {})));
  api.post('/big/:id/replan', wrap((req) => bigTasks.replan(req.params.id)));
  api.post('/big/:id/stop', wrap((req) => bigTasks.stop(req.params.id)));
  api.post('/big/:id/tasks/:task/split', wrap((req) => bigTasks.split(req.params.id, req.params.task, req.body?.why ? String(req.body.why).slice(0, 300) : undefined)));
  api.post('/big/:id/tasks/:task/retry', wrap((req) => bigTasks.retry(req.params.id, req.params.task)));
  // Pushing and opening the pull request is the person's: never an agent's own call.
  api.post('/big/:id/pr', wrap((req) => {
    if (req.headers['x-agentmgr-agent']) throw fail(403, "A big task's pull request is opened by the person, not by an agent");
    return bigTasks.openPr(req.params.id, req.body ?? {});
  }));
  api.delete('/big/:id', wrap((req) => bigTasks.remove(req.params.id)));
  api.get('/big/:id/summary', wrap((req) => ({ markdown: bigMarkdown(bigTasks.view(bigTasks.get(req.params.id))) })));
  api.post('/backlog/:id/ship', wrap((req) => autopilot.shipNow(req.params.id)));
  api.post(
    '/shutdown',
    wrap((req) => {
      // Why, for the history: "restart" (with who asked), "shutdown" or "service" from the CLI.
      const why = ['restart', 'shutdown', 'service'].includes(req.body?.why) ? req.body.why : 'api';
      const by = ['app', 'update', 'auto', 'terminal'].includes(req.body?.by) ? req.body.by : null;
      setTimeout(() => shutdown(why, by), 50);
      return { ok: true };
    }),
  );

  // ---------------------------------------------------------- hub link (local only)
  api.get('/hub', wrap(() => hubLink.status()));
  api.post('/hub/join', wrap((req) => hubLink.join(req.body?.url, req.body?.code, req.body?.name)));
  api.post('/hub/leave', wrap(() => hubLink.leave()));

  // ---------------------------------------------------------- sessions (remote sign-in)

  api.get('/session', wrap((req) => ({ remote: Boolean(req.remote), authenticated: !req.remote || Boolean(
    remote.checkSession(remote.parseCookies(req.headers.cookie)[remote.SESSION_COOKIE]),
  ) })));
  api.post(
    '/login',
    wrap((req, res) => {
      if (!req.remote) return { ok: true };
      const ip = req.socket.remoteAddress;
      if (!remote.loginAllowed(ip)) throw fail(429, 'Too many attempts; try again in 15 minutes');
      const ticket = req.body?.ticket !== undefined;
      if (ticket ? !remote.useTicket(req.body.ticket) : !remote.checkToken(req.body?.token)) {
        remote.loginFailed(ip);
        throw fail(401, ticket ? 'That sign-in link was used or has expired; open it from the hub again' : 'Wrong or expired access token');
      }
      const { secret, maxAgeSec } = remote.createSession({ ua: req.headers['user-agent'], ip, via: ticket ? 'hub' : undefined });
      res.setHeader(
        'Set-Cookie',
        `${remote.SESSION_COOKIE}=${secret}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Strict`,
      );
      return { ok: true };
    }),
  );
  api.post(
    '/logout',
    wrap((req, res) => {
      remote.endSession(remote.parseCookies(req.headers.cookie)[remote.SESSION_COOKIE]);
      res.setHeader('Set-Cookie', `${remote.SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
      return { ok: true };
    }),
  );

  // ---------------------------------------------------------- remote access management (local only)

  const remoteStatus = async () => {
    const settings = remote.loadSettings();
    const urls = remote.remoteUrls(settings.port);
    return {
      ...settings,
      running: Boolean(remoteServer),
      fingerprint: remote.certificateFingerprint(),
      hostname: remote.localHostname(),
      urls: await Promise.all(
        urls.map(async (u) => ({ ...u, loginUrl: remote.loginLink(u.url), qr: await remote.qrSvg(remote.loginLink(u.url)) })),
      ),
      devices: remote.listSessions(),
    };
  };
  api.get('/remote', wrap(remoteStatus));
  api.post(
    '/remote/enable',
    wrap(async (req) => {
      const p = Number(req.body?.port) || remote.loadSettings().port;
      remote.saveSettings({ enabled: true, port: p });
      await startRemote();
      return remoteStatus();
    }),
  );
  api.post(
    '/remote/disable',
    wrap(async () => {
      remote.saveSettings({ enabled: false });
      await stopRemote();
      return remoteStatus();
    }),
  );
  api.post(
    '/remote/rotate',
    wrap(() => {
      remote.rotateToken();
      return remoteStatus();
    }),
  );
  api.delete(
    '/remote/devices/:id',
    wrap((req) => {
      remote.revokeSession(req.params.id);
      return remoteStatus();
    }),
  );

  // ---------------------------------------------------------- streaming over plain HTTP (SSE)
  // iOS Safari applies an accepted self-signed certificate to pages and fetches but not to
  // WebSockets, so the phone UI streams with Server-Sent Events and sends input with POSTs.

  const sse = (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => clearInterval(ping));
    return (msg) => res.write(`data: ${JSON.stringify(msg)}\n\n`);
  };

  const eventSinks = new Set();
  api.get('/events/stream', (req, res) => {
    const send = sse(req, res);
    send({ t: 'snapshot', agents: manager.list(), backlog: backlog.view(), goals: goals.list(), big: bigTasks.list(), projects: manager.listProjects(), races: races.list(), teams: teams.list(), built: reports.list(), background: healthView(), hold: holdView() });
    eventSinks.add(send);
    req.on('close', () => eventSinks.delete(send));
  });

  const termKind = (q) => (shellNumber(q) ? `shell:${shellNumber(q)}` : 'claude');
  // The machine terminal (Open Terminal) has no agent: its shells live under MACHINE.
  const termAgent = (id) => (id === MACHINE ? { id: MACHINE } : manager.mustGet(id));
  const attachTerm = (id, kind, client) =>
    shellNumber(kind) ? manager.attachShell(id, client, shellNumber(kind)) : manager.attach(id, client);
  api.get('/agents/:id/term/stream', (req, res) => {
    let agent;
    const kind = termKind(req.query.kind);
    try {
      agent = termAgent(req.params.id);
      if (agent.id === MACHINE) manager.plugins.check('terminal.open', { agent: null, kind: 'machine' });
      else manager.plugins.check('terminal.open', { agent: manager.auditView(agent), kind });
    } catch (err) {
      return res.status(err.status || 404).json({ error: err.message });
    }
    const send = sse(req, res);
    // Batch output so a busy terminal is a few events per second, not one per chunk.
    let pending = '';
    let timer = null;
    const flush = () => {
      timer = null;
      if (pending) send({ t: 'o', d: pending });
      pending = '';
    };
    const client = {
      send: (msg) => {
        if (msg.t === 'o') {
          pending += msg.d;
          timer ??= setTimeout(flush, 30);
        } else {
          flush();
          send(msg);
        }
      },
      close: () => res.end(),
    };
    let session;
    try {
      session = attachTerm(agent.id, kind, client);
    } catch (err) {
      send({ t: 'error', error: err.message });
      return res.end();
    }
    send({ t: 'hello', id: agent.id, kind, running: session.running, backlog: session.backlog, cols: session.cols, rows: session.rows });
    req.on('close', () => {
      clearTimeout(timer);
      session.detach();
    });
  });
  api.post(
    '/agents/:id/term/input',
    wrap((req) => {
      const agent = termAgent(req.params.id);
      if (typeof req.body?.d !== 'string') throw fail(400, 'd (string) is required');
      manager.write(agent.id, req.body.d, termKind(req.body.kind));
      if (!termReply(req.body.d)) yourTime.touch(agent.id);
      return { ok: true };
    }),
  );
  // The box under the terminal: text typed and submitted by the daemon (manager.typeIn).
  api.post(
    '/agents/:id/term/send',
    wrap((req) => {
      const agent = termAgent(req.params.id);
      if (typeof req.body?.text !== 'string') throw fail(400, 'text (string) is required');
      manager.typeIn(agent.id, req.body.text, termKind(req.body.kind));
      return { ok: true };
    }),
  );
  api.post(
    '/agents/:id/term/resize',
    wrap((req) => {
      const agent = termAgent(req.params.id);
      manager.resize(agent.id, req.body?.cols | 0, req.body?.rows | 0, termKind(req.body?.kind));
      return { ok: true };
    }),
  );
  // Screen (screen.js): this computer's screen through its own screen sharing, relayed to
  // signed-in pages. The phone has no WebSocket here (see above): a stream out, POSTs in.
  api.get('/screen', wrap(() => screen.status()));
  api.put('/screen/settings', wrap((req) => {
    saveConfig({ screen: screen.change(req.body ?? {}) });
    return screen.status();
  }));
  api.get('/screen/stream', (req, res) => {
    let send = null;
    let id;
    try {
      id = screen.open(
        {
          data: (buf) => send?.({ t: 'd', d: buf.toString('base64') }),
          end: (reason) => {
            send?.({ t: 'end', reason });
            res.end();
          },
        },
        viewer(req),
      );
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
    send = sse(req, res);
    send({ t: 'open', id });
    let open = true;
    screen.watch(id, () => open);
    req.on('close', () => {
      open = false;
      screen.close(id, 'The page closed it');
    });
  });
  api.get('/screen/clipboard', wrap(() => screen.clipboard()));
  api.put('/screen/clipboard', wrap((req) => screen.setClipboard(req.body?.text)));
  api.get('/awake', wrap(() => awake.status()));
  api.put('/awake', wrap((req) => {
    saveConfig({ awake: awake.change(req.body ?? {}) });
    return awake.status();
  }));
  api.post('/screen/input', wrap((req) => {
    if (typeof req.body?.id !== 'string' || typeof req.body?.d !== 'string') throw fail(400, 'id and d (base64) are required');
    screen.write(req.body.id, Buffer.from(req.body.d, 'base64'));
    return { ok: true };
  }));
  plugins.mount(api, express); // /api/ext/<plugin>, behind the same checks
  // AI Agent Manager as an MCP server over HTTP (mcpserver.js): JSON-RPC in, JSON out; the token checked above.
  const mcpHandle = mcpHandler({ call: apiCaller(`http://127.0.0.1:${port}`), version: pkgVersion, heard: (tool, args, ok) => plugins.emit('mcp.call', { tool, ok, args: Object.keys(args ?? {}) }) });
  app.post(MCP_PATH, async (req, res) => {
    const reply = await mcpAnswer(mcpHandle, req.body);
    if (!reply) return res.status(202).end();
    res.json(reply);
  });
  app.all(MCP_PATH, (req, res) => res.status(405).set('allow', 'POST').json({ error: 'POST JSON-RPC to this address' }));
  app.use('/api', api);

  // ---------------------------------------------------------- WebSockets (local UI and CLI)

  const wss = new WebSocketServer({ noServer: true });
  const onUpgrade = (isRemote) => (req, socket, head) => {
    req.remote = isRemote;
    if (denied(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  };

  const eventClients = new Set();
  const broadcast = (msg) => {
    const raw = JSON.stringify(msg);
    for (const ws of eventClients) ws.send(raw);
    for (const send of eventSinks) send(msg);
  };
  manager.on('change', (agent) => broadcast({ t: 'agent', agent }));
  pushScreen = (viewers) => broadcast({ t: 'screen', viewers });
  pushStandup = (latest) => broadcast({ t: 'standup', latest });
  pushValue = () => broadcast({ t: 'value' });
  pushQuality = () => broadcast({ t: 'quality' });
  pushLearning = () => broadcast({ t: 'learning', ready: learning.ready() });
  pushNews = () => broadcast({ t: 'news' });
  pushAdapt = () => broadcast({ t: 'adapt' });
  pushPlan = () => broadcast({ t: 'plan' });
  pushOps = () => broadcast({ t: 'ops' });
  pushAdvisor = () => broadcast({ t: 'advisor' });
  pushUsage = () => broadcast({ t: 'usage' });
  // Coalesced: a burst of failures is one event.
  let healthTimer = null;
  const onHealth = () => (healthTimer ??= setTimeout(() => ((healthTimer = null), broadcast({ t: 'background', background: healthView() })), 500));
  health.on('change', onHealth);
  const offTrain = train.onChange((v) => broadcast({ t: 'train', train: v }));
  const onHoldChange = (v) => broadcast({ t: 'hold', hold: v });
  holdEvents.on('change', onHoldChange);
  reports.on('change', () => broadcast({ t: 'built', reports: reports.list() }));
  manager.rules.on('change', (rules) => broadcast({ t: 'rules', rules }));
  repeats.on('change', (view) => broadcast({ t: 'repeats', repeats: view }));
  pushDrift();
  manager.on('removed', (id) => {
    broadcast({ t: 'removed', id });
    live.closeAgent(id).catch(() => {});
  });
  backlog.on('change', (view) => broadcast({ t: 'backlog', backlog: view }));
  // Goals' summaries follow their tasks and agents: sent at most every couple of seconds.
  let goalsSoon = null;
  const sendGoals = () => {
    if (goalsSoon) return;
    goalsSoon = setTimeout(() => {
      goalsSoon = null;
      broadcast({ t: 'goals', goals: goals.list() });
    }, 2000);
    goalsSoon.unref?.();
  };
  goals.on('change', sendGoals);
  let bigSoon = null;
  const sendBig = () => {
    if (bigSoon) return;
    bigSoon = setTimeout(() => {
      bigSoon = null;
      broadcast({ t: 'big', big: bigTasks.list() });
    }, 1000);
    bigSoon.unref?.();
  };
  bigTasks.on('change', sendBig);
  backlog.on('change', sendGoals);
  manager.on('change', () => Object.values(goals.data).some((g) => g.status === 'running') && sendGoals());
  const raceTimers = new Map();
  races.on('change', (id) => {
    if (raceTimers.has(id)) return;
    raceTimers.set(id, setTimeout(() => {
      raceTimers.delete(id);
      try {
        broadcast({ t: 'race', race: races.view(id) });
      } catch {}
    }, 300));
  });
  races.on('removed', (id) => broadcast({ t: 'race-removed', id }));
  const teamTimers = new Map();
  teams.on('change', (id) => {
    if (teamTimers.has(id)) return;
    teamTimers.set(id, setTimeout(() => {
      teamTimers.delete(id);
      try {
        broadcast({ t: 'team', team: teams.view(id) });
      } catch {}
    }, 300));
  });
  teams.on('removed', (id) => broadcast({ t: 'team-removed', id }));
  manager.on('projects', (projects) => {
    broadcast({ t: 'projects', projects });
    broadcast({ t: 'backlog', backlog: backlog.view() });
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/ws/events') {
      eventClients.add(ws);
      ws.send(JSON.stringify({ t: 'snapshot', agents: manager.list(), backlog: backlog.view(), goals: goals.list(), big: bigTasks.list(), projects: manager.listProjects(), races: races.list(), teams: teams.list(), built: reports.list(), rules: manager.rules.view(), repeats: repeats.view(), skillDrift: drift, background: healthView(), hold: holdView() }));
      ws.on('close', () => eventClients.delete(ws));
      return;
    }

    if (url.pathname === '/ws/screen') {
      let id;
      try {
        id = screen.open(
          {
            data: (buf) => ws.readyState === ws.OPEN && ws.send(buf),
            end: (reason) => ws.close(1000, reason.slice(0, 120)),
          },
          viewer(req),
        );
      } catch (err) {
        return ws.close(1008, err.message.slice(0, 120));
      }
      ws.on('message', (raw) => {
        try {
          screen.write(id, raw);
        } catch {}
      });
      ws.on('close', () => screen.close(id, 'The page closed it'));
      return;
    }

    const m = url.pathname.match(/^\/ws\/term\/([\w-]+)$/);
    if (!m) return ws.close(1008, 'unknown endpoint');
    let session;
    try {
      // The machine terminal has no agent; its shells live under MACHINE.
      const agent = m[1] === MACHINE ? { id: MACHINE } : manager.mustGet(m[1]);
      const client = {
        send: (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg)),
        close: () => ws.close(1000, 'agent removed'),
      };
      const kind = agent.id === MACHINE ? `shell:${shellNumber(url.searchParams.get('kind')) || 1}` : termKind(url.searchParams.get('kind'));
      session = attachTerm(agent.id, kind, client);
      client.send({ t: 'hello', id: agent.id, kind, running: session.running, backlog: session.backlog, cols: session.cols, rows: session.rows });
      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.t === 'i' && typeof msg.d === 'string') {
          manager.write(agent.id, msg.d, kind);
          if (!termReply(msg.d)) yourTime.touch(agent.id);
        } else if (msg.t === 'r') manager.resize(agent.id, msg.cols | 0, msg.rows | 0, kind);
      });
      ws.on('close', () => session.detach());
    } catch (err) {
      ws.close(1008, err.message.slice(0, 120));
    }
  });

  // ---------------------------------------------------------- listeners

  const server = http.createServer(app);
  // The MCP sessions are processes of ours: they end with the server.
  server.on('close', () => mcp.close());
  // Outlive clients' idle keep-alive sockets (Node fetch keeps them ~4s+): with the 5s
  // default, a request sent on a socket just as the server closes it fails with ECONNRESET.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.on('upgrade', onUpgrade(false));

  async function startRemote() {
    const settings = remote.loadSettings();
    if (remoteServer && remotePort === settings.port) return;
    await stopRemote();
    const { key, cert } = await remote.ensureCertificate();
    remote.accessToken(); // make sure one exists
    const srv = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
      req.remote = true;
      app(req, res);
    });
    srv.keepAliveTimeout = 65_000;
    srv.headersTimeout = 66_000;
    srv.on('upgrade', onUpgrade(true));
    await new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(settings.port, '0.0.0.0', resolve);
    });
    remoteServer = srv;
    remotePort = settings.port;
    console.log(`[agentmgr] remote access on ${remote.remoteUrls(settings.port).map((u) => u.url).join(', ')}`);
  }

  async function stopRemote() {
    if (!remoteServer) return;
    const srv = remoteServer;
    remoteServer = null;
    remotePort = null;
    await previews.stopAll();
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(() => r()));
  }

  let closing = false;
  let closingStep = null;
  // However a step hangs (an agent that never exits, a network call), the daemon is gone within this
  // time: what it holds is saved first, so its agents resume after.
  const SHUTDOWN_CAP_MS = Number(process.env.AGENTMGR_SHUTDOWN_CAP_MS) || 60_000;
  async function shutdown(reason, by = null) {
    if (closing) return;
    closing = true;
    closingStep = 'stopping its services';
    const started = Date.now();
    setTimeout(() => {
      console.error(`[agentmgr] shutdown stuck ${closingStep} after ${Math.round((Date.now() - started) / 1000)} s; saving and exiting`);
      try {
        manager.store.saveNow();
      } catch {}
      try {
        if (fs.readFileSync(paths.pid, 'utf8').trim() === String(process.pid)) fs.unlinkSync(paths.pid);
      } catch {}
      process.exit(0);
    }, SHUTDOWN_CAP_MS);
    recordHistory({ kind: 'stop', why: reason.startsWith('SIG') ? 'signal' : reason, ...(by ? { by } : {}) });
    cleanup.close();
    landing.close();
    standup.close();
    value.close();
    quality.close();
    weekly.close();
    news.close();
    adapt.close();
    system.close();
    milestones.close();
    decisions.close();
    advisor.close();
    usage.close();
    health.off('change', onHealth);
    offTrain();
    holdEvents.off('change', onHoldChange);
    train.close();
    debt.close();
    reviews.close();
    hunts.close();
    prdReviews.close();
    benches.close();
    evals.close();
    manager.behaviors.close();
    autopilot.close();
    autonomy.close();
    goals.close();
    bigTasks.close();
    worklog.close();
    clearInterval(countTime);
    yourTime.close();
    triggers.close();
    budgets.close();
    playbooks.close();
    updates.close();
    clearInterval(updates.autoTimer);
    const sharesClosed = shares.close();
    clearInterval(focusTick);
    slackbot.stop();
    cloud.close();
    mcp.close();
    assistant.close();
    screen.closeAll('AI Agent Manager is shutting down');
    awake.stop();
    console.log(`[agentmgr] shutting down (${reason}); closing agents so their sessions are saved`);
    builder.stopAll();
    closingStep = 'closing agents';
    await manager.stopAll({ final: true });
    closingStep = 'saving';
    await manager.flush().catch((err) => console.error(`[agentmgr] final flush failed: ${err.message}`));
    closingStep = 'ending shared previews';
    await sharesClosed; // previews posted on pull requests marked as ended
    closingStep = 'closing remote access';
    try {
      if (fs.readFileSync(paths.pid, 'utf8').trim() === String(process.pid)) fs.unlinkSync(paths.pid);
    } catch {}
    await stopRemote();
    live.stop();
    hubLink.stop();
    stalls.stop();
    server.close();
    process.exit(0);
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  recordStart({ version: about({ port }).version }); // before the pid file: a leftover one means the last one crashed
  fs.writeFileSync(paths.pid, String(process.pid));
  // The log kept to about 10 MB (and the one before it).
  trimLog(paths.log);
  setInterval(() => trimLog(paths.log), 3_600_000).unref();
  if (remote.loadSettings().enabled) {
    await startRemote().catch((err) => console.error(`[agentmgr] remote access not started: ${err.message}`));
  }
  // On hold: agents from before the restart wait for you too.
  if (config.autoResume && !held()) {
    manager.resumeAll().then((ids) => {
      if (ids.length) console.log(`[agentmgr] resumed ${ids.length} agent(s) from before the restart: ${ids.join(', ')}`);
    });
  }
  manager.refreshAll().catch(() => {});
  hubLink.start();
  // A cloud runner joins its hub by itself on first start (AGENTMGR_HUB_URL and AGENTMGR_HUB_CODE: an
  // invite, or the hub's runner token), and stays joined across restarts (the link is kept on disk).
  if (process.env.AGENTMGR_HUB_URL && process.env.AGENTMGR_HUB_CODE && !hubLink.status().joined) {
    hubLink
      .join(process.env.AGENTMGR_HUB_URL, process.env.AGENTMGR_HUB_CODE, process.env.AGENTMGR_RUNNER_NAME || undefined)
      .then((st) => console.log(`[agentmgr] joined the hub ${st.url} as ${st.name}`))
      .catch((err) => console.error(`[agentmgr] could not join the hub ${process.env.AGENTMGR_HUB_URL}: ${err.message}`));
  }
  return {
    hunts,
    hubLink,
    updates,
    server,
    manager,
    teams,
    cleanup,
    landing,
    triggers,
    budgets,
    playbooks,
    assistant,
    backlog,
    live,
    url: `http://${host}:${port}`,
    startRemote,
    stopRemote,
    get remoteServer() {
      return remoteServer;
    },
  };
}
