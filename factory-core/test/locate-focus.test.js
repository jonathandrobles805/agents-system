// `factory locate`, outcomes: focus on real importers, the import header, a whole declaration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, runCli } from './helpers.js';

const D = '[decided: Ana, 2026-12-16, D1]';

// A goal on `target` with one Contract row; returns locate's entry lookup.
function locate(files, target, { name, change = 'change', cls = 'additive', impl = [], ac = [] }) {
  const root = makeFixture({ files });
  runCli(root, ['map', 'build']);
  writeFileSync(join(root, 'goal.md'), ['# Goal: x', '', '## Change type and size', '', `- Change type: fix ${D}`, ...impl.map((x) => `- Implementation: ${x} ${D}`), '',
    '## Contract', '', '| Name | Type | Nullable | Example | Change | Tag |', '|---|---|---|---|---|---|', `| \`${name}\` | string | no | x | ${change} | ${D} |`, '',
    '## Consumers', '', `- none [verified: factory impact ${target}]`, '', '## Compatibility', '', `- Class: ${cls} ${D}`, '',
    '## Acceptance criteria', '', ...ac.map((x) => `- ${x} ${D}`), ''].join('\n'));
  const r = runCli(root, ['locate', 'goal.md', '--json']);
  assert.equal(r.code, 0, r.out);
  const { entries } = JSON.parse(r.out);
  return { entries, of: (f) => entries.find((e) => e.file === f) };
}
const covers = (e, from, to) => e.lines.some(([a, b]) => a <= from && b >= to);
const many = (n, make) => Object.fromEntries(Array.from({ length: n }, (_, i) => make(i)));

test('locate focus: a retyped field of one interface lists its importers, not every file that says `type`', () => {
  const importers = many(3, (i) => [`src/services/user${i}.ts`, `import type { Parcel } from '../lib/parcel';\nexport const kind${i} = (p: Parcel) => p.type;\n`]);
  const noise = many(30, (i) => [`src/ui/noise${i}.tsx`, i % 2
    ? `export const Press${i} = () => <button type="button">ok</button>;\n`
    : `export const read${i} = (event: Event) => event.type;\n`]);
  const { entries, of } = locate({ 'src/lib/parcel.ts': 'export interface Parcel {\n  type: string;\n}\n', ...importers, ...noise },
    'src/lib/parcel.ts', { name: 'type', cls: 'breaking' });
  for (const f of Object.keys(importers)) assert.notEqual(of(f)?.class ?? 'No impact', 'No impact', `${f} imports the interface`);
  const work = entries.filter((e) => ['Must change', 'Should change'].includes(e.class));
  assert.ok(work.length <= 3 * 3, `Must + Should hold ${work.length} files for 3 importers`);
});

test('locate lines: a target that needs a new import has its import header in the Must lines', () => {
  const header = "import { alpha } from './alpha';\nimport {\n  beta,\n} from './beta';\n";
  const { of } = locate({
    'src/lib/render.ts': `${header}\nconst unit = 1;\n\nexport function renderRow(n: number) {\n  return alpha(n) + beta + unit;\n}\n`,
    'src/lib/alpha.ts': 'export const alpha = (n: number) => n;\n',
    'src/lib/beta.ts': 'export const beta = 2;\n',
    'src/lib/stamp.ts': 'export const formatStamp = (n: number) => String(n);\n',
  }, 'src/lib/render.ts', { name: 'renderRow', impl: ['`renderRow` returns `formatStamp` from src/lib/stamp.ts'] });
  const e = of('src/lib/render.ts');
  assert.equal(e.class, 'Must change');
  assert.ok(covers(e, 1, 4), `import lines 1-4 are not in ${JSON.stringify(e.lines)}`);
});

test('locate lines: a 120-line function the goal changes is covered whole', () => {
  const body = Array.from({ length: 118 }, (_, i) => `  total += rows.length + ${i};\n`).join('');
  const { of } = locate({ 'src/lib/report.ts': `// Totals.\nexport function tally(rows: number[]) {\n${body}}\n` },
    'src/lib/report.ts', { name: 'footer', change: 'add', ac: ['AC1. When rows arrive, the tally shall end with a footer.'] });
  const e = of('src/lib/report.ts');
  assert.equal(e.class, 'Must change');
  assert.ok(covers(e, 2, 121), `lines 2-121 are not in ${JSON.stringify(e.lines)}`);
});
