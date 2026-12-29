// Learning, inside the Quality view: what agents' work taught Agent Manager, whether it holds up in
// practice, and teaching it to the others (src/learning.js, src/practice.js). And its card in the inbox.

const SAVED = 'agentmgr.learningRepo';
export const VERDICT = {
  better: ['good', 'It helps'],
  hint: ['good', 'It may help, but this could be luck'],
  same: ['none', 'No difference seen'],
  mixed: ['none', 'Better in some ways, worse in others'],
  'hint-worse': ['bad', 'It may do harm, but this could be luck'],
  worse: ['bad', 'It does harm'],
  unclear: ['none', 'Nothing to compare'],
};
const MEASURE = { tests: 'Passed the original tests', asked: 'Did what was asked', lesson: 'Kept to the lesson' };
const STATUS = { checking: 'Checking that the tasks can be scored', running: 'Practicing', done: 'Done', stopped: 'Stopped', failed: 'It could not run' };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** With and without, side by side. */
export function measuresHtml(measures, esc) {
  const rows = Object.entries(measures ?? {});
  if (!rows.length) return '';
  const cell = ([g, n]) => `${g} of ${n}`;
  return `<table class="learn-table"><thead><tr><th></th><th>With it</th><th>Without it</th><th title="How often chance alone would give a difference at least this big">By chance</th></tr></thead><tbody>${rows
    .map(([k, m]) => `<tr><th scope="row">${esc(MEASURE[k] ?? k)}</th><td>${cell(m.with)}</td><td>${cell(m.without)}</td><td>${m.gap ? `${Math.max(1, Math.round(m.chance * 100))}%` : 'no difference'}</td></tr>`)
    .join('')}</tbody></table>`;
}

/** A lesson that did better in practice, for you to teach or not. */
export function learningNeedHtml(it, { esc }) {
  const { lesson, repo, practice } = it.s;
  return `<p class="need-title">${esc(lesson.text)}</p>
    <p class="hint">${esc(repo)}${lesson.source?.title ? ` · ${esc(lesson.source.title)}` : ''}${lesson.source?.detail ? `: ${esc(lesson.source.detail)}` : ''}</p>
    <p><span class="tag learn-${VERDICT[practice.verdict][0]}">${esc(VERDICT[practice.verdict][1])}</span></p>${measuresHtml(practice.measures, esc)}
    <div class="need-actions"><button class="small primary" data-ib="learning-teach" title="Every later agent in this repository is given it, and those at work there are told now">Teach it</button><button class="small" data-ib="learning-open">See the practice</button><button class="small ghost" data-ib="learning-later" title="It stays in Quality → Learning">Not now</button><button class="small ghost" data-ib="learning-no" title="It is not proposed again">Dismiss</button></div>`;
}

export function initLearning({ api, esc, toast, rerender }) {
  let data = null;
  let repoKey = null;
  let form = null; // the practice being set up: { lessonId | skillFrom, o, hosts, tasks: Set, repeats, command, elsewhere }
  let opened = new Set(); // practices shown open
  const diffs = new Map(); // `${practice}:${attempt}` -> what it changed, shown under it
  let busy = false;
  try {
    repoKey = localStorage.getItem(SAVED);
  } catch {}

  async function load() {
    try {
      data = await api('GET', '/learning');
      if (!data.repos.some((r) => r.key === repoKey)) repoKey = data.repos[0]?.key ?? null;
    } catch (e) {
      toast?.(e.message, 5000);
    }
    rerender();
  }
  const repo = () => data?.repos.find((r) => r.key === repoKey) ?? null;
  const active = () => data?.practice.find((p) => ['checking', 'running'].includes(p.status)) ?? null;

  function settingsHtml() {
    const s = data.settings;
    return `<form class="learn-settings" data-learn-form="settings">
      <label class="check"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''} /> <b>Learn from every agent's work</b></label>
      <p class="hint">When an agent finishes, one model call reads how it went for what the next one should do differently. What it learns is tried in practice, and nothing is taught without your yes.</p>
      <p class="learn-limits"><label>Learn at most <input class="inline" type="number" name="dailyCalls" min="0" max="200" value="${s.dailyCalls}" /> times a day</label> <span class="hint">${data.callsToday} today</span>
        <label>Practice by itself with at most <input class="inline" type="number" name="weeklyAttempts" min="0" max="200" value="${s.weeklyAttempts}" /> agent sessions a week</label> <span class="hint">${data.attemptsThisWeek} in the last 7 days; 0 for only when you ask</span>
        <button class="small">Save</button></p></form>`;
  }

  function attemptsHtml(p) {
    const name = (id) => p.tasks.find((t) => t.agentId === id)?.name ?? id;
    const said = (a) =>
      a.status === 'done'
        ? [a.pass === true ? 'passed the tests' : a.pass === false ? 'did not pass the tests' : null, { yes: 'did what was asked', partly: 'did part of it', no: 'did not do it' }[a.asked], { followed: 'kept to the lesson', broken: 'went against the lesson' }[a.lesson], a.peeked ? 'looked for the original, so it is not counted' : null].filter(Boolean).join(', ')
        : a.status === 'failed' ? a.why : a.asks ? 'asks for permission' : { waiting: 'waiting', starting: 'starting', running: 'working', scoring: 'being scored' }[a.status];
    return `<ul class="std-list learn-attempts">${p.attempts
      .map((a) => `<li><div class="std-line"><span class="tag">${a.arm === 'with' ? 'with it' : 'without'}</span><span class="std-text">${esc(name(a.task))}: ${esc(said(a) ?? a.status)}${a.on ? ` <span class="hint">on ${esc(a.on)}</span>` : ''}</span>
        ${a.open && a.status === 'running' ? `<button type="button" class="link" data-learn="watch" data-agent="${esc(a.agentId)}">Watch</button>` : ''}${a.status === 'done' ? `<button type="button" class="link" data-learn="diff" data-n="${a.n}">Changes</button>` : ''}</div>${a.why && a.status === 'done' ? `<div class="hint">${esc(a.why)}</div>` : ''}${diffs.has(`${p.id}:${a.n}`) ? `<pre class="learn-diff">${esc(diffs.get(`${p.id}:${a.n}`) || 'It changed nothing')}</pre>` : ''}</li>`)
      .join('')}</ul>`;
  }

  function practiceHtml(p) {
    const r = p.result;
    const live = ['checking', 'running'].includes(p.status);
    const over = p.attempts.filter((a) => ['done', 'failed'].includes(a.status)).length;
    const [cls, text] = p.status === 'done' ? VERDICT[r.verdict] : ['none', live && p.attempts.length ? `${STATUS[p.status]}: ${over} of ${p.attempts.length}` : STATUS[p.status]];
    const left = p.tasks.filter((t) => t.why);
    const notes = r && p.status !== 'checking' ? [r.peeked ? `${r.peeked} not counted: looked for the original` : '', r.failed ? `${plural(r.failed, 'attempt')} did not finish` : '', r.tokens.with && r.tokens.without ? `tokens each: ${r.tokens.with.toLocaleString()} with, ${r.tokens.without.toLocaleString()} without` : ''].filter(Boolean) : [];
    return `<details class="learn-practice" data-learn-practice="${esc(p.id)}" ${live || opened.has(p.id) ? 'open' : ''}><summary><span class="tag learn-${cls}">${esc(text)}</span> <span class="hint">${esc(live ? p.what : new Date(p.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}${p.by === 'app' ? ' · by itself' : ''}</span></summary>
      ${p.problem ? `<p class="learn-problem">${esc(p.problem)}</p>` : ''}
      ${r ? measuresHtml(r.measures, esc) : ''}${notes.length ? `<p class="hint">${notes.map(esc).join(' · ')}</p>` : ''}
      ${p.status !== 'checking' && left.length ? `<p class="hint">Scored by a model only: ${left.map((t) => `${esc(t.name)} (${esc(t.why)})`).join(', ')}.</p>` : ''}
      ${p.attempts.length ? attemptsHtml(p) : ''}
      ${(p.hosts ?? []).filter((h) => h.off).map((h) => `<p class="hint">${esc(h.name)} took no part: ${esc(h.off)}</p>`).join('')}
      ${live ? '<div class="need-actions"><button type="button" class="small" data-learn="stop">Stop</button></div>' : ''}</details>`;
  }

  function formHtml() {
    const { o } = form;
    if (!o) return '<div class="learn-form"><p class="hint">Looking for finished tasks to do again…</p></div>';
    const can = o.tasks.filter((t) => t.can);
    const not = o.tasks.filter((t) => !t.can);
    const n = form.tasks.size * form.repeats * 2;
    const ok = form.hosts.filter((h) => h.can);
    if (!can.length) return `<div class="learn-form"><p>No finished task here can be done again for this.</p>${not.length ? `<ul class="hint">${not.slice(0, 8).map((t) => `<li>${esc(t.name)}: ${esc(t.why)}</li>`).join('')}</ul>` : ''}<div class="need-actions"><button type="button" class="small" data-learn="cancel">Close</button></div></div>`;
    return `<div class="learn-form"><p>Agents do these finished tasks again from where each one started, half of them with it and half without, in copies with no history.</p>
      ${can.map((t) => `<label class="check"><input type="checkbox" data-learn-task="${esc(t.agentId)}" ${form.tasks.has(t.agentId) ? 'checked' : ''} /> ${esc(t.name)} <span class="hint">${plural(t.files, 'file')}${t.tests ? ', came with tests' : ', no tests: scored by a model only'}</span></label>`).join('')}
      ${not.length ? `<details class="hint"><summary>${plural(not.length, 'task')} left out</summary><ul>${not.map((t) => `<li>${esc(t.name)}: ${esc(t.why)}</li>`).join('')}</ul></details>` : ''}
      <label class="learn-field">Test command <input type="text" data-learn-command value="${esc(form.command)}" maxlength="500" placeholder="npm ci && npm test" /></label>
      <p class="hint">Run on this computer in a fresh copy, so it has to install what the tests need. The agents never see the original tests.</p>
      <label>Each side does each task <select data-learn-repeats>${[1, 2, 3].map((x) => `<option value="${x}" ${x === form.repeats ? 'selected' : ''}>${x === 1 ? 'once (a quick look)' : `${x} times`}</option>`).join('')}</select></label>
      ${form.hosts.length ? `<label class="check"><input type="checkbox" data-learn-hosts ${form.elsewhere && ok.length ? 'checked' : ''} ${ok.length ? '' : 'disabled'} /> Use my other computers too <span class="hint">${esc(form.hosts.map((h) => `${h.name}${h.can ? '' : ` (${h.why})`}`).join(', '))}</span></label>` : ''}
      <div class="need-actions"><button type="button" class="small primary" data-learn="start" ${busy || !n || form.tasks.size > o.limits.tasks || active() ? 'disabled' : ''}>Start ${plural(n, 'agent session')}</button><button type="button" class="small" data-learn="cancel">Cancel</button>
      <span class="hint">${form.tasks.size > o.limits.tasks ? `At most ${o.limits.tasks} tasks` : active() ? 'One practice at a time' : `Up to $${o.limits.usd} each, where the engine reports its cost. What they ask permission for waits in your inbox.`}</span></div></div>`;
  }

  function resultOf(x) {
    const p = data.practice.find((q) => q.id === x.practiceId);
    return p && !['checking', 'running'].includes(p.status) ? practiceHtml(p) : '';
  }
  const source = (s) => (s ? `<div class="hint">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">#${esc(s.number ?? '?')} ${esc(s.title ?? '')}</a>` : esc(s.title ?? '')}${s.detail ? ` · ${esc(s.detail)}` : ''}</div>` : '');

  function html() {
    if (!data) return '<p class="hint">Loading…</p>';
    const r = repo();
    const now = active();
    const proposed = (r?.proposed ?? [])
      .map((l) => `<li class="std-proposed" data-learn-lesson="${esc(l.id)}">${source(l.source)}
        <div class="std-line"><textarea rows="2" maxlength="300" placeholder="What should agents do differently here? One line." aria-label="The lesson">${esc(l.text)}</textarea>
          <button type="button" class="small" data-learn="practice" title="Agents redo finished tasks with it and without it">Practice…</button>
          <button type="button" class="small primary" data-learn="teach" title="Every later agent in this repository is given it, and those at work there are told now">Teach it</button>
          <button type="button" class="small ghost" data-learn="dismiss" title="It is not proposed again">Dismiss</button></div>
        ${form?.lessonId === l.id ? formHtml() : ''}${resultOf(l)}</li>`)
      .join('');
    const taught = (r?.taught ?? [])
      .map((l) => `<li data-learn-lesson="${esc(l.id)}"><div class="std-line"><span class="std-text">${esc(l.text)}</span><button type="button" class="link" data-learn="practice" title="Is it still worth having? Agents redo finished tasks with it and without it">Practice…</button></div>
        ${l.usage?.checked ? `<div class="hint">In real work: followed in ${l.usage.followed} of ${l.usage.checked} scored changes, not followed in ${l.usage.broken}</div>` : ''}${form?.lessonId === l.id ? formHtml() : ''}${resultOf(l)}</li>`)
      .join('');
    const skills = (r?.skills ?? [])
      .map((s) => `<li data-learn-skill="${esc(s.agentId)}"><div class="std-line"><span class="std-text"><b>${esc(s.folder)}</b> <span class="hint">proposed by ${esc(s.name)}; add or dismiss it in the inbox</span></span><button type="button" class="link" data-learn="practice">Practice…</button></div>${form?.skillFrom === s.agentId ? formHtml() : ''}
        ${data.practice.filter((p) => p.skillFrom === s.agentId && !['checking', 'running'].includes(p.status)).slice(0, 1).map(practiceHtml).join('')}</li>`)
      .join('');
    return `<div class="std learn">${settingsHtml()}
      ${now ? `<section class="std-section"><h3>Practicing now</h3>${practiceHtml(now)}</section>` : ''}
      ${r ? `<p class="std-repo"><label>Repository <select data-learn-repo aria-label="Repository">${data.repos.map((x) => `<option value="${esc(x.key)}" ${x.key === r.key ? 'selected' : ''}>${esc(x.name)}${x.proposed.length ? ` (${x.proposed.length} learned)` : ''}</option>`).join('')}</select></label></p>
      <section class="std-section"><h3>Learned <span class="hint">${r.proposed.length}</span></h3>${proposed ? `<ul class="std-list">${proposed}</ul>` : '<p class="hint">Nothing waits for your word here.</p>'}</section>
      ${skills ? `<section class="std-section"><h3>Skills agents proposed</h3><ul class="std-list">${skills}</ul></section>` : ''}
      <section class="std-section"><h3>Taught <span class="hint">${r.taught.length}</span></h3><p class="hint">Every agent in this repository starts with these. Remove or retire one under Standards.</p>${taught ? `<ul class="std-list">${taught}</ul>` : '<p class="hint">None yet.</p>'}</section>`
        : `<p class="hint issues-empty">Nothing learned yet. ${data.settings.enabled ? 'It starts when the next agent finishes.' : 'Turn it on above, and it starts when the next agent finishes.'}</p>`}
    </div>`;
  }

  async function doing(fn, said) {
    busy = true;
    try {
      const r = await fn();
      if (said) toast?.(typeof said === 'function' ? said(r) : said);
      return r;
    } catch (e) {
      toast?.(e.message, 6000);
      return null;
    } finally {
      busy = false;
      document.activeElement?.blur();
      await load();
    }
  }
  const taughtSaid = ({ told }) => `Taught: later agents start with it${told.length ? `, and ${plural(told.length, 'agent')} at work ${told.length === 1 ? 'was' : 'were'} told` : ''}`;

  async function setUp(what) {
    const mine = (form = { ...what, o: null, hosts: [], tasks: new Set(), repeats: 1, command: '', elsewhere: true });
    rerender(true);
    try {
      const [o, h] = await Promise.all([api('POST', '/practice/options', { key: repoKey, ...what }), api('GET', '/learning/hosts')]);
      if (form !== mine) return;
      Object.assign(form, { o, hosts: h.hosts, command: o.command, tasks: new Set(o.tasks.filter((t) => t.can).sort((a, b) => b.tests - a.tests).slice(0, 3).map((t) => t.agentId)) });
    } catch (e) {
      if (form === mine) form = null;
      toast?.(e.message, 6000);
    }
    rerender(true);
  }

  function click(e, { openAgent } = {}) {
    const b = e.target.closest('[data-learn]');
    const sum = e.target.closest('.learn-practice > summary');
    if (sum) {
      const { learnPractice: id } = sum.parentElement.dataset;
      if (sum.parentElement.open) opened.delete(id);
      else opened.add(id);
      return true;
    }
    if (!b) return false;
    const act = b.dataset.learn;
    const li = b.closest('[data-learn-lesson]');
    const id = li?.dataset.learnLesson;
    const box = li?.querySelector(':scope > .std-line textarea');
    const text = box?.value.replace(/\s+/g, ' ').trim();
    const pid = b.closest('[data-learn-practice]')?.dataset.learnPractice;
    if (act === 'cancel') {
      form = null;
      rerender(true);
    } else if (act === 'watch') openAgent(b.dataset.agent);
    else if (act === 'diff') {
      const k = `${pid}:${b.dataset.n}`;
      if (diffs.delete(k)) rerender(true);
      else api('GET', `/practice/${pid}/diff/${b.dataset.n}`).then((r) => (diffs.set(k, r.diff), rerender(true)), (x) => toast?.(x.message, 6000));
    }
    else if (act === 'stop') doing(() => api('POST', `/practice/${pid}/stop`, {}), 'Stopped');
    else if (act === 'dismiss') doing(() => api('DELETE', `/standards/lessons/${id}?key=${encodeURIComponent(repoKey)}`), 'Dismissed');
    else if (act === 'teach') {
      if (!text) return toast?.('Word the lesson first: one line', 4000), true;
      doing(() => api('POST', '/learning/teach', { key: repoKey, id, text }), taughtSaid);
    } else if (act === 'practice') {
      const skillFrom = b.closest('[data-learn-skill]')?.dataset.learnSkill;
      if (skillFrom) setUp({ skillFrom });
      else if (box && !text) toast?.('Word the lesson first: one line', 4000);
      else {
        // Tried as it is worded in the box.
        const was = repo()?.proposed.find((l) => l.id === id)?.text;
        (box && text !== was ? api('PUT', `/standards/lessons/${id}`, { key: repoKey, text }).then(load) : Promise.resolve()).then(() => setUp({ lessonId: id }), (x) => toast?.(x.message, 6000));
      }
    } else if (act === 'start') {
      const { lessonId, skillFrom, tasks, repeats, command, elsewhere } = form;
      doing(async () => {
        await api('POST', '/practice', { key: repoKey, lessonId, skillFrom, tasks: [...tasks], repeats, command, hosts: elsewhere && form.hosts.some((h) => h.can) });
        form = null;
      }, 'Started. You can close this');
    }
    return true;
  }

  function change(e) {
    const t = e.target;
    if (t.matches('[data-learn-repo]')) {
      repoKey = t.value;
      form = null;
      try {
        localStorage.setItem(SAVED, repoKey);
      } catch {}
    } else if (form && t.matches('[data-learn-task]')) form.tasks[t.checked ? 'add' : 'delete'](t.dataset.learnTask);
    else if (form && t.matches('[data-learn-repeats]')) form.repeats = Number(t.value);
    else if (form && t.matches('[data-learn-hosts]')) form.elsewhere = t.checked;
    else if (form && t.matches('[data-learn-command]')) return (form.command = t.value.trim()), true;
    else if (t.matches('[data-learn-form] [name=enabled]')) return doing(() => api('PUT', '/learning', { enabled: t.checked }), t.checked ? 'It learns from each agent that finishes from now on' : 'Learning is off'), true;
    else return false;
    rerender(true);
    return true;
  }

  function submit(e) {
    const f = e.target.closest('[data-learn-form]');
    if (!f) return false;
    e.preventDefault();
    doing(() => api('PUT', '/learning', { enabled: f.enabled.checked, dailyCalls: Number(f.dailyCalls.value), weeklyAttempts: Number(f.weeklyAttempts.value) }), 'Saved');
    return true;
  }

  return { load, html, click, change, submit, waiting: () => data?.repos.reduce((n, r) => n + r.proposed.length, 0) ?? 0, show: (key, practiceId) => ((repoKey = key ?? repoKey), practiceId && opened.add(practiceId)), taughtSaid };
}
