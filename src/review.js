// Review an agent's changes: the diff against where its branch started, line comments sent
// back to the agent as one message, and commit / push / open a pull request from the UI.
import * as git from './git.js';
import { hash } from './judge.js';
import { prSections, walkthroughMarkdown } from './brief.js';
import { NO_REPO } from './manager.js';
import { ghBin } from './tracker.js';
import { mustBeDecided } from './memo.js';

const err = (status, message) => Object.assign(new Error(message), { status });
const MAX_COMMENTS = 100;

/** A git command that writes the index, retried while another git process (the app's own status refresh) holds its lock. */
async function locked(args, opts, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await git.run('git', args, opts);
    } catch (e) {
      if (i >= tries || !/index\.lock|another git process/i.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 300 * i));
    }
  }
}

/** "origin/main @ 1a2b3c4d5" -> { ref: 'origin/main', sha: '1a2b3c4d5' } */
export function parseBaseRef(baseRef) {
  const m = /^(.*) @ ([0-9a-f]{4,40})$/.exec(baseRef ?? '');
  return m ? { ref: m[1], sha: m[2] } : null;
}

/** What gh itself said when a call failed: the error has the whole command before it, and a description can be many lines. */
const ghSaid = (e, args) => {
  const head = `${ghBin()} ${args.join(' ')} failed: `;
  return e.message.startsWith(head) ? e.message.slice(head.length) : e.message.replace(/^\S+ [\s\S]*? failed: /, '');
};

/** A signed work record went on the pull request after `at`: "edit my last comment" would overwrite it. */
const signedSince = (agent, at) => Boolean(agent.signedPost) && !(Date.parse(agent.signedPost.at) < Date.parse(at));

/** The branch a pull request should target, from the ref the agent branched from. */
export function prBase(ref) {
  if (!ref || ref === 'HEAD' || /^[0-9a-f]{7,40}$/.test(ref)) return null;
  return ref.replace(/^origin\//, '');
}

/** One message for the agent with every comment, its place and the line it is about. */
export function commentsMessage(comments, note = '') {
  const lines = ['Review of your changes. Please address each comment, then say what you changed.', ''];
  comments.forEach((c, i) => {
    const where = c.file ? `${c.file}${c.line ? `:${c.line}` : ''}` : 'General';
    lines.push(`${i + 1}. ${where}${c.side === 'old' ? ' (removed line)' : ''}`);
    if (c.code) lines.push(`   > ${String(c.code).trim().slice(0, 200)}`);
    lines.push(`   ${String(c.text).trim().replace(/\n/g, '\n   ')}`);
  });
  if (note.trim()) lines.push('', note.trim());
  return lines.join('\n');
}

/** Per-file status from `git diff --name-status` plus untracked files. */
function fileStatuses(nameStatus, untracked) {
  const out = {};
  const kinds = { A: 'added', D: 'deleted', M: 'modified', T: 'modified' };
  for (const line of nameStatus.split('\n').filter(Boolean)) {
    const [code, ...paths] = line.split('\t');
    out[paths.at(-1)] = kinds[code[0]] ?? (code[0] === 'R' ? 'renamed' : 'modified');
  }
  for (const f of untracked) out[f] = 'added';
  return out;
}

function addedLines(diff, file) {
  const start = diff.indexOf(`diff --git a/${file} b/${file}\n`);
  if (start < 0) return null;
  const end = diff.indexOf('\ndiff --git ', start + 1);
  const part = diff.slice(start, end < 0 ? undefined : end);
  if (/^Binary files /m.test(part)) return null;
  return part.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
}

export class Review {
  constructor({ manager }) {
    this.manager = manager;
  }

  agentWithRepo(ref) {
    const agent = this.manager.mustGet(ref);
    if (!agent.workdir || NO_REPO.has(agent.kind)) {
      throw err(400, 'This agent has no repository to review');
    }
    return agent;
  }

  /** Where the diff starts: the merge base with the branch it came from, else the recorded commit. */
  async base(agent, at = 'HEAD') {
    const b = parseBaseRef(agent.baseRef);
    const opts = { cwd: agent.workdir, timeout: 30_000 };
    if (b?.ref && b.ref !== 'HEAD') {
      const mb = await git.run('git', ['merge-base', at, b.ref], opts).catch(() => null);
      if (mb) return { ref: b.ref, sha: mb };
    }
    if (b?.sha) return { ref: b.ref, sha: b.sha };
    // No record (imported folders): the remote default branch, if there is one.
    const r = await git.resolveBase(agent.workdir).catch(() => null);
    if (r && r.ref !== 'HEAD') {
      const mb = await git.run('git', ['merge-base', at, r.ref], opts).catch(() => null);
      if (mb) return { ref: r.ref, sha: mb };
    }
    return null;
  }

  async get(ref) {
    const agent = this.agentWithRepo(ref);
    const dir = agent.workdir;
    if (!(await git.isGitRepo(dir))) throw err(400, 'The agent folder is not a git repository');
    const opts = { cwd: dir, timeout: 30_000 };
    const safe = (p) => p.catch(() => '');
    const base = await this.base(agent);
    const branch = await safe(git.run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], opts));
    const from = base?.sha ?? 'HEAD';
    const [nameStatus, numstat, untrackedOut, log, status, upstream] = await Promise.all([
      safe(git.run('git', ['diff', '--name-status', from], opts)),
      safe(git.run('git', ['diff', '--numstat', from], opts)),
      safe(git.run('git', ['ls-files', '--others', '--exclude-standard'], opts)),
      base ? safe(git.run('git', ['log', '--format=%h%x09%s%x09%cI', '-n', '50', `${base.sha}..HEAD`], opts)) : '',
      safe(git.run('git', ['status', '--porcelain'], opts)),
      safe(git.run('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], opts)),
    ]);
    const untracked = untrackedOut.split('\n').filter(Boolean);
    const statuses = fileStatuses(nameStatus, untracked);
    const counts = {};
    for (const line of numstat.split('\n').filter(Boolean)) {
      const [a, d, ...p] = line.split('\t');
      counts[p.join('\t').replace(/^.*=> /, '').replace(/[{}]/g, '')] = { added: a === '-' ? null : Number(a), removed: d === '-' ? null : Number(d) };
    }
    const diff = await git.fullDiff(dir, from);
    const files = Object.entries(statuses)
      .map(([path, st]) => ({ path, status: st, ...(counts[path] ?? { added: null, removed: 0 }), untracked: untracked.includes(path) }))
      .sort((x, y) => (x.path < y.path ? -1 : 1));
    // New files git doesn't count yet: their added lines, from the diff.
    for (const f of files.filter((x) => x.untracked && x.added == null)) f.added = addedLines(diff, f.path);
    let ahead = 0;
    if (upstream) ahead = Number(await safe(git.run('git', ['rev-list', '--count', `${upstream}..HEAD`], opts))) || 0;
    const rt = this.manager.runtimes.get(agent.id);
    return {
      id: agent.id,
      name: agent.name,
      branch,
      base,
      prBase: prBase(base?.ref),
      commits: log.split('\n').filter(Boolean).map((l) => {
        const [sha, subject, at] = l.split('\t');
        return { sha, subject, at };
      }),
      files,
      uncommitted: status ? status.split('\n').length : 0,
      upstream: upstream || null,
      unpushed: upstream ? ahead : null,
      hasRemote: await git.hasRemote(dir),
      prs: Object.values(agent.prs ?? {}),
      busy: Boolean(rt?.pty && rt.busy),
      diff,
      // Matches a walkthrough's diffHash while the changes are the ones it explained.
      diffHash: hash(diff),
      truncated: diff.endsWith('… (diff truncated)'),
    };
  }

  /**
   * Post the review scorecard on the agent's open pull request as a comment, so approvers see it in
   * GitHub. Posting again edits the last comment instead of adding another.
   */
  async postScorecard(ref) {
    const agent = this.agentWithRepo(ref);
    const sc = agent.docs?.scorecard;
    if (!sc?.markdown) throw err(409, 'Score the changes first');
    const pr = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN');
    if (!pr) throw err(409, 'No open pull request for this agent');
    this.manager.plugins.check('agent.pr', { agent: this.manager.auditView(agent), title: 'scorecard comment', draft: false });
    const opts = { cwd: agent.workdir, timeout: 60_000 };
    const args = ['pr', 'comment', pr.url, '--body', sc.markdown];
    const again = sc.postedTo === pr.url && !signedSince(agent, sc.postedAt);
    try {
      await git.run(ghBin(), again ? [...args, '--edit-last'] : args, opts);
    } catch (e) {
      // The comment we edited may be gone; add a new one.
      if (!again) throw err(502, `Posting the scorecard failed: ${ghSaid(e, args)}`);
      await git.run(ghBin(), args, opts);
    }
    const cur = this.manager.store.get(agent.id);
    this.manager.patch(agent.id, { docs: { ...cur.docs, scorecard: { ...cur.docs.scorecard, postedTo: pr.url, postedAt: new Date().toISOString() } } });
    return { url: pr.url, edited: again };
  }

  /**
   * The changes explained, each with its code, as a comment on the agent's open pull request. Posted
   * again, it edits that same comment (by its id, so no other comment is touched). Kept under
   * GitHub's 65,536 characters: low-risk code is left out first.
   */
  async postWalkthrough(ref) {
    const agent = this.agentWithRepo(ref);
    const w = agent.docs?.walkthrough;
    if (!w?.data?.changes?.length) throw err(409, 'Explain the changes first');
    const pr = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN');
    if (!pr) throw err(409, 'No open pull request for this agent');
    this.manager.plugins.check('agent.pr', { agent: this.manager.auditView(agent), title: 'walkthrough comment', draft: false });
    const body = `${walkthroughMarkdown(w.data, agent.name, { maxChars: 60_000 })}\n<sub>Explained by AI Agent Manager${w.writer ? ` with ${w.writer}` : ''}. Read each change with its code, in the order to review them.</sub>\n`;
    const opts = { cwd: agent.workdir, timeout: 60_000 };
    const repo = /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(pr.url)?.[1];
    let url = null;
    if (w.postedTo === pr.url && w.commentId && repo) {
      try {
        await git.run(ghBin(), ['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${w.commentId}`, '-f', `body=${body}`], opts);
        url = `${pr.url}#issuecomment-${w.commentId}`;
      } catch {} // gone: a new one below
    }
    const edited = Boolean(url);
    if (!url) {
      const args = ['pr', 'comment', pr.url, '--body', body];
      try {
        url = /https:\/\/\S+#issuecomment-\d+/.exec(String(await git.run(ghBin(), args, opts)))?.[0] ?? pr.url;
      } catch (e) {
        throw err(502, `Posting the explanations failed: ${ghSaid(e, args)}`);
      }
    }
    const cur = this.manager.store.get(agent.id);
    this.manager.patch(agent.id, { docs: { ...cur.docs, walkthrough: { ...cur.docs.walkthrough, postedTo: pr.url, commentId: /#issuecomment-(\d+)/.exec(url)?.[1] ?? null, postedAt: new Date().toISOString() } } });
    return { url, edited };
  }

  /** The Eval as a comment on the agent's open pull request (edited in place when posted before). */
  async postEval(ref, markdown) {
    const agent = this.agentWithRepo(ref);
    if (!markdown) throw err(409, 'Work the Eval out first');
    const pr = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN');
    if (!pr) throw err(409, 'No open pull request for this agent');
    this.manager.plugins.check('agent.pr', { agent: this.manager.auditView(agent), title: 'eval comment', draft: false });
    const opts = { cwd: agent.workdir, timeout: 60_000 };
    const args = ['pr', 'comment', pr.url, '--body', markdown];
    const again = agent.eval?.postedTo === pr.url && !signedSince(agent, agent.eval.postedAt);
    try {
      await git.run(ghBin(), again ? [...args, '--edit-last'] : args, opts);
    } catch (e) {
      if (!again) throw err(502, `Posting the Eval failed: ${ghSaid(e, args)}`);
      await git.run(ghBin(), args, opts);
    }
    const cur = this.manager.store.get(agent.id);
    this.manager.patch(agent.id, { eval: { ...cur.eval, postedTo: pr.url, postedAt: new Date().toISOString() } });
    return { url: pr.url, edited: again };
  }

  /** Send the comments to the agent as one message (typed in when it is idle). */
  comment(ref, { comments = [], note = '' } = {}) {
    const agent = this.agentWithRepo(ref);
    const list = (Array.isArray(comments) ? comments : []).filter((c) => String(c?.text ?? '').trim()).slice(0, MAX_COMMENTS);
    if (!list.length && !String(note).trim()) throw err(400, 'Add a comment first');
    const text = commentsMessage(list, String(note));
    this.manager.tell(agent.id, text, { source: 'review' });
    agent.reviewsSent = [...(agent.reviewsSent ?? []), { at: new Date().toISOString(), comments: list.length }].slice(-20);
    this.manager.store.save();
    return { sent: list.length, text };
  }

  /** Commit everything in the worktree (new files included) with the person's git identity. */
  async commit(ref, { message } = {}) {
    const agent = this.agentWithRepo(ref);
    message = String(message ?? '').trim();
    if (!message) throw err(400, 'A commit message is required');
    this.manager.plugins.check('agent.commit', { agent: this.manager.auditView(agent), message });
    const opts = { cwd: agent.workdir, timeout: 60_000 };
    const status = await git.run('git', ['status', '--porcelain'], opts);
    if (!status.trim()) throw err(409, 'Nothing to commit');
    await locked(['add', '-A'], opts);
    await locked(['commit', '-m', message], opts);
    const sha = await git.run('git', ['rev-parse', '--short', 'HEAD'], opts);
    this.manager.plugins.emit('agent.commit', { agent: this.manager.auditView(agent), message, sha });
    this.manager.refresh(agent.id).catch(() => {});
    return { sha, files: status.split('\n').length };
  }

  /** Push the branch and open a pull request (or return the one already open). */
  async pr(ref, { title = '', body = '', draft = false } = {}) {
    const agent = this.agentWithRepo(ref);
    const dir = agent.workdir;
    if (agent.stack?.state === 'opened') throw err(409, 'Its change is open as a stack of pull requests: push to those, not one of the whole');
    mustBeDecided(agent); // a prototype, until you decide on it (memo.js)
    this.manager.plugins.check('agent.pr', { agent: this.manager.auditView(agent), title: String(title), draft: Boolean(draft) });
    const opts = { cwd: dir, timeout: 120_000 };
    if (!(await git.hasRemote(dir))) throw err(409, 'The repository has no "origin" remote to push to');
    const branch = await git.run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], opts);
    if (!branch || branch === 'HEAD') throw err(409, 'The worktree is not on a branch');
    const dirty = await git.run('git', ['status', '--porcelain'], opts);
    if (dirty.trim()) throw err(409, 'There are uncommitted changes: commit them first');
    const base = await this.base(agent);
    const target = prBase(base?.ref);
    if (target && branch === target) throw err(409, `The worktree is on ${branch} itself; a pull request needs its own branch`);
    await git.run('git', ['push', '-u', 'origin', `HEAD:refs/heads/${branch}`], opts);
    const open = Object.values(agent.prs ?? {}).find((p) => p.state === 'OPEN');
    if (open) {
      this.manager.refresh(agent.id, { withPrs: true }).catch(() => {});
      return { url: open.url, pushed: true, existing: true };
    }
    const args = ['pr', 'create', '--head', branch];
    if (target) args.push('--base', target);
    // The description: your text (else the commits), the review scorecard, then the intent, spec and plan.
    const sc = agent.docs?.scorecard;
    let card = '';
    if (sc?.markdown) {
      const now = base ? hash(await git.fullDiff(dir, base.sha)) : null;
      card = sc.diffHash && now && sc.diffHash !== now ? `${sc.markdown}\n\n<sub>Scored before the latest changes.</sub>` : sc.markdown;
    }
    const sections = [card, prSections(agent.id)].filter(Boolean).join('\n\n');
    if (String(title).trim() || sections) {
      const log = base ? await git.run('git', ['log', '--reverse', '--format=%s', `${base.sha}..HEAD`], opts).catch(() => '') : '';
      const subjects = log.split('\n').filter(Boolean);
      const t = String(title).trim() || subjects[0] || agent.name;
      const lead = String(body ?? '').trim() || (subjects.length > 1 ? subjects.map((x) => `- ${x}`).join('\n') : '');
      args.push('--title', t, '--body', [lead, sections].filter(Boolean).join('\n\n'));
    } else args.push('--fill');
    if (draft) args.push('--draft');
    let out;
    try {
      out = await git.run(ghBin(), args, opts);
    } catch (e) {
      const m = /https:\/\/\S+\/pull\/\d+/.exec(e.message);
      if (m && /already exists/i.test(e.message)) out = m[0];
      else throw err(502, `Pushed, but opening the pull request failed: ${ghSaid(e, args)}`);
    }
    const url = /https:\/\/\S+\/pull\/\d+/.exec(out)?.[0];
    if (url) this.manager.addLink(agent.id, { type: 'pr', value: url });
    this.manager.plugins.emit('agent.pr', { agent: this.manager.auditView(agent), url });
    return { url: url ?? null, pushed: true, existing: false };
  }
}
