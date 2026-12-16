// Gap 4: whether a file is scanned is decided from EVIDENCE, never from a
// folder name alone. Every decision carries the rule and detail behind it, so
// `factory map skips` can show why.
//
// Rules, in order. The first decisive rule wins:
//   1. User intent: sections.json "ignore"; .gitattributes factory-scan /
//      -factory-scan; linguist-vendored / linguist-generated, including
//      "=false" and "-attr", which turn the heuristics below off.
//   2. First-party proof: a file inside a declared workspace member
//      (package.json workspaces, pnpm-workspace.yaml, lerna.json, go.work,
//      Cargo [workspace]) is never treated as vendored (rules 3 and 6 are off).
//   3. Ecosystem proof of vendoring: SKIP. vendor/modules.txt beside go.mod,
//      composer's vendor/autoload.php or vendor/composer/installed.json,
//      vendor/<domain>.<tld>/, bower_components/, .yarn/{releases,plugins,sdks}.
//   4. Generated markers in the first lines ("Code generated ... DO NOT EDIT.",
//      "@generated"): SCAN and tag "generated". Generated code holds real links.
//      testdata/, __fixtures__/ and fixtures/ are scanned and tagged "fixture".
//   5. Compiled output: SKIP. *.min.* / *.bundle.*, one very long line, an
//      average line over 110 characters (JS/CSS over 4 KB), or a trailing
//      sourceMappingURL comment.
//   6. A folder name alone (vendor, third_party, dist, build, out): SCAN and
//      tag "suspect-vendored", with a paste-ready .gitattributes line.
// Size, binary and encoding limits are not decisions; build.js applies them
// before this classifier runs.
//
// Rule shapes follow GitHub Linguist (MIT) and the Go command's documented
// "Code generated" convention.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { matchesAny } from '../glob.js';

export const CLASSIFIER_VERSION = 1;
const ATTRS = { 'linguist-vendored': 'vendored', 'linguist-generated': 'generated', 'factory-scan': 'scan' };
const isSet = (v) => v === 'set' || v === 'true';
const isOff = (v) => v === 'unset' || v === 'false';

// `git check-attr -z` prints path NUL attribute NUL value NUL, repeated.
export function parseCheckAttr(out) {
  const parts = out.split('\0');
  const map = new Map();
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const [path, attr, value] = [parts[i], parts[i + 1], parts[i + 2]];
    if (value === 'unspecified' || !ATTRS[attr]) continue;
    if (!map.has(path)) map.set(path, {});
    map.get(path)[ATTRS[attr]] = value;
  }
  return map;
}

// One git process for every file. Outside git, or if git fails, no attributes.
export function readAttributes(root, files) {
  if (!files.length) return new Map();
  try {
    const out = execFileSync('git', ['check-attr', '--stdin', '-z', ...Object.keys(ATTRS)], {
      cwd: root,
      input: files.join('\0') + '\0',
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    return parseCheckAttr(out);
  } catch {
    return new Map();
  }
}

function readText(root, f) {
  try {
    return readFileSync(join(root, f), 'utf8');
  } catch {
    return null;
  }
}
function readJson(root, f) {
  try {
    return JSON.parse(readText(root, f));
  } catch {
    return null;
  }
}

// Declared workspace member folders. Only DECLARED members count as proof.
export function workspaceDirs(root, files) {
  const fileSet = new Set(files);
  const dirsWith = (manifest) => files.filter((f) => f === manifest || f.endsWith('/' + manifest)).map((f) => posix.dirname(f)).filter((d) => d !== '.');
  const fromPatterns = (patterns, manifest) => {
    const clean = patterns.filter((p) => typeof p === 'string' && !p.startsWith('!')).map((p) => p.replace(/^\.\//, '').replace(/\/$/, ''));
    return clean.length ? dirsWith(manifest).filter((d) => matchesAny(d, clean)) : [];
  };
  const out = new Set();
  const pkg = fileSet.has('package.json') ? readJson(root, 'package.json') : null;
  const ws = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages;
  if (Array.isArray(ws)) for (const d of fromPatterns(ws, 'package.json')) out.add(d);
  if (fileSet.has('pnpm-workspace.yaml')) {
    const text = readText(root, 'pnpm-workspace.yaml') || '';
    const pats = [...text.matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)].map((m) => m[1]);
    for (const d of fromPatterns(pats, 'package.json')) out.add(d);
  }
  const lerna = fileSet.has('lerna.json') ? readJson(root, 'lerna.json') : null;
  if (Array.isArray(lerna?.packages)) for (const d of fromPatterns(lerna.packages, 'package.json')) out.add(d);
  if (fileSet.has('go.work')) {
    const text = (readText(root, 'go.work') || '').replace(/\/\/.*$/gm, '');
    const uses = [];
    for (const m of text.matchAll(/^\s*use\s*\(([^)]*)\)/gm)) uses.push(...m[1].split(/\s+/));
    for (const m of text.matchAll(/^\s*use\s+([^\s(]+)\s*$/gm)) uses.push(m[1]);
    for (const u of uses) {
      const d = posix.normalize(u.replace(/^["']|["']$/g, '')).replace(/\/$/, '');
      if (d && d !== '.' && !d.startsWith('..')) out.add(d);
    }
  }
  if (fileSet.has('Cargo.toml')) {
    const text = readText(root, 'Cargo.toml') || '';
    const ws2 = /^\[workspace\][^[]*?members\s*=\s*\[([^\]]*)\]/ms.exec(text);
    if (ws2) {
      const pats = [...ws2[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
      for (const d of fromPatterns(pats, 'Cargo.toml')) out.add(d);
    }
  }
  return [...out].sort();
}

const GENERATED_HEADER = /^\s*(?:\/\/|#|--|;|\/\*+|\*|<!--)?\s*Code generated\b.*\bDO NOT EDIT\.?/m;
const AT_GENERATED = /@generated\b/;
const HEAD_LINES = 40;
const FIXTURE = /(^|\/)(testdata|__fixtures__|fixtures)\//;
const NAME_SUSPECT = /(^|\/)(vendor|vendors|third[_-]party|dist|build|out)\//;
const MIN_NAME = /\.(min|bundle)\.[^./]+$/;

// The paste-ready .gitattributes line for a file tagged suspect-vendored.
export function suggestionFor(f) {
  const name = NAME_SUSPECT.exec(f);
  return name ? `${f.slice(0, name.index + name[0].length - 1)}/** linguist-vendored` : null;
}

export function createClassifier({ files, attrs = new Map(), workspaces = [], ignore = [] }) {
  const fileSet = new Set(files);
  const members = [...workspaces].sort((a, b) => b.length - a.length);
  const memberOf = (f) => members.find((d) => f.startsWith(d + '/')) || null;

  // Ecosystem vendoring proof, found once per vendor folder.
  const vendorMemo = new Map();
  const vendorProof = (f) => {
    const segs = f.split('/');
    for (let i = 0; i < segs.length - 1; i++) {
      const s = segs[i];
      const dir = segs.slice(0, i).join('/');
      const pre = dir ? dir + '/' : '';
      const key = pre + s;
      if (s === 'vendor') {
        if (!vendorMemo.has(key)) {
          let proof = null;
          if (fileSet.has(`${pre}go.mod`) && fileSet.has(`${key}/modules.txt`)) proof = { rule: 'go-mod-vendor', detail: `${key}/modules.txt` };
          else if (fileSet.has(`${key}/autoload.php`)) proof = { rule: 'composer-vendor', detail: `${key}/autoload.php` };
          else if (fileSet.has(`${key}/composer/installed.json`)) proof = { rule: 'composer-vendor', detail: `${key}/composer/installed.json` };
          vendorMemo.set(key, proof);
        }
        if (vendorMemo.get(key)) return vendorMemo.get(key);
        // Linguist: vendor/<domain>.<tld>/... is vendored Go-style code.
        if (i + 2 < segs.length && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(segs[i + 1])) return { rule: 'vendor-domain', detail: `${key}/${segs[i + 1]}/` };
      }
      if (s === 'bower_components') return { rule: 'bower-components', detail: `${key}/` };
      if (s === '.yarn' && ['releases', 'plugins', 'sdks'].includes(segs[i + 1]) && i + 2 < segs.length) return { rule: 'yarn-tooling', detail: `${key}/${segs[i + 1]}/` };
    }
    return null;
  };

  return function classifyFile(f, { head = '', text = null } = {}) {
    const tags = [];
    const evidence = [];
    const done = (decision, reason) => ({ decision, reason: reason || null, tags, evidence, suggest: null });
    // 1. user intent
    const pat = ignore.find((p) => matchesAny(f, [p]));
    if (pat) {
      evidence.push({ rule: 'sections-ignore', detail: pat });
      return done('skip', 'ignored-by-pattern');
    }
    const a = attrs.get(f) || {};
    if (isOff(a.scan)) {
      evidence.push({ rule: 'gitattributes:factory-scan', detail: a.scan });
      return done('skip', 'disabled-by-attribute');
    }
    let firstParty = false;
    let forced = false;
    if (isSet(a.scan)) {
      evidence.push({ rule: 'gitattributes:factory-scan', detail: a.scan });
      forced = true;
      firstParty = true;
    }
    if (!forced && isSet(a.vendored)) {
      evidence.push({ rule: 'gitattributes:linguist-vendored', detail: a.vendored });
      return done('skip', 'vendored-proven');
    }
    if (isOff(a.vendored)) {
      evidence.push({ rule: 'gitattributes:linguist-vendored', detail: a.vendored });
      firstParty = true;
    }
    // 2. first-party proof
    const member = memberOf(f);
    if (member) firstParty = true;
    const noteMember = () => {
      if (member && !evidence.some((e) => e.rule === 'workspace-member')) evidence.push({ rule: 'workspace-member', detail: member });
    };
    // 3. ecosystem vendoring proof
    const proof = vendorProof(f);
    if (proof) {
      if (!firstParty) {
        evidence.push(proof);
        return done('skip', 'vendored-proven');
      }
      noteMember();
    }
    // 4. generated markers
    if (FIXTURE.test(f)) tags.push('fixture');
    if (isSet(a.generated)) {
      tags.push('generated');
      evidence.push({ rule: 'gitattributes:linguist-generated', detail: a.generated });
      return done('scan');
    }
    if (!isOff(a.generated)) {
      const lines = head.split('\n', HEAD_LINES).join('\n');
      if (GENERATED_HEADER.test(lines)) {
        tags.push('generated');
        evidence.push({ rule: 'code-generated-header', detail: GENERATED_HEADER.exec(lines)[0].trim().slice(0, 120) });
        return done('scan');
      }
      if (AT_GENERATED.test(lines)) {
        tags.push('generated');
        evidence.push({ rule: 'at-generated', detail: '@generated' });
        return done('scan');
      }
    }
    // 5. compiled output
    if (!forced) {
      if (MIN_NAME.test(f)) {
        evidence.push({ rule: 'min-name', detail: f.slice(f.lastIndexOf('/') + 1) });
        return done('skip', 'minified');
      }
      const body = text ?? head;
      if (body.length > 5000 && body.split('\n', 4).length <= 3 && body.split('\n').some((l) => l.length > 5000)) {
        evidence.push({ rule: 'one-long-line', detail: `${body.length} characters` });
        return done('skip', 'minified');
      }
      if (text !== null && text.length > 4096 && /\.(?:[cm]?js|css)$/.test(f)) {
        const lines = text.split('\n').length;
        if (text.length / lines > 110) {
          evidence.push({ rule: 'average-line', detail: `${Math.round(text.length / lines)} characters per line` });
          return done('skip', 'minified');
        }
      }
      if (text !== null && /[#@]\s*sourceMappingURL=\S+\s*(\*\/)?\s*$/.test(text.slice(-300))) {
        evidence.push({ rule: 'source-map-comment', detail: 'sourceMappingURL' });
        return done('skip', 'compiled');
      }
    }
    // 6. a folder name alone
    const name = NAME_SUSPECT.exec(f);
    if (name) {
      if (firstParty) {
        noteMember();
      } else {
        tags.push('suspect-vendored');
        evidence.push({ rule: 'folder-name', detail: `${name[2]}/` });
        const r = done('scan');
        r.suggest = suggestionFor(f);
        return r;
      }
    }
    return done('scan');
  };
}
