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
import { listFiles } from './inspect_project.js';

// A statement can move a line or two when it wraps or a comment is added above it. More than that would let a
// quote from a different part of the file pass.
const LINE_TOLERANCE = 2;
// Shorter .env values (such as "true" or a port number) appear everywhere and are not secrets.
const MIN_SECRET_LENGTH = 6;

const normalize = (text) => String(text).replace(/\s+/g, ' ').trim();
const isEnvFile = (file) => /(^|\/)\.env(\.[\w-]+)?$/.test(file);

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

function checkCode(project, { label, evidence }, cache) {
  const file = String(evidence.file ?? '');
  if (path.isAbsolute(file) || file.split('/').includes('..')) return `${label}: ${file} is outside the project.`;
  if (file.startsWith('architecture/')) return `${label}: cites ${file}, which the skill wrote. Cite the project's own code.`;
  if (isEnvFile(file)) return `${label}: cites ${file}. Never quote a .env file; cite the code that reads the variable instead.`;
  const full = path.join(project, file);
  if (!fs.existsSync(full)) return `${label}: ${file} does not exist.`;
  if (!cache.has(file)) cache.set(file, fs.readFileSync(full, 'utf8').split('\n'));
  const lines = cache.get(file);
  if (!Number.isInteger(evidence.line) || evidence.line < 1 || evidence.line > lines.length) {
    return `${label}: ${file} has ${lines.length} lines, so line ${evidence.line} does not exist.`;
  }
  const quote = normalize(evidence.quote);
  const from = Math.max(0, evidence.line - 1 - LINE_TOLERANCE);
  const to = Math.min(lines.length, evidence.line + LINE_TOLERANCE);
  const near = normalize(lines.slice(from, to).join('\n'));
  if (near.includes(quote)) return null;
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
function checkScanEvidence(project, { label, evidence }) {
  const file = path.join(project, 'architecture', 'scan.json');
  if (!fs.existsSync(file)) return `${label}: cites the scan, but architecture/scan.json does not exist.`;
  const scan = readJson(file);
  return scan.catalog?.[evidence.category] ? null : `${label}: cites the scan for "${evidence.category}", which the scan did not search.`;
}

function secretValues(project) {
  const values = [];
  for (const file of listFiles(project).filter(isEnvFile)) {
    const text = fs.readFileSync(path.join(project, file), 'utf8');
    for (const m of text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/gm)) {
      const value = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
      if (value.length >= MIN_SECRET_LENGTH) values.push({ name: m[1], file, value });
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
      if (entry.isDirectory()) walk(full);
      else {
        const text = fs.readFileSync(full, 'utf8');
        for (const s of secrets) {
          if (text.includes(s.value)) problems.push(`SECRET: ${path.relative(project, full)} contains the value of ${s.name} from ${s.file}. Remove it; keep only the name.`);
        }
      }
    }
  };
  walk(arch);
  return problems;
}

export function checkProof(project, { only } = {}) {
  const arch = path.join(project, 'architecture');
  const sources = [
    { name: 'today.json', file: path.join(arch, 'today.json') },
    { name: 'phase-1.json', file: path.join(arch, 'data', 'phase-1.json') },
  ].filter((s) => (!only || only.includes(s.name)) && fs.existsSync(s.file));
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
      const problem = item.evidence.type === 'code' ? checkCode(project, { ...item, label }, cache)
        : item.evidence.type === 'scan' ? checkScanEvidence(project, { ...item, label })
          : checkOwner({ ...item, label }, answers);
      if (problem) problems.push(problem);
    }
  }
  problems.push(...leakedSecrets(project));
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
