#!/usr/bin/env node
// check_proof.js: is every claim proven? Opens each cited file and each recorded owner answer, and confirms the
// quoted text is really there. Also confirms that no secret value from a .env file was copied into architecture/.
//
//   node check_proof.js            check everything in architecture/ (the current folder, or --project DIR)
//   node check_proof.js --only today.json
//
// Exit code: 0 = every claim is proven and nothing secret leaked, 1 = problems found.
// It proves that the quoted text exists where it is cited. It cannot prove that the claim reads that text correctly;
// that is the Reader's and the owner's job.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withoutComments } from './code_copy.js';
import { hideSecrets, MARK } from './hide.js';
import { isSettings } from './reading_list.js';
import { isEnvFile, isEnvTemplate, listFiles, readEnv, runGitleaks } from './inspect_project.js';

// A statement can move a line or two when it wraps or a comment is added above it. More than that would let a
// quote from a different part of the file pass.
const LINE_TOLERANCE = 2;
// Shorter .env values (such as "true" or a port number) appear everywhere and are not secrets.
const MIN_SECRET_LENGTH = 6;

const normalize = (text) => String(text).replace(/\s+/g, ' ').trim();

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Walks any value and yields every evidence list with a label saying which claim it belongs to.
function* evidenceIn(value, label) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      const name = item && typeof item === 'object' ? item.id ?? item.name ?? item.what ?? `${label}[${i}]` : `${label}[${i}]`;
      yield* evidenceIn(item, typeof name === 'string' && name.startsWith(label) ? name : `${label} ${name}`);
    }
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (value.type === 'code' || value.type === 'owner' || value.type === 'scan') {
    yield { label, evidence: value };
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === 'evidence' && Array.isArray(item)) for (const e of item) yield { label, evidence: e };
    else if (key === 'resolution' && item) yield { label: `${label} resolution`, evidence: item };
    else if (key !== 'owner_answers') yield* evidenceIn(item, key === 'steps' ? `${label} step` : label === 'topics' ? `topic ${key}` : key === 'topics' ? 'topics' : label === 'root' ? key : label);
  }
}

// Lines gitleaks flagged and files the map refused to read (minified, binary, too large, .env) are not citable.
export function loadGuard(project) {
  const file = path.join(project, 'architecture', 'map.json');
  if (!fs.existsSync(file)) return { withheld: new Set(), notRead: new Map() };
  try {
    const map = readJson(file);
    return {
      withheld: new Set((map.withheld ?? []).map((w) => `${w.file}:${w.line}`)),
      notRead: new Map((map.files ?? []).filter((f) => f.not_read).map((f) => [f.path, f.not_read])),
    };
  } catch {
    return { withheld: new Set(), notRead: new Map() };
  }
}

export function checkCode(project, { label, evidence }, cache, guard) {
  const raw = String(evidence.file ?? '');
  if (path.isAbsolute(raw) || raw.split(/[\\/]/).includes('..')) return `${label}: ${raw} is outside the project.`;
  // "./architecture/x" and "architecture//x" name the same folder as "architecture/x".
  const file = path.posix.normalize(raw.replaceAll('\\', '/'));
  if (/^(zi-)?architecture$/.test(file) || file.startsWith('zi-architecture/') || file.startsWith('architecture/')) return `${label}: cites ${raw}, which the skill wrote. Cite the project's own code.`;
  if (isEnvFile(file) && !isEnvTemplate(file)) return `${label}: cites ${raw}. Never quote a .env file; cite the code that reads the variable instead. (A template such as .env.example may be quoted: it is committed documentation.)`;
  if (guard.notRead.has(file)) return `${label}: cites ${raw}, which is not citable (${guard.notRead.get(file)}).`;
  if (guard.withheld.has(`${file}:${evidence.line}`)) return `${label}: cites ${raw}:${evidence.line}, which holds a secret and is withheld. Cite the code that reads the value instead.`;
  const full = path.join(project, file);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return `${label}: ${file} does not exist.`;
  if (!cache.has(file)) cache.set(file, fs.readFileSync(full, 'utf8').split('\n'));
  let lines = cache.get(file);
  // A quote of a hidden password is compared with the text as the AI got it.
  if (String(evidence.quote).includes(MARK)) {
    const key = `hidden ${file}`;
    if (!cache.has(key)) cache.set(key, hideSecrets(file, lines.join('\n'), { settings: isSettings(file) })?.split('\n') ?? []);
    lines = cache.get(key);
  }
  if (!Number.isInteger(evidence.line) || evidence.line < 1 || evidence.line > lines.length) {
    return `${label}: ${file} has ${lines.length} lines, so line ${evidence.line} does not exist.`;
  }
  const quote = normalize(evidence.quote);
  const from = Math.max(0, evidence.line - 1 - LINE_TOLERANCE);
  const to = Math.min(lines.length, evidence.line + LINE_TOLERANCE);
  const near = normalize(lines.slice(from, to).join('\n'));
  if (near.includes(quote)) return null;
  // The AI reads a copy without comments, so its quote can be a line with a comment taken out of the middle.
  const key = `without comments ${file}`;
  if (!cache.has(key)) cache.set(key, withoutComments(file, lines.join('\n'))?.split('\n') ?? []);
  if (quote && normalize(cache.get(key).slice(from, to).join('\n')).includes(quote)) return null;
  const whole = lines.map(normalize);
  const elsewhere = whole.findIndex((l) => l.includes(quote));
  if (elsewhere >= 0) return `${label}: ${file}:${evidence.line} does not contain the quote, but line ${elsewhere + 1} does. Fix the line number.`;
  return `${label}: ${file}:${evidence.line} does not contain "${evidence.quote}", and neither does any other line of that file.`;
}

function checkOwner({ label, evidence }, answers) {
  const answer = answers.get(evidence.answer);
  if (!answer) return `${label}: ${evidence.answer} is not in owner_answers.`;
  if (normalize(answer.answer).toLowerCase().includes(normalize(evidence.quote).toLowerCase())) return null;
  return `${label}: the owner's answer ${evidence.answer} does not contain "${evidence.quote}". Quote the owner's own words.`;
}

// Scan evidence says "the scan searched this category". It must name a category the scan really searched.
// Registry proof must be exactly what dependency_health.js read, so no one can type a version or date by hand.
let healthCache = null;
function checkRegistry(project, { label, evidence }) {
  if (!healthCache || healthCache.project !== project) {
    const file = path.join(project, 'architecture', 'data', 'dependency-health.json');
    healthCache = { project, data: fs.existsSync(file) ? readJson(file) : null };
  }
  const found = (healthCache.data?.packages ?? []).some((p) => (p.evidence ?? []).some((e) => e.package === evidence.package && e.field === evidence.field && e.value === evidence.value));
  return found ? null : `${label}: registry proof for ${evidence.package} (${evidence.field} = ${evidence.value}) is not what dependency_health.js read. Run it again; never write registry proof by hand.`;
}

// Web proof cannot be opened here (no network from scripts): the Verifier opens each page. Here the address must be
// one the Researcher listed as a source it read, so every web claim points at a recorded source.
let sourcesCache = null;
function checkWeb(project, { label, evidence }) {
  if (!sourcesCache || sourcesCache.project !== project) {
    const dir = path.join(project, 'architecture', 'data', 'research');
    const urls = new Set();
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) for (const s of readJson(path.join(dir, f)).sources ?? []) urls.add(s.url);
    sourcesCache = { project, urls };
  }
  const url = String(evidence.url ?? '').split('#')[0];
  return sourcesCache.urls.has(url) ? null : `${label}: ${evidence.url} is not one of the sources a Researcher file lists. Add it to that file's sources, with its kind and title.`;
}

function checkScanEvidence(project, { label, evidence }) {
  const file = path.join(project, 'architecture', 'scan.json');
  if (!fs.existsSync(file)) return `${label}: cites the scan, but architecture/scan.json does not exist.`;
  const scan = readJson(file);
  return scan.catalog?.[evidence.category] ? null : `${label}: cites the scan for "${evidence.category}", which the scan did not search.`;
}

// Each secret is also searched in the forms a copy usually takes: other letter case, base64, base64url and hex.
function forms(value) {
  const buf = Buffer.from(value, 'utf8');
  const b64 = buf.toString('base64');
  return [...new Set([value, value.toLowerCase(), value.toUpperCase(), b64, b64.replace(/=+$/, ''), buf.toString('base64url'), buf.toString('hex'), buf.toString('hex').toUpperCase()])];
}

// A value the project's own code already contains (such as a default file name, "shop.db") is not secret:
// quoting that line of code is allowed. Values only in .env files are searched for.
function inCommittedCode(project, value) {
  for (const file of committedText(project)) if (file.includes(value)) return true;
  return false;
}
const textCache = new Map();
function committedText(project) {
  if (!textCache.has(project)) {
    const texts = [];
    for (const file of listFiles(project).filter((f) => !isEnvFile(f) && !f.startsWith('architecture/'))) {
      try {
        const full = path.join(project, file);
        if (fs.statSync(full).size > 1_000_000) continue;
        const buf = fs.readFileSync(full);
        if (!buf.includes(0)) texts.push(buf.toString('utf8'));
      } catch {
        // An unreadable file cannot have been quoted.
      }
    }
    textCache.set(project, texts);
  }
  return textCache.get(project);
}

function secretValues(project) {
  const values = [];
  for (const file of listFiles(project).filter((x) => isEnvFile(x) && !isEnvTemplate(x))) {
    for (const [name, value] of Object.entries(readEnv(project, file))) {
      for (const line of String(value).split(/\r?\n/)) {
        const v = line.trim();
        if (v.length >= MIN_SECRET_LENGTH && !inCommittedCode(project, v)) values.push({ name, file, value: v, forms: forms(v) });
      }
    }
  }
  return values;
}

function leakedSecrets(project) {
  const arch = path.join(project, 'architecture');
  if (!fs.existsSync(arch)) return [];
  const secrets = secretValues(project);
  if (!secrets.length) return [];
  const problems = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(project, full);
      for (const s of secrets) {
        if (s.forms.some((f) => entry.name.includes(f))) problems.push(`SECRET: the name of ${rel} contains the value of ${s.name} from ${s.file}. Rename it.`);
      }
      if (entry.isDirectory()) walk(full);
      else {
        const text = fs.readFileSync(full, 'utf8');
        for (const s of secrets) {
          if (s.forms.some((f) => text.includes(f))) problems.push(`SECRET: ${rel} contains the value of ${s.name} from ${s.file} (or an encoded copy). Remove it; keep only the name.`);
        }
      }
    }
  };
  walk(arch);
  return problems;
}

// gitleaks also looks for secrets that are in no .env file, such as a key pasted from the code into a finding.
function gitleaksOnArchitecture(project) {
  const arch = path.join(project, 'architecture');
  if (!fs.existsSync(arch)) return [];
  try {
    return runGitleaks(arch).map((f) => `SECRET: gitleaks found a ${f.rule} secret in architecture/${f.file}:${f.line}. Remove it.`);
  } catch (error) {
    return [error.message];
  }
}

export function checkProof(project, { only } = {}) {
  const arch = path.join(project, 'architecture');
  // Each part's Reader file and each Gap Hunter file is checked too, so a wrong quote is caught where it was written.
  const listed = (dir, prefix) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'decisions.json').sort().map((f) => ({ name: `${prefix}/${f}`, file: path.join(dir, f) })) : []);
  const sources = [
    { name: 'today.json', file: path.join(arch, 'today.json') },
    { name: 'phase-1.json', file: path.join(arch, 'data', 'phase-1.json') },
    ...listed(path.join(arch, 'data', 'areas'), 'areas'),
    ...listed(path.join(arch, 'data', 'gaps'), 'gaps'),
    ...listed(path.join(arch, 'data', 'research'), 'research'),
    { name: 'citation-fixes.json', file: path.join(arch, 'data', 'citation-fixes.json') },
  ].filter((s) => (!only || only.includes(s.name) || only.some((o) => s.name.startsWith(`${o}/`))) && fs.existsSync(s.file));
  const problems = [];
  let checked = 0;
  const dataFile = path.join(arch, 'data', 'phase-1.json');
  let answers = new Map();
  if (fs.existsSync(dataFile)) {
    try {
      answers = new Map((readJson(dataFile).owner_answers ?? []).map((a) => [a.id, a]));
    } catch (error) {
      problems.push(`phase-1.json is not valid JSON: ${error.message}`);
    }
  }
  const cache = new Map();
  const guard = loadGuard(project);
  for (const source of sources) {
    let value;
    try {
      value = readJson(source.file);
    } catch (error) {
      problems.push(`${source.name} is not valid JSON: ${error.message}`);
      continue;
    }
    for (const item of evidenceIn(value, 'root')) {
      checked += 1;
      const label = `${source.name} ${item.label.replace(/^root /, '')}`;
      const problem = item.evidence.type === 'code' ? checkCode(project, { ...item, label }, cache, guard)
        : item.evidence.type === 'scan' ? checkScanEvidence(project, { ...item, label })
          : item.evidence.type === 'registry' ? checkRegistry(project, { ...item, label })
            : item.evidence.type === 'web' ? checkWeb(project, { ...item, label })
              : checkOwner({ ...item, label }, answers);
      if (problem) problems.push(problem);
    }
  }
  problems.push(...leakedSecrets(project), ...gitleaksOnArchitecture(project));
  return { problems, checked };
}

function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--project');
  const project = path.resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? [argv[onlyAt + 1]] : undefined;
  const { problems, checked } = checkProof(project, { only });
  problems.forEach((x) => console.log(`FAIL  ${x}`));
  console.log(problems.length ? `${problems.length} problems in ${checked} pieces of evidence.` : `PASS: all ${checked} pieces of evidence checked, and no secret value was found in architecture/.`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
