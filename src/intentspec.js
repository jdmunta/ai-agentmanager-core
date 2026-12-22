// Intent files: the Intent IR of "Software Design Plane L2" (github.com/jdmunta/software-design-plane-l2),
// attached to a request as YAML. The file states outcomes (capabilities, objectives, invariants, cost,
// policies) and leaves the technology open; the agent builds it, and for each id it records how it
// was shown. Only a run that can be repeated counts as shown: a command in its Proof (proof.js) that
// exited 0. The work merges only when every required id is shown, or when the person accepts it as
// it is, and with "auto_promote: false" in the file only the person merges it (landing.js).
//
// The language is not in the file (naming one is what the paper calls L1.5): it is chosen when the
// agent is started, Rust unless asked otherwise, and a project that already has one keeps its own.
//
// The language of a new project (Rust unless one is asked for) is decided here too, with or without an intent file.
// Everything here is pure apart from projectLanguage, which looks at a folder.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { L2_REPORT, l2Line } from './l2design.js';

export const EVIDENCE_FILE = 'EVIDENCE.md';
// Rattle only while it is turned on (rattle.js); the manager refuses it otherwise.
export const LANGUAGES = { rust: 'Rust', go: 'Go', typescript: 'TypeScript', rattle: 'Rattle' };
export const DEFAULT_LANGUAGE = 'rust';

const METRICS = ['availability', 'latency_p99_ms', 'latency_p50_ms', 'throughput_rps', 'error_rate', 'recovery_time_s'];
const COMPARATORS = ['<=', '>=', '=='];
const SEVERITIES = ['hard', 'soft'];
const POLICY_KINDS = ['promotion', 'blast_radius', 'approval', 'rollback', 'search_bound'];
const ARRIVALS = ['poisson', 'constant', 'bursty'];
const TOP = ['id', 'version', 'goal', 'description', 'capabilities', 'scale', 'slos', 'invariants', 'policies', 'cost', 'workload', 'preference'];
const MAX_BYTES = 200_000;

// Technology named in an intent: the paper's catalog of mechanisms, and the usual names for them.
const MECHANISMS = [
  'envoy_gateway', 'aws_alb', 'edge_worker', 'serverless_function', 'redis_cluster', 'managed_kv', 'postgres', 'embedded_config_replica',
  'distributed_token_bucket', 'local_token_bucket', 'vault_secrets', 'env_var_secrets', 'jwt_verifier', 'central_authz_service',
  'token_scoped_isolation', 'namespace_per_tenant', 'cell_per_tenant_group', 'streaming_audit_log', 'object_store_audit', 'db_audit_table',
  'no_cache', 'exact_match_cache', 'self_hosted_metrics', 'managed_observability',
];
const TECH = /\b(redis|kubernetes|k8s|postgres(?:ql)?|mysql|sqlite|mongodb|dynamodb|cassandra|kafka|rabbitmq|nats|docker|envoy|nginx|haproxy|prometheus|grafana|datadog|lambda|serverless|microservices?|graphql|grpc|golang|rust|typescript|javascript|node\.?js|python|java|kotlin|c\+\+|spring|django|rails|express|react|vault|aws|gcp|azure|terraform)\b/i;

const err = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Whether parsed YAML is meant as an intent file: a goal, and something it must do or meet. */
export const looksLikeIntent = (doc) => isMap(doc) && 'goal' in doc && ['scale', 'slos', 'invariants', 'capabilities'].some((k) => k in doc);

/**
 * Check a parsed intent against the paper's schema (l2/ir/intent.py). → { problems, warnings }:
 * problems stop it being used, all of them reported at once; warnings don't.
 */
export function validateIntent(doc) {
  const problems = [];
  const warnings = [];
  const bad = (where, what) => problems.push(`${where}: ${what}`);
  if (!isMap(doc)) return { problems: ['The file is not a YAML mapping'], warnings };
  const str = (v, where, { required = false } = {}) => {
    if (v === undefined || v === null) {
      if (required) bad(where, 'is required');
      return;
    }
    if (typeof v !== 'string' || !v.trim()) bad(where, 'must be text');
  };
  const num = (v, where, { required = false, min = null, max = null } = {}) => {
    if (v === undefined || v === null) {
      if (required) bad(where, 'is required');
      return;
    }
    if (!isNum(v)) return bad(where, 'must be a number');
    if (min !== null && v < min) bad(where, `must be at least ${min}`);
    if (max !== null && v > max) bad(where, `must be at most ${max}`);
  };
  const oneOf = (v, list, where) => {
    if (v !== undefined && !list.includes(v)) bad(where, `must be one of ${list.join(', ')}`);
  };
  const strList = (v, where) => {
    if (v === undefined || v === null) return;
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) bad(where, 'must be a list of names');
  };
  const list = (v, where) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) {
      bad(where, 'must be a list');
      return [];
    }
    return v;
  };
  const ids = new Map();
  const id = (v, where) => {
    if (typeof v !== 'string' || !v.trim()) return bad(`${where}.id`, 'is required');
    if (ids.has(v)) bad(`${where}.id`, `"${v}" is also the id of ${ids.get(v)}`);
    else ids.set(v, where);
  };

  str(doc.id, 'id', { required: true });
  if (typeof doc.id === 'string') ids.set(doc.id, 'the intent');
  if (doc.version !== undefined && !['string', 'number'].includes(typeof doc.version)) bad('version', 'must be text');
  str(doc.goal, 'goal', { required: true });
  str(doc.description, 'description');
  for (const k of Object.keys(doc)) if (!TOP.includes(k)) warnings.push(`"${k}" is not part of the intent schema and is left out`);

  list(doc.capabilities, 'capabilities').forEach((c, i) => {
    const w = `capabilities[${i}]`;
    if (!isMap(c)) return bad(w, 'must be a mapping');
    id(c.id, w);
    str(c.description, `${w}.description`, { required: true });
    if (c.on_request_path !== undefined && typeof c.on_request_path !== 'boolean') bad(`${w}.on_request_path`, 'must be true or false');
    strList(c.requires_properties, `${w}.requires_properties`);
  });

  if (!isMap(doc.scale)) bad('scale', doc.scale === undefined ? 'is required (sustained_rps at least)' : 'must be a mapping');
  else {
    num(doc.scale.sustained_rps, 'scale.sustained_rps', { required: true, min: 0 });
    num(doc.scale.peak_rps, 'scale.peak_rps', { min: 0 });
    if (doc.scale.tenants !== undefined && !(Number.isInteger(doc.scale.tenants) && doc.scale.tenants >= 1)) bad('scale.tenants', 'must be a whole number of 1 or more');
  }

  list(doc.slos, 'slos').forEach((s, i) => {
    const w = `slos[${i}]`;
    if (!isMap(s)) return bad(w, 'must be a mapping');
    id(s.id, w);
    if (s.metric === undefined) bad(`${w}.metric`, 'is required');
    oneOf(s.metric, METRICS, `${w}.metric`);
    if (s.comparator === undefined) bad(`${w}.comparator`, 'is required');
    oneOf(s.comparator, COMPARATORS, `${w}.comparator`);
    num(s.target, `${w}.target`, { required: true });
    if (s.unit !== undefined && typeof s.unit !== 'string') bad(`${w}.unit`, 'must be text');
    oneOf(s.severity, SEVERITIES, `${w}.severity`);
    if (s.rationale !== undefined && typeof s.rationale !== 'string') bad(`${w}.rationale`, 'must be text');
  });

  list(doc.invariants, 'invariants').forEach((v, i) => {
    const w = `invariants[${i}]`;
    if (!isMap(v)) return bad(w, 'must be a mapping');
    id(v.id, w);
    str(v.statement, `${w}.statement`, { required: true });
    strList(v.requires_properties, `${w}.requires_properties`);
    strList(v.forbids_properties, `${w}.forbids_properties`);
    oneOf(v.severity, SEVERITIES, `${w}.severity`);
    if (v.applies_to_data_class != null && typeof v.applies_to_data_class !== 'string') bad(`${w}.applies_to_data_class`, 'must be text');
  });

  list(doc.policies, 'policies').forEach((p, i) => {
    const w = `policies[${i}]`;
    if (!isMap(p)) return bad(w, 'must be a mapping');
    id(p.id, w);
    str(p.statement, `${w}.statement`, { required: true });
    if (p.kind === undefined) bad(`${w}.kind`, 'is required');
    oneOf(p.kind, POLICY_KINDS, `${w}.kind`);
    if (p.parameters !== undefined) {
      if (!isMap(p.parameters)) bad(`${w}.parameters`, 'must be a mapping');
      else for (const [k, x] of Object.entries(p.parameters)) if (!['number', 'string', 'boolean'].includes(typeof x)) bad(`${w}.parameters.${k}`, 'must be a number, text or true/false');
    }
  });

  if (doc.cost !== undefined) {
    if (!isMap(doc.cost)) bad('cost', 'must be a mapping');
    else {
      num(doc.cost.max_per_million_requests_usd, 'cost.max_per_million_requests_usd', { min: 0 });
      num(doc.cost.max_fixed_monthly_usd, 'cost.max_fixed_monthly_usd', { min: 0 });
      oneOf(doc.cost.severity, SEVERITIES, 'cost.severity');
    }
  }

  if (doc.workload !== undefined) {
    const wl = doc.workload;
    if (!isMap(wl)) bad('workload', 'must be a mapping');
    else {
      oneOf(wl.arrival, ARRIVALS, 'workload.arrival');
      for (const k of ['burst_factor', 'burst_duty_cycle', 'upstream_provider_p50_ms', 'upstream_provider_p99_ms']) num(wl[k], `workload.${k}`);
      const caps = new Set(list(doc.capabilities, 'capabilities').filter(isMap).map((c) => c.id));
      list(wl.classes, 'workload.classes').forEach((c, i) => {
        const w = `workload.classes[${i}]`;
        if (!isMap(c)) return bad(w, 'must be a mapping');
        str(c.capability_id, `${w}.capability_id`, { required: true });
        if (typeof c.capability_id === 'string' && caps.size && !caps.has(c.capability_id)) warnings.push(`${w} is for "${c.capability_id}", which is not one of the capabilities`);
        num(c.share, `${w}.share`, { required: true, min: 0, max: 1 });
        num(c.work_factor, `${w}.work_factor`);
        num(c.payload_kb, `${w}.payload_kb`);
      });
    }
  }

  if (doc.preference !== undefined) {
    if (!isMap(doc.preference)) bad('preference', 'must be a mapping of dimension to weight');
    else for (const [k, x] of Object.entries(doc.preference)) if (!isNum(x)) bad(`preference.${k}`, 'must be a number');
  }

  // Outcomes, not mechanisms: technology named anywhere in the values (the paper's L1.5).
  const named = new Set();
  const walk = (v) => {
    if (typeof v === 'string') {
      for (const m of MECHANISMS) if (v.toLowerCase().includes(m)) named.add(m);
      const t = TECH.exec(v);
      if (t) named.add(t[1].toLowerCase());
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (isMap(v)) Object.values(v).forEach(walk);
  };
  walk(doc);
  if (named.size) warnings.push(`It names technology (${[...named].slice(0, 6).join(', ')}): an intent states outcomes and leaves the technology to the design`);
  return { problems, warnings };
}

const sevOf = (x) => (x?.severity === 'soft' ? 'soft' : 'hard');
const fmt = (n) => (Math.abs(n) >= 1000 ? n.toLocaleString('en-US') : String(n));

/** What each SLO says, in words: "latency_p99_ms <= 500 ms". */
const sloText = (s) => `${s.metric} ${s.comparator} ${fmt(s.target)}${s.unit ? ` ${s.unit}` : ''}`;

/**
 * The ids the work is judged on: [{ id, kind, severity, required, text }]. Capabilities are
 * required: for code, a capability that is not built is not done (the paper's hard elements are
 * its hard objectives, invariants and cost). Soft ones are shown and do not stop a merge.
 */
export function elementsOf(doc) {
  const out = [];
  for (const c of doc.capabilities ?? []) out.push({ id: c.id, kind: 'capability', severity: 'hard', text: tidy(c.description) });
  for (const s of doc.slos ?? []) out.push({ id: s.id, kind: 'objective', severity: sevOf(s), text: sloText(s) + (s.rationale ? `: ${tidy(s.rationale)}` : '') });
  for (const v of doc.invariants ?? []) out.push({ id: v.id, kind: 'invariant', severity: sevOf(v), text: tidy(v.statement) + (v.applies_to_data_class ? ` (for ${v.applies_to_data_class} data, before it leaves)` : '') });
  const c = doc.cost;
  if (c && (isNum(c.max_per_million_requests_usd) || isNum(c.max_fixed_monthly_usd))) {
    const parts = [isNum(c.max_per_million_requests_usd) ? `at most $${fmt(c.max_per_million_requests_usd)} per million requests` : '', isNum(c.max_fixed_monthly_usd) ? `at most $${fmt(c.max_fixed_monthly_usd)} a month fixed` : ''].filter(Boolean);
    out.push({ id: 'cost_envelope', kind: 'cost', severity: sevOf(c), text: `Cost: ${parts.join(', ')}` });
  }
  return out.map((e) => ({ ...e, required: e.severity === 'hard' }));
}

/** Whether the file lets the work merge without a person (a promotion policy's auto_promote). */
const unattendedOk = (doc) => !(doc.policies ?? []).some((p) => p.kind === 'promotion' && p.parameters?.auto_promote === false);

/**
 * An intent file's text as what an agent keeps: { file, id, version, goal, elements, policies,
 * context, unattended, warnings }. Throws 400 with every problem when it does not follow the schema.
 */
export function readIntent(text, file = 'intent.yaml') {
  if (Buffer.byteLength(String(text ?? '')) > MAX_BYTES) throw err(400, `${file}: an intent file is at most ${MAX_BYTES / 1000} KB`);
  let doc;
  try {
    doc = YAML.parse(String(text ?? ''));
  } catch (e) {
    throw err(400, `${file} is not valid YAML: ${tidy(e.message).slice(0, 200)}`);
  }
  const { problems, warnings } = validateIntent(doc);
  if (problems.length) throw err(400, `${file} does not follow the intent schema: ${problems.slice(0, 12).join('; ')}${problems.length > 12 ? `; and ${problems.length - 12} more` : ''}`, { problems });
  const sc = doc.scale;
  const wl = doc.workload;
  const context = [
    `Scale: ${fmt(sc.sustained_rps)} requests a second sustained${isNum(sc.peak_rps) ? `, ${fmt(sc.peak_rps)} at peak` : ''}${sc.tenants ? `, ${fmt(sc.tenants)} tenant${sc.tenants === 1 ? '' : 's'}` : ''}.`,
    wl?.classes?.length ? `Workload: ${wl.arrival ?? 'poisson'} arrivals; ${wl.classes.map((c) => `${Math.round(c.share * 100)}% ${c.capability_id}`).join(', ')}.` : '',
    doc.preference && Object.keys(doc.preference).length
      ? `When goals pull against each other, weigh them in this order: ${Object.entries(doc.preference).sort((a, b) => b[1] - a[1]).map(([k]) => k).join(', ')}.`
      : '',
  ].filter(Boolean);
  return {
    file: path.basename(file),
    id: doc.id,
    version: String(doc.version ?? '1.0'),
    goal: tidy(doc.goal),
    description: tidy(doc.description).slice(0, 1500),
    elements: elementsOf(doc),
    policies: (doc.policies ?? []).map((p) => ({ id: p.id, kind: p.kind, statement: tidy(p.statement) })),
    context,
    unattended: unattendedOk(doc),
    warnings,
  };
}

/**
 * The intent among an agent's attachments: the first YAML file that is meant as one. [name, text]
 * pairs; → the spec, or null when none is. One that is meant as an intent but breaks the schema throws.
 */
export function intentAmong(files) {
  return intentFileAmong(files)?.spec ?? null;
}

/** intentAmong, with the file's text: { spec, text, name }, or null. */
export function intentFileAmong(files) {
  for (const [name, text] of files) {
    if (!/\.ya?ml$/i.test(name)) continue;
    let doc;
    try {
      doc = YAML.parse(String(text ?? ''));
    } catch {
      continue; // not YAML after all: an ordinary attachment
    }
    if (looksLikeIntent(doc)) return { spec: readIntent(text, name), text: String(text), name };
  }
  return null;
}

/** The language a request asked for: a key of LANGUAGES, or null for the default. */
export function cleanLanguage(v) {
  if (v == null || v === '') return null;
  const k = String(v).toLowerCase().replace(/^ts$/, 'typescript').replace(/^golang$/, 'go');
  if (!Object.hasOwn(LANGUAGES, k)) throw err(400, `language must be one of ${Object.keys(LANGUAGES).filter((l) => l !== 'rattle').join(', ')} (or rattle, when it is on: agentmgr rattle on)`);
  return k;
}

const MARKERS = [
  ['Cargo.toml', 'Rust'],
  ['go.mod', 'Go'],
  ['tsconfig.json', 'TypeScript'],
  ['package.json', 'JavaScript or TypeScript'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['pom.xml', 'Java'],
  ['build.gradle', 'Java or Kotlin'],
  ['build.gradle.kts', 'Kotlin'],
  ['Gemfile', 'Ruby'],
  ['composer.json', 'PHP'],
  ['mix.exs', 'Elixir'],
  ['Package.swift', 'Swift'],
  ['CMakeLists.txt', 'C or C++'],
];

// For a project with none of those: its source files, by extension.
const SOURCES = {
  rs: 'Rust', go: 'Go', ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', py: 'Python', ipynb: 'Python',
  java: 'Java', kt: 'Kotlin', scala: 'Scala', rb: 'Ruby', php: 'PHP', ex: 'Elixir', exs: 'Elixir', swift: 'Swift', c: 'C or C++', h: 'C or C++', cc: 'C or C++', cpp: 'C or C++', hpp: 'C or C++',
  cs: 'C#', fs: 'F#', m: 'Objective-C', lua: 'Lua', pl: 'Perl', r: 'R', jl: 'Julia', dart: 'Dart', zig: 'Zig', hs: 'Haskell', clj: 'Clojure', erl: 'Erlang', sh: 'shell scripts', html: 'HTML', css: 'HTML', vue: 'JavaScript', svelte: 'JavaScript',
};
const SKIP = new Set(['node_modules', 'target', 'vendor', 'dist', 'build', 'venv', '__pycache__']);

/** The language a project already uses (the files at its root, else most of its source files), or null for a new one: no code yet. */
export function projectLanguage(dir) {
  if (!dir) return null;
  const marked = (names) => MARKERS.find(([f]) => names.has(f))?.[1] ?? ([...names].some((n) => /\.csproj$|\.sln$/.test(n)) ? 'C#' : null);
  const count = {};
  let level = [dir];
  let seen = 0;
  // Level by level, so a marker near the top wins; a few folders deep and 3000 names are enough to know.
  for (let depth = 0; depth < 5 && level.length && seen < 3000; depth++) {
    const next = [];
    for (const d of level) {
      if (seen >= 3000) break;
      let entries;
      try {
        entries = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        continue;
      }
      const lang = marked(new Set(entries.map((e) => e.name)));
      if (lang) return lang;
      seen += entries.length;
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        if (e.isDirectory()) {
          if (!SKIP.has(e.name)) next.push(path.join(d, e.name));
        } else {
          const l = SOURCES[/\.([a-z]+)$/i.exec(e.name)?.[1]?.toLowerCase()];
          if (l) count[l] = (count[l] ?? 0) + 1;
        }
      }
    }
    level = next;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Which language to build in, and why. `asked`: a key of LANGUAGES or null; `existing`: projectLanguage. */
export function languageFor(asked, existing) {
  if (asked && existing && !existing.includes(LANGUAGES[asked])) return { language: LANGUAGES[asked], why: `asked for, though the project is in ${existing}: add to it in ${LANGUAGES[asked]} only where that fits, and say how they work together` };
  if (asked) return { language: LANGUAGES[asked], why: 'asked for' };
  if (existing) return { language: existing, why: 'the project is already in it' };
  return { language: LANGUAGES[DEFAULT_LANGUAGE], why: 'the default for a new project, as none was asked for', byDefault: true };
}

const UNLESS = 'If the request itself names another language, use that. Where a part can only run in another one (a web page\'s own scripts, a phone app, a plugin), write that part in it, and say so.';

/**
 * The language, for an agent without an intent file: null when the project has one and none was asked for
 * (it follows the code that is there).
 */
export function languagePrompt(asked, existing) {
  if (!asked && existing) return null;
  const l = languageFor(asked, existing);
  return l.byDefault
    ? `This project is new: it has no code yet. If the work needs a program, write it in ${l.language}, the default for new projects. ${UNLESS}`
    : `If the work needs a program, write it in ${l.language} (${l.why}).`;
}

const LEVEL = { hard: 'required', soft: 'soft' };

/**
 * The agent's instructions. `builder`: it builds and keeps the evidence (else it reads and checks
 * against the ids, as a member of a team that is not the one changing the code).
 */
export function intentPrompt(spec, { file, language, builder = true }) {
  const ids = spec.elements.map((e) => `- ${e.id} (${e.kind}, ${LEVEL[e.severity]}): ${e.text}`).join('\n');
  const head =
    `This work has an intent file (Software Design Plane L2): ${spec.file}, "${spec.goal}". It states outcomes and leaves the technology open; ` +
    'it is the user\'s, so never change it. The work is judged on these ids:\n' + ids +
    (spec.context.length ? `\n${spec.context.join('\n')}` : '') +
    (spec.policies.length ? `\nPolicies:\n${spec.policies.map((p) => `- ${p.id} (${p.kind}): ${p.statement}`).join('\n')}` : '');
  if (!builder) return `${head}\nCheck the work against these ids, and name the ids each of your points is about.`;
  const lang = language ? `\nBuild it in ${language.language} (${language.why}).${language.byDefault ? ` ${UNLESS}` : ''}` : '';
  return (
    `${head}${lang}\n` +
    `Keep the evidence for each id in ${file} (Markdown), next to your brief, one section per id:\n` +
    '## <id>\n' +
    'Status: shown | not shown | violated\n' +
    'Method: test | measurement | static check | estimate\n' +
    'Result: <what was found, with the number where there is one, e.g. "p99 12 ms at 10,000 requests a second">\n' +
    'A test, a measurement or a static check counts only with a command in your proof file whose section title starts with the id ' +
    '(e.g. "## slo_gateway_p99 load test"; a run that shows several ids names them all: "## slo_gateway_p99, slo_error_rate load test"), with its exit code and real output. An estimate is reasoning, not a demonstration: say so rather than call it shown. ' +
    'Write "violated" when a run shows the id is not met, and "not shown" for what you could not show on this computer (four nines of availability, for one): ' +
    'that is a finding, not a failure. The user decides on what is not shown; nothing merges before every required id is shown or the user accepts it.'
  );
}

/** EVIDENCE.md as { id: { status, method, result } }. Statuses: shown, not_shown, violated. */
export function parseEvidence(markdown) {
  const parts = String(markdown ?? '').split(/^##\s+(.+?)\s*#*\s*$/m);
  const out = {};
  for (let i = 1; i < parts.length; i += 2) {
    const key = /^`?([A-Za-z0-9_.-]+)`?/.exec(parts[i].trim())?.[1];
    if (!key || out[key]) continue;
    const body = parts[i + 1] ?? '';
    const field = (name) => tidy(new RegExp(`^\\s*[-*]?\\s*\\**${name}\\**\\s*:\\s*\\**\\s*(.*)$`, 'im').exec(body)?.[1]?.replace(/\*\*/g, ''));
    const s = field('status').toLowerCase();
    const m = field('method').toLowerCase();
    out[key] = {
      status: /violat|fail/.test(s) ? 'violated' : /not\s*shown|unshown|unknown|not\s*demonstrated/.test(s) ? 'not_shown' : /shown|demonstrated|met|pass/.test(s) ? 'shown' : 'not_shown',
      method: /static/.test(m) ? 'static check' : /measure|bench|load/.test(m) ? 'measurement' : /test/.test(m) ? 'test' : /estimat|judg|reason|analy|model/.test(m) ? 'estimate' : m ? 'estimate' : 'none',
      result: field('result').slice(0, 400),
    };
  }
  return out;
}

export const STATE_LABEL = { shown: 'Shown', estimated: 'Estimate only', unrecorded: 'No recorded run', violated: 'Violated', not_shown: 'Not shown', accepted: 'Accepted by you' };

/**
 * Each id with where it stands: shown (with a run in the proof that exited 0), estimated, unrecorded
 * (a run is claimed that the proof does not have, or it failed), violated, not_shown; and `accepted`
 * when the person took it as it is. `proof`: parseProof's entries.
 */
export function evidenceOf(spec, evidence = {}, proof = [], accepted = null) {
  // Proof titles lose their Markdown marks (proof.js drops _ * `): ids are compared the same way.
  const bare = (x) => String(x).replace(/[*_`]/g, '').toLowerCase();
  // One run can show several ids: any of them named in its title, as a word.
  const okRuns = (id) => proof.filter((p) => p.command && bare(p.title).split(/[^a-z0-9]+/).includes(bare(id)));
  return spec.elements.map((e) => {
    const ev = evidence[e.id];
    const runs = okRuns(e.id);
    let state;
    if (!ev) state = 'not_shown';
    else if (ev.status === 'violated') state = 'violated';
    else if (ev.status !== 'shown') state = 'not_shown';
    else if (ev.method === 'estimate' || ev.method === 'none') state = 'estimated';
    else state = runs.some((r) => r.exit === 0) ? 'shown' : 'unrecorded';
    const run = runs.find((r) => r.exit === 0) ?? runs[0] ?? null;
    const took = state !== 'shown' && e.required && accepted?.ids?.includes(e.id);
    return { ...e, state: took ? 'accepted' : state, found: state, method: ev?.method ?? 'none', result: ev?.result ?? '', command: run?.command ?? null, exit: run?.exit ?? null };
  });
}

/** Whether it may merge: { ok, missing (required ids not shown), unattended }. */
export function gateOf(spec, rows) {
  const missing = rows.filter((r) => r.required && !['shown', 'accepted'].includes(r.state)).map((r) => r.id);
  return { ok: !missing.length, missing, unattended: spec.unattended };
}

export function countsOf(rows) {
  const req = rows.filter((r) => r.required);
  return { required: req.length, shown: req.filter((r) => r.state === 'shown').length, accepted: req.filter((r) => r.state === 'accepted').length, violated: rows.filter((r) => r.state === 'violated').length, total: rows.length };
}

/** "5 of 8 required shown, 1 violated". */
export function countsLine(c) {
  return [`${c.shown} of ${c.required} required shown`, c.accepted ? `${c.accepted} accepted by you` : '', c.violated ? `${c.violated} violated` : ''].filter(Boolean).join(', ');
}

const MARK = { shown: '✅', estimated: '≈', unrecorded: '❔', violated: '❌', not_shown: '⏳', accepted: '☑️' };

/** The intent of an agent as Markdown (the CLI prints it). `v`: Manager.intentOf. */
export function intentMarkdown(v, name) {
  const out = [`# Intent: ${name}`, '', `${v.file} · ${v.goal}`, `Language: ${v.language?.language ?? '—'}${v.language ? ` (${v.language.why})` : ''}`, `${countsLine(v.counts)}${v.gate.ok ? '' : `. Not merged until shown or accepted: ${v.gate.missing.join(', ')}`}`, ''];
  if (!v.unattended) out.push('Only you merge it: the file says auto_promote: false.', '');
  // What your l2 decided for it before it started (l2design.js).
  if (v.l2) out.push(v.l2.pending ? 'l2: still to run' : `l2: ${l2Line(v.l2)}${v.l2.ok ? ` (its record: ${L2_REPORT} next to the brief)` : ''}`, '');
  for (const r of v.rows) out.push(`- ${MARK[r.state]} **${r.id}** (${r.kind}${r.required ? '' : ', soft'}) ${r.text}\n  ${STATE_LABEL[r.state]}${r.method !== 'none' ? ` · ${r.method}` : ''}${r.result ? `: ${r.result}` : ''}${r.command ? `\n  \`${r.command}\` (exit ${r.exit})` : ''}`);
  if (v.warnings.length) out.push('', ...v.warnings.map((w) => `Note: ${w}`));
  return [...out, ''].join('\n');
}
