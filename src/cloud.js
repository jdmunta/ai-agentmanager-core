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
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths } from './config.js';
import { parseBrief } from './brief.js';

export const WORKFLOW = '.github/workflows/agentmgr-cloud.yml';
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
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ inputs.base || github.event.repository.default_branch }}
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install Claude Code
        run: npm install -g @anthropic-ai/claude-code
      - name: Run the agent
        env:
          CLAUDE_CODE_OAUTH_TOKEN: \${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
        run: |
          case "$RUN_ID" in *[!a-z0-9]*|"") echo "bad run id"; exit 1;; esac
          git checkout -b "agentmgr/cloud-$RUN_ID"
          mkdir -p "$RUNNER_TEMP/agentmgr"
          PROMPT="$INTENT

          You are running unattended on a GitHub Actions runner for AI Agent Manager: nobody can answer questions, so decide reasonably and say what you assumed. Work in this repository, run its tests or build to check your work, and do not commit, push or open a pull request yourself (that is done after you). Before you stop, write $RUNNER_TEMP/agentmgr/BRIEF.md with these sections: ## Problem, ## Solution, ## Checks (one '- [x]' or '- [ ]' line per check you ran), ## Results (a line 'Outcome: done', 'Outcome: partial' or 'Outcome: blocked', then '- Delivered: ...' lines and '- Not done: ...' lines)."
          set +e
          claude -p "$PROMPT" --permission-mode bypassPermissions --max-turns 200 > "$RUNNER_TEMP/agentmgr/log.txt" 2>&1
          echo "claude exit $?" >> "$RUNNER_TEMP/agentmgr/log.txt"
          exit 0
      - name: Push the branch and open the pull request
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          git config user.name "AI Agent Manager"
          git config user.email "agentmgr@users.noreply.github.com"
          git add -A
          if git diff --cached --quiet; then echo "No changes" > "$RUNNER_TEMP/agentmgr/result.txt"; exit 0; fi
          git commit -q -m "$(printf '%s' "$INTENT" | head -c 72)"
          git push -q origin "agentmgr/cloud-$RUN_ID"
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

  /** Whether the workflow is on the default branch (runs can start) and the secret is set. */
  async status(ref, entry = this.project(ref)) {
    const slug = await this.slugOf(entry);
    const has = await this.run(this.gh, ['api', `repos/${slug}/contents/${WORKFLOW}`, '--jq', '.sha'], {}).then(() => true, () => false);
    const secret = await this.run(this.gh, ['secret', 'list', '-R', slug, '--json', 'name', '--jq', '.[].name'], {}).then((o) => String(o).split('\n').includes('CLAUDE_CODE_OAUTH_TOKEN'), () => null);
    const s = { slug, workflow: has, secret, setupPr: this.data.setups[slug]?.pr ?? null };
    return { ...s, ready: Boolean(has && secret !== false) };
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
    const base = String(await this.run(this.gh, ['api', `repos/${slug}`, '--jq', '.default_branch'], {})).trim();
    const sha = String(await this.run(this.gh, ['api', `repos/${slug}/git/ref/heads/${base}`, '--jq', '.object.sha'], {})).trim();
    const branch = 'agentmgr/add-cloud-workflow';
    await this.run(this.gh, ['api', '-X', 'POST', `repos/${slug}/git/refs`, '-f', `ref=refs/heads/${branch}`, '-f', `sha=${sha}`], {}).catch(() => {});
    await this.run(this.gh, ['api', '-X', 'PUT', `repos/${slug}/contents/${WORKFLOW}`, '-f', 'message=Add the Agent Manager cloud agent workflow', '-f', `content=${Buffer.from(workflowYaml()).toString('base64')}`, '-f', `branch=${branch}`], {});
    const pr = String(await this.run(this.gh, ['pr', 'create', '-R', slug, '--head', branch, '--base', base, '--title', 'Add the Agent Manager cloud agent workflow', '--body', 'Lets AI Agent Manager start agents on GitHub Actions (workflow_dispatch only: nothing runs until a run is started). The Claude token is the repository secret CLAUDE_CODE_OAUTH_TOKEN. Merge it to turn cloud runs on.'], {})).trim().split('\n').pop();
    this.data.setups[slug] = { pr, at: new Date().toISOString() };
    this.save();
    this.log(`cloud: setup pull request for ${slug}: ${pr}`);
    return { ...st, secretSet: true, setupPr: pr };
  }

  list() {
    return [...this.data.runs].reverse();
  }

  /** Start a run: the workflow with the request; the run on GitHub is found a moment later. */
  async start(ref, intent, { base = '', entry = this.project(ref) } = {}) {
    const text = String(intent ?? '').trim();
    if (!text) throw err(400, 'What should the agent do?');
    if (text.length > 20_000) throw err(400, 'That request is too long for a workflow input');
    const st = await this.status(ref, entry);
    if (!st.workflow) throw err(409, st.setupPr ? `Merge the setup pull request first: ${st.setupPr}` : 'Set up cloud runs for this project first');
    const id = crypto.randomBytes(5).toString('hex');
    await this.run(this.gh, ['workflow', 'run', path.basename(WORKFLOW), '-R', st.slug, '-f', `run_id=${id}`, '-f', `intent=${text}`, ...(base ? ['-f', `base=${base}`] : [])], {});
    const r = { id, project: entry.shortcut, slug: st.slug, intent: text, base: base || null, status: 'queued', at: new Date().toISOString(), runId: null, url: null, pr: null, brief: null, result: null };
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
    } catch (e) {
      r.result = `The run's notes could not be downloaded: ${e.message}`;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    const prs = JSON.parse(String(await this.run(this.gh, ['pr', 'list', '-R', r.slug, '--head', `agentmgr/cloud-${r.id}`, '--state', 'all', '--json', 'url,state'], {}).catch(() => '[]')) || '[]');
    r.pr = prs[0]?.url ?? null;
    r.status = conclusion === 'success' ? 'completed' : conclusion === 'cancelled' ? 'cancelled' : 'failed';
    r.endedAt = new Date().toISOString();
    this.log(`cloud: ${r.id} ${r.status}${r.pr ? `: ${r.pr}` : ''}`);
    this.notify(r);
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
    return a;
  }
}
