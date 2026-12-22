#!/usr/bin/env node
// Stands in for Bazel with Rattle: `bazel --output_base=… build //… <flags>` on the module in this
// folder. Fails, as an open goal does, when a .rt file has "BROKEN_PROOF" in it; waits a moment for
// "SLOW_PROOF". Appends { args, cwd, version, files } to $FAKE_BAZEL_LOG.
import fs from 'node:fs';
import path from 'node:path';

const files = fs.readdirSync(process.cwd(), { recursive: true }).map(String).sort();
if (process.env.FAKE_BAZEL_LOG) fs.appendFileSync(process.env.FAKE_BAZEL_LOG, `${JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), version: process.env.USE_BAZEL_VERSION ?? null, files })}\n`);
const src = files.filter((f) => f.endsWith('.rt')).map((f) => fs.readFileSync(path.join(process.cwd(), f), 'utf8')).join('\n');
if (src.includes('SLOW_PROOF')) await new Promise((r) => setTimeout(r, 1500));
process.stderr.write('Loading: 0 packages loaded\nINFO: Analyzed target //:sums (1 packages loaded)\n');
if (src.includes('BROKEN_PROOF')) {
  process.stderr.write('error: src/lib.rt:7: open goal `add-returns`\n    goal result ≡ a + b\nERROR: Build did NOT complete successfully\n');
  process.exit(1);
}
process.stderr.write('INFO: Build completed successfully, 4 total actions\n');
