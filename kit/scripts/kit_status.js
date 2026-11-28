#!/usr/bin/env node
// kit-status: derive the state of a project from files and git. Nothing here comes from an agent's summary.
//
//   kit_status.js --repo R [--json] [--out status.json]
//   kit_status.js --all [--json]            every project listed in ~/.claude/kit-projects.json
//
// Lane position rules (first match wins):
//   merged            ROADMAP status merged
//   escalated         progress.md Escalation filled (Attempts/Failure without placeholders), or the store has the lane parked
//   ready-to-merge    review report exists, validates, Verdict PASS, Head matches lane HEAD
//   in-review         review report exists (any verdict) or the store says stage review
//   building          worktree exists with lane.json
//   waiting-approval  spec exists, no recorded approval (kit lane merge of its spec PR)
//   planning          spec exists with status draft, or ROADMAP says planning
//   researching       research INDEX has a row whose slug/keywords match the feature, no spec
//   queued            otherwise
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ArgumentParser } from './args.js';
import * as K from './kitlib.js';
import * as L from './lane.js';
import * as CI from './lane_ci.js';
import * as M from './metrics.js';
import * as V from './validate_docs.js';

const DOC = `kit-status: derive the state of a project from files and git. Nothing here comes from an agent's summary.

  kit_status.js --repo R [--json] [--out status.json]
  kit_status.js --all [--json]            every project listed in ~/.claude/kit-projects.json

Lane position rules (first match wins):
  merged            ROADMAP status merged
  escalated         progress.md Escalation filled (Attempts/Failure without placeholders), or the store has the lane parked
  ready-to-merge    review report exists, validates, Verdict PASS, Head matches lane HEAD
  in-review         review report exists (any verdict) or the store says stage review
  building          worktree exists with lane.json
  waiting-approval  spec exists, no recorded approval (kit lane merge of its spec PR)
  planning          spec exists with status draft, or ROADMAP says planning
  researching       research INDEX has a row whose slug/keywords match the feature, no spec
  queued            otherwise`;

const { pjoin, pyStrip, headCp, kget, pyStr, pyTruthy, relativeTo, readText, PYS_IN } = L;
const S = `[${PYS_IN}]`; // Python \s
const NS = `[^${PYS_IN}]`; // Python \S

/** kit.json telemetry.show_cost (default false): on a subscription the figure is API-equivalent, not what the owner pays. */
function showCost(root) {
  return L.pyTruthy(kget(L.asDict(kget(L.asDict(K.loadKitJson(root)), 'telemetry', {})), 'show_cost', false));
}

/** Cost and tokens for a lane from the telemetry store; never estimated (decision 0010). */
function laneCost(root, slug) {
  const project = kget(L.asDict(K.loadKitJson(root)), 'project', path.basename(root));
  const m = M.laneMetrics(slug, { project });
  return m.source === M.MISSING
    ? { usd: null, source: m.source, why: m.why }
    : { usd: m.cost_usd, basis: 'api-equivalent', source: m.source, tokens: m.tokens, api_requests: m.api_requests, api_errors: m.api_errors, sessions: m.sessions, last: m.last };
}

export function gitOr(args, cwd, def = '') {
  try {
    return pyStrip(K.git(args, cwd));
  } catch {
    return def;
  }
}

/** Parsed events (one JSON object per line) in file order; unparsable lines are skipped. */
function eventLines(events) {
  const out = [];
  for (const line of K.splitlines(fs.readFileSync(events, 'utf8'))) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    // Python calls e.get(...) on whatever json.loads returned and crashes on non-objects; keep that behaviour.
    if (e === null || typeof e !== 'object' || Array.isArray(e)) throw new Error(`AttributeError: ${L.pyRepr(e)} has no attribute 'get'`);
    out.push(e);
  }
  return out;
}

export function lastEvent(events, kinds) {
  if (!K.isFile(events)) return null;
  let last = null;
  for (const e of eventLines(events)) {
    const ev = kget(e, 'event', null);
    // Python hashes the value for the set lookup and raises TypeError for lists/dicts; keep that behaviour.
    if (ev !== null && typeof ev === 'object') throw new Error(`TypeError: unhashable type: '${Array.isArray(ev) ? 'list' : 'dict'}'`);
    if (kinds.has(ev)) last = e;
  }
  return last;
}

export function eventsSummary(events) {
  const out = { total: 0, blocked: 0, tests_red: 0, tests_green: 0, stop_refused: 0, last_ts: null };
  if (!K.isFile(events)) return out;
  for (const e of eventLines(events)) {
    out.total += 1;
    out.last_ts = L.pyTruthy(kget(e, 'ts', null)) ? e.ts : out.last_ts;
    const ev = kget(e, 'event', null);
    if (ev === 'blocked') out.blocked += 1;
    else if (ev === 'test') out[kget(e, 'result', null) === 'fail' ? 'tests_red' : 'tests_green'] += 1;
    else if (ev === 'stop_refused') out.stop_refused += 1;
  }
  return out;
}

export function progressInfo(prog) {
  const info = { exists: K.isFile(prog), criteria: 0, green: 0, red: 0, escalated: false, attempts: null, current_step: null, failure: null };
  if (!K.isFile(prog)) return info;
  const lines = K.stripHtmlComments(K.readLines(prog));
  const secs = K.parseSections(lines);
  const dc = secs.get('done-criteria');
  if (dc) {
    for (const [, cells] of dc.tableRows()) {
      if (cells.length >= 5) {
        info.criteria += 1;
        if (cells[3].includes('#') || /^P\d+$/.test(cells[0].trim())) info.red += 1; // a P-criterion (preserved) needs no red run
        if (cells[4].includes('#')) info.green += 1;
      }
    }
  }
  const cs = secs.get('current step');
  if (cs) {
    const t = pyStrip(cs.text());
    info.current_step = t ? headCp(K.splitlines(t)[0], 120) : null;
  }
  const esc = secs.get('escalation');
  if (esc) {
    const t = esc.text();
    const att = new RegExp(`(?<![^\\n])- Attempts:${S}*(${NS}[^\\n]*)(?![^\\n])`, 'u').exec(t);
    const fail = new RegExp(`(?<![^\\n])- Failure:${S}*(${NS}[^\\n]*)(?![^\\n])`, 'u').exec(t);
    if (att && fail && !att[1].includes('{{') && !fail[1].includes('{{')) {
      info.escalated = true;
      info.attempts = pyStrip(att[1]);
      info.failure = headCp(pyStrip(fail[1]), 200);
    }
  }
  return info;
}

/** A report's verdict, PASS or FAIL, from its "## Verdict" section; null without one. */
export function reviewVerdict(text) {
  const m = new RegExp(`(?<![^\\n])## Verdict${S}*\\n+${S}*(PASS|FAIL)`, 'u').exec(text);
  return m ? m[1] : null;
}

export function reviewInfo(root, rep, laneHead, base = null) {
  const info = { exists: K.isFile(rep), valid: null, verdict: null, head_matches: null, fails: 0 };
  if (!K.isFile(rep)) return info;
  const v = new V.Validator(root, null, K.loadKitJson(root));
  v.run(rep, 'review');
  info.valid = v.v.length === 0;
  const text = readText(rep);
  info.verdict = reviewVerdict(text);
  info.fails = (text.match(new RegExp(`(?<![^\\n])\\|${S}*R\\p{Nd}+${S}*\\|[^|]*\\|${S}*FAIL${S}*\\|`, 'gu')) ?? []).length;
  const h = new RegExp(`(?<![^\\n])- Head:${S}*([0-9a-f]{7,40})`, 'u').exec(text);
  if (h && laneHead) info.head_matches = K.reviewHeadOk(root, h[1], 'HEAD', base);
  return info;
}

export function laneState(root, row, kit) {
  L.asDict(kit);
  const slug = row.slug;
  const spec = pjoin(root, K.workRoot(root), `${slug}.md`);
  const lanes = kget(kit, 'lanes', {});
  const wt = Object.hasOwn(lanes, slug) ? pjoin(lanes[slug].worktree) : pjoin(L.lanesDir(root), slug);
  const hasWt = K.isFile(pjoin(wt, '.claude', 'lane.json'));
  const base = kget(kit, 'default_branch', 'main');
  const laneJson = hasWt ? L.asDict(JSON.parse(readText(pjoin(wt, '.claude', 'lane.json')))) : {};
  // the stage is the store's (lane.js advance); a lane started before the store has only its lane.json's
  const rec = L.readStore(root, slug);
  const inStore = Boolean(rec && Object.hasOwn(rec, 'stage'));
  const stage = inStore ? rec.stage : kget(laneJson, 'stage', null);
  // rounds and wall time are the store's too (hardening plan Step 2); a lane the store does not hold has none to show
  const rounds = inStore ? L.laneRounds(root, rec) : null;
  const clock = inStore ? K.storeClock(rec) : null;
  const docsRoot = hasWt ? wt : root;
  // inside a lane the artifacts are where that lane recorded them (Lane.work); outside, where the project says now
  const work = hasWt ? (K.findLane(wt)?.work ?? K.workRoot(root)) : K.workRoot(root);
  const prog = progressInfo(pjoin(docsRoot, work, `${slug}.progress.md`));
  const head = hasWt ? gitOr(['rev-parse', 'HEAD'], wt) : null;
  const rev = reviewInfo(docsRoot, pjoin(docsRoot, work, `${slug}.review.md`), head, kget(kit, 'default_branch', 'main'));
  const ev = eventsSummary(pjoin(docsRoot, work, `${slug}.events.jsonl`));
  const specHdr = K.isFile(spec) ? L.specHeader(spec) : new Map();
  // approved: the owner merged the spec/<slug> PR with kit lane merge, which recorded it (an approval line does not count)
  const approved = Boolean(K.isFile(spec) && L.specApproval(root, slug));
  let behind = null;
  let ahead = null;
  if (hasWt) {
    const counts = gitOr(['rev-list', '--left-right', '--count', `${base}...HEAD`], wt);
    if (counts) {
      const parts = counts.split(/\s+/).filter(Boolean);
      if (parts.length !== 2) throw new Error('ValueError: not enough values to unpack (expected 2)');
      [behind, ahead] = parts.map((x) => L.pyInt(x));
    }
  }
  // merged is a fact from git, not a word in ROADMAP: lane.js laneMerge, the one answer lane.js merged also gives
  // (a merge, fast-forward, rebase or squash of a lane with commits of its own, field test #38; #67, #82)
  const mergedInGit = row.status !== 'merged' && L.laneMerge(root, slug).merged;
  // position
  let pos;
  if (row.status === 'merged' || mergedInGit) pos = 'merged';
  else if (prog.escalated || stage === 'parked') pos = 'escalated';
  else if (rev.exists && rev.valid && rev.verdict === 'PASS' && rev.head_matches) pos = 'ready-to-merge';
  else if (rev.exists || stage === 'review') pos = 'in-review';
  else if (hasWt) pos = 'building';
  else if (K.isFile(spec) && !approved) pos = 'waiting-approval';
  else if (K.isFile(spec) && approved) pos = 'approved';
  else if (['planning', 'researching'].includes(row.status)) pos = row.status;
  else pos = 'queued';
  const needsYou = ['waiting-approval', 'ready-to-merge', 'escalated'].includes(pos);
  const lastCheck = lastEvent(pjoin(docsRoot, work, `${slug}.events.jsonl`), new Set(['test', 'typecheck', 'lint']));
  const gate = laneGateInfo(root, slug, hasWt ? wt : null);
  const roundsDetail = rounds ? roundsDetailOf(rec, rounds, rev) : null;
  return {
    feature: row.feature, slug, milestone: row.milestone, roadmap_status: row.status, position: pos, needs_you: needsYou,
    risk: specHdr.get('risk') ?? null, spec: K.isFile(spec) ? relativeTo(root, spec) : null, approved,
    worktree: hasWt ? wt : null, branch: kget(laneJson, 'branch', null), stage, started: clock ? clock.started : kget(laneJson, 'started', null),
    elapsed_hours: clock?.elapsed_hours ?? null, stage_hours: clock?.stage_hours ?? null, rounds,
    sandbox: hasWt ? L.asDict(kget(laneJson, 'sandbox', {})) : null, // runtime and state, derived at lane start (KIT-SPEC 10.9); never asserted by an agent
    cost: hasWt && showCost(root) ? laneCost(root, slug) : null, // optional (kit.json telemetry.show_cost); from telemetry only (KIT-SPEC 9.4)
    behind_base: behind, ahead_base: ahead, head: head ? headCp(head, 10) : null,
    progress: prog, review: rev, events: ev,
    last_check: lastCheck ? { kind: kget(lastCheck, 'event', null), result: kget(lastCheck, 'result', null), summary: kget(lastCheck, 'summary', null), ts: kget(lastCheck, 'ts', null) } : null,
    pr: !['—', '-', ''].includes(row.pr) ? row.pr : null,
    gate, rounds_detail: roundsDetail,
    // CI on the lane's PR, from a cache that is never read on this path (lane_ci.js); null without a PR
    ci: !['—', '-', ''].includes(row.pr) ? { state: CI.ciState(root, row.pr).state } : null,
  };
}

/**
 * One entry per round, 1 to the current one (hardening plan Step 10, Runs view): the gate verdicts lane.js gate kept
 * for that round (store gate_history), how the round ended, and for the current round only, the review verdict the
 * lane already has. A record from before gate_history has rounds with no gates.
 *
 * `ended`, from what the store already records: 'review FAIL' for the round a review → build (or → parked) move ended,
 * which is the round of the last gate verdict before that move (a lane reaches review only on a gate PASS in that
 * round), or, in a record without gate_history, the review FAILs in order; 'gate FAIL' for an earlier round whose gate
 * failed (a gate FAIL ends the round, D2); null for the round under way.
 */
export function roundsDetailOf(rec, rounds, rev) {
  const history = Array.isArray(rec?.gate_history) ? rec.gate_history.filter((h) => h && typeof h === 'object') : [];
  const moves = Array.isArray(rec?.moves) ? rec.moves.filter((m) => m && typeof m === 'object' && typeof m.at === 'string') : [];
  const ended = new Map();
  moves.filter((m) => m.from === 'review' && (m.to === 'build' || m.to === 'parked')).forEach((m, i) => {
    const before = history.filter((h) => typeof h.at === 'string' && h.at <= m.at && Number.isInteger(h.round));
    ended.set(before.length ? before[before.length - 1].round : i + 1, 'review FAIL');
  });
  const last = Math.max(rounds.round, ...history.map((h) => (Number.isInteger(h.round) ? h.round : 0)), ...ended.keys());
  for (const h of history) if (h.verdict === 'FAIL' && h.round < last && !ended.has(h.round)) ended.set(h.round, 'gate FAIL');
  return Array.from({ length: last }, (_, i) => ({
    round: i + 1,
    gates: history.filter((h) => h.round === i + 1).map((h) => ({ verdict: h.verdict ?? null, commit: h.commit ?? null, at: h.at ?? null, report: h.report ?? null })),
    ended: ended.get(i + 1) ?? null,
    review: i + 1 === last && rev.exists ? { verdict: rev.verdict ?? null, head_matches: rev.head_matches ?? null } : null,
  }));
}

/**
 * The gate's verdict for the lane (hardening plan Step 10, Runs view): lane.js gateState on the lane's HEAD, the same
 * answer advance and next-step act on. A lane without a worktree has no HEAD, so a recorded verdict is for another
 * commit (stale), as gateState would say.
 */
export function laneGateInfo(root, slug, wt) {
  const s = wt ? L.gateState(root, slug, wt) : (() => { const g = L.laneGate(root, slug); return g ? { state: 'stale', gate: g } : { state: 'none' }; })();
  const g = s.gate ?? {};
  return { state: s.state, verdict: g.verdict ?? null, commit: g.commit ?? null, at: g.at ?? null };
}

export function textOnlyDebt(root) {
  const p = pjoin(root, 'LESSONS.md');
  if (!K.isFile(p)) return 0;
  const sec = K.parseSections(K.stripHtmlComments(K.readLines(p))).get('debt');
  if (!sec) return 0;
  return sec.bullets().filter(([, b]) => !['none', 'none.'].includes(pyStrip(Array.from(pyStrip(b)).slice(2).join('')).toLowerCase())).length;
}

export function researchIndexSummary(root) {
  const rows = L.indexRows(root);
  let stale = 0;
  for (const r of rows) {
    const cited = L.citedFiles(r.files);
    if (r.status === 'current' && L.filesChangedSince(root, r.commit, cited).length) stale += 1;
  }
  return { questions: rows.length, current: rows.filter((r) => r.status === 'current').length, stale };
}

export function projectStatus(root) {
  const kit = L.asDict(K.loadKitJson(root));
  const rows = L.roadmapRows(root);
  const lanes = rows.map((r) => laneState(root, r, kit));
  // One WIP number for the whole kit: lane.js wip() is what gates lane creation, so /zi-status must not compute its own.
  // It counts worktrees holding a lane.json, the same derivation as position `building` above.
  const [inFlightCount, wipLimit] = L.wip(root);
  let ci = null;
  if (process.env.KIT_STATUS_NO_GH === undefined && K.isDir(pjoin(root, '.github'))) {
    try {
      const out = spawnSync('gh', ['run', 'list', '--branch', kget(kit, 'default_branch', 'main'), '--limit', '1', '--json', 'conclusion,status,createdAt'], {
        cwd: root, encoding: 'utf8', timeout: 20000,
      });
      if (out.error) throw out.error;
      if (out.status === 0 && pyStrip(out.stdout)) {
        const runs = JSON.parse(out.stdout);
        if (typeof runs === 'string') ci = runs.length ? Array.from(runs)[0] : null; // Python indexes a str too
        else if (!Array.isArray(runs)) throw new Error('not a list');
        else ci = runs.length ? runs[0] : null;
      }
    } catch {
      ci = null;
    }
  }
  const claudeMd = pjoin(root, 'CLAUDE.md');
  let todos = 0;
  for (const f of [pjoin(root, 'ROADMAP.md'), pjoin(root, 'ARCHITECTURE.md'), pjoin(root, 'DESIGN.md'), claudeMd]) {
    if (K.isFile(f)) todos += fs.readFileSync(f, 'utf8').split('TODO(bootstrap').length - 1;
  }
  return {
    project: kget(kit, 'project', path.basename(root)), root, kit_version: kget(kit, 'kit_version', null), generated: K.isoSeconds(),
    wip: { in_flight: inFlightCount, limit: wipLimit },
    needs_you: lanes.filter((l) => l.needs_you).map((l) => ({ slug: l.slug, position: l.position, failure: l.rounds?.parked?.reason ?? kget(l.progress, 'failure', null) })),
    lanes,
    ci_main: ci,
    debt: {
      text_only_lessons: textOnlyDebt(root), claude_md_bytes: K.isFile(claudeMd) ? fs.readFileSync(claudeMd).length : 0, claude_md_cap: kget(kit, 'claude_md_cap_bytes', 4000),
      bootstrap_todos: todos,
    },
    research: researchIndexSummary(root),
  };
}

export function render(s) {
  const out = [`${pyStr(s.project)} · kit ${pyStr(s.kit_version)} · WIP ${s.wip.in_flight}/${pyStr(s.wip.limit)}`];
  if (s.needs_you.length) {
    out.push('needs you:');
    for (const n of s.needs_you) out.push(`  - ${n.slug}: ${n.position}` + (pyTruthy(kget(n, 'failure', null)) ? ` — ${n.failure}` : ''));
  } else {
    out.push('needs you: nothing');
  }
  out.push('lanes:');
  for (const l of s.lanes) {
    if (l.position === 'queued' || l.position === 'merged') continue;
    const p = l.progress;
    const extra = [];
    if (l.worktree) {
      extra.push(pyStrip(`${pyStr(l.behind_base)} behind ${l.ahead_base !== null ? '/' + pyStr(l.ahead_base) + ' ahead' : ''}`));
    }
    if (p.criteria) extra.push(`criteria ${p.green}/${p.criteria} green`);
    if (l.rounds) extra.push(l.rounds.parked ? `parked after round ${l.rounds.round} of ${l.rounds.limit}` : `round ${l.rounds.round} of ${l.rounds.limit}`);
    if (l.elapsed_hours !== null && l.elapsed_hours !== undefined) extra.push(`${l.elapsed_hours.toFixed(1)}h`);
    if (l.last_check) extra.push(`last ${pyStr(l.last_check.kind)}: ${pyStr(l.last_check.result)} (${pyStr(l.last_check.summary)})`);
    if (l.events.blocked) extra.push(`${l.events.blocked} blocked`);
    out.push(`  - ${l.slug}: ${l.position}` + (extra.length ? `  [${extra.join('; ')}]` : ''));
  }
  const q = s.lanes.filter((l) => l.position === 'queued').map((l) => l.slug);
  if (q.length) out.push(`queued: ${q.join(', ')}`);
  const d = s.debt;
  out.push(`debt: ${d.text_only_lessons} text-only lesson(s) · CLAUDE.md ${d.claude_md_bytes}/${pyStr(d.claude_md_cap)} B · ${d.bootstrap_todos} bootstrap TODO(s)`);
  const r = s.research;
  out.push(`research: ${r.questions} question(s), ${r.stale} stale`);
  if (pyTruthy(s.ci_main)) {
    const ci = L.asDict(s.ci_main);
    out.push(`CI on main: ${pyStr(pyTruthy(kget(ci, 'conclusion', null)) ? ci.conclusion : kget(ci, 'status', null))}`);
  }
  return out.join('\n');
}

/** Python iteration over a parsed JSON value: list items, dict keys, str characters; anything else raises TypeError. */
function pyIter(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return Array.from(v);
  if (v !== null && typeof v === 'object') return Object.keys(v);
  throw new Error(`TypeError: '${v === null ? 'NoneType' : typeof v === 'boolean' ? 'bool' : 'int'}' object is not iterable`);
}

/** Path(p) accepts only strings. */
function asPath(p) {
  if (typeof p !== 'string') throw new Error('TypeError: argument should be a str or an os.PathLike object');
  return p;
}

export function main(argv = process.argv.slice(2)) {
  const ap = new ArgumentParser({ prog: 'kit_status.js', description: DOC });
  ap.addArgument('--repo', { default: '.' });
  ap.addArgument('--all', { action: 'store_true' });
  ap.addArgument('--json', { action: 'store_true' });
  ap.addArgument('--out', { help: 'also write status.json here' });
  const a = ap.parseArgs(argv);
  if (a.all) {
    const home = process.env.CLAUDE_HOME !== undefined ? pjoin(process.env.CLAUDE_HOME) : pjoin(os.homedir(), '.claude');
    const reg = pjoin(home, 'kit-projects.json');
    const projects = K.isFile(reg) ? JSON.parse(readText(reg)) : [];
    const results = pyIter(projects).filter((p) => K.isDir(L.expandUser(asPath(p)))).map((p) => projectStatus(K.realResolve(L.expandUser(asPath(p)))));
    if (a.json) process.stdout.write(K.jsonDumps(results, { indent: 2 }) + '\n');
    else {
      for (const s of results) {
        process.stdout.write(`${pyStr(s.project)}: ${s.needs_you.length} waiting on you · ${s.wip.in_flight}/${pyStr(s.wip.limit)} lanes · debt ${s.debt.text_only_lessons}\n`);
      }
    }
    if (a.out) fs.writeFileSync(a.out, K.jsonDumps(results, { indent: 2 }), 'utf8');
    return 0;
  }
  const s = projectStatus(K.realResolve(a.repo));
  if (a.out) fs.writeFileSync(a.out, K.jsonDumps(s, { indent: 2 }), 'utf8');
  process.stdout.write((a.json ? K.jsonDumps(s, { indent: 2 }) : render(s)) + '\n');
  return 0;
}

if (K.isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
