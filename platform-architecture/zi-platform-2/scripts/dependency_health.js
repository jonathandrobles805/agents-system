#!/usr/bin/env node
// dependency_health.js: is each package current, outdated or unmaintained? (step 1.3)
//
//   node dependency_health.js            read map.json, ask the npm registry about each npm package, and write
//                                        architecture/data/dependency-health.json
//   node dependency_health.js --offline  write "unknown" for every package (no network), so the step can still pass
//
// Every command takes --project DIR (default: the current folder).
//
// The proof for each status is the registry's own record (latest version, last publish, deprecation), saved in the
// file with the time it was read. Packages from other ecosystems are "unknown": this script does not read their
// registries, and a guess would be worse than saying so.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REGISTRY = 'https://registry.npmjs.org/';
// Two years with no publish is the usual sign that nobody maintains a package any more; one year is often a stable
// library that needs no change.
const UNMAINTAINED_AFTER_DAYS = 730;
// Eight at a time keeps a project with hundreds of packages to about a minute without straining the registry.
const PARALLEL = 8;
const TIMEOUT_MS = 20_000;

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

// The major version a range starts from: "^4.21.0" -> 4, "~0.3.1" -> 0, "workspace:*" -> null.
export function declaredMajor(range) {
  const m = String(range ?? '').match(/(\d+)\.\d+|(\d+)/);
  if (!m) return null;
  return Number(m[1] ?? m[2]);
}

// The rules, kept apart from the network so they can be tested.
export function judge({ declared, latest, modified, deprecated, now = new Date() }) {
  if (deprecated) return { status: 'unmaintained', reason: `The registry marks the latest version deprecated: "${String(deprecated).slice(0, 160)}".` };
  const days = modified ? (now - new Date(modified)) / 86_400_000 : null;
  if (days !== null && days > UNMAINTAINED_AFTER_DAYS) return { status: 'unmaintained', reason: `No publish to the registry since ${modified.slice(0, 10)}, over ${Math.floor(days / 365)} years.` };
  const have = declaredMajor(declared);
  const newest = declaredMajor(latest);
  if (have === null || newest === null) return { status: 'unknown', reason: `The declared version "${declared}" or the latest "${latest}" is not a version number.` };
  if (newest > have) return { status: 'outdated', reason: `Declared ${declared}; the latest is ${latest}, ${newest - have} major version${newest - have > 1 ? 's' : ''} newer.` };
  return { status: 'current', reason: `Declared ${declared}; the latest is ${latest}.` };
}

async function lookup(name) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // The short form of the record has the latest version, the last change and each version's deprecation.
    const res = await fetch(REGISTRY + name.replace('/', '%2F'), { headers: { accept: 'application/vnd.npm.install-v1+json' }, signal: controller.signal });
    if (res.status === 404) return { not_found: true };
    if (!res.ok) return { error: `the registry answered ${res.status}` };
    const doc = await res.json();
    const latest = doc['dist-tags']?.latest;
    return { latest, modified: doc.modified, deprecated: doc.versions?.[latest]?.deprecated ?? null };
  } catch (error) {
    return { error: error.name === 'AbortError' ? 'no answer within 20 seconds' : error.message };
  } finally {
    clearTimeout(timer);
  }
}

export async function build(project, { offline = false } = {}) {
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  if (!map) throw new Error('architecture/map.json is missing. Run step 1.2 first.');
  const at = new Date().toISOString();
  const names = [...new Set(map.packages.filter((p) => p.ecosystem?.startsWith('npm')).map((p) => p.name))];
  const records = new Map();
  if (!offline) {
    let next = 0;
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (next < names.length) {
        const name = names[next++];
        records.set(name, await lookup(name));
      }
    }));
  }
  const packages = map.packages.map((p) => {
    const key = `${p.file}#${p.name}`;
    if (!p.ecosystem?.startsWith('npm')) return { key, name: p.name, status: 'unknown', reason: `Not checked: this script reads only the npm registry, and this is a ${p.ecosystem} package.` };
    if (/^(workspace|file|link|portal|git|github|https?):/.test(String(p.version)) || p.version === '*') return { key, name: p.name, status: 'unknown', reason: `Declared as "${p.version}", a local or direct source, not a registry version.` };
    const r = records.get(p.name);
    if (offline || !r) return { key, name: p.name, status: 'unknown', reason: 'Not checked: run without --offline where the npm registry can be reached.' };
    if (r.not_found) return { key, name: p.name, status: 'unknown', reason: 'The npm registry has no package by this name: it may be private or a workspace package.', evidence: [{ type: 'registry', package: p.name, field: 'not_found', value: at }] };
    if (r.error) return { key, name: p.name, status: 'unknown', reason: `The registry could not be read: ${r.error}.` };
    const verdict = judge({ declared: p.version, latest: r.latest, modified: r.modified, deprecated: r.deprecated });
    const evidence = [{ type: 'registry', package: p.name, field: 'latest', value: String(r.latest) }, { type: 'registry', package: p.name, field: 'modified', value: String(r.modified) }];
    if (r.deprecated) evidence.push({ type: 'registry', package: p.name, field: 'deprecated', value: String(r.deprecated) });
    return { key, name: p.name, ...verdict, latest: r.latest, last_publish: r.modified, evidence };
  });
  const out = { about: 'Written by dependency_health.js from the npm registry. Each status is proven by the registry record in evidence, read at "read_at".', read_at: at, registry: REGISTRY, packages };
  fs.mkdirSync(path.join(project, 'architecture', 'data'), { recursive: true });
  fs.writeFileSync(path.join(project, 'architecture', 'data', 'dependency-health.json'), `${JSON.stringify(out, null, 2)}\n`);
  return out;
}

// Step 1.3's check: every package in the map has a status.
export function healthProblems(project) {
  const map = readJson(path.join(project, 'architecture', 'map.json'));
  const health = readJson(path.join(project, 'architecture', 'data', 'dependency-health.json'));
  if (!map) return [];
  if (!health) return ['architecture/data/dependency-health.json is missing. Run: dependency_health.js'];
  const have = new Set(health.packages.map((p) => p.key));
  const missing = map.packages.filter((p) => !have.has(`${p.file}#${p.name}`)).map((p) => p.name);
  return missing.length ? [`dependency-health.json has no status for ${missing.length} packages, for example ${missing.slice(0, 5).join(', ')}. Run dependency_health.js again.`] : [];
}

async function main(argv) {
  const i = argv.indexOf('--project');
  const project = path.resolve(i >= 0 ? argv[i + 1] : '.');
  try {
    const out = await build(project, { offline: argv.includes('--offline') });
    const count = (s) => out.packages.filter((p) => p.status === s).length;
    console.log(`dependency-health.json written: ${count('current')} current, ${count('outdated')} outdated, ${count('unmaintained')} unmaintained, ${count('unknown')} unknown.`);
    for (const p of out.packages.filter((x) => x.status === 'unmaintained')) console.log(`  unmaintained: ${p.name}: ${p.reason}`);
    return 0;
  } catch (error) {
    console.log(error.message);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
