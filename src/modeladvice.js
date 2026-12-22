// Models scan, part two: what each model found in a repository (modelscan.js) costs, and what
// would cost less for the same job.
//   prices   - looked up on the providers' own pricing pages (one call with web search), for the
//              models found and the cheaper models of the same kind each provider offers; each
//              price keeps its source and the day it was checked, and is reused for a week.
//              Claude's list prices (Anthropic's, as of PRICES_AS_OF) are the starting point.
//   advice   - one read-only pass over the repository: for each place a model is used, what the
//              call does, and keep it, switch to a cheaper model, or call it more cheaply (batch,
//              prompt caching, a lower token cap), with the risk and how to check it first.
// Savings are worked out here from the looked-up prices, never taken from the model's words; a
// model whose price could not be found says so instead of a guess.
import fs from 'node:fs';
import path from 'node:path';

export const PRICES_AS_OF = '2026-12-22';
const WEEK = 7 * 86400_000;
const err = (status, message) => Object.assign(new Error(message), { status });

/** Anthropic's list prices per 1M tokens (input, output), first-party API, as of PRICES_AS_OF. */
export const CLAUDE_PRICES = {
  'claude-fable-5-2': [8, 40],
  'claude-fable-5-1': [10, 50],
  'claude-fable-5': [10, 50],
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-opus-4-7': [5, 25],
  'claude-opus-4-6': [5, 25],
  'claude-opus-4-5': [5, 25],
  'claude-sonnet-5-6': [2, 10],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-4-6': [3, 15],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-haiku-4-5': [1, 5],
};
const CLAUDE_SOURCE = 'https://platform.claude.com/docs/en/about-claude/pricing';

/** The Claude models offered under the Model boxes, newest of each family; Claude Code takes the id or the alias. */
export const CLAUDE_PICKS = [
  { id: 'claude-opus-5-6', name: 'Opus 5.6' },
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5' },
];
const ALIASES = [
  { id: 'opus', name: 'Latest Opus in your Claude Code' },
  { id: 'sonnet', name: 'Latest Sonnet in your Claude Code' },
  { id: 'haiku', name: 'Latest Haiku in your Claude Code' },
];

/** The list for the Model boxes: each pick with its price per 1M tokens, then the aliases. */
export function claudeModelChoices() {
  const money = (n) => `$${n < 1 ? n.toFixed(2) : n}`;
  return {
    asOf: PRICES_AS_OF,
    source: CLAUDE_SOURCE,
    models: [
      ...CLAUDE_PICKS.map(({ id, name }) => ({ id, label: `${name}, ${money(CLAUDE_PRICES[id][0])} in / ${money(CLAUDE_PRICES[id][1])} out per 1M tokens` })),
      ...ALIASES.map(({ id, name }) => ({ id, label: name })),
    ],
  };
}

/** A model's name without a provider prefix or date, to match prices: "us.anthropic.claude-opus-4-8-v1:0" -> "claude-opus-4-8". */
export function baseName(model) {
  return String(model)
    .toLowerCase()
    .replace(/^(models\/|(us|eu|apac)\.anthropic\.|anthropic\.)/, '')
    .replace(/(-v\d+:\d+|@\d+)$/, '')
    .replace(/-20\d{6}$/, '');
}

/** Price per 1M tokens for a mix of input and output: embeddings are input only; chat assumes `ratio` input tokens per output token. */
export function blended(p, kind, ratio = 3) {
  if (!p || !Number.isFinite(p.input)) return null;
  if (kind === 'embedding' || !Number.isFinite(p.output)) return p.input;
  return (p.input * ratio + p.output) / (ratio + 1);
}

/** Prices kept between scans: <home>/model-prices.json. */
export class PriceBook {
  constructor({ home, now = () => Date.now() }) {
    this.file = path.join(home, 'model-prices.json');
    this.now = now;
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = { models: {} };
    }
    this.data.models ??= {};
  }

  /** A model's price: looked up this week, else Anthropic's list for Claude, else null. */
  get(model) {
    const key = baseName(model);
    const kept = this.data.models[key];
    if (kept && Number.isFinite(kept.input)) return { ...kept, fresh: this.now() - Date.parse(kept.checkedAt) < WEEK };
    const c = CLAUDE_PRICES[key];
    return c ? { model: key, provider: 'anthropic', input: c[0], output: c[1], url: CLAUDE_SOURCE, asOf: PRICES_AS_OF, checkedAt: null, fresh: false } : null;
  }

  needsLookup(model) {
    const p = this.get(model);
    return !p || !p.fresh;
  }

  put(rows) {
    for (const r of rows) {
      const key = baseName(r.model);
      if (!key || !(r.input >= 0)) continue;
      this.data.models[key] = { model: key, provider: r.provider ?? null, kind: r.kind ?? null, input: r.input, output: Number.isFinite(r.output) ? r.output : null, url: r.url ?? null, notes: r.notes ?? null, asOf: r.asOf ?? null, checkedAt: new Date(this.now()).toISOString() };
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
  }
}

/** The prompt for the price lookup: the models found, and the cheaper ones of the same kind. */
export function pricePrompt(models, { today }) {
  return [
    `Today is ${today}. Look up current list prices on the providers' own official pricing pages (search the web, then open the pricing page; do not rely on memory or third-party lists).`,
    'For each model below, give its price per 1M tokens for input and output (embedding models: input only) on the provider it is used through, the pricing page URL, and the date or version the page shows if any. A model that is deprecated or retired: say so in notes, with its replacement.',
    'Then, for each model, list up to three cheaper current models from the same provider (and, for embeddings or open models, a well-known cheaper option) that could do the same kind of job, with their prices and URLs. Only models you found on a pricing page.',
    `<models>\n${models.map((m) => `- ${m.model} (${m.kind}, via ${m.provider})`).join('\n')}\n</models>`,
    'Reply with JSON only: {"prices": [{"model": "<exact id>", "provider": "<provider>", "kind": "chat|embedding|rerank|audio|image", "input": <USD per 1M input tokens>, "output": <USD per 1M output tokens or null>, "url": "<pricing page>", "asOf": "<date shown or empty>", "notes": "<deprecations, batch or caching discounts, tiers>"}], "alternatives": [{"for": "<model id>", "model": "<cheaper model id>", "provider": "...", "kind": "...", "input": <number>, "output": <number or null>, "url": "...", "why": "<what it is good for>"}]}',
  ].join('\n\n');
}

/** The prompt for the advice: each place a model is used, read in the repository. */
export function advicePrompt(scan, priced) {
  const sites = scan.models
    .filter((m) => !m.onlyTests)
    .slice(0, 30)
    .map((m) => `- ${m.model} (${m.kind}, via ${m.provider}), ${m.uses} use${m.uses === 1 ? '' : 's'}: ${m.sites.filter((s) => !s.test).slice(0, 6).map((s) => `${s.file}:${s.line}`).join(', ')}`)
    .join('\n');
  const prices = priced.map((p) => `- ${p.model}: $${p.input} in${p.output !== null && p.output !== undefined ? ` / $${p.output} out` : ''} per 1M tokens (${p.provider ?? 'provider unknown'}${p.why ? `; ${p.why}` : ''})`).join('\n');
  return [
    "You review how a software repository uses AI models, to cut what they cost without making the product worse. Read the code at each place below (the call, its prompt, what is done with the result, whether it runs in a loop, per request or in a batch job) and judge what each call actually needs.",
    'For each place: say what the call does (the task), how often it likely runs, and one verdict: keep (it needs this model; say why), switch (a cheaper model from the price list does this job; name it), or optimize (same model, cheaper call: the Batch API for work that can wait, prompt caching for a long repeated prompt, a lower max_tokens, fewer calls). Name the risk of each change and how to check it before switching (a small comparison on real inputs). For embeddings, a switch means re-embedding everything already stored: say so.',
    'Only suggest models that are in the price list below, by their exact id. Do not invent prices or savings; they are worked out from the list. Be concrete (file:line) and brief.',
    `<uses>\n${sites || '(none outside tests)'}\n</uses>`,
    `<price_list>\n${prices || '(no prices found)'}\n</price_list>`,
    scan.envModels.length ? `<models_from_settings>\n${scan.envModels.slice(0, 20).map((e) => `- ${e.name} read at ${e.file}:${e.line}`).join('\n')}\n</models_from_settings>` : '',
    'Reply with JSON only: {"sites": [{"model": "<model used>", "where": "<file:line>", "task": "<what the call does>", "volume": "<how often it runs>", "verdict": "keep|switch|optimize", "to": "<cheaper model id, for switch>", "how": "<the change, for optimize>", "why": "<the reason>", "risk": "<what could get worse>", "check": "<how to check before switching>"}], "summary": "<two or three sentences>"}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A Models scan's report as Markdown. */
const sentence = (t) => {
  const x = String(t ?? '').trim().replace(/[.\s]+$/, '');
  return x ? `${x}.` : '';
};
const clipNote = (t, n = 140) => {
  const x = String(t ?? '').replace(/\s+/g, ' ').trim();
  return x.length > n ? `${x.slice(0, n - 1)}…` : x;
};

export function modelsMarkdown(r) {
  const money = (n) => (n === null || n === undefined ? '?' : `$${Number(Number(n).toFixed(4))}`);
  const price = (p) => (p ? `${money(p.input)} in${p.output !== null && p.output !== undefined ? ` / ${money(p.output)} out` : ''}` : 'price unknown');
  const lines = [`# Models used in ${r.repo}`, '', `${r.models.length} model${r.models.length === 1 ? '' : 's'} in ${r.files} files${r.truncated ? ' (stopped at 400 uses)' : ''}. Prices per 1M tokens, checked on the providers' pricing pages ${r.pricesCheckedAt ? r.pricesCheckedAt.slice(0, 10) : '(not checked)'}.`, ''];
  lines.push('| Model | Kind | Provider | Price | Used |', '|---|---|---|---|---|');
  for (const m of r.models) lines.push(`| ${m.model} | ${m.kind} | ${m.provider} | ${price(m.price)}${m.price?.notes ? ` (${clipNote(m.price.notes)})` : ''} | ${m.uses}× in ${m.files.length} file${m.files.length === 1 ? '' : 's'}${m.onlyTests ? ', tests only' : ''} |`);
  if (r.sdks.length) lines.push('', `AI SDKs and frameworks: ${r.sdks.map((s) => `${s.sdk} (${s.files.length} file${s.files.length === 1 ? '' : 's'})`).join(', ')}.`);
  if (r.envModels.length) lines.push('', `Models chosen from settings at run time: ${[...new Set(r.envModels.map((e) => e.name))].join(', ')}.`);
  if (r.advice?.length) {
    lines.push('', '## Suggestions', '');
    for (const a of r.advice) {
      const head = a.verdict === 'switch' ? `Switch ${a.model} → ${a.to}${a.savings !== null ? ` (about ${a.savings}% less)` : ''}` : a.verdict === 'optimize' ? `Cheaper calls to ${a.model}` : `Keep ${a.model}`;
      lines.push(`- **${head}** at \`${a.where}\`: ${sentence(`${a.task}${a.volume ? ` (${String(a.volume).replace(/[.\s]+$/, '')})` : ''}`)} ${sentence(a.why)}${a.how ? ` How: ${sentence(a.how)}` : ''}${a.risk ? ` Risk: ${sentence(a.risk)}` : ''}${a.check ? ` Check first: ${sentence(a.check)}` : ''}`);
    }
  }
  if (r.summary) lines.push('', r.summary);
  if (r.alternatives?.length) {
    lines.push('', '## Cheaper models the providers list', '', '| Instead of | Model | Price | Good for |', '|---|---|---|---|');
    for (const x of r.alternatives) lines.push(`| ${x.for} | ${x.model} | ${price(x)} | ${clipNote(x.why)} |`);
  }
  const sources = [...new Set([...r.models.map((m) => m.price?.url), ...(r.alternatives ?? []).map((x) => x.url)].filter(Boolean))];
  if (sources.length) lines.push('', `Sources: ${sources.join(' · ')}`);
  lines.push('', 'Savings are list prices for the same tokens (3 input tokens per output token for chat). Check a cheaper model on real inputs before switching; for embeddings, switching means re-embedding what is stored.');
  return lines.join('\n');
}

/**
 * Runs the whole scan for an agent's repository: { status, repo, files, models (each with its
 * price), sdks, envModels, alternatives, advice, summary, pricesCheckedAt, markdown }.
 *   scan(dir)          modelscan.scanModels
 *   webShot(prompt)    a one-shot call that may search the web (prices)
 *   repoShot(prompt)   a one-shot call that may read the repository (advice)
 */
export async function modelsReport(agent, { scan, webShot, repoShot, parse, book, today = new Date().toISOString().slice(0, 10), advise = true, repoName = null }) {
  if (!agent.workdir) throw err(409, 'The agent has no folder to scan yet');
  const s = await scan(agent.workdir);
  const out = { status: 'done', repo: repoName ?? path.basename(agent.workdir), files: s.files, models: s.models, sdks: s.sdks, envModels: s.envModels, truncated: s.truncated, alternatives: [], advice: [], summary: null, pricesCheckedAt: null, notes: [] };
  if (!s.models.length) {
    out.summary = s.sdks.length || s.envModels.length ? 'No model names in the code: the models are chosen at run time (see the settings above), so there is nothing to price here. Set them in an .env.example or config file to have them scanned.' : 'No AI models found in this repository.';
    out.markdown = modelsMarkdown(out);
    return out;
  }
  // Prices: looked up for what this week's book doesn't have, plus the cheaper ones.
  if (advise) {
    const stale = s.models.filter((m) => !m.onlyTests && book.needsLookup(m.model)).slice(0, 25);
    let alternatives = [];
    try {
      const reply = parse(await webShot(pricePrompt(stale.length ? stale : s.models.slice(0, 25), { today })));
      const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
      const rows = (Array.isArray(reply?.prices) ? reply.prices : []).map((p) => ({ ...p, input: num(p.input), output: num(p.output) })).filter((p) => p.model && p.input >= 0);
      alternatives = (Array.isArray(reply?.alternatives) ? reply.alternatives : []).map((a) => ({ ...a, input: num(a.input), output: num(a.output) })).filter((a) => a.model && a.input >= 0);
      book.put([...rows, ...alternatives]);
      out.pricesCheckedAt = new Date().toISOString();
    } catch (e) {
      out.notes.push(`Prices could not be checked on the providers' pages (${e.message}); the last ones kept are shown.`);
    }
    const usedHere = new Set(s.models.map((m) => baseName(m.model)));
    out.alternatives = alternatives.filter((x) => usedHere.has(baseName(x.for))).slice(0, 40);
  }
  out.models = s.models.map((m) => ({ ...m, price: book.get(m.model) }));
  if (!out.pricesCheckedAt) out.pricesCheckedAt = out.models.map((m) => m.price?.checkedAt).filter(Boolean).sort().at(-1) ?? null;
  if (!advise) {
    out.markdown = modelsMarkdown(out);
    return out;
  }
  // Advice, with savings worked out here from the prices.
  const priced = [...out.models.filter((m) => m.price).map((m) => ({ ...m.price, model: m.model })), ...out.alternatives];
  try {
    const reply = parse(await repoShot(advicePrompt(s, priced)));
    const kinds = new Map(out.models.map((m) => [baseName(m.model), m.kind]));
    // Only about models found in the repository ("a / b" names several): nothing invented.
    const found = new Set(out.models.map((m) => baseName(m.model)));
    const ours = (a) => String(a?.model ?? '').split(/\s*[/,]\s*/).some((x) => found.has(baseName(x)));
    out.advice = (Array.isArray(reply?.sites) ? reply.sites : []).filter(ours).slice(0, 40).map((a, i) => {
      const from = book.get(a.model);
      const to = a.verdict === 'switch' && a.to ? book.get(a.to) : null;
      const kind = kinds.get(baseName(a.model)) ?? 'chat';
      const before = blended(from, kind);
      const after = blended(to, kind);
      return {
        id: `s${i + 1}`,
        model: String(a.model ?? ''),
        where: String(a.where ?? ''),
        task: String(a.task ?? ''),
        volume: String(a.volume ?? ''),
        verdict: ['keep', 'switch', 'optimize'].includes(a.verdict) ? a.verdict : 'keep',
        to: a.verdict === 'switch' ? String(a.to ?? '') || null : null,
        toPriced: Boolean(to),
        how: String(a.how ?? ''),
        why: String(a.why ?? ''),
        risk: String(a.risk ?? ''),
        check: String(a.check ?? ''),
        savings: before && after !== null && after < before ? Math.round((1 - after / before) * 100) : null,
      };
    });
    out.summary = String(reply?.summary ?? '').trim() || null;
  } catch (e) {
    out.notes.push(`The suggestions could not be made (${e.message}); the models and prices are listed.`);
  }
  out.markdown = modelsMarkdown(out);
  return out;
}

/** The message that hands the chosen suggestions to the agent. */
export function suggestionsMessage(r, ids = null) {
  const picked = r.advice.filter((a) => a.verdict !== 'keep' && (!ids || ids.includes(a.id)));
  return `A models scan of this repository suggests these changes to cut AI costs:\n${picked.map((a) => `- ${a.verdict === 'switch' ? `Switch ${a.model} to ${a.to}` : `Call ${a.model} more cheaply: ${a.how}`} at ${a.where} (${a.task}).${a.risk ? ` Risk: ${a.risk}.` : ''} Before changing it, check: ${a.check || 'compare the outputs on a few real inputs'}.`).join('\n')}\nMake each change only if the check shows the results stay as good; say what you found for each.`;
}
