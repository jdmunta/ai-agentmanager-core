// The menu at the right of the top bar: who this runs as (Claude account, git identity, computer)
// and the settings and preferences: Settings…, Clean up, Alerts, Remote access, About.

import { TERM_FONT, termFont, setTermFont } from '/termfont.js';

export function initMenu({ api, esc, toast, $ }) {
  const btn = $('#menu-btn');
  const menu = $('#menu');
  const remote = () => document.body.classList.contains('remote');

  const open = (on) => {
    menu.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
  };
  btn.onclick = (e) => {
    e.stopPropagation();
    open(menu.hidden);
  };
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target)) open(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) open(false);
  });
  // Any item closes the menu; its own handler does the rest.
  menu.addEventListener('click', (e) => {
    // The theme buttons keep it open, to compare.
    if (e.target.closest('button') && !e.target.closest('[data-theme-set], [data-colors-set], [data-agentpage-set], [data-term-font]')) open(false);
  });
  $('#menu-about').onclick = () => $('#about-btn').click();

  async function loadMe() {
    try {
      const me = await api('GET', '/me');
      const initials = me.display
        .split(/[\s@._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join('');
      $('#me-avatar').textContent = initials || '·';
      $('#me-name').textContent = me.display;
      $('#me-display').textContent = me.display;
      $('#me-email').textContent = me.email ?? '';
      $('#me-email').hidden = !me.email;
      const where = [me.claude ? `Claude account${me.claude.organization && !me.claude.organization.includes(me.claude.email) ? ` · ${me.claude.organization}` : ''}` : null, me.user && me.host ? `${me.user} on ${me.host}` : null, me.remote ? 'signed in from this device' : null].filter(Boolean);
      $('#me-where').innerHTML = where.map(esc).join('<br>');
      btn.title = `${me.display}${me.email ? ` (${me.email})` : ''}: settings and preferences`;
    } catch {
      // An older daemon has no /me: the menu still works.
      $('#me-display').textContent = 'Settings';
    }
  }

  // ------------------------------------------------------------ Settings dialog
  const dialog = $('#settings-dialog');
  const form = $('#settings-form');
  let service = null; // the login service as the dialog opened
  let jira = null; // the Jira settings as the dialog opened
  let containers = null; // Docker and the agent image as the dialog opened
  let features = null; // what you use, and who you are, as the dialog opened
  let rounds = null; // review rounds as the dialog opened
  let judge = null; // the AI judge as the dialog opened
  let ground = null; // your ground rules as the dialog opened
  let autonomy = null; // the autonomy settings as the dialog opened
  let sandbox = null; // the sandbox for checks as the dialog opened
  const modelList = (a) => (a?.models ?? []).map((m) => (typeof m === 'string' ? m : m.model)).join(', ');
  const FEATURE_KEYS = ['jira', 'slack', 'gemini'];
  function showContainers() {
    const c = containers;
    $('#settings-containers').hidden = !c;
    if (!c) return;
    $('#settings-containers-state').textContent = !c.available
      ? `Docker isn't running here${c.error ? ` (${c.error})` : ''}.`
      : `Docker ${c.version} · image ${c.image}: ${c.building ? 'building…' : c.imageBuilt ? 'built' : 'not built yet'}${c.buildError ? ` (last build failed: ${c.buildError})` : ''} · Claude token ${c.hasClaudeToken ? 'set' : 'not set'}.`;
    $('#containers-build').disabled = !c.available || c.building;
    $('#containers-build').textContent = c.building ? 'Building…' : c.imageBuilt ? 'Rebuild image' : 'Build image';
    form.containerDefault.disabled = !c.available;
  }
  $('#containers-build').onclick = async () => {
    try {
      containers = await api('POST', '/isolation/build');
      showContainers();
      toast('Building the agent image; it takes a few minutes the first time', 6000);
      // Watch it finish.
      const t = setInterval(async () => {
        containers = await api('GET', '/isolation').catch(() => containers);
        if (dialog.open) showContainers();
        if (!containers?.building) {
          clearInterval(t);
          toast(containers?.imageBuilt && !containers.buildError ? 'Agent image built: agents can run in containers' : `Image build failed: ${containers?.buildError ?? 'see the daemon log'}`, 8000);
        }
      }, 5000);
    } catch (err) {
      toast(`Error: ${err.message}`, 6000);
    }
  };
  // Settings opens at once and each part fills in as its answer comes: when AI Agent Manager is
  // busy (many agents, a long refresh) one slow answer no longer holds up the whole window, and a
  // part is only editable (and only saved) once it has shown what is set now.
  let opening = 0; // which opening the answers belong to (a late answer from an earlier one is dropped)
  let core = null; // the open-agents limits as the dialog opened (/cleanup)
  let rattle = null; // whether Rattle is offered (/rattle)
  let adapt = null; // whether it looks for improvements by itself (/adapt)
  let updates = null; // the update settings as the dialog opened (/update)
  const fieldsetOf = (name) => form[name].closest('fieldset');
  const waitingFor = new Set();
  const showWaiting = () => {
    const el = $('#settings-loading');
    el.hidden = !waitingFor.size;
    el.textContent = waitingFor.size ? `Loading ${[...waitingFor].join(', ')}… AI Agent Manager is busy; each part can be changed once it shows.` : '';
  };
  /** Asks for one part; `fill` runs with the answer (or null when it failed) if this opening is still current. */
  const part = (n, label, p, fill) => {
    const t = setTimeout(() => n === opening && (waitingFor.add(label), showWaiting()), 1500);
    return Promise.resolve(p)
      .catch(() => null)
      .then((x) => {
        clearTimeout(t);
        if (n !== opening) return;
        waitingFor.delete(label);
        showWaiting();
        fill(x);
      });
  };
  $('#settings-btn').onclick = () => {
    const n = ++opening;
    $('#settings-error').hidden = true;
    waitingFor.clear();
    showWaiting();
    const get = (p) => api('GET', p).catch(() => null);
    const local = !remote();
    core = updates = service = containers = sandbox = features = rounds = judge = ground = autonomy = jira = null;
    $('#settings-running').textContent = '';
    for (const id of ['#settings-features', '#settings-review', '#settings-ground', '#settings-autonomy', '#settings-adapt', '#settings-service', '#settings-sandbox']) $(id).hidden = true;
    for (const name of ['maxRunning', 'updateCheck', 'jiraSite']) fieldsetOf(name).disabled = true;
    // Nothing from an earlier opening shows: each part is hidden or empty until its answer comes.
    for (const k of ['roundsOn', 'roundsMax', 'roundsCritics', 'roundsPr', 'judgeOn']) form[k].closest('label').hidden = true;
    for (const k of ['maxRunning', 'idleHours', 'jiraSite', 'jiraEmail', 'groundRules', 'autoModels', 'me', 'sandboxNet']) form[k].value = '';
    $('#settings-save').disabled = true;
    $('#settings-containers').hidden = !local;
    dialog.showModal();

    part(n, 'open agents', api('GET', '/cleanup'), (c) => {
      if (!c) return void (($('#settings-error').textContent = 'Could not read the open-agents settings; close and open Settings again.'), ($('#settings-error').hidden = false));
      core = c;
      form.maxRunning.value = c.maxRunning ?? '';
      form.idleHours.value = c.idleHours ?? '';
      $('#settings-running').textContent = `Open now: ${c.running}.`;
      fieldsetOf('maxRunning').disabled = false;
      $('#settings-save').disabled = false;
    });
    part(n, 'updates', get('/update'), (u) => {
      updates = u ?? { check: true, auto: false };
      form.updateCheck.checked = updates.check !== false;
      form.updateAuto.checked = updates.auto === true;
      fieldsetOf('updateCheck').disabled = !u;
    });
    part(n, 'approved rules', get('/rules'), showRules);
    part(n, 'features', get('/features'), (feats) => {
      features = feats;
      $('#settings-features').hidden = !features;
      for (const k of FEATURE_KEYS) form[`feat_${k}`].checked = features?.features?.[k] !== false;
      form.me.value = features?.me ?? '';
    });
    const review = () => ($('#settings-review').hidden = !rounds && !judge);
    part(n, 'review rounds', get('/prereview'), (rds) => {
      rounds = rds;
      review();
      for (const k of ['roundsOn', 'roundsMax', 'roundsCritics', 'roundsPr']) form[k].closest('label').hidden = !rounds;
      form.roundsOn.checked = Boolean(rounds?.enabled);
      form.roundsMax.value = rounds?.rounds ?? '';
      form.roundsMax.max = rounds?.maxRounds ?? 5;
      form.roundsCritics.value = rounds?.critics ?? '';
      form.roundsCritics.max = rounds?.maxCritics ?? 3;
      form.roundsPr.checked = Boolean(rounds?.openPr);
      $('#settings-review-state').textContent = rounds ? `Can review here: ${rounds.engines.map((e) => e.label).join(', ') || 'no engine (install Claude Code or Codex)'}.` : '';
    });
    part(n, 'the AI judge', get('/judge'), (jdg) => {
      judge = jdg;
      review();
      form.judgeOn.closest('label').hidden = !judge;
      form.judgeOn.checked = Boolean(judge?.enabled);
      $('#settings-judge-state').textContent = judge?.enabled ? `${judge.calls} of ${judge.cap} calls today.` : '';
    });
    part(n, 'Rattle', get('/rattle'), (v) => {
      rattle = v;
      $('#settings-rattle').hidden = !rattle;
      form.rattleOn.checked = Boolean(rattle?.on);
      $('#settings-rattle-state').textContent = !rattle?.on ? 'Its compiler is set up with: agentmgr rattle setup' : rattle.ready?.ok ? 'Its compiler is ready.' : rattle.ready?.why ?? '';
    });
    part(n, 'Adapt', get('/adapt'), (v) => {
      adapt = v;
      $('#settings-adapt').hidden = !adapt;
      form.adaptOn.checked = Boolean(adapt?.enabled);
    });
    part(n, 'ground rules', get('/ground-rules'), (gr) => {
      ground = gr;
      $('#settings-ground').hidden = !ground;
      form.groundRules.value = ground?.text ?? '';
      form.groundTell.checked = false;
    });
    part(n, 'autonomy', get('/autonomy'), (auto) => {
      autonomy = auto;
      $('#settings-autonomy').hidden = !autonomy;
      form.autoLevel.value = autonomy?.level ?? 'ask';
      form.autoModels.value = modelList(autonomy);
      $('#settings-autonomy-state').textContent = autonomy ? `${autonomy.agents} agent${autonomy.agents === 1 ? '' : 's'} running without you now; ${autonomy.calls} of ${autonomy.dailyCalls} calls today${autonomy.lastModel ? `, last answered by ${autonomy.lastModel}` : ''}.` : '';
    });
    if (!local) return;
    form.jiraToken.value = '';
    form.claudeToken.value = '';
    dialog.querySelector('[data-jira-result]').textContent = '';
    part(n, 'Jira', get('/jira'), (jr) => {
      jira = jr;
      form.jiraSite.value = jira?.site ?? '';
      form.jiraEmail.value = jira?.email ?? '';
      form.jiraToken.placeholder = jira?.hasToken ? 'saved (type to replace)' : '';
      fieldsetOf('jiraSite').disabled = !jira;
    });
    // Docker and the login service run programs that can be slow (Docker Desktop stopped or starting).
    $('#settings-containers-state').textContent = 'Checking Docker…';
    $('#containers-build').disabled = true;
    form.containerDefault.disabled = true;
    part(n, 'Docker', get('/isolation'), (x) => {
      containers = x;
      showContainers();
      form.claudeToken.placeholder = containers?.hasClaudeToken ? 'saved (type to replace)' : 'from claude setup-token';
      form.containerDefault.checked = containers?.default === 'container';
    });
    part(n, 'the sandbox', get('/sandbox'), (x) => {
      sandbox = x;
      $('#settings-sandbox').hidden = !sandbox;
      if (!sandbox) return;
      form.sandboxOn.checked = sandbox.on;
      $('#settings-sandbox-kinds').innerHTML = sandbox.kinds.map((k) => `<label class="check"><input type="checkbox" data-sandbox-kind="${esc(k.kind)}" ${k.on ? 'checked' : ''} /> ${esc(k.words)}</label>`).join('');
      form.sandboxNet.value = sandbox.net.join(', ');
      $('#settings-sandbox-state').textContent = sandbox.ready ? `Set up: unkernel ${sandbox.unkernel} on Node ${sandbox.node}.` : `Not set up yet (${sandbox.problems.join('; ')}): run ${sandbox.setup} in a terminal.`;
    });
    part(n, 'start at login', get('/service'), (x) => {
      service = x;
      $('#settings-service').hidden = !service?.supported;
      form.startAtLogin.checked = Boolean(service?.installed);
      $('#settings-service-state').textContent = service?.installed ? (service.loaded ? 'On: the login service is loaded.' : 'On; loads at the next login.') : 'Off now.';
    });
  };
  /** Allowed rules, newest first, each with what it has saved and a Remove button. */
  const showRules = (r) => {
    const list = [...(r?.allowed ?? [])].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    $('#settings-rules-list').innerHTML = list.length
      ? list.map((x) => `<li><code>${esc(x.label)}</code> <span class="hint">in ${x.repo === '*' ? 'every repo' : esc(String(x.repo).replace(/^dir:/, '').split('/').filter(Boolean).slice(-2).join('/'))}${x.uses ? ` · answered ${x.uses} prompt${x.uses === 1 ? '' : 's'}` : ''}</span> <button type="button" class="small ghost" data-rule-remove="${esc(x.rule)}" data-repo="${esc(x.repo)}">Remove</button></li>`).join('')
      : '<li class="hint">None yet.</li>';
    $('#settings-rules-readonly').innerHTML = r?.readOnly?.length ? `Never asked anywhere (they only look): ${r.readOnly.map((c) => `<code>${esc(c)}</code>`).join(' ')}.` : '';
  };
  $('#settings-rules-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rule-remove]');
    if (!b) return;
    try {
      showRules(await api('POST', '/rules/remove', { repo: b.dataset.repo, rule: b.dataset.ruleRemove }));
      toast('Rule removed; agents there will ask again');
    } catch (err) {
      toast(`Error: ${err.message}`, 5000);
    }
  });
  $('#settings-cancel').onclick = () => dialog.close();
  // Answers still on their way are for a closed window. The close event comes a moment after the
  // window closed: when Settings was opened again meanwhile, that opening's answers are kept.
  dialog.addEventListener('close', () => !dialog.open && opening++);
  dialog.addEventListener('click', (e) => {
    const go = e.target.closest('[data-open]');
    if (!go) return;
    dialog.close();
    $(`#${go.dataset.open}`).click();
  });
  // Check Jira: saves what was typed, then asks the site for your open issues.
  dialog.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-jira-check]');
    if (!b) return;
    const out = dialog.querySelector('[data-jira-result]');
    b.disabled = true;
    out.textContent = 'Asking Jira…';
    try {
      const typed = { site: form.jiraSite.value.trim(), email: form.jiraEmail.value.trim(), token: form.jiraToken.value.trim() || undefined };
      const changed = jira && (typed.site !== (jira.site ?? '') || typed.email !== (jira.email ?? '') || typed.token);
      const r = changed ? await api('PUT', '/jira', typed) : await api('GET', '/jira/check');
      if (changed) {
        jira = { site: r.site, email: r.email, hasToken: r.hasToken };
        form.jiraToken.value = '';
        form.jiraToken.placeholder = r.hasToken ? 'saved (type to replace)' : '';
      }
      out.textContent = r.problem ? `Not working: ${r.problem}` : `Works: ${r.assigned} open issue${r.assigned === 1 ? '' : 's'} assigned to you`;
    } catch (err) {
      out.textContent = err.message;
    } finally {
      b.disabled = false;
    }
  });
  // Save sends only what changed, all at once, and says so while it waits: one busy part doesn't
  // hold up the rest. What failed stays in the window, with why, to save again; the rest is kept.
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!core) return;
    const jobs = []; // { what, run }: run() saves one part and returns what to say, if anything
    const job = (what, run) => jobs.push({ what, run });
    const limits = { maxRunning: form.maxRunning.value.trim() || null, idleHours: form.idleHours.value.trim() || null };
    if (String(limits.maxRunning ?? '') !== String(core.maxRunning ?? '') || String(limits.idleHours ?? '') !== String(core.idleHours ?? '')) {
      job('open agents', async () => {
        core = { ...core, ...(await api('PUT', '/cleanup', limits)) };
        const idle = core.idleHours ? `; sessions idle ${core.idleHours} h close` : '';
        return core.maxRunning ? `At most ${core.maxRunning} agents open; the ones idle longest close above that${idle}` : `No limit on open agents${idle}`;
      });
    }
    if (updates && !fieldsetOf('updateCheck').disabled) {
      const want = { check: form.updateCheck.checked || form.updateAuto.checked, auto: form.updateAuto.checked };
      if (want.check !== (updates.check !== false) || want.auto !== (updates.auto === true)) job('updates', async () => void (updates = await api('PUT', '/update', want).catch(() => want)));
    }
    if (features) {
      const want = Object.fromEntries(FEATURE_KEYS.map((k) => [k, form[`feat_${k}`].checked]));
      if (FEATURE_KEYS.some((k) => want[k] !== (features.features?.[k] !== false)) || form.me.value.trim() !== (features.me ?? '')) {
        job('features', async () => {
          const r = await api('PUT', '/features', { features: want, me: form.me.value });
          features = { ...features, features: r.features, me: form.me.value.trim() };
          document.dispatchEvent(new CustomEvent('agentmgr:features', { detail: r.features }));
        });
      }
    }
    if (rounds) {
      const want = { enabled: form.roundsOn.checked, rounds: Number(form.roundsMax.value), critics: Number(form.roundsCritics.value), openPr: form.roundsPr.checked };
      const changed = Object.fromEntries(Object.entries(want).filter(([k, v]) => v !== rounds[k]));
      if (Object.keys(changed).length) job('review rounds', async () => void (rounds = await api('PUT', '/prereview', changed)));
    }
    if (judge && form.judgeOn.checked !== Boolean(judge.enabled)) job('the AI judge', async () => void (judge = await api('PUT', '/judge', { enabled: form.judgeOn.checked })));
    if (rattle && form.rattleOn.checked !== rattle.on) {
      job('Rattle', async () => {
        rattle = await api('PUT', '/rattle', { on: form.rattleOn.checked });
        document.dispatchEvent(new CustomEvent('rattle', { detail: rattle }));
      });
    }
    if (adapt && form.adaptOn.checked !== adapt.enabled) job('Adapt', async () => void (adapt = await api('PUT', '/adapt', { enabled: form.adaptOn.checked })));
    if (ground && form.groundRules.value.trim() !== ground.text.trim()) {
      job('ground rules', async () => {
        const g = await api('PUT', '/ground-rules', { text: form.groundRules.value, tell: form.groundTell.checked });
        ground = { ...ground, text: form.groundRules.value };
        return `${g.rules.length} ground rule${g.rules.length === 1 ? '' : 's'}: agents get them when they start${g.told ? `, and ${g.told} running now ${g.told === 1 ? 'was' : 'were'} told` : ''}`;
      });
    }
    if (autonomy) {
      const want = { ...(form.autoLevel.value !== autonomy.level ? { level: form.autoLevel.value } : {}), ...(form.autoModels.value.trim() && form.autoModels.value.trim() !== modelList(autonomy) ? { models: form.autoModels.value } : {}) };
      if (Object.keys(want).length) job('autonomy', async () => void (autonomy = await api('PUT', '/autonomy', want)));
    }
    if (!remote() && jira && (form.jiraSite.value.trim() !== (jira.site ?? '') || form.jiraEmail.value.trim() !== (jira.email ?? '') || form.jiraToken.value.trim())) {
      job('Jira', async () => {
        const j = await api('PUT', '/jira', { site: form.jiraSite.value.trim(), email: form.jiraEmail.value.trim(), token: form.jiraToken.value.trim() || undefined });
        jira = { site: j.site, email: j.email, hasToken: j.hasToken };
        form.jiraToken.value = '';
        return j.problem ? `Jira saved, but it doesn't work yet: ${j.problem}` : j.assigned !== null && j.assigned !== undefined ? `Jira works: ${j.assigned} open issue${j.assigned === 1 ? '' : 's'} assigned to you` : 'Jira saved';
      });
    }
    if (!remote() && containers?.available) {
      if (form.claudeToken.value.trim()) job('the Claude token for containers', async () => void (await api('PUT', '/isolation/token', { token: form.claudeToken.value.trim() }), (form.claudeToken.value = '')));
      if (form.containerDefault.checked !== (containers.default === 'container')) job('containers', async () => void (await api('PUT', '/isolation/default', { container: form.containerDefault.checked }), (containers = { ...containers, default: form.containerDefault.checked ? 'container' : 'host' })));
    }
    if (!remote() && sandbox) {
      const kinds = [...dialog.querySelectorAll('[data-sandbox-kind]')].filter((b) => b.checked).map((b) => b.dataset.sandboxKind);
      const net = form.sandboxNet.value.split(/[\s,]+/).filter(Boolean);
      if (form.sandboxOn.checked !== sandbox.on || kinds.join() !== sandbox.for.join() || net.join() !== sandbox.net.join()) {
        job('the sandbox', async () => {
          sandbox = await api('PUT', '/sandbox', { on: form.sandboxOn.checked, for: kinds, net });
          if (sandbox.on && !sandbox.ready) return `The sandbox is on, but not set up: run ${sandbox.setup} in a terminal (checks say so until then)`;
        });
      }
    }
    // Only when it changed: installing touches launchd / systemd.
    if (!remote() && service?.supported && form.startAtLogin.checked !== Boolean(service.installed)) {
      job('start at login', async () => {
        const s = await api('PUT', '/service', { enabled: form.startAtLogin.checked });
        service = { ...service, installed: s.installed };
        return s.installed ? `Starts at login from now on${s.note ? `. ${s.note}` : ''}` : 'No longer starts at login';
      });
    }
    if (!jobs.length) return dialog.close();

    const save = $('#settings-save');
    save.disabled = true;
    save.textContent = 'Saving…';
    $('#settings-error').hidden = true;
    const slow = setTimeout(() => {
      $('#settings-loading').hidden = false;
      $('#settings-loading').textContent = 'Still saving: AI Agent Manager is busy. Your changes are on their way; keep this window open.';
    }, 3000);
    const results = await Promise.allSettled(jobs.map((j) => j.run()));
    clearTimeout(slow);
    $('#settings-loading').hidden = true;
    save.disabled = false;
    save.textContent = 'Save';
    document.dispatchEvent(new CustomEvent('agentmgr:review-settings'));
    const said = results.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value);
    const failed = results.map((r, i) => (r.status === 'rejected' ? `${jobs[i].what}: ${r.reason?.message ?? r.reason}` : null)).filter(Boolean);
    if (said.length) toast(said.join('. '), 6000);
    if (!failed.length) return dialog.close();
    $('#settings-error').textContent = `Not saved: ${failed.join('; ')}. The rest is saved; press Save to try these again.`;
    $('#settings-error').hidden = false;
  });

  // ------------------------------------------------------------ Theme
  const THEME_KEY = 'agentmgr.theme';
  const theme = () => {
    try {
      return localStorage.getItem(THEME_KEY) || 'auto';
    } catch {
      return 'auto';
    }
  };
  function applyTheme(t) {
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    for (const b of menu.querySelectorAll('[data-theme-set]')) b.classList.toggle('on', b.dataset.themeSet === t);
    window.dispatchEvent(new CustomEvent('agentmgr-theme'));
  }
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-set]');
    if (!b) return;
    try {
      localStorage.setItem(THEME_KEY, b.dataset.themeSet);
    } catch {}
    applyTheme(b.dataset.themeSet);
  });
  applyTheme(theme());

  // ------------------------------------------------------------ Colors: a palette (colors.css), or Classic
  const COLORS_KEY = 'agentmgr.colors';
  const colorsBtn = $('#colors-btn');
  const colorsMenu = $('#colors-menu');
  const colorsOpen = (on) => {
    colorsMenu.hidden = !on;
    colorsBtn.setAttribute('aria-expanded', String(on));
  };
  function applyColors(c) {
    const root = document.documentElement;
    if (c) root.dataset.colors = c;
    else delete root.dataset.colors;
    for (const b of document.querySelectorAll('[data-colors-set]')) {
      b.classList.toggle('on', b.dataset.colorsSet === c);
      b.setAttribute(b.getAttribute('role') ? 'aria-checked' : 'aria-pressed', String(b.dataset.colorsSet === c));
    }
  }
  // Both lists stay open after a choice, to compare.
  for (const list of [menu, colorsMenu])
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-colors-set]');
      if (!b) return;
      try {
        if (b.dataset.colorsSet) localStorage.setItem(COLORS_KEY, b.dataset.colorsSet);
        else localStorage.removeItem(COLORS_KEY);
      } catch {}
      applyColors(b.dataset.colorsSet);
    });
  colorsBtn.onclick = () => colorsOpen(colorsMenu.hidden);
  document.addEventListener('click', (e) => {
    if (!colorsMenu.hidden && !e.target.closest('.colors-wrap')) colorsOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || colorsMenu.hidden) return;
    colorsOpen(false);
    colorsBtn.focus();
  });
  applyColors(document.documentElement.dataset.colors ?? '');

  // ------------------------------------------------------------ Terminal text size
  const showFont = (n) => {
    $('#term-font-now').textContent = String(n);
    menu.querySelector('[data-term-font="-1"]').disabled = n <= TERM_FONT.min;
    menu.querySelector('[data-term-font="1"]').disabled = n >= TERM_FONT.max;
  };
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-term-font]');
    if (!b) return;
    const step = Number(b.dataset.termFont);
    showFont(setTermFont(step ? termFont() + step : TERM_FONT.base));
  });
  showFont(termFont());
  // Pinched in a terminal: the menu shows the new size.
  window.addEventListener('agentmgr-termfont', (e) => showFont(e.detail));

  loadMe();
  return { loadMe };
}
