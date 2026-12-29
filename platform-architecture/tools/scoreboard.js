#!/usr/bin/env node
// How many of the known mistakes did a run find?  node tools/scoreboard.js KNOWN.json PROBLEMS.json
// KNOWN.json: [{ "name", "file": "part of the path", "words": "words|one|of which the report must use" }]
// It compares and counts, nothing else: it approves nothing and writes nothing. Keep KNOWN.json outside the project that is checked.
import fs from 'node:fs';

export function score(known, problems) {
  const used = new Set();
  const hits = new Map();
  // Titles first, for every item: a long description can name a neighbour's mistake and would use up its report.
  for (const text of [(p) => p.title, (p) => `${p.title} ${p.what_happens} ${p.cause}`]) {
    for (const k of known) {
      if (hits.has(k)) continue;
      const words = new RegExp(k.words, 'i');
      const hit = problems.find((p) => !used.has(p) && p.file.includes(k.file) && words.test(text(p)));
      if (hit) { used.add(hit); hits.set(k, hit); }
    }
  }
  const rows = known.map((k) => {
    const hit = hits.get(k);
    return { name: k.name, found: hit ? `${hit.file}:${hit.line} ${hit.title}` : null };
  });
  return { rows, extra: problems.filter((p) => !used.has(p)) };
}

if (process.argv[1]?.endsWith('scoreboard.js')) {
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const [knownFile, problemsFile] = process.argv.slice(2);
  if (!problemsFile) throw new Error('Use: node tools/scoreboard.js KNOWN.json PROBLEMS.json');
  const { rows, extra } = score(read(knownFile), read(problemsFile).problems);
  for (const r of rows) console.log(r.found ? `FOUND   ${r.name} -> ${r.found}` : `MISSED  ${r.name}`);
  console.log(`\n${rows.filter((r) => r.found).length} of ${rows.length} known mistakes found. ${extra.length} other reports: each is a real extra, a double or a wrong one, and only reading it tells which.`);
}
