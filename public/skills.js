// Skills: the Agent Skills Claude Code has here (yours, and each project's), what each one is and
// which agents used it, and adding more from a git repository: a look at what it offers first,
// then a copy. A skill added here remembers where it came from, so it can be checked and updated.
// Each one says what it names that is gone from its project, and whether a newer version is there.
// A skill can also be made from photos or a video of someone doing the task (src/skillmedia.js):
// drafted by a read-only agent, read here, then kept, given to a working agent, or used by a new one.

export function initSkills({ api, $, esc, ago, md, toast, openAgent, agentsList = () => [], newAgent = null }) {
  const dialog = $('#skills-dialog');
  const body = $('#skills-body');
  let data = null;
  let problem = null;
  let shown = null; // a skill opened to read
  let offer = null; // what a repository offers: { repo, commit, skills }
  let busy = null; // what is being fetched, in words
  let history = null; // the skills history, when shown
  const checks = new Map(); // skill id -> what a check for a newer version said
  const drafts = { repo: '', place: 'personal', picked: new Set() };
  // Skills from photos and videos: the form, the drafts, and the one opened.
  const learn = { files: [], note: '', name: '', place: 'personal', open: false, sending: null };
  let mediaDrafts = [];
  let draft = null; // a draft opened to read: GET /skills/drafts/:id
  let editing = false;
  const keep = { place: null, replace: false, references: true, agent: '' };

  const size = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
  const short = (repo) => String(repo ?? '').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');

  async function load({ quiet = false } = {}) {
    try {
      [data, mediaDrafts] = await Promise.all([api('GET', '/skills'), api('GET', '/skills/drafts').catch(() => [])]);
      problem = null;
    } catch (e) {
      problem = e.message;
      if (!quiet) toast?.(e.message, 5000);
    }
    if (dialog.open) draw();
  }

  function skillHtml(s, place = {}) {
    const c = checks.get(s.id);
    const may = place.allowed !== false;
    const used = s.usedBy.length ? `<span class="hint" title="${esc(s.usedBy.map((u) => `${u.name} (${u.times}×)`).join(', '))}">used by ${s.usedBy.slice(0, 3).map((u) => `<button class="link" data-skill-agent="${esc(u.id)}">${esc(u.name)}</button>`).join(', ')}${s.usedBy.length > 3 ? ` and ${s.usedBy.length - 3} more` : ''}</span>` : '';
    const from = s.source
      ? `<span class="hint">from ${esc(short(s.source.repo))}${s.source.commit ? ` at ${esc(s.source.commit)}` : ''}, added ${esc(ago(s.source.installedAt))}</span>`
      : s.proposedBy
        ? `<span class="hint">proposed by <button class="link" data-skill-agent="${esc(s.proposedBy.agentId)}">${esc(s.proposedBy.agentName ?? 'an agent')}</button>, added ${esc(ago(s.proposedBy.at))}</span>`
        : '<span class="hint">added by hand</span>';
    const drift = s.drift?.length
      ? `<div class="skills-drift"><b>Out of date with the code:</b> ${s.drift.slice(0, 5).map((d) => `<code>${esc(d.ref)}</code> <span class="hint">${esc(d.why)}</span>`).join(' · ')}${s.drift.length > 5 ? ` <span class="hint">and ${s.drift.length - 5} more</span>` : ''}${may && !s.pending && s.drift.some((d) => d.to) ? ` <button class="small" data-skill-fix="${esc(s.id)}" title="Put the renamed paths right in the skill">Fix renamed paths</button>` : ''}</div>`
      : '';
    // The daily look at its repository, when nothing was checked by hand since.
    const newer = !c && s.newer ? `<span class="hint skills-warn">${s.newer.gone ? 'no longer in its repository' : `a newer version is there${s.newer.latest ? ` (${esc(s.newer.latest)})` : ''}`}, as of ${esc(ago(s.newer.at))}</span>` : '';
    const pending = s.pending ? `<span class="hint">pull request open${s.pending.pr ? `: <a href="${esc(s.pending.pr)}" target="_blank" rel="noopener">${esc(s.pending.pr.replace(/^https:\/\/github\.com\//, ''))}</a>` : ` (${esc(s.pending.branch)})`}</span>` : '';
    const unused = s.unused ? '<span class="hint" title="No agent has used it in a month: its description may not say when to use it">not used lately</span>' : '';
    const checked = !c
      ? ''
      : c.error
        ? `<span class="hint skills-warn">${esc(c.error)}</span>`
        : c.gone
          ? '<span class="hint skills-warn">no longer in its repository</span>'
          : c.changed
            ? `<span class="hint skills-warn">a newer version is there (${esc(c.latest ?? '')})</span>`
            : '<span class="hint skills-ok">up to date</span>';
    return `<div class="skills-row" data-skill="${esc(s.id)}">
      <div class="skills-row-head"><b>${esc(s.name)}</b>${s.scripts.length ? `<span class="tag skills-warn" title="It comes with files that can be run: ${esc(s.scripts.join(', '))}">${s.scripts.length} script${s.scripts.length === 1 ? '' : 's'}</span>` : ''}${s.edited ? '<span class="tag" title="Changed here since it was added: an update replaces your changes">edited here</span>' : ''}
        <span class="spacer"></span>
        <button class="small" data-skill-show="${esc(s.id)}">Read</button>
        ${s.source ? `<button class="small" data-skill-check="${esc(s.id)}" title="Look at its repository for a newer version">Check</button>` : ''}
        ${may && (c?.changed || (!c && s.newer && !s.newer.gone)) ? `<button class="small primary" data-skill-update="${esc(s.id)}" title="Replace it with its repository's current version${s.edited ? '. Your changes to it go' : ''}">Update</button>` : ''}
        ${may ? `<button class="small ghost" data-skill-remove="${esc(s.id)}" title="${place.via === 'pr' ? 'Open a pull request that deletes this skill' : "Delete this skill's folder"}">Remove</button>` : ''}</div>
      <p class="skills-desc">${esc(s.description ?? 'No description: Claude Code cannot tell when to use it.')}</p>
      ${drift}
      <div class="skills-meta">${from}<span class="hint">${s.files} file${s.files === 1 ? '' : 's'}, ${size(s.size)}</span>${used}${checked}${newer}${pending}${unused}</div>
    </div>`;
  }

  function offerHtml() {
    if (!offer) return '';
    const places = data?.places ?? [];
    if (!offer.skills.length) return `<div class="skills-offer"><p class="hint">No skill (a folder with a SKILL.md) was found in ${esc(short(offer.repo))}.</p></div>`;
    return `<div class="skills-offer">
      <p><b>${esc(short(offer.repo))}</b>${offer.commit ? ` at ${esc(offer.commit)}` : ''} has ${offer.skills.length} skill${offer.skills.length === 1 ? '' : 's'}. Pick the ones to add:</p>
      <div class="skills-pick">${offer.skills
        .map((s) => `<label class="skills-pick-row"><input type="checkbox" data-skill-pick="${esc(s.folder)}" ${drafts.picked.has(s.folder) ? 'checked' : ''} /><span><b>${esc(s.name)}</b>${s.scripts.length ? ` <span class="tag skills-warn" title="${esc(s.scripts.join(', '))}">${s.scripts.length} script${s.scripts.length === 1 ? '' : 's'}</span>` : ''}${s.installedIn.length ? ' <span class="tag">already here</span>' : ''} <span class="hint">${s.files} file${s.files === 1 ? '' : 's'}, ${size(s.size)}</span><br /><span class="hint">${esc(s.description ?? 'No description')}</span></span></label>`)
        .join('')}</div>
      <p class="hint skills-warn">A skill is instructions an agent follows, and its scripts are run on this computer with your access. Add skills only from people you trust, and read one before you add it: its repository is at <a href="${esc(offer.repo.replace(/\.git$/, ''))}" target="_blank" rel="noopener">${esc(short(offer.repo))}</a>.</p>
      <div class="skills-add-actions">
        <label>Add to <select data-skill-place>${places.filter((p) => p.allowed !== false).map((p) => `<option value="${esc(p.id)}" ${drafts.place === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
        <span class="spacer"></span>
        <button class="small" data-skill-cancel>Cancel</button>
        <button class="small primary" data-skill-install ${drafts.picked.size && !busy ? '' : 'disabled'}>Add ${drafts.picked.size || ''} skill${drafts.picked.size === 1 ? '' : 's'}</button>
      </div>
    </div>`;
  }

  const frameUrl = (id, f) => `/api/skills/drafts/${encodeURIComponent(id)}/frame/${encodeURIComponent(f)}`;
  const statusTag = (d) => (d.status === 'reading' ? '<span class="tag">reading the pictures…</span>' : d.status === 'failed' ? '<span class="tag skills-warn">failed</span>' : d.status === 'added' ? '<span class="tag skills-ok">added</span>' : '<span class="tag">ready to read</span>');

  function learnHtml(places) {
    const kinds = (f) => (f.type.startsWith('video/') ? 'video' : 'photo');
    return `<details class="skills-learn" ${learn.open ? 'open' : ''} data-learn-box><summary><b>From photos or a video</b> <span class="hint">show how something is done; an agent writes it up as a skill</span></summary>
      <form data-learn-form>
        <label class="skills-learn-pick">Photos, screenshots or a screen recording
          <input type="file" name="media" accept="image/*,video/*,.heic,.heif,.mov" multiple ${learn.sending ? 'disabled' : ''} /></label>
        ${learn.files.length ? `<p class="hint">${learn.files.map((f) => `${esc(f.name)} (${kinds(f)}, ${size(f.size)})`).join(' · ')}</p>` : ''}
        <label>What they show <span class="hint">in your words: the task, and anything not on screen</span>
          <textarea name="note" rows="2" placeholder="How I publish a release: tag it, wait for CI, then npm publish" ${learn.sending ? 'disabled' : ''}>${esc(learn.note)}</textarea></label>
        <div class="skills-add-actions">
          <input name="skillname" value="${esc(learn.name)}" placeholder="Name (optional)" aria-label="Name for the skill" ${learn.sending ? 'disabled' : ''} />
          <label>For <select name="place">${places.map((p) => `<option value="${esc(p.id)}" ${learn.place === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
          <span class="spacer"></span>
          <button class="small primary" ${learn.files.length && !learn.sending ? '' : 'disabled'}>${learn.sending ? esc(learn.sending) : 'Draft the skill'}</button>
        </div>
        <p class="hint">Frames are taken from a video, evenly through it (with ffmpeg), and a read-only agent looks at them in order. Nothing is added until you read the draft and keep it. Passwords and keys on screen are left out of the text; pictures kept as reference are kept as they are.</p>
      </form>
      ${mediaDrafts.length ? `<div class="skills-drafts">${mediaDrafts.map((d) => `<div class="skills-row" data-draft-row="${esc(d.id)}"><div class="skills-row-head"><b>${esc(d.skill?.folder ?? d.name ?? 'A skill from pictures')}</b>${statusTag(d)}<span class="hint">${d.media.length} file${d.media.length === 1 ? '' : 's'}${d.frames.length ? `, ${d.frames.length} picture${d.frames.length === 1 ? '' : 's'}` : ''} · ${esc(ago(d.at))}</span><span class="spacer"></span><button class="small" data-draft-open="${esc(d.id)}">Read</button></div>${d.skill?.description ? `<p class="skills-desc">${esc(d.skill.description)}</p>` : ''}${d.error ? `<p class="hint skills-warn">${esc(d.error)}</p>` : ''}</div>`).join('')}</div>` : ''}
    </details>`;
  }

  function draftHtml() {
    const d = draft;
    const places = (data?.places ?? []).filter((p) => p.allowed !== false);
    const place = keep.place ?? d.place ?? 'personal';
    const working = agentsList();
    const refs = new Set((d.skill?.references ?? []).map((r) => r.file));
    const head = `<div class="issues-head"><button class="small" data-skills="draft-back">← Skills</button><h2>${esc(d.skill?.folder ?? d.name ?? 'A skill from pictures')}</h2>${statusTag(d)}<span class="spacer"></span><button class="small head-close" data-skills="close" title="Close (Esc)">Close</button></div>`;
    const strip = d.frames.length ? `<div class="skills-frames">${d.frames.map((f) => `<a href="${esc(frameUrl(d.id, f))}" target="_blank" rel="noopener" class="${refs.has(f) ? 'is-ref' : ''}" title="${esc(f)}${refs.has(f) ? ': kept as reference' : ''}"><img src="${esc(frameUrl(d.id, f))}" alt="${esc(f)}" loading="lazy" /></a>`).join('')}</div>` : '';
    if (!d.skill)
      return `${head}<div class="issues-scroll skills-scroll">${strip}${d.note ? `<p><b>What they show:</b> ${esc(d.note)}</p>` : ''}${d.status === 'reading' ? '<p class="hint">An agent is looking at the pictures. This takes a minute or two.</p>' : `<p class="hint skills-warn">${esc(d.error ?? 'No skill in it')}</p><div class="skills-add-actions"><button class="small primary" data-draft-act="again">Read again</button><button class="small ghost" data-draft-act="drop">Put away</button></div>`}</div>`;
    const c = d.check ?? {};
    const body = editing
      ? `<form data-draft-edit class="skills-draft-edit"><label>Name <input name="folder" value="${esc(d.skill.folder)}" /></label><label>When to use <input name="description" value="${esc(d.skill.description ?? '')}" /></label><label>Steps <textarea name="body" rows="16">${esc(d.skill.body)}</textarea></label><div class="skills-add-actions"><span class="spacer"></span><button type="button" class="small" data-draft-act="edit-cancel">Cancel</button><button class="small primary">Save</button></div></form>`
      : `<p class="skills-desc"><b>When to use:</b> ${esc(d.skill.description ?? '')}</p>${d.skill.references?.length ? `<p class="hint">Kept as reference in the skill: ${d.skill.references.map((r) => `<code>reference/${esc(r.file)}</code> ${esc(r.what)}`).join(' · ')}</p>` : ''}<div class="md skills-draft-md">${md(d.skill.body)}</div>`;
    const warn = [d.secrets?.length ? `It contains what looks like ${esc(d.secrets[0])}: edit it out before it can be added.` : '', c.existing ? (c.existing.same ? 'The same skill is already there.' : `There is already a skill called ${esc(d.skill.folder)} there.`) : '', c.drift?.length ? `It names what is not in the project: ${c.drift.slice(0, 4).map((x) => `<code>${esc(x.ref)}</code>`).join(', ')}.` : ''].filter(Boolean);
    return `${head}<div class="issues-scroll skills-scroll">
      ${strip}
      ${d.note ? `<p class="hint">What they show: ${esc(d.note)}</p>` : ''}
      ${body}
      ${warn.length ? `<p class="hint skills-warn">${warn.join(' ')}</p>` : ''}
      ${d.added ? `<p class="hint skills-ok">Added as <code>${esc(d.added.id)}</code>${d.added.pr ? `: <a href="${esc(d.added.pr)}" target="_blank" rel="noopener">pull request</a>` : ''}, ${esc(ago(d.added.at))}.</p>` : ''}
      ${editing ? '' : `<div class="skills-use">
        <div class="skills-add-actions"><b>Keep it</b>
          <select data-keep-place aria-label="Where to add it">${places.map((p) => `<option value="${esc(p.id)}" ${place === p.id ? 'selected' : ''}>${esc(p.label)}${p.via === 'pr' ? ' (pull request)' : ''}</option>`).join('')}</select>
          ${d.skill.references?.length ? `<label class="check"><input type="checkbox" data-keep-refs ${keep.references ? 'checked' : ''} /> with its ${d.skill.references.length} picture${d.skill.references.length === 1 ? '' : 's'}</label>` : ''}
          ${c.existing ? `<label class="check"><input type="checkbox" data-keep-replace ${keep.replace ? 'checked' : ''} /> Replace</label>` : ''}
          <span class="spacer"></span><button class="small primary" data-draft-act="add" ${d.secrets?.length || !places.length || busy ? 'disabled' : ''}>${places.find((p) => p.id === place)?.via === 'pr' ? 'Open pull request' : 'Add skill'}</button></div>
        <div class="skills-add-actions"><b>Use it now</b>
          <select data-give-agent aria-label="An agent to give it to"><option value="">An agent…</option>${working.map((a) => `<option value="${esc(a.id)}" ${keep.agent === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
          <button class="small" data-draft-act="give" ${keep.agent && !busy ? '' : 'disabled'} title="It is copied for that agent only, and the agent is told where it is">Give to agent</button>
          ${newAgent ? '<button class="small" data-draft-act="new" title="New agents, with this skill filled in">New agent with it</button>' : ''}</div>
        <div class="skills-add-actions"><span class="spacer"></span><button class="small" data-draft-act="edit">Edit</button><button class="small" data-draft-act="again" title="Look at the pictures again for a new draft">Read again</button><button class="small ghost" data-draft-act="drop">Put away</button></div>
      </div>`}
      <p class="hint">Agents follow a skill as written: read the steps first. Kept, it is a SKILL.md in <code>.claude/skills/${esc(d.skill.folder)}/</code> (yours or the project's), for every agent from now on. Given to an agent, only that agent has it.</p>
    </div>`;
  }

  function draw() {
    if (draft) return (body.innerHTML = draftHtml());
    const head = `<div class="issues-head"><h2>Skills</h2><span class="hint">What Claude Code's agents know how to do here</span><span class="spacer"></span><button class="small" data-skills="check-all" title="Look at every repository skills came from for newer versions" ${busy ? 'disabled' : ''}>Check all</button><button class="small" data-skills="history" title="Who changed which skill, and when">History</button><button class="small" data-skills="refresh" title="Read again">↻</button><button class="small head-close" data-skills="close" title="Close (Esc)">Close</button></div>`;
    if (shown) {
      body.innerHTML = `<div class="issues-head"><button class="small" data-skills="back">← Skills</button><h2>${esc(shown.name)}</h2><span class="spacer"></span><button class="small head-close" data-skills="close" title="Close (Esc)">Close</button></div>
        <div class="issues-scroll skills-scroll">
          <p class="hint">${esc(shown.dir)}</p>
          <details class="skills-files"><summary>${shown.list.length} file${shown.list.length === 1 ? '' : 's'}${shown.scripts.length ? `, ${shown.scripts.length} of them script${shown.scripts.length === 1 ? '' : 's'}` : ''}</summary><ul>${shown.list.map((f) => `<li>${esc(f.path)} <span class="hint">${size(f.size)}${f.script ? ' · script' : ''}</span></li>`).join('')}</ul></details>
          <div class="md">${md(shown.markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ''))}</div>
        </div>`;
      return;
    }
    if (!data) return (body.innerHTML = `${head}<p class="hint">${problem ? esc(problem) : 'Loading…'}</p>`);
    if (history) {
      const what = { added: 'Added', replaced: 'Replaced', installed: 'Installed', updated: 'Updated', removed: 'Removed', fixed: 'Fixed paths', 'drift.dismissed': 'Dismissed an alert', 'proposal.dismissed': 'Dismissed a proposal' };
      body.innerHTML = `<div class="issues-head"><button class="small" data-skills="history-close">← Skills</button><h2>Skills history</h2><span class="spacer"></span><button class="small head-close" data-skills="close" title="Close (Esc)">Close</button></div>
        <div class="issues-scroll skills-scroll">${
          history.length
            ? `<table class="skills-history"><thead><tr><th>When</th><th>What</th><th>Skill</th><th>By</th></tr></thead><tbody>${history
                .map((e) => `<tr><td>${esc(ago(e.at))}</td><td>${esc(what[e.action] ?? e.action)}${e.via === 'pr' ? ` <span class="tag">pull request</span>` : ''}</td><td><code>${esc(e.id ?? e.ids?.join(', ') ?? e.folder ?? '')}</code>${e.from?.agentName ? `<br /><span class="hint">proposed by ${esc(e.from.agentName)}</span>` : ''}${e.pr ? `<br /><a href="${esc(e.pr)}" target="_blank" rel="noopener">${esc(e.pr.replace(/^https:\/\/github\.com\//, ''))}</a>` : ''}</td><td>${esc(e.by?.person || 'You')}<br /><span class="hint">${esc(e.by?.from ?? '')}</span></td></tr>`)
                .join('')}</tbody></table>`
            : '<p class="hint">No changes to skills yet.</p>'
        }</div>`;
      return;
    }
    body.innerHTML = `${head}
      <div class="issues-scroll skills-scroll">
        ${data.policy?.sources === false || !data.places.some((p) => p.allowed !== false) ? '<p class="hint">The skill policy does not allow installing skills here.</p>' : `<form class="skills-add" data-skills-form>
          <input name="repo" value="${esc(drafts.repo)}" placeholder="Add skills from a repository: anthropics/skills, or https://github.com/owner/name" aria-label="A repository of skills" ${busy ? 'disabled' : ''} />
          <button class="small primary" ${busy ? 'disabled' : ''}>${busy ? esc(busy) : 'Look'}</button>
        </form>`}
        ${offerHtml()}
        ${learnHtml(data.places.filter((p) => p.allowed !== false))}
        ${data.places
          .map((p) => `<div class="plan-project skills-place" data-skills-place="${esc(p.id)}"><div class="plan-project-head"><h3>${esc(p.label)}</h3><span class="tag">${p.skills.length}</span>${p.allowed === false ? '<span class="tag" title="The skill policy allows no changes here">read-only</span>' : p.via === 'pr' ? '<span class="tag" title="The skill policy makes changes here as pull requests">changes by pull request</span>' : ''}<span class="spacer"></span><span class="hint">${esc(p.dir)}</span></div>
            ${p.skills.map((s) => skillHtml(s, p)).join('') || '<p class="hint">No skills here.</p>'}</div>`)
          .join('')}
        <p class="hint">A skill is a folder with a SKILL.md: when to use it, and what to do. Claude Code offers yours to every agent and a project's to the agents in that project; an agent picks one up when the task fits its description. A project's skills are files in its repository: commit them for agents working in their own worktrees to get them. Sessions already open see a new skill after a restart.</p>
      </div>`;
  }

  const act = async (words, fn) => {
    busy = words;
    draw();
    try {
      await fn();
    } catch (e) {
      toast?.(e.message, 7000);
    }
    busy = null;
    draw();
  };

  async function openDraft(id) {
    try {
      draft = await api('GET', `/skills/drafts/${encodeURIComponent(id)}`);
      keep.place = null;
      keep.replace = Boolean(draft.check?.existing && !draft.check.existing.same);
    } catch (e) {
      toast?.(e.message, 5000);
    }
    draw();
  }

  async function sendLearn(form) {
    learn.note = form.note.value.trim();
    learn.name = form.skillname.value.trim();
    learn.place = form.place.value;
    const staged = [];
    try {
      for (const [i, f] of learn.files.entries()) {
        learn.sending = `Sending ${i + 1} of ${learn.files.length}…`;
        draw();
        const res = await fetch(`/api/skills/drafts/upload?name=${encodeURIComponent(f.name || `shot-${i + 1}.jpg`)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream', 'x-agentmgr': '1' }, body: f });
        const r = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`Could not send ${f.name}: ${r.error || `HTTP ${res.status}`}`);
        staged.push(r.path);
      }
      learn.sending = 'Starting…';
      draw();
      const d = await api('POST', '/skills/drafts', { files: staged, note: learn.note, name: learn.name, place: learn.place });
      Object.assign(learn, { files: [], note: '', name: '' });
      mediaDrafts = [d, ...mediaDrafts.filter((x) => x.id !== d.id)];
      toast?.('Drafting the skill: an agent is looking at the pictures', 4000);
    } catch (e) {
      toast?.(e.message, 7000);
    }
    learn.sending = null;
    draw();
  }

  body.addEventListener('submit', (e) => {
    if (e.target.matches('[data-learn-form]')) {
      e.preventDefault();
      return sendLearn(e.target);
    }
    if (e.target.matches('[data-draft-edit]')) {
      e.preventDefault();
      const f = e.target;
      return act('Saving…', async () => {
        draft = await api('PATCH', `/skills/drafts/${encodeURIComponent(draft.id)}`, { folder: f.folder.value, description: f.description.value, body: f.body.value });
        editing = false;
      });
    }
    if (!e.target.matches('[data-skills-form]')) return;
    e.preventDefault();
    drafts.repo = e.target.repo.value.trim();
    if (!drafts.repo) return toast?.('Give a repository: owner/name on GitHub, or an https git address', 4000);
    act('Looking…', async () => {
      offer = await api('POST', '/skills/preview', { repo: drafts.repo });
      drafts.picked = new Set(offer.skills.length === 1 ? [offer.skills[0].folder] : []);
    });
  });
  body.addEventListener('toggle', (e) => {
    if (e.target.matches?.('[data-learn-box]')) learn.open = e.target.open;
  }, true);
  body.addEventListener('change', (e) => {
    if (e.target.name === 'media' && e.target.type === 'file') {
      learn.files = [...e.target.files];
      const f = e.target.form;
      learn.note = f.note.value;
      learn.name = f.skillname.value;
      learn.place = f.place.value;
      return draw();
    }
    if (e.target.matches('[data-keep-place]')) return (keep.place = e.target.value);
    if (e.target.matches('[data-keep-refs]')) return (keep.references = e.target.checked);
    if (e.target.matches('[data-keep-replace]')) return (keep.replace = e.target.checked);
    if (e.target.matches('[data-give-agent]')) {
      keep.agent = e.target.value;
      return draw();
    }
    const pick = e.target.closest('[data-skill-pick]');
    if (pick) {
      pick.checked ? drafts.picked.add(pick.dataset.skillPick) : drafts.picked.delete(pick.dataset.skillPick);
      return draw();
    }
    if (e.target.matches('[data-skill-place]')) drafts.place = e.target.value;
  });
  body.addEventListener('input', (e) => {
    if (e.target.name === 'repo') drafts.repo = e.target.value;
  });
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-skills]')?.dataset.skills;
    if (b === 'close') return dialog.close();
    if (b === 'refresh') return load();
    if (b === 'history')
      return act('Loading…', async () => {
        history = await api('GET', '/skills/history?limit=200');
      });
    if (b === 'history-close') {
      history = null;
      return draw();
    }
    if (b === 'check-all')
      return act('Checking…', async () => {
        checks.clear();
        await api('POST', '/skills/check-all', {});
        data = await api('GET', '/skills');
      });
    if (b === 'back') {
      shown = null;
      return draw();
    }
    if (b === 'draft-back') {
      draft = null;
      editing = false;
      return load();
    }
    const dOpen = e.target.closest('[data-draft-open]');
    if (dOpen) return openDraft(dOpen.dataset.draftOpen);
    const dAct = e.target.closest('[data-draft-act]')?.dataset.draftAct;
    if (dAct && draft) {
      const at = `/skills/drafts/${encodeURIComponent(draft.id)}`;
      if (dAct === 'edit' || dAct === 'edit-cancel') {
        editing = dAct === 'edit';
        return draw();
      }
      if (dAct === 'again') return act('Starting…', async () => (draft = await api('POST', `${at}/again`, {})));
      if (dAct === 'drop') {
        if (!confirm('Put this draft away? Its pictures are deleted.')) return;
        return act('Putting away…', async () => {
          await api('DELETE', at);
          draft = null;
          await load({ quiet: true });
        });
      }
      if (dAct === 'add')
        return act('Adding…', async () => {
          const r = await api('POST', `${at}/add`, { place: keep.place ?? draft.place, replace: keep.replace, references: keep.references });
          draft = await api('GET', `/skills/drafts/${encodeURIComponent(draft.id)}`);
          toast?.(r.via === 'pr' ? `Pull request opened${r.pr ? `: ${r.pr}` : ''}` : `Added ${r.id}. Agents see it in sessions started from now on`, 6000);
        });
      if (dAct === 'give')
        return act('Giving…', async () => {
          const r = await api('POST', `${at}/give`, { agent: keep.agent });
          const name = agentsList().find((a) => a.id === keep.agent)?.name ?? 'the agent';
          toast?.(r.told ? `Given to ${name}, and it was told where the skill is` : `Given to ${name}: it gets the skill when it starts`, 5000);
          draft = r.draft ? { ...draft, ...r.draft } : draft;
        });
      if (dAct === 'new') {
        dialog.close();
        return newAgent?.(draft.folder, draft.skill?.description ?? '');
      }
    }
    const agent = e.target.closest('[data-skill-agent]');
    if (agent) {
      dialog.close();
      return openAgent?.(agent.dataset.skillAgent);
    }
    if (e.target.closest('[data-skill-cancel]')) {
      offer = null;
      return draw();
    }
    if (e.target.closest('[data-skill-install]')) {
      const names = [...drafts.picked];
      const again = offer.skills.filter((s) => drafts.picked.has(s.folder) && s.installedIn.includes(drafts.place)).map((s) => s.name);
      if (again.length && !confirm(`${again.join(', ')} ${again.length === 1 ? 'is' : 'are'} already there. Replace ${again.length === 1 ? 'it' : 'them'}?`)) return;
      return act('Adding…', async () => {
        const r = await api('POST', '/skills', { repo: offer.repo, names, place: drafts.place, replace: true });
        data = r;
        offer = null;
        drafts.repo = '';
        toast?.(`Added ${r.added.join(', ')}. Agents see ${r.added.length === 1 ? 'it' : 'them'} in sessions started from now on`, 5000);
      });
    }
    const show = e.target.closest('[data-skill-show]');
    if (show) {
      try {
        shown = await api('GET', `/skills/one?id=${encodeURIComponent(show.dataset.skillShow)}`);
      } catch (err) {
        toast?.(err.message, 5000);
      }
      return draw();
    }
    const fix = e.target.closest('[data-skill-fix]');
    if (fix)
      return act('Fixing…', async () => {
        const r = await api('POST', '/skills/fix', { id: fix.dataset.skillFix });
        data = await api('GET', '/skills');
        toast?.(`Put right: ${r.fixed.map((f) => `${f.ref} → ${f.to}`).join(', ')}`, 5000);
      });
    const check = e.target.closest('[data-skill-check]');
    if (check) {
      const id = check.dataset.skillCheck;
      return act('Checking…', async () => {
        checks.set(id, await api('POST', '/skills/check', { id }).catch((err) => ({ error: err.message })));
      });
    }
    const update = e.target.closest('[data-skill-update]');
    if (update) {
      const id = update.dataset.skillUpdate;
      const s = data.places.flatMap((p) => p.skills).find((x) => x.id === id);
      if (s?.edited && !confirm(`${s.name} was changed here since it was added. Updating replaces your changes. Update?`)) return;
      return act('Updating…', async () => {
        data = await api('POST', '/skills/update', { id });
        checks.delete(id);
        toast?.(data.via === 'pr' ? `Pull request opened${data.pr ? `: ${data.pr}` : ''}` : 'Updated', 5000);
      });
    }
    const remove = e.target.closest('[data-skill-remove]');
    if (remove) {
      const id = remove.dataset.skillRemove;
      const s = data.places.flatMap((p) => p.skills).find((x) => x.id === id);
      const viaPr = data.places.find((p) => p.id === s?.place)?.via === 'pr';
      if (!confirm(viaPr ? `Open a pull request that removes ${s?.name ?? 'this skill'}?` : `Remove ${s?.name ?? 'this skill'}? Its folder (${s?.dir ?? ''}) is deleted.`)) return;
      try {
        data = await api('DELETE', `/skills?id=${encodeURIComponent(id)}`);
        checks.delete(id);
        if (data.via === 'pr') toast?.(`Pull request opened${data.pr ? `: ${data.pr}` : ''}`, 5000);
      } catch (err) {
        toast?.(err.message, 6000);
      }
      return draw();
    }
  });

  function open() {
    if (dialog.open) return dialog.close();
    shown = null;
    history = null;
    draft = null;
    editing = false;
    dialog.showModal();
    draw();
    load();
  }
  // A draft changed (read, added, put away): the list again, and the one open if it is that one.
  async function changed(id) {
    if (!dialog.open) return;
    mediaDrafts = await api('GET', '/skills/drafts').catch(() => mediaDrafts);
    if (draft && (!id || draft.id === id) && !editing && !busy) {
      draft = await api('GET', `/skills/drafts/${encodeURIComponent(draft.id)}`).catch(() => null);
    }
    draw();
  }
  return { open, isOpen: () => dialog.open, changed };
}
