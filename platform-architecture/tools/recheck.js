#!/usr/bin/env node
// recheck.js: would the Verifier of today have caught what the audit found in an old run?
// Every audited claim passed the old Verifiers, so what the new one rejects shows the change, at a small cost.
//
//   node tools/recheck.js batches --project RUN --out OUT      writes OUT/recheck/batch-N.json, with no audit result in it
//   node tools/recheck.js compare --project RUN --out OUT      reads OUT/recheck/batch-N.answer.json and OUT/score.json
//
// OUT is the folder of a finished audit (KEY.json and score.json).

import fs from 'node:fs';
import path from 'node:path';
import { collectClaims, parseAnswer, verdictProofProblem } from '../zi-platform/scripts/verify_claims.js';

const BATCH = 10;
const argv = process.argv.slice(2);
const opt = (n) => (argv.includes(n) ? path.resolve(argv[argv.indexOf(n) + 1]) : null);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const stop = (m) => { console.log(m); process.exit(2); };
const project = opt('--project') ?? stop('Add --project RUN.');
const out = opt('--out') ?? stop('Add --out OUT.');
const dir = path.join(out, 'recheck');
const real = readJson(path.join(out, 'KEY.json')).rows.filter((r) => r.type === 'real');
const ids = real.map((r) => r.real);
const claims = new Map(collectClaims(project).map((c) => [c.id, c]));
const missing = ids.filter((id) => !claims.has(id));
if (missing.length) stop(`Not claims of this run: ${missing.join(', ')}`);

if (argv[0] === 'batches') {
  if (fs.existsSync(dir)) stop('The batches were already written. This check is run once.');
  fs.mkdirSync(dir, { recursive: true });
  const packets = ids.map((id) => { const { id: i, kind, claim, evidence, hash } = claims.get(id); return { id: i, kind, claim, evidence, hash }; });
  for (let i = 0; i < packets.length; i += BATCH) fs.writeFileSync(path.join(dir, `batch-${i / BATCH + 1}.json`), `${JSON.stringify({ packets: packets.slice(i, i + BATCH) }, null, 2)}\n`);
  console.log(`${packets.length} claims in ${Math.ceil(packets.length / BATCH)} batches in ${dir}.`);
} else if (argv[0] === 'compare') {
  const answers = new Map(fs.readdirSync(dir).filter((f) => f.endsWith('.answer.json')).flatMap((f) => parseAnswer(fs.readFileSync(path.join(dir, f), 'utf8'))).map((a) => [a.id, a]));
  const bad = ids.filter((id) => !['supported', 'partly', 'not_supported'].includes(answers.get(id)?.verdict));
  if (bad.length) stop(`INCOMPLETE: no verdict for ${bad.join(', ')}`);
  // Score files made before this was fixed name the packet (C003) in place of the claim. An id that is neither stops
  // the count: a silent mismatch once printed "Caught 0 of 6" when the answer was 4.
  const byPacket = new Map(real.map((r) => [r.id, r.real]));
  const wrong = new Set(readJson(path.join(out, 'score.json')).wrong.map((w) => byPacket.get(w.id) ?? w.id));
  const unknown = [...wrong].filter((id) => !ids.includes(id));
  if (unknown.length) stop(`score.json names ${unknown.join(', ')}, which the audit did not sample.`);
  // A "supported" the record would refuse does not count as support, and a wrong citation alone is not a rejection.
  const refused = ids.filter((id) => answers.get(id).verdict === 'supported' && verdictProofProblem(project, claims.get(id), answers.get(id), null));
  const rejects = (id) => { const a = answers.get(id); return a.verdict !== 'supported' && a.citation_only !== true; };
  const caught = ids.filter((id) => wrong.has(id) && rejects(id));
  const missed = ids.filter((id) => wrong.has(id) && !rejects(id));
  const extra = ids.filter((id) => !wrong.has(id) && rejects(id));
  missed.forEach((id) => console.log(`MISSED  ${id}: ${answers.get(id).reason}`));
  extra.forEach((id) => console.log(`EXTRA  ${id}: ${answers.get(id).reason}`));
  if (refused.length) console.log(`Proof the record would send back: ${refused.join(', ')}`);
  const result = { caught, missed, extra, claims: ids.length };
  fs.writeFileSync(path.join(dir, 'compare.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Caught ${caught.length} of ${wrong.size} wrong claims; rejected ${extra.length} of ${ids.length - wrong.size} the audit called correct.`);
} else stop('Commands: batches, compare');
