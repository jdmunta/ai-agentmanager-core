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

  const loadedOnce = () => Boolean(view);
  function showInputs() {
    const s = view.settings;
    form.values.value = s.values || EXAMPLE_VALUES;
    form.scale.value = s.scale || EXAMPLE_SCALE;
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
      $('#sr-body').innerHTML = '<p class="hint">Reading your commits, pull requests and the record, on this computer and on GitHub. The first time can take a minute or two; then it is kept for five minutes.</p>';
      $('#sr-note').textContent = '';
      return;
    }
    $('#sr-body').innerHTML = `<div class="md weekly-md">${md(report.markdown)}</div>`;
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
      view = await api('PUT', '/self-review/settings', { values: form.values.value, scale: form.scale.value, areas: form.areas.value, skills: form.skills.value || 'none', emails: form.emails.value, githubUsers: form.githubUsers.value, folders: form.folders.value, github: form.github.checked });
      showInputs();
      $('#sr-inputs').open = false;
      toast('Saved your inputs');
      load();
    } catch (err) {
      $('#sr-form-error').textContent = err.message;
      $('#sr-form-error').hidden = false;
    }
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
  return { isOpen: () => dlg.open };
}
