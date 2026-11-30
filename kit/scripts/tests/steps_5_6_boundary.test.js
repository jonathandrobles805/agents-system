// Steps 5 and 6 of the hardening plan (CI re-checks, planted faults) run alongside Step 4b (agents and skills). They
// can, because they read no agent or skill file: only the code, the tests, kit.json, the workflow and the spec's
// headings. This test keeps that true, so work on either side cannot break the other without a test failing:
//   1. the spec headings the CI checks read are in the spec template and in the scripts that read them; renaming one
//      is one PR that changes both (and this test);
//   2. none of the Step 5 CI scripts reads kit/agents or kit/skills.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPTS } from './helpers.js';

const KIT = path.dirname(SCRIPTS);
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

// the headings CI reads (a spec's sections are matched case-insensitively, kitlib.parseSections), and who reads them
const HEADINGS = [
  { heading: 'Files to change', readers: [['kitlib.js', 'files to change']] },
  { heading: 'Files to create', readers: [['kitlib.js', 'files to create']] },
  { heading: 'New dependencies', readers: [['ci_dep_diff.js', 'new dependencies']] },
];
const STEP5_SCRIPTS = ['ci_scope_diff.js', 'ci_test_count.js', 'ci_dep_diff.js', 'ci_pr_size.js', 'ci_new_tests_red.js', 'ci_gate_parity.js', 'ci_common.js'];

test('Steps 5/6 boundary: the spec headings CI reads are in the spec template and in the scripts that read them', () => {
  const template = read(KIT, 'templates', 'spec.md');
  for (const { heading, readers } of HEADINGS) {
    assert.match(template, new RegExp(`^## ${heading}\\s*$`, 'm'), `kit/templates/spec.md has '## ${heading}'; CI reads it (Step 5). Rename it only together with: ${readers.map(([f]) => f).join(', ')}`);
    for (const [file, text] of readers) assert.ok(read(SCRIPTS, file).toLowerCase().includes(text), `${file} reads '${text}'`);
  }
});

test('Steps 5/6 boundary: the Step 5 CI scripts read no agent or skill file', () => {
  for (const f of STEP5_SCRIPTS) {
    const text = read(SCRIPTS, f);
    for (const bad of ['kit/agents', 'kit/skills', "'agents'", "'skills'", 'SKILL.md']) {
      assert.ok(!text.includes(bad), `${f} mentions ${bad}: Step 5 runs alongside Step 4b because it reads no agent or skill file`);
    }
  }
});
