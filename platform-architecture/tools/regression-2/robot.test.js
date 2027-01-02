// The robot on a small app made for it: every button here has one known truth, and the robot must find exactly that.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const S = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../zi-platform-2/scripts'), { both, browserTools, judge, sample, screenOf, totp, walk } = await import(path.join(S, 'robot.js')), { checkRecipe, copyProject, propose, SECRET_FILE, wall } = await import(path.join(S, 'run_app.js'));
const browser = fs.existsSync(path.join(browserTools(), 'node_modules', 'playwright')) ? false : 'the browser robot is not installed (ZI_BROWSER)';
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `zi-robot-${n}-`));

const PAGE = (body) => `<!doctype html><title>Test</title><nav><a href="/">Home</a> <a href="/items/1">One</a> <a href="/items/2">Two</a> <a href="/items/3">Three</a> <a href="/form">Form</a> <a href="https://elsewhere.example/x">Away</a> <a href="#main">Skip</a></nav><main id="main">${body}</main>`;
const HOME = PAGE(`<h1>Home</h1><p id="out"></p>
<button onclick="fetch('/api/good',{method:'POST'}).then(()=>out.textContent='saved')">Save</button>
<button onclick="fetch('/api/bad',{method:'POST'})">Broken server</button>
<button onclick="fetch('/api/once',{method:'POST'}).then(r=>out.textContent=r.status)">Fails once</button>
<button onclick="null.x">Broken screen</button>
<button>Does nothing</button>
<button disabled onclick="alert(1)">Switched off</button>
<button onclick="fetch('https://pay.example/charge',{method:'POST'}).catch(()=>{})">Pay outside</button>
<button onclick="if(confirm('Sure?'))out.textContent='asked'">Asks first</button>
<button onclick="box.showModal()">Delete thing</button><dialog id="box"><h2>Delete it?</h2><button onclick="box.close()">Keep it</button><button onclick="fetch('/api/delete',{method:'POST'}).then(()=>{box.close();out.textContent='gone'})">Delete thing</button></dialog>
<details><summary>Menu</summary><button onclick="out.textContent='from menu'">In the menu</button></details>
<div id="card" style="cursor:pointer">Card</div><select aria-label="Size" onchange="out.textContent=this.value"><option>S</option><option>M</option></select>
<script>card.addEventListener('click',()=>{out.textContent='card'})</script>`);
const FORM = PAGE('<form method="post" action="/send"><input type="hidden" name="id" value="7"><label>Email <input name="email" type="email" required></label><label>How many <input name="n" type="number" min="5" max="9" required></label><label><input type="checkbox" name="ok" required> I agree</label><button>Send</button></form>');
function app() {
  const got = []; let failed = false; const server = http.createServer((q, s) => { let body = ''; q.on('data', (d) => { body += d; }); q.on('end', () => {
    const send = (code, text, more = {}) => { s.writeHead(code, { 'content-type': 'text/html', ...more }); s.end(text); }, inside = /in=1/.test(q.headers.cookie ?? ''); if (q.method === 'POST') got.push([q.url, body]);
    if (q.url === '/login') return q.method === 'GET' ? send(200, PAGE('<form method="post"><label>Email <input name="email"></label><label>Password <input type="password" name="password"></label><button>Sign in</button></form>')) : body.includes('password=right') ? send(303, '', { location: '/', 'set-cookie': 'in=1; Path=/' }) : send(401, PAGE('<p role="alert">Wrong password</p>'));
    if (q.url.startsWith('/private')) return inside ? send(200, PAGE('<form method="post" action="/logout"><button>Sign out</button></form><button onclick="document.title=1;this.textContent=\'done\'">Inside</button>')) : send(302, '', { location: '/login' }); if (q.url === '/logout') return send(303, '', { location: '/login', 'set-cookie': 'in=0; Path=/' });
    if (q.url === '/') return send(200, HOME); if (q.url === '/form') return send(200, FORM); if (q.url === '/send') return send(303, '', { location: '/thanks' }); if (q.url === '/thanks') return send(200, PAGE('Thank you')); if (q.url.startsWith('/items/')) return send(200, PAGE('<button onclick="this.textContent=\'liked\'">Like</button>'));
    if (q.url === '/api/bad') return send(500, 'no'); if (q.url === '/api/once') { const f = failed; failed = true; return send(f ? 200 : 500, ''); } if (q.url.startsWith('/api/')) return send(200, '{}'); return send(404, ''); }); });
  return new Promise((ok) => { server.listen(0, '127.0.0.1', () => ok({ server, got, url: `http://localhost:${server.address().port}` })); });
}
const go = async (user, extra = {}) => { const a = await app(), dir = tmp('out'); try { const u = { ...user, open: user.open.map((x) => a.url + x), login: user.login?.map((s) => (s.open ? { ...s, open: a.url + s.open } : s)) }, all = { recipe: { open: [a.url] }, user: u, out: path.join(dir, 'r.json'), pictures: dir, logs: [], say() {} }; const r = await walk(all); if (extra.twice) { const unsure = r.presses.filter((p) => ['Gives an error', 'Nothing seen'].includes(p.result)); const two = await walk({ ...all, again: unsure }); r.presses = r.presses.map((p) => (unsure.includes(p) ? both(p, two.presses[unsure.indexOf(p)]) : p)); } return { ...r, got: a.got, of: (l, n = 0) => r.presses.filter((p) => p.label === l)[n] }; } finally { a.server.closeAllConnections(); a.server.close(); } };

test('every button of the small app gets its one true result', { skip: browser, timeout: 240_000 }, async () => {
  const r = await go({ name: 'Visitor', open: ['/'] }, { twice: true }), is = (l, n = 0) => r.of(l, n)?.result;
  assert.equal(is('Save'), 'Works'); assert.match(r.of('Save').why, /POST \/api\/good, answer 200/);
  assert.equal(is('Broken server'), 'Gives an error'); assert.equal(r.of('Broken server').tried, 2); assert.match(r.of('Broken server').why, /answered 500/); assert.ok(r.of('Broken server').picture);
  assert.equal(is('Broken screen'), 'Gives an error'); assert.match(r.of('Broken screen').why, /null/); assert.equal(is('Fails once'), 'Works'); assert.match(r.of('Fails once').why, /first time/);
  assert.equal(is('Does nothing'), 'Nothing seen'); assert.equal(r.of('Does nothing').tried, 2); assert.equal(is('Switched off'), 'Not reached'); assert.match(r.of('Pay outside').why, /pay\.example.*blocked on purpose/); assert.match(r.of('Asks first').why, /Sure\?/);
  assert.equal(is('Card'), 'Works'); assert.equal(is('Size'), 'Works'); assert.deepEqual(r.of('In the menu').trail, ['Menu'], 'a button in a closed menu is found by opening the menu, and not before'); assert.equal(is('In the menu'), 'Works');
  const sure = r.presses.filter((p) => p.label === 'Delete thing'); assert.deepEqual(sure.map((p) => p.trail.length), [0, 1], 'the second button of the same name, in the box, is a button of its own'); assert.match(sure[1].why, /api\/delete/);
  assert.match(r.of('Send').why, /went to \/thanks/); const sent = new URLSearchParams(r.got.find(([u]) => u === '/send')[1]); assert.equal(sent.get('email'), 'robot@example.com'); assert.equal(sent.get('n'), '5'); assert.equal(sent.get('ok'), 'on');
  assert.equal(r.screens.filter((s) => s.screen === '/items/[id]').length, 2, 'two of many equal screens are enough'); assert.ok(!r.screens.some((s) => /elsewhere/.test(s.url)), 'never leaves the app'); assert.ok(r.presses.every((p) => !p.errors?.some((e) => /robot could not read/.test(e))));
});

test('signs in, signs out last, and comes back in when a button needs it', { skip: browser, timeout: 120_000 }, async () => {
  const login = [{ open: '/login' }, { fill: { Email: 'a@b.c', Password: 'right' } }, { press: 'Sign in' }, { gone: '/login' }], r = await go({ name: 'Member', open: ['/private'], login });
  assert.equal(r.of('Inside').result, 'Works'); assert.match(r.of('Sign out').why, /\/logout/); const names = r.presses.filter((p) => p.url.endsWith('/private')).map((p) => p.label); assert.ok(names.indexOf('Inside') < names.indexOf('Sign out'));
  await assert.rejects(go({ name: 'Wrong', open: ['/private'], login: [login[0], { fill: { Email: 'a@b.c', Password: 'bad' } }, login[2], { wait: 'Welcome' }] }), /Signing in as Wrong did not work.*Wrong password/s);
});

test('the words follow from what was seen, and only from that', () => {
  const p = (x) => ({ calls: [], errors: [], lost: [], outside: [], did: [], says: [], opened: [], invalid: [], ...x }), c = (status, method = 'POST') => [{ method, path: '/x', status }];
  assert.equal(judge(p({ calls: c(500), outside: ['api.stripe.com'] }))[0], 'Not reached'); assert.equal(judge(p({ calls: c(422) }))[0], 'Works'); assert.equal(judge(p({ calls: c(403) }))[0], 'Gives an error'); assert.equal(judge(p({ calls: c(401), signs: true, says: ['Wrong'] }))[0], 'Works'); assert.equal(judge(p({ calls: c(401), says: ['Wrong'] }))[0], 'Gives an error'); assert.equal(judge(p({ invalid: ['Name: needed'] }))[0], 'Not reached'); assert.equal(judge(p({}))[0], 'Nothing seen'); assert.equal(judge(p({ errors: ['x'], changed: 'the screen changed' }))[0], 'Gives an error');
  assert.equal(both({ result: 'Gives an error', why: 'a' }, { result: 'Not reached', why: 'b' }).result, 'Gives an error'); assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000), '287082'); assert.equal(screenOf('http://app.x.localhost:3/b/12/e/fc724ded-7987-4ad6-a559-50deb3ca88c1?b=1&a=2'), 'app.x/b/[id]/e/[id]?a&b'); assert.equal(sample({ tag: 'INPUT', type: 'number', name: 'n', min: '5', max: '9', maxLength: -1 }), '5');
});

test('no key and no password comes along into the copy', () => {
  for (const f of ['.env', 'a/.env.local', '.env.production', 'deploy.pem', 'config/master.key', 'id_rsa', '.netrc']) assert.ok(SECRET_FILE.test(f), f); for (const f of ['.env.example', 'src/env.ts', 'monkey.ts', 'docs/keys.md']) assert.ok(!SECRET_FILE.test(f), f);
  const dir = tmp('copy'), home = tmp('home'), old = process.env.ZI_HOME; process.env.ZI_HOME = home; try { const w = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }; w('a.js', '1'); w('.env', 'KEY=real'); w('.env.example', 'KEY=\nPORT=3000\n'); w('.npmrc', 'engine-strict=true'); w('sub/.npmrc', '//r/:_authToken=abc'); w('package.json', '{"scripts":{"start":"node a.js"}}'); execFileSync('git', ['-C', dir, 'init', '-q']); execFileSync('git', ['-C', dir, 'add', '-f', '.']);
    const c = copyProject(fs.realpathSync(dir)); assert.deepEqual(c.left.sort(), ['.env', 'sub/.npmrc']); assert.ok(fs.existsSync(path.join(c.app, '.npmrc'))); assert.ok(!fs.existsSync(path.join(c.app, '.env'))); assert.deepEqual(fs.readdirSync(dir).sort(), ['.env', '.env.example', '.git', '.npmrc', 'a.js', 'package.json', 'sub'], 'nothing is written into the project');
    const p = propose(fs.realpathSync(dir)).recipe; assert.equal(p.env.KEY, ''); assert.equal(p.env.PORT, '3000'); assert.equal(p.start[0].run, 'npm run start'); } finally { if (old === undefined) delete process.env.ZI_HOME; else process.env.ZI_HOME = old; }
});

test('a recipe that leaves this computer or holds a real key is refused', () => {
  const good = { start: [{ name: 'app', run: 'x', ready: 'http://127.0.0.1:3000/' }], open: ['http://localhost:3000/'], users: [{ name: 'Visitor' }], env: {} }; assert.deepEqual(checkRecipe(good), []);
  for (const bad of [{ open: ['https://example.com/'] }, { env: { K: 'sk_live_abc' } }, { services: ['oracle'] }, { files: { '../x': '' } }, { users: [{ name: 'A' }, { name: 'A' }] }, { users: [{ name: 'A', login: [{ clik: 1 }] }] }, { start: [] }]) assert.ok(checkRecipe({ ...good, ...bad }).length, JSON.stringify(bad));
});

test('the closed network lets nothing out', { skip: wall() ? false : 'this computer cannot close the network' }, () => {
  const [cmd, args] = wall()([process.execPath, '-e', `import(${JSON.stringify(path.join(S, 'run_app.js'))}).then(async (m) => { console.log(JSON.stringify(await m.leaks())); process.exit(0); })`]), r = spawnSync(cmd, args, { encoding: 'utf8' }); assert.equal(r.stdout.trim(), '[]', r.stderr);
});
