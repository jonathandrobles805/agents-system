#!/usr/bin/env node
// scope.js: does a claim say more than its proof? Used by parts.js and runner.js on what the Readers write.
//
//   node scope.js search "createOrder(" [--in file|part|project] [--file PATH ...] [--area AREA-ID]
//                          print the "searches" entry for a claim: the text and every line that contains it
//
// Every command takes --project DIR (default: the current folder).
//
// Why: in the flaskbb and linkding scored runs nearly every failed claim was true of the lines it cited and false
// a little further away ("only", "every", "never"). A Reader sees one part of the code, so nothing it writes may
// reach further than what it searched. A script can check that; an instruction alone did not hold.
//
// What it cannot check: whether the searched text is the right one for the claim. The Verifier judges that, so the
// searches are shown in its packet.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEnvFile, isEnvTemplate, listFiles } from './inspect_project.js';

export const SCOPES = { cited_lines: 'in the cited lines', file: 'in the cited files', part: 'in this part of the code', project: 'in the whole project' };

// Words that claim something about every case. "most" is here because it claims a count nobody made.
const ABSOLUTE = /\b(only|solely|every|everything|everyone|everywhere|never|always|all|any|anything|anyone|anywhere|each|entire|entirely|no|none|nothing|nobody|nowhere|most|sole|exclusively)\b/gi;

// Long enough for what happens, when, and why. A limit of 220 and one sentence made claims true and empty: in the first
// pilot 61 of 61 were correct, and 2 of 45 important findings kept their meaning.
const MAX_STATEMENT = 600;
const MAX_CONSEQUENCE = 400;
// More hits than this were not read one by one; the claim needs a narrower text or a narrower scope.
const MAX_HITS = 40;
const MIN_SEARCH = 3;
const MAX_FILE_BYTES = 1_000_000;

const withoutCode = (text) => String(text ?? '').replace(/`[^`]*`/g, ' x ');

// Code in backticks and quoted phrases are someone else's wording, not the claim's.
export function absoluteWords(text) {
  const own = withoutCode(text)
    .replace(/"[^"\s]*\s[^"]*"/g, ' ') // a quoted phrase; one quoted word is still the claim's own word
    .replace(/\bat most\b/gi, ' ') // a limit, not a count of cases
    .replace(/[\w]+(?:[-.][\w]+)+/g, ' '); // read-only, Promise.all, no-store
  return [...new Set((own.match(ABSOLUTE) ?? []).map((w) => w.toLowerCase()))];
}

// Every line that contains the text exactly (case counts), as "file:line".
export function searchProject(project, text, files = null) {
  const wanted = files ? new Set(files) : null;
  const hits = [];
  for (const file of listFiles(project)) {
    if ((isEnvFile(file) && !isEnvTemplate(file)) || (wanted && !wanted.has(file))) continue;
    const full = path.join(project, file);
    if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
    const buf = fs.readFileSync(full);
    if (buf.includes(0)) continue;
    buf.toString('utf8').split('\n').forEach((line, i) => { if (line.includes(text)) hits.push(`${file}:${i + 1}`); });
  }
  return hits;
}

const citedFiles = (item) => [...new Set((item.evidence ?? []).filter((e) => e.type === 'code').map((e) => e.file))];

function filesInScope(item, partFiles) {
  if (item.scope === 'project') return null;
  if (item.scope === 'part') return partFiles;
  return citedFiles(item);
}

// Problems with one behaviour answer: its length, its scope, and the searches behind its absolute words.
export function behaviourScopeProblems(project, b, partFiles) {
  const problems = [];
  const text = String(b.statement ?? '');
  if (!SCOPES[b.scope]) return [`${b.id}: "scope" must be one of ${Object.keys(SCOPES).join(', ')}.`];
  const consequence = String(b.consequence ?? '');
  if (text.length > MAX_STATEMENT) problems.push(`${b.id}: ${text.length} characters, more than ${MAX_STATEMENT}. This holds more than one finding. Split it by finding, not by sentence.`);
  if (consequence.length > MAX_CONSEQUENCE) problems.push(`${b.id}: the consequence has ${consequence.length} characters, more than ${MAX_CONSEQUENCE}.`);
  if (!b.none && !b.unknown) {
    if (!b.importance) problems.push(`${b.id}: say how bad it is, in "importance": high, medium or low.`);
    if (['high', 'medium'].includes(b.importance) && !consequence.trim()) problems.push(`${b.id}: ${b.importance}, but no "consequence". Say what goes wrong, for whom or what, and when.`);
  }
  // "no" is how a loss is described ("has no order"), so in a consequence it is left to the Verifier.
  const words = [...new Set([...absoluteWords(text), ...absoluteWords(consequence).filter((w) => !['no', 'none'].includes(w))])];
  const searches = b.searches ?? [];
  if ((words.length || b.none) && b.scope !== 'cited_lines' && !searches.length) {
    problems.push(`${b.id}: ${words.length ? `says "${words.join('", "')}"` : 'says there is none'} ${SCOPES[b.scope]}, with no search behind it. Remove the word, narrow the scope, or add "searches" (scope.js search prints the entry).`);
  }
  if (b.none && b.scope === 'cited_lines') problems.push(`${b.id}: "none" is about the part, so its scope cannot be cited_lines.`);
  if (searches.length && b.scope === 'cited_lines') problems.push(`${b.id}: a claim about the cited lines needs no search. Widen the scope or drop "searches".`);
  for (const s of searches) {
    if (String(s.text ?? '').trim().length < MIN_SEARCH) {
      problems.push(`${b.id}: a search text needs at least ${MIN_SEARCH} characters.`);
      continue;
    }
    const real = searchProject(project, s.text, filesInScope(b, partFiles));
    const listed = new Set(s.hits ?? []);
    const missed = real.filter((h) => !listed.has(h));
    const invented = [...listed].filter((h) => !real.includes(h));
    if (real.length > MAX_HITS) problems.push(`${b.id}: "${s.text}" is on ${real.length} lines, too many to have been read one by one. Search a narrower text.`);
    else if (missed.length) problems.push(`${b.id}: "${s.text}" is also at ${missed.slice(0, 5).join(', ')}, which the claim does not list. Read those lines, then correct the claim or list them.`);
    if (invented.length) problems.push(`${b.id}: "${s.text}" is not at ${invented.slice(0, 5).join(', ')}.`);
  }
  return problems;
}

const MAX_EFFECT = 300;
const REACH = Object.keys(SCOPES); // narrowest first

// An effect says what facts add up to. It has no proof of its own, so it may not reach further than its facts.
export function effectProblems(effects, behaviour) {
  const problems = [];
  const facts = new Map((behaviour ?? []).map((b) => [b.id, b]));
  const ids = new Set();
  for (const e of effects ?? []) {
    if (ids.has(e.id)) problems.push(`${e.id} is used twice.`);
    ids.add(e.id);
    const linked = (e.follows_from ?? []).map((id) => facts.get(id));
    if (linked.includes(undefined)) problems.push(`${e.id}: follows_from names a behaviour answer this part does not have.`);
    const known = linked.filter(Boolean);
    if (known.some((b) => b.unknown)) problems.push(`${e.id}: rests on an answer marked unknown. Nothing can follow from it.`);
    const widest = Math.max(-1, ...known.map((b) => REACH.indexOf(b.scope)));
    if (REACH.indexOf(e.scope) > widest) problems.push(`${e.id}: speaks of what happens ${SCOPES[e.scope]}, further than any fact it follows from. Narrow its scope, or prove a wider fact.`);
    if (String(e.statement).length > MAX_EFFECT) problems.push(`${e.id}: ${e.statement.length} characters; an effect has at most ${MAX_EFFECT}.`);
    // "no" is how a loss is described ("has no order"), so it is left to the Verifier here.
    const words = absoluteWords(e.statement).filter((w) => !['no', 'none'].includes(w));
    if (words.length) problems.push(`${e.id}: says "${words.join('", "')}". Name the path, function or data affected instead.`);
  }
  return problems;
}

// A sentence about a web page or a gap: an absolute word is allowed when the quoted proof itself says it.
export function quotedWordProblems(label, text, evidence = [], allowed = []) {
  const quotes = evidence.map((e) => String(e.quote ?? '').toLowerCase()).join(' ');
  const words = absoluteWords(text).filter((w) => !allowed.includes(w) && !new RegExp(`\\b${w}\\b`).test(quotes));
  return words.length ? [`${label}: says "${words.join('", "')}", which its quoted proof does not. Say what the proof shows, with its limits.`] : [];
}

// Descriptions (a part's job, what a connection carries, a workflow step) have no field for a search, so they may
// not make absolute claims at all. The same fact belongs in a behaviour answer, with its search.
export function plainProblems(label, text) {
  const words = absoluteWords(text);
  return words.length ? [`${label}: "${words.join('", "')}" claims every case. Say what the cited lines show, or move the claim to a behaviour answer with its searches.`] : [];
}

function main(argv) {
  const value = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
  const project = path.resolve(value('--project') ?? '.');
  if (argv[0] !== 'search' || !argv[1] || argv[1].startsWith('--')) return console.log('Use: scope.js search "text" [--in file|part|project] [--file PATH] [--area AREA-ID] [--project DIR]'), 2;
  const scope = value('--in') ?? 'project';
  let files = null;
  if (scope === 'file') files = argv.flatMap((a, i) => (a === '--file' ? [argv[i + 1]] : []));
  else if (scope === 'part') {
    const plan = path.join(project, 'architecture', 'data', 'reading-plan.json');
    files = fs.existsSync(plan) ? JSON.parse(fs.readFileSync(plan, 'utf8')).parts.find((p) => p.id === value('--area'))?.files : null;
    if (!files) return console.log('--in part needs --area with an id from reading-plan.json.'), 2;
  } else if (scope !== 'project') return console.log('--in must be file, part or project.'), 2;
  if (files && !files.length) return console.log('--in file needs at least one --file.'), 2;
  console.log(JSON.stringify({ text: argv[1], hits: searchProject(project, argv[1], files) }, null, 2));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
