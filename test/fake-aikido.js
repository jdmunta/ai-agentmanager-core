#!/usr/bin/env node
// Stands in for Aikido's MCP server (npx @aikidosec/mcp) over stdio: aikido_scan_paths reads each
// file and reports an AWS-style key as a secret and eval( as a SAST finding. A file named
// SIGNIN.txt makes it answer with sign-in links instead, as the real one does before sign-in.
// Records each call's arguments (and whether AIKIDO_API_KEY was set) in $FAKE_AIKIDO_LOG.
import fs from 'node:fs';
import path from 'node:path';

let buf = '';
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
process.stdin.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') send({ id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake-aikido', version: '0' } } });
    else if (msg.method === 'tools/call') {
      const { root, paths } = msg.params.arguments;
      if (process.env.FAKE_AIKIDO_LOG) fs.appendFileSync(process.env.FAKE_AIKIDO_LOG, `${JSON.stringify({ root, paths, key: Boolean(process.env.AIKIDO_API_KEY), own: process.argv.includes('--own') })}\n`);
      if (paths.some((p) => path.basename(p) === 'SIGNIN.txt')) {
        send({ id: msg.id, result: { content: [{ type: 'text', text: 'Sign in to Aikido to continue: EU https://app.aikido.dev/login?state=abc&region=eu  US https://app.us.aikido.dev/login?state=abc' }] } });
        continue;
      }
      const issues = [];
      for (const p of paths) {
        const text = fs.readFileSync(path.resolve(root, p), 'utf8');
        text.split('\n').forEach((l, i) => {
          if (/AKIA[0-9A-Z]{16}/.test(l)) issues.push({ title: 'AWS access key in code', severity: 'high', file_path: p, start_line: i + 1, remediation: 'Move it to the vault and rotate the key' });
          if (/\beval\(/.test(l)) issues.push({ title: 'Use of eval', severity: 'medium', file_path: p, start_line: i + 1, remediation: 'Parse the input instead of evaluating it' });
        });
      }
      send({ id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify({ issues, scanned_files: paths.length, skipped_paths: [] }) }], isError: false } });
    }
  }
});
