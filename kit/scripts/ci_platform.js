#!/usr/bin/env node
// CI: the approved platform rules are intact, the code follows them, and only an approval changes them.
// A project without docs/platform/PLATFORM.md on the branch and on the base passes: it has no platform rules yet.
import * as K from './kitlib.js';
import * as C from './ci_common.js';
import * as P from './platform.js';
import { isMain } from './kitlib.js';

const lockAt = (root, ref) => {
  const lines = C.fileLinesAt(root, P.LOCK, ref);
  if (!lines) return null;
  try {
    const lock = JSON.parse(lines.join('\n'));
    return C.isPlainObject(lock) ? lock : {};
  } catch {
    return {};
  }
};

/** What the branch did to the platform's own files that only an approval may do. */
export function changeProblems(root, base) {
  const changed = new Set(C.changedFiles(root, base));
  const out = [];
  const baseDoc = C.fileLinesAt(root, P.PLATFORM, base);
  // compared with where the branch left the base: an approval merged there since is not this branch's change
  const from = C.pyStrip(C.gitPy(['merge-base', base, 'HEAD'], root));
  const was = lockAt(root, from);
  const now = lockAt(root, null);
  if (baseDoc && !K.isFile(C.joinPath(root, P.PLATFORM))) out.push(`${P.PLATFORM} was removed; the rules cannot be deleted`);
  const touched = [P.PLATFORM, P.LOCK].filter((f) => changed.has(f));
  const branch = C.currentBranch(root);
  if (touched.length && (C.laneSlug(root) && !branch.startsWith('feature/') || /^spec\//.test(branch))) out.push(`a lane changed ${touched.join(' and ')}; only the owner changes the rules, outside a lane, with /zi-platform`);
  else if (touched.length && now) {
    const next = (was?.revision ?? 0) + 1;
    if (now.revision !== next) {
      const grew = Object.entries(now.baseline ?? {}).some(([k, n]) => n > (was?.baseline?.[k] ?? 0));
      out.push(`${touched.join(' and ')} changed but the lock is at revision ${now.revision}, not ${next}${grew ? ' (and its known debt grew)' : ''}; changes go through kit platform approve`);
    } else if ((now.previous_sha256 ?? null) !== (was?.sha256 ?? null)) out.push(`${P.LOCK} does not follow the base's approved revision`);
  }
  const locks = new Set(C.fileLinesAt(root, P.LOCKS, null) ?? []);
  if ((C.fileLinesAt(root, P.LOCKS, from) ?? []).some((l) => C.pyStrip(l) && !locks.has(l))) out.push(`${P.LOCKS} lost or changed a line; it is append-only`);
  return out;
}

export function main(argv) {
  const ap = C.makeParser('ci_platform.js', [{ flag: '--repo', default: '.' }, { flag: '--base', default: 'origin/main' }]);
  const a = C.parseArgs(ap, argv);
  const root = K.realResolve(a.repo);
  const why = C.ensureBase(root, a.base);
  if (why) return C.fail(`platform: ${why}`);
  const problems = [...P.integrityProblems(root), ...changeProblems(root, a.base)];
  const { violations, debt } = P.checkCode(root);
  problems.push(...violations.map(P.showHit));
  // debt only shrinks: what the base already fixed does not come back under the count the owner once accepted
  if (debt.length && !C.changedFiles(root, a.base).includes(P.LOCK)) {
    const was = P.debtAt(root, C.pyStrip(C.gitPy(['merge-base', a.base, 'HEAD'], root)));
    const seen = {};
    for (const h of debt) {
      const k = P.keyOf(h);
      seen[k] = (seen[k] ?? 0) + 1;
      if (seen[k] > (was[k] ?? 0)) problems.push(`${P.showHit(h)} (known debt that was already fixed; it cannot come back)`);
    }
  }
  if (problems.length) return C.fail('platform:\n  ' + problems.join('\n  '));
  const p = P.approved(root);
  if (!p) return C.ok('platform: no platform rules yet; run /zi-platform');
  return C.ok(`platform: the code follows revision ${p.revision}${debt.length ? `, ${debt.length} known debt` : ''}`);
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
