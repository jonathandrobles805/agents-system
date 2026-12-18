// `factory triage <goal.md>`: the lane rules of docs/plans/factory-triage-plan.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decide, readGoal, triage } from '../lib/triage.js';
import { baseSections, makeFixture, runCli } from './helpers.js';

// An impact answer with only the fields triage reads.
const r = (o = {}) => ({ status: 'complete', risk_tags: {}, contracts: [], outside_consumers: [], ...o });
// The goal as triage reads it: `files` and `sections` are what the change touches.
const goal = (o = {}) => ({ changeType: 'feature', compatibility: 'additive', contractChanged: true, files: ['src/a.js'], sections: ['backend'], ...o });
const contract = (id, by = ['ui']) => ({ contract: id, section: 'api', file: 'src/api/x.js', consumed_by_sections: by });
const REVIEWERS = { auth: 'security', migrations: 'data' };
const laneOf = (g, i, prev) => decide(goal(g), r(i), REVIEWERS, prev).lane;

test('triage: lane 3 for migration, 2+ contracts, outside consumers or 3+ sections', () => {
  assert.equal(laneOf({ changeType: 'migration' }), 3);
  assert.equal(laneOf({}, { contracts: [contract('a'), contract('b')] }), 3);
  assert.equal(laneOf({}, { outside_consumers: [{ consumer: 'consumer:mobile-app' }] }), 3);
  assert.equal(laneOf({ sections: ['api', 'backend', 'ui'] }), 3);
  const d = decide(goal({ changeType: 'migration', sections: ['a', 'b', 'c'] }), r(), REVIEWERS);
  assert.deepEqual(d.reasons, ['change type is migration', '3 sections touched']);
  assert.equal(d.lane_name, 'Structural');
});

test('triage: lane 2 for one contract crossed, 2 sections or a risk tag', () => {
  assert.equal(laneOf({}, { contracts: [contract('a'), { ...contract('a'), file: 'src/api/y.js' }] }), 2);
  assert.equal(laneOf({ sections: ['api', 'backend'] }), 2);
  assert.equal(laneOf({}, { risk_tags: { auth: ['src/a.js'] } }), 2);
  assert.equal(laneOf({ compatibility: 'breaking' }), 2);
  assert.equal(laneOf({ compatibility: 'breaking' }, { outside_consumers: [{ consumer: 'consumer:mobile-app' }] }), 3);
});

test('triage: a contract no other section consumes is not crossed, but is not trivial', () => {
  assert.equal(laneOf({}, { contracts: [contract('a', [])] }), 1);
});

test('triage: a contract is crossed only when the goal changes one; a target that merely lives in a contract file is not', () => {
  assert.equal(laneOf({ contractChanged: false }, { contracts: [contract('a')] }), 1);
  assert.equal(laneOf({ contractChanged: false }, { contracts: [contract('a'), contract('b')] }), 1);
  assert.equal(laneOf({ contractChanged: false, compatibility: 'breaking' }, { contracts: [contract('a'), contract('b')] }), 3);
});

test('triage: lane 1 for one section and several files, lane 0 for one file', () => {
  assert.equal(laneOf({ files: ['src/a.js', 'src/b.js'] }), 1);
  assert.equal(laneOf({ sections: [] }), 0, 'a docs-only or tests-only change');
  const d = decide(goal(), r(), REVIEWERS);
  assert.equal(d.lane, 0);
  assert.equal(d.lane_name, 'Trivial');
  assert.deepEqual(d.reasons, ['one file, one section, no contract, no risk tag']);
});

test('triage: partial impact only stops a change from being trivial', () => {
  assert.equal(laneOf({}, { status: 'partial' }), 1);
  assert.equal(laneOf({ files: ['a', 'b'] }, { status: 'partial' }), 1);
  assert.equal(laneOf({ sections: ['a', 'b'] }, { status: 'partial' }), 2);
  assert.equal(laneOf({ changeType: 'migration' }, { status: 'partial' }), 3);
  assert.ok(decide(goal(), r({ status: 'partial' }), REVIEWERS).reasons.includes('impact is partial: not trivial'));
});

test('triage: a file no section owns means lane 2 or higher', () => {
  const d = decide(goal({ sections: ['(no section)'] }), r(), REVIEWERS);
  assert.equal(d.lane, 2);
  assert.ok(d.reasons.includes('a file no section owns: lane 2 or higher'));
});

test('triage: unknown impact means lane 2 or higher', () => {
  assert.equal(laneOf({}, { status: 'unknown' }), 2);
  assert.equal(laneOf({ changeType: 'migration' }, { status: 'unknown' }), 3);
});

test('triage: a risk tag forces lane 2 and its reviewer; an unmapped tag is reported, not dropped', () => {
  const d = decide(goal(), r({ status: 'partial', risk_tags: { pii: ['src/a.js'], auth: ['src/a.js'] } }), REVIEWERS);
  assert.equal(d.lane, 2);
  assert.deepEqual(d.reviewers, { routed: ['backend'], forced_by_risk: [{ tag: 'auth', reviewer: 'security' }, { tag: 'pii', reviewer: null }] });
  assert.ok(d.reasons.includes('risk tag pii: lane 2 or higher (no reviewer in risk_reviewers)'));
});

test('triage: --prev keeps the higher lane', () => {
  assert.equal(laneOf({}, {}, 2), 2);
  assert.equal(laneOf({ changeType: 'migration' }, {}, 1), 3);
  assert.ok(decide(goal(), r(), REVIEWERS, 2).reasons.includes('previous triage was lane 2: never downgraded'));
});

test('triage: each lane lists the steps it runs', () => {
  const runs = [0, 1, 2, 3].map((p) => decide(goal(), r(), REVIEWERS, p).runs);
  assert.ok(runs.every((x) => x.length));
  assert.ok(runs.every((x, i) => i === 0 || x.length >= runs[i - 1].length));
});

// ---- the command, on the fixture repository ----
const fixture = (() => {
  let root = null;
  return (extra) => {
    if (root && !extra) return root;
    const sections = { ...baseSections(), ...extra };
    const made = makeFixture({ sections });
    runCli(made, ['map', 'build']);
    if (!extra) root = made;
    return made;
  };
})();

function goalFile(root, targets, { changeType = 'fix', cls = 'additive', compat = [], impl = [], security = [], contract = [] } = {}) {
  const D = '[decided: Ana, 2026-12-16, D1]';
  const text = ['# Goal: x', '', '## Change type and size', '', `- Change type: ${changeType} ${D}`, ...impl.map((x) => `- Implementation: ${x} ${D}`), '',
    ...(contract.length ? ['## Contract', '', '| Name | Type | Nullable | Example | Change | Tag |', '|---|---|---|---|---|---|', ...contract.map((c) => `| \`h\` | fn | no | 1 | ${c} | ${D} |`), ''] : []), '## Consumers', '',
    ...targets.map((t) => `- none [verified: factory impact ${t} --json]`), '', '## Compatibility', '', `- Class: ${cls} ${D}`, ...compat.map((x) => `- ${x} ${D}`), '', '## Security and privacy', '', ...security.map((x) => `- ${x}${x.includes(' [') ? '' : ` ${D}`}`), ''].join('\n');
  writeFileSync(join(root, 'goal.md'), text);
  return 'goal.md';
}
const triageJson = (root, args) => {
  const res = runCli(root, ['triage', ...args, '--json']);
  return { ...res, j: res.code === 0 ? JSON.parse(res.out) : null };
};

test('factory triage: a goal on one file of one section is lane 0, and the output is byte-identical every run', () => {
  const root = fixture();
  const g = goalFile(root, ['src/events/listeners.js']);
  const a = triageJson(root, [g]);
  assert.equal(a.code, 0, a.out);
  assert.deepEqual([a.j.lane, a.j.impact_status, a.j.reviewers.routed], [0, 'complete', ['backend']]);
  assert.equal(runCli(root, ['triage', g, '--json']).out, a.out);
  assert.match(runCli(root, ['triage', g]).out, /^Lane 0 · Trivial/);
});

test('factory triage: the targets of every impact tag go into one impact; --prev never lowers the lane', () => {
  const root = fixture();
  const g = goalFile(root, ['src/events/listeners.js', 'src/security/permissions.js']);
  const { j } = triageJson(root, [g]);
  assert.deepEqual(j.reviewers.forced_by_risk, [{ tag: 'auth', reviewer: 'security' }]);
  assert.equal(j.lane, 3);
  writeFileSync(join(root, 'prev.json'), JSON.stringify({ lane: 2 }));
  assert.equal(triageJson(root, [goalFile(root, ['src/events/listeners.js']), '--prev', 'prev.json']).j.lane, 2);
});

test('factory triage: tests and docs are not sections touched; paths an Implementation row names are files touched', () => {
  const root = fixture();
  const one = triageJson(root, [goalFile(root, ['src/events/listeners.js', 'src/ui/history.test.js', 'docs/api.md'])]).j;
  assert.deepEqual(one.reviewers.routed, ['backend']);
  const unowned = triageJson(root, [goalFile(root, ['src/events/listeners.js'], { impl: ['add `factory/cards/ui.json`'] })]).j;
  assert.deepEqual([unowned.lane, unowned.reviewers.routed], [2, ['(no section)', 'backend']]);
  const named = triageJson(root, [goalFile(root, ['src/events/listeners.js'], { impl: ['also edit `src/events/index.js` and src/lib/format.js:1'] })]).j;
  assert.deepEqual([named.lane, named.reasons], [1, ['3 file(s) in backend']]);
});

test('factory triage: a Contract row that adds, removes or renames changes the contract; a `change` row keeps its shape', () => {
  const root = fixture();
  const changed = (contract) => readGoal(root, join(root, goalFile(root, ['src/api/history.js'], { contract }))).contractChanged;
  assert.equal(changed([]), false);
  assert.equal(changed(['change']), false, 'a behaviour change inside the same shape');
  for (const c of ['add', 'remove', 'a → b']) assert.equal(changed([c]), true, c);
});

test('factory triage: compatibility is breaking only when its value says so', () => {
  const root = fixture();
  const lane = (o) => triageJson(root, [goalFile(root, ['src/events/listeners.js'], o)]).j.lane;
  assert.equal(lane({ compat: ['Breaking: no', 'Compatible: not breaking, no breaking change'] }), 0);
  assert.equal(lane({ compat: ['Breaking: yes, accepted as v2'] }), 2);
  assert.equal(lane({ cls: 'breaking' }), 2);
});

test('factory triage: a Security and privacy row that names an auth, permission or session change, or personal data, is an auth risk', () => {
  const root = fixture();
  const t = (security) => triageJson(root, [goalFile(root, ['src/events/listeners.js'], { security })]).j;
  const d = t(['Idle timeout: the session is still destroyed', 'Risk tags: none on the reached sections']);
  assert.deepEqual([d.lane, d.reviewers.forced_by_risk], [2, [{ tag: 'auth', reviewer: 'security' }]]);
  assert.ok(d.reasons.includes('Security and privacy names an auth change: Idle timeout'), d.reasons.join('; '));
  assert.equal(t(['pii: the export now holds personal data']).lane, 2);
  assert.equal(t(['Roles and permissions: only admins may restore']).lane, 2);
  for (const none of ['Permissions: none', 'auth: no change', 'Session handling: unchanged; the cookie stays', 'Risk tags: none on the reached sections', 'Signing: what is signed stays the same',
    'auth: no risk tag on the reached section', 'auth: edits one event; the login endpoints and their checks are not touched', 'auth: adds a rejection and touches no login or session code',
    'auth: admin access is still required [verified: src/security/permissions.js:1]', 'payments: the billing webhook is not changed', 'payments: the Stripe call is in a branch this goal leaves alone']) assert.equal(t([none]).lane, 0, none);
});

test('factory triage: a Security and privacy row that names a payment, billing, plan or entitlement change is a payments risk', () => {
  const root = fixture();
  const t = (security) => triageJson(root, [goalFile(root, ['src/events/listeners.js'], { security })]).j;
  const d = t(['payments: the plan check moves to the poll space [verified: src/security/permissions.js:1]']);
  assert.deepEqual([d.lane, d.reviewers.forced_by_risk], [2, [{ tag: 'payments', reviewer: 'security' }]]);
  assert.ok(d.reasons.includes('Security and privacy names a payments change: payments'), d.reasons.join('; '));
  assert.deepEqual(t(['Entitlements: only Pro spaces may turn sharing on']).reviewers.forced_by_risk.map((f) => f.tag), ['payments']);
  assert.deepEqual(t(['migrations: shared spaces are backfilled as shared']).reviewers.forced_by_risk, [{ tag: 'migrations', reviewer: 'data' }]);
});

test('factory triage: a card risk tag counts only on files the change touches', () => {
  const root = fixture();
  const reached = r({ risk_tags: { auth: ['src/security/permissions.js'], payments: ['src/events/listeners.js'] } });
  const only = triage(root, join(root, goalFile(root, ['src/events/listeners.js'])), null, reached);
  assert.deepEqual(only.reviewers.forced_by_risk.map((f) => f.tag), ['payments'], 'a tag on the target counts');
  assert.ok(only.reasons.includes('card risk tag auth only on files the change does not touch: not counted'), only.reasons.join('; '));
});

test('factory triage: a verified "not touched" row overrides a card tag on a touched file, unless the file defines or enforces it', () => {
  const root = fixture();
  const row = 'auth: the session code is not touched [verified: src/events/listeners.js:1]';
  // listeners.js has no card rule of its own here: the tag is only a reach of the card's rules.
  const guessed = triage(root, join(root, goalFile(root, ['src/events/listeners.js'], { security: [row] })), null, r({ risk_tags: { auth: ['src/events/listeners.js'] } }));
  assert.deepEqual(guessed.reviewers.forced_by_risk, []);
  assert.ok(guessed.reasons.includes('card risk tag auth on src/events/listeners.js: overridden by the verified Security and privacy row "auth"'), guessed.reasons.join('; '));
  // permissions.js is under the security card's accepted auth rule: it defines or enforces auth, so the row is what looks wrong.
  const enforced = triageJson(root, [goalFile(root, ['src/security/permissions.js'], { security: [row] })]).j;
  assert.deepEqual(enforced.reviewers.forced_by_risk.map((f) => f.tag), ['auth']);
  assert.ok(enforced.reasons.includes('Security and privacy row "auth" says auth is not touched, but src/security/permissions.js defines or enforces it (card rule, not a proposed guess): auth kept; check that row'), enforced.reasons.join('; '));
});

test('factory triage: a new entry point reached without login (a token, a signed link, public, a webhook) is an auth risk', () => {
  const root = fixture();
  const tags = (o) => triageJson(root, [goalFile(root, ['src/events/listeners.js'], o)]).j.reviewers.forced_by_risk.map((f) => f.tag);
  const route = ['a one-click POST route for unsubscribe'];
  assert.deepEqual(tags({ impl: route, security: ['Token holder can only mute one poll'] }), ['auth']);
  assert.deepEqual(tags({ impl: ['the webhook endpoint takes signed events'] }), ['auth']);
  assert.deepEqual(tags({ impl: route }), [], 'a route behind the usual login');
  assert.deepEqual(tags({ security: ['Token holder can only mute one poll'] }), [], 'no new entry point');
  assert.deepEqual(tags({ impl: route, security: ['payments: the billing webhook is not changed'] }), [], 'a row that says it is not touched');
  const d = triageJson(root, [goalFile(root, ['src/events/listeners.js'], { impl: route, security: ['Token holder can only mute one poll'] })]).j;
  assert.ok(d.reasons.includes('the goal adds an entry point reached without login: Token holder can only mute one poll'), d.reasons.join('; '));
});

test('factory triage: sections.json risk_reviewers overrides the default reviewer', () => {
  const root = fixture({ risk_reviewers: { auth: 'identity' } });
  const { j } = triageJson(root, [goalFile(root, ['src/security/permissions.js'])]);
  assert.deepEqual(j.reviewers.forced_by_risk, [{ tag: 'auth', reviewer: 'identity' }]);
});

test('factory triage: exit 1 when the goal cites no impact, or --prev holds no lane', () => {
  const root = fixture();
  assert.equal(runCli(root, ['triage', goalFile(root, [])]).code, 1);
  writeFileSync(join(root, 'bad.json'), '{}');
  const bad = runCli(root, ['triage', goalFile(root, ['src/events/listeners.js']), '--prev', 'bad.json']);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /bad\.json/);
});
