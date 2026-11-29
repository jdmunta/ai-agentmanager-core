// Read first (top bar): finished work waiting for your review, the pieces that need reading most
// first. Each has a level (read closely, look, skim), the reasons as facts the app measured, what
// speaks for it, and where to start. Drawn from the agents as they are, so it stays current.
// One at a time: the queue as it was when you began, one piece per screen with what you need to
// decide (its summary, size, scorecard, proof, what it left out), and Approve (its pull request
// onto the landing train, when you ask for that), Send back with a note to its agent, or Skip. Keys
// ← → (or J K), A, B, R; on a phone, swipe. Each one decided leaves the queue until its agent
// changes its work again.
import { sizeBar } from './prsize.js';
import { badgeHtml } from './scorecard.js';
import { proofLine, rerunOf } from './proof.js';

export const LEVEL = { close: 'Read closely', look: 'Look', skim: 'Skim' };

/** The queue from the page's agents: the ones with a ranking, heaviest first. */
export function queueOf(agents) {
  return [...agents.values()]
    .filter((a) => a.readFirst)
    .sort((x, y) => y.readFirst.score - x.readFirst.score || String(x.brief?.updatedAt).localeCompare(String(y.brief?.updatedAt)));
}

/** In an agent's Results: its level, and the first reasons. */
export function readFirstRow(a, esc) {
  const r = a.readFirst;
  if (!r) return '';
  return `<p class="read-first-row"><b>Review</b> <span class="tag rf-${r.level}" title="How much this needs reading, from what was measured (${r.score} points)">${LEVEL[r.level]}</span> <span class="hint">${esc(r.reasons.slice(0, 2).map((x) => x.text).join(' · ') || r.calm[0] || 'Nothing measured speaks against it')}</span> <button class="small" data-act="readfirst-open">Why</button></p>`;
}

/** Its open pull request, when there is one (not one it only mentioned). */
const openPr = (a) => Object.values(a?.prs ?? {}).find((p) => p.state === 'OPEN' && p.source !== 'mentioned');

const LAND_KEY = 'agentmgr.walkLand';
const remembered = () => {
  try {
    return localStorage.getItem(LAND_KEY) !== '0';
  } catch {
    return true;
  }
};

export function initReadFirst({ $, esc, md = esc, ago, agents, openAgent, openChanges, projectOf, api, toast, understand }) {
  const dlg = $('#readfirst-dialog');
  let only = null; // an agent id: opened from that agent's Results
  // Going through them: the queue as it was when you began, where you are, and what you decided.
  let walk = null; // { ids, at, done: { id: 'approved' | 'landing' | 'back' | 'skipped' }, writing }
  let land = remembered();

  const DONE = { approved: 'Approved', landing: 'Approved, on the landing train', back: 'Sent back', skipped: 'Skipped' };

  function walkCard(a) {
    const r = a.readFirst;
    const pr = openPr(a);
    const b = a.brief;
    const res = a.results;
    const doc = a.proofDoc;
    const rr = rerunOf(a);
    const sum = b?.summary;
    const decided = walk.done[a.id];
    const facts = [
      badgeHtml(a.docs?.scorecard, esc),
      pr ? sizeBar(pr, esc) : '',
      sum?.total ? `<span class="tag ${sum.failed ? 'proof-bad' : 'proof-ok'}" title="Its checks, as its brief says">${sum.passed}/${sum.total} checks passed${sum.failed ? `, ${sum.failed} failed` : ''}</span>` : '',
      doc?.entries ? `<span class="tag" title="What the agent recorded of its checks">${esc(proofLine(doc))}</span>` : sum?.passed ? '<span class="tag" title="No proof recorded: its checks are its word">no proof recorded</span>' : '',
      rr ? `<span class="tag ${rr.differs ? 'proof-bad' : 'proof-ok'}">${rr.differs ? `${rr.differs} different when run again` : `${rr.same} same when run again`}</span>` : '',
      res?.confidence?.percent != null ? `<span class="tag" title="${esc(`How sure the agent says it is: ${res.confidence.why ?? ''}`)}">it says ${esc(String(res.confidence.percent))}% sure</span>` : '',
    ].filter(Boolean).join(' ');
    return `<div class="walk-card${r ? ` rf-${r.level}` : ''}" data-walk-card>
      <div class="rf-head">${r ? `<span class="tag rf-${r.level}">${LEVEL[r.level]}</span> ` : ''}<b>${esc(a.name)}</b> <span class="hint">${esc(projectOf(a) ?? '')}${b?.updatedAt ? ` · finished ${ago(b.updatedAt)}` : ''}</span>${decided ? ` <span class="tag walk-done">${DONE[decided]}</span>` : ''}</div>
      <div class="walk-title">${esc(String(a.intent ?? '').split('\n')[0].slice(0, 200))}</div>
      ${facts ? `<p class="walk-facts">${facts}</p>` : ''}
      ${b?.solution ? `<div class="walk-md"><h4>What it did</h4>${md(b.solution)}</div>` : b?.problem ? `<div class="walk-md"><h4>Problem</h4>${md(b.problem)}</div>` : '<p class="hint">No brief written: open its changes to see what it did.</p>'}
      ${res?.notDone?.length ? `<div class="not-done"><b>Not done, as the agent says</b><ul>${res.notDone.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
      ${r?.reasons.length ? `<h4>Why look</h4><ul class="rf-reasons">${r.reasons.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>` : ''}
      ${r?.calm.length ? `<ul class="rf-calm">${r.calm.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      ${r?.start.length ? `<p class="rf-start"><b>Start with</b> ${r.start.map((s) => `<code>${esc(s)}</code>`).join(' ')}</p>` : ''}
      ${pr ? `<p class="hint">Pull request <a href="${esc(pr.url)}" target="_blank" rel="noopener">#${esc(String(pr.number ?? ''))} ${esc(pr.title ?? '')}</a>${pr.isDraft ? ' (a draft: it goes on the train once it is ready for review)' : ''}</p>` : '<p class="hint">No pull request yet: Approve marks it as reviewed; open one from its changes.</p>'}
    </div>`;
  }

  function walkHtml() {
    const ids = walk.ids;
    if (walk.at >= ids.length) {
      const n = (k) => Object.values(walk.done).filter((d) => d === k).length;
      const approved = n('approved') + n('landing');
      return `<div class="walk-end"><p><b>That's all ${ids.length}.</b> ${approved} approved${n('landing') ? ` (${n('landing')} on the landing train)` : ''}, ${n('back')} sent back, ${n('skipped')} skipped${ids.length - Object.keys(walk.done).length ? `, ${ids.length - Object.keys(walk.done).length} not decided` : ''}.</p>
        <div class="need-actions"><button class="small" data-walk="prev">◀ Back to the last one</button><button class="small primary" data-walk="stop">Back to the list</button></div></div>`;
    }
    const a = agents.get(ids[walk.at]);
    const pr = openPr(a);
    const toTrain = land && pr && !pr.isDraft;
    const dots = ids.map((id, i) => `<span class="walk-dot${i === walk.at ? ' on' : ''}${walk.done[id] ? ` d-${walk.done[id]}` : ''}" title="${esc(agents.get(id)?.name ?? 'removed')}${walk.done[id] ? `: ${DONE[walk.done[id]]}` : ''}"></span>`).join('');
    return `<div class="walk-top"><button class="small" data-walk="prev" ${walk.at ? '' : 'disabled'} title="The one before (← or K)">◀</button><span class="walk-pos">${walk.at + 1} of ${ids.length}</span><span class="walk-dots">${dots}</span><button class="small" data-walk="next" title="The next one (→ or J)">▶</button><button class="small ghost" data-walk="stop" title="Back to the whole queue">List</button></div>
      ${a ? walkCard(a) : '<p class="hint">This agent was removed.</p>'}
      <div class="walk-bar">${a && walk.writing
        ? `<div class="walk-note"><textarea data-walk-note rows="3" placeholder="What to change, for its agent (Ctrl+Enter sends)">${esc(walk.note ?? '')}</textarea><div class="need-actions"><button class="small primary" data-walk="send">Send to its agent</button><button class="small" data-walk="cancel">Cancel</button></div></div>`
        : a
          ? `<div class="need-actions walk-actions"><button class="small primary" data-walk="approve" title="${toTrain ? 'Marks it as reviewed and puts its pull request on the landing train, which merges it when its checks pass (A)' : 'Marks it as reviewed (A)'}">${toTrain ? 'Approve and land' : 'Approve'}</button><button class="small" data-walk="back" title="Write what to change; it goes to its agent (B)">Send back…</button><button class="small" data-walk="changes" title="Its changes, file by file (R)">Review changes</button><button class="small" data-walk="understand" title="Two or three questions about what it does">Check my understanding</button><button class="small ghost" data-walk="skip" title="Leave it for later">Skip</button></div>`
          : ''}
      <div class="walk-foot"><label class="walk-land"><input type="checkbox" data-walk-land ${land ? 'checked' : ''}> Put approved pull requests on the landing train</label>
      <p class="hint walk-keys">${'ontouchstart' in window ? 'Swipe across it to move to the next or the one before.' : '← → or J K to move, A approve, B send back, R its changes.'}</p></div></div>`;
  }

  function render() {
    const all = queueOf(agents);
    const n = (l) => all.filter((a) => a.readFirst.level === l).length;
    const badge = $('#readfirst-count');
    badge.textContent = n('close') || '';
    badge.title = n('close') ? `${n('close')} to read closely` : '';
    if (!dlg.open) return;
    if (walk) {
      // Not while you write a note: it would be lost.
      if (walk.writing && dlg.querySelector('[data-walk-note]')) return;
      put(walkHtml());
      return;
    }
    const items = only ? all.filter((a) => a.id === only) : all;
    const old = all.filter((a) => Date.parse(a.brief?.updatedAt) < Date.now() - 14 * 86_400_000);
    const card = (a) => {
      const r = a.readFirst;
      const pr = Object.values(a.prs ?? {}).find((p) => p.state === 'OPEN');
      return `<li class="rf-item rf-${r.level}">
        <div class="rf-head"><span class="tag rf-${r.level}">${LEVEL[r.level]}</span> <b>${esc(a.name)}</b> <span class="hint">${esc(projectOf(a) ?? '')}${a.brief?.updatedAt ? ` · finished ${ago(a.brief.updatedAt)}` : ''} · ${r.score} points</span></div>
        <div class="rf-title">${esc(String(a.intent ?? '').split('\n')[0].slice(0, 160))}</div>
        ${r.reasons.length ? `<ul class="rf-reasons">${r.reasons.slice(0, only ? 20 : 5).map((x) => `<li>${esc(x.text)} <span class="hint">+${x.points}</span></li>`).join('')}${!only && r.reasons.length > 5 ? `<li class="hint">and ${r.reasons.length - 5} more</li>` : ''}</ul>` : '<p class="hint">Nothing measured speaks against it.</p>'}
        ${r.calm.length ? `<ul class="rf-calm">${r.calm.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
        ${r.start.length ? `<p class="rf-start"><b>Start with</b> ${r.start.map((s) => `<code>${esc(s)}</code>`).join(' ')}</p>` : ''}
        <div class="need-actions"><button class="small primary" data-rf-changes="${a.id}">Review changes</button><button class="small" data-rf-understand="${a.id}" title="Two or three questions about what it does, before you approve it">Check my understanding</button><button class="small" data-rf-agent="${a.id}">Open agent</button><button class="small" data-rf-reviewed="${a.id}" title="You have read it: it leaves the queue until the agent changes its work again">Mark as reviewed</button>${pr ? `<a class="small-link" href="${esc(pr.url)}" target="_blank" rel="noopener">Pull request</a>` : ''}</div>
      </li>`;
    };
    put(`
      ${!only && all.length ? `<p><button class="small primary" data-rf-walk title="Each one on its own screen, heaviest first: approve it, send it back with a note, or skip">Go through them one at a time</button></p>` : ''}
      <p class="hint">${only ? 'Why this piece is ranked as it is.' : `Finished work waiting for your review: ${n('close')} to read closely, ${n('look')} to look at, ${n('skim')} to skim.`} The ranking adds up facts the app measured (high-risk files, the scorecard, checks, whether the tests notice a mistake, what was left out, risks not checked, its own confidence, size). No model decides it. "Skim" means nothing measured speaks against it, not that it is correct.</p>
      ${items.length ? `<ul class="rf-list">${items.map(card).join('')}</ul>` : '<p class="hint issues-empty">No finished work is waiting for review.</p>'}
      ${only && all.length > 1 ? '<p><button class="link" data-rf-all>Show the whole queue</button></p>' : ''}
      ${!only && old.length ? `<p class="hint">${old.length} of these finished more than 14 days ago. <button class="link" data-rf-old title="They leave the queue; each comes back if its agent changes its work again">Mark those as reviewed</button></p>` : ''}`);
  }

  // Drawn again only when it changed: agents' updates come often, and redrawing would lose where you scrolled.
  let shown = '';
  function put(html) {
    const body = $('#readfirst-body');
    if (html === shown && body.innerHTML) return;
    shown = html;
    body.innerHTML = html;
  }

  function open(agentId = null) {
    only = agentId;
    if (agentId) walk = null;
    if (!dlg.open) dlg.showModal();
    render();
  }

  const move = (by) => {
    walk.at = Math.max(0, Math.min(walk.ids.length, walk.at + by));
    walk.writing = false;
    walk.note = '';
    render();
  };

  async function decide(how) {
    const id = walk.ids[walk.at];
    const a = agents.get(id);
    if (!a || walk.busy) return;
    walk.busy = true;
    try {
      if (how === 'back') {
        const note = String(dlg.querySelector('[data-walk-note]')?.value ?? '').trim();
        if (!note) return toast('Write what to change first');
        await api('POST', `/agents/${id}/tell`, { text: `From my review of your work:\n\n${note}\n\nChange that, check it, and update your brief.` });
        walk.done[id] = 'back';
      } else {
        const pr = openPr(a);
        let landing = false;
        if (land && pr && !pr.isDraft) {
          try {
            await api('POST', '/train', { agent: id, url: pr.url });
            landing = true;
          } catch (err) {
            toast(`Approved, but not put on the train: ${err.message}`, 6000);
          }
        }
        walk.done[id] = landing ? 'landing' : 'approved';
      }
      await api('POST', '/read-first/reviewed', { agent: id });
      walk.writing = false;
      walk.note = '';
      walk.at += 1;
    } catch (err) {
      toast(`Error: ${err.message}`, 6000);
    } finally {
      walk.busy = false;
    }
    render();
  }

  dlg.addEventListener('keydown', (e) => {
    if (!walk || e.metaKey || e.altKey || e.isComposing) return;
    const inNote = e.target.matches?.('[data-walk-note]');
    if (inNote) {
      if (e.key === 'Enter' && e.ctrlKey) {
        e.preventDefault();
        decide('back');
      }
      return;
    }
    if (e.ctrlKey || e.target.matches?.('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    const at = walk.at < walk.ids.length;
    const act = k === 'arrowright' || k === 'j' ? () => move(1) : k === 'arrowleft' || k === 'k' ? () => move(-1) : !at ? null : k === 'a' ? () => decide('approve') : k === 'b' ? () => writeBack() : k === 'r' ? () => changes() : null;
    if (!act) return;
    e.preventDefault();
    act();
  });

  // Swipe across the piece to move on a phone.
  let touch = null;
  dlg.addEventListener('touchstart', (e) => {
    touch = walk && e.target.closest('[data-walk-card]') && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  dlg.addEventListener('touchend', (e) => {
    if (!touch || !walk) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50) move(dx < 0 ? 1 : -1);
  });

  function writeBack() {
    walk.writing = true;
    render();
    dlg.querySelector('[data-walk-note]')?.focus();
  }

  // Its changes: this closes; Read first, opened again, is where you were.
  function changes() {
    const id = walk.ids[walk.at];
    dlg.close();
    openChanges(id);
  }

  $('#readfirst-btn').onclick = () => open();
  dlg.addEventListener('input', (e) => {
    if (walk && e.target.matches('[data-walk-note]')) walk.note = e.target.value;
  });
  dlg.addEventListener('change', (e) => {
    if (!e.target.matches('[data-walk-land]')) return;
    land = e.target.checked;
    try {
      localStorage.setItem(LAND_KEY, land ? '1' : '0');
    } catch {}
    render();
  });
  dlg.addEventListener('click', async (e) => {
    if (e.target.closest('[data-rf="close"]')) return dlg.close();
    if (e.target.closest('[data-rf-walk]')) {
      walk = { ids: queueOf(agents).map((a) => a.id), at: 0, done: {}, writing: false, note: '' };
      return render();
    }
    const w = e.target.closest('[data-walk]')?.dataset.walk;
    if (w && walk) {
      if (w === 'prev' || w === 'next') return move(w === 'next' ? 1 : -1);
      if (w === 'skip') return ((walk.done[walk.ids[walk.at]] ??= 'skipped'), move(1));
      if (w === 'approve') return decide('approve');
      if (w === 'back') return writeBack();
      if (w === 'send') return decide('back');
      if (w === 'cancel') return ((walk.writing = false), render());
      if (w === 'changes') return changes();
      if (w === 'understand') return understand(walk.ids[walk.at]);
      if (w === 'stop') return ((walk = null), render());
    }
    const rev = e.target.closest('[data-rf-reviewed]');
    if (rev || e.target.closest('[data-rf-old]')) {
      try {
        const r = await api('POST', '/read-first/reviewed', rev ? { agent: rev.dataset.rfReviewed } : { olderThanDays: 14 });
        toast(`${r.marked} marked as reviewed`);
        // (Each agent's update arrives by itself and redraws the queue.)
        if (only) only = null;
      } catch (err) {
        toast(`Error: ${err.message}`, 6000);
      }
      return render();
    }
    if (e.target.closest('[data-rf-all]')) return open();
    const us = e.target.closest('[data-rf-understand]');
    if (us) return understand(us.dataset.rfUnderstand);
    const ch = e.target.closest('[data-rf-changes]');
    const ag = e.target.closest('[data-rf-agent]');
    if (ch || ag) {
      dlg.close();
      return ch ? openChanges(ch.dataset.rfChanges) : openAgent(ag.dataset.rfAgent);
    }
  });
  return { open, render, isOpen: () => dlg.open };
}
