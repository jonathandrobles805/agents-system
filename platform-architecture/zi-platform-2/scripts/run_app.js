// run_app.js: starts a copy of the project in a closed network, and lets the robot press its buttons. Never the project itself.
//   node run_app.js PROJECT propose                what the scripts can see about how it starts, and what is still to be found out
//   node run_app.js PROJECT take FILE              takes over the recipe that the AI wrote (run.json) and checks it
//   node run_app.js PROJECT prepare --said "W"     makes the copy, installs its packages and builds it: the only part that is online
//   node run_app.js PROJECT robot [--user NAME]    closed network, test data, servers, robot; once for each kind of user
//   node run_app.js PROJECT status
//
// Safety, in this order: 1. only files that git knows are copied, and no .env file: a real key cannot come along.
// 2. The copy runs where only this computer can be reached. That is tried out first: when something gets through, nothing
// starts. 3. Each kind of user begins with the same test data. 4. Everything that was started is stopped at the end.
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { both, browserTools, walk } from './robot.js';
import { folderOf, makeFolder, readJson, saveJson } from './store.js';

const ME = fileURLToPath(import.meta.url), at = (p, ...x) => path.join(folderOf(p), ...x), pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const room = (p, ...x) => at(p, 'run', ...x); // everything of this step; app/ is the copy

// ---------- the copy ----------
// An .env file holds real keys. The example file holds names and is copied.
export const SECRET_FILE = /(^|\/)(\.env(?!\.(example|sample|template|dist)$)[^/]*|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa)|credentials(\.json|\.yml\.enc)?|master\.key|service-?account[\w-]*\.json|[^/]+\.(pem|p12|pfx|key|keystore|jks))$/i;
export function copyProject(project) {
  const r = spawnSync('git', ['-C', project, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1e9 }); if (r.status !== 0) throw new Error('The copy is made from the files that git knows, and this project is not on git.');
  const app = room(project, 'app'), files = [...new Set(r.stdout.split('\0'))].filter(Boolean), secret = (f) => SECRET_FILE.test(f) && !(/(^|\/)\.npmrc$/.test(f) && !/_(authToken|password|auth)\s*=\s*(?!\$\{)/.test(fs.readFileSync(path.join(project, f), 'utf8'))), left = files.filter(secret), take = files.filter((f) => !left.includes(f)); let made = 0;
  const mark = path.join(app, '.zi-copy'), old = new Set(fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').split('\n') : []); if (fs.existsSync(app) && !fs.existsSync(mark)) throw new Error(`${app} exists and is no copy of this skill.`);
  fs.mkdirSync(app, { recursive: true }); for (const f of old) if (f && !take.includes(f)) fs.rmSync(path.join(app, f), { force: true });
  for (const f of take) { const from = path.join(project, f), to = path.join(app, f); let s; try { s = fs.lstatSync(from); } catch { continue; } if (!s.isFile()) { if (s.isSymbolicLink()) { const t = fs.readlinkSync(from); if (!path.isAbsolute(t) && path.resolve(path.dirname(from), t).startsWith(project + path.sep)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.rmSync(to, { force: true }); fs.symlinkSync(t, to); } } continue; } const o = fs.existsSync(to) ? fs.statSync(to) : null; if (o && o.size === s.size && fs.readFileSync(to).equals(fs.readFileSync(from))) continue; fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); fs.chmodSync(to, s.mode); made += 1; }
  fs.writeFileSync(mark, take.join('\n')); return { app, files: take.length, made, left };
}

// ---------- what can be seen about how it starts ----------
export function propose(project) {
  const files = spawnSync('git', ['-C', project, 'ls-files'], { encoding: 'utf8', maxBuffer: 1e9 }).stdout.split('\n').filter(Boolean), text = (f) => { try { return fs.readFileSync(path.join(project, f), 'utf8'); } catch { return ''; } }, has = (re) => files.filter((f) => re.test(f));
  const r = { install: [], build: [], services: [], env: {}, setup: [], start: [], open: [], users: [{ name: 'Visitor' }] }, seen = [], open = [];
  if (files.includes('package.json')) { const s = JSON.parse(text('package.json') || '{}').scripts ?? {}, pm = files.includes('pnpm-lock.yaml') ? 'pnpm' : files.includes('yarn.lock') ? 'yarn' : files.includes('bun.lock') || files.includes('bun.lockb') ? 'bun' : 'npm'; r.install.push(pm === 'npm' ? (files.includes('package-lock.json') ? 'npm ci' : 'npm install') : pm === 'yarn' ? 'yarn install --immutable' : `${pm} install --frozen-lockfile`); if (s.build) r.build.push(`${pm} run build`); const go = s.start ? 'start' : s.dev ? 'dev' : s.serve ? 'serve' : null; if (go) r.start.push({ name: 'app', run: `${pm} run ${go}`, ready: 'http://localhost:3000/' }); seen.push(...Object.entries(s).filter(([k]) => /start|dev|serve|build|seed|migrate|setup|db|e2e/i.test(k)).map(([k, v]) => `package.json, ${k}: ${v}`)); }
  if (has(/(^|\/)manage\.py$/).length) { const d = path.posix.dirname(has(/(^|\/)manage\.py$/)[0]), c = d === '.' ? '' : `cd ${d} && `; r.install.push('python3 -m venv .zi-venv && .zi-venv/bin/pip install -r requirements.txt'); r.setup.push(`${c}$PWD/.zi-venv/bin/python manage.py migrate`); r.start.push({ name: 'app', run: `${c}$PWD/.zi-venv/bin/python manage.py runserver 127.0.0.1:8000 --noreload`, ready: 'http://127.0.0.1:8000/' }); }
  else if (has(/(^|\/)(requirements[\w.-]*\.txt|pyproject\.toml)$/).length && !r.start.length) { r.install.push('python3 -m venv .zi-venv && .zi-venv/bin/pip install -r requirements.txt'); open.push('the command that starts this Python program'); }
  if (files.includes('bin/rails')) { r.install.push('bundle install'); r.setup.push('bin/rails db:prepare'); r.start.push({ name: 'app', run: 'bin/rails server -b 127.0.0.1 -p 3000', ready: 'http://127.0.0.1:3000/' }); }
  if (files.includes('artisan')) { r.install.push('composer install --no-interaction'); r.setup.push('php artisan migrate --seed --force'); r.start.push({ name: 'app', run: 'php artisan serve --host=127.0.0.1 --port=8000', ready: 'http://127.0.0.1:8000/' }); }
  if (files.includes('go.mod') && !r.start.length) { r.build.push('go build -o .zi-app ./...'); open.push('which Go program is the server'); }
  const all = has(/(^|\/)(docker-compose|compose)[\w.-]*\.ya?ml$|(^|\/)(package\.json|requirements[\w.-]*\.txt|Gemfile|go\.mod|composer\.json|pyproject\.toml)$/).map(text).join('\n'); if (/postgres|"pg"|psycopg/i.test(all)) r.services.push('postgres'); if (/\bredis\b/i.test(all)) r.services.push('redis'); if (/mysql|mariadb/i.test(all)) open.push('it seems to need MySQL: only PostgreSQL, Redis and files such as SQLite can be started here'); if (/mongo/i.test(all)) open.push('it seems to need MongoDB, which cannot be started here'); r.services.push('mail');
  for (const f of has(/(^|\/)\.env\.(example|sample|template|dist)$|(^|\/)env\.example$/).slice(0, 4)) for (const m of text(f).matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z\d_]+)[ \t]*=[ \t]*(.*)$/gm)) if (!(m[1] in r.env)) r.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2').replace(/\s+#.*$/, '');
  for (const f of has(/(^|\/)(README|CONTRIBUTING|DEVELOPMENT|INSTALL)[\w.-]*\.(md|rst|txt)$/i).slice(0, 4)) seen.push(`read ${f} for how it is started and which test users it has`);
  seen.push(...has(/(^|\/)(seeds?|fixtures?|factories)(\/|\.\w+$)|global-setup\.\w+$|(^|\/)playwright\.config\./i).slice(0, 12).map((f) => `may make test data or start the app: ${f}`));
  if (!r.start.length) open.push('the command that starts the app'); open.push('the kinds of users, and how each one signs in with test data'); return { recipe: r, seen, open };
}

const line = (s) => typeof s === 'string' && s.trim().length > 0;
export function checkRecipe(r) {
  const wrong = [], local = (u) => { try { const h = new URL(u).hostname; return h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '[::1]'; } catch { return false; } };
  for (const k of ['install', 'build', 'setup', 'services', 'state']) if (r[k] !== undefined && !(Array.isArray(r[k]) && r[k].every(line))) wrong.push(`${k} must be a list of lines`);
  for (const s of r.services ?? []) if (!['postgres', 'redis', 'mail'].includes(s)) wrong.push(`the service ${s} cannot be started here (postgres, redis and mail can)`);
  if (!r.start?.length) wrong.push('start is empty'); for (const s of r.start ?? []) { if (!line(s.name) || !line(s.run)) wrong.push('each start needs a name and a run'); if (s.ready && !local(s.ready)) wrong.push(`ready must be an address of this computer: ${s.ready}`); }
  for (const u of r.open ?? []) if (!local(u)) wrong.push(`open must hold addresses of this computer: ${u}`); if (!r.open?.length) wrong.push('open is empty: where does the robot begin?');
  if (!r.users?.length) wrong.push('users is empty'); const names = new Set(); for (const u of r.users ?? []) { if (!line(u.name) || names.has(u.name)) wrong.push('each user needs a name of its own'); names.add(u.name); for (const o of u.open ?? []) if (!local(o)) wrong.push(`${u.name}: ${o} is no address of this computer`); for (const s of u.login ?? []) if (!['open', 'fill', 'press', 'key', 'remember', 'wait', 'gone'].some((k) => k in s)) wrong.push(`${u.name}: a login step says nothing that the robot knows (open, fill, press, key, remember, wait, gone)`); }
  for (const [k, v] of Object.entries(r.env ?? {})) { if (typeof v !== 'string') wrong.push(`env ${k} must be a text`); else if (/^(sk|rk|pk)_live_|^AKIA[A-Z\d]{16}$|^gh[pousr]_\w{30,}|^xox[bap]-|-----BEGIN/.test(v)) wrong.push(`env ${k} looks like a real key: give a made-up one`); }
  for (const f of Object.keys(r.files ?? {})) if (path.isAbsolute(f) || f.split(/[\\/]/).includes('..')) wrong.push(`files: ${f} must stand inside the copy`);
  return wrong;
}

// ---------- the closed network ----------
const LOOPBACK = `ip link set lo up 2>/dev/null || ifconfig lo up 2>/dev/null || python3 -c "import socket,fcntl,struct;s=socket.socket();fcntl.ioctl(s,0x8914,struct.pack('16sH14s',b'lo',0x49,b''))" 2>/dev/null || perl -e 'socket(S,2,2,0);ioctl(S,0x8914,pack("a16s","lo",0x49).("\\0"x14)) or exit 1'`;
/** With a process space of its own (Linux), all that was started ends together with the robot, also after a crash.
 *  How this computer can close the network for a program and all that it starts; null when it cannot. */
export function wall() {
  if (process.platform === 'linux') { const own = ['--pid', '--fork', '--kill-child', '--mount-proc']; for (const how of process.getuid() === 0 ? [['-n', ...own], ['-n']] : [['-Un', '--map-current-user', '--keep-caps', ...own], ['-Urn', ...own], ['-Urn']]) if (spawnSync('unshare', [...how, 'sh', '-c', LOOPBACK]).status === 0) return (args) => ['unshare', [...how, 'sh', '-c', `${LOOPBACK}; exec "$@"`, 'sh', ...args]]; return null; }
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec')) return (args) => ['/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))(allow network-outbound (remote unix-socket))', ...args]];
  return null;
}
/** Can anything be reached outside? Tried by number and by name. Returns what got through. */
export async function leaks(more = []) {
  const tryIt = (host, port) => new Promise((done) => { const s = net.connect({ host, port }); const end = (r) => { s.destroy(); done(r); }; s.setTimeout(2500, () => end(null)); s.once('connect', () => end(`${host}:${port}`)); s.once('error', () => end(null)); });
  return (await Promise.all([['1.1.1.1', 443], ['8.8.8.8', 53], ['2606:4700:4700::1111', 443], ['example.com', 80], ['api.stripe.com', 443], ...more].map(([h, p]) => tryIt(h, p)))).filter(Boolean);
}

// ---------- services for the copy ----------
const kids = new Set();
function run(cmd, { cwd, env, log, uid, gid }) { const out = fs.openSync(log, 'a'), k = spawn('sh', ['-c', cmd], { cwd, env, stdio: ['ignore', out, out], detached: true, ...(uid === undefined ? {} : { uid, gid }) }); fs.closeSync(out); kids.add(k); k.once('exit', (code) => { k.code = code ?? 1; kids.delete(k); }); return k; }
const stop = async (k) => { if (!k || k.code !== undefined) return; for (const s of ['SIGINT', 'SIGTERM', 'SIGKILL']) { try { process.kill(-k.pid, s); } catch { return; } for (let i = 0; i < 30 && k.code === undefined; i += 1) await pause(100); if (k.code !== undefined) { try { process.kill(-k.pid, 'SIGKILL'); } catch { /* all gone */ } return; } } };
const tail = (f, n = 12) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').slice(-n).join('\n'); } catch { return ''; } };
const listens = (port) => new Promise((done) => { const s = net.connect({ host: '127.0.0.1', port }); s.once('connect', () => { s.destroy(); done(true); }); s.once('error', () => done(false)); });
const waitFor = async (what, ok, { seconds = 60, kid, log } = {}) => { for (let i = 0; i < seconds * 4; i += 1) { if (await ok()) return; if (kid?.code !== undefined) throw new Error(`${what} stopped by itself.\n${tail(log)}`); await pause(250); } throw new Error(`${what} did not get ready in ${seconds} seconds.\n${tail(log)}`); };

function postgresTools() { const dirs = [...(process.env.PATH ?? '').split(':'), ...(fs.existsSync('/usr/lib/postgresql') ? fs.readdirSync('/usr/lib/postgresql').sort((a, b) => b - a).map((v) => `/usr/lib/postgresql/${v}/bin`) : []), ...['/opt/homebrew/opt', '/usr/local/opt'].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((x) => /^postgresql/.test(x)).sort().reverse().map((x) => `${d}/${x}/bin`) : []))]; return dirs.find((d) => fs.existsSync(path.join(d, 'initdb')) && fs.existsSync(path.join(d, 'postgres'))); }
const SERVICES = {
  // PostgreSQL will not run as the administrator, so there it gets a user without rights.
  async postgres(dir, ctx) {
    const bin = postgresTools(); if (!bin) throw new Error('PostgreSQL is not installed on this computer, and the app needs it.'); const data = path.join(dir, 'postgres'), log = path.join(ctx.logs, 'postgres.log'); let who = {};
    if (process.getuid?.() === 0) { const row = ['postgres', 'nobody'].map((n) => fs.readFileSync('/etc/passwd', 'utf8').split('\n').find((l) => l.startsWith(`${n}:`))).find(Boolean)?.split(':'); who = { uid: Number(row[2]), gid: Number(row[3]) }; }
    fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(log, '', { flag: 'a' }); if (who.uid !== undefined) { spawnSync('chown', ['-R', `${who.uid}:${who.gid}`, data, log]); for (let d = path.dirname(data); d !== path.dirname(d); d = path.dirname(d)) { const m = fs.statSync(d).mode; if (!(m & 1)) { ctx.opened.push([d, m]); fs.chmodSync(d, m | 1); } } }
    const env = { ...ctx.env, LC_ALL: 'C' }; if (!fs.existsSync(path.join(data, 'PG_VERSION'))) { const r = spawnSync(path.join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8'], { env, cwd: data, encoding: 'utf8', ...who }); if (r.status !== 0) throw new Error(`The test database could not be made.\n${r.stderr}`); }
    const k = run(`exec "${path.join(bin, 'postgres')}" -D "${data}" -p 5432 -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off`, { cwd: data, env, log, ...who }); await waitFor('The test database', async () => spawnSync(path.join(bin, 'pg_isready'), ['-h', '127.0.0.1', '-p', '5432'], { env }).status === 0, { kid: k, log }); return k;
  },
  async redis(dir, ctx) { const d = path.join(dir, 'redis'), log = path.join(ctx.logs, 'redis.log'); fs.mkdirSync(d, { recursive: true }); const k = run(`exec redis-server --port 6379 --bind 127.0.0.1 --dir "${d}"`, { cwd: d, env: ctx.env, log }); await waitFor('Redis', () => listens(6379), { kid: k, log }); return k; },
  // Takes every mail and keeps it as a file, so that a mail that is sent is a mail that can be read, and nobody gets it.
  async mail(dir, ctx) { const box = room(ctx.project, 'mail'); fs.mkdirSync(box, { recursive: true }); let n = 0; const server = net.createServer((s) => { let data = false, text = ''; s.write('220 test\r\n'); s.on('error', () => {}); let rest = ''; s.on('data', (b) => { rest += b.toString('latin1'); let i; while ((i = rest.indexOf('\r\n')) >= 0) { const l = rest.slice(0, i); rest = rest.slice(i + 2); if (data) { if (l === '.') { data = false; n += 1; fs.writeFileSync(path.join(box, `${Date.now()}-${n}.eml`), text); text = ''; s.write('250 ok\r\n'); } else text += `${l}\n`; } else if (/^DATA/i.test(l)) { data = true; s.write('354 go\r\n'); } else if (/^EHLO/i.test(l)) s.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n'); else if (/^AUTH LOGIN/i.test(l)) s.write('334 VXNlcm5hbWU6\r\n'); else if (/^AUTH/i.test(l)) s.write('235 ok\r\n'); else if (/^QUIT/i.test(l)) s.end('221 bye\r\n'); else if (/^[A-Za-z\d+/=]{4,}$/.test(l) && !/^(MAIL|RCPT|RSET|NOOP|HELO)/i.test(l)) s.write(s.half ? '235 ok\r\n' : '334 UGFzc3dvcmQ6\r\n'), s.half = !s.half; else s.write('250 ok\r\n'); } }); }); await new Promise((ok, no) => { server.once('error', no); server.listen(1025, '127.0.0.1', ok); }); return { server }; },
};
const end = async (k) => (k?.server ? new Promise((r) => { k.server.close(r); setTimeout(r, 500); }) : stop(k));

/** The surroundings of the copy. Nothing of the owner's own settings goes in: only what a program needs to run. */
export function cleanEnv(recipe, project) { const keep = {}; for (const k of ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'TZ', 'SHELL', 'GOROOT', 'JAVA_HOME', 'NVM_DIR', 'PLAYWRIGHT_BROWSERS_PATH']) if (process.env[k]) keep[k] = process.env[k]; const own = room(project, 'home'); fs.mkdirSync(own, { recursive: true }); return { ...keep, HOME: own, CI: '1', NEXT_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', ...recipe.env }; }
// What a company network needs to download packages.
const online = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => /^((https?|no|all)_proxy|node_extra_ca_certs|ssl_cert_(file|dir)|requests_ca_bundle|curl_ca_bundle|git_ssl_cainfo|npm_config_(?!prefix)\w+|pip_\w+|bundle_\w+|composer_\w+|goproxy|gonosumdb|goprivate)$/i.test(k)));
const command = (cmd, ctx, log, minutes) => { const r = spawnSync('sh', ['-c', cmd], { cwd: ctx.app, env: ctx.env, encoding: 'utf8', timeout: minutes * 60_000, maxBuffer: 1e9 }); fs.appendFileSync(log, `$ ${cmd}\n${r.stdout ?? ''}${r.stderr ?? ''}\n`); if (r.status !== 0) throw new Error(`This did not work: ${cmd}\n${r.error?.code === 'ETIMEDOUT' ? `It took more than ${minutes} minutes.` : `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-14).join('\n')}`); };
const hash = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');

export function prepare(project, said) {
  const recipe = readJson(at(project, 'run.json')); if (!recipe) throw new Error('There is no recipe yet: run propose first, then take.'); if (!said?.trim()) throw new Error('This downloads the packages of the project and runs its code. Only the owner can say yes: add --said "THEIR WORDS".');
  const c = copyProject(project), logs = room(project, 'logs'); fs.mkdirSync(logs, { recursive: true }); for (const [f, t] of Object.entries(recipe.files ?? {})) { fs.mkdirSync(path.dirname(path.join(c.app, f)), { recursive: true }); fs.writeFileSync(path.join(c.app, f), t); }
  const env = { ...cleanEnv(recipe, project), ...online() }, log = path.join(logs, 'prepare.log'); fs.writeFileSync(log, '');
  // A company's own package store asks for the sign-in that stands in the person's home folder, so only installing sees that.
  for (const x of recipe.install ?? []) command(x, { app: c.app, env: { ...env, HOME: process.env.HOME ?? env.HOME } }, log, 30); for (const x of recipe.build ?? []) command(x, { app: c.app, env }, log, 30);
  fs.rmSync(room(project, 'state'), { recursive: true, force: true }); saveJson(room(project, 'ready.json'), { said, when: new Date().toISOString(), recipe: hash(recipe), files: c.files, left_out: c.left }); return c;
}

export const fileOf = (user) => `robot-${user.toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/-+$/, '')}`;

// ---------- inside the closed network ----------
async function inside(project, only) {
  const say = (x) => console.log(x), out = await leaks(); if (out.length) throw new Error(`The network is not closed: ${out.join(', ')} could be reached. Nothing was started.`); say('The network is closed: nothing outside this computer can be reached.');
  const recipe = readJson(at(project, 'run.json')), logs = room(project, 'logs'), env = cleanEnv(recipe, project), ctx = { project, app: room(project, 'app'), env, logs, opened: [] }, data = room(project, 'data'), state = room(project, 'state'), paths = (recipe.state ?? []).map((x) => path.join(ctx.app, x)); let up = [];
  const services = async () => { for (const s of recipe.services ?? []) up.push(await SERVICES[s](data, ctx)); }, down = async () => { for (const k of up.reverse()) await end(k); up = []; };
  const keep = (from, to) => { fs.rmSync(to, { recursive: true, force: true }); if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); const r = spawnSync('cp', ['-a', from, to]); if (r.status !== 0) throw new Error(`The test data could not be copied: ${r.stderr}`); } };
  const servers = async () => { for (const s of recipe.start) { const log = path.join(logs, `${s.name}.log`), k = run(s.run, { cwd: ctx.app, env: { ...env, ...s.env }, log }); up.push(k); if (s.ready) await waitFor(`"${s.name}"`, async () => { try { const r = await fetch(s.ready, { redirect: 'manual', signal: AbortSignal.timeout(5000) }); return r.status > 0; } catch { return false; } }, { seconds: s.seconds ?? 120, kid: k, log }); } };
  try {
    const mark = path.join(state, 'made.json'), now = hash([recipe.setup, recipe.services, recipe.env, recipe.files, recipe.state, recipe.seeded]);
    if (readJson(mark)?.is !== now) {
      say('Making the test data.'); fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(state, { recursive: true, force: true }); await services(); for (const x of recipe.setup ?? []) command(x, ctx, path.join(logs, 'setup.log'), 20);
      if (recipe.seeded?.length) { await servers(); for (const x of recipe.seeded) command(x, ctx, path.join(logs, 'setup.log'), 20); } // what can only be done while the app runs
      await down(); keep(data, path.join(state, 'data')); paths.forEach((p, i) => keep(p, path.join(state, `app-${i}`))); saveJson(mark, { is: now, when: new Date().toISOString() });
    }
    const begin = async () => { keep(path.join(state, 'data'), data); paths.forEach((p, i) => keep(path.join(state, `app-${i}`), p)); await services(); await servers(); };
    for (const u of recipe.users) {
      if (only && u.name !== only) continue; const out = room(project, `${fileOf(u.name)}.json`), all = { recipe, user: u, out, pictures: room(project, 'pictures'), logs: recipe.start.map((s) => path.join(logs, `${s.name}.log`)), say }; say(`Robot as ${u.name}, on fresh test data.`);
      try {
        await begin(); const r = await walk({ ...all, revive: async () => { await down(); await begin(); } }), unsure = r.presses.filter((p) => ['Gives an error', 'Nothing seen'].includes(p.result) && p.steps); await down();
        if (unsure.length) { say(`  ${unsure.length} buttons gave an error or did nothing: pressing them again on fresh test data.`); await begin(); const two = await walk({ ...all, again: unsure }); r.presses = r.presses.map((p) => (unsure.includes(p) ? both(p, two.presses[unsure.indexOf(p)]) : p)); }
        saveJson(out, { ...readJson(out), screens: r.screens, presses: r.presses, checked_twice: unsure.length }); const n = (x) => r.presses.filter((p) => p.result === x).length; say(`${u.name}: ${r.screens.length} screens, ${r.presses.length} buttons: ${n('Works')} work, ${n('Gives an error')} give an error, ${n('Nothing seen')} nothing seen, ${n('Not reached')} not reached.`);
      } catch (e) { say(`${u.name}: the robot stopped. ${e.message}`); saveJson(out, { screens: [], presses: [], ...readJson(out), user: u.name, finished: false, stopped: e.message }); } finally { await down(); }
    }
  } finally { await down(); for (const k of kids) await stop(k); for (const [d, m] of ctx.opened) fs.chmodSync(d, m); }
}

export function robot(project, only) {
  const recipe = readJson(at(project, 'run.json')), ready = readJson(room(project, 'ready.json')); if (!ready) throw new Error('The copy is not ready: run prepare first.'); const close = wall();
  if (!close) throw new Error(process.platform === 'win32' ? 'Windows has no simple way to close the network for one program. Run this inside WSL.' : 'This computer cannot close the network for one program, so the app is not started: a real payment or mail could leave it.');
  if (!fs.existsSync(path.join(browserTools(), 'node_modules', 'playwright'))) throw new Error('The browser robot is not installed yet.'); if (only && !recipe.users.some((u) => u.name === only)) throw new Error(`There is no user ${only}.`);
  const lock = room(project, 'busy'), alive = (pid) => { try { process.kill(pid, 0); return pid !== process.pid; } catch { return false; } }; if (fs.existsSync(lock) && alive(Number(fs.readFileSync(lock, 'utf8')))) throw new Error('The robot is already running for this project.'); fs.writeFileSync(lock, String(process.pid));
  const [cmd, args] = close([process.execPath, ME, project, 'inside', ...(only ? ['--user', only] : [])]), k = spawn(cmd, args, { stdio: ['pipe', 'inherit', 'inherit'], env: { ...process.env, ZI_INSIDE: '1' } }); // the robot stops when this pipe closes, so also when this program is killed
  for (const x of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(x, () => k.stdin.end()); return new Promise((done, no) => { k.once('error', no); k.once('exit', (c) => { fs.rmSync(lock, { force: true }); done(c ?? 1); }); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [where, what, ...rest] = process.argv.slice(2), option = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest[i + 1]; };
  try {
    if (!where) throw new Error('Usage: run_app.js PROJECT propose | take FILE | prepare --said "WORDS" | robot [--user NAME] | status'); const project = fs.realpathSync(where); makeFolder(project);
    if (what === 'propose') console.log(JSON.stringify(propose(project), null, 1));
    else if (what === 'take') { const r = JSON.parse(fs.readFileSync(rest[0], 'utf8')), wrong = checkRecipe(r); if (wrong.length) throw new Error(`Nothing was kept. ${wrong.join('; ')}`); saveJson(at(project, 'run.json'), r); console.log('The recipe is kept.'); }
    else if (what === 'prepare') { const c = prepare(project, option('said')); console.log(`The copy is ready: ${c.files} files.${c.left.length ? ` Left out, because they can hold real keys: ${c.left.join(', ')}.` : ''}`); }
    else if (what === 'robot') process.exit(await robot(project, option('user')));
    else if (what === 'inside') { if (!process.env.ZI_INSIDE) throw new Error('Use robot.'); process.on('exit', () => { for (const k of kids) try { process.kill(-k.pid, 'SIGKILL'); } catch { /* gone */ } }); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1)); process.stdin.on('end', () => process.exit(1)).resume(); await inside(project, option('user')); process.exit(0); }
    else console.log(JSON.stringify({ recipe: Boolean(readJson(at(project, 'run.json'))), ready: readJson(room(project, 'ready.json'))?.when ?? null, wall: Boolean(wall()), browser: fs.existsSync(path.join(browserTools(), 'node_modules', 'playwright')) }));
  } catch (e) { console.error(process.env.ZI_DEBUG ? e.stack : e.message); process.exit(1); }
}
