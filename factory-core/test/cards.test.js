import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkCards, resolveCard, riskTagsFor } from '../lib/cards.js';
import { loadSections } from '../lib/sections.js';
import { baseCards, baseSections, cleanup, makeFixture, writeFiles } from './helpers.js';

test('cards: valid fixture has no errors', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  assert.deepEqual(checkCards(root).errors, []);
});

test('cards: missing top-level card is an error', (t) => {
  const root = makeFixture();
  t.after(() => cleanup(root));
  rmSync(join(root, 'factory/cards/ui.json'));
  assert.ok(checkCards(root).errors.some((e) => e.includes('section "ui" has no card')));
});

test('cards: sub-section without a card inherits; with a card overrides but risk tags add up', (t) => {
  const s = baseSections();
  s.sections.ui.children = { forms: { paths: ['src/ui/forms/**'] }, lists: { paths: ['src/ui/lists/**'] } };
  const cards = baseCards();
  cards.ui.risk = [{ paths: ['src/ui/**'], tags: ['auth'] }];
  cards['ui.forms'] = { section: 'ui.forms', owner_agent: 'forms-agent', risk: [{ paths: ['src/ui/forms/**'], tags: ['pii'] }] };
  const root = makeFixture({
    sections: s,
    cards,
    files: { 'src/ui/forms/login.js': 'export const a = 1;\n', 'src/ui/lists/list.js': 'export const b = 1;\n' },
  });
  t.after(() => cleanup(root));
  assert.deepEqual(checkCards(root).errors, []);
  const tree = loadSections(root);

  const lists = resolveCard(root, tree, 'ui.lists');
  assert.equal(lists.owner_agent, 'ui-agent', 'no own card -> parent card');

  const forms = resolveCard(root, tree, 'ui.forms');
  assert.equal(forms.owner_agent, 'forms-agent');
  assert.equal(forms.purpose, 'Owns the ui section.', 'missing fields inherited');
  assert.equal(forms.section, 'ui.forms');

  assert.deepEqual(riskTagsFor(root, tree, 'ui.forms', 'src/ui/forms/login.js'), ['auth', 'pii']);
  assert.deepEqual(riskTagsFor(root, tree, 'ui.lists', 'src/ui/lists/list.js'), ['auth']);
  assert.deepEqual(riskTagsFor(root, tree, 'api', 'src/api/history.js'), []);
});

test('cards: unknown risk tag, unknown section, consumes unknown section', (t) => {
  const cards = baseCards();
  cards.security.risk = [{ paths: ['src/security/**'], tags: ['spooky'] }];
  cards.ui.consumes = ['nope'];
  const root = makeFixture({ cards });
  t.after(() => cleanup(root));
  writeFiles(root, {
    'factory/cards/ghost.json': { section: 'ghost', owner_agent: 'g', purpose: 'p', skills: [], verify: ['x'] },
  });
  const errors = checkCards(root).errors;
  assert.ok(errors.some((e) => e.includes('risk tag "spooky"')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('card "ghost.json" is for a section that does not exist')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('consumes "nope"')), errors.join('\n'));
});

test('cards: missing required field and mismatched section', (t) => {
  const cards = baseCards();
  delete cards.data.verify;
  cards.backend.section = 'other';
  const root = makeFixture({ cards });
  t.after(() => cleanup(root));
  const errors = checkCards(root).errors;
  assert.ok(errors.some((e) => e.includes('card "data" is missing "verify"')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('"backend.json" says "section": "other"')), errors.join('\n'));
});
