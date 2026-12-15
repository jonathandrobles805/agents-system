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
  const reached = new Map(); // node -> { hop, reason, at, via }
  const queue = [];
  const visit = (node, hop, reason, at, via) => {
    if (targets.includes(node) || reached.has(node)) return;
    reached.set(node, { hop, reason, at, via });
    if (hop < depth) queue.push(node);
  };
  const expand = (node, hop) => {
    const kind = map.nodes[node]?.kind;
    if (kind === 'file') {
      for (const e of into(node, 'imports')) visit(e.from, hop, 'imports', e.at, node);
      for (const e of into(node, 'declared')) visit(e.from, hop, `declared link${e.why ? ': ' + e.why : ''}`, e.at, node);
      for (const d of outOf(node, 'defines')) {
        for (const c of into(d.to, 'calls')) visit(c.from, hop, `calls ${d.to}`, c.at, node);
      }
      for (const d of outOf(node, 'emits')) {
        for (const l of into(d.to, 'listens')) visit(l.from, hop, `listens to ${d.to}`, l.at, node);
      }
      for (const d of outOf(node, 'declares')) {
        if (!d.to.startsWith('table:')) continue;
        for (const u of into(d.to, 'uses-table')) visit(u.from, hop, `uses ${d.to}`, u.at, node);
      }
    } else if (kind === 'route') {
      for (const e of into(node, 'defines')) visit(e.from, hop, `defines ${node}`, e.at, node);
      for (const e of into(node, 'calls')) visit(e.from, hop, `calls ${node}`, e.at, node);
    } else if (kind === 'env' || kind === 'table' || kind === 'event') {
      for (const e of into(node)) visit(e.from, hop, `${e.type} ${node}`, e.at, node);
    }
  };
  for (const t of targets) expand(t, 1);
  while (queue.length) {
    const n = queue.shift();
    expand(n, reached.get(n).hop + 1);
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

  return {
    targets,
    depth,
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
