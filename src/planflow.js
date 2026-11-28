// Flow before code: with plan review on, the agent also writes FLOW.json next to its plan: the
// calls between the project's components that its change adds or goes through, step by step. It is
// drawn beside the plan with the links that are new to the code and those that would break an
// architecture rule (archrules.js), so you approve or adjust the shape before any code is written.

import fs from 'node:fs';
import path from 'node:path';
import { briefDir } from './brief.js';

export const FLOW_FILE = 'FLOW.json';
export const flowPath = (agentId) => path.join(briefDir(agentId), FLOW_FILE);
const MAX_FLOWS = 6;
const MAX_STEPS = 20;
const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const sameName = (a, b) => line(a, 80).toLowerCase() === line(b, 80).toLowerCase();

/** For the agent, with the plan: the flow file, in the project's components (`components`: their names). */
export function flowPrompt(file, components = []) {
  return (
    `With the plan, write ${file}: the flow your change will have, as calls between the project's components, so the user sees its shape before you write code. JSON:\n` +
    '{ "flows": [{ "name": "<what the user does or what happens, e.g. Delete a photo>", "steps": [{ "from": "<component>", "to": "<component>", "call": "<the route, function or message, e.g. DELETE /api/photos/:id>" }] }],\n' +
    '  "newComponents": [{ "name": "<a component you will add>", "why": "<why it is needed>" }] }\n' +
    `${components.length ? `The project's components: ${components.join(', ')}. Use these names; add a component only when none fits, and list it in "newComponents". ` : ''}` +
    'Outside systems are components too (e.g. "PostgreSQL", "Files on disk", "GitHub API"). One flow per feature the change touches, its steps in the order they happen, at most 20. ' +
    'A step is a call; its reply goes back along it, so don\'t list replies as steps. ' +
    'When the plan is revised, revise this file with it.'
  );
}

/** FLOW.json's text -> { flows, newComponents }, or { error }. */
export function parseFlow(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { error: `FLOW.json isn't JSON: ${e.message}` };
  }
  const flows = (Array.isArray(raw?.flows) ? raw.flows : [])
    .map((f) => ({
      name: line(f?.name, 80),
      steps: (Array.isArray(f?.steps) ? f.steps : [])
        .map((s) => ({ from: line(s?.from, 60), to: line(s?.to, 60), call: line(s?.call, 120) }))
        .filter((s) => s.from && s.to && !sameName(s.from, s.to))
        .slice(0, MAX_STEPS),
    }))
    .filter((f) => f.steps.length)
    .slice(0, MAX_FLOWS);
  if (!flows.length) return { error: 'FLOW.json has no flow with steps between two components' };
  const newComponents = (Array.isArray(raw?.newComponents) ? raw.newComponents : []).map((c) => ({ name: line(c?.name, 60), why: line(c?.why, 200) })).filter((c) => c.name).slice(0, 10);
  return { flows, newComponents };
}

/** FLOW.json if it changed since `prev` (an agent's planReview): { flow, flowAt, flowMtimeMs }. */
export function loadFlowFile(agentId, prev) {
  let st;
  try {
    st = fs.statSync(flowPath(agentId));
  } catch {
    return null;
  }
  if (prev?.flowMtimeMs === st.mtimeMs) return null;
  return { flow: parseFlow(fs.readFileSync(flowPath(agentId), 'utf8').slice(0, 100_000)), flowAt: st.mtime.toISOString(), flowMtimeMs: st.mtimeMs };
}

/**
 * The flow against the code and the rules: each step marked known (the code links those
 * components already), new, a reply (back along an earlier step), or breaking a rule; each
 * component marked when the code has none of that name. `links`: [{ from, to }] by component name; `names`: the components' names.
 */
export function flowMarks(flow, { links = [], names = [], rules = [] } = {}) {
  const known = (s) => links.some((l) => sameName(l.from, s.from) && sameName(l.to, s.to));
  const rule = (s) => rules.find((r) => sameName(r.fromName, s.from) && sameName(r.toName, s.to)) ?? null;
  // One spelling per component: the code's, else the first the agent wrote.
  const seen = [];
  const canon = (n) => names.find((x) => sameName(x, n)) ?? seen.find((x) => sameName(x, n)) ?? (seen.push(n), n);
  const flows = flow.flows.map((f) => {
    const steps = [];
    for (const s0 of f.steps) {
      const s = { ...s0, from: canon(s0.from), to: canon(s0.to) };
      const r = rule(s);
      // Back along an earlier call: its reply, not a link of its own.
      const reply = !r && !known(s) && steps.some((x) => x.from === s.to && x.to === s.from);
      steps.push({ ...s, how: r ? 'broken' : known(s) ? 'known' : reply ? 'reply' : 'new', ...(r ? { rule: { id: r.id, why: r.why } } : {}) });
    }
    return { ...f, steps };
  });
  const used = [...new Set(flows.flatMap((f) => f.steps.flatMap((s) => [s.from, s.to])))];
  const components = used.map((name) => ({ name, here: names.some((n) => sameName(n, name)) }));
  return { flows, components, newComponents: flow.newComponents, breaks: flows.flatMap((f) => f.steps).filter((s) => s.how === 'broken').length };
}
