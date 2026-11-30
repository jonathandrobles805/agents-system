#!/usr/bin/env node
// CI: every file changed on a lane branch must be in the spec's Files to change / Files to create (or lane-owned docs).
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import { isMain } from './kitlib.js';

export function main(argv) {
  const ap = C.makeParser('ci_scope_diff.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const slug = C.laneSlug(root);
  if (!slug) return C.ok('scope-diff: not a lane branch (wt/<slug>); skipped');
  // fetch the base first (#56): a stale or missing base ref compared against the wrong commits
  const why = C.ensureBase(root, a.base);
  if (why) return C.fail(`scope-diff: ${why}`);
  // where specs live, as the base says: a branch cannot move paths.work to a folder of its own
  const work = C.baseWorkRoot(root, a.base);
  // the allow-list comes from the spec as approved, the base's copy (Step 5): a lane that widens its own list is
  // checked against the list it was approved with
  const spec = C.laneSpec(root, a.base, slug);
  if (!spec) return C.fail(`scope-diff: lane branch for '${slug}' but ${work}/${slug}.md does not exist on ${a.base} or in the lane`);
  const [, change, create] = K.specFileLists(spec.path);
  // the lane-owned files come from the same derivation the edit guard and the shell scope check use, so CI cannot
  // allow a file the guard refuses to let the lane write (which is what happened to <slug>.review.md), nor refuse the
  // spec a fix or incident lane writes for itself. The lane's own diff starts at the merge-base, as changedFiles' a...b.
  let mergeBase = null;
  try {
    mergeBase = K.git(['merge-base', 'HEAD', a.base], root).trim() || null;
  } catch {
    // no common history with the base: changedFiles falls back to a two-dot diff, and the spec is not allowed
  }
  const allowed = [...change, ...create, ...K.laneOwnedFiles(work, slug, root, mergeBase), 'ROADMAP.md'];
  const extras = C.changedFiles(root, a.base).filter((f) => !K.globMatch(f, allowed));
  if (extras.length) {
    return C.fail('scope-diff: files changed outside the spec allow-list:\n  ' + extras.join('\n  ') + `\nAllowed: ${[...change, ...create].join(', ')}\n${spec.fromBase ? `\n(The list is the spec approved on ${a.base}; an edit to it in this branch does not count.)` : ''}\nAmend the spec and re-approve, or revert these files.`);
  }
  return C.ok(`scope-diff: ${C.changedFiles(root, a.base).length} changed file(s), all within spec '${slug}'${spec.fromBase ? ` as approved on ${a.base}` : ''}`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
