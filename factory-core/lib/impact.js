// The query side of the map: "if this changes, what else is connected?"
//
// This is what Step 3 asks the map. It only lists CANDIDATES with the reason
// and the line behind each one. Deciding which candidates must really change
// is Step 3's job (compiler, search, classification), not this script's.

import { matchesAny } from './glob.js';
import { listFiles } from './repo.js';
import { readCochange } from './map/cochange.js';
import { readMap } from './map/build.js';
import { loadSections } from './sections.js';
import { readCard, resolveCard, riskTagsFor } from './cards.js';

const TEST_FILE = /(^|\/)(__tests__|__mocks__|e2e|tests?)\/|\.(test|spec|e2e)\.[^./]+$/;
export const isTest = (f) => TEST_FILE.test(f);

export function impact(root, targets, { depth = 2 } = {}) {
  const map = readMap(root);
  const tree = loadSections(root);
  const out = new Map();
  const inn = new Map();
  for (const e of map.edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    if (!inn.has(e.to)) inn.set(e.to, []);
    out.get(e.from).push(e);
    inn.get(e.to).push(e);
  }
  const outOf = (n, type) => (out.get(n) || []).filter((e) => !type || e.type === type);
  const into = (n, type) => (inn.get(n) || []).filter((e) => !type || e.type === type);

  for (const t of targets) {
    if (!map.nodes[t]) throw new Error(`"${t}" is not in the map. Use a repo-relative file path or an id like route:/api/x, env:NAME, table:name, event:topic.`);
  }

  // ----- what the targets depend on (one step) -----
  const dependsOn = [];
  for (const t of targets) {
    for (const e of outOf(t)) {
      dependsOn.push({ node: e.to, type: e.type, at: e.at });
      if (e.type === 'calls') {
        for (const d of into(e.to, 'defines')) dependsOn.push({ node: d.from, type: 'route defined in', at: d.at, via: e.to });
      }
    }
  }

  // ----- who depends on the targets (breadth-first, limited depth) -----
  // Every reached file gets a score: the score of the file it was reached
  // from, times how strong that link is, times 0.6 for each extra step.
  // A link shared by many files (a module imported by 300 files, a handler
  // called from 200 places) is weak evidence for any one of them.
  const fan = (n) => 1 + Math.log10(Math.max(1, n));
  const reached = new Map(); // node -> { hop, reason, at, via, score }
  const queue = [];
  const scoreOf = (n) => (targets.includes(n) ? 1 : reached.get(n)?.score ?? 0);
  const visit = (node, hop, reason, at, via, weight) => {
    if (targets.includes(node)) return;
    const score = scoreOf(via) * weight * (hop > 1 ? 0.6 : 1);
    const prev = reached.get(node);
    if (prev) {
      if (score > prev.score) Object.assign(prev, { reason, at, via, score });
      return;
    }
    reached.set(node, { hop, reason, at, via, score });
    if (hop < depth) queue.push(node);
  };
  const expand = (node, hop) => {
    const kind = map.nodes[node]?.kind;
    if (kind === 'file') {
      const importers = into(node, 'imports');
      for (const e of importers) visit(e.from, hop, 'imports', e.at, node, 1 / fan(importers.length));
      for (const e of into(node, 'mocks')) visit(e.from, hop, 'mocks', e.at, node, 0.9);
      for (const e of into(node, 'declared')) visit(e.from, hop, `declared link${e.why ? ': ' + e.why : ''}`, e.at, node, 0.9);
      const hub = (type, back, label) => {
        for (const d of outOf(node, type)) {
          const others = into(d.to, back).filter((c) => c.from !== node);
          for (const c of others) visit(c.from, hop, `${label} ${d.to}`, c.at, node, 0.9 / fan(others.length) / fan(others.length));
        }
      };
      hub('defines', 'calls', 'calls');
      hub('emits', 'listens', 'listens to');
      for (const d of outOf(node, 'declares')) {
        if (!d.to.startsWith('table:')) continue;
        const users = into(d.to, 'uses-table');
        for (const u of users) visit(u.from, hop, `uses ${d.to}`, u.at, node, 0.9 / fan(users.length));
      }
    } else if (kind === 'route' || kind === 'key') {
      reached.has(node) || reached.set(node, { hop: 0, reason: 'target', at: '', via: null, score: 1 });
      const ends = [...into(node, 'defines'), ...into(node, 'calls')];
      for (const e of ends) visit(e.from, hop, `${e.type} ${node}`, e.at, node, 1 / fan(ends.length));
    } else if (kind === 'env' || kind === 'table' || kind === 'event') {
      reached.has(node) || reached.set(node, { hop: 0, reason: 'target', at: '', via: null, score: 1 });
      const ends = into(node);
      for (const e of ends) visit(e.from, hop, `${e.type} ${node}`, e.at, node, 1 / fan(ends.length));
    }
  };
  for (const t of targets) expand(t, 1);
  // A test file as the starting point: what matters is the code it tests.
  for (const t of targets) {
    if (!isTest(t)) continue;
    for (const e of outOf(t, 'imports')) {
      if (isTest(e.to) || targets.includes(e.to)) continue;
      visit(e.to, 1, 'tested by the starting file', e.at, t, 0.85);
    }
  }
  while (queue.length) {
    const n = queue.shift();
    expand(n, reached.get(n).hop + 1);
  }
  // Remove non-file hubs that were only placed to carry a score.
  for (const [n, r] of reached) if (r.reason === 'target') reached.delete(n);

  // Siblings: other files that use a module the changed file uses. They often
  // change together; the rarer the shared module, the stronger the hint.
  const siblings = [];
  for (const t of targets) {
    if (isTest(t)) continue;
    for (const dep of outOf(t, 'imports')) {
      const users = into(dep.to, 'imports').filter((e) => e.from !== t);
      for (const u of users) siblings.push({ file: u.from, via: dep.to, at: u.at, score: 0.5 / (fan(users.length) * fan(users.length)) });
    }
  }

  // ----- card rules: "if this changes, also update" -----
  const allFiles = listFiles(root, tree.ignore);
  const cardRules = [];
  const contracts = [];
  for (const t of targets) {
    const sec = map.nodes[t]?.section;
    if (!sec) continue;
    const card = resolveCard(root, tree, sec);
    for (const rule of card?.co_change || []) {
      if (!matchesAny(t, rule.when)) continue;
      for (const f of allFiles) {
        if (f !== t && matchesAny(f, rule.also_update)) cardRules.push({ file: f, because: t, why: rule.why || '' });
      }
    }
    for (const c of card?.contracts || []) {
      if (!matchesAny(t, c.files)) continue;
      const consumers = [...tree.nodes.keys()].filter((id) => (readCard(root, id)?.consumes || []).includes(sec));
      contracts.push({ contract: c.id, section: sec, file: t, consumed_by_sections: consumers });
    }
  }

  // ----- history: files that usually change with the targets -----
  const history = [];
  const co = readCochange(root);
  for (const p of co?.pairs || []) {
    for (const t of targets) {
      if (p.a === t) history.push({ file: p.b, together: p.together, ratio: p.ratio });
      if (p.b === t) history.push({ file: p.a, together: p.together, ratio: p.ratio });
    }
  }

  // ----- summary -----
  const impactedFiles = [...reached].filter(([n]) => map.nodes[n]?.kind === 'file');
  const consumers = [...reached].filter(([n]) => map.nodes[n]?.kind === 'consumer').map(([n, r]) => ({ consumer: n, ...r }));
  const involved = new Set([
    ...targets.filter((t) => map.nodes[t]?.kind === 'file'),
    ...impactedFiles.map(([f]) => f),
    ...cardRules.map((r) => r.file),
  ]);
  const sections = new Set();
  const risk = new Map();
  for (const f of involved) {
    const s = map.nodes[f]?.section;
    if (s) sections.add(s);
    for (const tag of riskTagsFor(root, tree, s, f)) {
      if (!risk.has(tag)) risk.set(tag, []);
      risk.get(tag).push(f);
    }
  }

  const bySection = {};
  for (const [f, r] of impactedFiles) {
    const s = map.nodes[f].section || '(no section)';
    (bySection[s] ||= []).push({ file: f, direct: r.hop === 1, reason: r.reason, at: r.at, via: r.via });
  }
  for (const list of Object.values(bySection)) list.sort((a, b) => Number(b.direct) - Number(a.direct) || (a.file < b.file ? -1 : 1));

  // ----- one ranked list of candidate files -----
  const candidates = new Map();
  const offer = (file, score, why) => {
    if (targets.includes(file) || map.nodes[file]?.kind !== 'file') return;
    const c = candidates.get(file) || { file, score: 0, why: [] };
    c.score = Math.max(c.score, score);
    c.why.push(why);
    candidates.set(file, c);
  };
  for (const [f, r] of reached) {
    if (map.nodes[f]?.kind !== 'file') continue;
    offer(f, r.score, `${r.reason} (${r.at})`);
  }
  for (const sb of siblings) offer(sb.file, sb.score, `also uses ${sb.via} (${sb.at})`);
  for (const t of targets) {
    for (const e of outOf(t, 'imports')) offer(e.to, isTest(t) ? 0.85 : 0.6, `imported by ${t} (${e.at})`);
  }
  for (const c of cardRules) offer(c.file, 0.9, `card rule: ${c.because}${c.why ? ' - ' + c.why : ''}`);
  for (const h of history) offer(h.file, 0.7 * h.ratio, `changed together ${h.together} times`);
  const ranked = [...candidates.values()]
    .map((c) => ({ ...c, score: Math.round(c.score * 100) / 100 }))
    .sort((a, b) => b.score - a.score || (a.file < b.file ? -1 : 1));

  return {
    targets,
    depth,
    candidates: ranked,
    sections: [...sections].sort(),
    risk_tags: Object.fromEntries([...risk].sort()),
    depends_on: dependsOn,
    impacted: bySection,
    outside_consumers: consumers,
    card_rules: cardRules,
    contracts,
    history,
  };
}

export function formatImpact(r) {
  const lines = [];
  lines.push(`Impact of: ${r.targets.join(', ')}  (depth ${r.depth})`);
  lines.push(`Sections involved: ${r.sections.join(', ') || 'none'}`);
  const tags = Object.keys(r.risk_tags);
  lines.push(`Risk tags: ${tags.length ? tags.join(', ') : 'none'}`);
  if (r.contracts.length) {
    lines.push('');
    lines.push('Part of a contract:');
    for (const c of r.contracts) {
      lines.push(`  ${c.file} is in contract "${c.contract}" of ${c.section}; sections that consume it: ${c.consumed_by_sections.join(', ') || 'none listed'}`);
    }
  }
  lines.push('');
  lines.push('Depends on (forward):');
  if (!r.depends_on.length) lines.push('  nothing found');
  for (const d of r.depends_on) lines.push(`  ${d.node}  [${d.type}]  ${d.at}`);
  lines.push('');
  lines.push('Depended on by (reverse), grouped by section:');
  const secs = Object.keys(r.impacted).sort();
  if (!secs.length) lines.push('  nothing found');
  for (const s of secs) {
    lines.push(`  ${s}`);
    for (const i of r.impacted[s]) {
      lines.push(`    ${i.direct ? 'direct  ' : 'indirect'}  ${i.file}  (${i.reason}, ${i.at}${i.direct ? '' : `, via ${i.via}`})`);
    }
  }
  lines.push('');
  lines.push('Ranked candidates (score 0-1, highest first):');
  if (!r.candidates.length) lines.push('  none');
  for (const c of r.candidates.slice(0, r.top || 30)) lines.push(`  ${c.score.toFixed(2)}  ${c.file}  (${c.why[0]})`);
  if (r.candidates.length > (r.top || 30)) lines.push(`  ... ${r.candidates.length - (r.top || 30)} more (use --json for all)`);
  if (r.outside_consumers.length) {
    lines.push('');
    lines.push('Outside consumers (cannot be changed in this repo):');
    for (const c of r.outside_consumers) lines.push(`  ${c.consumer}  (${c.reason})`);
  }
  if (r.card_rules.length) {
    lines.push('');
    lines.push('Card rules ("if this changes, also update"):');
    for (const c of r.card_rules) lines.push(`  ${c.file}  (because ${c.because} changed${c.why ? ': ' + c.why : ''})`);
  }
  if (r.history.length) {
    lines.push('');
    lines.push('Usually changed together (git history):');
    for (const h of r.history) lines.push(`  ${h.file}  (${h.together} times, ${Math.round(h.ratio * 100)}%)`);
  }
  return lines.join('\n');
}
