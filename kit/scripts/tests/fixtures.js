// Fixture project generators used by bootstrap and CI tests (and by planted-faults/make_fixtures.js).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { jsonDumps } from '../kitlib.js';
import { recordSpecApproval, storePath, lanesDir } from '../lane.js';

// Hermetic git: the developer's global config (commit signing, hooks) must not affect test repositories.
process.env.GIT_CONFIG_COUNT = '1';
process.env.GIT_CONFIG_KEY_0 = 'commit.gpgsign';
process.env.GIT_CONFIG_VALUE_0 = 'false';

export const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

export function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: GIT_ENV });
}

export function commitAll(root, msg) {
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', msg], root);
  return git(['rev-parse', 'HEAD'], root).trim();
}

/**
 * Stand-in for the owner's merge of a spec/<slug> PR with kit lane merge: record the approval lane.js reads (hardening
 * plan D1), for a fixture whose spec was committed on its base directly. `commit` (default HEAD) must be on the base.
 */
export function approveSpec(root, slug, { by = 'Jonathan Robles', commit = null, pr = null } = {}) {
  const c = commit ?? git(['rev-parse', 'HEAD'], root).trim();
  return recordSpecApproval(root, slug, { by, at: new Date().toISOString().slice(0, 19), merged_at: null, pr, head: null, commit: c });
}

/**
 * Stand-in for a gate PASS (lane.js gate, hardening plan Step 3) on the lane's HEAD, for a test about something after
 * the gate: the verdict the store would hold. A test about the gate itself runs lane.js gate.
 */
export function gatePass(root, slug) {
  const wt = path.join(lanesDir(root), slug);
  const commit = git(['rev-parse', 'HEAD'], wt).trim();
  const p = storePath(root, slug);
  const rec = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { version: 1, slug };
  rec.gate = { verdict: 'PASS', commit, at: new Date().toISOString().slice(0, 19), failed: [], checks: [], report: null, fixture: true };
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(rec, null, 2) + '\n');
  return commit;
}

/**
 * The reviewer's PASS for the lane's HEAD, committed on its own, as /zi-review leaves it (#146): `lane.js merge`
 * needs a review covering the PR head. Returns the new HEAD (the review commit).
 */
export function reviewPass(root, slug) {
  const wt = path.join(lanesDir(root), slug);
  const reviewed = git(['rev-parse', 'HEAD'], wt).trim();
  const rel = path.join('docs', 'specs', `${slug}.review.md`);
  fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
  fs.writeFileSync(path.join(wt, rel), `# Review: ${slug}\n\n- Head: ${reviewed}\n\n## Verdict\n\nPASS\n`);
  git(['add', rel], wt);
  git(['-c', 'user.name=kit-test', '-c', 'user.email=kit-test@example.com', 'commit', '-q', '-m', `review: ${slug}`], wt);
  return git(['rev-parse', 'HEAD'], wt).trim();
}

const write = (p, text) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

/**
 * The node-api project's dependency files (kit/scripts/tests/data/node-api): its package.json, the package-lock.json
 * npm generated from it (`npm install --package-lock-only`), so `npm ci` installs exactly the versions the project
 * declares (the eval installs them before a session: kit/eval/runners/claude.js installDeps), and the ESLint config
 * its `eslint` lint command needs (ESLint 9 exits 2 without one). The three are copied as they are.
 */
export const NODE_API_DEPS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'node-api');
export const NODE_API_DEP_FILES = ['package.json', 'package-lock.json', 'eslint.config.js'];

export function nodeApi(root) {
  fs.mkdirSync(root, { recursive: true });
  for (const f of NODE_API_DEP_FILES) fs.copyFileSync(path.join(NODE_API_DEPS, f), path.join(root, f));
  write(path.join(root, 'tsconfig.json'), jsonDumps({ compilerOptions: { strict: true, module: 'esnext', target: 'es2022', moduleResolution: 'bundler', noEmit: true }, include: ['src'] }));
  write(path.join(root, 'src', 'domain', 'payment.ts'),
    'export class PaymentService {\n  constructor(private readonly db: { charge(id: string): Promise<number>; refund(id: string): Promise<number> }) {}\n' +
    '  async charge(userId: string) {\n    return this.db.charge(userId);\n  }\n  async refund(id: string) {\n    return this.db.refund(id);\n  }\n}\n');
  write(path.join(root, 'src', 'api', 'routes.ts'),
    "import { PaymentService } from '../domain/payment';\nexport function routes(s: PaymentService) {\n  return { charge: (u: string) => s.charge(u) };\n}\n");
  write(path.join(root, 'tests', 'payment.test.ts'),
    "import { describe, it, expect } from 'vitest';\nimport { PaymentService } from '../src/domain/payment';\n" +
    "describe('PaymentService', () => {\n  it('charges', async () => {\n    const s = new PaymentService({ charge: async () => 5, refund: async () => 1 });\n    expect(await s.charge('u')).toBe(5);\n  });\n" +
    "  it('refunds', async () => {\n    const s = new PaymentService({ charge: async () => 5, refund: async () => 1 });\n    expect(await s.refund('x')).toBe(1);\n  });\n});\n");
  fs.mkdirSync(path.join(root, '.github'), { recursive: true });
  write(path.join(root, 'README.md'), '# node-api\n');
  write(path.join(root, '.env'), 'STRIPE_KEY=sk_live_notreal\n');
  write(path.join(root, '.gitignore'), 'node_modules\n.env\ncoverage/\n*.tsbuildinfo\n');
  git(['init', '-q', '-b', 'main'], root);
  commitAll(root, 'init');
  return root;
}

/** A Python target project (the kit must still detect and support Python projects). */
export function pythonService(root) {
  fs.mkdirSync(root, { recursive: true });
  write(path.join(root, 'pyproject.toml'),
    '[project]\nname = "python-service"\nversion = "0.1.0"\ndependencies = ["fastapi>=0.110", "pydantic>=2"]\n\n' +
    '[project.optional-dependencies]\ndev = ["pytest>=8", "ruff>=0.5", "mypy>=1.10"]\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n\n[tool.ruff]\nline-length = 100\n');
  write(path.join(root, 'app', '__init__.py'), '');
  write(path.join(root, 'app', 'billing.py'), 'def total(items: list[int]) -> int:\n    return sum(items)\n\n\ndef refund(amount: int) -> int:\n    return -amount\n');
  write(path.join(root, 'tests', 'test_billing.py'), 'from app.billing import total, refund\n\n\ndef test_total():\n    assert total([1, 2]) == 3\n\n\ndef test_refund():\n    assert refund(5) == -5\n');
  write(path.join(root, 'README.md'), '# python-service\n');
  write(path.join(root, '.gitlab-ci.yml'), 'stages: [test]\n');
  git(['init', '-q', '-b', 'main'], root);
  commitAll(root, 'init');
  return root;
}

/** A complete docs/platform/REASONING.md for any platform draft: one decision that serves all its needs. */
export function reasoningFor(draft, { evidence = '[verified: package.json:1]' } = {}) {
  const needs = [...draft.matchAll(/^\| (N\d+) \|/gm)].map((m) => m[1]);
  const traits = ['Money', 'Sides', 'Source of truth', 'Undo', 'Secrets', 'Trust', 'Shape of load', 'Being offline or late'];
  const areas = ['Users and permissions', 'Screens', 'API', 'Data and migrations', 'Background work', 'Outside services', 'Money', 'Security and privacy', 'Failure and recovery', 'Growth'];
  const checks = ['The type follows from the traits, not from the name', 'Keeping things as they are was weighed for every decision', 'The simplest option that meets the needs was chosen', 'Every lasting fact has one source of truth', 'Every action that cannot be undone is checked before it happens', 'Doing the same thing twice does no harm', "One user cannot reach another's data", 'A database change can run while people use the system', 'When an outside service fails, the user is told the truth', 'The data can be restored, and somebody has tried it'];
  const row = (...c) => `| ${c.join(' | ')} |`;
  return `# Why: shop

- Project: shop
- Date: 2026-12-15
- Commit: abc1234
- Product type: ticket shop
- Stage: prototype -> live

## Short answers

| Question | Answer |
|---|---|
${['What is this project?', 'Is it built well?', 'Is it ready for real customers?', 'What is good?', 'What is bad?', 'Is that serious?', 'What is the proof?', 'What is the fix?', 'What else needs fixing?', 'What must agents follow?', 'What do we not know?', 'What do you need to do?'].map((q) => row(q, 'One short answer')).join('\n')}

## What kind of product this is

| Trait | Here | Evidence | What it decides |
|---|---|---|---|
${traits.map((t) => row(t, 'seen', evidence, 'one database')).join('\n')}

- Not: marketplace — there is one seller

## The system today

\`\`\`mermaid
flowchart TD
  App --> Database
\`\`\`

## The system recommended

- Same as today: it meets the known needs

## Parts of the system

| Part | Today | What this product needs | Verdict | Best fit, and why | Evidence |
|---|---|---|---|---|---|
${['What only this product has', 'Screens and apps', 'Language and runtime', 'Structure of the code', 'API and contracts', 'Sign-in and permissions', 'Main database', 'Specialised storage', 'Cache', 'Background work and messages', 'Files and media', 'Outside services', 'Security and compliance', 'Hosting and releases', 'Monitoring and support', 'Testing', 'Backup and recovery', 'Cost and team'].map((x) => row(x, 'simple', 'little', 'good for now', 'what is there, at this size', evidence)).join('\n')}

## Decisions

### D1. Where do orders live?

- In plain words: Orders stay in one place, so none is half saved.
- Serves: ${[...new Set(needs)].join(', ')}
- Options: keep one database as it is; split orders into a service
- Chosen: keep one database as it is
- Why: the first need is consistency
- Then: one database -> one transaction per order -> a slow report can hold up a sale,
  so reports need a limit
- Gets worse: reports and sales share one machine
- At 10 times the size: reports slow down first
- To undo it: copy the tables out; a week of work
- Would change my mind: more than 2,000 orders a second
- Evidence: ${evidence}

## Challenge

| Objection | Raised by | Answer | Result |
|---|---|---|---|
${['Reports will block sales', 'Nobody restored a backup', 'One machine can fail'].map((o) => row(o, 'another agent', 'true at ten times the size', 'kept')).join('\n')}

## Interactions

| Area | How it works here | What breaks first | Decided in |
|---|---|---|---|
${areas.map((a) => row(a, 'simple', 'nothing yet', 'D1')).join('\n')}

## Questions answered

| Question | Answer | Answered by | Evidence |
|---|---|---|---|
| Is there one seller? | yes | code | ${evidence} |

## Checklist

| Check | Result | Proof |
|---|---|---|
${checks.map((c, i) => row(c, i < 3 ? 'yes' : 'unknown', i < 3 ? 'D1' : 'not looked at')).join('\n')}

## Least sure of

- Peak load — a week of request logs
`;
}
