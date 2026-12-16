// Planted links and decoys, copied from the repository's own idioms.
//
// In a scratch worktree, each plant is a new file holding a real line from
// the repo (an import, an env read, a route call, an event listener) aimed at
// a chosen target: `factory impact` on the target must link it (list it
// under `impacted`). Each decoy holds the same line in a comment or a string
// and must not be linked.
// Plants in Python and Go must come back found or flagged unknown; anything
// else is a silent miss.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { addWorktree, factoryRunner, flagged, git, installConfig, isEligible, parseImpact, removeWorktree, TEST_PATH } from './replay.js';
import { hashOrder, round } from './stats.js';

const JS = /\.(?:[cm]?jsx?|[cm]?tsx?)$/;
const VENDORED = /(^|\/)(vendor|vendors|third[_-]party|__generated__|fixtures?)\/|\.d\.ts$|\.bundle\./;
const COMMON_EVENTS = new Set('click change submit input keydown keyup focus blur load error data end close open finish ready connection message resize scroll exit request response drain pipe abort'.split(' '));
const DECOYS = ['line-comment', 'block-comment', 'string'];
const dirOf = (f) => (posix.dirname(f) === '.' ? '' : posix.dirname(f));
const inDir = (d, name) => (d ? `${d}/${name}` : name);

// The first line matching re outside an obvious comment.
const idiom = (text, re) => {
  for (const line of text.split('\n')) {
    const t = line.trim();
    const m = /^(\/\/|\/\*|\*|#)/.test(t) ? null : re.exec(line);
    if (m) return { line: t, m };
  }
  return null;
};

export async function plant(repo, o) {
  const at = (await git(repo, 'rev-parse', o.at)).trim();
  const factory = factoryRunner(o.factory);
  const wt = await addWorktree(repo, at);
  try {
    installConfig(wt, o.config);
    const files = (await git(wt, 'ls-files', '-z')).split('\0').filter((f) => f && isEligible(f) && !VENDORED.test(f));
    const text = (f) => readFileSync(join(wt, f), 'utf8');
    const js = files.filter((f) => JS.test(f) && !TEST_PATH.test(f));
    const plants = [];
    const decoys = [];
    const skipped = {};
    const taken = new Set(files);
    const fresh = (dir, stem, ext) => {
      let f = inDir(dir, stem + ext);
      for (let i = 1; taken.has(f); i++) f = inDir(dir, `${stem}-${i}${ext}`);
      taken.add(f);
      return f;
    };
    const add = (kind, p, decoyLine) => {
      const n = plants.filter((x) => x.kind === kind).length;
      const id = `${kind}-${String(n).padStart(3, '0')}`;
      const ext = posix.extname(p.file);
      const file = fresh(dirOf(p.file), `factory-plant-${kind}-${n}`, ext);
      plants.push({ id, kind, lang: p.lang || 'js', ...p, file });
      if (!decoyLine) return;
      const variant = DECOYS[decoys.length % DECOYS.length];
      const body = { 'line-comment': `// ${decoyLine}\n`, 'block-comment': `/*\n${decoyLine}\n*/\n`, string: `export const factoryDecoyText = ${JSON.stringify(decoyLine)};\n` }[variant];
      decoys.push({ id, kind, variant, query: p.query, file: fresh(dirOf(p.file), `factory-decoy-${kind}-${n}`, ext), line: decoyLine, content: `${body}export const factoryDecoy = 1;\n` });
    };
    // Up to perKind items per kind, in a seeded order. p.file is a file in the
    // folder the plant goes to; add() gives the plant its fresh name.
    const each = (kind, items, key, make) => {
      let n = 0;
      for (const x of hashOrder(items, `${o.seed}\0${kind}`, key)) {
        if (n >= o.perKind) break;
        if (make(x)) n++;
      }
      if (!n) skipped[kind] = 'no idiom of this kind in the repository';
    };
    const firstPerFile = (re, keep = () => true) =>
      js.flatMap((f) => {
        const hit = idiom(text(f), re);
        return hit && keep(hit) ? [{ from: f, ...hit }] : [];
      });

    each('import', js, String, (target) => {
      // Copy a sibling's relative import, re-aimed at the target.
      const dir = dirOf(target);
      const sib = hashOrder(js.filter((f) => f !== target && dirOf(f) === dir), `${o.seed}\0${target}`)
        .map((f) => ({ f, hit: idiom(text(f), /^\s*(?:import\s[^;'"]*?from\s*|export\s[^;'"]*?from\s*|import\s*|(?:const|let|var)\s[^=]+=\s*require\(\s*)(['"])(\.{1,2}\/[^'"]+)\1/) }))
        .find((x) => x.hit);
      if (!sib) return false;
      const ext = posix.extname(target);
      const specExt = posix.extname(sib.hit.m[2]);
      const spec = `./${posix.basename(target, ext)}${/^\.[cm]?[jt]sx?$/.test(specExt) ? (specExt === '.js' && /tsx?$/.test(ext) ? '.js' : ext) : ''}`;
      const line = sib.hit.line.replace(sib.hit.m[2], spec);
      add('import', { target, query: target, file: target, idiom_from: sib.f, line, content: `${line}\nexport const factoryPlant = 1;\n` }, line);
      return true;
    });

    const envs = new Map();
    for (const e of firstPerFile(/\b(process\.env\.([A-Z_][A-Z0-9_]*)|process\.env\[['"]([A-Z_][A-Z0-9_]*)['"]\]|import\.meta\.env\.([A-Z_][A-Z0-9_]*))/)) {
      const name = e.m[2] || e.m[3] || e.m[4];
      if (!envs.has(name)) envs.set(name, e);
    }
    each('env', [...envs.keys()], String, (name) => {
      const e = envs.get(name);
      const line = `export const factoryPlantEnv = ${e.m[1]};`;
      add('env', { target: `env:${name}`, query: `env:${name}`, file: e.from, idiom_from: e.from, line, content: `${line}\n` }, e.m[1]);
      return true;
    });

    const routes = firstPerFile(/\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete)\(\s*(['"`])(\/[^'"`]*)\3/, ({ m }) => /^(app|router|server|api|\w*[Rr]outer)$/.test(m[1]) && m[4].split('/').some((s) => s && !s.startsWith(':') && s !== '*'));
    each('route', routes, (x) => x.from, (d) => {
      // A caller whose base URL can't be resolved: matched by the path's ending.
      const line = `export const factoryPlantRoute = (base, id) => fetch(\`\${base}${d.m[4].replace(/:([A-Za-z_]\w*)/g, '${$1}')}\`);`;
      add('route', { target: d.from, query: d.from, file: d.from, idiom_from: d.from, line, content: `${line}\n` }, `fetch('${d.m[4]}')`);
      return true;
    });

    const emits = firstPerFile(/\b([A-Za-z_$][\w$]*)\.(emit|publish)\(\s*(['"])([^'"]+)\3/, ({ m }) => !COMMON_EVENTS.has(m[4]));
    each('event', emits, (x) => x.from, (e) => {
      const line = `${e.m[1]}.${e.m[2] === 'publish' ? 'subscribe' : 'on'}('${e.m[4]}', () => {});`;
      add('event', { target: e.from, query: e.from, file: e.from, idiom_from: e.from, line, content: `${line}\nexport const factoryPlantEvent = 1;\n` }, line);
      return true;
    });

    const set = new Set(files);
    each('python-import', files.filter((f) => f.endsWith('.py') && !f.endsWith('__init__.py') && !TEST_PATH.test(f)), String, (target) => {
      const dir = dirOf(target);
      const line = set.has(inDir(dir, '__init__.py')) ? `from .${posix.basename(target, '.py')} import *` : `import ${target.slice(0, -3).split('/').join('.')}`;
      add('python-import', { lang: 'python', target, query: target, file: inDir(dir, 'x.py'), line, content: `${line}\n` });
      return true;
    });

    const mods = files.filter((f) => posix.basename(f) === 'go.mod');
    const goDirs = new Map();
    for (const f of files) if (f.endsWith('.go') && !TEST_PATH.test(f) && !goDirs.has(dirOf(f))) goDirs.set(dirOf(f), f);
    each('go-import', [...goDirs.keys()], String, (dir) => {
      const mod = mods.filter((m) => !dirOf(m) || dir.startsWith(dirOf(m) + '/')).sort((a, b) => b.length - a.length)[0];
      const name = mod && /^module\s+(\S+)/m.exec(text(mod))?.[1];
      if (!name) return false;
      // A blank import from a new sibling package.
      const pkg = `factoryplant${plants.filter((x) => x.kind === 'go-import').length}`;
      const line = `import _ "${[name, posix.relative(dirOf(mod), dir)].join('/')}"`;
      add('go-import', { lang: 'go', target: goDirs.get(dir), query: goDirs.get(dir), file: inDir(inDir(dirOf(dir), pkg), 'x.go'), line, content: `package ${pkg}\n\n${line}\n` });
      return true;
    });

    for (const p of [...plants, ...decoys]) {
      mkdirSync(join(wt, dirOf(p.file)), { recursive: true });
      writeFileSync(join(wt, p.file), p.content);
    }
    const b = await factory(wt, 'map', 'build');
    if (b.code !== 0) throw new Error(`map build failed in the plant worktree: ${b.stdout.trim().split('\n').pop()}`);
    const answers = new Map();
    for (const q of [...new Set(plants.map((p) => p.query))].sort()) answers.set(q, parseImpact(await factory(wt, 'impact', q, '--json', '--depth', '2'), q));
    // Judged by map links: with a learned ranker every file of the target's
    // folder is in the list, plants and decoys alike.
    const outcome = (a, p) => (!a.ok ? 'error' : a.linked.has(p.file) ? 'found' : flagged(a, p.file) ? 'unknown' : 'silent-miss');
    const P = plants.map(({ content: _, ...p }) => ({ ...p, outcome: outcome(answers.get(p.query), p) }));
    const D = decoys.map(({ content: _, ...d }) => ({ ...d, linked: answers.get(d.query).ok && answers.get(d.query).linked.has(d.file) }));
    const by = {};
    for (const p of P) {
      const k = (by[p.kind] ||= { n: 0, found: 0, unknown: 0, 'silent-miss': 0, error: 0 });
      k.n++;
      k[p.outcome]++;
      k.recall = round(k.found / k.n);
    }
    return { kind: 'plant', version: 1, settings: { seed: o.seed, per_kind: o.perKind, at }, skipped_kinds: skipped, summary: { by_kind: by, decoys_linked: D.filter((d) => d.linked).length, decoys: D.length }, plants: P, decoys: D };
  } finally {
    await removeWorktree(repo, wt);
  }
}
