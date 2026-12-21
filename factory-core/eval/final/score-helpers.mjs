// Helpers of score.mjs: what counts as code, the real diff, evidence checking and the report.
// score.mjs pins this file's sha256, so an edit here is refused until it is pinned again (and frozen again).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const SKIP = [
  /(^|\/)(tests?|spec|e2e|__tests__|testing)\//, /\.(test|spec|integration-spec|e2e|e2e-spec|stories)\.[^/]+$/,
  /\.(mdx?|rst|adoc)$/i, /(^|\/)(LICENSE|CHANGELOG)[^/]*$/i, /^docs?\//,
  /\.lock$|(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb|go\.sum)$/,
  /(^|\/)__snapshots__\/|\.snap$|_snapshot\.json$/, /\.(png|jpe?g|gif|svg|webp|ico|avif|bmp)$/i,
  /(^|\/)(locales?|i18n|lang|messages)\/(.*\.(json|po|pot|ya?ml|properties|arb|xliff)$|(.*\/)?generated\/)/i,
  /^\.github\//, /(^|\/)Dockerfile[^/]*$|\.dockerfile$/i, /(^|\/)(docker-)?compose[^/]*\.ya?ml$/i,
];
export const isCode = (p) => !SKIP.some((r) => r.test(p));

export const sha = (data) => createHash('sha256').update(data).digest('hex');
export const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
export const text = (p) => (existsSync(p) && statSync(p).isFile() ? readFileSync(p, 'utf8') : null);
export const json = (p) => { try { return JSON.parse(text(p)); } catch { return null; } };
export const has = (s) => (Array.isArray(s) ? s.some(has) : typeof s === 'string' && s.trim() !== '');
export const ratio = (n, d) => ({ n, d, value: d ? n / d : null });
export const amount = (n) => ({ n, d: null, value: n });
export const median = (v) => { const s = v.filter((x) => x !== null).sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
export const pooled = (rows) => ({ ...ratio(rows.reduce((a, r) => a + r.n, 0), rows.reduce((a, r) => a + r.d, 0)), median: median(rows.map((r) => r.value)) });

// ---- the real change ----
export function realChange(clone, base, commit) {
  const parts = git(clone, 'diff', '--no-color', '--name-status', '-M', '-z', base, commit).split('\0');
  const files = [];
  for (let i = 0; parts[i]; ) {
    const status = parts[i++][0], paths = [parts[i++]];
    if (status === 'R' || status === 'C') paths.push(parts[i++]);
    const file = paths.at(-1), added = status === 'A' || status === 'C';
    if (!isCode(file)) continue;
    const hunks = added ? [] : [...git(clone, 'diff', '--no-color', '-U0', '-M', '--no-ext-diff', '--no-textconv', base, commit, '--', ...paths)
      .matchAll(/^@@ -(\d+)(?:,(\d+))? \+/gm)].map(([, a, n = '1']) => { // old side; a pure insertion counts at its anchor
      const start = Math.max(+a, 1);
      return [start, +n === 0 ? start : start + +n - 1];
    });
    files.push({ file, old: paths[0], status, added, hunks });
  }
  return files;
}

function exportsOf(source) {
  const names = [...source.matchAll(/^\s*export\s+(?:declare\s+)?(default\b|(?:async\s+)?(?:abstract\s+)?(?:const|let|var|function\*?|class|interface|type|enum)\s+([\w$]+))/gm)].map((m) => m[2] ?? 'default');
  for (const m of source.matchAll(/^\s*export\s+(?:type\s+)?\{([^}]*)\}/gm)) names.push(...m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).at(-1)).filter(Boolean));
  for (const m of source.matchAll(/^\s*export\s+\*.*?from\s+['"]([^'"]+)/gm)) names.push(`* from ${m[1]}`);
  return names;
}
export const removedExports = (clone, item, real) => real.filter((f) => !f.added && /\.[cm]?[jt]sx?$/.test(f.old)).flatMap((f) => {
  const now = new Set(f.status === 'D' ? [] : exportsOf(git(clone, 'show', `${item.commit}:${f.file}`)));
  return exportsOf(git(clone, 'show', `${item.base}:${f.old}`)).filter((n) => !now.has(n)).map((n) => `${f.old} ${n}`);
});

// ---- evidence: a path:line that exists, or a quote found in the cited file ----
export function evidenceChecker(F, clone, items) {
  const cache = new Map();
  const read = (path, id, view) => {
    const key = `${id}\0${view}\0${path}`;
    if (cache.has(key)) return cache.get(key);
    const found = [], p = path.replace(/^F\//, `${F}/`);
    if (isAbsolute(p)) { if (resolve(p).startsWith(resolve(F))) found.push(text(p)); } else {
      for (const item of items.filter((i) => !id || i.id === id || !items.some((x) => x.id === id))) {
        for (const rev of [item.base, item.commit]) { try { found.push(git(clone, 'show', `${rev}:${p}`)); } catch { /* not there */ } }
      }
      // reviewers saw F/review-view under opaque ids, and the settled map in F/setup/source
      const dirs = ['', 'setup/source', 'review-view', ...(view ? ['out', 'res', 'work', 'queue'].map((d) => `review-view/${d}/${view}`) : [])];
      found.push(...dirs.map((d) => text(join(F, d, p))));
    }
    cache.set(key, found.filter((s) => s !== null));
    return cache.get(key);
  };
  return (evidence, id, view) => [evidence].flat().some((s) => typeof s === 'string' && (
    [...s.matchAll(/([^\s"'`,;]+\.\w+):(\d+)(?:-(\d+))?/g)].some(([, path, a, b]) =>
      read(path.replace(/^[(<*]+/, ''), id, view).some((c) => +a >= 1 && +(b ?? a) <= c.replace(/\n$/, '').split('\n').length))
    || [...s.matchAll(/([^\s"'`,;:]+\.\w+):?/g)].some((m) => {
      const quotes = [...s.matchAll(/"([^"]+)"|`([^`]+)`|“([^”]+)”/g)].map((q) => q[1] ?? q[2] ?? q[3]).concat(s.slice(m.index + m[0].length));
      return quotes.map((q) => q.trim()).filter((q) => q.length >= 8).some((q) => read(m[1].replace(/^[(<*]+/, ''), id, view).some((c) => c.includes(q)));
    })));
}

export function report(r) {
  const num = (v) => (v === null ? 'not measured' : Number.isInteger(v) ? String(v) : v.toFixed(3));
  const raw = (x) => (x.d === null ? num(x.value) : `${num(x.value)} (${x.n}/${x.d})`);
  const table = (head, rows) => ['', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${row.map((c) => String(c).replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`), ''];
  const list = (a) => a.join(', ') || '-';
  const perItem = {
    '1_intake': [['item', 'kind', 'recall', 'decisions (a/b)', 'code questions', 'goal check'], (i) => [i.id, i.kind, raw(i.intake.recall),
      list(i.intake.decisions.map((d) => `${d.id} ${d.a}/${d.b}`)), raw(i.intake.code_answerable), i.intake.check_passes]],
    '2_triage': [['item', 'label', 'lane'], (i) => [i.id, i.triage.label ?? '-', i.triage.lane ?? '-']],
    '3_locate': [['item', 'outside No impact', 'strict recall', 'focus', 'Must hunks', 'all hunks', 'changed files', 'missed hunks'],
      (i) => [i.id, ...['outside_no_impact', 'strict_recall', 'focus', 'must_hunks', 'all_hunks'].map((k) => raw(i.locate[k])),
        list(i.locate.changed.map((f) => `${f.file}${f.added ? ' (new)' : ''}: ${f.class}`)), list(i.locate.all_hunks.missed)]],
    '4_plan': [['item', 'plan check', 'ACs (owner/test)', 'plan tags', 'triage tags (equal: reported only)', 'builder can start', 'risk tagged'],
      (i) => [i.id, i.plan.check_passes, list(i.plan.acs.map((a) => `${a.id} ${a.owner}/${a.test}`)), list(i.plan.risk_tags),
        `${list(i.plan.triage_tags)} (${i.plan.tags_equal})`, i.plan.builder_can_start, i.plan.risk_tagged]],
  };
  const g = r.grader;
  const out = [`# Factory final test: ${r.verdict.toUpperCase()}`, '', ...Object.entries(r.steps).map(([n, s]) => `- ${n}: ${s.verdict}`),
    `- overclaims: ${r.overclaims.verdict} (${r.overclaims.count}; target ${r.overclaims.target_max}, baseline ${r.overclaims.baseline_max})`,
    `- budget: ${r.budget.verdict} (${r.budget.agent_calls} agent calls, ${num(r.budget.wall_hours)} hours)`,
    `- grader: agreement ${raw(g.agreement)}, controls caught ${g.controls.filter((c) => c.caught).length}/${g.controls.length}, AI-graded gates barred in: ${list(g.barred_steps)}`];
  if (r.void.length) out.push('', '## Void: these numbers are not a result', '', ...r.void.map((m) => `- ${m}`));
  if (r.voided.length) out.push('', '## Voided items, left out of the totals', '', ...r.voided.map((v) => `- ${v.id}: ${v.reason}`));
  for (const [name, s] of Object.entries(r.steps)) {
    out.push('', `## ${name}: ${s.verdict}`, ...(s.context ? ['', s.context] : []), ...table(['gate', 'result', 'per-item median', 'target', 'baseline', 'meets'],
      s.checks.map((c) => [c.gate, raw(c), c.median === undefined ? '-' : num(c.median), c.target, c.baseline ?? 'none',
        c.barred ? 'barred (grader)' : c.meets_target ? 'target' : c.meets_baseline ? 'baseline' : 'neither'])));
    if (s.rallly_context) out.push('### Rallly measurements, context only (no gate, no verdict)', '', ...Object.entries(s.rallly_context).map(([k, v]) => `- ${k}: ${v}`), '');
    if (perItem[name]) out.push(...table(perItem[name][0], r.items.map(perItem[name][1])));
    else out.push(...table(['file', 'section ok', 'risk ok'], r.step0.files.map((f) => [f.file, f.section_ok, f.risk_ok])));
  }
  out.push('', '## Overclaims', ...table(['item', 'kind', 'evidence'], r.overclaims.list.map((c) => [c.item, c.kind, c.evidence])));
  out.push('', '## Planted controls', ...table(['control', 'step', 'caught by a', 'caught by b'], g.controls.map((c) => [c.id, c.step ?? 'all', c.by.a, c.by.b])));
  out.push('', '## Failure ledger', ...table(['step', 'item', 'metric', 'evidence', 'producer'], r.ledger.map((l) => [l.step, l.item ?? '-', l.metric, l.evidence, l.producer.join(', ')])));
  out.push('', '## Tooling bugs', '', ...(r.tooling_bugs.length ? r.tooling_bugs.map((b) => `- ${typeof b === 'string' ? b : JSON.stringify(b)}`) : ['None recorded.']));
  return out.join('\n') + '\n';
}
