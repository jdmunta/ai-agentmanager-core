// Review screen: an agent's changes file by file, line comments sent back to the agent as one
// message, and Commit / Push & open PR. Comments not sent yet are kept per agent in this browser.
// With a walkthrough, each hunk shows its explanation and ◀ / ▶ step through them in reading order.
import { cardHtml, explainButton, listenParts as walkParts, stepOf, walkthroughOf } from './walkthrough.js';
import { listenHtml, now as speaking, stop as stopSpeaking } from './speak.js';
import { improveHtml, scorecardHtml, scorecardOf } from './scorecard.js';
import { moveFile, stackHtml } from './stackui.js';

/** Unified diff -> [{ path, status, binary, hunks: [{ head, lines: [{ t, old, new, text }] }] }] */
export function parseDiff(text) {
  const files = [];
  let f = null;
  let h = null;
  let o = 0;
  let n = 0;
  let left = 0; // lines the hunk header still promises (old side + new side)
  for (const line of String(text ?? '').split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = / b\/(.*)$/.exec(line);
      f = { path: m ? m[1] : line.slice(11), status: 'modified', binary: false, hunks: [] };
      files.push(f);
      h = null;
      continue;
    }
    if (!f) continue;
    if (!h) {
      if (line.startsWith('new file')) f.status = 'added';
      else if (line.startsWith('deleted file')) f.status = 'deleted';
      else if (line.startsWith('rename to ')) {
        f.status = 'renamed';
        f.path = line.slice(10);
      } else if (line.startsWith('Binary files')) f.binary = true;
      else if (line.startsWith('+++ ') && line !== '+++ /dev/null') f.path = line.slice(6);
    }
    const hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (hm) {
      o = Number(hm[1]);
      n = Number(hm[3]);
      left = Number(hm[2] ?? 1) + Number(hm[4] ?? 1);
      h = { head: line, lines: [] };
      f.hunks.push(h);
      continue;
    }
    if (!h || left <= 0 || line.startsWith('\\')) continue;
    if (line.startsWith('+')) {
      h.lines.push({ t: 'add', old: null, new: n++, text: line.slice(1) });
      left -= 1;
    } else if (line.startsWith('-')) {
      h.lines.push({ t: 'del', old: o++, new: null, text: line.slice(1) });
      left -= 1;
    } else if (line.startsWith(' ') || line === '') {
      h.lines.push({ t: 'ctx', old: o++, new: n++, text: line.slice(1) });
      left -= 2;
    }
  }
  return files;
}

const BIG = 600; // files with more changed lines start collapsed

export function initReview({ api, esc, toast, agents, $ }) {
  const dlg = $('#review-dialog');
  const body = $('#review-body');
  const st = { id: null, data: null, files: [], comments: [], collapsed: new Set(), editing: null, loading: false, step: null, why: null, stack: {} };
  const walk = () => walkthroughOf(agents.get(st.id), st.data?.diffHash);

  const key = (id) => `agentmgr.review.${id}`;
  const loadDrafts = (id) => {
    try {
      return JSON.parse(localStorage.getItem(key(id)) || '[]');
    } catch {
      return [];
    }
  };
  const saveDrafts = () => {
    try {
      if (st.comments.length) localStorage.setItem(key(st.id), JSON.stringify(st.comments));
      else localStorage.removeItem(key(st.id));
    } catch {}
  };
  const lineKey = (file, side, line) => `${file}\t${side}\t${line}`;

  async function open(id) {
    st.id = id;
    st.comments = loadDrafts(id);
    st.collapsed = new Set();
    st.editing = null;
    st.data = null;
    st.step = null;
    $('#review-title').textContent = `Review: ${agents.get(id)?.name ?? ''}`;
    body.innerHTML = '<p class="hint">Loading changes…</p>';
    if (!dlg.open) dlg.showModal();
    await reload();
  }

  async function reload() {
    st.loading = true;
    try {
      st.data = await api('GET', `/agents/${st.id}/changes`);
      st.files = parseDiff(st.data.diff);
      for (const f of st.files) {
        const size = f.hunks.reduce((s, h) => s + h.lines.length, 0);
        if (size > BIG) st.collapsed.add(f.path);
      }
    } catch (e) {
      body.innerHTML = `<p class="error">${esc(e.message)}</p>`;
      st.loading = false;
      return;
    }
    st.loading = false;
    render();
  }

  function commentHtml(c, i) {
    return `<div class="rv-comment" data-ci="${i}"><div class="rv-comment-text">${esc(c.text)}</div>
      <span class="spacer"></span><button type="button" class="link" data-rv-edit="${i}">Edit</button> <button type="button" class="link" data-rv-del="${i}">Remove</button></div>`;
  }

  function formHtml(value = '') {
    return `<div class="rv-form"><textarea rows="3" placeholder="What should the agent change here?">${esc(value)}</textarea>
      <div class="rv-form-actions"><span class="hint">⌘/Ctrl+Enter to add</span><span class="spacer"></span><button type="button" class="small ghost" data-rv-cancel>Cancel</button><button type="button" class="small primary" data-rv-save>Add comment</button></div></div>`;
  }

  function fileHtml(f) {
    const meta = st.data.files.find((x) => x.path === f.path);
    const collapsed = st.collapsed.has(f.path);
    const count = st.comments.filter((c) => c.file === f.path).length;
    const head = `<div class="rv-file-head" data-rv-toggle="${esc(f.path)}">
        <span class="rv-caret">${collapsed ? '▸' : '▾'}</span>
        <code>${esc(f.path)}</code> <span class="tag rv-${f.status}">${f.status}</span>
        ${meta?.untracked ? '<span class="tag">not committed</span>' : ''}
        ${count ? `<span class="tag open">💬 ${count}</span>` : ''}
        <span class="spacer"></span>
        ${meta?.added != null ? `<span class="rv-add">+${meta.added}</span> <span class="rv-del">−${meta.removed}</span>` : ''}
      </div>`;
    if (collapsed) return `<div class="rv-file" id="rv-${encodeURIComponent(f.path)}">${head}</div>`;
    if (f.binary) return `<div class="rv-file" id="rv-${encodeURIComponent(f.path)}">${head}<p class="hint rv-pad">Binary file</p></div>`;
    const rows = [];
    const w = walk();
    for (const h of f.hunks) {
      const i = w.doc ? stepOf(w.doc, f.path, h.head) : -1;
      if (i >= 0) rows.push(`<tr class="rv-explain ${st.step === i ? 'current' : ''}" id="rv-step-${i}"><td colspan="3">${cardHtml(w.doc.data.changes[i], i, w.doc.data.changes.length, esc)}</td></tr>`);
      rows.push(`<tr class="rv-hunk" data-rv-hunk="${esc(`${f.path}\t${h.head}`)}"><td colspan="3">${esc(h.head)}</td></tr>`);
      for (const l of h.lines) {
        const side = l.t === 'del' ? 'old' : 'new';
        const line = side === 'old' ? l.old : l.new;
        const k = lineKey(f.path, side, line);
        rows.push(`<tr class="rv-${l.t}" data-rv-line="${esc(k)}">
          <td class="rv-no">${l.old ?? ''}</td><td class="rv-no">${l.new ?? ''}<button type="button" class="rv-plus" title="Comment on this line">+</button>${l.t === 'add' && l.text.trim() ? '<button type="button" class="rv-why" title="Why is this line here? The moment in its conversation that wrote it">?</button>' : ''}</td>
          <td class="rv-code"><span class="rv-sign">${l.t === 'add' ? '+' : l.t === 'del' ? '−' : ' '}</span>${esc(l.text)}</td></tr>`);
        if (st.why?.key === k) rows.push(`<tr class="rv-note rv-why-row"><td colspan="3">${whyHtml(st.why)}</td></tr>`);
        st.comments.forEach((c, i) => {
          if (c.file === f.path && c.side === side && c.line === line) {
            rows.push(`<tr class="rv-note"><td colspan="3">${st.editing?.index === i ? formHtml(c.text) : commentHtml(c, i)}</td></tr>`);
          }
        });
        if (st.editing && st.editing.index == null && st.editing.key === k) rows.push(`<tr class="rv-note"><td colspan="3">${formHtml()}</td></tr>`);
      }
    }
    return `<div class="rv-file" id="rv-${encodeURIComponent(f.path)}">${head}<table class="rv-table">${rows.join('')}</table></div>`;
  }

  /** Why is this line here (blame.js): what it was asked, what it said, what it ran, and the edit. */
  function whyHtml(w) {
    const close = '<button type="button" class="link" data-rv-why-close>Close</button>';
    if (w.loading) return '<p class="hint">Looking in its conversation…</p>';
    if (w.error) return `<p class="error">${esc(w.error)}</p> ${close}`;
    const b = w.data;
    if (!b.found) return `<p class="hint">${esc(b.why)}</p> ${close}`;
    const when = b.at ? new Date(b.at).toLocaleString() : '';
    return `<div class="rv-why-body">
      <p><b>Why is this line here?</b> <span class="hint">Written by ${esc(b.tool)}${when ? ` on ${esc(when)}` : ''}${b.times > 1 ? `, ${b.times} times in all` : ''}</span></p>
      ${b.prompt ? `<p class="rv-why-label">What it was asked</p><blockquote>${esc(b.prompt)}</blockquote>` : ''}
      ${b.said.length ? `<p class="rv-why-label">What it said just before</p>${b.said.map((x) => `<blockquote>${esc(x)}</blockquote>`).join('')}` : ''}
      ${b.ran.length ? `<p class="rv-why-label">Commands it had just run</p><ul>${b.ran.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ul>` : ''}
      ${close}
    </div>`;
  }

  /** The review scorecard at the top: scores, verdict and where to look, or the button to score. */
  function scorePanel() {
    if (!st.data?.files.length) return '';
    const sc = scorecardOf(agents.get(st.id), st.data.diffHash);
    const openPr = st.data.prs.find((p) => p.state === 'OPEN');
    const run = `<button type="button" class="small ${sc.doc && !sc.stale ? 'ghost' : 'primary'}" data-sc-run ${sc.pending ? 'disabled' : ''} title="Score the changes against the intent, spec, plan and tests, with where to look (a separate one-off call)">${sc.pending ? 'Scoring…' : sc.doc ? (sc.stale ? 'Score again (changed)' : 'Score again') : '📊 Score changes'}</button>`;
    if (!sc.doc) {
      return `<div class="rv-score-empty">${run}<span class="hint">${sc.error && !sc.pending ? `<span class="error">Couldn't score: ${esc(sc.error)}</span>` : 'Scores against the intent, spec, scope, plan, tests and safety, with an overall readiness and the few places to read.'}</span></div>`;
    }
    const post = openPr ? `<button type="button" class="small ghost" data-sc-post title="Post the scorecard on the pull request as a comment (posting again updates it)">${sc.doc.postedTo === openPr.url ? 'Update on PR' : 'Post to PR'}</button>` : '';
    return `<div class="rv-score">${scorecardHtml(sc.doc, esc, { stale: sc.stale, actions: `${listenHtml(`score:${st.id}`, { title: 'Hear the scorecard' })}${sc.stale ? '' : improveHtml(agents.get(st.id))}${post}${run}` })}</div>`;
  }

  /** Open the file of a hunk (from "where to look") and scroll to it. */
  function gotoHunk(key) {
    const [file] = key.split('\t');
    st.collapsed.delete(file);
    keepInputs();
    render();
    const row = [...body.querySelectorAll('[data-rv-hunk]')].find((r) => r.dataset.rvHunk === key);
    if (!row) return toast('That part of the change has moved since it was scored');
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 1600);
  }

  /** Explain changes, then ◀ n of N ▶ once there is a walkthrough. */
  function walkNav() {
    const w = walk();
    const n = w.doc?.data.changes.length ?? 0;
    const nav = n
      ? `<span class="rv-walk"><button type="button" class="small ghost" data-rv-step="-1" title="Previous change ([)">◀</button><span class="hint">${st.step == null ? `${n} changes` : `${st.step + 1} of ${n}`}</span><button type="button" class="small ghost" data-rv-step="1" title="Next change (])">▶</button></span>`
      : '';
    // To share: each explanation with its code, as Markdown (Slack, a doc, an email) or on the pull request.
    const a = agents.get(st.id);
    const openPr = Object.values(a?.prs ?? {}).some((p) => p.state === 'OPEN' && /github\.com/.test(p.url ?? ''));
    const share = n && w.doc?.markdown
      ? `<button type="button" class="small ghost" data-rv-wt-copy title="Copy each explanation with its code, as Markdown: for Slack, a doc, an email or a ticket">Copy for sharing</button>${openPr ? `<button type="button" class="small ghost" data-rv-wt-post title="Put the explanations, each with its code, on the pull request as a comment${w.doc.postedTo ? ' (updates the one posted before)' : ''}">${w.doc.postedTo ? 'Update on PR' : 'Post to PR'}</button>` : ''}`
      : '';
    return `${nav}${n ? listenHtml(`walk:${st.id}`, { title: 'Hear the changes one by one; each is shown as it is read' }) : ''}${share}${explainButton(w, 'data-rv-explain')}`;
  }

  function walkNote() {
    const w = walk();
    if (w.error && !w.pending) return `<p class="error rv-pad">Couldn't explain the changes: ${esc(w.error)}</p>`;
    if (!w.doc) return '';
    const notes = [esc(w.doc.data.summary)];
    if (w.stale) notes.push('<b>The changes moved since this was written</b>; explanations for hunks that changed are missing. Explain again for the latest.');
    if (w.doc.cut) notes.push('The diff was too long to explain all of it; the rest has no explanation.');
    return `<p class="hint rv-walk-note">${notes.join(' ')}</p>`;
  }

  /** Explanations whose hunk is still in the diff (after more edits, some may be gone). */
  const present = (w) => (w.doc?.data.changes ?? []).map((c, i) => (st.files.some((f) => f.path === c.file && f.hunks.some((h) => h.head === c.head)) ? i : -1)).filter((i) => i >= 0);

  /** Step `dir` (+1 / -1) from the current explanation: open its file, mark it and scroll to it. */
  function step(dir) {
    const w = walk();
    const ok = present(w);
    if (!ok.length) return toast('These explanations no longer match the changes; Explain again');
    const at = st.step == null ? -1 : ok.indexOf(st.step);
    const next = at < 0 ? (dir > 0 ? ok[0] : ok.at(-1)) : ok[(at + dir + ok.length) % ok.length];
    gotoStep(next);
  }

  function gotoStep(i) {
    const w = walk();
    st.step = i;
    st.collapsed.delete(w.doc.data.changes[st.step].file);
    keepInputs();
    render();
    body.querySelector(`#rv-step-${st.step}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function render() {
    const d = st.data;
    if (!d) return;
    const a = agents.get(st.id);
    const adds = d.files.reduce((s, f) => s + (f.added ?? 0), 0);
    const dels = d.files.reduce((s, f) => s + (f.removed ?? 0), 0);
    const openPr = d.prs.find((p) => p.state === 'OPEN');
    const general = st.comments.filter((c) => !c.file);
    const n = st.comments.length;
    const scroll = body.querySelector('.rv-diffs')?.scrollTop ?? 0;
    body.innerHTML = `
      <div class="rv-summary">
        <span><code>${esc(d.branch)}</code>${d.base ? ` ← <code>${esc(d.base.ref)}</code>` : ''}</span>
        <span>${d.files.length} file${d.files.length === 1 ? '' : 's'} <span class="rv-add">+${adds}</span> <span class="rv-del">−${dels}</span></span>
        <span>${d.commits.length} commit${d.commits.length === 1 ? '' : 's'}</span>
        ${d.uncommitted ? `<span class="tag">${d.uncommitted} uncommitted</span>` : ''}
        ${d.unpushed ? `<span class="tag">${d.unpushed} not pushed</span>` : ''}
        ${openPr ? `<a href="${esc(openPr.url)}" target="_blank" rel="noopener">PR #${esc(openPr.number ?? '')}</a>` : ''}
        <span class="spacer"></span>
        ${d.files.length ? walkNav() : ''}
        <button type="button" class="small ghost" data-rv-reload>${st.loading ? 'Loading…' : 'Reload'}</button>
      </div>
      ${scorePanel()}
      ${walkNote()}
      ${d.busy ? '<p class="hint rv-warn">The agent is working, so the changes may still move. Reload when it is idle.</p>' : ''}
      ${d.truncated ? '<p class="hint rv-warn">The diff is large and was cut short; open a shell for the rest.</p>' : ''}
      <div class="rv-main">
        <nav class="rv-files">
          ${d.files.length ? d.files.map((f) => `<a href="#" data-rv-goto="${esc(f.path)}" title="${esc(f.path)}"><span class="rv-fname">${esc(f.path.split('/').pop())}</span><span class="rv-fdir">${esc(f.path.split('/').slice(0, -1).join('/'))}</span>
            <span class="rv-fstat">${f.added != null ? `<span class="rv-add">+${f.added}</span> <span class="rv-del">−${f.removed}</span>` : ''}</span></a>`).join('') : '<p class="hint">No changes yet.</p>'}
          ${d.commits.length ? `<details class="rv-commits"><summary>Commits</summary>${d.commits.map((c) => `<div><code>${esc(c.sha)}</code> ${esc(c.subject)}</div>`).join('')}</details>` : ''}
        </nav>
        <div class="rv-diffs">${st.files.map(fileHtml).join('') || '<p class="hint rv-pad">Nothing changed since the branch started.</p>'}</div>
      </div>
      <div class="rv-actions">
        <div class="rv-send">
          ${general.length ? `<div class="rv-general">${general.map((c) => commentHtml(c, st.comments.indexOf(c))).join('')}</div>` : ''}
          <textarea id="rv-note" rows="2" placeholder="Overall comment for the agent (optional)">${esc(st.note ?? '')}</textarea>
          <div class="rv-row">
            <span class="hint">${n ? `${n} comment${n === 1 ? '' : 's'} not sent` : 'Click + next to a line to comment on it'}</span>
            <span class="spacer"></span>
            ${n ? '<button type="button" class="small ghost" data-rv-clear>Discard comments</button>' : ''}
            <button type="button" class="small primary" data-rv-send ${a && !a.workdir ? 'disabled' : ''}>Send to agent</button>
          </div>
        </div>
        <div class="rv-land">
          <div class="rv-row">
            <input id="rv-msg" placeholder="Commit message" value="${esc(st.msg ?? '')}" ${d.uncommitted ? '' : 'disabled'} />
            <button type="button" class="small" data-rv-commit ${d.uncommitted ? '' : 'disabled'} title="git add -A and commit, as you">Commit all</button>
          </div>
          <div class="rv-row">
            <input id="rv-prtitle" placeholder="${openPr ? 'Pull request already open' : 'PR title (empty: from the commits)'}" value="${esc(st.prTitle ?? '')}" ${openPr ? 'disabled' : ''} />
            <label class="check"><input type="checkbox" id="rv-draft" ${openPr ? 'disabled' : ''} /> Draft</label>
            <button type="button" class="small primary" data-rv-pr ${!d.hasRemote || d.uncommitted || !d.commits.length || a?.stack?.state === 'opened' ? 'disabled' : ''}
              title="${a?.stack?.state === 'opened' ? 'Open as a stack: its parts get what the agent commits' : !d.hasRemote ? 'No origin remote' : d.uncommitted ? 'Commit first' : !d.commits.length ? 'No commits on this branch yet' : openPr ? 'Push the branch to the open pull request' : 'Push the branch and open a pull request on GitHub'}">${openPr ? 'Push' : 'Push & open PR'}</button>
          </div>
        </div>
        ${stackHtml(a, { esc, openPr, files: d.files.length, hasRemote: d.hasRemote, uncommitted: d.uncommitted, ui: st.stack })}
      </div>`;
    const diffs = body.querySelector('.rv-diffs');
    if (diffs) diffs.scrollTop = scroll;
    body.querySelector('.rv-form textarea')?.focus();
  }

  const keepInputs = () => {
    st.note = $('#rv-note')?.value ?? st.note;
    st.msg = $('#rv-msg')?.value ?? st.msg;
    st.prTitle = $('#rv-prtitle')?.value ?? st.prTitle;
    const cmd = body.querySelector('[data-stk-cmd]');
    if (cmd) st.stack.command = cmd.value;
  };

  // The stack (stackui.js): each call returns the agent, shown at once.
  async function stackCall(busy, method, url, payload, said) {
    keepInputs();
    st.stack.busy = busy;
    render();
    try {
      const r = await api(method, `/agents/${st.id}/stack${url}`, payload);
      const a = r?.agent ?? r;
      if (a?.id) agents.set(a.id, a);
      if (said) toast(said, 5000);
    } catch (err) {
      toast(`Error: ${err.message}`, 7000);
    }
    st.stack.busy = null;
    render();
  }

  function saveForm(form) {
    const text = form.querySelector('textarea').value.trim();
    if (st.editing?.index != null) {
      if (text) st.comments[st.editing.index].text = text;
      else st.comments.splice(st.editing.index, 1);
    } else if (text && st.editing) {
      const [file, side, line] = st.editing.key.split('\t');
      const row = body.querySelector(`[data-rv-line="${CSS.escape(st.editing.key)}"] .rv-code`);
      const code = row ? row.textContent.slice(1) : '';
      st.comments.push({ file, side, line: Number(line), code, text });
    }
    st.editing = null;
    saveDrafts();
    keepInputs();
    render();
  }

  body.addEventListener('click', async (e) => {
    const t = e.target;
    const stk = t.closest('[data-stk]');
    if (stk) {
      const act = stk.dataset.stk;
      if (act === 'plan') return stackCall('plan', 'POST', '/plan', {});
      if (act === 'check') {
        keepInputs();
        if (!st.stack.command?.trim()) return toast('Type your test command first, like npm test');
        return stackCall('check', 'POST', '/check', { command: st.stack.command }, 'Each part checked');
      }
      if (act === 'open') return stackCall('open', 'POST', '/open', { replace: Boolean(st.stack.replace), anyway: Boolean(st.stack.anyway) }, 'The stack is open');
      if (act === 'update') return stackCall('update', 'POST', '/update', {});
      if (act === 'discard') return stackCall('discard', 'DELETE', '', undefined);
      if (act === 'land') return stackCall('land', 'POST', '/land', {}, 'On the landing train: each part merges after the one below');
    }
    if (t.closest('[data-rv-why-close]')) return keepInputs(), (st.why = null), render();
    const why = t.closest('.rv-why');
    if (why) {
      const row = why.closest('[data-rv-line]');
      const key = row.dataset.rvLine;
      if (st.why?.key === key) return keepInputs(), (st.why = null), render();
      const file = key.split('\t')[0];
      const text = row.querySelector('.rv-code').textContent.slice(1);
      keepInputs();
      st.why = { key, loading: true };
      render();
      try {
        const data = await api('GET', `/agents/${st.id}/why?${new URLSearchParams({ file, text })}`);
        if (st.why?.key === key) st.why = { key, data };
      } catch (err) {
        if (st.why?.key === key) st.why = { key, error: err.message };
      }
      keepInputs();
      return render();
    }
    if (t.closest('[data-rv-reload]')) return keepInputs(), reload();
    const stepBtn = t.closest('[data-rv-step]');
    if (stepBtn) return step(Number(stepBtn.dataset.rvStep));
    const look = t.closest('[data-sc-look]');
    if (look) return gotoHunk(look.dataset.scLook);
    if (t.closest('[data-sc-run]')) {
      keepInputs();
      try {
        agents.set(st.id, await api('POST', `/agents/${st.id}/docs/scorecard?background=1`));
        render();
      } catch (err) {
        toast(`Error: ${err.message}`, 5000);
      }
      return;
    }
    if (t.closest('[data-sc-improve]')) {
      e.stopPropagation(); // the page's own Improve handler is for elsewhere
      keepInputs();
      try {
        agents.set(st.id, await api('POST', `/agents/${st.id}/scorecard/improve`));
        toast('Sent to the agent to improve; scored again when it is done', 5000);
        render();
      } catch (err) {
        toast(`Error: ${err.message}`, 5000);
      }
      return;
    }
    if (t.closest('[data-sc-post]')) {
      t.disabled = true;
      try {
        const r = await api('POST', `/agents/${st.id}/scorecard/post`);
        toast(r.edited ? 'Scorecard updated on the pull request' : 'Scorecard posted on the pull request', 4000, { label: 'Open', run: () => window.open(r.url, '_blank', 'noopener') });
      } catch (err) {
        toast(`Error: ${err.message}`, 6000);
      }
      t.disabled = false;
      return;
    }
    if (t.closest('[data-rv-wt-copy]')) {
      const text = walk().doc?.markdown ?? '';
      try {
        await navigator.clipboard.writeText(text);
        toast('Copied: each explanation with its code, as Markdown', 3000);
      } catch {
        // No clipboard here (a page not on https, say): a file instead.
        const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/markdown' })), download: `${(agents.get(st.id)?.name ?? 'changes').replace(/[^\w.-]+/g, '-')}-changes-explained.md` });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        toast('Saved as a Markdown file: this page could not use the clipboard', 4000);
      }
      return;
    }
    if (t.closest('[data-rv-wt-post]')) {
      if (!confirm('Post the explanations, each with its code, on the pull request? Everyone who can see it will.')) return;
      t.disabled = true;
      try {
        const r = await api('POST', `/agents/${st.id}/walkthrough/post`);
        toast(r.edited ? 'Updated on the pull request' : 'Posted on the pull request', 4000, { label: 'Open', run: () => window.open(r.url, '_blank', 'noopener') });
      } catch (err) {
        toast(`Error: ${err.message}`, 6000);
      }
      t.disabled = false;
      return;
    }
    if (t.closest('[data-rv-explain]')) {
      keepInputs();
      try {
        // In the background: the agent's record says when it's done (agentChanged re-renders).
        agents.set(st.id, await api('POST', `/agents/${st.id}/docs/walkthrough?background=1`));
        st.step = null;
        render();
      } catch (err) {
        toast(`Error: ${err.message}`, 5000);
      }
      return;
    }
    const go = t.closest('[data-rv-goto]');
    if (go) {
      e.preventDefault();
      st.collapsed.delete(go.dataset.rvGoto);
      keepInputs();
      render();
      document.getElementById(`rv-${encodeURIComponent(go.dataset.rvGoto)}`)?.scrollIntoView({ block: 'start' });
      return;
    }
    const tog = t.closest('[data-rv-toggle]');
    if (tog) {
      const p = tog.dataset.rvToggle;
      st.collapsed.has(p) ? st.collapsed.delete(p) : st.collapsed.add(p);
      keepInputs();
      return render();
    }
    if (t.closest('.rv-plus') || (t.closest('.rv-no') && t.closest('[data-rv-line]'))) {
      st.editing = { key: t.closest('[data-rv-line]').dataset.rvLine, index: null };
      keepInputs();
      return render();
    }
    if (t.closest('[data-rv-cancel]')) {
      st.editing = null;
      keepInputs();
      return render();
    }
    if (t.closest('[data-rv-save]')) return saveForm(t.closest('.rv-form'));
    const ed = t.closest('[data-rv-edit]');
    if (ed) {
      const i = Number(ed.dataset.rvEdit);
      if (!st.comments[i].file) {
        // A general comment: move it back into the note box.
        st.note = [st.comments[i].text, $('#rv-note').value].filter(Boolean).join('\n');
        st.comments.splice(i, 1);
        saveDrafts();
        return render();
      }
      st.editing = { index: i };
      keepInputs();
      return render();
    }
    const del = t.closest('[data-rv-del]');
    if (del) {
      st.comments.splice(Number(del.dataset.rvDel), 1);
      saveDrafts();
      keepInputs();
      return render();
    }
    if (t.closest('[data-rv-clear]')) {
      if (!confirm('Discard every comment not sent yet?')) return;
      st.comments = [];
      saveDrafts();
      keepInputs();
      return render();
    }
    if (t.closest('[data-rv-send]')) {
      keepInputs();
      if (!st.comments.length && !st.note?.trim()) return toast('Add a comment first');
      t.disabled = true;
      try {
        const r = await api('POST', `/agents/${st.id}/changes/comments`, { comments: st.comments, note: st.note ?? '' });
        st.comments = [];
        st.note = '';
        saveDrafts();
        toast(r.sent ? `Sent ${r.sent} comment${r.sent === 1 ? '' : 's'} to the agent` : 'Sent to the agent');
        render();
      } catch (err) {
        toast(`Error: ${err.message}`, 5000);
        t.disabled = false;
      }
      return;
    }
    if (t.closest('[data-rv-commit]')) {
      keepInputs();
      if (!st.msg?.trim()) return $('#rv-msg').focus();
      t.disabled = true;
      try {
        const r = await api('POST', `/agents/${st.id}/changes/commit`, { message: st.msg });
        st.msg = '';
        toast(`Committed ${r.sha}`);
        await reload();
      } catch (err) {
        toast(`Error: ${err.message}`, 5000);
        t.disabled = false;
      }
      return;
    }
    if (t.closest('[data-rv-pr]')) {
      keepInputs();
      t.disabled = true;
      t.textContent = 'Pushing…';
      try {
        const r = await api('POST', `/agents/${st.id}/changes/pr`, { title: st.prTitle ?? '', draft: $('#rv-draft')?.checked });
        st.prTitle = '';
        toast(r.existing ? 'Pushed to the open pull request' : r.url ? 'Pull request opened' : 'Pushed', 4000, r.url ? { label: 'Open', run: () => window.open(r.url, '_blank', 'noopener') } : undefined);
        await reload();
      } catch (err) {
        toast(`Error: ${err.message}`, 6000);
        t.disabled = false;
        t.textContent = 'Push & open PR';
      }
    }
  });

  // [ and ] step through the explained changes (not while typing).
  dlg.addEventListener('keydown', (e) => {
    if ((e.key !== '[' && e.key !== ']') || e.target.closest?.('textarea, input') || !walk().doc) return;
    e.preventDefault();
    step(e.key === ']' ? 1 : -1);
  });

  body.addEventListener('keydown', (e) => {
    const form = e.target.closest?.('.rv-form');
    if (form && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      saveForm(form);
    } else if (form && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      st.editing = null;
      keepInputs();
      render();
    }
  });

  // Typing in the note or the inputs must survive re-renders; keep it on every keystroke.
  // The stack: a file moved to another part, a title changed, a box ticked.
  body.addEventListener('change', (e) => {
    const t = e.target;
    const a = agents.get(st.id);
    const parts = a?.stack?.parts;
    if (t.matches('[data-stk-replace]')) return keepInputs(), (st.stack.replace = t.checked), render();
    if (t.matches('[data-stk-anyway]')) return keepInputs(), (st.stack.anyway = t.checked), render();
    if (!parts) return;
    if (t.matches('[data-stk-file]')) return stackCall('move', 'PUT', '', { parts: moveFile(parts, t.dataset.stkFile, Number(t.value)) });
    if (t.matches('[data-stk-title]') && t.value.trim()) return stackCall('title', 'PUT', '', { parts: parts.map((p, i) => (i === Number(t.dataset.stkTitle) ? { ...p, title: t.value.trim() } : p)) });
  });

  body.addEventListener('input', (e) => {
    if (['rv-note', 'rv-msg', 'rv-prtitle'].includes(e.target.id)) keepInputs();
  });

  $('#review-close').onclick = () => dlg.close();
  dlg.addEventListener('close', () => {
    if (speaking()?.id.startsWith('walk:')) stopSpeaking();
    st.id = null;
    st.note = st.msg = st.prTitle = '';
  });

  /** The agent changed (its walkthrough finished, say): redraw if it's the one under review. */
  function agentChanged(a) {
    if (!dlg.open || a.id !== st.id || !st.data) return;
    const w = a.docs?.walkthrough;
    const sc = a.docs?.scorecard;
    const sig = `${w?.at}|${w?.pending}|${w?.error}|${sc?.at}|${sc?.pending}|${sc?.error}|${sc?.postedTo}|${JSON.stringify(a.stack ?? null)}|${Object.values(a.prs ?? {}).map((p) => p.state).join()}`;
    if (sig === st.walkSig) return;
    st.walkSig = sig;
    keepInputs();
    render();
  }

  /** What Listen reads: the summary, then each change still in the diff, shown as it is read. */
  function listenParts() {
    const w = walk();
    if (!w.doc) return [];
    const ok = new Set(present(w));
    return walkParts(w.doc.data, (i) => (ok.has(i) ? () => gotoStep(i) : null)).filter((p) => typeof p === 'string' || ok.has(p.i));
  }

  return { open, agentChanged, listenParts, get openId() { return dlg.open ? st.id : null; } };
}
