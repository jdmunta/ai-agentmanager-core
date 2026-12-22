#!/usr/bin/env node
// Stands in for l2 (Software Design Plane L2) as `l2 --root R run --intent F --run-id ID --markdown M`:
// writes R/ID/summary.json, R/ID/designs/*.json and M the way the real one does. A goal with
// "L2_FAILS" makes it fail as l2 does on a file it cannot take (a Python error, exit 1).
// Appends each run's intent path to $FAKE_L2_LOG.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const root = opt('--root') ?? 'runs';
const intentFile = opt('--intent');
const runId = opt('--run-id') ?? 'r';
const md = opt('--markdown');
if (args[args.indexOf('--root') >= 0 ? 2 : 0] !== 'run' || !intentFile) {
  process.stderr.write('usage: l2 [--root ROOT] run --intent FILE\n');
  process.exit(2);
}
if (process.env.FAKE_L2_LOG) fs.appendFileSync(process.env.FAKE_L2_LOG, `${intentFile}\n`);
const text = fs.readFileSync(intentFile, 'utf8');
const id = /^id:\s*(\S+)/m.exec(text)?.[1] ?? 'intent';
if (/L2_FAILS/.test(text)) {
  process.stderr.write(`Traceback (most recent call last):\n  File "l2/cli.py", line 46, in cmd_run\n    ^^^^^^^^^^\npydantic_core._pydantic_core.ValidationError: 1 validation error for Intent\nslos.0.metric\n  Input should be 'availability' or 'latency_p99_ms' [type=literal_error]\n`);
  process.exit(1);
}
const dir = path.join(root, runId);
fs.mkdirSync(path.join(dir, 'designs'), { recursive: true });
const designs = [
  [`${id}-d1`, 'Latency-optimised request path', 'Minimise added latency at every hop.'],
  [`${id}-d2`, 'Operations-minimal plane', 'Fewest moving parts.'],
  [`${id}-d3`, 'Cost-floor plane', 'Cheapest that meets the hard constraints.'],
];
for (const [did, name, thesis] of designs) fs.writeFileSync(path.join(dir, 'designs', `${did}.json`), JSON.stringify({ id: did, intent_id: id, name, thesis, components: [] }));
fs.writeFileSync(
  path.join(dir, 'summary.json'),
  JSON.stringify({
    run_id: runId,
    intent_id: id,
    decision: {
      intent_id: id,
      selected_design_id: `${id}-d1`,
      decision: 'promote_with_approval',
      frontier: [`${id}-d1`, `${id}-d3`],
      frontier_strengths: { [`${id}-d1`]: ['performance', 'reliability'], [`${id}-d3`]: ['cost'] },
      disqualified: { [`${id}-d2`]: ['slo_p99'] },
      rationale: `3 candidate(s) evaluated; 1 disqualified on hard constraints; 2 on the Pareto frontier. Selected ${id}-d1.`,
      requires_human_approval: true,
      approval_reason: 'policy does not permit unattended promotion',
      unproven_claims: [],
    },
  }),
);
if (md) fs.writeFileSync(md, `# Design decision record — ${id}\n\n## Decision\n\n**PROMOTE WITH APPROVAL** — \`${id}-d1\`\n\nRequest path: \`edge_worker\` → \`jwt_verifier\` → \`go_service_k8s\`\n`);
console.log(`run ${runId}  intent=${id}\n  decision : PROMOTE (approval required)\nartifacts written to ${dir}`);
