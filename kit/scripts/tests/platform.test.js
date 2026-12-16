// The platform rules (KIT-SPEC 10.15): the document, its approval, the code checks, briefs, research and decisions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as P from '../platform.js';
import { git, commitAll, reasoningFor } from './fixtures.js';
import { SCRIPTS, runScript, tmpPath } from './helpers.js';

const at = (root, rel) => path.join(root, rel);
const read = (root, rel) => fs.readFileSync(at(root, rel), 'utf8');
const put = (root, rel, text) => {
  fs.mkdirSync(path.dirname(at(root, rel)), { recursive: true });
  fs.writeFileSync(at(root, rel), text);
  if (rel === P.DRAFT) fs.writeFileSync(at(root, P.REASONING), reasoningFor(text)); // a draft never comes without its reasoning
};
const cli = (root, ...args) => runScript('platform.js', [args[0], '--repo', root, ...args.slice(1)]);
const ci = (root, base = 'main') => runScript('ci_platform.js', ['--repo', root, '--base', base]);
const CHECKS = [
  { rule: 'P1', kind: 'forbid-dependency', packages: ['pg', 'knex', 'drizzle-orm'] },
  { rule: 'P1', kind: 'require-dependency', packages: ['prisma', '@prisma/client'] },
  { rule: 'P1', kind: 'forbid-import', packages: ['@prisma/client', 'pg'], except: ['src/db/**'] },
];
const SOURCES = '[docs: https://www.postgresql.org/docs/16/mvcc.html @ 16] [system: Example Shop, https://example.com/engineering]';

const platformDoc = ({ checks = CHECKS } = {}) => `# Platform: shop

- Project: shop
- Date: 2026-12-15
- Commit: abc1234

## Purpose

Sells tickets to visitors. It must not become a general marketplace.

## Inventory

| Area | Choice | Version | Evidence |
|---|---|---|---|
| database | postgresql | 16 | [verified: prisma/schema.prisma:1-3] \`provider = "postgresql"\` |

## Needs

| Id | Need | Value | Priority | Source |
|---|---|---|---|---|
| N1 | Consistency of orders | strict | 1 | [human: Ana Ruiz 2026-12-15] |
| N2 | Data size | 2 GB | 2 | [measured: psql -c size => 2 GB] |
| N3 | Peak load | unknown | 3 | [unknown] |

## Fit

| Need | Verdict | Why | Sources |
|---|---|---|---|
| N1 | fits | transactions | ${SOURCES} |
| N2 | strained | one node | ${SOURCES} |
| N3 | unknown | not measured | |

## Rules

| Id | Rule | Why | Serves | Enforced by |
|---|---|---|---|---|
| P1 | Database access only through Prisma, only in src/db | one place to keep transactions right | N1 | script |
| P2 | Modules talk through their public entry point | changes stay local | N1, N3 | review |

## Checks

\`\`\`json
${JSON.stringify(checks, null, 2)}
\`\`\`

## Open questions

- U1. Peak load [unknown] Resolve by: one week of request logs
`;

function project(t) {
  const root = at(tmpPath(t), 'shop');
  put(root, 'package.json', JSON.stringify({ name: 'shop', dependencies: { '@prisma/client': '^6.1.0', next: '15.0.0' } }, null, 2));
  put(root, 'prisma/schema.prisma', 'datasource db {\n  provider = "postgresql"\n}\n\nmodel Order {\n  id String @id\n  total Int\n  @@index([total])\n}\n\nenum State {\n  OPEN\n}\n');
  put(root, 'src/db/client.ts', "import { PrismaClient } from '@prisma/client';\nexport const db = new PrismaClient();\n");
  put(root, 'src/app.ts', "import { db } from './db/client';\nexport const n = () => db.order.count();\n");
  git(['init', '-q', '-b', 'main'], root);
  commitAll(root, 'init');
  return root;
}
/** An approved, committed platform. */
function ready(t, opts) {
  const root = project(t);
  put(root, P.DRAFT, platformDoc(opts));
  const r = cli(root, 'approve', '--by', 'Ana Ruiz');
  assert.equal(r.returncode, 0, r.stderr);
  commitAll(root, 'platform rules');
  return root;
}
const stamp = (root) => { const p = P.approved(root); return `r${p.revision} ${p.sha8}`; };

// ---------------------------------------------------------------- no platform

test('a project without a platform: every check passes and says so', (t) => {
  const root = project(t);
  assert.equal(P.approved(root), null);
  for (const r of [cli(root, 'check'), cli(root, 'drift'), cli(root, 'rules'), cli(root, 'validate'), ci(root)]) assert.ok(r.returncode === 0 && r.stdout.includes('run /zi-platform'), r.stderr);
  assert.deepEqual([P.briefProblems(root, ['x'], 'x'), P.researchProblems(root, ['x']), P.decisionProblems(root, ['x']), P.integrityProblems(root)], [[], [], [], []]);
  assert.equal(P.researchTemplate(root, 'same'), 'same');
  assert.equal(cli(root, 'brief-new', 'x').returncode, 1);
});

// ---------------------------------------------------------------- the document

test('a good platform document has no problems; the untouched template does', (t) => {
  const root = project(t);
  assert.deepEqual(P.platformDocProblems(root, platformDoc().split('\n')), []);
  const tpl = fs.readFileSync(path.join(SCRIPTS, '..', 'templates', 'platform.md'), 'utf8');
  assert.ok(P.platformDocProblems(root, tpl.split('\n')).some((x) => x.rule === 'template-placeholder'));
});

const BAD = [
  ['no purpose', /Sells tickets.*\n/, '', 'platform-purpose'],
  ['a missing section', '## Fit', '## Fitness', 'missing-section'],
  ['a missing header', '- Project: shop', '- Project:', 'missing-header'],
  ['an untagged inventory row', /\[verified: prisma.*\` \|/, 'I saw it |', 'platform-untagged'],
  ['a citation of a file that is not there', 'prisma/schema.prisma:1-3', 'prisma/none.prisma:1-3', 'citation-missing-file'],
  ['a citation past the end', 'prisma:1-3', 'prisma:1-300', 'citation-out-of-range'],
  ['a quote that is not there', '`provider = "postgresql"`', '`provider = "mysql"`', 'citation-snippet-mismatch'],
  ['an inferred need', '[human: Ana Ruiz 2026-12-15]', '[inferred: from F1]', 'platform-evidence'],
  ['an agent as the human', 'human: Ana Ruiz', 'human: Claude Code', 'platform-evidence'],
  ['a measurement without a result', 'size => 2 GB', 'size', 'platform-evidence'],
  ['a value with no evidence', '| N3 | Peak load | unknown |', '| N3 | Peak load | 500 rps |', 'platform-need'],
  ['a repeated priority', '| 2 GB | 2 |', '| 2 GB | 1 |', 'platform-priority'],
  ['a need without a verdict', /\| N2 \| strained.*\n/, '', 'platform-fit'],
  ['an unknown verdict word', '| N2 | strained |', '| N2 | fine |', 'platform-fit'],
  ['a verdict on an unknown need', '| N3 | unknown | not measured | |', `| N3 | fits | sure | ${SOURCES} |`, 'platform-fit'],
  ['no comparable system', /\[system: [^\]]*\]/, '', 'platform-fit-source'],
  ['a weak source', 'https://www.postgresql.org/docs/16/mvcc.html', 'https://www.reddit.com/r/x', 'platform-fit-source'],
  ['an unpinned source', 'mvcc.html @ 16', 'mvcc.html @ latest', 'platform-fit-source'],
  ['a rule without a reason', '| one place to keep transactions right |', '| |', 'platform-rule'],
  ['a rule serving nothing known', '| N1, N3 | review |', '| N3 | review |', 'platform-rule'],
  ['a rule serving a need that is not there', '| N1, N3 | review |', '| N9 | review |', 'platform-rule'],
  ['a script rule with no check', '| N1, N3 | review |', '| N1 | script |', 'platform-check'],
  ['a check on a review rule', '| N1 | script |', '| N1 | review |', 'platform-check'],
  ['checks that do not parse', '```json\n[', '```json\n[,', 'platform-check'],
  ['an open question with no way to settle it', ' Resolve by: one week of request logs', '', 'platform-open'],
];
for (const [name, from, to, rule] of BAD) {
  test(`platform document rejected: ${name}`, (t) => {
    const root = project(t);
    const text = platformDoc().replace(from, to);
    assert.notEqual(text, platformDoc());
    const found = P.platformDocProblems(root, text.split('\n'));
    assert.ok(found.some((x) => x.rule === rule), JSON.stringify(found));
  });
}

test('platform document rejected: a check with a typo, an unusable pattern, a contradiction, an unknown kind or rule', (t) => {
  const root = project(t);
  for (const bad of [
    { rule: 'P1', kind: 'forbid-import', packages: ['pg'], execpt: ['src/**'] }, { rule: 'P1', kind: 'forbid-pattern', pattern: '(', in: ['src/**'] },
    { rule: 'P1', kind: 'forbid-pattern', pattern: 'x*', in: ['src/**'] }, { rule: 'P1', kind: 'forbid-pattern', pattern: 'x' },
    { rule: 'P1', kind: 'require-dependency', packages: ['pg'] }, { rule: 'P1', kind: 'ban' }, { rule: 'P7', kind: 'forbid-dependency', packages: ['x'] }, { rule: 'P1', kind: 'forbid-dependency', packages: [] },
  ]) assert.ok(P.platformDocProblems(root, platformDoc({ checks: [...CHECKS, bad] }).split('\n')).some((x) => x.rule === 'platform-check'), JSON.stringify(bad));
});

test('a credential file is not evidence and is not read', (t) => {
  const root = project(t);
  put(root, '.env', 'SECRET=abc\n');
  const found = P.platformDocProblems(root, platformDoc().replace(/\[verified: prisma.*` \|/, '[verified: .env:1] |').split('\n'));
  assert.ok(found.some((x) => x.rule === 'citation-missing-file'));
});

// ---------------------------------------------------------------- approval

test('approve writes the file and the lock and removes the draft; a second one is the next revision', (t) => {
  const root = ready(t);
  assert.ok(!fs.existsSync(at(root, P.DRAFT)));
  let p = P.approved(root);
  assert.deepEqual([p.revision, p.problems, p.rules.length, p.lock.approved_by, p.lock.previous_sha256], [1, [], 2, 'Ana Ruiz', null]);
  const first = p.sha;
  git(['checkout', '-q', '-b', 'rules/next'], root);
  for (const size of ['3 GB', '4 GB']) { // two approvals in one pull request are one revision for CI
    put(root, P.DRAFT, read(root, P.PLATFORM).replace('| 2 GB |', `| ${size} |`));
    assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 0);
    commitAll(root, size);
  }
  p = P.approved(root);
  assert.deepEqual([p.revision, p.lock.previous_sha256], [2, first]);
  assert.equal(ci(root).returncode, 0, ci(root).stderr);
});

test('approve refuses: no name, an agent, a bad draft, no draft, a lane', (t) => {
  const root = project(t);
  put(root, P.DRAFT, platformDoc());
  for (const args of [[], ['--by', ' '], ['--by', 'Claude'], ['--by', 'claude opus 5'], ['--by', 'planner']]) assert.equal(cli(root, 'approve', ...args).returncode, 1, args.join(' '));
  put(root, '.claude/lane.json', '{"slug":"x"}');
  assert.match(cli(root, 'approve', '--by', 'Ana Ruiz').stderr, /inside a lane/);
  fs.rmSync(at(root, '.claude/lane.json'));
  git(['checkout', '-q', '-b', 'wt/x'], root);
  assert.match(cli(root, 'approve', '--by', 'Ana Ruiz').stderr, /inside a lane/);
  git(['checkout', '-q', 'main'], root);
  put(root, P.DRAFT, platformDoc().replace('| 2 GB | 2 |', '| 2 GB | 1 |'));
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 2);
  fs.rmSync(at(root, P.DRAFT));
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 1);
  assert.ok(!fs.existsSync(at(root, P.PLATFORM)) && !fs.existsSync(at(root, P.LOCK)));
});

test('known debt: refused without --accept-debt, then counted; one more place is a violation, one less is reported fixed', (t) => {
  const root = project(t);
  put(root, 'src/old.ts', "import { a } from 'pg';\nimport { b } from 'pg';\n");
  put(root, P.DRAFT, platformDoc());
  assert.match(cli(root, 'approve', '--by', 'Ana Ruiz').stderr, /already breaks these rules in 2 place/);
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz', '--accept-debt').returncode, 0);
  assert.deepEqual(P.approved(root).lock.baseline, { 'P1|src/old.ts|imports pg': 2 });
  assert.match(cli(root, 'check').stdout, /2 known debt/);
  put(root, 'src/old.ts', "\n\nimport { a } from 'pg';\nimport { b } from 'pg';\nimport { c } from 'pg';\n");
  assert.equal(P.checkCode(root).violations.length, 1);
  assert.equal(cli(root, 'check').returncode, 1);
  put(root, 'src/old.ts', "import { a } from 'pg';\n");
  const r = P.checkCode(root);
  assert.deepEqual([r.violations.length, r.debt.length, r.fixed], [0, 1, ['P1|src/old.ts|imports pg']]);
});

test('a hand edit of PLATFORM.md, the lock or either one missing is found; a CRLF checkout is not', (t) => {
  const root = ready(t);
  const [doc, lock] = [read(root, P.PLATFORM), read(root, P.LOCK)];
  const restore = () => { put(root, P.PLATFORM, doc); put(root, P.LOCK, lock); };
  const broken = () => { assert.equal(P.integrityProblems(root).length, 1); assert.equal(cli(root, 'check').returncode, 1); assert.equal(P.researchProblems(root, [])[0].rule, 'platform-integrity'); restore(); };
  put(root, P.PLATFORM, doc.replace('only through Prisma', 'through anything')); broken();
  put(root, P.LOCK, lock.replace(/"sha256": "\w{8}/, '"sha256": "00000000')); broken();
  put(root, P.LOCK, lock.replace('Ana Ruiz', 'Claude')); broken();
  fs.rmSync(at(root, P.PLATFORM)); broken();
  fs.rmSync(at(root, P.LOCK)); broken();
  put(root, P.PLATFORM, doc.replaceAll('\n', '\r\n'));
  assert.deepEqual(P.integrityProblems(root), []);
});

// ---------------------------------------------------------------- code checks

test('every way to import a forbidden package is found, with its line; comments and the excepted folder are not', (t) => {
  const root = ready(t);
  const forms = ["import pg from 'pg';", "import 'pg';", "import{Pool}from'pg';", "export * from 'pg';", "export { Pool } from 'pg/lib/pool';", "const p = await import('pg');", 'const p = await import(`pg`);', "const p = require('pg');", "import p = require('pg');", "import type { Order } from '@prisma/client';", "import {\n  A,\n  B,\n} from 'pg';"];
  for (const f of forms) {
    put(root, 'src/bad.ts', `// a comment to import things\n${f}\n`);
    const { violations } = P.checkCode(root);
    assert.equal(violations.length, 1, f);
    assert.equal(violations[0].line, 1 + f.split('\n').length, f);
  }
  put(root, 'src/bad.ts', "// import pg from 'pg';\n/*\n import pg from 'pg';\n*/\nimport x from 'pg-boss';\nimport y from './pg';\nconst z = Array.from('pg');\n");
  assert.deepEqual(P.checkCode(root).violations, []);
});

test('imports in Python, Go and Rust', () => {
  const names = (f, text) => P.importsOf(f, text).map((i) => i.name);
  assert.deepEqual(names('a.py', 'import os, psycopg2 as p\nfrom sqlalchemy.orm import Session\n# import x\n'), ['os', 'psycopg2', 'sqlalchemy.orm']);
  assert.deepEqual(names('a.go', 'import (\n  "fmt"\n  _ "github.com/lib/pq"\n)\n'), ['fmt', 'github.com/lib/pq']);
  assert.deepEqual(names('a.rs', 'use sqlx::Pool;\npub use std::io;\n'), ['sqlx', 'std']);
});

test('dependencies in every manifest of a monorepo, npm aliases included; a missing required one', (t) => {
  const root = ready(t);
  put(root, 'packages/api/package.json', '{\n  "devDependencies": {\n    "knex": "3"\n  }\n}\n');
  put(root, 'packages/web/package.json', '{ "dependencies": { "db": "npm:pg@8" } }');
  put(root, 'node_modules/x/package.json', '{ "dependencies": { "pg": "8" } }');
  assert.deepEqual(P.checkCode(root).violations.map((v) => `${v.file}:${v.line} ${v.detail}`), ['packages/api/package.json:3 depends on knex', 'packages/web/package.json:1 depends on pg']);
  fs.rmSync(at(root, 'packages'), { recursive: true });
  put(root, 'package.json', '{}');
  assert.match(P.checkCode(root).violations[0].detail, /depends on none of prisma/);
});

test('patterns: forbidden, required, and a required one whose file is gone', (t) => {
  const checks = [...CHECKS, { rule: 'P1', kind: 'forbid-pattern', pattern: '\\$queryRawUnsafe', in: ['src/**/*.ts'], except: ['src/db/**'], message: 'use the query builder' }, { rule: 'P1', kind: 'require-pattern', pattern: 'provider = "postgresql"', in: ['prisma/schema.prisma'] }];
  const root = ready(t, { checks });
  put(root, 'src/app.ts', 'x;\ndb.$queryRawUnsafe(q);\n'); // directly in src/: `src/**/*.ts` covers it
  put(root, 'src/db/raw.ts', 'db.$queryRawUnsafe(q);\n');
  assert.deepEqual(P.checkCode(root).violations.map(P.showHit), ['P1: src/app.ts:2 matches /\\$queryRawUnsafe/ (use the query builder)']);
  put(root, 'src/app.ts', '');
  put(root, 'prisma/schema.prisma', 'provider = "mysql"\n');
  assert.match(P.checkCode(root).violations[0].detail, /lacks/);
  fs.rmSync(at(root, 'prisma/schema.prisma'));
  assert.match(P.checkCode(root).violations[0].detail, /no file matches/);
});

// ---------------------------------------------------------------- scan, drift, hook

test('scan: dependencies, Prisma schema, images, example variables; it never opens .env', (t) => {
  const root = project(t);
  put(root, 'docker-compose.yml', 'services:\n  db:\n    image: postgres:16-alpine\n  cache:\n    image: "redis:7"\n');
  put(root, '.env.example', 'DATABASE_URL=\nexport API_KEY=x\n');
  put(root, '.env', 'HIDDEN_NAME=hidden-value\n');
  put(root, '.env.production', 'HIDDEN_TOO=1\n');
  put(root, 'docs/adr/0001-db.md', '# db\n');
  const opened = [];
  const real = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (p, ...rest) => { opened.push(String(p)); return real(p, ...rest); });
  const s = P.scan(root);
  assert.ok(!opened.some((p) => /\.env(\.production)?$/.test(p)), opened.join());
  assert.ok(!JSON.stringify(s).includes('HIDDEN'));
  assert.deepEqual(Object.entries(s.models).map(([n, m]) => [n, m.kind, m.fields, m.line]), [['Order', 'model', 2, 5], ['State', 'enum', 1, 11]]);
  assert.deepEqual(s.env_names, ['API_KEY', 'DATABASE_URL']);
  assert.deepEqual(s.decisions, ['docs/adr/0001-db.md']);
  const row = (choice) => s.inventory.find((i) => i.choice === choice);
  assert.deepEqual(row('postgres'), { area: 'service', choice: 'postgres', version: '16-alpine', evidence: '[verified: docker-compose.yml:3]' });
  assert.equal(row('@prisma/client').version, '^6.1.0');
  assert.deepEqual([row('postgresql').area, row('postgresql').evidence], ['database', '[verified: prisma/schema.prisma:2]']);
});

test('drift reports what changed since the approval and never fails', (t) => {
  const root = ready(t);
  assert.deepEqual(JSON.parse(cli(root, 'drift', '--json').stdout), []);
  put(root, 'package.json', JSON.stringify({ dependencies: { '@prisma/client': '^7.0.0', kysely: '1' } }, null, 2));
  put(root, 'prisma/schema.prisma', read(root, 'prisma/schema.prisma').replace('total Int', 'total BigInt'));
  put(root, 'Dockerfile', 'FROM node:22\n');
  const r = cli(root, 'drift');
  assert.equal(r.returncode, 0);
  for (const want of [/changed dependency: @prisma\/client \(package.json\) \^6.1.0 -> \^7.0.0/, /added +dependency: kysely.*a second orm/, /removed dependency: next/, /changed schema: Order/, /added +infrastructure: Dockerfile/]) assert.match(r.stdout, want);
});

test('rules prints needs in priority order and the rules', (t) => {
  const root = ready(t);
  const j = JSON.parse(cli(root, 'rules', '--json').stdout);
  assert.deepEqual([j.platform, j.needs.map((n) => n.id), j.rules.map((r) => r.id)], [stamp(root), ['N1', 'N2', 'N3'], ['P1', 'P2']]);
  assert.match(cli(root, 'rules').stdout, /P1 Database access only through Prisma/);
});

test('install-hook: the commit that breaks a rule is refused; an existing hook is left alone', (t) => {
  const root = ready(t);
  const hook = at(root, '.git/hooks/pre-commit');
  fs.rmSync(hook, { force: true });
  assert.equal(cli(root, 'install-hook').returncode, 0);
  const bin = tmpPath(t);
  fs.writeFileSync(path.join(bin, 'kit'), `#!/bin/sh\nn=$1; shift\nexec '${process.execPath}' '${SCRIPTS}'/$n.js "$@"\n`, { mode: 0o755 });
  const commit = () => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'x'], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  put(root, 'src/app.ts', "import 'pg';\n");
  const r = commit();
  assert.ok(r.status === 1 && r.stderr.includes('P1: src/app.ts:1 imports pg'), r.stderr);
  put(root, 'src/app.ts', 'export {};\n');
  assert.equal(commit().status, 0);
  fs.writeFileSync(hook, '#!/bin/sh\n');
  assert.match(cli(root, 'install-hook').stdout, /left alone/);
  assert.equal(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\n');
});

// ---------------------------------------------------------------- briefs

const briefDoc = (root) => `# Research brief: migration

- Slug: migration
- Date: 2026-12-15
- Platform: ${stamp(root)}
- Type: choice

## Purpose

Orders move to a new schema without losing one.

## Question

| Slot | Value |
|---|---|
| System | the orders tables in PostgreSQL |
| Change | schema and data migration |
| Options | Prisma Migrate; plain SQL scripts |
| Compared with | manual changes |
| Outcome | zero lost orders, under 5 minutes locked |
| Out of scope | analytics warehouse |

## Objectives

- O1. Find the safest tool Decided when: one option keeps every order in a restore test
- O2. Bound the downtime Decided when: the lock time of each option is known

## Priorities

- N1 (1): Consistency of orders: strict
- N2 (2): Data size: 2 GB

## Rules in scope

- P1: Database access only through Prisma, only in src/db
- P2: Modules talk through their public entry point

## Questions

| Id | Question | Objectives |
|---|---|---|
| Q1 | Which option changes the schema without losing rows? | O1 |
| Q2 | How long does each option lock the table? | O2 |

## Search plan

| Id | Query or source | Question |
|---|---|---|
| S1 | prisma migrate expand contract | Q1 |
| S2 | postgresql alter table lock duration | Q2 |

## Amendments
`;
const BRIEF = `${P.BRIEFS}/migration.md`;

test('brief-new writes a brief with the rules and needs filled in; unfilled it cannot be locked', (t) => {
  const root = ready(t);
  assert.equal(cli(root, 'brief-new', 'migration').returncode, 0);
  const text = read(root, BRIEF);
  for (const want of [stamp(root), '- N1 (1): Consistency of orders', '- P2: Modules talk']) assert.ok(text.includes(want), want);
  assert.match(cli(root, 'brief-lock', 'migration').stderr, /template-placeholder/);
  assert.deepEqual([cli(root, 'brief-new', 'migration').returncode, cli(root, 'brief-new', '../x').returncode], [1, 1]);
});

const BAD_BRIEFS = [
  ['another platform revision', /- Platform: .*/, '- Platform: r9 00000000', 'brief-platform'],
  ['an unknown type', '- Type: choice', '- Type: opinion', 'brief-type'],
  ['another slug', '- Slug: migration', '- Slug: other', 'brief-slug'],
  ['a vague slot', 'the orders tables in PostgreSQL', 'anything', 'brief-slot'],
  ['no options in a choice', 'Prisma Migrate; plain SQL scripts', 'n/a: none', 'brief-slot'],
  ['a missing slot', /\| Out of scope.*\n/, '', 'brief-slot'],
  ['an objective nothing settles', ' Decided when: the lock time of each option is known', '', 'brief-objective'],
  ['priorities out of order', /(- N1 .*\n)(- N2 .*\n)/, '$2$1', 'brief-priority'],
  ['a wrong priority', '- N2 (2)', '- N2 (1)', 'brief-priority'],
  ['a rule left out', /- P2: .*\n/, '', 'brief-rules'],
  ['a rule reworded', 'only through Prisma', 'mostly through Prisma', 'brief-rules'],
  ['two questions in one', 'without losing rows?', 'and why? Is it safe?', 'brief-question'],
  ['a question too broad', '| O1 |', '| O1, O2, O3 |', 'brief-question'],
  ['an objective with no question', 'lock the table? | O2 |', 'lock the table? | O1 |', 'brief-question'],
  ['a search for something else', 'prisma migrate expand contract', 'kubernetes autoscaling tutorial', 'brief-search'],
  ['a search that only fits what is out of scope', 'prisma migrate expand contract', 'analytics warehouse', 'brief-search'],
  ['a question nobody searches', /\| S2 .*\n/, '', 'brief-search'],
];
for (const [name, from, to, rule] of BAD_BRIEFS) {
  test(`brief rejected: ${name}`, (t) => {
    const root = ready(t);
    assert.deepEqual(P.briefProblems(root, briefDoc(root).split('\n'), 'migration'), []);
    const text = briefDoc(root).replace(from, to);
    const found = P.briefProblems(root, text.split('\n'), 'migration');
    assert.ok(found.some((x) => x.rule === rule), JSON.stringify(found));
  });
}

test('a fact brief may have no options', (t) => {
  const root = ready(t);
  const text = briefDoc(root).replace('Type: choice', 'Type: fact').replace('Prisma Migrate; plain SQL scripts', 'n/a: one fact').replace('manual changes', 'n/a: one fact');
  assert.deepEqual(P.briefProblems(root, text.split('\n'), 'migration'), []);
});

function locked(t) {
  const root = ready(t);
  put(root, BRIEF, briefDoc(root));
  const r = cli(root, 'brief-lock', 'migration');
  assert.equal(r.returncode, 0, r.stderr);
  return root;
}

const researchDoc = (root, sha = P.briefSha(read(root, BRIEF)).slice(0, 12)) => `# Research

- Question: Which option changes the schema without losing rows?
- Slug: migration-tool
- Platform: ${stamp(root)}
- Brief: migration ${sha} Q1

## Findings

- F1. x

## Platform fit

| Option | Rules checked | Verdict | Why |
|---|---|---|---|
| Prisma Migrate | P1, P2 | within | F1 |
| \`knex\` migrations | P1, P2 | breaks | P1 forbids it |

- Adopt: Prisma Migrate
`;
const rulesOf = (root, text) => P.researchProblems(root, text.split('\n')).map((x) => x.rule);

test('a locked brief cannot change silently; --amend records why, and the old research no longer matches', (t) => {
  const root = locked(t);
  const research = researchDoc(root);
  assert.deepEqual(P.researchProblems(root, research.split('\n')), []);
  put(root, BRIEF, read(root, BRIEF).replace('under 5 minutes', 'under 50 minutes'));
  assert.deepEqual(rulesOf(root, research), ['research-brief']);
  assert.equal(cli(root, 'brief-check', 'migration').returncode, 1);
  assert.match(cli(root, 'brief-lock', 'migration').stderr, /--amend/);
  assert.equal(cli(root, 'brief-lock', 'migration', '--amend', 'the window is 50 minutes').returncode, 0);
  assert.equal(cli(root, 'brief-check', 'migration').returncode, 0);
  assert.match(read(root, BRIEF), /\| the window is 50 minutes \| \w{12} \| \w{12} \|/);
  assert.deepEqual(rulesOf(root, research), ['research-brief']);
  assert.deepEqual(rulesOf(root, researchDoc(root)), []);
  const [first, second] = P.readLocks(root, 'migration');
  assert.deepEqual([second.previous, first.previous], [first.sha, null]);
  put(root, P.LOCKS, JSON.stringify(second) + '\n'); // the first lock deleted
  assert.deepEqual(rulesOf(root, researchDoc(root)), ['research-brief']);
});

// ---------------------------------------------------------------- research

const BAD_RESEARCH = [
  ['no platform header', /- Platform: .*\n/, '', 'research-platform'],
  ['no brief', /- Brief: .*\n/, '', 'research-brief'],
  ['a brief that does not exist', '- Brief: migration', '- Brief: other', 'research-brief'],
  ['a question changed after the lock', 'without losing rows?', 'fastest?', 'research-question'],
  ['another question of the brief', / Q1\n/, ' Q2\n', 'research-question'],
  ['no Platform fit', '## Platform fit', '## Fit', 'missing-section'],
  ['an option not checked against every rule', '| Prisma Migrate | P1, P2 |', '| Prisma Migrate | P1 |', 'fit-row'],
  ['a breaking option that names no rule', '| P1, P2 | breaks | P1 forbids it |', '| — | breaks | bad |', 'fit-row'],
  ['a forbidden package called within', '| P1, P2 | breaks |', '| P1, P2 | within |', 'fit-row'],
  ['an unknown rule', 'P1 forbids it', 'P9 forbids it', 'fit-row'],
  ['adopting an option that breaks a rule', '- Adopt: Prisma Migrate', '- Adopt: `knex` migrations', 'fit-adopt'],
  ['adopting an option nobody listed', '- Adopt: Prisma Migrate', '- Adopt: Flyway', 'fit-adopt'],
  ['no Adopt line', /- Adopt: .*\n/, '', 'fit-adopt'],
  ['no options and no reason', /\| Option[\s\S]*it \|\n/, '- none\n', 'fit-options'],
];
for (const [name, from, to, rule] of BAD_RESEARCH) {
  test(`research rejected: ${name}`, (t) => {
    const root = locked(t);
    const text = researchDoc(root).replace(from, to);
    assert.notEqual(text, researchDoc(root));
    assert.ok(rulesOf(root, text).includes(rule), JSON.stringify(P.researchProblems(root, text.split('\n'))));
  });
}

test('research with no options says why and adopts none; an unlocked brief is refused', (t) => {
  const root = locked(t);
  const text = researchDoc(root).replace(/\| Option[\s\S]*it \|\n/, '- none: a fact question\n').replace('Adopt: Prisma Migrate', 'Adopt: none');
  assert.deepEqual(P.researchProblems(root, text.split('\n')), []);
  fs.rmSync(at(root, P.LOCKS));
  assert.ok(P.researchProblems(root, text.split('\n')).some((x) => /not locked/.test(x.message)));
});

test('the research template gains the header lines and the section when a platform is approved', (t) => {
  const root = ready(t);
  const text = P.researchTemplate(root, fs.readFileSync(path.join(SCRIPTS, '..', 'templates', 'research.md'), 'utf8'));
  assert.match(text, /- Requested by: .*\n- Platform: r1 \w{8}\n- Brief: \{\{/);
  assert.ok(text.indexOf('## Platform fit') > text.indexOf('## What I could not verify') && text.indexOf('## Platform fit') < text.indexOf('## Confidence'));
});

// ---------------------------------------------------------------- decisions

test('a decision record lists the rules it follows; one that breaks a rule is refused', (t) => {
  const root = ready(t);
  const rules = (body, deps = '- none') => P.decisionProblems(root, `# 1\n\n## Platform rules\n\n${body}\n\n## New dependencies\n\n${deps}\n`.split('\n')).map((x) => x.rule);
  assert.deepEqual(rules('- P1: follows — reads through src/db\n- P2: follows - entry point'), []);
  assert.deepEqual(rules('- none: naming only'), []);
  assert.deepEqual(P.decisionProblems(root, ['# 1']).map((x) => x.rule), ['missing-section']);
  assert.deepEqual(rules('- P1: breaks — faster'), ['decision-breaks-rule']);
  for (const bad of ['', '- none', '- P9: follows — x', '- P1: follows', '- P1 ok', '- P1: follows — a\n- P1: follows — b', '- none: x\n- P1: follows — a']) assert.ok(rules(bad).includes('decision-rules'), bad);
  assert.deepEqual(rules('- P1: follows — x', '- `pg@8` — fast'), ['decision-breaks-rule']);
  assert.deepEqual(rules('- P1: follows — x', '- `pg-boss@8` — queue'), []);
});

test('what counts as a decision record', (t) => {
  const root = project(t);
  const is = (p) => P.isDecisionRecord(root, p);
  assert.deepEqual([is('docs/decisions/0001-x.md'), is('docs/decisions/README.md'), is('docs/decisions/x.txt'), is('docs/x.md')], [true, false, false, false]);
});

// ---------------------------------------------------------------- CI

test('CI: passes on an approved platform, and on a lane that does not touch it', (t) => {
  const root = ready(t);
  assert.match(ci(root).stdout, /follows revision 1/);
  git(['checkout', '-q', '-b', 'wt/x'], root);
  put(root, 'src/app.ts', 'export {};\n');
  commitAll(root, 'x');
  assert.equal(ci(root).returncode, 0);
});

test('CI fails: code that breaks a rule, a lane or an edit that changes the rules, a deletion, grown debt, a lost brief lock', (t) => {
  const root = locked(t);
  commitAll(root, 'brief');
  const on = (branch, edit, want) => {
    git(['checkout', '-q', '-b', branch, 'main'], root);
    edit();
    commitAll(root, branch);
    const r = ci(root);
    assert.equal(r.returncode, 1, branch);
    assert.match(r.stderr, want, branch);
  };
  const next = () => { put(root, P.DRAFT, read(root, P.PLATFORM).replace('| 2 GB |', '| 9 GB |')); assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 0); };
  const editLock = (f) => { const l = JSON.parse(read(root, P.LOCK)); f(l); put(root, P.LOCK, JSON.stringify(l)); };
  on('wt/code', () => put(root, 'src/app.ts', "import 'pg';\n"), /P1: src\/app\.ts:1 imports pg/);
  on('b/edit', () => put(root, P.PLATFORM, read(root, P.PLATFORM) + '\nmore\n'), /not the approved text/);
  on('b/rehash', () => { const doc = read(root, P.PLATFORM) + '\nmore\n'; put(root, P.PLATFORM, doc); editLock((l) => { l.sha256 = P.shaOf(doc); }); }, /not 2/);
  on('b/delete', () => { fs.rmSync(at(root, P.PLATFORM)); fs.rmSync(at(root, P.LOCK)); }, /cannot be deleted/);
  on('b/debt', () => { put(root, 'src/app.ts', "import 'pg';\n"); editLock((l) => { l.baseline = { 'P1|src/app.ts|imports pg': 1 }; }); }, /known debt grew/);
  on('b/locks', () => put(root, P.LOCKS, ''), /append-only/);
  git(['checkout', '-q', '-b', 'b/approve', 'main'], root);
  next();
  commitAll(root, 'approved');
  assert.equal(ci(root).returncode, 0, ci(root).stderr);
  for (const lane of ['wt/rules', 'spec/rules']) { git(['checkout', '-q', '-b', lane], root); assert.match(ci(root).stderr, /a lane changed/); }
});

test('CI fails when the base cannot be read', (t) => {
  assert.match(ci(ready(t), 'nowhere').stderr, /not found/);
});

// ---------------------------------------------------------------- defects an independent tester found before the first release

test('text in a string, a template or a comment on its own line is not an import; nothing around it hides a real one', () => {
  const names = (src, file = 'src/a.tsx') => P.importsOf(file, src).map((x) => `${x.name}:${x.line}`);
  const none = [
    `throw new Error("do not load it from 'stripe' here");`, "const a = 1; // import { P } from '@prisma/client'", "const t = `import x from 'pg'`;",
    "/* import 'pg' */ const b = 2;", "/**\n * import 'pg'\n */",
  ];
  for (const src of none) assert.deepEqual(names(src), [], src);
  const real = [
    ["const x = await import(/* webpackChunkName: 'pay' */ 'stripe');", 'stripe:1'],
    ['<p>Accepts image/* files</p>;\nconst P = lazy(() => import("stripe"));\n/* end */', 'stripe:2'],
    ["<Route element={<Pay id={1} />} lazy={() => import('stripe')} />", 'stripe:1'],
    ["const ok = (s) => /^\\/*$/.test(s);\nimport('stripe');", 'stripe:2'],
    ["const p = <p>don't `stop</p>;\nconst x = require('stripe');", 'stripe:2'],
    ["if (x) /['`]/.test(y) && import('stripe');", 'stripe:1'],
    ["const n = i++ / 2; const m = import('stripe'); const k = 1 / 2;", 'stripe:1'],
    ["const u = 'http://x.y'; import {\n  a,\n} from 'stripe';", 'stripe:3'],
    ["const s = `a ${(await import('stripe')).x} b`;", 'stripe:1'],
    ["export * from 'stripe';", 'stripe:1'],
  ];
  for (const [src, want] of real) assert.deepEqual(names(src), [want], src);
  assert.deepEqual(names("<template><p>image/* files, it's `fine</p></template>\n<script setup>\nimport Stripe from 'stripe';\n</script>", 'src/a.vue'), ['stripe:3']);
});

test('CI: debt that the base already fixed cannot come back', (t) => {
  const root = project(t);
  put(root, 'src/old.ts', "import { PrismaClient } from '@prisma/client';\n");
  commitAll(root, 'old code');
  put(root, P.DRAFT, platformDoc());
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz', '--accept-debt').returncode, 0);
  commitAll(root, 'rules with debt');
  git(['checkout', '-q', '-b', 'feature/a'], root);
  put(root, 'src/note.ts', 'export const n = 1;\n');
  commitAll(root, 'unrelated work');
  const kept = ci(root);
  assert.ok(kept.returncode === 0 && /1 known debt/.test(kept.stdout), kept.stderr);
  git(['checkout', '-q', 'main'], root);
  put(root, 'src/old.ts', 'export const x = 1;\n');
  commitAll(root, 'debt fixed');
  git(['checkout', '-q', '-b', 'feature/b'], root);
  put(root, 'src/old.ts', "import { PrismaClient } from '@prisma/client';\n");
  commitAll(root, 'debt back');
  const back = ci(root);
  assert.equal(back.returncode, 1);
  assert.match(back.stderr, /already fixed/);
  assert.equal(git(['worktree', 'list'], root).trim().split('\n').length, 1, 'the throwaway worktree is gone');
});

test('the pull request that brings a revision can carry the research done before it; a later one cannot', (t) => {
  const docs = (root) => runScript('ci_changed_docs.js', ['--repo', root, '--base', 'main']);
  const body = '# Research: Does it fit?\n\n- Question: Does it fit?\n- Slug: fit\n- Date: 2026-12-15\n- Commit: abc\n\n## Findings\n\n- F1. The schema names PostgreSQL. [verified: prisma/schema.prisma:1-3]\n\n## What I could not verify\n\n- none\n\n## Confidence\n\nHigh — F1.\n\n## Recommendation\n\nKeep F1.\n\n## Sources\n\n- prisma/schema.prisma\n';
  const root = project(t);
  git(['checkout', '-q', '-b', 'platform/r1'], root);
  put(root, 'docs/research/fit.md', body);
  put(root, P.DRAFT, platformDoc());
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 0);
  assert.equal(runScript('validate_docs.js', ['docs/research/fit.md', '--repo', root]).returncode, 0, 'approved, not committed yet');
  commitAll(root, 'r1 and its research');
  assert.equal(docs(root).returncode, 0, docs(root).stderr);
  git(['checkout', '-q', 'main'], root);
  git(['merge', '-q', '--no-edit', 'platform/r1'], root);

  git(['checkout', '-q', '-b', 'platform/r2'], root);
  put(root, BRIEF, briefDoc(root));
  assert.equal(cli(root, 'brief-lock', 'migration').returncode, 0);
  const fit = (text) => text.slice(text.indexOf('## Platform fit'));
  const tool = (change = (x) => x) => body.replaceAll('Does it fit?', 'Which option changes the schema without losing rows?').replace('- Commit: abc\n', `- Commit: abc\n- Platform: ${r1}\n- Brief: migration ${sha} Q1\n`).replace('## Confidence', () => `${change(fit(researchDoc(root)))}\n## Confidence`);
  const [r1, sha] = [stamp(root), P.briefSha(read(root, BRIEF)).slice(0, 12)];
  put(root, 'docs/research/tool.md', tool());
  put(root, P.DRAFT, platformDoc().replace('changes stay local', 'changes stay small'));
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 0);
  commitAll(root, 'r2 and its research');
  assert.equal(docs(root).returncode, 0, docs(root).stderr);
  put(root, 'docs/research/tool.md', tool((x) => x.replace('Adopt: Prisma Migrate', 'Adopt: `knex` migrations')));
  commitAll(root, 'adopts what r1 already forbade');
  assert.match(docs(root).stderr, /fit-adopt/, 'an approval in the same change excuses the stamp, not the rules');
  git(['reset', '-q', '--hard', 'HEAD~1'], root);
  git(['checkout', '-q', 'main'], root);
  git(['merge', '-q', '--no-edit', 'platform/r2'], root);

  git(['checkout', '-q', '-b', 'spec/later'], root);
  put(root, 'docs/research/late.md', body);
  commitAll(root, 'research that ignores the rules');
  assert.match(docs(root).stderr, /research-platform/);
});

test('research: a forbidden package under an ordinary name is not within; a reason may follow Adopt', (t) => {
  const root = locked(t);
  const named = researchDoc(root).replace('| `knex` migrations | P1, P2 | breaks | P1 forbids it |', '| Knex on Postgres | all | within | great |').replace('Adopt: Prisma Migrate', 'Adopt: Knex on Postgres');
  assert.deepEqual(rulesOf(root, named), ['fit-row', 'fit-adopt']);
  const near = researchDoc(root).replace('| Prisma Migrate |', '| Prisma with pg-native-like pooling |').replace('Adopt: Prisma Migrate', 'Adopt: Prisma with pg-native-like pooling');
  assert.deepEqual(rulesOf(root, near), [], 'pg-native is not pg');
  for (const tail of ['none — P1 stands in the way', 'none', 'Prisma Migrate — N1 decided', 'Prisma Migrate (N1 decided)']) assert.deepEqual(rulesOf(root, researchDoc(root).replace('Adopt: Prisma Migrate', `Adopt: ${tail}`)), [], tail);
  assert.deepEqual(rulesOf(root, researchDoc(root).replace('Adopt: Prisma Migrate', 'Adopt: `knex` migrations — fastest')), ['fit-adopt']);
});

test('a bullet may wrap onto an indented line; the decision template left as it is says nothing', (t) => {
  const root = ready(t);
  put(root, BRIEF, briefDoc(root).replace('safest tool Decided when:', 'safest tool.\n  Decided when:'));
  assert.equal(cli(root, 'brief-check', 'migration').returncode, 0, cli(root, 'brief-check', 'migration').stderr);
  const decision = (rules) => P.decisionProblems(root, `# 0002 x\n\n## Platform rules\n\n${rules}\n`.split('\n')).map((x) => x.rule);
  assert.deepEqual(decision('- P1: follows —\n  the query stays in src/db'), []);
  assert.deepEqual(decision('- none: no platform rule applied when this was written'), ['decision-rules']);
  assert.deepEqual(decision('- none: it only renames a button'), []);
});

test('scan: a script named like its package is not its version; a build stage is not an image', (t) => {
  const root = project(t);
  put(root, 'package.json', JSON.stringify({ name: 'shop', scripts: { vitest: 'vitest' }, devDependencies: { vitest: '^3.0.0' } }, null, 2));
  put(root, 'Dockerfile', 'FROM node:22 AS build\nRUN true\nFROM build AS test\nFROM nginx:1.27\nCOPY --from=build /a /b\n');
  const s = P.scan(root);
  assert.deepEqual(s.inventory.find((i) => i.choice === 'vitest'), { area: 'tests', choice: 'vitest', version: '^3.0.0', evidence: '[verified: package.json:7]' });
  assert.deepEqual(s.infrastructure.Dockerfile, ['node:22', 'nginx:1.27']);
  put(root, 'docker-compose.yml', 'services:\n  a:\n    image: ${IMG:-shop-test:local}\n');
  assert.deepEqual(P.scan(root).infrastructure['docker-compose.yml'], ['shop-test:local']);
});

test('brief-new brings an older brief up to the current rules and leaves the question alone', (t) => {
  const root = locked(t);
  assert.equal(cli(root, 'brief-new', 'migration').returncode, 1, 'nothing to bring up to date');
  put(root, P.DRAFT, platformDoc().replace('only in src/db | one', 'only in src/data | one'));
  git(['checkout', '-q', '-b', 'platform/r2'], root);
  commitAll(root, 'brief');
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 0);
  assert.equal(cli(root, 'brief-check', 'migration').returncode, 2);
  const r = cli(root, 'brief-new', 'migration');
  assert.equal(r.returncode, 0, r.stderr);
  const text = read(root, BRIEF);
  assert.ok(text.includes('only in src/data') && text.includes('Which option changes the schema') && text.includes(stamp(root)));
  assert.equal(cli(root, 'brief-lock', 'migration').returncode, 1, 'a locked brief still needs the reason');
  assert.equal(cli(root, 'brief-lock', 'migration', '--amend', 'rules moved to r2').returncode, 0, cli(root, 'brief-check', 'migration').stderr);
});

// ---------------------------------------------------------------- tables that live only in SQL migrations

/** A project whose tables live only in SQL migrations, as drizzle-kit writes them. */
function drizzle(t) {
  const root = at(tmpPath(t), 'shop');
  put(root, 'package.json', JSON.stringify({ name: 'shop', dependencies: { 'drizzle-orm': '0.45.4', pg: '8.23.1' } }, null, 2));
  put(root, 'drizzle.config.ts', 'export default { dialect: "postgresql", out: "./db/migrations" };\n');
  put(root, '.github/workflows/ci.yml', 'jobs:\n  t:\n    services:\n      db:\n        image: postgres:16\n');
  put(root, 'docs/DECISIONS/ADR-001-x.md', '# x\n');
  put(root, 'docs/DECISIONS/README.md', '# index\n');
  put(root, 'db/migrations/0000_a.sql', 'CREATE TABLE "users" (\n\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,\n\t"email" text NOT NULL,\n\t"role" "user_role",\n\t"seq" bigint GENERATED ALWAYS AS IDENTITY,\n\t"fee" numeric(10, 2) DEFAULT 0,\n\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,\n\tCONSTRAINT "users_email_unique" UNIQUE("email"),\n\tCONSTRAINT "ok" CHECK ("role" in (\'a\', \'b\'))\n);\n--> statement-breakpoint\nCREATE TABLE "gone" ("id" int);\nCREATE FUNCTION f() RETURNS trigger AS $$ BEGIN CREATE TABLE "fake" ("id" int); END; $$ LANGUAGE plpgsql;\n');
  put(root, 'db/migrations/0001_b.sql', 'ALTER TABLE "users" ADD COLUMN "phone" text, ALTER COLUMN "role" SET NOT NULL;\nALTER TABLE ONLY "public"."users" RENAME COLUMN "fee" TO "price";\nDROP TABLE "gone";\n-- CREATE TABLE "commented" ("id" int);\n');
  put(root, 'db/migrations/0002_c.down.sql', 'DROP TABLE "users";\n');
  git(['init', '-q', '-b', 'main'], root);
  commitAll(root, 'init');
  return root;
}

test('scan: tables from SQL migrations, the database from drizzle.config, CI images, decisions in capitals', (t) => {
  const root = drizzle(t);
  const [users, ...rest] = P.tablesOf(root, P.projectFiles(root));
  assert.deepEqual([users.name, rest.length], ['users', 0]);
  assert.deepEqual(users.columns.map((c) => `${c.name}${c.nullable ? '?' : ''}${c.unique ? '!' : ''}`), ['id!', 'email!', 'role', 'seq', 'price?', 'created_at', 'phone?']);
  const s = P.scan(root);
  assert.deepEqual(Object.keys(s.models), ['users']);
  assert.deepEqual(s.decisions, ['docs/DECISIONS/ADR-001-x.md']);
  assert.ok(s.inventory.some((i) => i.area === 'database' && i.choice === 'postgresql' && i.evidence === '[verified: drizzle.config.ts:1]'));
  assert.ok(s.inventory.some((i) => i.area === 'CI service' && i.choice === 'postgres' && i.version === '16'));
  const det = JSON.parse(runScript('bootstrap.js', ['--repo', root, '--detect-only', '--json']).stdout);
  assert.equal((det.detected ?? det.detection ?? det).decisions_dir, 'docs/DECISIONS');
});

test('profile prints SQL that only counts, in a read-only transaction; a project without tables is told so', (t) => {
  const root = drizzle(t);
  const r = cli(root, 'profile');
  assert.equal(r.returncode, 0, r.stderr);
  const statements = r.stdout.replace(/^--.*$/gm, '').split(';').map((x) => x.trim()).filter(Boolean);
  assert.equal(statements[0], 'BEGIN TRANSACTION READ ONLY');
  assert.equal(statements.at(-1), 'ROLLBACK');
  const users = statements.find((x) => x.includes("'users'"));
  for (const part of ['"phone: empty"', '"phone: repeated"', '"email: repeated"', '"new in 30 days"']) assert.ok(users.includes(part), part);
  assert.doesNotMatch(r.stdout, /\b(?:insert|update|delete|drop|alter|create|grant)\s/i);
  for (const line of users.split('\n').slice(1, -1)) assert.match(line.trim(), /^count\(/, 'no column is selected for its value');
  assert.doesNotMatch(r.stdout, /NOT COVERED/);
  put(root, 'package.json', JSON.stringify({ name: 'shop', dependencies: { 'drizzle-orm': '0.45.4', pg: '8.23.1', '@clickhouse/client': '1.0.0' } }, null, 2));
  assert.match(cli(root, 'profile').stdout, /NOT COVERED: this project also uses @clickhouse\/client/);
  const prisma = cli(project(t), 'profile');
  assert.match(prisma.stdout, /FROM "Order"/);
  const none = at(tmpPath(t), 'empty');
  put(none, 'a.txt', 'x');
  git(['init', '-q', '-b', 'main'], none);
  assert.equal(cli(none, 'profile').returncode, 1);
});

test('validate lists what the code already breaks; bad news needs no outside source; a proposed order is not approved', (t) => {
  const root = project(t);
  put(root, 'src/old.ts', "import { PrismaClient } from '@prisma/client';\n");
  put(root, P.DRAFT, platformDoc());
  const v = cli(root, 'validate');
  assert.equal(v.returncode, 0);
  assert.match(v.stdout, /already broken: P1: src\/old\.ts:1/);
  const own = (row) => P.platformDocProblems(root, platformDoc().replace(/\| N2 \| strained.*\n/, `${row}\n`).split('\n')).map((x) => x.rule);
  assert.deepEqual(own('| N2 | does-not-fit | no backup exists | [verified: src/db/client.ts:1-2] |'), []);
  assert.deepEqual(own('| N2 | does-not-fit | no backup exists | [verified: src/none.ts:1] |'), ['citation-missing-file']);
  assert.deepEqual(own('| N2 | fits | it does | [verified: src/db/client.ts:1-2] |'), ['platform-fit-source', 'platform-fit-source']);
  put(root, P.DRAFT, platformDoc().replace('- Commit: abc1234', '- Commit: abc1234\n- Priorities: proposed'));
  const r = cli(root, 'approve', '--by', 'Ana Ruiz', '--accept-debt');
  assert.ok(r.returncode === 1 && /still a proposal/.test(r.stderr));
});

test('a proposed need is valid in a draft, is never approved, and is not evidence for anything else', (t) => {
  const root = project(t);
  const proposed = platformDoc().replace('| N3 | Peak load | unknown | 3 | [unknown] |', '| N3 | Peak load | 50 requests per second | 3 | [proposed: comparable shops, https://example.com/load] |');
  assert.deepEqual(P.platformDocProblems(root, proposed.split('\n')), []);
  put(root, P.DRAFT, proposed);
  const r = cli(root, 'approve', '--by', 'Ana Ruiz');
  assert.ok(r.returncode === 1 && /N3: the value is still an agent's proposal/.test(r.stderr), r.stderr);
  put(root, P.DRAFT, proposed.replace('[proposed: comparable shops, https://example.com/load]', '[human: Ana Ruiz 2026-12-15]'));
  assert.equal(cli(root, 'approve', '--by', 'Ana Ruiz').returncode, 0);
  const bad = (from, to) => P.platformDocProblems(root, platformDoc().replace(from, to).split('\n')).map((x) => x.rule);
  assert.deepEqual(bad('[human: Ana Ruiz 2026-12-15]', '[proposed: ]'), ['platform-evidence']);
  assert.deepEqual(bad(/\[verified: prisma.*\` \|/, '[proposed: I think so] |'), ['platform-evidence']);
});

// ---------------------------------------------------------------- the reasoning behind the draft

test('reasoning: approval needs it, complete and matching the draft', (t) => {
  const root = project(t);
  put(root, P.DRAFT, platformDoc());
  assert.equal(cli(root, 'reasoning').returncode, 0, cli(root, 'reasoning').stderr);
  fs.rmSync(at(root, P.REASONING));
  const none = cli(root, 'approve', '--by', 'Ana Ruiz');
  assert.ok(none.returncode === 1 && /REASONING\.md does not exist/.test(none.stderr));
  put(root, P.REASONING, reasoningFor(platformDoc()).replace('- Serves: N1, N2, N3', '- Serves: N1'));
  const gap = cli(root, 'approve', '--by', 'Ana Ruiz');
  assert.ok(gap.returncode === 2 && /N2 is strained in the platform file, but no decision serves it/.test(gap.stderr), gap.stderr);
  assert.ok(!fs.existsSync(at(root, P.PLATFORM)));
});

test('reasoning: each way of being shallow is named', (t) => {
  const root = project(t);
  const draft = platformDoc();
  const good = reasoningFor(draft);
  const msgs = (text) => P.reasoningProblems(root, text.split('\n'), draft.split('\n')).map((x) => x.message).join('\n');
  assert.equal(msgs(good), '');
  const cases = [
    ['stops at the first effect', /- Then: .*\n .*\n/, '- Then: one database -> simple\n', /Then stops at the first effect/],
    ['one option', 'keep one database as it is; split orders into a service', 'keep one database as it is', /two or more/],
    ['does not weigh keeping it', 'keep one database as it is; split orders into a service\n- Chosen: keep one database as it is', 'use A; use B\n- Chosen: use A', /keeping things as they are/],
    ['chose something not listed', '- Chosen: keep one database as it is', '- Chosen: use a queue', /word for word/],
    ['no downside', '- Gets worse: reports and sales share one machine', '- Gets worse: nothing', /every choice costs something/],
    ['no way back', /- To undo it: .*\n/, '', /'- To undo it:' is missing/],
    ['only a prediction as evidence', /- Evidence: .*/, '- Evidence: [inferred]', /Evidence needs something seen/],
    ['a line that does not exist', /- Evidence: .*/, '- Evidence: [verified: src/none.ts:1]', /none\.ts/],
    ['a missing trait', /\| Secrets .*\n/, '', /no row for 'Secrets'/],
    ['no wrong type', /- Not: .*\n/, '', /nearest wrong type/],
    ['no diagram', /```mermaid[\s\S]*?```/, 'an app and a database', /draw it in a mermaid block/],
    ['a diagram without connections', 'App --> Database', 'App', /draw it in a mermaid block/],
    ['an area left out', /\| Screens \| .*\n/, '', /no row for 'Screens'/],
    ['a yes without proof', 'was chosen | yes | D1 |', 'was chosen | yes | obviously |', /a yes needs proof/],
    ['an answer put in the owner\'s mouth', 'yes | code |', 'yes | owner |', /\[human: Name/],
    ['an unknown decision', 'nothing yet | D1 |', 'nothing yet | D9 |', /D9 is neither/],
    ['sure of everything', /- Peak load .*/, '', /least sure of/],
  ];
  for (const [name, from, to, want] of cases) assert.match(msgs(good.replace(from, () => to)), want, name);
  const tpl = fs.readFileSync(path.join(SCRIPTS, '..', 'templates', 'reasoning.md'), 'utf8');
  assert.doesNotMatch(msgs(tpl), /no row for|missing section|'- [A-Z].*' is missing/, 'the template has every part the check asks for');
});

test('found on a marketplace and a wallet: bracketed paths, n/a, a disguised status quo, unknown packages, needs read from code', (t) => {
  const root = project(t);
  put(root, 'src/app/[id]/route.ts', "import { x } from '@medusajs/framework/utils';\nexport const y = x;\n");
  put(root, 'package.json', JSON.stringify({ name: 'shop', dependencies: { '@prisma/client': '^6.1.0', next: '15.0.0', '@medusajs/framework': '2.0.0' } }, null, 2));
  const draft = platformDoc().replace('[human: Ana Ruiz 2026-12-15]', '[verified: src/app/[id]/route.ts:1-2]');
  assert.deepEqual(P.platformDocProblems(root, draft.split('\n')), []);
  assert.deepEqual(P.platformDocProblems(root, draft.replace('[id]/route.ts:1-2', '[id]/none.ts:1-2').split('\n')).map((x) => x.rule), ['citation-missing-file']);
  const good = reasoningFor(draft);
  const n = (text) => P.reasoningProblems(root, text.split('\n'), draft.split('\n')).map((x) => x.message);
  assert.deepEqual(n(good.replace('does no harm | unknown |', 'does no harm | n/a |')), []);
  assert.match(n(good.replaceAll('keep one database as it is', 'keep the servers and check a proof'))[0], /keeping things as they are/);
  assert.match(cli(root, 'scan').stdout, /not recognised: @medusajs\/framework \(1 files\)/);
  put(root, P.DRAFT, draft);
  assert.match(cli(root, 'validate').stdout, /for the owner to confirm: N1 rest only on files/);
});

test('the owner sees one table of short answers, in everyday words', (t) => {
  const root = project(t);
  put(root, P.DRAFT, platformDoc());
  const r = cli(root, 'reasoning');
  assert.ok(r.returncode === 0 && /\| \*\*What is bad\?\*\* \| One short answer \|/.test(r.stdout), r.stderr);
  const good = reasoningFor(platformDoc());
  const msgs = (answer) => P.reasoningProblems(root, good.replace('| What is bad? | One short answer |', answer).split('\n'), platformDoc().split('\n')).map((x) => x.message).join('\n');
  assert.match(msgs(`| What is bad? | ${'word '.repeat(19)}|`), /has 19 words; 18 at most/);
  assert.match(msgs('| What is bad? | D1 is not done |'), /everyday words only/);
  assert.match(msgs(''), /no row for 'What is bad\?'/);
});

test('the whole system is judged, against a stage, with outside proof and an objector', (t) => {
  const root = project(t);
  const draft = platformDoc();
  const good = reasoningFor(draft);
  const msgs = (from, to) => { const x = good.replace(from, () => to); assert.notEqual(x, good, String(from)); return P.reasoningProblems(root, x.split('\n'), draft.split('\n')).map((y) => y.message).join('\n'); };
  assert.match(msgs(/\| Language and runtime .*\n/, ''), /no row for 'Language and runtime'/);
  assert.match(msgs('| Cache | simple | little | good for now |', '| Cache | none | fast pages | missing |'), /Cache is missing: name the decision/);
  assert.match(msgs('| Testing | simple | little | good for now | what is there, at this size | [verified: package.json:1] |', '| Testing | simple | little | right | it is modern | [inferred] |'), /'right' needs something seen/);
  assert.match(msgs('prototype -> live', 'good'), /Stage reads/);
  assert.match(msgs('- Chosen: keep one database as it is', '- Chosen: split orders into a service'), /proof from outside your own opinion/);
  assert.match(msgs(/\| One machine can fail .*\n/, ''), /at least three objections/);
  assert.match(msgs('| another agent | true at ten times the size | kept |', '| me | fine | kept |'), /Raised by/);
});

test('a Java or .NET project is read like any other: packages, languages, schema files, imports', (t) => {
  const root = at(tmpPath(t), 'iot');
  put(root, 'pom.xml', '<project>\n<dependencies>\n<dependency>\n<groupId>org.postgresql</groupId>\n<artifactId>postgresql</artifactId>\n<version>42.7.1</version>\n</dependency>\n<dependency>\n<groupId>org.apache.kafka</groupId>\n<artifactId>kafka-clients</artifactId>\n<version>${kafka.version}</version>\n</dependency>\n</dependencies>\n</project>\n');
  put(root, 'svc/build.gradle.kts', 'dependencies {\n  implementation("io.grpc:grpc-core:1.60.0")\n}\n');
  put(root, 'win/App.csproj', '<Project><ItemGroup><PackageReference Include="Npgsql" Version="8.0.1" /></ItemGroup></Project>\n');
  put(root, 'src/A.java', 'package a;\nimport org.apache.kafka.clients.Producer;\nclass A {}\n');
  put(root, 'dao/sql/schema.sql', 'CREATE TABLE device (id uuid PRIMARY KEY, name varchar(20));\n');
  put(root, 'dao/test/sql/drop.sql', 'CREATE TABLE only_in_tests (id int);\n');
  git(['init', '-q', '-b', 'main'], root);
  commitAll(root, 'init');
  const s = P.scan(root);
  const has = (area, choice) => s.inventory.some((i) => i.area === area && i.choice === choice);
  assert.ok(has('database driver', 'org.postgresql:postgresql') && has('database', 'postgresql') && has('queue', 'org.apache.kafka:kafka-clients') && has('database driver', 'npgsql'), JSON.stringify(s.inventory));
  assert.equal(s.dependencies['svc/build.gradle.kts']['io.grpc:grpc-core'], '1.60.0');
  assert.deepEqual(Object.keys(s.models), ['device']);
  assert.match(cli(root, 'scan').stdout, /languages, by files: .*Java 1/);
  const rule = platformDoc().replace(/```json[\s\S]*?```/, '```json\n[{"rule": "P1", "kind": "forbid-import", "packages": ["org.apache.kafka"]}, {"rule": "P1", "kind": "forbid-dependency", "packages": ["org.apache.kafka:kafka-clients"]}]\n```');
  put(root, P.DRAFT, rule);
  put(root, 'package.json', '{}');
  const broken = P.hits(root, JSON.parse(/```json([\s\S]*?)```/.exec(rule)[1])).map((h) => h.file).sort();
  assert.deepEqual(broken, ['pom.xml', 'src/A.java'], 'a rule blocks in Java as it does in JavaScript');
  assert.deepEqual(P.importsOf('src/A.java', read(root, 'src/A.java')), [{ name: 'org.apache.kafka.clients.Producer', line: 2 }]);
});

test('a design that only its author questioned is not approved', (t) => {
  const root = project(t);
  put(root, P.DRAFT, platformDoc());
  put(root, P.REASONING, reasoningFor(platformDoc()).replaceAll('| another agent |', '| same agent |'));
  assert.equal(cli(root, 'reasoning').returncode, 0, 'the draft itself is complete');
  const r = cli(root, 'approve', '--by', 'Ana Ruiz');
  assert.ok(r.returncode === 1 && /only the author has questioned this design/.test(r.stderr), r.stderr);
});
