// open_dashboard.js: opens the dashboard on one project, on a free port, and prints its address. Run again, it gives the
// address of the one that is open already. Its log and its note are kept with the results, outside the project.
//   node open_dashboard.js PROJECT [--no-open]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { home, makeFolder, saveFile } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // the real folder, also when the skill is a link to it
const SERVERS = [path.join(HERE, '../../../kit/dashboard/server.js'), path.join(process.env.CLAUDE_HOME || path.join(os.homedir(), '.claude'), 'kit/dashboard/server.js')];
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

try {
  const [folder, option] = process.argv.slice(2);
  if (!folder) throw new Error('Usage: open_dashboard.js PROJECT [--no-open]');
  const project = fs.realpathSync(folder);
  const server = SERVERS.find((f) => fs.existsSync(f));
  if (!server) throw new Error('The dashboard is not installed: run install.sh in the agents-system folder.');
  const dir = makeFolder(project);
  const [note, log] = [path.join(dir, 'dashboard-server.json'), path.join(dir, 'work', 'dashboard.log')];
  const version = ['server.js', 'index.html'].map((f) => fs.statSync(path.join(path.dirname(server), f)).mtimeMs).join('-');
  // Is it really this project that answers there, and not another program that got the port later?
  const answers = async (address) => {
    try { return (await (await fetch(`${address}api/project?project=${encodeURIComponent(project)}`, { signal: AbortSignal.timeout(4000) })).json()).root === project; } catch { return false; }
  };
  let open = null;
  try { open = JSON.parse(fs.readFileSync(note, 'utf8')); } catch { /* not open yet */ }
  if (open && await answers(open.address)) {
    if (open.version === version) { console.log(`Open already: ${open.address}#/project`); process.exit(0); }
    process.kill(open.pid); // the dashboard was updated: this one, started here, is the old one
    await wait(300);
  }
  const out = fs.openSync(log, 'w');
  const child = spawn(process.execPath, [server, '--repo', project, '--view', 'project', ...(option === '--no-open' ? ['--no-open'] : [])], { detached: true, stdio: ['ignore', out, out], cwd: dir, env: { ...process.env, ZI_HOME: home() } });
  child.unref();
  let address = null;
  for (let i = 0; i < 100 && !address; i += 1) { await wait(100); address = fs.readFileSync(log, 'utf8').match(/dashboard: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1] ?? null; }
  if (!address) throw new Error(`The dashboard did not start: ${fs.readFileSync(log, 'utf8').trim().slice(-300)}`);
  saveFile(note, `${JSON.stringify({ pid: child.pid, address, version })}\n`);
  if (!await answers(address)) throw new Error(`The dashboard runs at ${address}, but it has nothing about this project yet: run discover.js first.`);
  console.log(`Opened: ${address}#/project`);
} catch (error) { console.error(error.message); process.exitCode = 1; }
