// Untested features: of the features a change touches, those no test reaches. A test reaches a
// feature when it calls one of its routes (by path, as fetch, supertest or a test client would), or
// names one of the functions it goes through together with the file that holds it (an import of
// it). Read from the tests' text, so a test that reaches it some other way is not seen: a hint for
// the reviewer, not a coverage number.

import { featureFlow } from './flows.js';
import { isTest } from './logical.js';

/** A route label "GET /api/items/*" -> the literal start of its path to look for: "/api/items/". */
export function routeProbe(label) {
  const p = String(label ?? '').split(' ').pop() ?? '';
  const cut = p.search(/[*:{<]/);
  const head = cut < 0 ? p : p.slice(0, cut);
  // "/" alone, or a bare "/api/", says nothing about one feature.
  return head.replace(/\/+$/, '').length > 4 ? head : null;
}

const base = (f) => f.split('/').pop().replace(/\.[^.]+$/, '');
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Which of `keys` (features of `graph`) a test reaches: { tested: [{ key, by: [test file] }],
 * untested: [key] }. textOf(path) gives a test file's text (or null).
 */
export function featureTests(graph, keys, textOf) {
  const tests = Object.keys(graph.files)
    .filter(isTest)
    .map((f) => ({ file: f, text: textOf(f) ?? '' }))
    .filter((t) => t.text);
  const tested = [];
  const untested = [];
  for (const key of keys) {
    const flow = featureFlow(graph, key);
    if (!flow) continue;
    const probes = flow.routes.map(routeProbe).filter(Boolean);
    const fns = flow.steps.filter((s) => !s.route && s.name && /^\w{3,}$/.test(s.name)).map((s) => ({ name: s.name, file: base(s.file) }));
    const by = tests
      .filter(({ text }) => probes.some((p) => text.includes(p)) || fns.some((f) => text.includes(f.file) && new RegExp(`\\b${escRe(f.name)}\\b`).test(text)))
      .map((t) => t.file);
    if (by.length) tested.push({ key, by: by.slice(0, 5) });
    else untested.push(key);
  }
  return { tested, untested };
}
