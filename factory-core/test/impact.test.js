import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap, serialize } from '../lib/map/build.js';
import { formatImpact, impact } from '../lib/impact.js';
import { cleanup, makeFixture, runCli } from './helpers.js';

function fixtureWithMap() {
  const root = makeFixture();
  mkdirSync(join(root, 'factory/map'), { recursive: true });
  writeFileSync(join(root, 'factory/map/map.json'), serialize(buildMap(root)));
  return root;
}

const find = (r, section, file) => (r.impacted[section] || []).find((i) => i.file === file);

test('impact: changing the history route file', (t) => {
  const root = fixtureWithMap();
  t.after(() => cleanup(root));
  const r = impact(root, ['src/api/history.js']);

  const h = find(r, 'ui', 'src/ui/history.js');
  assert.ok(h, JSON.stringify(r.impacted, null, 2));
  assert.equal(h.direct, true);
  assert.match(h.reason, /calls route:\/api\/history/);
  const w = find(r, 'ui', 'src/ui/widget.js');
  assert.ok(w && w.direct && /calls route:\/api\/history\/:param/.test(w.reason));
  const idx = find(r, 'api', 'src/api/index.js');
  assert.ok(idx && idx.reason === 'imports');

  assert.ok(r.outside_consumers.some((c) => c.consumer === 'consumer:mobile-app'));
  assert.ok(r.sections.includes('ui') && r.sections.includes('api'));
  assert.ok(find(r, 'knowledge', 'docs/api.md'), 'declared link followed');
  assert.ok(r.card_rules.some((c) => c.file === 'docs/api.md' && c.because === 'src/api/history.js'));
  assert.ok(r.contracts.some((c) => c.contract === 'history-api' && c.consumed_by_sections.includes('ui')));

  // Forward: what the route file depends on.
  assert.ok(r.depends_on.some((d) => d.node === 'src/security/permissions.js'));
  // Risk: security/permissions is only forward, so no auth tag from it here.
  assert.equal(typeof formatImpact(r), 'string');
});

test('impact: risk tags come from cards', (t) => {
  const root = fixtureWithMap();
  t.after(() => cleanup(root));
  const r = impact(root, ['src/security/permissions.js']);
  assert.deepEqual(r.risk_tags.auth, ['src/security/permissions.js']);
  assert.ok(find(r, 'api', 'src/api/history.js')?.direct);
  // depth 2 reaches the UI through the route the importer defines
  assert.ok(find(r, 'ui', 'src/ui/history.js'), 'indirect reach at depth 2');
  assert.equal(find(r, 'ui', 'src/ui/history.js').direct, false);
});

test('impact: depth limit', (t) => {
  const root = fixtureWithMap();
  t.after(() => cleanup(root));
  const r = impact(root, ['src/security/permissions.js'], { depth: 1 });
  assert.ok(find(r, 'api', 'src/api/history.js'));
  assert.equal(find(r, 'ui', 'src/ui/history.js'), undefined);
});

test('impact: route target, unknown target, CLI', (t) => {
  const root = fixtureWithMap();
  t.after(() => cleanup(root));
  const r = impact(root, ['route:/api/history']);
  assert.ok(find(r, 'api', 'src/api/history.js'), 'definer listed');
  assert.ok(find(r, 'ui', 'src/ui/history.js'), 'caller listed');
  assert.throws(() => impact(root, ['src/nope.js']), /not in the map/);

  const cli = runCli(root, ['impact', 'src/api/history.js', '--json']);
  assert.equal(cli.code, 0, cli.out);
  assert.ok(JSON.parse(cli.out).impacted.ui);
  const d1 = runCli(root, ['impact', 'src/security/permissions.js', '--depth', '1', '--json']);
  assert.equal(d1.code, 0, d1.out);
  assert.equal(JSON.parse(d1.out).depth, 1);
});
