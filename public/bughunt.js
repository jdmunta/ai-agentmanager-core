// Bugs: what background bug hunts found, checked, worst first; and the hunts themselves (a project
// or a folder of it, recent changes or the whole module, by hand or every night, with a cost
// limit per run). Each finding opens to its evidence; Fix starts an agent on it, File it opens a
// filled-in issue, Not a bug keeps it from coming back, Snooze hides it until later. A hunt can
// fix the serious ones itself: those come as draft pull requests, under Draft PRs. A hunt can be
// a team: a hunter per lens at once, their findings put together, each marked with the lenses that
// found it. 🧪 Write tests starts a test writing hunt on a project or folder: tests for what the
// tests leave out, as a draft pull request, and the bugs they show listed here (and filed, if asked).
// 🎯 Flaky tests starts a hunt that steadies the tests seen failing now and then: the fix of each,
// as a draft pull request, and a race in the code itself listed here as a bug.

import { holdWhilePicking, rowKeys } from './rowkeys.js';
import { expandButton, expandable } from './expand.js';

const SAVED = 'agentmgr.bugsFilter';
const FILTERS = [
  ['open', 'Open'],
  ['fixing', 'Fixing'],
  ['pr', 'Draft PRs'],
  ['snoozed', 'Snoozed'],
  ['filed', 'Filed'],
  ['notbug', 'Not a bug'],
  ['done', 'Done'],
  ['dropped', 'Not kept'],
  ['hunts', 'Hunts'],
];
const SEV = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

/** Tomorrow at 9, or next Monday at 9. */
function later(which) {
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  d.setDate(d.getDate() + (which === 'week' ? ((8 - d.getDay()) % 7 || 7) : 1));
  return d.toISOString();
}

export function initBugHunt({ api, $, esc, ago, toast, openAgent }) {
  const dialog = $('#bugs-dialog');
  const body = $('#bugs-body');
  let data = null;
  let filter = 'open';
  let opened = null; // the finding shown in full
  let editing = null; // a hunt being added ('new') or edited (its id)
  let sure = null; // a hunt whose Delete was pressed once
  try {
    filter = localStorage.getItem(SAVED) || 'open';
  } catch {}
  let projects = [];

  async function load() {
    try {
      data = await api('GET', '/hunts');
    } catch (e) {
      toast?.(e.message, 5000);
    }
    badge();
    render();
  }

  function badge() {
    const n = data ? data.findings.filter((f) => f.status === 'open').length : 0;
    const el = $('#bugs-count');
    if (el) {
      el.textContent = n ? String(n) : '';
      el.title = n ? `${n} open bug${n === 1 ? '' : 's'} found by hunts` : '';
    }
    const b = $('#bugs-btn');
    if (b) b.classList.toggle('hunting', Boolean(data?.running));
  }

  const lensName = (k) => data?.lenses?.[k] ?? k;
  // A team's finding: how many hunters found it, and with which lenses.
  const foundBy = (f) => (f.lenses?.length ? ` · found by ${f.hunters > 1 ? `${f.hunters} hunters` : 'one hunter'} (${f.lenses.map(lensName).join(', ')})` : '');
  const count = (k) => (k === 'hunts' ? data.hunts.length : data.findings.filter((f) => f.status === k).length);
  const where = (f) => (f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '');

  function findingRow(f) {
    const acts =
      f.status === 'open'
        ? `<button class="small primary" data-bug="fix" title="Start an agent on it, with the failing test (a)">Fix</button>
           <button class="small" data-bug="file" title="A filled-in issue to submit (i)">File it</button>
           <button class="small" data-bug="notbug" title="Not a bug: it won't be reported again (x)">Not a bug</button>
           <select class="small" data-bug-snooze title="Hide it until then (s: tomorrow)"><option value="">Snooze…</option><option value="day">Until tomorrow 9am</option><option value="week">Until Monday 9am</option></select>`
        : f.status === 'pr'
          ? `${f.prUrl ? `<a class="small-link primary-link" href="${esc(f.prUrl)}" target="_blank" rel="noopener" title="The draft pull request: look it over, then mark it ready">Open PR ↗</a>` : ''}
             <button class="small" data-bug="done" title="You looked at it: off the list (d)">Done</button>
             ${f.fixAgentId ? '<button class="small" data-bug="open-fix" title="The session that fixed it">Session</button>' : ''}`
          : f.status === 'fixing' && f.fixAgentId
            ? `<button class="small" data-bug="open-fix" title="Open the agent fixing it">Open fix</button> <button class="small" data-bug="back" title="Back to open (o)">Bring back</button>`
            : `<button class="small" data-bug="back" title="Back to open (o)">Bring back</button>`;
    const auto =
      f.auto?.state === 'fixing'
        ? ' · fixing automatically'
        : f.auto?.state === 'failed'
          ? ` · the automatic fix didn't hold up: ${f.auto.reason}`
          : f.status === 'pr'
            ? ' · fixed automatically: a draft pull request'
            : '';
    const full =
      opened === f.id
        ? `<tr class="bug-detail"><td colspan="3">
            <p><b>How it fails.</b> ${esc(f.why)}</p>
            <p><b>Evidence: ${f.evidence.type === 'test' ? 'a failing test' : 'the path through the code'}.</b></p><pre>${esc(f.evidence.detail)}</pre>
            ${f.evidence.test ? `<p><b>Test.</b></p><pre>${esc(f.evidence.test)}</pre>` : ''}
            ${f.fix ? `<p><b>Suggested fix.</b> ${esc(f.fix)}</p>` : ''}
            ${f.auto?.check ? `<p class="hint">The fix was reviewed by the AI judge: ${esc(f.auto.check.reason ?? '')} (${Math.round(f.auto.check.confidence * 100)}%).</p>` : ''}
            ${f.issueUrl ? `<p class="hint">Filed: <a href="${esc(f.issueUrl)}" target="_blank" rel="noopener">${esc(f.issueUrl)}</a></p>` : ''}
            <p class="hint">${f.check ? `Second check: ${f.check.real ? 'holds up' : 'does not hold up'} (${Math.round(f.check.confidence * 100)}%). ${esc(f.check.reason ?? '')}` : 'Second check: not asked (the AI judge is off); kept because a test fails.'} Found ${esc(ago(f.at))} by the ${esc(f.hunt ?? '')} hunt${f.lenses?.length ? `, ${f.hunters > 1 ? `by ${f.hunters} of its hunters independently` : 'by one of its hunters'} (${esc(f.lenses.map(lensName).join(', '))})` : ''}${f.foundBy ? ` · <button class="link" data-bug-agent="${esc(f.foundBy)}">its session</button>` : ''}.</p>
          </td></tr>`
        : '';
    return `<tr data-row-id="${esc(f.id)}" class="bug-${esc(f.severity)}">
      <td class="nowrap"><span class="bug-sev ${esc(f.severity)}">${esc(SEV[f.severity] ?? f.severity)}</span></td>
      <td><div class="today-title">${esc(f.title)}</div><div class="hint">${esc(where(f))}${f.evidence?.type === 'test' ? ' · a test fails' : ''}${esc(foundBy(f))}${esc(auto)}${f.snoozeUntil ? ` · until ${esc(new Date(f.snoozeUntil).toLocaleString())}` : ''}</div></td>
      <td class="nowrap today-acts">${acts}</td>
    </tr>${full}`;
  }

  /** A test writing hunt: where, how far, what it may cost, and whether the bugs its tests show are filed. */
  function testsForm(h) {
    const p = h ?? { focus: 'module', schedule: 'manual', maxUsd: 5, path: '', project: projects[0]?.shortcut ?? '', fileIssues: false, testCommand: '' };
    return `<form class="hunt-form alerts-body" data-hunt-form="${esc(h?.id ?? 'tests')}">
      <h3>${h ? `Edit ${esc(h.name)}` : '🧪 Write tests'}</h3>
      <p class="hint">An agent on a branch of its own finds what the tests leave out (code no test reaches, edge cases, error paths) and writes tests for it in the project's own style, measuring coverage before and after when the project can. It changes only tests. A test that fails because the code is wrong is reported here as a bug, not fixed.</p>
      <div class="row three">
        <label>Project <select name="project" required>${projects.map((x) => `<option value="${esc(x.shortcut)}" ${x.shortcut === p.project ? 'selected' : ''}>${esc(x.name ?? x.shortcut)}</option>`).join('')}</select></label>
        <label>Folder <span class="hint">(empty: all of it)</span><input name="path" value="${esc(p.path)}" placeholder="src/payments" autocomplete="off" /></label>
        <label>Cost limit ($) <input name="maxUsd" type="number" min="0.5" max="500" step="0.5" value="${esc(p.maxUsd)}" /></label>
      </div>
      <fieldset><legend>Look at</legend>${Object.entries(data.focus).map(([k, label]) => `<label class="check"><input type="radio" name="focus" value="${k}" ${p.focus === k ? 'checked' : ''} /> ${esc(label)}</label>`).join('')}</fieldset>
      <div class="row three">
        <label>Test command <span class="hint">(optional: run again before the pull request)</span><input name="testCommand" value="${esc(p.testCommand ?? '')}" placeholder="npm test" autocomplete="off" /></label>
        <label>When <select name="schedule">${Object.entries(data.schedules).map(([k, label]) => `<option value="${k}" ${p.schedule === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
      </div>
      <label class="check"><input type="checkbox" name="fileIssues" ${p.fileIssues ? 'checked' : ''} /> File the bugs its tests show as GitHub issues <span class="hint">(after the second check; issues on a public repository are public)</span></label>
      <p class="hint">The new tests become a <b>draft</b> pull request once only test files changed, the whole suite passes with them and the AI judge (when it's on) finds them real. Nothing is merged. One hunt runs at a time, and it stops at the cost limit.</p>
      <div class="dialog-actions"><button type="button" class="ghost" data-bug="cancel-hunt">Cancel</button><button type="submit" class="primary">${h ? 'Save' : 'Write tests now'}</button></div>
    </form>`;
  }

  /** How a test writing run came out, in a line (and its pull request). */
  function testsOutcome(t) {
    if (!t) return '';
    const cov = t.coverage && (t.coverage.before !== null || t.coverage.after !== null) ? ` · coverage ${t.coverage.before ?? '?'}% → ${t.coverage.after ?? '?'}%` : '';
    const bugs = t.bugs ? ` · ${t.bugs} bug${t.bugs === 1 ? '' : 's'} shown` : '';
    return t.state === 'pr'
      ? `${t.prUrl ? `<a href="${esc(t.prUrl)}" target="_blank" rel="noopener">draft pull request ↗</a>` : 'draft pull request'}${t.added ? ` · ${esc(t.added)} test${t.added === 1 ? '' : 's'} in ${esc(t.files)} file${t.files === 1 ? '' : 's'}` : ` · ${esc(t.files)} test file${t.files === 1 ? '' : 's'}`}${esc(cov)}${esc(bugs)}`
      : `the tests didn't go out: ${esc(t.reason ?? '')}${esc(bugs)}`;
  }

  /** A flaky test hunt: where, which tests you know of, what it may cost, the command run again. */
  function flakyForm(h) {
    const p = h ?? { schedule: 'manual', maxUsd: 5, path: '', project: projects[0]?.shortcut ?? '', fileIssues: false, testCommand: '', named: '' };
    const seen = h?.flakes?.length ? `<p class="hint">Seen failing last time: ${h.flakes.map((f) => `${esc(f.where)}: ${esc(f.tests.join('; ') || f.what)}`).join(' · ')}</p>` : '';
    return `<form class="hunt-form alerts-body" data-hunt-form="${esc(h?.id ?? 'flaky')}">
      <h3>${h ? `Edit ${esc(h.name)}` : '🎯 Steady flaky tests'}</h3>
      <p class="hint">Tests that fail now and then and pass when run again. First the app looks at what was seen failing: the project's pull request checks that passed when run again, and its GitHub Actions runs that passed on a later attempt, with the tests their first attempt failed. An agent on a branch of its own makes each fail on purpose (many runs, several at once, a busy computer), finds why and fixes the test so it waits on the real thing. Longer timeouts, retries and skips don't count as fixes. A race in the code itself is reported here as a bug, not fixed.</p>
      ${seen}
      <div class="row three">
        <label>Project <select name="project" required>${projects.map((x) => `<option value="${esc(x.shortcut)}" ${x.shortcut === p.project ? 'selected' : ''}>${esc(x.name ?? x.shortcut)}</option>`).join('')}</select></label>
        <label>Folder <span class="hint">(empty: all of it)</span><input name="path" value="${esc(p.path)}" placeholder="test" autocomplete="off" /></label>
        <label>Cost limit ($) <input name="maxUsd" type="number" min="0.5" max="500" step="0.5" value="${esc(p.maxUsd)}" /></label>
      </div>
      <label>Tests you know are flaky <span class="hint">(optional, in your words)</span><input name="named" value="${esc(p.named ?? '')}" placeholder="the checkout timeout test; sometimes login in e2e" autocomplete="off" /></label>
      <div class="row three">
        <label>Test command <span class="hint">(optional: run ${data.flakyReruns ?? 3} times in a row before the pull request)</span><input name="testCommand" value="${esc(p.testCommand ?? '')}" placeholder="npm test" autocomplete="off" /></label>
        <label>When <select name="schedule">${Object.entries(data.schedules).map(([k, label]) => `<option value="${k}" ${p.schedule === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
      </div>
      <label class="check"><input type="checkbox" name="fileIssues" ${p.fileIssues ? 'checked' : ''} /> File the races in the code it finds as GitHub issues <span class="hint">(after the second check; issues on a public repository are public)</span></label>
      <label class="check"><input type="checkbox" name="track" ${p.track ? 'checked' : ''} /> Keep a GitHub issue for each test CI shows flaky</label>
      <p class="hint hunt-track-hint">By itself, hourly: opened with the runs it failed in, added to and reopened when it fails again, closed after <input name="quietDays" type="number" min="1" max="90" value="${esc(p.quietDays ?? 14)}" aria-label="Days without a failure before it is closed" /> days (and 10 runs) without a failure.</p>
      ${tracked(h)}
      <p class="hint">The fix becomes a <b>draft</b> pull request once only tests changed, its own runs failed before and pass after, the test command passes each time here and the AI judge (when it's on) finds the fix real. Nothing is merged. One hunt runs at a time, and it stops at the cost limit.</p>
      <div class="dialog-actions"><button type="button" class="ghost" data-bug="cancel-hunt">Cancel</button><button type="submit" class="primary">${h ? 'Save' : 'Steady them now'}</button></div>
    </form>`;
  }

  /** The flaky test issues a hunt keeps, open ones first. */
  function tracked(h) {
    const list = h?.tracked ?? [];
    if (!list.length) return '';
    return `<ul class="hint hunt-tracked">${list
      .slice(0, 20)
      .map((t) => `<li>${t.state === 'open' ? '🟡' : '✓'} <a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.test)} ↗</a> · seen ${esc(t.seen)}× · ${t.state === 'open' ? `last ${esc(ago(t.lastAt))}` : `closed${t.closedBy === 'you' ? ' by you' : ''} ${esc(ago(t.closedAt))}`}</li>`)
      .join('')}</ul>`;
  }

  /** How a flaky test run came out, in a line (and its pull request). */
  function flakyOutcome(t) {
    if (!t) return '';
    const n = t.steadied?.length ?? 0;
    const before = (t.steadied ?? []).reduce((a, x) => [a[0] + x.before.fails, a[1] + x.before.runs], [0, 0]);
    const after = (t.steadied ?? []).reduce((a, x) => [a[0] + x.after.fails, a[1] + x.after.runs], [0, 0]);
    const counts = n ? ` · failed ${before[0]} of ${before[1]} runs before, ${after[0]} of ${after[1]} after` : '';
    const bugs = t.bugs ? ` · ${t.bugs} race${t.bugs === 1 ? '' : 's'} in the code` : '';
    if (t.state === 'pr') return `${t.prUrl ? `<a href="${esc(t.prUrl)}" target="_blank" rel="noopener">draft pull request ↗</a>` : 'draft pull request'} · ${esc(n)} test${n === 1 ? '' : 's'} steadied${esc(counts)}${esc(bugs)}`;
    if (t.state === 'none') return `nothing to steady: ${esc(t.reason ?? '')}`;
    return `the fix didn't go out: ${esc(t.reason ?? '')}${esc(bugs)}`;
  }

  function huntForm(h) {
    if (editing === 'tests' || h?.mode === 'tests') return testsForm(h);
    if (editing === 'flaky' || h?.mode === 'flaky') return flakyForm(h);
    const p = h ?? { focus: 'changes', schedule: 'manual', maxUsd: 5, kinds: [], path: '', project: projects[0]?.shortcut ?? '', autoFix: false, fixAt: 'high', fileIssues: false, testCommand: '', team: false, lenses: null };
    const lenses = p.lenses?.length ? p.lenses : data.team.lenses;
    return `<form class="hunt-form alerts-body" data-hunt-form="${esc(h?.id ?? 'new')}">
      <h3>${h ? `Edit ${esc(h.name)}` : 'New hunt'}</h3>
      <div class="row three">
        <label>Project <select name="project" required>${projects.map((x) => `<option value="${esc(x.shortcut)}" ${x.shortcut === p.project ? 'selected' : ''}>${esc(x.name ?? x.shortcut)}</option>`).join('')}</select></label>
        <label>Folder <span class="hint">(empty: all of it)</span><input name="path" value="${esc(p.path)}" placeholder="pkg/providers" autocomplete="off" /></label>
        <label>Name <span class="hint">(optional)</span><input name="name" value="${esc(h?.name ?? '')}" autocomplete="off" /></label>
      </div>
      <fieldset><legend>Look at</legend>${Object.entries(data.focus).map(([k, label]) => `<label class="check"><input type="radio" name="focus" value="${k}" ${p.focus === k ? 'checked' : ''} /> ${esc(label)}</label>`).join('')}</fieldset>
      <fieldset><legend>For <span class="hint">(none ticked: any kind of bug)</span></legend><div class="hunt-kinds">${Object.entries(data.kinds).map(([k, label]) => `<label class="check"><input type="checkbox" name="kind" value="${k}" ${p.kinds.includes(k) ? 'checked' : ''} /> ${esc(label)}</label>`).join('')}</div></fieldset>
      <div class="row three">
        <label>When <select name="schedule">${Object.entries(data.schedules).map(([k, label]) => `<option value="${k}" ${p.schedule === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
        <label>Cost limit per run ($) <input name="maxUsd" type="number" min="0.5" max="500" step="0.5" value="${esc(p.maxUsd)}" /></label>
      </div>
      <p class="hint">The hunter reads the code and runs the tests on its own copy; it never commits or pushes. One hunt runs at a time, and it stops at the cost limit.</p>
      <fieldset><legend>Team</legend>
        <label class="check"><input type="checkbox" name="team" ${p.team ? 'checked' : ''} /> Hunt as a team: a hunter for each lens below, at once</label>
        <div class="hunt-kinds">${Object.entries(data.lenses).map(([k, label]) => `<label class="check"><input type="checkbox" name="lens" value="${k}" ${lenses.includes(k) ? 'checked' : ''} /> ${esc(label)}</label>`).join('')}</div>
        <p class="hint">${data.team.min} to ${data.team.max} lenses. Each hunter goes deep on its lens, on an equal share of the cost limit. When all are done, a bug two of them found is one finding, marked with how many found it and listed first; the second check then looks at each finding once.</p>
      </fieldset>
      <fieldset><legend>Fix automatically</legend>
        <label class="check"><input type="checkbox" name="autoFix" ${p.autoFix ? 'checked' : ''} /> Fix the bugs it finds, from
          <select name="fixAt" class="small">${Object.entries(SEV).map(([k, label]) => `<option value="${k}" ${(p.fixAt ?? 'high') === k ? 'selected' : ''}>${esc(label)}${k === 'critical' ? ' only' : ' and up'}</option>`).join('')}</select>,
          as draft pull requests</label>
        <label>Test command <span class="hint">(optional: run on each fix before its pull request, like npm test)</span><input name="testCommand" value="${esc(p.testCommand ?? '')}" placeholder="npm test" autocomplete="off" /></label>
        <label class="check"><input type="checkbox" name="fileIssues" ${p.fileIssues ? 'checked' : ''} /> When a fix doesn't hold up, file the bug as a GitHub issue <span class="hint">(issues on a public repository are public)</span></label>
        <p class="hint">Each fix is made by its own agent on its own branch: its test must fail before and pass after, the whole suite must pass, and the AI judge (when it's on) reviews the change. Only then is a <b>draft</b> pull request opened; nothing is merged. At most 3 a run, within the cost limit above.</p>
      </fieldset>
      <div class="dialog-actions"><button type="button" class="ghost" data-bug="cancel-hunt">Cancel</button><button type="submit" class="primary">${h ? 'Save' : 'Add hunt'}</button></div>
    </form>`;
  }

  function huntsHtml() {
    if (editing) return huntForm(['new', 'tests', 'flaky'].includes(editing) ? null : data.hunts.find((h) => h.id === editing));
    const rows = data.hunts
      .map((h) => {
        const tests = h.mode === 'tests';
        const flaky = h.mode === 'flaky';
        const last = h.last
          ? `${h.last.status === 'running' ? (tests ? 'writing tests now' : flaky ? 'steadying tests now' : 'running now') : h.last.status === 'checking' ? 'checking what the team found' : tests ? testsOutcome(h.last.tests) || esc(`${h.last.kept ?? 0} bugs kept`) : flaky ? flakyOutcome(h.last.tests) || esc(`${h.last.kept ?? 0} bugs kept`) : esc(`${h.last.kept ?? 0} kept of ${h.last.found ?? 0} new`)} · ${esc(ago(h.last.at))}`
          : 'not run yet';
        const team = h.team ? ` · a team of ${(h.lenses ?? data.team.lenses).length} (${(h.lenses ?? data.team.lenses).map(lensName).join(', ')})` : '';
        return `<tr data-hunt="${esc(h.id)}">
          <td><div class="today-title">${tests ? '🧪 ' : flaky ? '🎯 ' : ''}${esc(h.name)}</div><div class="hint">${tests ? 'writes tests · ' : ''}${flaky ? `steadies flaky tests${h.flakes?.length ? ` (${h.flakes.length} seen failing)` : ''}` : esc(h.focus === 'changes' ? 'recent changes' : `whole module${h.coveredCount ? ` (${h.coveredCount} parts covered)` : ''}`)}${h.kinds.length ? ` · ${esc(h.kinds.join(', '))}` : ''}${esc(team)} · ${esc(h.schedule === 'nightly' ? 'nightly' : 'by hand')} · up to $${esc(h.maxUsd)}${h.autoFix ? ` · fixes ${esc(h.fixAt === 'critical' ? 'critical ones' : `${h.fixAt} and up`)} as draft PRs` : ''}${tests && h.fileIssues ? ' · files the bugs its tests show' : ''}${flaky && h.fileIssues ? ' · files the races it finds' : ''}${flaky && h.track ? ` · keeps an issue for each flaky test${h.tracked?.length ? ` (${h.tracked.filter((t) => t.state === 'open').length} open)` : ''}` : ''}</div></td>
          <td class="hint">${last}${h.open ? ` · ${h.open} open` : ''}</td>
          <td class="nowrap today-acts"><button class="small primary" data-bug="run" ${data.running ? 'disabled title="A hunt is running; one at a time"' : 'title="Start a run now"'}>${tests ? 'Write tests now' : flaky ? 'Steady now' : 'Hunt now'}</button> <button class="small" data-bug="edit">Edit</button> <button class="small ${sure === h.id ? 'danger' : ''}" data-bug="delete">${sure === h.id ? 'Delete it?' : 'Delete'}</button></td>
        </tr>`;
      })
      .join('');
    return `${rows ? `<div class="issues-scroll"><table class="issues today-table"><tbody>${rows}</tbody></table></div>` : '<p class="hint issues-empty">No hunts yet. A hunt looks for bugs in a project, or one folder of it, in the background: in what changed since its last run, or the whole module a part at a time. Each bug comes with evidence, and a second check keeps only those that hold up.</p>'}
      <p><button class="small primary" data-bug="new-hunt" ${projects.length ? '' : 'disabled title="Add a project first"'}>+ New hunt</button> <button class="small" data-bug="write-tests" ${projects.length ? '' : 'disabled title="Add a project first"'}>🧪 Write tests</button> <button class="small" data-bug="flaky-tests" ${projects.length ? '' : 'disabled title="Add a project first"'}>🎯 Flaky tests</button></p>`;
  }

  const runningMode = () => data?.hunts.find((h) => h.id === data.running?.huntId)?.mode ?? 'bugs';

  function draw() {
    if (!dialog.open) return;
    if (!data) {
      body.innerHTML = '<p class="hint">Loading…</p>';
      return;
    }
    const rows = data.findings.filter((f) => f.status === filter);
    const empty = {
      open: data.hunts.length ? 'No open bugs. Hunts add what they find here, worst first.' : 'No bugs yet: set up a hunt under Hunts.',
      dropped: "Findings the second check didn't confirm. They aren't reported again.",
      pr: 'No draft pull requests. A hunt with Fix automatically on opens one for each bug it fixes and the checks accept.',
    };
    body.innerHTML = `
      <div class="issues-head">
        <h2>Bugs</h2>
        <div class="chips" role="tablist">${FILTERS.map(([k, label]) => `<button class="chip ${k === filter ? 'active' : ''}" role="tab" aria-selected="${k === filter}" data-bugs-filter="${k}">${label} <span class="count">${count(k)}</span></button>`).join('')}</div>
        <span class="spacer"></span>
        <button class="small" data-bug="write-tests" title="Write tests for what a project's tests leave out, as a draft pull request; the bugs they show come here">🧪 Write tests</button>
        <button class="small" data-bug="flaky-tests" title="Steady the tests that fail now and then, as a draft pull request; a race in the code comes here">🎯 Flaky tests</button>
        <button class="small" data-bug="refresh" title="Look again (r)">↻</button>
        ${expandButton(dialog)}
        <button class="small head-close" data-bug="close" title="Close (Esc)">Close</button>
      </div>
      ${data.running?.team
        ? `<div class="hunt-running"><p>${data.running.checking ? 'The team is done: putting its findings together and checking each.' : `A team of ${data.running.team.length} is hunting. Its findings come in when all are done.`}</p><ul class="hunt-team">${data.running.team
            .map((m) => `<li><button class="link" data-bug-agent="${esc(m.id)}">${esc(lensName(m.lens))}</button> <span class="hint">${m.status === 'done' ? `done · ${m.found ?? 0} found` : 'hunting'}</span></li>`)
            .join('')}</ul></div>`
        : data.running
          ? `<p class="hunt-running">${{ tests: 'Writing tests now', flaky: 'Steadying flaky tests now' }[runningMode()] ?? 'Hunting now'}: <button class="link" data-bug-agent="${esc(data.running.id)}">${esc(data.running.name)}</button>. ${{ tests: "Its tests go out as a draft pull request, and the bugs they show come here, when it's done.", flaky: "Its fix goes out as a draft pull request, and a race in the code comes here, when it's done." }[runningMode()] ?? "Its findings come in when it's done."}</p>`
          : ''}
      ${filter === 'hunts'
        ? huntsHtml()
        : rows.length
          ? `<div class="issues-scroll"><table class="issues today-table"><tbody>${rows.map(findingRow).join('')}</tbody></table></div>`
          : `<p class="hint issues-empty">${esc(empty[filter] ?? 'None here.')}</p>`}
      ${filter === 'hunts' ? '' : '<p class="hint">Keys: j/k move (or click a row), Enter shows the evidence, a fix, i file it, x not a bug, s snooze until tomorrow, d done (a draft PR looked at), o bring back, r look again, [ ] filters, f bigger.</p>'}`;
    keys.redraw();
  }
  const render = holdWhilePicking(body, draw);
  expandable(dialog, draw);

  const finding = (id) => data?.findings.find((f) => f.id === id) ?? null;

  /** Set findings to a decision; Undo puts each back. */
  async function decide(ids, status, until = null, { undoing = false } = {}) {
    const before = ids.map((id) => [id, finding(id)?.status, finding(id)?.snoozeUntil]);
    try {
      await api('POST', '/findings/set', { ids, status, until });
      const label = { open: 'Back on the list', notbug: 'Not a bug: it won\'t be reported again', snoozed: 'Snoozed', filed: 'Marked filed', done: 'Done' }[status];
      const undo = undoing ? null : { label: 'Undo', run: async () => {
        for (const [id, st, u] of before) if (st && st !== 'fixing') await decide([id], st, st === 'snoozed' ? u : null, { undoing: true });
      } };
      toast?.(label, undo ? 6000 : 2500, undo);
    } catch (e) {
      toast?.(e.message, 6000);
    }
    load();
  }

  async function act(id, what, extra) {
    const f = finding(id);
    if (!f) return;
    if (what === 'fix') {
      try {
        const r = await api('POST', `/findings/${id}/fix`, {});
        toast?.(r.existing ? `${r.agent.name} is on it already` : `Agent ${r.agent.name} started on it`, 4000, { label: 'Open', run: () => (dialog.close(), openAgent(r.agent.id)) });
      } catch (e) {
        toast?.(e.message, 6000);
      }
      return load();
    }
    if (what === 'file') {
      try {
        const r = await api('GET', `/findings/${id}/issue`);
        if (r.url) window.open(r.url, '_blank', 'noopener');
        else await navigator.clipboard?.writeText(`# ${r.title}\n\n${r.markdown}`).catch(() => {});
        return decide([id], 'filed', null).then(() => toast?.(r.url ? 'GitHub opened with the issue filled in: submit it there' : 'Copied as Markdown, to paste into your tracker', 5000));
      } catch (e) {
        return toast?.(e.message, 6000);
      }
    }
    if (what === 'notbug') return decide([id], 'notbug');
    if (what === 'done') return decide([id], 'done');
    if (what === 'snooze') return decide([id], 'snoozed', later(extra || 'day'));
    if (what === 'back') return decide([id], 'open');
    if (what === 'open-fix' && f.fixAgentId) return dialog.close(), openAgent(f.fixAgentId);
    if (what === 'enter') {
      opened = opened === id ? null : id;
      return render();
    }
  }

  const keys = rowKeys(dialog, {
    rows: () => [...body.querySelectorAll('tbody tr[data-row-id]')],
    filters: () => [...body.querySelectorAll('[data-bugs-filter]')],
    keys: {
      Enter: (r) => act(r.dataset.rowId, 'enter'),
      a: (r) => act(r.dataset.rowId, 'fix'),
      i: (r) => act(r.dataset.rowId, 'file'),
      x: (r) => act(r.dataset.rowId, 'notbug'),
      s: (r) => act(r.dataset.rowId, 'snooze', 'day'),
      o: (r) => act(r.dataset.rowId, 'back'),
      d: (r) => act(r.dataset.rowId, 'done'),
      r: Object.assign(() => load(), { needsRow: false }),
    },
  });

  async function hunt(id, what) {
    try {
      if (what === 'run') {
        const r = await api('POST', `/hunts/${id}/run`, {});
        const mode = data?.hunts.find((h) => h.id === id)?.mode;
        toast?.(r.agents?.length > 1 ? `A team of ${r.agents.length} is hunting. Their findings come in when all are done.` : mode === 'tests' ? `${r.agent.name} is writing tests.` : mode === 'flaky' ? `${r.agent.name} is steadying flaky tests.` : `${r.agent.name} is hunting. Its findings come in when it's done.`, 5000);
      } else if (what === 'edit') {
        editing = id;
        sure = null;
        return render();
      } else if (what === 'delete') {
        if (sure !== id) {
          sure = id;
          return render();
        }
        sure = null;
        await api('DELETE', `/hunts/${id}`);
        toast?.('Hunt deleted; its findings stay', 3000);
      }
    } catch (e) {
      toast?.(e.message, 6000);
    }
    load();
  }

  body.addEventListener('change', (e) => {
    const s = e.target.closest('[data-bug-snooze]');
    if (s && s.value) act(e.target.closest('tr[data-row-id]')?.dataset.rowId, 'snooze', s.value);
  });

  body.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-hunt-form]');
    if (!form) return;
    e.preventDefault();
    document.activeElement?.blur?.();
    const fd = new FormData(form);
    const id = form.dataset.huntForm;
    if (id === 'flaky' || data?.hunts.find((h) => h.id === id)?.mode === 'flaky') {
      const t = { project: fd.get('project'), path: fd.get('path'), named: fd.get('named'), schedule: fd.get('schedule'), maxUsd: Number(fd.get('maxUsd')), testCommand: fd.get('testCommand'), fileIssues: fd.get('fileIssues') === 'on', track: fd.get('track') === 'on', quietDays: Number(fd.get('quietDays') || 14) };
      try {
        if (id === 'flaky') {
          const r = await api('POST', '/hunts/flaky', t);
          const seen = r.hunt.flakes?.length ?? 0;
          toast?.(`${r.agent.name} is steadying flaky tests (${seen ? `${seen} seen failing in CI` : 'none seen failing in CI'}). The fix comes as a draft pull request.`, 6000, { label: 'Open', run: () => (dialog.close(), openAgent(r.agent.id)) });
        } else {
          const was = data.hunts.find((h) => h.id === id)?.track;
          const saved = await api('PUT', `/hunts/${id}`, t);
          // Just turned on: CI is looked at now, not within the hour.
          const r = t.track && !was ? await api('POST', '/hunts/flaky/track', { project: saved.project, path: saved.path, track: true }).catch((err) => (toast?.(err.message, 6000), null)) : null;
          toast?.(r ? `Saved. ${r.done.length ? `${r.done.length} flaky test issue${r.done.length === 1 ? '' : 's'} opened or updated` : 'Nothing new in CI'}.` : 'Saved', 4000);
        }
        editing = null;
      } catch (err) {
        return toast?.(err.message, 6000);
      }
      return load();
    }
    if (id === 'tests' || data?.hunts.find((h) => h.id === id)?.mode === 'tests') {
      const t = { project: fd.get('project'), path: fd.get('path'), focus: fd.get('focus'), schedule: fd.get('schedule'), maxUsd: Number(fd.get('maxUsd')), testCommand: fd.get('testCommand'), fileIssues: fd.get('fileIssues') === 'on' };
      try {
        if (id === 'tests') {
          const r = await api('POST', '/hunts/tests', t);
          toast?.(`${r.agent.name} is writing tests. They come as a draft pull request, and the bugs they show come here.`, 6000, { label: 'Open', run: () => (dialog.close(), openAgent(r.agent.id)) });
        } else {
          await api('PUT', `/hunts/${id}`, t);
          toast?.('Saved', 3000);
        }
        editing = null;
      } catch (err) {
        return toast?.(err.message, 6000);
      }
      return load();
    }
    const input = { project: fd.get('project'), path: fd.get('path'), name: fd.get('name'), focus: fd.get('focus'), kinds: fd.getAll('kind'), schedule: fd.get('schedule'), maxUsd: Number(fd.get('maxUsd')), autoFix: fd.get('autoFix') === 'on', fixAt: fd.get('fixAt'), fileIssues: fd.get('fileIssues') === 'on', testCommand: fd.get('testCommand'), team: fd.get('team') === 'on', lenses: fd.getAll('lens') };
    try {
      await api(id === 'new' ? 'POST' : 'PUT', id === 'new' ? '/hunts' : `/hunts/${id}`, input);
      editing = null;
      toast?.(id === 'new' ? 'Hunt added: press Hunt now to start it' : 'Saved', 3000);
    } catch (err) {
      return toast?.(err.message, 6000);
    }
    load();
  });

  body.addEventListener('click', (e) => {
    const ag = e.target.closest('[data-bug-agent]');
    if (ag) return dialog.close(), openAgent(ag.dataset.bugAgent);
    const f = e.target.closest('[data-bugs-filter]');
    if (f) {
      filter = f.dataset.bugsFilter;
      editing = null;
      try {
        localStorage.setItem(SAVED, filter);
      } catch {}
      return render();
    }
    const b = e.target.closest('[data-bug]')?.dataset.bug;
    if (!b) {
      // A click on a finding's title shows its evidence.
      const row = e.target.closest('tr[data-row-id]');
      if (row && e.target.closest('.today-title')) act(row.dataset.rowId, 'enter');
      return;
    }
    if (b === 'close') return dialog.close();
    if (b === 'refresh') return load();
    if (b === 'new-hunt') return (editing = 'new'), render();
    if (b === 'write-tests') return (filter = 'hunts'), (editing = 'tests'), render();
    if (b === 'flaky-tests') return (filter = 'hunts'), (editing = 'flaky'), render();
    if (b === 'cancel-hunt') return (editing = null), render();
    const huntRow = e.target.closest('tr[data-hunt]');
    if (huntRow) return hunt(huntRow.dataset.hunt, b);
    act(e.target.closest('tr[data-row-id]')?.dataset.rowId, b);
  });

  async function open({ show } = {}) {
    if (dialog.open && !show) return dialog.close();
    if (show) filter = show;
    if (!dialog.open) dialog.showModal();
    render();
    projects = await api('GET', '/projects').catch(() => []);
    load();
  }

  let again = null;
  function changed() {
    clearTimeout(again);
    again = setTimeout(load, dialog.open ? 1500 : 20_000);
  }

  load();
  return { open, changed, load, decide, fix: (id) => act(id, 'fix') };
}
