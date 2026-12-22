// scope.js: how far a claim reaches, and a plain-text search of the project.
//
// The search checks what a Verifier says it looked for. The scopes were part of writing rules tried in two pilots and
// dropped (see LESSONS.md); they are kept so that the records of those pilots can still be read.

import fs from 'node:fs';
import path from 'node:path';
import { isEnvFile, isEnvTemplate, listFiles } from './inspect_project.js';

export const SCOPES = { cited_lines: 'in the cited lines', file: 'in the cited files', part: 'in this part of the code', project: 'in the whole project' };

const MAX_FILE_BYTES = 1_000_000;

// Every line that contains the text exactly (case counts), as "file:line".
export function searchProject(project, text) {
  const hits = [];
  for (const file of listFiles(project)) {
    if (isEnvFile(file) && !isEnvTemplate(file)) continue;
    const full = path.join(project, file);
    if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
    const buf = fs.readFileSync(full);
    if (buf.includes(0)) continue;
    buf.toString('utf8').split('\n').forEach((line, i) => { if (line.includes(text)) hits.push(`${file}:${i + 1}`); });
  }
  return hits;
}
