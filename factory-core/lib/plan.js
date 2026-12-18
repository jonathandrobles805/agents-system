// `factory plan <goal.md>`: Step 4 of docs/plans/factory-plan-plan.md. A
// script, not an agent: triage, locate and the section cards give the routing
// manifest, one task per section and layer, so the same goal always gives the
// same plan. `--check` holds an agent's edit to everything the script required.
import { createHash } from 'node:crypto';
import { posix, relative } from 'node:path';
import { LAYERS, resolveCard } from './cards.js';
import { matchesAny } from './glob.js';
import { locate } from './locate.js';
import { listFiles } from './repo.js';
import { classify, isWithin, loadSections } from './sections.js';
import { PATH, readGoal, triage, untagged } from './triage.js';

// The layer of a section whose card sets none, by its top-level id.
const SECTION_LAYER = { ui: 'consumers', api: 'api', backend: 'backend', data: 'data', quality: 'tests', knowledge: 'tests', platform: 'backend', security: 'backend' };
const CHANGES = ['Must change', 'Regenerate', 'Should change'];
const SCHEMA = /(?:^|[/._-])(?:schema|contract)s?(?:[/._-]|$)/i;
const outside = (f) => posix.isAbsolute(f) || /^\.\.(?:\/|$)/.test(posix.normalize(f));
const rank = (layer) => LAYERS.indexOf(layer);
const TEST = /(?:^|\/)(?:tests?|e2e|__tests__)\/|\.(?:test|spec)\.\w+$/;
// The repo's end-to-end runners, from their config files: run by every task that touches UI or API in the config's package.
const E2E = [
  [/(?:^|\/)playwright\.config\.[cm]?[jt]s$/, (f) => `npx playwright test --config ${f}`],
  [/(?:^|\/)cypress\.config\.[cm]?[jt]s$/, (f) => `npx cypress run --config-file ${f}`],
];

// The goal's Contract section as written: any edit to it is a new version.
function contractVersion(lines) {
  const i = lines.findIndex((l) => /^##\s+Contract\s*$/.test(l));
  const j = lines.findIndex((l, k) => k > i && /^##\s/.test(l));
  return createHash('sha256').update(i < 0 ? '' : lines.slice(i, j < 0 ? undefined : j).join('\n')).digest('hex');
}

/** The routing manifest for the goal file at `goalPath`; `l`: its locate answer, when already run. Throws on anything it cannot read. */
export function plan(root, goalPath, l = locate(root, goalPath)) {
  const tree = loadSections(root);
  const goal = readGoal(root, goalPath);
  const t = triage(root, goalPath);
  const cards = new Map();
  const card = (s) => cards.get(s) ?? cards.set(s, resolveCard(root, tree, s) ?? {}).get(s);
  const contracts = [...tree.nodes.keys()].flatMap((s) => (card(s).contracts ?? []).map((c) => [c.id, c.files]));
  const contractsOf = (files) => contracts.filter(([, pats]) => files.some((f) => matchesAny(f, pats))).map(([id]) => id);
  const layerOf = (e, s) => (e.class === 'Regenerate' ? 'regenerate'
    : SCHEMA.test(e.file) || contractsOf([e.file]).length ? 'contract' : card(s).layer ?? SECTION_LAYER[s.split('.')[0]] ?? null);
  const groups = new Map();
  const group = (section, layer) => groups.get(`${layer}/${section}`) ?? groups.set(`${layer}/${section}`, { id: `${layer}/${section}`, section, layer, files: [] }).get(`${layer}/${section}`);
  // A file no section owns has no card to route it: it waits in `unowned` for an agent to place it.
  const unowned = [];
  for (const e of l.entries.filter((x) => CHANGES.includes(x.class))) {
    const s = classify(tree, e.file).section;
    // A new file is created in its folder's section; an entry locate could not place keeps its reason for the agent.
    const f = { file: e.file, class: e.class, lines: e.lines, ...(e.new ? { new: true } : {}), ...(e.located === false ? { located: false, why: e.why } : {}) };
    if (s) group(s, layerOf(e, s)).files.push(f);
    else unowned.push(f);
  }
  // The quality test task runs the Verify-only files and proves the ACs no file covers.
  group('quality', 'tests');
  let tasks = [...groups.values()];
  if (t.lane <= 1) {
    // Lanes 0 and 1 run one specialist: every file a script does not regenerate goes to the target's task.
    const agents = tasks.filter((x) => x.layer !== 'regenerate');
    const main = agents.find((x) => x.files.some((f) => f.class === 'Must change') && !['quality', 'knowledge'].some((u) => isWithin(x.section, u))) ?? agents[0];
    tasks = [{ ...main, files: agents.flatMap((x) => x.files) }, ...tasks.filter((x) => x.layer === 'regenerate')];
  }
  tasks.sort((a, b) => rank(a.layer) - rank(b.layer) || (a.section < b.section ? -1 : 1));
  const home = tasks.find((x) => x.id === 'tests/quality') ?? tasks.find((x) => x.layer !== 'regenerate');
  const verify = l.entries.filter((e) => e.class === 'Verify only').map((e) => e.file);
  const filesOf = (x) => [...x.files.map((f) => f.file), ...(x === home ? verify : [])];
  const entry = new Map(l.entries.map((e) => [e.file, e]));
  const acceptance = (goal.sections.get('Acceptance criteria')?.fields ?? []).map((f) => [f, /^(AC\d+)\.?\s*(.*)$/.exec(untagged(f.text))]).filter(([, x]) => x)
    .map(([f, [, id, text]]) => ({ id, text, verified: f.tags.filter((g) => g.kind === 'verified').map((g) => g.value.split(':')[0]) }));
  // The files the goal's Contract and Data source rows for a name verify: a new name has no symbol yet, but its row says where it lives.
  const rowsOf = (n) => ['Contract', 'Data source'].flatMap((s) => goal.sections.get(s)?.fields ?? [])
    .filter((f) => (f.cells?.name ?? untagged(f.text).split(':')[0]).replace(/`/g, '').trim() === n)
    .flatMap((f) => f.tags.filter((g) => g.kind === 'verified').map((g) => g.value.split(':')[0]));
  // An AC goes to the agent task whose files its Covers names or its verified tags point at; never to a script task.
  const covers = (x, a) => x.layer !== 'regenerate' && (x.files.some((f) => a.verified.includes(f.file)) || [...(a.text.split(/Covers:/i)[1] ?? '').matchAll(/`([^`]+)`/g)].some(([, n]) => (n.startsWith('section:') ? isWithin(x.section, n.slice(8))
    : x.files.some((f) => entry.get(f.file)?.symbols.includes(n) || a.text.includes(f.file) || rowsOf(n).includes(f.file)))));
  const e2e = listFiles(root).flatMap((f) => E2E.filter(([re]) => re.test(f)).map(([, cmd]) => [posix.dirname(f), cmd(f)]));
  const out = tasks.map((x) => {
    const c = card(x.section);
    const agent = x.layer !== 'regenerate';
    const acs = acceptance.filter((a) => covers(x, a) || (x === home && !tasks.some((y) => covers(y, a))));
    const ui = ['api', 'consumers'].includes(x.layer) || ['ui', 'api'].includes(x.section.split('.')[0]);
    return {
      ...x,
      owner_agent: agent ? c.owner_agent ?? null : null,
      skills: agent ? c.skills ?? [] : [],
      done_check: {
        commands: [...(c.verify ?? []), ...(agent && ui ? e2e.filter(([d]) => d === '.' || x.files.some((f) => f.file.startsWith(`${d}/`))).map(([, cmd]) => cmd) : [])],
        tests: [...new Set(acs.flatMap((a) => (a.text.match(PATH) ?? []).filter((p) => TEST.test(p))))].sort(),
        acceptance: acs.map((a) => a.id),
      },
      // Every task in an earlier layer, not only the linked ones: a link the map lacks (a new field, a schema read by name) must not let a task start early.
      depends_on: tasks.filter((y) => rank(y.layer) < rank(x.layer)).map((y) => y.id).sort(),
    };
  });
  const sections = [...new Set(out.map((x) => x.section))].sort();
  const m = {
    plan_version: 1,
    goal: relative(root, goalPath),
    goal_sha256: l.goal_sha256,
    contract_version: contractVersion(goal.lines),
    lane: t.lane,
    risk_tags: t.reviewers.forced_by_risk.map((f) => f.tag),
    reviewers: t.reviewers,
    max_review_rounds: 2,
    constraints: [...(goal.sections.get('Security and privacy')?.fields ?? []).map((f) => ({ from: 'goal', text: untagged(f.text) })),
      ...sections.flatMap((s) => (card(s).invariants ?? []).map((text) => ({ from: `card ${s}`, text })))],
    acceptance,
    verify_only: { task: home.id, files: verify },
    unowned,
    tasks: out,
  };
  m.problems = problems(m, m, tree);
  return m;
}

// Everything in `m` that breaks a rule, or drops what the script's own plan `script` required.
function problems(script, m, tree) {
  const errors = [];
  if (m.contract_version !== script.contract_version) errors.push(`the goal's Contract changed since this plan (contract_version ${m.contract_version}, now ${script.contract_version}): make a new plan`);
  const tasks = new Map(m.tasks.map((t) => [t.id, t]));
  const holder = new Map(); // file -> the tasks that list it
  for (const t of m.tasks) for (const f of t.files) holder.set(f.file, [...(holder.get(f.file) ?? []), t]);
  for (const [f, hs] of holder) if (hs.length > 1) errors.push(`${f} is in ${hs.map((t) => t.id).join(' and ')}: a file belongs to exactly one task`);
  const unowned = m.unowned ?? [];
  if (unowned.length) errors.push(`${unowned.length} files belong to no section: ${unowned.map((f) => f.file).join(', ')}`);
  for (const f of [...script.tasks.flatMap((t) => t.files), ...script.unowned]) {
    const now = holder.get(f.file)?.[0].files.find((x) => x.file === f.file) ?? unowned.find((x) => x.file === f.file);
    if (!now) errors.push(`${f.file} (${f.class}) was dropped: an agent may add files and tasks, never remove one`);
    else if (f.lines.some(([a, b]) => !(now.lines ?? []).some(([c, d]) => c <= a && d >= b))) errors.push(`${f.file} lost a line range the script found`);
  }
  for (const f of script.verify_only.files) if (!m.verify_only?.files?.includes(f)) errors.push(`Verify-only ${f} was dropped`);
  if (!tasks.has(m.verify_only?.task)) errors.push(`verify_only names task ${m.verify_only?.task}, which is not in the plan`);
  for (const r of script.reviewers.forced_by_risk) if (!m.reviewers?.forced_by_risk?.some((x) => x.tag === r.tag && x.reviewer === r.reviewer)) errors.push(`the risk reviewer ${r.reviewer} (${r.tag}) was dropped`);
  for (const r of m.reviewers?.forced_by_risk ?? []) if (!r.reviewer) errors.push(`risk tag ${r.tag} has no reviewer: add one to "risk_reviewers" in sections.json`);
  for (const c of script.constraints) if (!m.constraints?.some((x) => x.text === c.text)) errors.push(`the constraint "${c.text}" (${c.from}) was dropped`);
  for (const f of m.verify_only?.files ?? []) if (outside(f)) errors.push(`verify_only: ${f} is outside the repo`);
  for (const t of m.tasks) {
    if (!tree.nodes.has(t.section)) errors.push(`${t.id}: unknown section "${t.section}"`);
    if (!LAYERS.includes(t.layer)) errors.push(`${t.id}: unknown layer "${t.layer}" (a card's "layer": ${LAYERS.join(', ')})`);
    if (t.layer !== 'regenerate' && (!t.owner_agent || !t.skills?.length)) errors.push(`${t.id} needs an owner agent and at least one skill (from the section's card)`);
    if (!t.done_check?.commands?.length) errors.push(`${t.id} has no done-check (the section card's "verify")`);
    for (const f of t.files) if (outside(f.file)) errors.push(`${t.id}: ${f.file} is outside the repo`);
    for (const d of t.depends_on) {
      if (!tasks.has(d)) errors.push(`${t.id} depends on ${d}, which is not in the plan`);
      else if (rank(tasks.get(d).layer) > rank(t.layer)) errors.push(`${t.id} depends on ${d}, a later layer (${tasks.get(d).layer} runs after ${t.layer})`);
    }
  }
  // An empty done-check is the error: the ACs it dropped follow from it.
  if (m.tasks.every((t) => t.done_check?.commands?.length)) {
    for (const a of script.acceptance) {
      const on = m.tasks.filter((t) => t.done_check?.acceptance?.includes(a.id));
      const code = script.tasks.filter((t) => t.layer !== 'tests' && t.done_check.acceptance.includes(a.id)).map((t) => t.id);
      if (!on.length) errors.push(`${a.id} is in no task's done-check`);
      else if (code.length && on.every((t) => t.layer === 'tests')) errors.push(`${a.id} is only on the tests task ${on.map((t) => t.id).join(', ')}: ${code.join(', ')} covers it, so the task doing the work proves it`);
    }
  }
  for (const t of m.tasks) for (const a of t.done_check?.acceptance ?? []) if (!t.owner_agent) errors.push(`${t.id} holds ${a} but has no owner agent: an AC goes to a task an agent runs`);
  const reach = (from, to, seen = new Set()) => (tasks.get(from)?.depends_on ?? []).some((d) => d === to || (!seen.has(d) && seen.add(d) && reach(d, to, seen)));
  const done = new Set();
  const walk = (id, path) => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (done.has(id) || !tasks.has(id)) return null;
    for (const d of tasks.get(id).depends_on) {
      const c = walk(d, [...path, id]);
      if (c) return c;
    }
    done.add(id);
    return null;
  };
  const cycle = m.tasks.map((t) => walk(t.id, [])).find(Boolean);
  if (cycle) errors.push(`a dependency cycle: ${cycle.join(' → ')}`);
  // What the script ordered stays ordered, however an agent splits or merges tasks.
  const anchors = (t) => [...new Set([...t.files.map((f) => holder.get(f.file)?.[0].id), t.id === script.verify_only.task ? m.verify_only?.task : null].filter(Boolean))];
  const scripted = new Map(script.tasks.map((t) => [t.id, t]));
  for (const t of script.tasks) for (const d of t.depends_on) for (const x of anchors(t)) for (const y of anchors(scripted.get(d))) {
    if (x !== y && !reach(x, y)) errors.push(`${x} must wait for ${y}, as the script ordered ${t.id} after ${d}`);
  }
  const specialists = m.tasks.filter((t) => t.layer !== 'regenerate');
  if (script.lane <= 1 && specialists.length > 1 && specialists.some((t) => t.depends_on.some((d) => tasks.get(d)?.layer !== 'regenerate'))) {
    errors.push(`lane ${script.lane} runs one specialist: ${specialists.length} specialist tasks may not wait on each other`);
  }
  return [...new Set(errors)];
}

/** `factory plan --check`: the errors in the edited manifest `edited`, against the script's plan of the goal now. */
export function checkPlan(root, edited, goalPath) {
  return { errors: problems(plan(root, goalPath), edited, loadSections(root)) };
}

export function formatPlan(m) {
  const reviewers = [...m.reviewers.routed, ...m.reviewers.forced_by_risk.map((f) => `${f.reviewer ?? 'none'} (${f.tag})`)];
  return [
    `Plan: ${m.goal} (lane ${m.lane}; contract ${m.contract_version.slice(0, 12)}; reviewers ${reviewers.join(', ') || 'none'})`,
    ...m.tasks.map((t) => `  ${t.id}  ${t.owner_agent ?? (t.layer === 'regenerate' ? 'script' : 'no owner')}  ${t.files.map((f) => f.file).join(', ') || '-'}${t.depends_on.length ? `  after ${t.depends_on.join(', ')}` : ''}  done: ${[...t.done_check.commands, ...t.done_check.tests, ...t.done_check.acceptance].join(', ')}`),
    `  Verify only: ${m.verify_only.files.length} file(s), run by ${m.verify_only.task}`,
    ...m.problems.map((p) => `problem: ${p}`),
  ].join('\n');
}
