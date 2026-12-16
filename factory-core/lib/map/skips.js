// `factory map skips`: every file the map did not scan, with the reason and
// the evidence behind it, plus files scanned under suspicion (a folder name
// alone) with a paste-ready .gitattributes line.

import { readCoverage } from './build.js';
import { suggestionFor } from './classify.js';

const ev = (n) => (n.evidence || []).map((e) => `${e.rule}: ${e.detail}`).join('; ');

export function listSkips(root, map, { reason = null } = {}) {
  const skipped = [];
  const suspect = [];
  for (const [file, n] of Object.entries(map.nodes)) {
    if (n.kind !== 'file') continue;
    if (n.read === 'unread') skipped.push({ file, section: n.section, reason: n.reason, evidence: n.evidence || [] });
    if (n.tags?.includes('suspect-vendored')) suspect.push({ file, section: n.section, evidence: n.evidence || [], suggest: suggestionFor(file) });
  }
  for (const g of readCoverage(root)?.ignored || []) {
    for (const file of g.files) skipped.push({ file, section: null, reason: 'ignored-by-pattern', evidence: [{ rule: 'sections-ignore', detail: g.pattern }] });
  }
  const keep = (s) => !reason || s.reason === reason;
  const out = skipped.filter(keep).sort((a, b) => (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : a.file < b.file ? -1 : 1));
  const counts = {};
  for (const s of out) counts[s.reason] = (counts[s.reason] || 0) + 1;
  return { counts, skipped: out, suspect: reason ? [] : suspect };
}

export function formatSkips({ skipped, suspect }) {
  const lines = [];
  if (!skipped.length) lines.push('No file was skipped.');
  let current = null;
  for (const s of skipped) {
    if (s.reason !== current) {
      current = s.reason;
      if (lines.length) lines.push('');
      lines.push(`${current} (${skipped.filter((x) => x.reason === current).length})`);
    }
    const e = s.evidence.map((x) => `${x.rule}: ${x.detail}`).join('; ');
    lines.push(`  ${s.file}${e ? '  ' + e : ''}`);
  }
  if (suspect.length) {
    lines.push('');
    lines.push(`Scanned but suspect: a folder name alone, no proof it is third-party (${suspect.length})`);
    for (const s of suspect) lines.push(`  ${s.file}  ${ev(s)}`);
    lines.push('  If a folder really is third-party code, add its line to .gitattributes:');
    for (const line of [...new Set(suspect.map((s) => s.suggest))].sort()) lines.push(`    ${line}`);
  }
  return lines.join('\n');
}
