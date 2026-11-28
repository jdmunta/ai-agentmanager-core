// A pull request's size and where its lines are: under a high-risk path, other code, tests, docs,
// or lock files and the like. From the line counts GitHub gives per file. The high-risk paths are
// the ones marked in Standards; when a repository has none, paths that usually need a careful look
// (migrations, auth, payments, CI workflows...) stand in, marked as a guess.

const MAX_PATHS = 100;
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e)\/|[._-](test|spec)\.\w+$/i;
const DOC = /\.(md|mdx|rst|txt|adoc)$|(^|\/)docs?\//i;
const OTHER = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum|Gemfile\.lock|composer\.lock)$|\.(snap|svg|png|jpe?g|gif|ico|lock)$|(^|\/)(dist|vendor|generated)\//i;
const USUAL_RISK = /(^|\/)(migrations?|auth\w*|security|payments?|billing|secrets?|crypto)(\/|\.|_|$)|(^|\/)\.github\/workflows\/|(^|\/)Dockerfile$|\.(sql|tf)$/i;

/** gh's additions, deletions and files -> { add, del, files, paths: [[path, lines]] }, or null. */
export function prSize({ additions, deletions, files } = {}) {
  if (additions == null && deletions == null) return null;
  const list = Array.isArray(files) ? files : [];
  const paths = list
    .map((f) => [String(f?.path ?? ''), (Number(f?.additions) || 0) + (Number(f?.deletions) || 0)])
    .filter(([p]) => p)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_PATHS);
  return { add: Number(additions) || 0, del: Number(deletions) || 0, files: list.length, paths };
}

/**
 * Where a size's lines are: { risk, code, tests, docs, other, riskPaths: [path], guessed }.
 * `risky`: the paths under the repository's high-risk paths, or null when it marks none.
 */
export function sizeParts(size, risky = null) {
  const out = { risk: 0, code: 0, tests: 0, docs: 0, other: 0, riskPaths: [], guessed: risky === null };
  if (!size) return out;
  const marked = new Set(risky ?? []);
  let listed = 0;
  for (const [p, n] of size.paths ?? []) {
    listed += n;
    if (risky === null ? USUAL_RISK.test(p) : marked.has(p)) {
      out.risk += n;
      out.riskPaths.push(p);
    } else if (OTHER.test(p)) out.other += n;
    else if (TEST.test(p)) out.tests += n;
    else if (DOC.test(p)) out.docs += n;
    else out.code += n;
  }
  // Files past the ones listed count as code.
  out.code += Math.max(0, size.add + size.del - listed);
  return out;
}
