// The tests keep their results in a temporary place, never in the home folder of the person who runs them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-home-'));
// No test waits for the owner's word about SCIP; part 10 tests that question.
fs.writeFileSync(path.join(process.env.ZI_HOME, 'tools-choice.json'), '{"answer":"no"}');
