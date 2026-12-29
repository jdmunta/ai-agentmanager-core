#!/usr/bin/env node
// Stand-in for the claude CLI: records its argv, writes a transcript where
// Claude Code would, echoes input, and exits on "exit" or SIGHUP.
import { claimsReply } from './fake-claims.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { transcriptPath } from '../src/tracker.js';

// FAKE_CLAUDE_HUP_DELAY_MS: take that long to close, like a busy session. Set first, so
// a hangup that comes as soon as it is logged as started is met by it.
process.on('SIGHUP', () => setTimeout(() => process.exit(0), Number(process.env.FAKE_CLAUDE_HUP_DELAY_MS) || 0));

const args = process.argv.slice(2);
if (args.includes('--desktop')) {
  // Hand-off to the Claude desktop app: recorded; FAKE_DESKTOP_FAIL makes it refuse like Claude Code does.
  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, desktop: true }) + '\n');
  if (!process.stdout.isTTY) {
    process.stderr.write("--desktop opens the Claude Desktop app and can't run non-interactively (redirected output).\n");
    process.exit(1);
  }
  if (process.env.FAKE_DESKTOP_FAIL) {
    process.stderr.write(`${process.env.FAKE_DESKTOP_FAIL}\n`);
    process.exit(1);
  }
  process.stdout.write('Opening in Claude Desktop…\n');
  process.exit(0);
}
if (args.includes('--input-format') && args.includes('stream-json')) {
  // The control protocol, as the MCP list uses it: servers from the folder's .mcp.json plus a
  // claude.ai connector that is still connecting the first time it's asked.
  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, mcp: true }) + '\n');
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(process.cwd(), '.mcp.json'), 'utf8')).mcpServers ?? {};
  } catch {}
  let asked = 0;
  let buf = '';
  const reconnects = {};
  const signedIn = new Set();
  const out = (response) => process.stdout.write(JSON.stringify({ type: 'control_response', response }) + '\n');
  const reply = (request_id, response) => out({ subtype: 'success', request_id, response });
  const refuse = (request_id, error) => out({ subtype: 'error', request_id, error });
  process.stdin.on('data', (d) => {
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const { request_id, request } = JSON.parse(line);
      if (request.subtype === 'initialize') reply(request_id, { commands: [] });
      else if (request.subtype === 'mcp_status') {
        asked++;
        reply(request_id, {
          mcpServers: [
            // A server with a url needs signing in (OAuth); one with a command just runs.
            ...Object.entries(file).map(([name, config]) =>
              config.url && !signedIn.has(name)
                ? { name, status: 'needs-auth', config: { type: 'http', ...config }, transport: 'http', scope: 'project', source: 'project' }
                : {
                    name,
                    status: 'connected',
                    serverInfo: { name, version: `r${reconnects[name] ?? 0}` },
                    config: { type: config.url ? 'http' : 'stdio', ...config },
                    scope: 'project',
                    source: 'project',
                    tools: [{ name: 'echo', annotations: { readOnlyHint: true } }, { name: 'delete_all', annotations: { destructiveHint: true } }],
                  },
            ),
            {
              name: 'claude.ai Example',
              status: asked > 1 ? 'connected' : 'pending',
              config: { type: 'http', url: 'https://mcp.example.com/mcp?token=abc', headers: { Authorization: 'Bearer abc' } },
              scope: 'claudeai',
              source: 'claudeai',
              tools: asked > 1 ? [{ name: 'search' }] : [],
            },
          ],
        });
      } else if (request.subtype === 'mcp_call') {
        // A direct tool call: no model, the arguments as given.
        if (request.tool.endsWith('__fail')) reply(request_id, { isError: true, content: [{ type: 'text', text: 'it broke' }] });
        else reply(request_id, { content: [{ type: 'text', text: `called ${request.tool} with ${JSON.stringify(request.arguments)} in ${process.cwd()}` }] });
      } else if (request.subtype === 'mcp_reconnect') {
        if (!(request.serverName in file) && request.serverName !== 'claude.ai Example') refuse(request_id, `Server not found: ${request.serverName}`);
        else {
          reconnects[request.serverName] = (reconnects[request.serverName] ?? 0) + 1;
          reply(request_id, {});
        }
      } else if (request.subtype === 'mcp_authenticate') {
        const config = file[request.serverName];
        if (!config) refuse(request_id, `Server not found: ${request.serverName}`);
        else if (!config.url) refuse(request_id, 'Server type "stdio" does not support OAuth authentication');
        else reply(request_id, { authUrl: `https://auth.example.com/authorize?client_id=x&state=s-${request.serverName}`, requiresUserAction: true, callbackExpected: true, redirectScheme: 'localhost', callbackPort: 45678, state: `s-${request.serverName}` });
      } else if (request.subtype === 'mcp_oauth_callback_url') {
        if (!/[?&]code=/.test(request.callbackUrl)) refuse(request_id, 'Invalid callback URL: missing authorization code.');
        else {
          signedIn.add(request.serverName);
          reply(request_id, {});
        }
      } else refuse(request_id, `Unsupported control request: ${request.subtype}`);
    }
  });
  process.stdin.on('end', () => process.exit(0));
  await new Promise(() => {});
} else if (args.includes('-p')) {
  // Explain: a one-shot call that must have no tools and no MCP servers.
  let input = '';
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => {
    const ok = args[args.indexOf('--tools') + 1] === '' && args.includes('--strict-mcp-config');
    const section = (tag) => input.match(new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`))?.[1] ?? '';
    const conv = section('conversation');
    if (input.startsWith('Use the MCP tool ')) {
      // A one-off MCP tool run: only that tool allowed, in the agent's folder.
      const tool = args[args.indexOf('--allowedTools') + 1];
      process.stdout.write(`ran ${tool} (only: ${args[args.indexOf('--tools') + 1] === ''}) in ${process.cwd()}: ${input.match(/^Request: (.*)$/m)?.[1]}`, () => process.exit(0));
      return;
    }
    // The AI judge: JSON verdicts (see src/judge.js).
    const json = (o) => process.stdout.write(JSON.stringify(o), () => process.exit(0));
    if (input.startsWith('You keep the lessons that AI coding agents')) {
      // Learning: one lesson for a session of a task that says "#lesson(...)"; else none.
      const text = /#lesson\(([^)]+)\)/.exec(section('task') ?? '')?.[1];
      return json({ lessons: text ? [{ text, evidence: 'npm test failed: money was logged', kind: 'mistake' }] : [] });
    }
    if (input.startsWith('Judge one change to a code repository')) {
      // Practice: "#nojudge" in the diff gives no verdict; a console.log in it goes against the rule.
      const diff = input.slice(input.indexOf('<diff>'));
      if (diff.includes('#nojudge')) return process.stdout.write('Hm.', () => process.exit(0));
      return json({ asked: 'yes', rule: /^\+.*console\.log/m.test(diff) ? 'broken' : 'followed', why: 'Seen in src/tax.js' });
    }
    if (input.startsWith('Split one change to a code repository into a stack')) {
      // Stacks: the files under src/ first, then the rest, each part with its tests.
      const files = [...(section('files').matchAll(/^(\S+) \(/gm) ?? [])].map((m) => m[1]);
      const low = files.filter((f) => !/^(test|cli)\//.test(f) && !/cli/.test(f) && !/\.test\./.test(f));
      const lowTests = files.filter((f) => /\.test\./.test(f) && low.some((l) => f.includes(path.basename(l, path.extname(l)))));
      const first = [...low, ...lowTests];
      const rest = files.filter((f) => !first.includes(f));
      return json({ parts: [{ title: 'Add the core', why: 'What the rest builds on.', files: first }, { title: 'Use it', why: 'On top of the core.', files: rest }].filter((p) => p.files.length), note: 'Core first, then what uses it.' });
    }
    if (input.startsWith('Describe the design of one layer of a code repository')) {
      // Design layers: a line on each entry; a busy folder's entries in three groups, in order.
      const ids = [...input.matchAll(/^- (\S+) \((?:file|folder)/gm)].map((m) => m[1]);
      const purposes = Object.fromEntries(ids.map((id) => [id, `Handles ${id.split('/').pop()}`]));
      const third = Math.ceil(ids.length / 3);
      const groups = input.includes('"groups": [{"name"') ? ['Entry points', 'Core', 'Helpers'].map((name, i) => ({ name, purpose: `The ${name.toLowerCase()}`, members: ids.slice(i * third, (i + 1) * third) })) : [];
      return json({ summary: `Fake summary of ${input.match(/^Project: .*Layer: (.*)\.$/m)?.[1]}`, purposes: { ...purposes, 'not/there.js': 'ignored' }, groups });
    }
    if (input.startsWith('Find the logical components of a code repository')) {
      // The logical view: the parts under web/ as "Pages", the rest as "Core", and the data between them.
      const ids = [...input.matchAll(/^- (\S+) \((?:file|folder)/gm)].map((m) => m[1]);
      const web = ids.filter((id) => id.startsWith('web'));
      return json({
        summary: 'Fake system: pages over a core.',
        components: [{ name: 'Pages', purpose: 'What people see', members: web }, { name: 'Core', purpose: 'The rest', members: ids.filter((id) => !web.includes(id)) }],
        flows: [{ from: 'Pages', to: 'Core', data: 'formatted money', direction: 'from' }, { from: 'Pages', to: 'PostgreSQL', data: 'orders', direction: 'both' }],
      });
    }
    if (input.startsWith('Write a support runbook')) {
      // Runbooks: Markdown, not JSON, naming what it was given; "#norunbook" in the facts gives no runbook.
      if (input.includes('#norunbook')) return process.stdout.write('Sorry.', () => process.exit(0));
      const keys = [...new Set([...input.matchAll(/^### ([A-Z]+-\d+): /gm)].map((m) => m[1]))];
      const commits = Number(input.match(/<commits count="(\d+)">/)?.[1] ?? 0);
      const title = input.match(/^Use this title: (.+)$/m)?.[1] ?? `Fake runbook for ${input.match(/^Write a support runbook from (.+?)\. It is for/)?.[1]}`;
      const note = input.match(/^Asked for in particular: (.+)$/m)?.[1];
      const text = `# ${title}\n\n## Summary\nWritten from ${keys.length} tickets and ${commits} commits.${input.includes('<previous>') ? ' Revised.' : ''}\n\n## What changed\n| Area | Change | Who notices | Source |\n|---|---|---|---|\n${keys.map((k) => `| app | change | users | ${k} |`).join('\n') || '| app | change | users | commits |'}\n\n## Troubleshooting\n1. Check the setting.\n${note ? `\n## Asked for\n${note}\n` : ''}\n## To confirm with engineering\n- [ ] How is it rolled back?\n\n## Sources\n${keys.join(', ') || 'commits'}${input.includes('retry_limit') ? '\nSaw the diff of retry_limit.' : ''}\n`;
      // Chatter before the title, as models do: it is dropped.
      return process.stdout.write(`Here you go:\n\n${text}`, () => process.exit(0));
    }
    if (input.startsWith('You advise a senior engineer')) {
      // Decide: a recommendation on a plan or a question; a standing decision named in the prompt applies.
      const opts = input.match(/^Its options: (.+)$/m)?.[1].split(' | ');
      const standing = input.match(/^- \[(s[0-9a-f]{6})\] when /m)?.[1] ?? null;
      return json({
        options: opts ? opts.map((o) => ({ label: o, action: 'answer', text: o, consequence: `Fake consequence of ${o}` })) : [{ label: 'Approve', action: 'approve', consequence: 'It starts' }, { label: 'Send back', action: 'changes', text: 'Add a rollback step', consequence: 'A round later' }],
        recommend: 0,
        why: `Fake reasoning: ${opts ? opts[0] : 'the plan is sound'}.`,
        evidence: ['Fake evidence'],
        risk: 'Fake risk',
        undo: 'easy',
        confidence: 0.9,
        standing,
      });
    }
    if (input.startsWith('Write a short spoken standup')) {
      // The standup: each agent's facts, worded; "#plainstandup" in a fact fails the call.
      const facts = JSON.parse(section('facts') || '[]');
      if (!ok || JSON.stringify(facts).includes('#plainstandup')) return process.exit(1);
      return json({ intro: `Spoken intro for ${facts.length}.`, agents: facts.map((f) => ({ id: f.id, text: `Spoken: ${f.name} ${f.needs.length ? 'needs you.' : 'is fine.'}` })) });
    }
    if (input.startsWith('Write a first draft of a self review')) {
      // Self review: themes from the facts, an example per value, the first level of the scale; "#nodraft" fails it.
      const facts = JSON.parse(section('facts') || '{}');
      if (!ok || JSON.stringify(facts).includes('#nodraft')) return process.exit(1);
      const values = (section('company_values') || '').split('\n').map((l) => l.replace(/^- /, '').split(':')[0].trim()).filter(Boolean);
      const scale = /from this scale, exactly as written: (.+?), with the reasons/.exec(input)?.[1].match(/"([^"]+)"/g)?.map((x) => x.slice(1, -1)) ?? [];
      const repos = (facts.repositories ?? []).map((r) => r.repo);
      return json({
        accomplishments: `### Built ${repos.join(', ') || 'nothing'}\n- ${facts.totals?.commits ?? 0} commits`,
        roadblocks: (facts.roadblocks ?? []).map((r) => `- ${r.title}: solved`).join('\n'),
        values: [...values.map((v) => ({ value: v, examples: `- Shown in ${repos[0] ?? 'the work'}` })), { value: 'Not a value', examples: 'x' }],
        strengths: '- Ships steadily',
        development: '- More tests',
        rating: scale.length ? { level: input.includes('#badlevel') ? 'Superhuman' : scale[0], why: 'Steady delivery.' } : null,
      });
    }
    if (input.startsWith('Summarize these AI release notes')) {
      // AI News: a summary for each entry; "#nosummary" in an entry fails the call.
      const entries = JSON.parse(section('entries') || '[]');
      if (!ok || JSON.stringify(entries).includes('#nosummary')) return process.exit(1);
      return json({ summaries: Object.fromEntries(entries.map((e) => [e.id, `Fake summary: ${e.title.replace(/\.$/, '')}.`])) });
    }
    if (input.startsWith('Find the latest frontier AI releases')) {
      // AI News' web search: only WebSearch and WebFetch, no MCP servers.
      const tools = args[args.indexOf('--tools') + 1];
      if (tools !== 'WebSearch,WebFetch' || args[args.indexOf('--allowedTools') + 1] !== tools || !args.includes('--strict-mcp-config')) return json({ items: [] });
      const today = input.match(/today is (\d{4}-\d{2}-\d{2})/)[1];
      return json({ items: [{ lab: 'xAI', date: today, title: 'Grok Fake 9', summary: 'A fake frontier model from the web search.', url: 'https://x.ai/news/grok-fake-9' }, { lab: 'Mistral AI', date: '2001-01-01', title: 'Too old', summary: 'Left out.', url: 'https://mistral.ai/old' }] });
    }
    if (input.startsWith('Find what is new in how people work with AI coding agents')) {
      // Adapt's web search: only the web tools.
      const tools = args[args.indexOf('--tools') + 1];
      if (tools !== 'WebSearch,WebFetch' || !args.includes('--strict-mcp-config')) return process.exit(1);
      const date = input.match(/today is (\d{4}-\d{2}-\d{2})/)[1];
      return json({ trends: [{ title: 'Agents with roles', date, what: 'Several agents, each with a role.', url: 'https://trends.example/roles' }, { title: 'Replayable runs', date, what: 'A run can be replayed.', url: 'https://trends.example/replay' }, { title: 'No page', what: 'x', url: 'javascript:alert(1)' }] });
    }
    if (input.startsWith('Compare what is new in working with AI coding agents')) {
      // Adapt's comparison: only reading, in the app's own folder.
      if (args[args.indexOf('--tools') + 1] !== 'Read,Grep,Glob' || !fs.existsSync('src/adapt.js')) return process.exit(1);
      const changes = input.includes('"change", a change to this code');
      return json({
        covered: [{ n: 1, by: 'Specialists' }],
        suggestions: [
          { n: 2, kind: 'use', title: 'Turn on Proof for every agent', why: 'You can run its checks again.', how: 'Settings, Proof.', size: 'small' },
          { n: 2, kind: 'change', title: changes ? 'Replay a finished run' : 'Not allowed', why: 'See what happened, step by step.', how: 'Add it to src/trace.js.', size: 'medium' },
          { n: 9, kind: 'use', title: 'From no trend', why: 'x', how: 'x' },
        ],
      });
    }
    if (input.startsWith('Estimate the business value')) {
      // Value: an estimate from the facts; "#novalue" in the request fails the call.
      const facts = JSON.parse(section('facts') || '{}');
      if (!ok || String(facts.request).includes('#novalue')) return process.exit(1);
      const notes = section('notes');
      return json({ humanHours: 8, savingsUsd: 500, revenueUsd: facts.pullRequests?.length ? 2000 : 0, strategic: 3, category: 'quality', summary: `Fake value for ${facts.name}${notes ? ' (with notes)' : ''}.`, confidence: 0.7, why: { hours: 'about a day', savings: 'fewer tickets', revenue: 'a customer ask', strategic: 'a notable capability' } });
    }
    if (input.startsWith('Read a Google Drive file')) {
      // Only the two Drive tools that read; the text comes back as the read tool's own result.
      fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, driveRead: true }) + '\n');
      const tools = args[args.indexOf('--allowedTools') + 1] ?? '';
      const id = input.match(/id "([^"]+)"/)?.[1];
      if (args[args.indexOf('--tools') + 1] !== '' || /create_file|trash_file/.test(tools) || !/read_file_content/.test(tools) || !args.includes('stream-json')) return process.stdout.write('ERROR: wrong tools', () => process.exit(0));
      if (id === 'missing-file-1') return process.stdout.write(JSON.stringify({ type: 'result', result: 'ERROR: not found' }) + '\n', () => process.exit(0));
      const text = '# Checkout redesign\n\nPayments must settle within 2 seconds.\nPayments must settle within 5 seconds at peak.\nThe page should be fast.';
      const lines = [
        { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__claude_ai_Google_Drive__get_file_metadata', input: { fileId: id } }] } },
        { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: JSON.stringify({ title: `Drive doc ${id}` }) }] } },
        { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'mcp__claude_ai_Google_Drive__read_file_content', input: { fileId: id } }] } },
        { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: JSON.stringify({ content: text }) }] }] } },
        { type: 'result', result: `Drive doc ${id}\n---\n(retyped, shorter)` },
      ];
      return process.stdout.write(lines.map((l) => JSON.stringify(l)).join('\n') + '\n', () => process.exit(0));
    }
    if (input.startsWith('You are reviewing a document before people build')) {
      // Docs review: a finding quoting the doc's first sentence, one quoting what it doesn't say, a
      // contradiction from two of its lines and one invented; lenses asked for are echoed back.
      const doc = input.match(/<document title="[^"]*">\n([\s\S]*)\n<\/document>/)?.[1] ?? '';
      const lines = doc.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
      if (!ok || doc.includes('#failreview')) return process.exit(1);
      const lens = input.match(/mark the findings they lead to with the lens key \(([^)]+)\)/)?.[1]?.split(', ')[0] ?? '';
      return json({
        kind: /runbook/i.test(doc) ? 'runbook' : 'design',
        verdict: doc.includes('#ready') ? 'ready' : 'revise',
        summary: `Fake review of ${lines.length} lines.`,
        strengths: ['Says the problem first'],
        findings: [
          { severity: 'low', area: 'clarity', quote: 'Not a sentence of this doc at all', issue: 'Invented', suggestion: 'None' },
          { severity: 'high', area: 'measurable', lens, quote: lines[0] ?? '', issue: 'No window for the number', suggestion: 'Say p95 over a day' },
          { severity: 'medium', area: 'nonsense', quote: '', issue: 'No rollback said', suggestion: 'Add a rollback section' },
        ],
        contradictions: [
          { what: 'Two settle times', quotes: [lines[0] ?? '', lines[1] ?? ''] },
          { what: 'Made up', quotes: [lines[0] ?? '', 'Something it never says'] },
        ],
        missing: [{ what: 'Rollback', why: 'Nobody knows how to undo it', severity: 'high' }],
        questions: ['Who owns the alert?'],
      });
    }
    if (input.startsWith('Reply with the single word OK')) {
      // The model gateway's test: which of its variables this one-shot was started with.
      const keys = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'CLAUDE_CODE_USE_BEDROCK', 'AWS_REGION', 'OPENAI_BASE_URL'];
      fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ gatewayTest: true, env: Object.fromEntries(keys.filter((k) => process.env[k] != null).map((k) => [k, process.env[k]])) }) + '\n');
      return process.stdout.write('OK', () => process.exit(0));
    }
    if (input.startsWith('You are writing an Agent Skill (a SKILL.md')) {
      // A skill from photos and videos: read-only tools in the draft's folder, where the pictures are.
      fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, skillMedia: true }) + '\n');
      if (args[args.indexOf('--tools') + 1] !== 'Read,Grep,Glob' || args.includes('--allowedTools')) return process.stdout.write('ERROR: wrong tools', () => process.exit(0));
      const files = [...input.matchAll(/^- (\S+\.(?:jpg|png|gif|webp)): /gm)].map((m) => m[1]).filter((f) => fs.existsSync(f));
      if (!files.length) return process.stdout.write('Name: none', () => process.exit(0));
      return process.stdout.write(
        [`Name: Fake from pictures`, 'When to use: When a test shows pictures of a task', `Reference: ${files[0]} — the first screen`, 'Reference: not-a-frame.jpg — made up', '', '# Fake from pictures', '', 'Repeats what the pictures show.', '', '## Steps', ...files.map((f, i) => `${i + 1}. Look at ${f}`), '', '## Check', 'It worked.', '', '## Watch out', 'Nothing.'].join('\n'),
        () => process.exit(0),
      );
    }
    if (input.startsWith('You are checking whether') && input.includes('ready for production')) {
      // Production readiness: read-only tools in the repository. The first item met with the first
      // line of README.md as evidence, the second met with a line that isn't there, the rest not met.
      fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, readiness: true }) + '\n');
      if (args[args.indexOf('--tools') + 1] !== 'Read,Grep,Glob' || args.includes('--allowedTools') || !args.includes('--strict-mcp-config')) return process.stdout.write('ERROR: wrong tools', () => process.exit(0));
      const keys = [...input.matchAll(/^- ([a-z0-9-]+): /gm)].map((m) => m[1]);
      let first = '';
      try {
        first = fs.readFileSync('README.md', 'utf8').split('\n').find((l) => l.trim()) ?? '';
      } catch {}
      return json({
        summary: 'Fake readiness check.',
        items: keys.map((key, i) => (i === 0 ? { key, status: 'met', note: 'In the README', evidence: [{ file: 'README.md', line: 1, quote: first }] } : i === 1 ? { key, status: 'met', note: 'Said, not shown', evidence: [{ file: 'README.md', line: 9, quote: 'A line it never had' }] } : { key, status: 'not_met', note: 'Not found', fix: `Add: ${key}` })),
      });
    }
    if (input.startsWith('Publish documents to Google Drive')) {
      // Only the two Drive tools, none of Claude Code's own; reuse the folder it was given.
      const files = [...input.matchAll(/<document key="(\w+)" title="[^"]*" file="sha256:(\w+):([^"]+)">/g)].map(([, key, sum, file]) => {
        const html = fs.readFileSync(file, 'utf8');
        return { key, matches: crypto.createHash('sha256').update(html).digest('hex') === sum, picture: html.includes('data:image/png;base64,'), mermaid: html.includes('mermaid') };
      });
      fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, publish: true, files }) + '\n');
      const tools = args[args.indexOf('--allowedTools') + 1] ?? '';
      if (args[args.indexOf('--tools') + 1] !== '' || args.includes('--strict-mcp-config') || !/create_file/.test(tools) || !/trash_file/.test(tools)) return json({ errors: ['wrong tools'] });
      const keys = [...input.matchAll(/<document key="(\w+)" title="[^"]*"(?: file="[^"]*")?>/g)].map((m) => m[1]);
      const n = (input.match(/^   - \w+: (\S+)$/gm) ?? []).length;
      return json({
        folderId: input.match(/existing folder with id "([^"]+)"/)?.[1] ?? 'folder-fake-1',
        files: keys.map((key) => ({ key, id: `doc-${key}-${n}` })),
        trashed: [...input.matchAll(/^   - \w+: (\S+)$/gm)].map((m) => m[1]),
        errors: input.includes('#half') ? ['one failed'] : [],
      });
    }
    if (input.startsWith('You supervise an AI coding agent for a person.')) {
      if (section('intent').includes('#fine')) return json({ stuck: false, confidence: 0.9, title: 'Converging', diagnosis: 'Each run fails differently', nudge: '' });
      return json({
        stuck: true,
        confidence: 0.9,
        title: 'Stuck on the 401 in auth tests',
        diagnosis: `Retrying npm test without changing the token setup${input.includes('<recent_decisions_by_this_person>') ? ' (calibrated)' : ''}`,
        nudge: 'The 401 means the test client sends no token. Check the auth fixture before rerunning npm test.',
      });
    }
    if (input.startsWith('You stand in for a person who is away')) {
      // Autonomy: one question the agent stopped on. "#nofable": that model is not there, so the next
      // one answers; "#unsure": nothing decides it, so it is left for the person.
      const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : '';
      if (input.includes('#nofable') && model === 'fable') return process.stderr.write('There is an issue with the selected model (fable)', () => process.exit(1));
      if (input.includes('#unsure')) return json({ ask: true, answer: '', basis: 'Nothing the person wrote decides it', confidence: 0.4 });
      return json({ ask: false, answer: 'SQLite', basis: `routine detail, cheap to change${input.includes('<ground_rules>') ? '; ground rules read' : ''}`, confidence: 0.9 });
    }
    if (input.startsWith('You supervise an AI coding agent running in a terminal.')) {
      const screen = section('terminal_screen');
      if (screen.includes('Which database')) return json({ state: 'question', confidence: 0.85, summary: 'Asks which database to use', question: 'Which database should I use?', choices: ['Postgres', 'SQLite'] });
      if (screen.includes('All done')) return json({ state: 'done', confidence: 0.9, summary: 'Says the fix is finished', question: '', choices: [] });
      return json({ state: 'idle', confidence: 0.7, summary: 'Waiting for the next instruction', question: '', choices: [] });
    }
    if (input.startsWith('Two AI coding agents work on separate branches')) {
      const both = ['A', 'B'].every((t) => /intent: .*#clash/.test(section(`agent_${t}`)));
      return json(
        both
          ? { conflict: true, confidence: 0.85, reason: 'Both change how session tokens are encoded', mergeFirst: 'A', orderReason: 'A defines the new format', adviceA: 'Land first.', adviceB: 'Build on the new format.' }
          : { conflict: false, confidence: 0.9, reason: 'Unrelated changes', mergeFirst: '', orderReason: '', adviceA: '', adviceB: '' },
      );
    }
    if (input.startsWith('You plan a work order')) {
      // Goals: one task per project listed; "#bogus" also asks for a project that isn't one of them.
      const projects = [...section('projects').matchAll(/^- ([^:]+):/gm)].map((m) => m[1]);
      const outcome = input.match(/<outcome[^>]*>\n([\s\S]*?)\n<\/outcome>/)?.[1] ?? '';
      const tasks = projects.map((p) => ({ project: p, title: `Do the ${p} part of: ${outcome.split('\n')[0]}` }));
      if (outcome.includes('#bogus')) tasks.push({ project: 'nope', title: 'Not a project' });
      return json({ tasks, note: 'One task per project' });
    }
    if (input.startsWith('You plan a big piece of work') || input.startsWith('You split one task')) {
      // Big tasks: a contract first, a web part and a docs part on it, a large part split in two, and
      // a part that owns the same folder as web (it waits for web).
      if (input.startsWith('You split one task')) {
        return json({ tasks: [{ id: 'a', title: 'UI part A', owns: ['ui/a.txt'] }, { id: 'b', title: 'UI part B', owns: ['ui/b.txt'], dependsOn: ['a'] }] });
      }
      // Across two repositories: the library's function, then the app that uses it.
      const spans = input.match(/The work spans 2 repositories: (\S+), (\S+)\./);
      if (spans) {
        return json({
          tasks: [
            { id: 'lib', repo: spans[2], title: 'Add parse() to the library', owns: ['lib/'], provides: 'parse(text) returns a date' },
            { id: 'app', repo: spans[1], title: 'Use parse() in the app', owns: ['app/'], dependsOn: ['lib'] },
          ],
          note: 'Library first',
        });
      }
      return json({
        tasks: [
          { id: 'api', title: 'Define the API contract', owns: ['api/'], provides: 'GET /items returns [{id, name}]', dependsOn: [] },
          { id: 'web', title: 'Build the web page on the API', owns: ['web/'], dependsOn: ['api'] },
          { id: 'docs', title: 'Write the docs', owns: ['docs/'], dependsOn: ['api'] },
          { id: 'ui', title: 'The whole UI', owns: ['ui/'], large: true },
          { id: 'web2', title: 'Add web styles', owns: ['web/styles.txt'], dependsOn: [] },
        ],
        note: 'Contract first',
      });
    }
    if (input.startsWith('You check a big task')) return json({ met: true, reason: 'Every part was delivered', tasks: [] });
    if (input.startsWith('You check a work order')) {
      // "#more" in the outcome: one more task the first time, then met.
      const outcome = input.match(/<outcome[^>]*>\n([\s\S]*?)\n<\/outcome>/)?.[1] ?? '';
      const done = input.match(/<done>\n([\s\S]*?)\n<\/done>/)?.[1] ?? '';
      const project = input.match(/<projects>\n- ([^:]+):/)?.[1];
      if (outcome.includes('#more') && !done.includes('Finish the rest')) return json({ met: false, reason: 'The docs are missing', tasks: [{ project, title: 'Finish the rest: the docs' }] });
      return json({ met: true, reason: 'Every part was delivered', tasks: [] });
    }
    if (input.startsWith('You schedule a backlog')) {
      const items = [...section('queued').matchAll(/^- (\S+) \[P\d\] \([^)]*\) (.+)$/gm)].map((m) => ({ id: m[1], title: m[2] }));
      const build = items.find((i) => i.title.startsWith('Build'));
      const active = section('in_progress');
      const buildId = build?.id ?? active.match(/^- (\S+) .*Build/m)?.[1];
      return json({
        order: [...items.filter((i) => i === build), ...items.filter((i) => i !== build)].map((i) => i.id),
        hold: items.filter((i) => i.title.includes('#needs-api') && buildId).map((i) => ({ id: i.id, after: buildId, reason: 'Needs the API first' })),
        split: items.filter((i) => i.title.includes('#bundle')).map((i) => ({ id: i.id, reason: 'Three independent tasks', parts: ['Write the docs', 'Add the tests', 'Set up CI'] })),
      });
    }
    if (input.startsWith('You triage alerts')) {
      const kind = input.match(/<alert kind="(\w+)">/)?.[1];
      return json(kind === 'stuck' ? { urgency: 'digest', confidence: 0.8, line: 'Retrying npm test; can wait' } : { urgency: 'now', confidence: 0.8, line: '' });
    }
    if (input.startsWith("You review an AI coding agent's work")) {
      return json({ verdict: 'partial', confidence: 0.8, summary: `Root cause fixed for: ${section('intent')}`, met: ['Root cause found'], missing: ['Manual SSO login not verified'], risks: ['No e2e run'] });
    }
    if (input.startsWith('You help a person supervise')) {
      // Human vs AI, first pass: JSON (wrapped in a fence, as models sometimes do).
      const reply = {
        title: section('intent'),
        human: [1, 2, 3, 4, 5, 6].map((i) => ({ question: `Human question ${i}?`, why_human: 'Needs intent', stakes: 'Wrong product', options: ['A', 'B'], lean: i === 1 ? 'A' : null })),
        ai: [{ question: 'Do the tests pass?', answer: ok ? 'Safe call: yes.' : 'UNSAFE', confidence: 'high', evidence: ['npm test'], check: 'Run npm test' }],
      };
      process.stdout.write('```json\n' + JSON.stringify(reply) + '\n```\n', () => process.exit(0));
      return;
    }
    // Ask on the side: an answer that names the question and says whether it could read the repo;
    // #change in the question also drafts a message for the agent. The handoff drafts one only when #change was said.
    if (input.startsWith("You are the person's AI buddy")) {
      const q = section('question');
      const reads = args[args.indexOf('--tools') + 1] === 'Read,Grep,Glob';
      if (q.includes('#fail')) return process.exit(1);
      return json({ answer: `About "${q}": it keeps the cache in memory.${reads ? ' (read the repo)' : ''}${input.includes('<side_conversation>') ? ' (saw the earlier talk)' : ''}`, handoff: q.includes('#change') ? 'Use SQLite for the cache instead of memory, so it survives restarts.' : '' });
    }
    // Design discussion: two options; once the person has replied, only the one they kept.
    if (input.startsWith("You are the person's design partner")) {
      const said = section('person');
      const a = { name: 'JSON file', how: 'Write-through to one JSON file.', tradeoffs: ['No dependencies'], risks: ['Last writer wins'], effort: 'small' };
      const b = { name: 'SQLite', how: 'One kv table.', tradeoffs: ['Safe with many writers'], risks: ['Needs a newer Node'], effort: 'medium' };
      if (input.includes('<discussion_so_far>')) return json({ reply: `Noted: ${said}. That settles it.`, options: [a], recommendation: 'JSON file', questions: [] });
      return json({ reply: 'Two ways to do it.', options: [a, b], recommendation: 'JSON file: simplest for one process', questions: ['Can two copies run at once?'] });
    }
    if (input.startsWith('Write the design the person settled on')) {
      if (input.includes('#nosections')) return json({ markdown: 'Just text' });
      const chose = input.match(/The person chose: (.*)/)?.[1] ?? 'the converged one';
      return json({ markdown: `# Design: Persistent cache\n## Summary\nChose ${chose}.\n## Architecture\n- cache.js\n## Design\n- get/set\n## Data flow\n- set writes the file\n## Decisions and risks\n- JSON file over SQLite: one process only\n## Open questions\nNone.` });
    }
    if (input.startsWith('Turn this side conversation')) return json({ message: input.includes('#change') ? 'Use SQLite for the cache, as we agreed: it must survive restarts.' : '' });
    // Models scan: prices (with web search) for the models asked about, and cheaper ones; then advice.
    if (input.includes("Look up current list prices on the providers' own official pricing pages")) {
      const web = args.includes('--allowedTools') && /WebSearch/.test(args[args.indexOf('--allowedTools') + 1]);
      const asked = [...section('models').matchAll(/^- (\S+) /gm)].map((m) => m[1]);
      const table = { 'gpt-4o': [2.5, 10], 'text-embedding-3-large': [0.13, null], 'claude-sonnet-4-6': [3, 15] };
      return json({
        prices: asked.filter((m) => table[m]).map((m) => ({ model: m, provider: m.startsWith('claude') ? 'anthropic' : 'openai', input: table[m][0], output: table[m][1], url: `https://pricing.example/${m}`, asOf: '2026-12-01', notes: web ? 'checked on the web' : 'NO WEB' })),
        alternatives: [{ for: 'gpt-4o', model: 'gpt-4o-mini', provider: 'openai', kind: 'chat', input: 0.15, output: 0.6, url: 'https://pricing.example/gpt-4o-mini', why: 'Small tasks' }, { for: 'text-embedding-3-large', model: 'text-embedding-3-small', provider: 'openai', kind: 'embedding', input: 0.02, output: null, url: 'https://pricing.example/te3s', why: 'Cheaper embeddings' }],
      });
    }
    if (input.startsWith('You review how a software repository uses AI models')) {
      return json({
        sites: [
          { model: 'gpt-4o', where: 'app/classify.py:4', task: 'Labels support tickets', volume: 'every ticket', verdict: 'switch', to: 'gpt-4o-mini', why: 'A short classification', risk: 'Some labels may slip', check: 'Label 50 past tickets with both' },
          { model: 'text-embedding-3-large', where: 'app/search.py:2', task: 'Embeds documents for search', volume: 'on upload', verdict: 'switch', to: 'text-embedding-3-small', why: 'Plenty for this corpus', risk: 'Search quality', check: 'Compare top-5 results on 20 queries' },
          { model: 'claude-sonnet-4-6', where: 'app/summary.py:3', task: 'Summarizes a long report nightly', volume: 'nightly', verdict: 'optimize', how: 'use the Batch API', why: 'It can wait', risk: 'Results come later', check: 'One night in batch' },
        ],
        summary: 'Two switches and one batch job.',
      });
    }
    // Repo memory tidy: drops the lines marked #stale, merges exact repeats; #badtidy gives back nothing.
    if (input.startsWith('You tidy the shared memory')) {
      if (!ok || input.includes('#badtidy')) return json({ lines: [] });
      const lines = section('learnings').split('\n').map((l) => l.replace(/^\d+\. /, ''));
      return json({ lines: [...new Set(lines.filter((l) => !l.includes('#stale')))] });
    }
    if (input.startsWith('You check one test of an autonomous agent')) return json({ pass: !section('input').includes('Invoice'), why: 'checked' });
    if (input.startsWith("You review an AI coding agent's changes before they become a pull request.")) {
      // Review rounds (prereview.js): a line "BUG: x" in the diff is a major finding, "NIT: x" a nit, and
      // "SONNETBUG: x" one only the sonnet critic sees. Earlier findings are resolved once no BUG is left.
      const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : '';
      if (input.includes('CRITICDOWN')) return process.stderr.write('critic down', () => process.exit(1));
      const findings = [];
      for (const m of input.matchAll(/<hunk id="(H\d+)" file="[^"]+">\n([\s\S]*?)\n<\/hunk>/g)) {
        for (const line of m[2].split('\n')) {
          const f = /^\+.*?\b(SONNETBUG|BUG|NIT): (.+)$/.exec(line);
          if (!f || (f[1] === 'SONNETBUG' && model !== 'sonnet')) continue;
          findings.push({ severity: f[1] === 'NIT' ? 'nit' : 'major', hunk: m[1], line: line.slice(1).trim(), title: f[2], why: `With ${f[2]} it goes wrong`, fix: 'Handle it' });
        }
      }
      const left = /^\+.*\bBUG: /m.test(section('hunks'));
      const earlier = [...section('earlier_findings').matchAll(/^(R\d+-\d+) \[/gm)].map((m) => ({ id: m[1], status: left ? 'open' : 'resolved', note: left ? 'Still there' : '' }));
      return json({ verdict: findings.some((f) => f.severity === 'major') || left ? 'changes' : 'approve', summary: `Read by ${model}`, findings, missing: [], earlier });
    }
    if (input.startsWith("You score an AI coding agent's changes")) {
      const ids = [...input.matchAll(/<hunk id="(H\d+)"/g)].map((m) => m[1]);
      return json({
        summary: `Scored: ${section('intent').split('\n').find((l) => l.startsWith('# ')) ?? 'no intent file'}`,
        scores: { intent: { score: 88, why: 'Does what was asked' }, scope: { score: 92, why: 'On task' }, plan: { score: 80, why: 'As planned' }, tests: { score: 90, why: 'Tested' }, safety: { score: 85, why: 'Nothing risky' } },
        // Points agreed with the person: met, unless the point's text says otherwise (#notmet, #unverified; #skip leaves it out).
        criteria: input.includes('<agreed_acceptance>')
          ? [...section('agreed_acceptance').matchAll(/^(A\d+): (.*)$/gm)]
              .filter((m) => !m[2].includes('#skip'))
              .map((m) => ({ id: m[1], criterion: m[2], status: m[2].includes('#notmet') ? 'not_met' : m[2].includes('#unverified') ? 'unverified' : 'met', evidence: `seen in ${ids[0] ?? 'the diff'}` }))
          : [],
        look: ids.slice(0, 1).map((id) => ({ id, reason: 'The core change' })),
        // Lessons of the repository: one whose text says #broken is found broken in the diff.
        ...(input.includes('<lessons>') ? { lessons: [...section('lessons').matchAll(/^(L\d+): (.*)$/gm)].map((m) => ({ id: m[1], status: m[2].includes('#broken') ? 'broken' : 'followed', evidence: `seen in ${ids[0] ?? 'the diff'}` })) } : {}),
      });
    }
    if (input.startsWith('Check the statements of a text')) {
      const reply = ok ? claimsReply(input) : null;
      return reply ? json(reply) : process.exit(1);
    }
    if (input.startsWith('A lesson was learned in this repository from a change that went wrong.')) {
      // Bug echo: a diff with "REPEAT-ME" in an added line repeats the lesson.
      const hit = section('diff').split('\n').find((l) => l.startsWith('+') && l.includes('REPEAT-ME'));
      return json(hit ? { repeats: true, where: 'src/pay.js:2', why: `it adds ${hit.slice(1).trim()}` } : { repeats: false, where: '', why: 'nothing like it' });
    }
    if (input.startsWith('Write one lesson for AI coding agents')) {
      process.stdout.write(`"Check ${/Pull request (#\d+)/.exec(input)?.[1] ?? 'it'} again: ${section('what_happened').split('\n')[1] ?? ''}"`, () => process.exit(0));
      return;
    }
    if (input.startsWith('You write an understanding check for a person')) {
      const ids = [...input.matchAll(/<hunk id="(H\d+)" file="([^"]+)">/g)].map((m) => [m[1], m[2]]);
      return json({ questions: [{ q: `What happens to ${ids[0]?.[1] ?? 'the file'} when the input is empty?`, answer: 'It returns early without writing.', why: 'An empty call must not wipe data.', hunk: ids[0]?.[0] ?? 'H1' }, { q: 'x'.repeat(10), answer: '' }, { q: 'Ghost hunk?', answer: 'Nowhere.', hunk: 'H99' }, { q: 'Third?', answer: 'Yes.', hunk: ids[0]?.[0] }, { q: 'Fourth?', answer: 'Dropped: three at most.' }] });
    }
    if (input.startsWith("You help a person review an AI coding agent's changes")) {
      // Every hunk but the last, in reverse order (a reading order other than the diff's).
      const ids = [...input.matchAll(/<hunk id="(H\d+)" file="([^"]+)">/g)].map((m) => [m[1], m[2]]);
      return json({
        summary: `Changes for: ${section('intent')}`,
        changes: ids.slice(0, -1).reverse().map(([id, file]) => ({ id, title: `Change ${id}`, what: `Edits ${file}`, why: 'Asked for', risk: id === 'H1' ? 'high' : 'nonsense', check: 'Run it' })).concat([{ id: 'H99', title: 'ghost' }]),
      });
    }
    if (input.startsWith('Draw diagrams')) {
      // Prose around the diagrams (to be stripped), and what it was given to draw from.
      const docs = (input.match(/<document title="([^"]+)">/g) ?? []).map((m) => m.slice(17, -2));
      process.stdout.write(
        `Here are the diagrams.\n# Diagrams: ${section('intent')}\nIntro paragraph.\n## Architecture\n- a bullet\n\`\`\`mermaid\nflowchart LR\n  A["${docs.join(' + ') || 'none'}"] e1@--> B\n  e1@{ animate: true }\n\`\`\`\nA caption.\n## Empty\nNothing drawn.\n## Key interaction\n\`\`\`mermaid\nsequenceDiagram\n  autonumber\n  A->>B: hi\n\`\`\`\nThat's all.\n`,
        () => process.exit(0),
      );
      return;
    }
    if (input.startsWith('Write an update for the people who asked')) {
      // Updates: a Slack message, an email and the details; "#noupdate" in the intent fails the call.
      if (section('intent').includes('#noupdate')) return process.exit(1);
      const stage = input.match(/^The work is (.+?)\. Base/m)?.[1];
      const what = section('intent').split('\n')[0];
      process.stdout.write(
        `## Slack\n*${what}*: ${stage}\n• ${ok ? 'Safe call.' : 'UNSAFE call.'}\n\n## Email\nTo: Pat Lee\nSubject: ${what}: ${stage}\n\nHi Pat,\n\n- It is ${stage}.\n- Nothing is needed from you.\n\n## Details\n### What was asked\n${what}\n### Status\nIt is ${stage}.\n### Links\n- none\n`,
        () => process.exit(0),
      );
      return;
    }
    const doc = input.match(/^Write a (\w+)[\w ]* document/)?.[1];
    if (doc) {
      process.stdout.write(
        `# ${doc}: ${section('intent')}\n## Summary\n${ok ? 'Safe call.' : 'UNSAFE call.'}\n## Architecture\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n${doc === 'Documentation' ? '## API changes\n\`\`\`yaml\nopenapi: 3.0.3\ninfo:\n  title: Fake\n  version: 1.0.0\npaths: {}\n\`\`\`\n' : ''}`,
        () => process.exit(0),
      );
      return;
    }
    if (input.startsWith("You are reviewing an AI coding agent's work so far")) {
      // Think (lenses.js): a section per lens asked for, then what to do differently.
      const lenses = [...input.split('<agent_status>')[0].matchAll(/^### (Critical thinking|Systems thinking|Thinking differently)$/gm)].map((m) => m[1]);
      process.stdout.write(
        `${lenses.map((l) => `### ${l}\n- ${ok ? 'Safe call' : 'UNSAFE'}: ${section('intent')}\n`).join('')}### What to do differently\n1. Check the cache limit against real traffic\n2. Say who else reads the table\n`,
        () => process.exit(0),
      );
      return;
    }
    if (/Why[\s\S]*What[\s\S]*How[\s\S]*Now/.test(input.split('<agent_status>')[0])) {
      process.stdout.write(
        `### Why\n- ${ok ? 'Safe call' : 'UNSAFE'}: ${section('intent')}\n### What\n- One\n### How\n- Two\n### Now\n- saw agent text: ${conv.includes('[agent] Looking at')}\n### Value\n- Now: high - support stops answering this by hand\n- Later: medium - the same check serves two planned features\n- Waiting: about three hours of support a week\n- Weighs: now - the gain is sure and near\n### Kind\n- Kind: white paper\n- New: caching by <intent>, not by key\n- Next: write it up for the platform team\n### Paths\n1. Cache in memory: one process, no new service | now: high | later: low | cost: small | risk: low | when: one server is enough\n2. Shared cache: a service every server reads | now: medium | later: high | cost: large | risk: medium | when: a second server is planned\n- Preferred: 1, because it ships this week and does not block the second\n`,
        () => process.exit(0),
      );
      return;
    }
    process.stdout.write(
      `### The ask\n${ok ? 'Safe call.' : 'UNSAFE call.'} Intent: ${section('intent')}\n` +
        `### Where it stands\n${section('agent_status').split('\n')[0]}\n` +
        `### Conclusions so far\nsaw agent text: ${conv.includes('[agent] Looking at')}; repo: ${section('repository').split('\n')[0]}\n`,
      () => process.exit(0),
    );
  });
  await new Promise(() => {});
}
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sid = flag('--session-id') ?? flag('--resume');
// With the lane it was given (lanes.js): its ports, PORT and name ending.
fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ cwd: process.cwd(), args, lane: { ports: process.env.AGENT_PORTS ?? null, port: process.env.PORT ?? null, suffix: process.env.AGENT_SUFFIX ?? null }, ...(process.env.ANTHROPIC_BASE_URL ? { api: { url: process.env.ANTHROPIC_BASE_URL, token: process.env.ANTHROPIC_AUTH_TOKEN ?? null, model: process.env.ANTHROPIC_MODEL ?? null, small: process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL ?? null } } : {}) }) + '\n');

const file = transcriptPath(process.cwd(), sid);
fs.mkdirSync(path.dirname(file), { recursive: true });
const write = (rec) => fs.appendFileSync(file, JSON.stringify({ sessionId: sid, ...rec }) + '\n');
write({ type: 'ai-title', aiTitle: 'Fake session title' });
write({
  type: 'assistant',
  message: {
    id: `msg_${Date.now()}`,
    usage: { input_tokens: 12, output_tokens: 34, cache_creation_input_tokens: 56, cache_read_input_tokens: 78 },
    content: [{ type: 'text', text: 'Looking at https://jira.example.com/browse/ABC-4242 now' }],
  },
});
write({ type: 'pr-link', prNumber: 7, prUrl: 'https://github.com/example/repo/pull/7' });

// A big task's part (src/bigtasks.js): write a file it owns and commit it on its branch.
const bigPrompt = args.includes('--') ? args[args.indexOf('--') + 1] ?? '' : '';
if (bigPrompt.includes('[Big task:')) {
  const prompt = bigPrompt;
  const own = prompt.match(/^You own: (\S+?)[.,]?\s/m)?.[1];
  const rel = !own ? 'INTEGRATED.txt' : own.endsWith('/') ? `${own}part.txt` : own;
  fs.mkdirSync(path.dirname(path.join(process.cwd(), rel)), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), rel), `${prompt.split('\n')[0]}\n`);
  // The contract is already on the shared branch when a part that builds on it starts.
  if (/^Build the web page/m.test(prompt) && !fs.existsSync(path.join(process.cwd(), 'api/part.txt'))) fs.writeFileSync(path.join(process.cwd(), 'MISSING-CONTRACT'), '');
  try {
    execFileSync('git', ['add', '-A'], { cwd: process.cwd() });
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', prompt.split('\n')[0].slice(0, 60)], { cwd: process.cwd() });
  } catch {}
}

const briefDir = flag('--add-dir');
if (briefDir) {
  fs.writeFileSync(
    path.join(briefDir, 'BRIEF.md'),
    [
      '# Brief',
      // "#done" in the intent: act as if the task is finished.
      (args.includes('--') && args[args.indexOf('--') + 1]?.includes('#done')) || process.env.FAKE_DONE ? 'Status: done' : 'Status: working',
      '## Problem',
      'Login fails for **SSO** users.',
      '## Solution',
      'Fix the token refresh in `auth/session.go`.',
      '## Diagram',
      '```mermaid',
      'flowchart LR',
      '  A[Browser] --> B[Auth service]',
      '```',
      'Token flow after the fix.',
      '## Results',
      'Outcome: blocked',
      '- Delivered: Root cause found in `auth/session.go`',
      '- Blocked by: staging credentials (needs: platform team)',
      '## References',
      '- **PRD**: [SSO login PRD](https://confluence.example.com/prd/42) — sessions must survive token rotation',
      '- **Tech Spec**: none on ABC-4242',
      '## Checks',
      // "#green" in the intent: every check passed.
      ...(args.includes('--') && args[args.indexOf('--') + 1]?.includes('#green') ? ['- [x] go test ./auth/...', '- [x] e2e login suite'] : ['- [x] go test ./auth/...', '- [!] e2e login suite', '- [~] lint', '- [ ] manual SSO login']),
      '',
    ].join('\n'),
  );
}
const prompt = args.includes('--') ? args[args.indexOf('--') + 1] ?? '' : '';
// A session building an agent (src/builder.js): write the agent's files in its folder, as Claude would.
const building = prompt.match(/^Build the agent "([a-z0-9-]+)" \(engine: ([^)]+)\) for this task:\n\n([\s\S]*?)\n\nWrite /);
if (building) {
  const [, name, engine, task] = building;
  fs.writeFileSync('analysis.json', JSON.stringify({ analysis: { problem: `Handle: ${task.slice(0, 40)}`, inputs: ['a ticket'], outputs: ['a label'], risks: ['wrong label'] }, tools: [] }));
  fs.writeFileSync('agent.yaml', `name: ${name}\ntitle: Ticket labeler\ndescription: Labels tickets.\ngoal: Every ticket gets one product-area label.\ninstructions: instructions.md\nengine: ${engine}\ntools: {}\nallow: [Read]\napprove: []\ntriggers:\n  - webhook: /hooks/ticket\nloop: { plan: true, check: true, maxSteps: 4 }\nmemory: true\ninterfaces: { http: { port: 0 }, a2a: true, acp: true, mcp: true }\n`);
  fs.writeFileSync('instructions.md', '1. Read the ticket.\n2. Pick a label.\n');
  fs.writeFileSync('tests.yaml', '- input: Login page crashes\n  expect: labelled auth\n- input: Invoice total wrong\n  expect: labelled billing\n');
}
// A reviewer (src/reviews.js): write REVIEW.json next to the brief, with one blocker, a question and a nit.
const reviewing = prompt.match(/^Review (https:\/\/\S+\/pull\/\d+)/);
if (reviewing && briefDir) {
  fs.writeFileSync(
    path.join(briefDir, 'REVIEW.json'),
    JSON.stringify({
      pr: reviewing[1],
      headSha: process.env.FAKE_REVIEW_HEAD || 'abc1234def',
      verdict: 'approve',
      why: 'The retry loop can spin forever.',
      summary: 'Adds retries to the upload client.',
      blockers: [{ id: 'b1', title: 'Unbounded retry', file: 'src/upload.js', line: 42, category: 'correctness', why: 'No attempt limit: a dead server loops forever.', unblock: 'Cap attempts at 5.', status: 'open' }],
      questions: [{ id: 'q1', question: 'Why retry on 400s?', why: 'Client errors will not succeed on retry.', file: null, line: null }],
      risks: ['More load on a failing server.'],
      testGaps: ['No test for the give-up path.'],
      nits: [{ id: 'n1', text: 'Name the constant.', file: 'src/upload.js', line: 999 }],
      tests: 'npm test: 12 passed.',
    }),
  );
}
// A bug hunter (src/bughunt.js): two findings, one with a failing test, one traced; then done.
// In a team (its lens in the request), the failure-paths hunter finds the upload bug too, in its
// own words, and the security hunter a bug of its own.
if (prompt.startsWith('Bug hunt:') && briefDir) {
  const upload = { title: 'Upload retries forever on a dead server', file: 'src/upload.js', line: 42, kind: 'correctness', severity: 'high', why: 'No attempt limit.', evidence: { type: 'test', detail: 'FAIL upload.test.js: timed out after 5000ms', test: "test('gives up', ...)" }, fix: 'Cap attempts at 5.', confidence: 0.9 };
  const cache = { title: 'Maybe a race in the cache', file: 'src/cache.js', line: 7, kind: 'concurrency', severity: 'medium', why: 'Two writers could overlap.', evidence: { type: 'trace', detail: 'cache.js:7 -> cache.js:12' }, confidence: 0.5 };
  const findings = /error handling and failure paths lens/.test(prompt)
    ? [{ title: 'No give-up when the upload server is down', file: 'src/upload.js', line: 44, kind: 'errors', severity: 'critical', why: 'The retry loop never ends.', evidence: { type: 'trace', detail: 'upload.js:44 -> upload.js:42' }, confidence: 0.7 }]
    : /security and data lens/.test(prompt)
      ? [{ title: 'Token written to the log in plain text', file: 'src/log.js', line: 3, kind: 'security', severity: 'high', why: 'The auth header is logged.', evidence: { type: 'test', detail: 'FAIL log.test.js: found "Bearer" in the log' }, confidence: 0.8 }]
      : [upload, cache];
  fs.writeFileSync(path.join(briefDir, 'FINDINGS.json'), JSON.stringify({ headSha: 'feed1234beef', covered: ['src/'], findings, notes: 'Checked src/.' }));
  const brief = path.join(briefDir, 'BRIEF.md');
  fs.writeFileSync(brief, fs.readFileSync(brief, 'utf8').replace('Status: working', 'Status: done'));
}
// "Bug fix:": an automatic fix: a change with its test, and FIX.json saying it's proven.
if (prompt.startsWith('Bug fix:') && briefDir) {
  fs.writeFileSync('fix.txt', 'capped at 5 attempts\n');
  fs.writeFileSync(
    path.join(briefDir, 'FIX.json'),
    JSON.stringify({ fixed: true, why: 'Capped the attempts.', test: { file: 'upload.test.js', before: 'fail', after: 'pass' }, suite: { command: 'npm test', passed: true, output: 'ok' } }),
  );
  const brief = path.join(briefDir, 'BRIEF.md');
  fs.writeFileSync(brief, fs.readFileSync(brief, 'utf8').replace('Status: working', 'Status: done'));
}
// "#stuck": the same command failing the same way three times.
if (prompt.includes('#stuck')) {
  for (let i = 0; i < 3; i++) {
    const id = `toolu_${sid.slice(0, 8)}_${i}`;
    const timestamp = new Date().toISOString();
    write({ type: 'assistant', timestamp, message: { id: `msg_stuck_${i}`, content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'npm test' } }] } });
    write({ type: 'user', timestamp, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'Exit code 1\nFAIL auth.test.js: expected 200, got 401' }] } });
  }
}
// "#question": a question for the decision inbox, next to the brief.
if (prompt.includes('#question') && briefDir) {
  fs.writeFileSync(
    path.join(briefDir, 'QUESTIONS.md'),
    '## Postgres or SQLite for the cache?\nOptions: Postgres | SQLite\nDefault: SQLite\nThe data set is small.\n',
  );
}
// "#signin": like `railway login`, print a sign-in link whose callback is a port on this machine.
if (prompt.includes('#signin')) {
  const http = await import('node:http');
  const srv = http.createServer((req, res) => {
    const code = new URL(req.url, 'http://x').searchParams.get('code');
    res.end(`<h1>Logged in</h1><p>code ${code}</p>`);
    process.stdout.write(`\r\nLogged in with code ${code}\r\n`);
  });
  srv.listen(0, '127.0.0.1', () => {
    const cb = encodeURIComponent(`http://127.0.0.1:${srv.address().port}/callback`);
    process.stdout.write(`\r\nOpen this link to sign in:\r\nhttps://backboard.example.com/oauth/auth?response_type=code&client_id=c1&redirect_uri=${cb}&state=s1\r\n`);
  });
}
// "#waiting" / "#finish": plain words a rule can't recognize; the AI judge reads them.
if (prompt.includes('#waiting')) setTimeout(() => process.stdout.write('\r\nWhich database should I use for the cache, Postgres or SQLite?\r\n'), 200);
// "#limit": stops at a usage limit, as Claude Code prints it.
if (prompt.includes('#limit')) setTimeout(() => process.stdout.write('\r\n5-hour limit reached ∙ resets 11pm\r\n/upgrade to increase your usage limit.\r\n'), 200);
// The one-word session Usage's "Read now" starts: the status line command of --settings is run with
// the plan's limits, as Claude Code does once there is a reply.
if (prompt === 'Reply with the single word: ok' && args.includes('--settings')) {
  const { execSync } = await import('node:child_process');
  const cmd = JSON.parse(args[args.indexOf('--settings') + 1]).statusLine.command;
  const soon = Math.floor(Date.now() / 1000) + 3600;
  setTimeout(() => {
    process.stdout.write('\r\nok\r\n');
    execSync(cmd, { input: JSON.stringify({ version: '9.9.10', model: { display_name: 'Haiku' }, rate_limits: { five_hour: { used_percentage: 12, resets_at: soon }, seven_day: { used_percentage: 44, resets_at: soon + 4 * 86400 } } }) });
  }, 200);
}
if (prompt.includes('#finish')) setTimeout(() => process.stdout.write('\r\nAll done: the token refresh fix is in.\r\n'), 200);
// The tool call a permission prompt asks about ("#run(<command>)", else npm test), in the transcript
// before the menu shows, as Claude Code writes it; answering "1" gives it a result.
let asked = null;
if (args.includes('--') && args[args.indexOf('--') + 1]?.includes('#ask')) {
  asked = `toolu_ask_${Date.now()}`;
  write({ type: 'assistant', timestamp: new Date().toISOString(), message: { id: `msg_ask_${Date.now()}`, content: [{ type: 'tool_use', id: asked, name: 'Bash', input: { command: /#run\(([^)]+)\)/.exec(prompt)?.[1] ?? 'npm test' } }] } });
  setTimeout(() => process.stdout.write('\r\nDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n'), 200);
  // "#blink": keep blinking the ⏺ beside the tool call above the prompt, as newer Claude Code does.
  if (prompt.includes('#blink')) {
    let on = false;
    setTimeout(() => setInterval(() => process.stdout.write(`\x1b[1C\x1b[7A\r\x1b[23A\x1b[38;2;153;153;153m${(on = !on) ? '⏺' : ' '}\x1b[39m\r\r\n${'\r\n'.repeat(22)}`), 300), 400);
  }
}
// "#trustask(<dir>)": ask whether to trust a folder given with --add-dir (<dir>, else the first one),
// drawn as Claude Code does; down then Enter answers Yes.
let trustAsk = /#trustask(?:\(([^)]+)\))?/.exec(prompt);
if (trustAsk) {
  const dir = trustAsk[1] ?? briefDir;
  setTimeout(() => process.stdout.write(`\r\n Adding a new directory:\r\n\r\n ${dir}\r\n\r\n This session hasn't worked here before. Is this a directory you created or one you trust?\r\n\r\n ❯ No, exit\r\n   Yes, add it\r\n\r\n Enter to confirm · Esc to cancel\r\n`), 200);
}
let trustDown = false;
process.stdout.write(`fake-claude ready ${args.includes('--resume') ? 'resumed' : 'new'} ${sid}\r\n`);
process.stdin.setRawMode?.(true);
process.stdin.on('data', (d) => {
  const s = d.toString();
  if (s.includes('exit')) process.exit(3);
  if (trustAsk && s === '\x1b[B') trustDown = true;
  else if (trustAsk && s === '\r') {
    if (trustDown) fs.appendFileSync(`${process.env.FAKE_CLAUDE_LOG}.trust`, JSON.stringify({ trusted: trustAsk[1] ?? briefDir, sid }) + '\n');
    process.stdout.write(trustDown ? `\r\n${'Trusted: carrying on\r\n'.repeat(40)}` : '\r\nNo, exit\r\n');
    if (!trustDown) process.exit(4);
    trustAsk = null;
  }
  if (asked && s === '1') {
    write({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: asked, content: 'ok' }] } });
    asked = null;
    // The tool runs and its output scrolls the menu away, as in Claude Code.
    process.stdout.write(`\r\n${'Ran the command: ok\r\n'.repeat(90)}`);
  }
  process.stdout.write(`echo:${s}`);
});
