// Gap 4: whether a file is scanned is decided from EVIDENCE, never from a
// folder name alone. Every decision carries the rule and detail behind it, so
// `factory map skips` can show why.
//
// Rules, in order. The first decisive rule wins:
//   1. User intent: .gitattributes factory-scan / -factory-scan;
//      linguist-vendored / linguist-generated, including "=false" and "-attr",
//      which turn the heuristics below off. (sections.json "ignore" is applied
//      by build.js before any file is classified.)
//   2. First-party proof: a file inside a declared workspace member
//      (package.json workspaces, pnpm-workspace.yaml, lerna.json, go.work,
//      Cargo [workspace]) is never treated as vendored (rules 3 and 6 are off).
//   3. Ecosystem proof of vendoring: SKIP. vendor/modules.txt beside go.mod,
//      composer's vendor/autoload.php or vendor/composer/installed.json,
//      vendor/<domain>.<tld>/, bower_components/, .yarn/{releases,plugins,sdks}.
//   4. Generated markers in the first lines ("Code generated ... DO NOT EDIT.",
//      "@generated"): SCAN and tag "generated". Generated code holds real links.
//      testdata/, __fixtures__/ and fixtures/ are scanned and tagged "fixture".
//   5. Compiled output: SKIP. *.min.* / *.bundle.*, one very long line, a
//      median line over 110 characters with under 8% spaces (JS/CSS over
//      4 KB), or a trailing sourceMappingURL comment.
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

export const CLASSIFIER_VERSION = 2;
const ATTRS = { 'linguist-vendored': 'vendored', 'linguist-generated': 'generated', 'factory-scan': 'scan' };
const isSet = (v) => v === 'set' || v === 'true';
const isOff = (v) => v === 'unset' || v === 'false';

// `git check-attr -z` prints path NUL attribute NUL value NUL, repeated.
export function parseCheckAttr(out) {
  const parts = out.split('\0');
  const map = new Map();
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const [path, attr, value] = parts.slice(i, i + 3);
    if (value === 'unspecified' || !ATTRS[attr]) continue;
    if (!map.has(path)) map.set(path, {});
    map.get(path)[ATTRS[attr]] = value;
  }
  return map;
}

// One git process for every file. Outside git, or if git fails, no attributes.
export function readAttributes(root, files) {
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

// Declared workspace member folders. Only DECLARED members count as proof.
export function workspaceDirs(root, files) {
  const fileSet = new Set(files);
  const readText = (f) => {
    try {
      return fileSet.has(f) ? readFileSync(join(root, f), 'utf8') : '';
    } catch {
      return '';
    }
  };
  const readJson = (f) => {
    try {
      return JSON.parse(readText(f));
    } catch {
      return null;
    }
  };
  const out = new Set();
  // Folders holding `manifest` that match the declared member patterns.
  const addMembers = (patterns, manifest) => {
    if (!Array.isArray(patterns)) return;
    const clean = patterns.filter((p) => typeof p === 'string' && !p.startsWith('!')).map((p) => p.replace(/^\.\//, '').replace(/\/$/, ''));
    for (const f of files) {
      const d = posix.dirname(f);
      if ((f === manifest || f.endsWith('/' + manifest)) && d !== '.' && matchesAny(d, clean)) out.add(d);
    }
  };
  const pkg = readJson('package.json');
  addMembers(Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages, 'package.json');
  addMembers([...readText('pnpm-workspace.yaml').matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)].map((m) => m[1]), 'package.json');
  addMembers(readJson('lerna.json')?.packages, 'package.json');
  const goWork = readText('go.work').replace(/\/\/.*$/gm, '');
  const uses = [];
  for (const m of goWork.matchAll(/^\s*use\s*\(([^)]*)\)/gm)) uses.push(...m[1].split(/\s+/));
  for (const m of goWork.matchAll(/^\s*use\s+([^\s(]+)\s*$/gm)) uses.push(m[1]);
  for (const u of uses) {
    const d = posix.normalize(u.replace(/^["']|["']$/g, '')).replace(/\/$/, '');
    if (d && d !== '.' && !d.startsWith('..')) out.add(d);
  }
  const cargo = /^\[workspace\][^[]*?members\s*=\s*\[([^\]]*)\]/ms.exec(readText('Cargo.toml'));
  if (cargo) addMembers([...cargo[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]), 'Cargo.toml');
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

// Rule 4's markers, looked for in the first HEAD_LINES lines only.
function generatedMarker(head) {
  const lines = head.split('\n', HEAD_LINES).join('\n');
  const m = GENERATED_HEADER.exec(lines);
  if (m) return { rule: 'code-generated-header', detail: m[0].trim().slice(0, 120) };
  return AT_GENERATED.test(lines) ? { rule: 'at-generated', detail: '@generated' } : null;
}

export function createClassifier({ files, attrs, workspaces }) {
  const fileSet = new Set(files);
  const members = [...workspaces].sort((a, b) => b.length - a.length);
  const memberOf = (f) => members.find((d) => f.startsWith(d + '/')) || null;

  // Ecosystem vendoring proof, found once per vendor folder.
  const vendorMemo = new Map();
  const vendorProof = (f) => {
    const segs = f.split('/');
    for (let i = 0; i < segs.length - 1; i++) {
      const s = segs[i];
      const key = segs.slice(0, i + 1).join('/');
      if (s === 'vendor') {
        if (!vendorMemo.has(key)) {
          const composer = [`${key}/autoload.php`, `${key}/composer/installed.json`].find((p) => fileSet.has(p));
          if (fileSet.has(`${key.slice(0, -s.length)}go.mod`) && fileSet.has(`${key}/modules.txt`)) vendorMemo.set(key, { rule: 'go-mod-vendor', detail: `${key}/modules.txt` });
          else vendorMemo.set(key, composer ? { rule: 'composer-vendor', detail: composer } : null);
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
    const done = (decision, reason = null) => ({ decision, reason, tags, evidence });
    const skip = (reason, ev) => {
      evidence.push(ev);
      return done('skip', reason);
    };
    // 1. user intent
    const a = attrs.get(f) || {};
    if (isOff(a.scan)) return skip('disabled-by-attribute', { rule: 'gitattributes:factory-scan', detail: a.scan });
    const forced = isSet(a.scan);
    if (forced) evidence.push({ rule: 'gitattributes:factory-scan', detail: a.scan });
    if (!forced && isSet(a.vendored)) return skip('vendored-proven', { rule: 'gitattributes:linguist-vendored', detail: a.vendored });
    if (isOff(a.vendored)) evidence.push({ rule: 'gitattributes:linguist-vendored', detail: a.vendored });
    // 2. first-party proof
    const member = memberOf(f);
    const firstParty = forced || isOff(a.vendored) || !!member;
    const noteMember = () => {
      if (member && !evidence.some((e) => e.rule === 'workspace-member')) evidence.push({ rule: 'workspace-member', detail: member });
    };
    // 3. ecosystem vendoring proof
    const proof = vendorProof(f);
    if (proof && !firstParty) return skip('vendored-proven', proof);
    if (proof) noteMember();
    // 4. generated markers
    if (FIXTURE.test(f)) tags.push('fixture');
    const generated = isSet(a.generated) ? { rule: 'gitattributes:linguist-generated', detail: a.generated } : !isOff(a.generated) && generatedMarker(head);
    if (generated) {
      tags.push('generated');
      evidence.push(generated);
      return done('scan');
    }
    // 5. compiled output. Content rules need the whole text, which build.js
    // passes only for files a core scanner reads.
    if (!forced && MIN_NAME.test(f)) return skip('minified', { rule: 'min-name', detail: f.slice(f.lastIndexOf('/') + 1) });
    if (!forced && text !== null) {
      const lines = text.split('\n');
      if (text.length > 5000 && lines.length <= 3 && lines.some((l) => l.length > 5000)) return skip('minified', { rule: 'one-long-line', detail: `${text.length} characters` });
      // Long lines alone are not proof: hand-written files of long strings have
      // them, and a script with a few huge JSON lines has a long average. In
      // minified code most lines are long and almost nothing is a space
      // (about 2%; written code 15% or more).
      if (text.length > 4096 && /\.(?:[cm]?js|css)$/.test(f)) {
        const median = lines.map((l) => l.length).sort((a, b) => a - b)[lines.length >> 1];
        const spaces = Math.round((100 * (text.length - text.replace(/[ \t]/g, '').length)) / text.length);
        if (median > 110 && spaces < 8) return skip('minified', { rule: 'long-lines', detail: `median line ${median} characters, ${spaces}% spaces` });
      }
      if (/[#@]\s*sourceMappingURL=\S+\s*(\*\/)?\s*$/.test(text.slice(-300))) return skip('compiled', { rule: 'source-map-comment', detail: 'sourceMappingURL' });
    }
    // 6. a folder name alone
    const name = NAME_SUSPECT.exec(f);
    if (name && firstParty) noteMember();
    else if (name) {
      tags.push('suspect-vendored');
      evidence.push({ rule: 'folder-name', detail: `${name[2]}/` });
    }
    return done('scan');
  };
}
