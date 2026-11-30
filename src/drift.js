// Drift: where an agent's change goes against the person's system design (systemdesign.js). The
// files it changed are put in the design's parts (by each part's "Code:" paths); what they import
// is put in parts the same way; an import of a part the design says it never uses is drift, and
// one of a part it doesn't list under "Uses" is noted. Read from the files, no model. Imports are
// read for JavaScript and TypeScript (import, require, import()) and Python (import, from … import).
import fs from 'node:fs';
import path from 'node:path';
import { pathMatcher } from './standards.js';

const JS = /\.(m?[jt]sx?|cjs|cts|mts)$/;
const PY = /\.py$/;
const MAX_FILES = 200;

/** The module names a file imports. */
export function importsOf(file, text) {
  const out = new Set();
  if (JS.test(file)) {
    for (const m of String(text).matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)) out.add(m[1]);
  } else if (PY.test(file)) {
    for (const m of String(text).matchAll(/^\s*from\s+([.\w]+)\s+import\b|^\s*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm)) {
      if (m[1]) out.add(m[1]);
      else for (const x of m[2].split(',')) out.add(x.trim());
    }
  }
  return [...out];
}

/** Where an import points in the repository (a path, without extension guessing), or null for a package. */
export function resolveImport(from, spec) {
  if (spec.startsWith('.') && JS.test(from)) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  if (PY.test(from)) {
    const dots = /^\.+/.exec(spec)?.[0].length ?? 0;
    const rest = spec.slice(dots).replace(/\./g, '/');
    if (dots) return path.posix.normalize(path.posix.join(path.posix.dirname(from), ...Array(dots - 1).fill('..'), rest));
    return rest; // absolute: from the repository root (src layouts are matched by the part's paths)
  }
  if (spec.startsWith('/')) return spec.slice(1);
  return null;
}

/** The part a path belongs to: the first whose Code paths match it (a path, or the path as a folder). */
export function partOf(file, parts) {
  for (const p of parts) {
    if (p.code.some((g) => {
      const t = pathMatcher(g);
      return t(file) || t(`${file}/x`) || t(`${file}.js`) || t(`${file}.ts`) || t(`${file}.py`);
    })) return p;
  }
  return null;
}

/**
 * The drift in a change: [{ file, part, to, spec, rule: 'never' | 'unlisted' }], each file and
 * part pair once. `files`: changed paths relative to the repository; `read(path)`: its text now.
 */
export function driftOf({ parts, files, read }) {
  const ruled = parts.filter((p) => p.code.length);
  if (!ruled.length) return [];
  const found = [];
  const seen = new Set();
  for (const file of files.slice(0, MAX_FILES)) {
    const from = partOf(file, ruled);
    if (!from) continue;
    let text = '';
    try {
      text = read(file);
    } catch {
      continue;
    }
    for (const spec of importsOf(file, text)) {
      const target = resolveImport(file, spec);
      if (!target) continue;
      const to = partOf(target, ruled);
      if (!to || to === from) continue;
      const name = to.name.toLowerCase();
      const rule = from.never.includes(name) ? 'never' : from.uses.length && !from.uses.includes(name) ? 'unlisted' : null;
      const key = `${file}|${to.name}`;
      if (!rule || seen.has(key)) continue;
      seen.add(key);
      found.push({ file, part: from.name, to: to.name, spec, rule });
    }
  }
  return found;
}

/** Drift in an agent's folder for the files it changed. */
export function driftIn(workdir, parts, files) {
  return driftOf({ parts, files, read: (f) => fs.readFileSync(path.join(workdir, f), 'utf8') });
}

/** One line for the scorecard and Read first. */
export function driftLine(found) {
  const never = found.filter((d) => d.rule === 'never');
  const unlisted = found.filter((d) => d.rule === 'unlisted');
  if (!found.length) return null;
  const say = (d) => `${d.file} (${d.part}) uses ${d.to}`;
  return [never.length ? `${never.length} against the system design: ${never.slice(0, 4).map(say).join('; ')}` : '', unlisted.length ? `${unlisted.length} not in the design's Uses: ${unlisted.slice(0, 3).map(say).join('; ')}` : ''].filter(Boolean).join('; ');
}
