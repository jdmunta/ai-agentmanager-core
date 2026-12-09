// Performance review (Work record → Performance review): a draft of your review for a year, a half or a quarter,
// in a review form's sections. Your inputs (company values, rating scale, commit emails, folders,
// GitHub) are kept on this computer; facts from another computer come in as a file you add.
// Nothing is sent from here.

// Shown until you save your own, as text to edit rather than a placeholder.
const EXAMPLE_VALUES = 'Customer obsession: we start from the customer and work backwards\nOwnership: we act on behalf of the whole company\nRaise the bar';
const EXAMPLE_SCALE = 'Exceeds expectations\nMeets expectations\nPartially meets expectations\nDoes not meet expectations';

export function initSelfReview({ api, esc, toast, $, md }) {
  const dlg = $('#selfreview-dialog');
  const form = $('#sr-form');
  let view = null;
  let report = null;
  let period = null;
  let poll = null;
  let gapsOpen = false;

  const loadedOnce = () => Boolean(view);
  function showInputs() {
    const s = view.settings;
    form.values.value = s.values || EXAMPLE_VALUES;
    form.scale.value = s.scale || EXAMPLE_SCALE;
    form.nextLevel.value = s.nextLevel ?? '';
    form.beyond.value = s.beyond ?? '';
    form.areas.value = s.areas ?? view.defaultAreas;
    form.skills.value = (s.skills ?? []).join('\n');
    form.emails.value = s.emails.join(', ');
    form.githubUsers.value = s.githubUsers.join(', ');
    form.folders.value = s.folders.join('\n');
    form.github.checked = s.github;
    const values = s.values.split('\n').filter((l) => l.trim()).length;
    const levels = s.scale.split('\n').filter((l) => l.trim()).length;
    $('#sr-inputs-state').textContent = `${values ? `${values} value${values === 1 ? '' : 's'}` : 'example values, not saved'} · ${levels ? `${levels} rating levels` : 'example rating scale, not saved'} · ${s.emails.length ? s.emails.join(', ') : 'no commit email'}`;
    $('#sr-others-list').innerHTML = view.others.length
      ? view.others.map((o) => `<li>${esc(o.machine)}: ${esc(o.period ?? '')}, ${o.repos} repositor${o.repos === 1 ? 'y' : 'ies'} <button type="button" class="small ghost" data-sr-remove="${esc(o.machine)}">Remove</button></li>`).join('')
      : '<li class="hint">None added.</li>';
    // Open until there is something to go on.
    if (!values || !levels) $('#sr-inputs').open = true;
  }

  function render() {
    const sel = $('#sr-period');
    sel.innerHTML = view.periods.map((p) => `<option value="${esc(p.key)}" ${p.key === period ? 'selected' : ''}>${esc(p.label)}${p.current ? ' (so far)' : ''}</option>`).join('');
    if (!report) {
      $('#sr-gaps').hidden = true;
      $('#sr-body').innerHTML = '<p class="hint">Reading your commits, pull requests and the record, on this computer and on GitHub. The first time can take a minute or two; then it is kept for five minutes.</p>';
      $('#sr-note').textContent = '';
      return;
    }
    $('#sr-body').innerHTML = `<div class="md weekly-md">${md(report.markdown)}</div>`;
    renderGaps();
    const t = report.totals;
    const gh = report.github.find((g) => g.error)?.error;
    const as = report.github.flatMap((g) => Object.entries(g.users ?? {}).filter(([, u]) => u.length).map(([host, u]) => `${u.join(', ')}${host === 'github.com' ? '' : ` on ${host}`}`));
    $('#sr-note').textContent = [
      report.writing ? `Writing a first draft${view.engine ? ` with ${view.engine}` : ''}: a few minutes. You can close this; it keeps going.` : '',
      report.error && !report.writing ? `The last draft did not work: ${report.error}.` : '',
      `${t.commits} commit${t.commits === 1 ? '' : 's'} in ${t.repos.length} repositor${t.repos.length === 1 ? 'y' : 'ies'}, with ${report.emails.join(', ') || 'no commit email'}. This computer looked in ${report.looked}${view.others.length ? `; facts added from ${view.others.map((o) => o.machine).join(', ')}` : ''}.`,
      as.length ? `GitHub as ${as.join('; ')}.` : '',
      gh ? `GitHub: ${gh}.` : '',
      report.drafted ? `Drafted ${new Date(report.drafted.at).toLocaleString()}${report.drafted.stale ? '. The record has changed since: write it again to include what is new' : ''}; check each [n] against its reference.` : 'The record only, sorted into the sections. Write a first draft to have it worded.',
      report.saved ? `Saved as ${report.file}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const draft = dlg.querySelector('[data-sr="draft"]');
    draft.disabled = report.writing;
    draft.textContent = report.writing ? 'Writing…' : report.drafted ? 'Write it again' : 'Write a first draft';
    dlg.querySelector('[data-sr="forget"]').hidden = !report.drafted || report.writing;
  }

  // A month from today, as the date box wants it.
  const inAMonth = () => {
    const d = new Date(Date.now() + 30 * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const today = () => new Date().toLocaleDateString('en-CA');

  /** What stands between the record and the next level, each with Remind me; then the reminders you set. */
  function renderGaps() {
    const box = $('#sr-gaps');
    const gaps = report.gaps ?? [];
    const open = (report.reminders ?? []).filter((r) => !r.done);
    const done = (report.reminders ?? []).filter((r) => r.done);
    const reminded = new Set(open.map((r) => r.action));
    const steps = (list) => (list?.length ? `<ol class="sr-steps">${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '');
    const row = (g, i) => `<li><b>${esc(g.gap)}.</b> ${esc(g.action)}.${steps(g.steps)}${
      reminded.has(g.action)
        ? ' <span class="hint">reminder set</span>'
        : ` <span class="sr-remind"><input type="date" data-sr-due="${i}" value="${inAMonth()}" min="${today()}" aria-label="Remind me on" /><button type="button" class="small" data-sr-remind="${i}">Remind me</button></span>`
    }</li>`;
    const mine = gaps.map((g, i) => [g, i]).filter(([g]) => !g.kind);
    const beyond = gaps.map((g, i) => [g, i]).filter(([g]) => g.kind);
    box.hidden = false;
    box.innerHTML = `<details ${gapsOpen ? 'open' : ''}><summary><b>To reach ${esc(report.target)}</b> <span class="hint">${gaps.length} gap${gaps.length === 1 ? '' : 's'}${open.length ? ` · ${open.length} reminder${open.length === 1 ? '' : 's'}` : ''}</span></summary>
      ${gaps.length ? '' : '<p class="hint">Nothing in the record falls short of it.</p>'}
      ${mine.length ? `<p class="goal-h">From the record</p><ul>${mine.map(([g, i]) => row(g, i)).join('')}</ul>` : ''}
      ${beyond.length ? `<p class="goal-h">Beyond your own work</p><p class="hint">The app can't see these: add what you did under Beyond the record in Your inputs.</p><ul>${beyond.map(([g, i]) => row(g, i)).join('')}</ul>` : ''}
      <p class="goal-h">Reminders</p>
      ${open.length ? `<ul>${open.map((r) => `<li><b>${esc(r.due)}</b> ${esc(r.action)}${r.gap ? ` <span class="hint">(${esc(r.gap)})</span>` : ''} <button type="button" class="link" data-sr-done="${esc(r.id)}">Done</button> <button type="button" class="link" data-sr-unremind="${esc(r.id)}">Remove</button>${steps(r.steps)}</li>`).join('')}</ul>` : '<p class="hint">None yet. Today shows each one from three days before its date.</p>'}
      ${done.length ? `<p class="hint">Done: ${done.map((r) => esc(r.action)).join('; ')}</p>` : ''}
      <form class="sr-remind sr-own" data-sr-own><input name="text" placeholder="Something else toward the next level" autocomplete="off" /><input type="date" name="due" value="${inAMonth()}" min="${today()}" aria-label="On" /><button class="small">Remind me</button></form>
    </details>`;
    box.querySelector('details').ontoggle = (e) => (gapsOpen = e.target.open);
  }

  async function reminders(method, url, body, msg) {
    try {
      const r = await api(method, url, body);
      report = { ...report, reminders: r.reminders };
      // The review's own Reminders section changes too.
      report = await api('GET', `/self-review/report?period=${encodeURIComponent(period)}`).catch(() => report);
      render();
      if (msg) toast(msg);
    } catch (err) {
      toast(`Error: ${err.message}`, 6000);
    }
  }

  async function load() {
    clearTimeout(poll);
    report = null;
    render();
    try {
      report = await api('GET', `/self-review/report?period=${encodeURIComponent(period)}`);
    } catch (err) {
      $('#sr-body').innerHTML = `<p class="error">${esc(err.message)}</p>`;
      return;
    }
    render();
    if (report.writing) watch();
  }

  // While a draft is written: look again every few seconds, without blanking the page.
  function watch() {
    clearTimeout(poll);
    poll = setTimeout(async () => {
      if (!dlg.open) return;
      try {
        report = await api('GET', `/self-review/report?period=${encodeURIComponent(period)}`);
        render();
        if (report.writing) return watch();
        toast(report.error ? `The draft did not work: ${report.error}` : 'Your review is drafted', report.error ? 8000 : 4000);
      } catch {
        watch();
      }
    }, 5000);
  }

  $('#selfreview-open').onclick = async () => {
    dlg.showModal();
    try {
      view = await api('GET', '/self-review');
    } catch (err) {
      $('#sr-body').innerHTML = `<p class="error">${esc(err.message)}</p>`;
      return;
    }
    period ??= view.defaultPeriod;
    showInputs();
    load();
  };
  dlg.addEventListener('close', () => clearTimeout(poll));
  $('#sr-period').onchange = (e) => {
    period = e.target.value;
    load();
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#sr-form-error').hidden = true;
    try {
      view = await api('PUT', '/self-review/settings', { values: form.values.value, scale: form.scale.value, nextLevel: form.nextLevel.value, beyond: form.beyond.value, areas: form.areas.value, skills: form.skills.value || 'none', emails: form.emails.value, githubUsers: form.githubUsers.value, folders: form.folders.value, github: form.github.checked });
      showInputs();
      $('#sr-inputs').open = false;
      toast('Saved your inputs');
      load();
    } catch (err) {
      $('#sr-form-error').textContent = err.message;
      $('#sr-form-error').hidden = false;
    }
  });

  dlg.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-sr-own]');
    if (!f) return;
    e.preventDefault();
    if (f.elements.text.value.trim()) reminders('POST', '/self-review/reminders', { action: f.elements.text.value, due: f.elements.due.value }, `Reminder set for ${f.due.value}`);
  });

  $('#sr-add').onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const facts = JSON.parse(await file.text());
      view = await api('POST', '/self-review/others', facts);
      showInputs();
      toast(`Added the facts from ${facts.machine}`);
      load();
    } catch (err) {
      toast(`Not added: ${err.message}`, 8000);
    }
  };

  const saveFile = (name, text, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  dlg.addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-sr-remove]');
    if (rm) {
      try {
        view = await api('DELETE', `/self-review/others/${encodeURIComponent(rm.dataset.srRemove)}`);
        showInputs();
        load();
      } catch (err) {
        toast(`Error: ${err.message}`, 6000);
      }
      return;
    }
    const remind = e.target.closest('[data-sr-remind]');
    if (remind) {
      const g = report?.gaps?.[Number(remind.dataset.srRemind)];
      const due = dlg.querySelector(`[data-sr-due="${remind.dataset.srRemind}"]`)?.value;
      if (g) reminders('POST', '/self-review/reminders', { gap: g.gap, action: g.action, steps: g.steps, due }, `Reminder set for ${due}: Today shows it from three days before`);
      return;
    }
    const done = e.target.closest('[data-sr-done]');
    if (done) return reminders('POST', `/self-review/reminders/${done.dataset.srDone}`, { done: true }, 'Done');
    const unremind = e.target.closest('[data-sr-unremind]');
    if (unremind) return reminders('DELETE', `/self-review/reminders/${unremind.dataset.srUnremind}`, undefined, 'Reminder removed');
    const act = e.target.closest('[data-sr]')?.dataset.sr;
    if (!act) return;
    if (act === 'close') return dlg.close();
    if (!loadedOnce()) return;
    try {
      if (act === 'export') {
        const b = e.target.closest('button');
        b.disabled = true;
        b.textContent = 'Reading…';
        try {
          const facts = await api('GET', `/self-review/facts?period=${encodeURIComponent(period)}`);
          saveFile(`self-review-facts-${facts.machine}-${facts.period.key}.json`, JSON.stringify(facts), 'application/json');
          toast(`Exported ${facts.repos.length} repositories' commits for ${facts.period.label}. Add the file on your other computer.`, 7000);
        } finally {
          b.disabled = false;
          b.textContent = "Export this computer's facts";
        }
        return;
      }
      if (!report) return;
      if (act === 'draft') {
        report = await api('POST', '/self-review/draft', { period });
        render();
        watch();
      } else if (act === 'forget') {
        report = await api('DELETE', `/self-review/draft?period=${encodeURIComponent(period)}`);
        render();
      } else if (act === 'copy') {
        await navigator.clipboard.writeText(report.markdown);
        toast(`Copied the review for ${report.period.label}`);
      } else if (act === 'save') {
        report = await api('POST', '/self-review/save', { period });
        toast(`Saved as ${report.file}`, 6000);
        render();
      } else if (act === 'download') {
        saveFile(report.file.split('/').pop(), report.markdown, 'text/markdown');
      }
    } catch (err) {
      toast(`Error: ${err.message}`, 6000);
    }
  });
  return {
    isOpen: () => dlg.open,
    /** Open it on the gaps and reminders (from Today). */
    openGaps() {
      gapsOpen = true;
      $('#selfreview-open').click();
    },
  };
}
