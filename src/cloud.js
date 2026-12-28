// Cloud runs: an agent that runs on GitHub's machines (GitHub Actions), so the work goes on while
// this computer is off. Set up once per project: a workflow file added to the repository by a pull
// request you merge, and the Claude token as a repository secret. A run starts that workflow with
// the request; Claude Code works in a fresh checkout on a runner, the result is pushed to a
// branch (agentmgr/cloud-<id>) with a pull request, and the agent's brief and log are kept as the
// run's artifact. Agent Manager follows the run while it is on (and picks it up again when it
// comes back), shows the brief and the pull request, and Continue here starts a local agent on
// that branch. Runs use the repository's Actions minutes.
//
// Move to cloud: an agent working here hands its work to a run before the computer goes off. Its
// changes are committed to its branch and pushed, its session is closed, and a run starts from that
// branch, told the request, the brief so far and the end of the conversation. Continue here then
// brings the run's commits back into the same agent and resumes it.
//
// On the runner, the project's dependencies are installed before the agent starts, from a cache
// kept between runs, and the agent checks pages it changed in a headless Chrome (`agentmgr look
// --out`). Its screenshots come back with the run, and with Continue here they join the agent's own.
// A workflow file from an older version is offered an update, in a pull request like the setup.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths } from './config.js';
import { parseBrief } from './brief.js';
import { MAX_LOOKS } from './look.js';

export const WORKFLOW = '.github/workflows/agentmgr-cloud.yml';
export const WORKFLOW_VERSION = 3;
/** The version a workflow file says it is (files from before versions are 1). */
export const workflowVersion = (text) => Number(/^# agentmgr-cloud-workflow: (\d+)/m.exec(String(text ?? ''))?.[1] ?? 1);
const POLL_MS = 30_000;
const err = (status, message) => Object.assign(new Error(message), { status });

/** owner/repo from a GitHub remote URL, or null. */
export function githubSlug(url) {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(String(url ?? '').trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

// The workflow: inputs reach the shell only through env (never pasted into a script), the
// agent's notes stay out of the commit, and the pull request is opened with the run's own token.
export const workflowYaml = () => `# Added by AI Agent Manager: cloud runs (an agent on GitHub Actions). Started from Agent Manager.
# agentmgr-cloud-workflow: ${WORKFLOW_VERSION}
name: Agent Manager cloud agent
run-name: "agentmgr \${{ inputs.run_id }}"
on:
  workflow_dispatch:
    inputs:
      run_id:
        description: Agent Manager run id
        required: true
      intent:
        description: What to do
        required: true
      base:
        description: Branch to start from (empty for the default branch)
        required: false
      open_pr:
        description: Open a pull request (no for a big task's part, brought back by Agent Manager)
        required: false
        default: 'yes'
permissions:
  contents: write
  pull-requests: write
jobs:
  agent:
    runs-on: ubuntu-latest
    timeout-minutes: 90
    env:
      RUN_ID: \${{ inputs.run_id }}
      INTENT: \${{ inputs.intent }}
      # Chrome's sandbox is not allowed on Ubuntu 24.04 runners; the pages opened are the agent's own.
      AGENTMGR_BROWSER_NO_SANDBOX: '1'
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ inputs.base || github.event.repository.default_branch }}
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      # Downloads kept between runs (packages, not built folders): a run starts ready sooner.
      - uses: actions/cache@v4
        with:
          path: |
            ~/.npm
            ~/.cache/pip
            ~/.cache/yarn
            ~/.local/share/pnpm/store
            ~/go/pkg/mod
          key: agentmgr-\${{ runner.os }}-\${{ hashFiles('**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/requirements*.txt', '**/go.sum') }}
          restore-keys: agentmgr-\${{ runner.os }}-
      - name: Install Claude Code and the screenshot tool
        run: |
          npm install -g @anthropic-ai/claude-code
          npm install -g --ignore-scripts ai-agentmanager
      - name: Install the project's dependencies
        continue-on-error: true
        run: |
          set +e
          mkdir -p "$RUNNER_TEMP/agentmgr"
          START=$(date +%s)
          CODE=0
          {
            if [ -f package-lock.json ]; then npm ci --no-audit --no-fund || CODE=1
            elif [ -f pnpm-lock.yaml ]; then { corepack enable && pnpm install --frozen-lockfile; } || CODE=1
            elif [ -f yarn.lock ]; then { corepack enable && yarn install; } || CODE=1
            elif [ -f package.json ]; then npm install --no-audit --no-fund || CODE=1
            fi
            if [ -f requirements.txt ]; then pip install -r requirements.txt || CODE=1; fi
            if [ -f go.mod ]; then go mod download || CODE=1; fi
          } > "$RUNNER_TEMP/agentmgr/install.txt" 2>&1
          echo "exit $CODE in $(( $(date +%s) - START )) s" >> "$RUNNER_TEMP/agentmgr/install.txt"
          exit $CODE
      - name: Run the agent
        env:
          CLAUDE_CODE_OAUTH_TOKEN: \${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
        run: |
          case "$RUN_ID" in *[!a-z0-9]*|"") echo "bad run id"; exit 1;; esac
          git checkout -b "agentmgr/cloud-$RUN_ID"
          mkdir -p "$RUNNER_TEMP/agentmgr"
          PROMPT="$INTENT

          You are running unattended on a GitHub Actions runner for AI Agent Manager: nobody can answer questions, so decide reasonably and say what you assumed. Work in this repository, run its tests or build to check your work, and do not commit, push or open a pull request yourself (that is done after you). The project's dependencies were installed before you started; how that went is at the end of $RUNNER_TEMP/agentmgr/install.txt. When your change affects what a person sees in a browser, check it in a real browser: start the app and run \\\`agentmgr look <url> --out $RUNNER_TEMP/agentmgr/looks --label <page>\\\` (local addresses only; add --phone for a phone-sized screen, --full for the whole page, and --step click:<selector>, type:<selector>=<text>, key:<key>, wait-for:<selector> or wait:<ms> to get there). Before you change a page, take one with --before and a label, then the same label after. It prints the console errors and failed requests and the screenshot's path: open the image and look at it, and fix what your change broke. The screenshots go to the person with your work; do not commit them. Before you stop, write $RUNNER_TEMP/agentmgr/BRIEF.md with these sections: ## Problem, ## Solution, ## Checks (one '- [x]' or '- [ ]' line per check you ran), ## Results (a line 'Outcome: done', 'Outcome: partial' or 'Outcome: blocked', then '- Delivered: ...' lines and '- Not done: ...' lines)."
          set +e
          claude -p "$PROMPT" --permission-mode bypassPermissions --max-turns 200 > "$RUNNER_TEMP/agentmgr/log.txt" 2>&1
          echo "claude exit $?" >> "$RUNNER_TEMP/agentmgr/log.txt"
          exit 0
      - name: Push the branch and open the pull request
        env:
          GH_TOKEN: \${{ github.token }}
          OPEN_PR: \${{ inputs.open_pr }}
        run: |
          git config user.name "AI Agent Manager"
          git config user.email "agentmgr@users.noreply.github.com"
          git add -A
          if git diff --cached --quiet; then echo "No changes" > "$RUNNER_TEMP/agentmgr/result.txt"; exit 0; fi
          git commit -q -m "$(printf '%s' "$INTENT" | head -c 72)"
          git push -q origin "agentmgr/cloud-$RUN_ID"
          if [ "$OPEN_PR" = "no" ]; then echo "Branch pushed: agentmgr/cloud-$RUN_ID" > "$RUNNER_TEMP/agentmgr/result.txt"; exit 0; fi
          BODY="$RUNNER_TEMP/agentmgr/BRIEF.md"; [ -f "$BODY" ] || { echo "The agent wrote no brief." > "$BODY"; }
          gh pr create --head "agentmgr/cloud-$RUN_ID" --title "$(printf '%s' "$INTENT" | head -c 72)" --body-file "$BODY" > "$RUNNER_TEMP/agentmgr/result.txt" 2>&1 || echo "Branch pushed; the pull request could not be opened (allow GitHub Actions to create pull requests in the repository settings)" >> "$RUNNER_TEMP/agentmgr/result.txt"
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: agentmgr-\${{ inputs.run_id }}
          path: \${{ runner.temp }}/agentmgr/
          retention-days: 14
`;

export class Cloud {
  constructor({ manager, run, gh = 'gh', token = () => '', log = () => {}, file = path.join(paths.home, 'cloud.json'), pollMs = POLL_MS, notify = () => {}, recent = () => '' } = {}) {
    this.manager = manager;
    this.recent = recent; // (agent) → the end of its conversation, as text
    this.run = run; // (cmd, args, opts) → stdout
    this.gh = gh;
    this.token = token;
    this.log = log;
    this.file = file;
    this.notify = notify;
    this.data = this.load();
    this.timer = setInterval(() => this.follow().catch((e) => this.log(`cloud: ${e.message}`)), pollMs);
    this.timer.unref?.();
  }

  load() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { runs: d.runs ?? [], setups: d.setups ?? {} };
    } catch {
      return { runs: [], setups: {} };
    }
  }

  save() {
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 1));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  close() {
    clearInterval(this.timer);
  }

  /** A project's GitHub repository (owner/repo), from its folder's origin or its URL. */
  async slugOf(entry) {
    if (!entry) throw err(404, 'No such project');
    if (entry.repo && githubSlug(entry.repo)) return githubSlug(entry.repo);
    const dir = entry.dir ?? entry.path;
    const url = dir ? await this.run('git', ['remote', 'get-url', 'origin'], { cwd: dir }).catch(() => '') : '';
    const slug = githubSlug(url);
    if (!slug) throw err(409, 'Cloud runs need the project on GitHub (its origin remote)');
    return slug;
  }

  project(ref) {
    const p = this.manager.resolveProject(ref);
    if (!p) throw err(404, `No project "${ref}"`);
    return p;
  }

  /**
   * Whether the workflow is on the default branch (runs can start) and the secret is set; and
   * whether the workflow is from an older version (`outdated`: runs work, without what came since).
   */
  async status(ref, entry = this.project(ref)) {
    const slug = await this.slugOf(entry);
    const content = await this.run(this.gh, ['api', `repos/${slug}/contents/${WORKFLOW}`, '--jq', '.content'], {}).then(String, () => null);
    const has = content !== null;
    const version = has ? workflowVersion(Buffer.from(content.replace(/\s+/g, ''), 'base64').toString('utf8')) : null;
    const secret = await this.run(this.gh, ['secret', 'list', '-R', slug, '--json', 'name', '--jq', '.[].name'], {}).then((o) => String(o).split('\n').includes('CLAUDE_CODE_OAUTH_TOKEN'), () => null);
    const s = { slug, workflow: has, secret, setupPr: this.data.setups[slug]?.pr ?? null, version, outdated: has && version < WORKFLOW_VERSION, updatePr: (has && version < WORKFLOW_VERSION && this.data.setups[slug]?.updatePr) || null };
    return { ...s, ready: Boolean(has && secret !== false) };
  }

  /** The workflow's file on a new branch of the default one, through the API; → the pull request. */
  async proposeWorkflow(slug, branch, { message, title, body, sha = null }) {
    const base = String(await this.run(this.gh, ['api', `repos/${slug}`, '--jq', '.default_branch'], {})).trim();
    const head = String(await this.run(this.gh, ['api', `repos/${slug}/git/ref/heads/${base}`, '--jq', '.object.sha'], {})).trim();
    await this.run(this.gh, ['api', '-X', 'POST', `repos/${slug}/git/refs`, '-f', `ref=refs/heads/${branch}`, '-f', `sha=${head}`], {}).catch(() => {});
    await this.run(this.gh, ['api', '-X', 'PUT', `repos/${slug}/contents/${WORKFLOW}`, '-f', `message=${message}`, '-f', `content=${Buffer.from(workflowYaml()).toString('base64')}`, '-f', `branch=${branch}`, ...(sha ? ['-f', `sha=${sha}`] : [])], {});
    return String(await this.run(this.gh, ['pr', 'create', '-R', slug, '--head', branch, '--base', base, '--title', title, '--body', body], {})).trim().split('\n').pop();
  }

  /** The person's Update: an older workflow file replaced by this version's, in a pull request to merge. */
  async update(ref) {
    const entry = this.project(ref);
    const st = await this.status(ref, entry);
    if (!st.workflow) throw err(409, 'Set up cloud runs for this project first');
    if (!st.outdated) return st;
    const sha = String(await this.run(this.gh, ['api', `repos/${st.slug}/contents/${WORKFLOW}`, '--jq', '.sha'], {})).trim();
    const pr = await this.proposeWorkflow(st.slug, `agentmgr/update-cloud-workflow-${WORKFLOW_VERSION}`, {
      sha,
      message: 'Update the Agent Manager cloud agent workflow',
      title: 'Update the Agent Manager cloud agent workflow',
      body: "Cloud runs start sooner and check pages in a browser: the project's dependencies are installed before the agent starts, from a cache kept between runs (packages only), and the agent takes screenshots of pages it changed with a headless Chrome (`agentmgr look --out`), which come back to Agent Manager with the run. A run can also skip opening a pull request (`open_pr: no`), for a big task's part that Agent Manager brings back to the big task's shared branch. Still workflow_dispatch only: nothing runs until a run is started.",
    });
    this.data.setups[st.slug] = { ...this.data.setups[st.slug], updatePr: pr };
    this.save();
    this.log(`cloud: update pull request for ${st.slug}: ${pr}`);
    return { ...st, updatePr: pr };
  }

  /**
   * The person's Set up: the token as a repository secret, and the workflow file in a pull
   * request (on a branch of its own, through the API: the checkout here is left alone).
   */
  async setup(ref) {
    const entry = this.project(ref);
    const slug = await this.slugOf(entry);
    const token = this.token();
    if (!token) throw err(409, 'Give Agent Manager a Claude token first: run `claude setup-token` and keep it with `agentmgr secret set CLAUDE_CODE_OAUTH_TOKEN` (or in Settings → Containers)');
    await this.run(this.gh, ['secret', 'set', 'CLAUDE_CODE_OAUTH_TOKEN', '-R', slug], { input: token }); // on stdin, never on a command line
    const st = await this.status(ref);
    if (st.workflow) return { ...st, secretSet: true };
    const pr = await this.proposeWorkflow(slug, 'agentmgr/add-cloud-workflow', {
      message: 'Add the Agent Manager cloud agent workflow',
      title: 'Add the Agent Manager cloud agent workflow',
      body: 'Lets AI Agent Manager start agents on GitHub Actions (workflow_dispatch only: nothing runs until a run is started). The Claude token is the repository secret CLAUDE_CODE_OAUTH_TOKEN. Merge it to turn cloud runs on.',
    });
    this.data.setups[slug] = { pr, at: new Date().toISOString() };
    this.save();
    this.log(`cloud: setup pull request for ${slug}: ${pr}`);
    return { ...st, secretSet: true, setupPr: pr };
  }

  list() {
    return [...this.data.runs].reverse();
  }

  /** Start a run: the workflow with the request; the run on GitHub is found a moment later. */
  async start(ref, intent, { base = '', entry = this.project(ref), pr = true } = {}) {
    const text = String(intent ?? '').trim();
    if (!text) throw err(400, 'What should the agent do?');
    if (text.length > 20_000) throw err(400, 'That request is too long for a workflow input');
    const st = await this.status(ref, entry);
    if (!st.workflow) throw err(409, st.setupPr ? `Merge the setup pull request first: ${st.setupPr}` : 'Set up cloud runs for this project first');
    this.manager.orgRules?.checkCloud(st.slug); // the hub's policies (orgrules.js)
    const id = crypto.randomBytes(5).toString('hex');
    // No pull request: asked of a workflow that has the input (3 on); an older one's is closed when collected.
    const noPr = !pr && st.version >= 3;
    await this.run(this.gh, ['workflow', 'run', path.basename(WORKFLOW), '-R', st.slug, '-f', `run_id=${id}`, '-f', `intent=${text}`, ...(base ? ['-f', `base=${base}`] : []), ...(noPr ? ['-f', 'open_pr=no'] : [])], {});
    const r = { id, project: entry.shortcut, slug: st.slug, intent: text, base: base || null, noPr: !pr, status: 'queued', at: new Date().toISOString(), runId: null, url: null, pr: null, brief: null, result: null };
    this.data.runs.push(r);
    this.data.runs = this.data.runs.slice(-200);
    this.save();
    this.log(`cloud: started ${id} in ${st.slug}`);
    return r;
  }

  /** Each run not finished: find it on GitHub, follow it, and collect it when it ends. */
  async follow() {
    for (const r of this.data.runs.filter((x) => !['completed', 'failed', 'cancelled'].includes(x.status))) {
      const list = JSON.parse(String(await this.run(this.gh, ['run', 'list', '-R', r.slug, '--workflow', path.basename(WORKFLOW), '--json', 'databaseId,displayTitle,status,conclusion,url', '-L', '50'], {})));
      const gh = list.find((x) => x.displayTitle === `agentmgr ${r.id}` || (r.runId && x.databaseId === r.runId));
      if (!gh) continue;
      Object.assign(r, { runId: gh.databaseId, url: gh.url, status: gh.status === 'completed' ? 'collecting' : gh.status });
      if (gh.status === 'completed') await this.collect(r, gh.conclusion);
      this.save();
    }
  }

  async collect(r, conclusion) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentmgr-cloud-'));
    try {
      await this.run(this.gh, ['run', 'download', String(r.runId), '-R', r.slug, '-n', `agentmgr-${r.id}`, '-D', dir], {});
      const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
      const brief = read('BRIEF.md');
      r.brief = brief ? brief.slice(0, 20_000) : null;
      r.outcome = brief ? parseBrief(brief).results?.outcome ?? null : null;
      r.result = (read('result.txt') ?? '').trim().slice(0, 500) || null;
      r.logTail = (read('log.txt') ?? '').trim().split('\n').slice(-20).join('\n').slice(-3000) || null;
      r.install = (read('install.txt') ?? '').trim().split('\n').pop()?.slice(0, 200) || null;
      r.looks = this.keepLooks(r.id, path.join(dir, 'looks'));
    } catch (e) {
      r.result = `The run's notes could not be downloaded: ${e.message}`;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    const prs = JSON.parse(String(await this.run(this.gh, ['pr', 'list', '-R', r.slug, '--head', `agentmgr/cloud-${r.id}`, '--state', 'all', '--json', 'url,state'], {}).catch(() => '[]')) || '[]');
    r.pr = prs[0]?.url ?? null;
    if (r.noPr && r.pr && prs[0]?.state === 'OPEN') {
      // Asked for none (a big task's part) but the workflow is older: its branch is what comes back.
      await this.run(this.gh, ['pr', 'close', r.pr, '-R', r.slug, '--comment', 'Opened by an older Agent Manager workflow: this run is part of a big task, and its branch is brought back to the big task\'s shared branch instead.'], {}).catch(() => {});
      r.pr = null;
    }
    r.status = conclusion === 'success' ? 'completed' : conclusion === 'cancelled' ? 'cancelled' : 'failed';
    r.endedAt = new Date().toISOString();
    this.log(`cloud: ${r.id} ${r.status}${r.pr ? `: ${r.pr}` : ''}`);
    this.notify(r);
  }

  /** Where a run's screenshots are kept here. */
  looksDir(id) {
    return path.join(path.dirname(this.file), 'cloud-looks', id);
  }

  /**
   * The screenshots a run took (`agentmgr look --out` on the runner), copied from its artifact:
   * only PNGs (and their WebM videos) named as look names them, with their entries' fields checked (the runner wrote them).
   */
  keepLooks(id, from) {
    let list = [];
    try {
      list = JSON.parse(fs.readFileSync(path.join(from, 'looks.json'), 'utf8'));
    } catch {
      return [];
    }
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
    const issues = (v) => (Array.isArray(v) ? v.slice(0, 30).map((x) => ({ type: str(x?.type, 40), text: str(x?.text, 400), url: str(x?.url, 300), status: typeof x?.status === 'number' ? x.status : str(x?.status, 80) })) : []);
    const dir = this.looksDir(id);
    const kept = [];
    for (const e of (Array.isArray(list) ? list : []).slice(-MAX_LOOKS)) {
      const file = str(e?.file, 120);
      if (!file || !/^[\w.-]+\.png$/.test(file) || !fs.existsSync(path.join(from, file))) continue;
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(from, file), path.join(dir, file));
      const video = str(e.video, 120);
      const hasVideo = Boolean(video && /^[\w.-]+\.webm$/.test(video) && fs.existsSync(path.join(from, video)));
      if (hasVideo) fs.copyFileSync(path.join(from, video), path.join(dir, video));
      const flag = e.flag && typeof e.flag === 'object' ? { name: str(e.flag.name, 80), state: e.flag.state === 'on' ? 'on' : 'off', value: str(e.flag.value, 100), via: str(e.flag.via, 20) } : null;
      kept.push({ n: kept.length + 1, at: str(e.at, 40), url: str(e.url, 300), asked: str(e.asked, 300), label: str(e.label, 120), before: e.before === true, ...(hasVideo ? { video } : {}), ...(flag?.name ? { flag } : {}), phone: e.phone === true, device: null, title: str(e.title, 200), status: typeof e.status === 'number' ? e.status : null, errors: issues(e.errors), failed: issues(e.failed), stepError: str(e.stepError, 300), steps: Number(e.steps) || 0, file, ms: Number(e.ms) || 0, cloud: id });
    }
    return kept;
  }

  /** A run's screenshot file here, or a 404. */
  lookFile(id, name) {
    const r = this.data.runs.find((x) => x.id === id);
    if (!r || !/^[\w.-]+\.(png|webm)$/.test(name) || !(r.looks ?? []).some((l) => l.file === name || l.video === name)) throw err(404, 'No such screenshot');
    return path.join(this.looksDir(id), name);
  }

  /** The run's screenshots join the agent's own (Proof, the scorecard), told apart as from the cloud. */
  giveLooks(r, agentId) {
    if (!r.looks?.length) return;
    try {
      this.manager.looks?.adopt(agentId, this.looksDir(r.id), r.looks);
    } catch (e) {
      this.log(`cloud: ${r.id}'s screenshots weren't added to the agent: ${e.message}`);
    }
  }

  /** Seen in the inbox: no longer shown there. */
  seen(id) {
    const r = this.data.runs.find((x) => x.id === id);
    if (!r) throw err(404, 'No such cloud run');
    r.seen = true;
    this.save();
    return r;
  }

  /**
   * Move to cloud: this agent's work goes on on GitHub Actions. Its changes are committed to its
   * branch and pushed, its session closed, and a run started from the branch with what it knows.
   * An agent in the middle of a turn needs `force` (the person's "Move anyway").
   */
  async move(agentId, { force = false } = {}) {
    const a = this.manager.mustGet(agentId);
    const cwd = a.workdir;
    if (!cwd || !a.worktree) throw err(409, 'Only an agent working on its own branch of a repository can move to the cloud');
    // Its project, or else its own repository (an agent's project need not be one you added).
    const entry = this.manager.projectEntry(a) ?? { shortcut: null, repo: a.repo ?? null, dir: a.sourceDir ?? cwd };
    const there = a.cloud?.runId && this.data.runs.find((x) => x.id === a.cloud.runId);
    if (there && !['completed', 'failed', 'cancelled'].includes(there.status)) throw err(409, 'It is already working in the cloud');
    const rt = this.manager.runtimes.get(a.id);
    if (rt?.pty && rt.busy && !force) throw err(409, `${a.name} is working; moving it now interrupts its current step`);
    const st = await this.status(null, entry);
    if (!st.workflow) throw err(409, st.setupPr ? `Merge the setup pull request first: ${st.setupPr}` : 'Set up cloud runs for this project first (☰ → Cloud runs)');
    const branch = String(await this.run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd })).trim();
    if (!branch || branch === 'HEAD') throw err(409, 'Its folder is not on a branch');
    // Closed first, so nothing changes the files between the snapshot and the push.
    const wasOpen = Boolean(rt?.pty);
    await this.manager.stop(a.id);
    let r;
    try {
      if (String(await this.run('git', ['status', '--porcelain'], { cwd })).trim()) {
        await this.run('git', ['add', '-A'], { cwd });
        await this.run('git', ['commit', '-q', '--no-verify', '-m', 'Work in progress, moved to the cloud by AI Agent Manager'], { cwd });
      }
      await this.run('git', ['push', '-q', 'origin', `HEAD:refs/heads/${branch}`], { cwd });
      r = await this.start(null, this.handoff(a, branch), { base: branch, entry });
    } catch (e) {
      // Not moved: it carries on here, as it was.
      if (wasOpen) this.manager.start(a.id);
      throw err(e.status ?? 502, `Not moved to the cloud${wasOpen ? ' (it carries on here)' : ''}: ${e.message.split('\n')[0]}`);
    }
    r.from = { agent: a.id, name: a.name, branch };
    this.save();
    this.manager.patch(a.id, { cloud: { runId: r.id, branch, at: new Date().toISOString() } });
    this.log(`cloud: ${a.name} moved to the cloud as ${r.id}`);
    return r;
  }

  /** What the cloud agent is told: the request, where to start, the brief so far and the end of the conversation. */
  handoff(a, branch) {
    const brief = a.brief ? ['problem', 'solution', 'checks', 'results', 'risks'].map((k) => (a.brief[k] && (typeof a.brief[k] === 'string' || Object.keys(a.brief[k]).length) ? `${k}: ${typeof a.brief[k] === 'string' ? a.brief[k] : JSON.stringify(a.brief[k])}` : null)).filter(Boolean).join('\n') : '';
    const said = String(this.recent(a) ?? '').trim();
    const head = `${a.intent}\n\n---\nThis continues work an agent started on the person's computer, which may be off now. You start from its branch (${branch}): its commits so far are that agent's, the last one perhaps a snapshot of its unfinished changes. Read what it did (git log, git diff against the default branch), check it, and finish the request.`;
    const tail = [brief && `\n\nIts brief so far:\n${brief}`, said && `\n\nThe end of its conversation:\n${said}`].filter(Boolean).join('');
    return `${head}${tail}`.slice(0, 19_500);
  }

  /** Continue here, for a run an agent moved to: its commits back into that agent, which resumes. */
  async bringBack(r) {
    const a = this.manager.get(r.from.agent);
    const cwd = a?.workdir;
    if (!cwd || !fs.existsSync(cwd)) return null;
    const cloudBranch = `agentmgr/cloud-${r.id}`;
    let got = 'nothing came back: the cloud agent made no changes';
    try {
      await this.run('git', ['fetch', '-q', 'origin', cloudBranch], { cwd });
      await this.run('git', ['merge', '-q', '--ff-only', 'FETCH_HEAD'], { cwd });
      got = `its commits are now on your branch (${r.from.branch})`;
    } catch (e) {
      if (!/couldn't find remote ref|not found/i.test(e.message)) got = `its commits are on ${cloudBranch}, but couldn't be brought into your branch by themselves (${e.message.split('\n')[0]}): merge them (git fetch origin ${cloudBranch} && git merge FETCH_HEAD)`;
    }
    this.manager.patch(a.id, { cloud: null });
    r.continuedBy = a.id;
    this.save();
    this.giveLooks(r, a.id);
    this.manager.tell(a.id, `You're back on the person's computer. While it was off, a cloud agent on GitHub Actions went on with this work (run ${r.id}, ${r.status}${r.outcome ? `, outcome ${r.outcome}` : ''}): ${got}.${r.pr ? ` It opened the pull request ${r.pr} from ${cloudBranch}; push to your own branch as usual, and when you open yours, close that one as replaced.` : ''}${r.brief ? `\n\nIts brief:\n${r.brief.slice(0, 4000)}` : ''}\n\nCheck what it did, then finish what is left.`, { source: 'app' });
    return this.manager.get(a.id);
  }

  /** Continue here: a local agent on the run's branch, told what the cloud agent did. */
  continueHere(id) {
    const r = this.data.runs.find((x) => x.id === id);
    if (!r) throw err(404, 'No such cloud run');
    if (!['completed', 'failed'].includes(r.status)) throw err(409, 'The run has not finished yet');
    // The agent that moved there takes it back, as long as it is still here.
    if (r.from?.agent && this.manager.get(r.from.agent)) return this.bringBack(r).then((a) => a ?? this.startHere(r));
    return this.startHere(r);
  }

  startHere(r) {
    const note = `Continue the work a cloud agent did on GitHub Actions for this request: ${r.intent}\nIts branch is agentmgr/cloud-${r.id}${r.pr ? ` and its pull request ${r.pr}` : ''}. Check out that branch (git fetch origin agentmgr/cloud-${r.id}), read what it did, check it, and finish what it left.${r.brief ? `\n\nIts brief:\n${r.brief.slice(0, 4000)}` : ''}`;
    const [a] = this.manager.createMany([note], { project: r.project, name: `cloud-${r.id}` });
    r.continuedBy = a.id;
    this.save();
    this.giveLooks(r, a.id);
    return a;
  }
}
