// The query side of the map: "if this changes, what else is connected?"
//
// This is what Step 3 asks the map. It only lists CANDIDATES with the reason
// and the line behind each one. Deciding which candidates must really change
// is Step 3's job (compiler, search, classification), not this script's.

import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { matchesAny } from './glob.js';
import { configPath, readJson } from './repo.js';
import { readCochange } from './map/cochange.js';
import { readMap } from './map/build.js';
import { allowRules, allowedBy, belowSyntactic, countsRow, isCode, reasonText, sortKeys } from './map/coverage.js';
import { escape, findMentions, findPathReferences, mentionTerms, pathTerms } from './mentions.js';
import { createResolver } from './map/packages.js';
import { loadSections } from './sections.js';
import { readCard, resolveCard, riskTagsFor } from './cards.js';
import { rank } from './rank/model.js';

const CORE_KINDS = new Set(['file', 'route', 'page', 'env', 'table', 'event', 'key', 'consumer']);
// The two sides of a channel or member: a file on one side depends on the other side only.
const SIDE = { sends: 'send', connects: 'send', 'writes-key': 'send', calls: 'send', receives: 'recv', accepts: 'recv', 'reads-key': 'recv', defines: 'recv' };
const TEST_FILE = /(^|\/)(__tests__|__mocks__|e2e|tests?)\/|\.(test|spec|e2e)\.[^./]+$/;
export const isTest = (f) => TEST_FILE.test(f);
const MUST_REVIEW = 50;
// Configs and entry files that run code by path, searched by the safety net
// although they are not code: manifests, Procfile, compose, CI, tsconfig,
// serverless/SAM/Netlify/Vercel, editor run configs, HTML entries.
const CONFIG_FILE = /(?:^|\/)(?:package\.json|pyproject\.toml|setup\.cfg|Procfile|(?:docker-)?compose[^/]*\.ya?ml|[jt]sconfig[^/]*\.json|serverless\.ya?ml|template\.ya?ml|netlify\.toml|vercel\.json|[^/]+\.html?|\.vscode\/(?:launch|tasks)\.json|\.idea\/runConfigurations\/[^/]+\.xml|\.(?:gitlab-ci|travis|drone)\.ya?ml|(?:azure|bitbucket)-pipelines\.ya?ml)$|(?:^|\/)\.(?:github|gitea|forgejo)\/workflows\/[^/]+\.ya?ml$|(?:^|\/)\.circleci\/[^/]+\.ya?ml$/;
const BARE_LANGS = new Set(['shell', 'docker', 'make']);
// Skips with evidence that cannot hide one of our dependents: third-party
// code, build output, secrets. Any other unread code (e.g. -factory-scan)
// could, so it makes the answer partial unless coverage.allow says why.
const HIDES_NOTHING = new Set(['vendored-proven', 'minified', 'compiled', 'secret-never-read']);
// Files the text search may open: read ones, and unread ones that are not
// secrets, binaries or a person's -factory-scan.
const searchable = (n) => n.read !== 'unread' || ['too-large', 'extractor-error'].includes(n.reason);

// Edges indexed both ways, once per map: training reuses it for every seed.
export function indexMap(map) {
  const out = new Map();
  const inn = new Map();
  for (const e of map.edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    if (!inn.has(e.to)) inn.set(e.to, []);
    out.get(e.from).push(e);
    inn.get(e.to).push(e);
  }
  return {
    map,
    outOf: (n, type) => (out.get(n) || []).filter((e) => !type || e.type === type),
    into: (n, type) => (inn.get(n) || []).filter((e) => !type || e.type === type),
  };
}

// Kinds of evidence a candidate can have. The ranker reads them as features;
// only the graph kinds count toward the link features.
const NOT_GRAPH = new Set(['card', 'history', 'folder', 'cochange']);
const kindOf = (e) => (e?.type === 'imports' || e?.type === 'mocks' ? 'imports' : e?.type === 'declared' ? 'declared' : 'named');
const stem = (f) => posix.basename(f).split('.')[0];

export function impact(root, targets, { depth = 2, map = null } = {}) {
  map ||= readMap(root);
  const tree = loadSections(root);
  const g = indexMap(map);
  const { outOf, into } = g;

  // An ignored file is not in the map, but it is real: the answer is
  // "unknown", not an error.
  const ignoredTargets = new Set();
  for (const t of targets) {
    if (map.nodes[t]) continue;
    if (matchesAny(t, tree.ignore) && existsSync(join(root, t))) {
      ignoredTargets.add(t);
      continue;
    }
    throw new Error(`"${t}" is not in the map. Use a repo-relative file path or an id like route:/api/x, env:NAME, table:name, event:topic.`);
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
  const { reached, candidates, offer } = graphCandidates(g, targets, depth);

  // ----- card rules: "if this changes, also update" -----
  // The map's files are the repo's files outside the ignore patterns (listing
  // them again costs a git call and a stat per file).
  const allFiles = Object.keys(map.nodes).filter((id) => map.nodes[id].kind === 'file');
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
  const consumers = [...reached].filter(([n]) => map.nodes[n]?.kind === 'consumer').map(([n, { edge, kind, ...r }]) => ({ consumer: n, ...r }));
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
    (bySection[s] ||= []).push({ file: f, direct: r.hop === 1, reason: r.reason, at: r.at, via: r.via, ...(r.weak ? { weak: true } : {}) });
  }
  for (const list of Object.values(bySection)) list.sort((a, b) => Number(b.direct) - Number(a.direct) || (a.file < b.file ? -1 : 1));

  // ----- one ranked list, then the two tiers -----
  for (const c of cardRules) offer(c.file, 0.9, `card rule: ${c.because}${c.why ? ' - ' + c.why : ''}`, 'card', { pin: 'card rule' });
  for (const h of history) offer(h.file, 0.7 * h.ratio, `changed together ${h.together} times`, 'history');
  const ranking = rank(root, g, targets, candidates, offer);
  // Uncalibrated: today's scores (sorted at full precision; only the text
  // output rounds), weak candidates last. Calibrated: the model's score.
  const ranked = [...candidates.values()].sort((a, b) =>
    (ranking.status === 'calibrated' ? b.p - a.p : a.weak - b.weak || b.score - a.score) || (a.file < b.file ? -1 : 1));
  // must_review: the pins (rules people wrote, tests of the change) and the
  // top k, at most MUST_REVIEW files unless the pins alone are more.
  let room = Math.min(ranking.k, MUST_REVIEW - ranked.filter((c) => c.pin).length);
  const mustReview = ranked
    .filter((c) => c.pin || room-- > 0)
    .map((c) => ({ file: c.file, ...(c.p === undefined ? { score: c.score } : { p: c.p }), explain: c.explain || c.why.slice(0, 3), ...(c.pin ? { pinned: c.pin } : {}) }));
  const full = {};
  ranked.forEach((c, i) => (full[map.nodes[c.file].section || '(no section)'] ||= []).push({ file: c.file, rank: i + 1 }));

  return {
    targets,
    depth,
    ...coverageStatus(root, g, tree, targets, ignoredTargets, sections, reached),
    ranking: Object.fromEntries(Object.entries(ranking).filter(([k]) => k !== 'k')),
    must_review: mustReview,
    full: sortKeys(full),
    candidates: ranked.map(({ file, score, p, why, weak }) => ({ file, score, ...(p === undefined ? {} : { p }), why, ...(weak ? { weak } : {}) })),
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

// The graph's candidates for the targets: every file reached through links
// (breadth-first, limited depth), siblings and the files the targets import,
// each with its evidence. `offer` adds more candidates to the same list.
export function graphCandidates(g, targets, depth) {
  const { map, outOf, into } = g;
  // ----- who depends on the targets (breadth-first, limited depth) -----
  // Every reached file gets a score: the score of the file it was reached
  // from, times how strong that link is, times 0.6 for each extra step.
  // A link shared by many files (a module imported by 300 files, a handler
  // called from 200 places) is weak evidence for any one of them.
  // A barrel edge (the importer's names are defined in another file) is
  // followed one step from the start and never further: past the first step
  // its importers only make the weak tail of the list.
  const fan = (n) => 1 + Math.log10(Math.max(1, n));
  const reached = new Map(); // node -> { hop, reason, at, via, score, weak, edge, kind }
  const queue = [];
  const scoreOf = (n) => (targets.includes(n) ? 1 : reached.get(n)?.score ?? 0);
  const visit = (node, hop, reason, edge, via, weight, barrel = false, kind = kindOf(edge)) => {
    if (targets.includes(node)) return;
    const at = edge.at;
    const score = scoreOf(via) * weight * (hop > 1 ? 0.6 : 1);
    const weak = barrel && hop > 1;
    const prev = reached.get(node);
    if (prev && !(prev.weak && !weak)) {
      if (prev.weak === weak && score > prev.score) Object.assign(prev, { reason, at, via, score, edge, kind });
      if (prev.held && !barrel && hop < depth) {
        prev.held = false;
        queue.push(node);
      }
      return;
    }
    reached.set(node, { hop, reason, at, via, score, weak, held: barrel, edge, kind });
    if (hop < depth && !barrel) queue.push(node);
  };
  const importReason = (e) =>
    e.weak ? 'imports names it re-exports from other files'
      : e.res === 'syntactic-fallback' ? `imports ${e.names.join(', ')}, not followed past this barrel (${e.reason})`
        : e.via ? `imports ${e.names.join(', ')} through ${e.via.join(' > ')}` : 'imports';
  const expand = (node, hop) => {
    const kind = map.nodes[node]?.kind;
    if (kind === 'file') {
      const importers = into(node, 'imports');
      const strong = importers.filter((e) => !e.weak).length;
      for (const e of importers) {
        const weight = (e.res === 'syntactic-fallback' ? 0.5 : 1) / fan(e.weak ? importers.length : strong);
        visit(e.from, hop, importReason(e), e, node, weight, !!e.weak);
      }
      for (const e of into(node, 'mocks')) visit(e.from, hop, 'mocks', e, node, 0.9);
      // A config that runs the file (package.json, an entry point) is a dependent
      // but not code others import: it is not walked further.
      for (const e of into(node, 'runs')) visit(e.from, hop, 'runs it', e, node, 0.9, true);
      for (const e of into(node, 'embeds')) visit(e.from, hop, 'embeds it', e, node, 0.9);
      for (const e of into(node, 'declared')) visit(e.from, hop, `declared link${e.why ? ': ' + e.why : ''}`, e, node, 0.9);
      const hub = (type, back, label) => {
        for (const d of outOf(node, type)) {
          const others = into(d.to, back).filter((c) => c.from !== node);
          for (const c of others) visit(c.from, hop, `${label} ${d.to}`, c, node, 0.9 / fan(others.length) / fan(others.length));
        }
      };
      hub('defines', 'calls', 'calls');
      // A node a pack adds (channel, member, contract, entry) joins every file
      // linked to it, in both directions: a receiver depends on its senders and
      // a sender on its receivers, never a sender on another sender. The walk
      // keeps its direction: a file reached as a receiver goes on to what it
      // sends, not back to its own senders (and a sender the other way).
      const came = SIDE[reached.get(node)?.edge?.type];
      for (const d of outOf(node)) {
        if (CORE_KINDS.has(map.nodes[d.to]?.kind)) continue;
        if (came && SIDE[d.type] === came) continue;
        const others = into(d.to).filter((c) => c.from !== node && !(SIDE[d.type] && SIDE[d.type] === SIDE[c.type]));
        for (const c of others) visit(c.from, hop, `${c.type} ${d.to}`, c, node, 0.9 / fan(others.length) / fan(others.length));
      }
      hub('emits', 'listens', 'listens to');
      for (const d of outOf(node, 'declares')) {
        if (!d.to.startsWith('table:')) continue;
        const users = into(d.to, 'uses-table');
        for (const u of users) visit(u.from, hop, `uses ${d.to}`, u, node, 0.9 / fan(users.length));
      }
    } else if (kind === 'route' || kind === 'page' || kind === 'key') {
      reached.has(node) || reached.set(node, { hop: 0, reason: 'target', at: '', via: null, score: 1 });
      const ends = [...into(node, 'defines'), ...into(node, 'calls')];
      for (const e of ends) visit(e.from, hop, `${e.type} ${node}`, e, node, 1 / fan(ends.length));
    } else if (kind !== 'consumer') {
      reached.has(node) || reached.set(node, { hop: 0, reason: 'target', at: '', via: null, score: 1 });
      const ends = into(node);
      for (const e of ends) visit(e.from, hop, `${e.type} ${node}`, e, node, 1 / fan(ends.length));
    }
  };
  for (const t of targets) expand(t, 1);
  // A test file as the starting point: what matters is the code it tests.
  for (const t of targets) {
    if (!isTest(t)) continue;
    for (const e of outOf(t, 'imports')) {
      if (isTest(e.to) || targets.includes(e.to)) continue;
      visit(e.to, 1, 'tested by the starting file', e, t, 0.85, false, 'tested');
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
      for (const u of users) siblings.push({ file: u.from, via: dep.to, at: u.at, score: 0.5 / (fan(users.length) * fan(users.length)), weak: !!(dep.weak || u.weak) });
    }
  }

  const candidates = new Map();
  // Weak: only reached through a barrel edge. Kept, so the full list still
  // holds every file a barrel ties in, but after every other candidate.
  const offer = (file, score, why, kind, o = {}) => {
    if (targets.includes(file) || map.nodes[file]?.kind !== 'file') return;
    const c = candidates.get(file) || { file, score: 0, why: [], weak: true, kinds: new Set(), hop: 0, conf: 0, pack: 0, graph: 0, links: 0 };
    candidates.set(file, c);
    c.kinds.add(kind);
    c.pin ||= o.pin;
    if (o.hop) c.hop = c.hop ? Math.min(c.hop, o.hop) : o.hop;
    if (o.edge) {
      c.conf = Math.max(c.conf, o.edge.confidence ?? 1);
      if (o.edge.producer?.startsWith('pack:')) c.pack = 1;
    }
    if (!NOT_GRAPH.has(kind)) {
      c.links++;
      if (score >= c.graph) Object.assign(c, { graph: score, link: why });
    }
    if (c.weak && !o.weak) Object.assign(c, { score: 0, why: [], weak: false });
    if (o.weak && !c.weak) return;
    c.score = Math.max(c.score, score);
    c.why.push(why);
  };
  for (const [f, r] of reached) {
    if (map.nodes[f]?.kind !== 'file') continue;
    const pin = r.kind === 'tested' ? 'tested by the starting file'
      : r.hop !== 1 ? null
        : r.kind === 'declared' ? 'declared link'
          : r.kind === 'imports' && isTest(f) && stem(f) === stem(r.via) ? 'tested-by: the test of the changed file' : null;
    offer(f, r.score, `${r.reason} (${r.at})`, r.kind, { weak: r.weak, edge: r.edge, hop: r.hop, pin });
  }
  for (const sb of siblings) offer(sb.file, sb.score, `also uses ${sb.via} (${sb.at})`, 'sibling', { weak: sb.weak });
  for (const t of targets) {
    for (const e of outOf(t, 'imports')) offer(e.to, (isTest(t) ? 0.85 : 0.6) * (e.weak ? 0.1 : 1), `imported by ${t} (${e.at})`, 'imported', { weak: !!e.weak, edge: e });
  }
  return { reached, candidates, offer };
}

// ----- coverage: can this answer be trusted to be complete? -----
// complete: every target was read (precise or syntactic), no code file in
//           scope is unread, text-only or partial without a written reason or
//           proof it hides nothing, and no file the map could not follow
//           anywhere names a target's path.
// unknown:  a target itself was not read.
// partial:  anything in between. The lists are then a lower bound.
// Scope: the sections involved, the sections that consume them (cards), and
// each target's own package folder.
function coverageStatus(root, g, tree, targets, ignoredTargets, involved, reached) {
  const { map } = g;
  const settings = readJson(configPath(root, 'map', 'settings.json')) || {};
  const { rules } = allowRules(settings);
  const files = Object.keys(map.nodes).filter((id) => map.nodes[id].kind === 'file');

  const targetSections = [];
  const unknownTargets = [];
  for (const t of targets) {
    if (ignoredTargets.has(t)) {
      unknownTargets.push({ target: t, read: 'unread', reason: 'ignored-by-pattern' });
      continue;
    }
    const n = map.nodes[t];
    if (n.kind !== 'file') continue;
    if (n.section) targetSections.push(n.section);
    if (belowSyntactic(n.read)) unknownTargets.push({ target: t, read: n.read, reason: n.reason, lang: n.lang });
  }
  const scope = new Set([...involved, ...targetSections]);
  for (const sec of [...scope]) {
    for (const id of tree.nodes.keys()) if ((readCard(root, id)?.consumes || []).includes(sec)) scope.add(id);
  }
  const manifests = files.filter((f) => /(^|\/)(package\.json|go\.mod|Cargo\.toml|pyproject\.toml)$/.test(f)).map((f) => posix.dirname(f)).filter((d) => d !== '.');
  const packages = new Set();
  for (const t of targets) {
    const own = manifests.filter((d) => t.startsWith(d + '/')).sort((a, b) => b.length - a.length)[0];
    if (own) packages.add(own);
  }
  const inScope = (f) => scope.has(map.nodes[f].section) || [...packages].some((d) => f.startsWith(d + '/'));

  const read = countsRow();
  const unknownFiles = [];
  const byReason = {};
  const explained = {};
  const partialFiles = new Set();
  for (const f of files) {
    if (targets.includes(f) || !inScope(f) || !isCode(f)) continue;
    const n = map.nodes[f];
    read[n.read]++;
    if (n.partial) read.partial++;
    const allowed = allowedBy(rules, f);
    if (belowSyntactic(n.read)) {
      if (allowed || HIDES_NOTHING.has(n.reason)) {
        const k = allowed ? 'allowed' : n.reason;
        explained[k] = (explained[k] || 0) + 1;
        continue;
      }
      unknownFiles.push({ file: f, section: n.section, read: n.read, reason: n.reason, lang: n.lang });
      byReason[n.reason] = (byReason[n.reason] || 0) + 1;
    } else if (n.partial && !allowed) {
      unknownFiles.push({ file: f, section: n.section, read: n.read, partial: n.partial });
      partialFiles.add(f);
      for (const p of n.partial) byReason[p] = (byReason[p] || 0) + 1;
    }
  }
  // A dynamic load anywhere in the repo whose static part could reach a
  // target (src/*/index.js) counts too; one with no static part only in scope.
  const fileTargets = targets.filter((t) => map.nodes[t]?.kind === 'file');
  const linked = (f, t) => reached.get(f)?.hop === 1 || g.outOf(f).some((e) => e.to === t) || g.outOf(t).some((e) => e.to === f);
  const reaches = (u) => {
    if (u.kind !== 'dynamic-import' || !u.detail || partialFiles.has(u.from) || targets.includes(u.from)) return false;
    const body = u.detail.replace(/\.[cm]?[jt]sx?$/, '').split('*').map(escape).join('.*');
    const re = new RegExp(`^${body}(?:\\.\\w+)?(?:/index\\.\\w+)?$`);
    return fileTargets.some((t) => re.test(t) && !linked(u.from, t));
  };
  const reaching = (map.unresolved || []).filter(reaches);
  const unresolvedCallers = (map.unresolved || [])
    .filter((u) => partialFiles.has(u.from) || targets.includes(u.from) || reaching.includes(u))
    .map((u) => ({ file: u.from, at: u.at, kind: u.kind, ...(u.detail ? { detail: u.detail } : {}) }));

  // Text mentions in files the map could not follow. Never secrets or binaries.
  // The unknown files in scope by name. Every other such file in the repo
  // (other sections, allow-listed ones) by path: a script that runs or loads a
  // target by its path is a dependent the map cannot see, whatever the scope
  // or a written reason says, so a hit makes the answer partial.
  const terms = [...new Set(targets.flatMap(mentionTerms))].sort();
  const near = new Set(unknownFiles.filter(searchable).map((u) => u.file));
  const pathWords = [...new Set(targets.filter((t) => map.nodes[t]?.kind === 'file').flatMap(pathTerms))].sort();
  const blind = (n) => (belowSyntactic(n.read) || n.partial) && searchable(n);
  const elsewhere = files.filter((f) => !targets.includes(f) && !near.has(f) && isCode(f) && blind(map.nodes[f]));
  const mention = (m, extra) => ({ file: m.file, read: map.nodes[m.file].read, hit: m.hit, at: `${m.file}:${m.line}`, ...extra });
  // The safety net: any code file, read or not, whose strings name a target
  // file by path or module name while the map has no link between the two.
  const roots = ['', ...manifests];
  const config = new Set(files.filter((f) => CONFIG_FILE.test(f) && searchable(map.nodes[f])));
  const bare = new Set([...config].filter((f) => !/\.(?:json|html?)$/.test(f)).concat(files.filter((f) => BARE_LANGS.has(map.nodes[f].lang))));
  const net = findPathReferences(root, fileTargets, files.filter((f) => (isCode(f) || config.has(f)) && searchable(map.nodes[f])), {
    resolve: createResolver(root, files, tree.aliases, settings.platform_variants),
    bases: [...new Set([...roots, ...files.map((f) => ('/' + f).lastIndexOf('/src/')).flatMap((i, k) => (i < 0 ? [] : [files[k].slice(0, i + 3)]))])],
    roots,
    bare,
    strict: config,
  }).filter((m) => !linked(m.file, m.target)).map((m) => mention(m, { by_path: true, reason: 'names the target but has no link' }));
  const seen = new Set(net.map((m) => m.at));
  const mentions = [
    ...findMentions(root, terms, [...near]).map((m) => mention(m)),
    ...findMentions(root, pathWords, elsewhere).map((m) => mention(m, { by_path: true })),
  ].filter((m) => !seen.has(m.at)).concat(net).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : Number(a.at.split(':').pop()) - Number(b.at.split(':').pop())));
  const namedByPath = new Set(mentions.filter((m) => m.by_path).map((m) => m.file)).size;

  const packErrors = (map.packs || []).filter((p) => p.status === 'error').map((p) => ({ id: p.id, version: p.version, error: p.error }));
  const disabled = (map.packs || []).filter((p) => p.status === 'disabled').map((p) => p.id);
  const targetPartial = targets.some((t) => map.nodes[t]?.partial);

  return {
    status: unknownTargets.length ? 'unknown' : unknownFiles.length || namedByPath || reaching.length || packErrors.length || disabled.length || targetPartial ? 'partial' : 'complete',
    coverage: { scope: [...scope].sort(), packages: [...packages].sort(), read, explained: sortKeys(explained) },
    unknown: {
      targets: unknownTargets,
      files: unknownFiles,
      by_reason: sortKeys(byReason),
      unresolved_callers: unresolvedCallers,
      mentions,
      named_by_path: namedByPath,
      dynamic_elsewhere: reaching.length,
      pack_errors: packErrors,
      packs_disabled: disabled,
    },
  };
}

// Exit codes for `factory impact`: 0 complete, 3 partial, 4 unknown (1 is an error).
export const STATUS_EXIT = { complete: 0, partial: 3, unknown: 4 };

export function formatImpact(r) {
  const lines = [];
  const u = r.unknown;
  // A titled list, left out when empty; cut at `cap` with a pointer to --json.
  const block = (title, items, fmt, cap = Infinity) => {
    if (!items.length) return;
    lines.push('', title, ...items.slice(0, cap).map(fmt));
    if (items.length > cap) lines.push(`  ... ${items.length - cap} more (use --json for all)`);
  };
  const skipped = Object.values(r.coverage.explained).reduce((a, b) => a + b, 0);
  const none = r.status !== 'complete' ? `nothing found among read files (${u.files.length + u.targets.length} unknown, see below)`
    : skipped ? `nothing found among read files (${skipped} skipped with a reason)` : 'nothing found (every code file in scope was read)';
  lines.push(`Impact of: ${r.targets.join(', ')}  (depth ${r.depth})`);
  for (const t of u.targets) lines.push(`UNKNOWN: ${t.target} was not read (${reasonText(t)}). The map cannot say what depends on it.`);
  if (r.status === 'partial') {
    const reasons = Object.entries(u.by_reason).map(([k, n]) => `${k} ${n}`).join(', ');
    const why = [
      u.files.length ? `${u.files.length} code file(s) in scope not fully read${reasons ? ` (${reasons})` : ''}` : '',
      u.named_by_path ? `${u.named_by_path} other file(s) name a target's path but have no link to it` : '',
      u.dynamic_elsewhere ? `${u.dynamic_elsewhere} dynamic load(s) elsewhere could reach a target` : '',
      u.pack_errors.length ? `pack(s) failed: ${u.pack_errors.map((p) => p.id).join(', ')}` : '',
      u.packs_disabled.length ? `pack(s) disabled: ${u.packs_disabled.join(', ')}` : '',
    ].filter(Boolean).join('; ');
    lines.push(`COVERAGE: PARTIAL. ${why || 'a target could not be followed fully'}. Lists below are a lower bound.`);
  } else if (r.status === 'complete') {
    const why = Object.entries(r.coverage.explained).map(([k, n]) => `${k} ${n}`).join(', ');
    lines.push(skipped ? `Coverage: complete for the code that was read; ${skipped} code file(s) in scope skipped with a reason (${why}).` : 'Coverage: complete (every code file in scope was read).');
  }
  lines.push(`Sections involved: ${r.sections.join(', ') || 'none'}`);
  const tags = Object.keys(r.risk_tags);
  lines.push(`Risk tags: ${tags.length ? tags.join(', ') : 'none'}`);
  block('Part of a contract:', r.contracts, (c) => `  ${c.file} is in contract "${c.contract}" of ${c.section}; sections that consume it: ${c.consumed_by_sections.join(', ') || 'none listed'}`);
  lines.push('');
  lines.push('Depends on (forward):');
  if (!r.depends_on.length) lines.push(`  ${none}`);
  for (const d of r.depends_on) lines.push(`  ${d.node}  [${d.type}]  ${d.at}`);
  lines.push('');
  lines.push('Depended on by (reverse), grouped by section:');
  const secs = Object.keys(r.impacted).sort();
  if (!secs.length) lines.push(`  ${none}`);
  for (const s of secs) {
    lines.push(`  ${s}`);
    for (const i of r.impacted[s]) {
      lines.push(`    ${i.direct ? 'direct  ' : 'indirect'}  ${i.file}  (${i.reason}, ${i.at}${i.direct ? '' : `, via ${i.via}`})`);
    }
  }
  lines.push('');
  const g = r.ranking;
  const pct = (x) => `${Math.round(x * 100)}%`;
  lines.push(g.status === 'calibrated'
    ? `Ranking: learned from this repo's history (trained at ${g.trained_at_commit.slice(0, 9)}). On ${g.holdout.commits} held-out commits the top 20 contained ${pct(g.recall_at[20])} of the files that changed (95% CI ${g.recall_ci[20].map(pct).join('-')}; same folder: ${pct(g.baseline_same_folder.pooled)} with ${g.baseline_same_folder.avg_size} files).`
    : `Ranking: UNCALIBRATED (${g.reason}). Today's link scores, no recall claim.`);
  lines.push(`Must review (${r.must_review.length} of ${r.candidates.length}, highest first):`);
  if (!r.must_review.length) lines.push(`  ${none}`);
  for (const m of r.must_review) lines.push(`  ${(m.p ?? m.score).toFixed(2)}  ${m.file}${m.pinned ? `  [always: ${m.pinned}]` : ''}  (${m.explain.join('; ')})`);
  const full = Object.entries(r.full);
  if (full.length) lines.push('', `Full list by section (all ${r.candidates.length}, rank in the list):`);
  for (const [s, list] of full) lines.push(`  ${s}`, ...list.map((f) => `    ${String(f.rank).padStart(5)}  ${f.file}`));
  block('Outside consumers (cannot be changed in this repo):', r.outside_consumers, (c) => `  ${c.consumer}  (${c.reason})`);
  block('Card rules ("if this changes, also update"):', r.card_rules, (c) => `  ${c.file}  (because ${c.because} changed${c.why ? ': ' + c.why : ''})`);
  block('Usually changed together (git history):', r.history, (h) => `  ${h.file}  (${h.together} times, ${Math.round(h.ratio * 100)}%)`);
  if (u.files.length) {
    lines.push('', 'Not fully read nearby (the map cannot see links in these), by section, reason and folder:');
    const groups = {}; // "section\0why" -> folder -> files
    for (const f of u.files) {
      const k = `${f.section || '(no section)'}\0${f.reason ? reasonText(f) : `partial: ${f.partial.join(', ')}`}`;
      ((groups[k] ||= {})[f.file.slice(0, f.file.lastIndexOf('/') + 1) || './'] ||= []).push(f.file);
    }
    for (const [k, dirs] of Object.entries(sortKeys(groups))) {
      const sorted = Object.entries(sortKeys(dirs));
      lines.push(`  ${k.replace('\0', '  ')}: ${sorted.reduce((n, [, l]) => n + l.length, 0)} file(s)`);
      for (const [dir, list] of sorted.slice(0, 10)) lines.push(`    ${list.length === 1 ? list[0] : `${dir}  (${list.length})`}`);
      if (sorted.length > 10) lines.push(`    ... ${sorted.length - 10} more folder(s) (use --json for every path)`);
    }
  }
  block('Unresolved callers (could reach the target; the map cannot tell):', u.unresolved_callers, (c) => `  ${c.at}  ${c.kind}${c.detail ? ' ' + c.detail : ''}`, 30);
  block('Text mentions (search-based, not links):', u.mentions, (m) => `  ${m.at}  "${m.hit}"  (${m.read}${m.by_path ? ', by path' : ''}${m.reason ? `: ${m.reason}` : ''})`, 30);
  block('Packs that failed (their links are unknown):', u.pack_errors, (p) => `  ${p.id}@${p.version}: ${p.error}`);
  return lines.join('\n');
}
