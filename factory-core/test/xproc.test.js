// The xproc pack: links between parts that run separately (extension
// background, popup, content scripts, offscreen pages, Electron processes,
// workers) and only talk through messages, ports, storage keys or a proxy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, serialize } from '../lib/map/build.js';
import { formatImpact, impact } from '../lib/impact.js';
import xproc from '../lib/map/packs/xproc/pack.js';
import { tempDir, writeFiles } from './helpers.js';

const MANIFEST = {
  manifest_version: 3,
  background: { service_worker: 'sw.js' },
  action: { default_popup: 'popup.html' },
  content_scripts: [{ js: ['content.js'], matches: ['<all_urls>'] }],
  web_accessible_resources: [{ resources: ['inpage.js', '*.woff2'], matches: ['<all_urls>'] }],
};

function repo(files) {
  const root = tempDir('xproc-');
  writeFiles(root, {
    'factory/sections.json': { version: 1, ignore: ['factory/**'], sections: { app: { paths: ['**'] } } },
    'manifest.json': MANIFEST,
    ...files,
  });
  return root;
}
const build = (root) => buildMap(root, { packs: [xproc] });
const edge = (m, from, to, type) => m.edges.find((e) => e.from === from && e.to === to && (!type || e.type === type));
const unresolvedAt = (m, at) => m.unresolved.filter((u) => u.at === at && `${u.from}:` === at.replace(/\d+$/, ''));

test('xproc: is detected by an extension manifest and stays off elsewhere', () => {
  const root = repo({});
  assert.deepEqual(xproc.detect({ files: ['manifest.json'], read: () => JSON.stringify(MANIFEST) }), ['manifest.json:manifest_version']);
  assert.equal(xproc.detect({ files: ['package.json'], read: () => '{"dependencies":{}}' }), null);
  assert.equal(build(root).packs[0].status, 'ran');
});

test('xproc: entries are traced from the manifest through copied files, importScripts, bundler entries and html', () => {
  const m = build(repo({
    'static/sw.js': "importScripts('/background.js');\nchrome.offscreen.createDocument({ url: './offscreen.html' });\n",
    'webpack.config.js': [
      "const paths = require('./paths');",
      'module.exports = {',
      '  entry: {',
      "    background: { import: paths.rootResolve('src/bg/index.ts') },",
      "    content: './src/content/index.ts',",
      "    inpage: './src/inpage.ts',",
      "    offscreen: './src/off/index.ts',",
      '  },',
      "  plugins: [new HtmlWebpackPlugin({ chunks: ['offscreen'], filename: 'offscreen.html' }), new CopyPlugin({ patterns: [{ from: 'static', to: './' }] })],",
      '};',
    ].join('\n'),
    'popup.html': '<script src="./src/popup/main.js"></script>\n',
    'src/bg/index.ts': 'export const a = 1;\n',
    'src/content/index.ts': 'export const a = 1;\n',
    'src/inpage.ts': 'export const a = 1;\n',
    'src/off/index.ts': 'export const a = 1;\n',
    'src/popup/main.js': 'export const a = 1;\n',
  }));
  const runs = (f, id) => assert.ok(edge(m, f, id, 'runs-in'), `${f} runs in ${id}`);
  runs('static/sw.js', 'entry:background:sw.js');
  runs('src/bg/index.ts', 'entry:background:sw.js');
  runs('src/popup/main.js', 'entry:popup:popup.html');
  runs('src/content/index.ts', 'entry:content:content.js');
  runs('src/inpage.ts', 'entry:web-accessible:inpage.js');
  runs('src/off/index.ts', 'entry:offscreen:offscreen.html');
  assert.ok(edge(m, 'manifest.json', 'entry:background:sw.js', 'declares'));
  assert.ok(!m.nodes['entry:web-accessible:*.woff2'], 'globs are not entries');
});

test('xproc: an entry with no source is reported unresolved, never dropped', () => {
  const m = build(repo({ 'manifest.json': { manifest_version: 2, background: { scripts: ['missing.js'] } } }));
  assert.equal(m.nodes['entry:background:missing.js'].kind, 'entry');
  assert.ok(m.unresolved.some((u) => u.from === 'manifest.json' && u.kind === 'unresolved-import' && /missing\.js/.test(u.detail)));
});

test('xproc: runtime messages pair a sender with a receiver; a lone side is marked, both ways in impact', () => {
  const root = repo({
    'src/ui/a.ts': "chrome.runtime.sendMessage({ type: 'getReady' });\nchrome.runtime.sendMessage({ type: 'nobodyListens' });\n",
    'src/bg/b.ts': [
      'chrome.runtime.onMessage.addListener((msg, sender, reply) => {',
      "  if (msg.type === 'getReady') reply(1);",
      '  switch (msg.type) {',
      "    case 'neverSent': return;",
      '  }',
      '});',
    ].join('\n'),
  });
  const m = build(root);
  assert.equal(m.nodes['channel:message:type=getReady'].state, 'paired');
  assert.equal(edge(m, 'src/ui/a.ts', 'channel:message:type=getReady').type, 'sends');
  assert.equal(edge(m, 'src/bg/b.ts', 'channel:message:type=getReady').type, 'receives');
  assert.equal(m.nodes['channel:message:type=nobodyListens'].state, 'sender-only');
  assert.equal(m.nodes['channel:message:type=neverSent'].state, 'receiver-only');
  const files = (target) => impact(root, [target], { map: m }).candidates.map((c) => c.file);
  assert.ok(files('src/bg/b.ts').includes('src/ui/a.ts'));
  assert.ok(files('src/ui/a.ts').includes('src/bg/b.ts'));
});

test('xproc: a port name from a shared constants file pairs and makes that file a contract', () => {
  const m = build(repo({
    'src/shared/ports.ts': "export const POPUP_PORT = 'popup';\nexport const LIVE_PORT = 'live';\n",
    'src/ui/a.ts': "import { POPUP_PORT, LIVE_PORT } from '../shared/ports';\nchrome.runtime.connect({ name: POPUP_PORT });\nchrome.runtime.connect({ name: LIVE_PORT });\n",
    'src/bg/b.ts': "import { POPUP_PORT } from '../shared/ports';\nchrome.runtime.onConnect.addListener((port) => {\n  if (port.name === POPUP_PORT) port.postMessage(1);\n});\n",
  }));
  assert.equal(m.nodes['channel:port:popup'].state, 'paired');
  assert.equal(edge(m, 'src/ui/a.ts', 'channel:port:popup').type, 'connects');
  assert.equal(edge(m, 'src/bg/b.ts', 'channel:port:popup').type, 'accepts');
  assert.equal(m.nodes['channel:port:live'].state, 'sender-only');
  assert.ok(edge(m, 'src/shared/ports.ts', 'contract:src/shared/ports.ts', 'declares'));
  assert.ok(edge(m, 'src/ui/a.ts', 'contract:src/shared/ports.ts', 'uses-contract'));
  assert.ok(edge(m, 'src/bg/b.ts', 'contract:src/shared/ports.ts', 'uses-contract'));
});

test('xproc: window, worker and Electron messages pair on their own transports', () => {
  const m = build(repo({
    'src/inpage.ts': "window.postMessage({ type: 'hello' }, '*');\n",
    'src/content.ts': "window.addEventListener('message', (e) => { if (e.data.type === 'hello') return; });\n",
    'src/main.ts': "const worker = new Worker('w.js');\nworker.postMessage({ type: 'crunch' });\n",
    'src/w.ts': "self.addEventListener('message', (e) => { if (e.data.type === 'crunch') self.postMessage(1); });\n",
    'src/renderer.ts': "ipcRenderer.invoke('save-file', 1);\n",
    'src/electron.ts': "ipcMain.handle('save-file', async () => 1);\n",
  }));
  assert.equal(m.nodes['channel:window:type=hello'].state, 'paired');
  assert.equal(m.nodes['channel:worker:type=crunch'].state, 'paired');
  assert.equal(m.nodes['channel:ipc:save-file'].state, 'paired');
});

test('xproc: storage keys join writers and readers; a misspelled read key stays unpaired', () => {
  const m = build(repo({
    'src/bg/w.ts': "const LOCK_KEY = 'lockAt';\nbrowser.storage.session.set({ [LOCK_KEY]: 1, theme: 'dark' });\n",
    'src/ui/r.ts': "browser.storage.session.get('lockAt');\nchrome.storage.local.get(['thme']);\n",
  }));
  assert.equal(m.nodes['channel:storage:lockAt'].state, 'paired');
  assert.equal(edge(m, 'src/bg/w.ts', 'channel:storage:lockAt').type, 'writes-key');
  assert.equal(edge(m, 'src/ui/r.ts', 'channel:storage:lockAt').type, 'reads-key');
  assert.equal(m.nodes['channel:storage:thme'].state, 'receiver-only');
  assert.equal(m.nodes['channel:storage:theme'].state, 'sender-only');
});

test('xproc: a dynamic name is unknown, never dropped, and warns in the receivers\' impact', () => {
  const root = repo({
    'src/ui/a.ts': "export function go(topic) { chrome.runtime.sendMessage({ type: topic }); }\nchrome.runtime.sendMessage({ type: `rate:${Date.now()}` });\n",
    'src/bg/b.ts': "chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'lonely') return; if (msg.type.startsWith('rate:')) return; });\n",
  });
  const m = build(root);
  assert.deepEqual(unresolvedAt(m, 'src/ui/a.ts:1').map((u) => u.kind), ['unknown-name']);
  assert.equal(m.nodes['channel:message:type=lonely'].state, 'unknown', 'a dynamic sender may reach it');
  assert.equal(m.nodes['channel:message:type=rate:*'].state, 'paired', 'template prefixes pair');
  const r = impact(root, ['src/bg/b.ts'], { map: m });
  assert.equal(r.status, 'partial');
  assert.match(formatImpact(r), /1 dynamic message name\(s\) may reach here/);
});

test('xproc: a messaging wrapper is looked through; its framing and generic names are not linked', () => {
  const m = build(repo({
    'src/messenger.ts': [
      'export const messenger = {',
      '  send(topic, payload) { return chrome.runtime.sendMessage({ topic, payload }); },',
      '  reply(topic, cb) { chrome.runtime.onMessage.addListener((m) => { if (m.topic === topic) cb(m.payload); }); },',
      '};',
    ].join('\n'),
    'src/index.ts': "export { messenger } from './messenger';\n",
    'src/ui/a.ts': "import { messenger } from '../index';\nmessenger.send('ping', 1);\nmessenger.send('message', 2);\n",
    'src/bg/b.ts': "import { messenger as m } from '../index';\nm.reply('ping', async () => 'pong');\nm.reply('message', async () => 1);\n",
  }));
  assert.equal(m.nodes['channel:message:topic=ping'].state, 'paired');
  assert.ok(edge(m, 'src/ui/a.ts', 'channel:message:topic=ping', 'sends'));
  assert.ok(edge(m, 'src/bg/b.ts', 'channel:message:topic=ping', 'receives'));
  assert.ok(!m.unresolved.some((u) => u.from === 'src/messenger.ts'), 'the wrapper\'s own sites are framing');
  assert.equal(m.nodes['channel:message:topic=message'].state, 'ambiguous');
  assert.ok(!m.edges.some((e) => e.to === 'channel:message:topic=message'));
  assert.ok(m.unresolved.some((u) => u.at === 'src/ui/a.ts:3' && u.kind === 'ambiguous-call'));
});

test('xproc: a wrapper call carries the field the wrapper puts its name under (object, class and function wrappers)', () => {
  const root = repo({
    'src/m.js': "export const messenger = { send(topic) { return chrome.runtime.sendMessage({ topic }); } };\n",
    'src/c.js': 'export class Messenger { send(topic) { return chrome.runtime.sendMessage({ topic }); } }\n',
    'src/f.js': "export function sendRuntimeMessage(message) { return chrome.runtime.sendMessage(message); }\nexport function unused(type) { chrome.runtime.sendMessage({ type }); }\n",
    'src/use.js': [
      "import { messenger } from './m';",
      "import { Messenger } from './c';",
      "import { sendRuntimeMessage } from './f';",
      "messenger.send('save');",
      'const m = new Messenger();',
      "m.send('load');",
      "sendRuntimeMessage({ type: 'ticker' });",
    ].join('\n'),
    'src/bg.js': "chrome.runtime.onMessage.addListener((msg) => { if (msg.topic === 'save' || msg.topic === 'load' || msg.type === 'ticker') return 1; });\n",
  });
  const m = build(root);
  for (const [name, line] of [['topic=save', 4], ['topic=load', 6], ['type=ticker', 7]]) {
    assert.equal(m.nodes[`channel:message:${name}`].state, 'paired', name);
    assert.equal(edge(m, 'src/use.js', `channel:message:${name}`, 'sends').at, `src/use.js:${line}`);
  }
  assert.ok(!Object.keys(m.nodes).some((id) => /^channel:message:(save|load)$/.test(id)), 'a name never loses its field');
  assert.deepEqual(unresolvedAt(m, 'src/f.js:2').map((u) => u.kind), ['unknown-name'], 'an unused wrapper stays reported');
  const r = impact(root, ['src/bg.js'], { map: m });
  assert.ok(r.candidates.some((c) => c.file === 'src/use.js'));
});

test('xproc: a message pairs on every field it is sent with; a receiver needing another value is not joined', () => {
  const root = repo({
    'src/ui/popup.js': "chrome.runtime.sendMessage({ target: 'bg', event: 'alpha' });\n",
    'src/bg/index.js': "chrome.runtime.onMessage.addListener((msg) => { if (msg.target === 'bg' && msg.event === 'alpha') return 1; });\n",
    'src/bg/other.js': "chrome.runtime.onMessage.addListener((msg) => { if (msg.target === 'bg' && msg.event === 'beta') return 1; });\n",
    'src/bg/router.js': "chrome.runtime.onMessage.addListener((msg) => {\n  if (msg.target !== 'bg') return;\n  switch (msg.event) { case 'alpha': return 2; }\n});\n",
    'src/bg/any.js': "chrome.runtime.onMessage.addListener((msg) => { if (msg.target === 'bg') return 3; });\n",
  });
  const m = build(root);
  const id = 'channel:message:event=alpha&target=bg';
  assert.equal(m.nodes[id].state, 'paired');
  for (const f of ['src/bg/index.js', 'src/bg/router.js', 'src/bg/any.js']) assert.ok(edge(m, f, id, 'receives'), f);
  assert.ok(!m.edges.some((e) => e.from === 'src/bg/other.js' && e.to === id));
  assert.equal(m.nodes['channel:message:event=beta&target=bg'].state, 'receiver-only');
  assert.ok(!impact(root, ['src/ui/popup.js'], { map: m }).candidates.some((c) => c.file === 'src/bg/other.js'));
});

// Tester B N1: `{ ...BASE, type }` was named by `type` alone, and the receiver
// checking both fields was left receiver-only under a "complete" answer.
test('xproc: a spread of a constant object adds its fields to the message; any other spread leaves it unknown', () => {
  const root = repo({
    'src/c.js': "export const BASE = { target: 'bg' };\n",
    'src/ui.js': "import { BASE } from './c';\nchrome.runtime.sendMessage({ ...BASE, type: 'save' });\n",
    'src/bg.js': "chrome.runtime.onMessage.addListener((msg) => {\n  if (msg.target === 'bg' && msg.type === 'save') return 1;\n});\n",
  });
  const m = build(root);
  const id = 'channel:message:target=bg&type=save';
  assert.equal(m.nodes[id].state, 'paired');
  assert.ok(edge(m, 'src/ui.js', id, 'sends'));
  const r = impact(root, ['src/bg.js'], { map: m });
  assert.ok(r.candidates.some((c) => c.file === 'src/ui.js'));
  writeFiles(root, { 'src/more.js': "export const go = (extra) => chrome.runtime.sendMessage({ ...extra, type: 'save' });\nexport const keep = (extra) => chrome.storage.local.set({ ...extra });\n" });
  const m2 = build(root);
  for (const at of ['src/more.js:1', 'src/more.js:2']) assert.deepEqual(unresolvedAt(m2, at).map((u) => u.kind), ['unknown-name'], at);
  assert.equal(impact(root, ['src/bg.js'], { map: m2 }).status, 'partial');
});

// Tester B N7: one field checked for several values (`!== a && !== b`, `=== a || === b`).
test('xproc: a receiver checking one field for several values receives each of them, with the other fields it checks', () => {
  const root = repo({
    'src/ui.js': [
      "chrome.runtime.sendMessage({ type: 'save' });",
      "chrome.runtime.sendMessage({ type: 'store' });",
      "chrome.runtime.sendMessage({ target: 'bg', event: 'open' });",
      "chrome.runtime.sendMessage({ target: 'other', event: 'shut' });",
    ].join('\n'),
    'src/bg.js': [
      'chrome.runtime.onMessage.addListener((msg) => {',
      "  if (msg.type !== 'save' && msg.type !== 'store') return;",
      '});',
      'chrome.runtime.onMessage.addListener((msg) => {',
      "  if (msg.target === 'bg' && (msg.event === 'open' || msg.event === 'shut')) return 1;",
      '});',
    ].join('\n'),
  });
  const m = build(root);
  for (const n of ['type=save', 'type=store', 'event=open&target=bg']) assert.equal(m.nodes[`channel:message:${n}`].state, 'paired', n);
  assert.ok(!edge(m, 'src/bg.js', 'channel:message:event=shut&target=other'), 'shut is taken only with target bg');
});

// Tester B minor: two senders on one channel were listed as each other's dependents.
test('xproc: impact follows a channel from a sender to its receivers and from a receiver to its senders, never sender to sender', () => {
  const root = repo({
    'src/a.js': "chrome.runtime.sendMessage({ type: 'x' });\n",
    'src/c.js': "chrome.runtime.sendMessage({ type: 'x' });\n",
    'src/b.js': "chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'x' || msg.type === 'y') chrome.tabs.sendMessage(1, { type: 'z' }); });\n",
    'src/d.js': "chrome.runtime.sendMessage({ type: 'y' });\n",
    'src/e.js': "chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'z') return 1; });\n",
  });
  const m = build(root);
  const files = (target) => impact(root, [target], { map: m }).candidates.map((c) => c.file).sort();
  assert.deepEqual(files('src/a.js'), ['src/b.js', 'src/e.js'], 'b relays to e; d only sends to b too');
  assert.deepEqual(files('src/b.js'), ['src/a.js', 'src/c.js', 'src/d.js', 'src/e.js']);
});

test('xproc: a typed listener parameter still shows the names it checks', () => {
  const m = build(repo({
    'src/ui.ts': "chrome.runtime.sendMessage({ type: 'wakeup' });\nchrome.runtime.sendMessage({ type: 'wake2' });\n",
    'src/bg.ts': [
      'chrome.runtime.onMessage.addListener((message: { type: string }, _, sendResponse) => {',
      "  if (message.type === 'wakeup') { sendResponse(1); }",
      '});',
      'chrome.runtime.onMessage.addListener(function (msg: {',
      '  type?: string;',
      '}) {',
      "  if (msg.type === 'wake2') return 1;",
      '});',
    ].join('\n'),
  }));
  assert.equal(m.nodes['channel:message:type=wakeup'].state, 'paired');
  assert.equal(m.nodes['channel:message:type=wake2'].state, 'paired');
});

test('xproc: port messages pair per port name and the fields they carry; an unknown port is reported', () => {
  const m = build(repo({
    'src/ui/popup.js': "const port = chrome.runtime.connect({ name: 'popup' });\nport.postMessage({ method: 'getAccounts' });\n",
    'src/ui/send.js': 'export function send(connectedPort, message) { connectedPort.postMessage({ message }); }\n',
    'src/bg/index.js': [
      'chrome.runtime.onConnect.addListener((port) => {',
      "  if (port.name === 'popup') {",
      "    port.onMessage.addListener((m) => { if (m.method === 'getAccounts') port.postMessage({ ok: 1 }); });",
      '  }',
      "  if (port.name === 'live') port.onMessage.addListener((m) => { if (m.method === 'getAccounts') return; });",
      '});',
    ].join('\n'),
  }));
  const id = 'channel:port-message:method=getAccounts&port=popup';
  assert.equal(m.nodes[id].state, 'paired');
  assert.ok(edge(m, 'src/ui/popup.js', id, 'sends'));
  assert.equal(edge(m, 'src/bg/index.js', id, 'receives').at, 'src/bg/index.js:3');
  assert.ok(!m.edges.some((e) => e.at === 'src/bg/index.js:5' && e.to === id), 'another port is another channel');
  assert.deepEqual(unresolvedAt(m, 'src/ui/send.js:1').map((u) => u.kind), ['unknown-name']);
});

// Tester B, re-test 2: MetaMask `persistenceManager.get({ validateVault: false, reportErrors })`
// became storage key `reportErrors`.
test('xproc: an options object passed to a storage wrapper is not storage keys unless the wrapper passes it on as keys', () => {
  const m = build(repo({
    'src/store/raw.ts': "export async function seed(data) { await browser.storage.local.set(data); }\nexport const load = (keys) => browser.storage.local.get(keys);\nexport class Manager { async get({ validateVault, reportErrors }) { return validateVault && reportErrors; } }\n",
    'src/ui/a.ts': "import { Manager, load, seed } from '../store/raw';\nconst pm = new Manager();\npm.get({ validateVault: false, reportErrors: true });\nseed({ theme: 'dark' });\nload({ lang: 'en' });\n",
  }));
  for (const k of ['validateVault', 'reportErrors']) assert.equal(m.nodes[`channel:storage:${k}`], undefined, k);
  assert.deepEqual(unresolvedAt(m, 'src/ui/a.ts:3').map((u) => u.kind), ['unknown-name']);
  assert.ok(edge(m, 'src/ui/a.ts', 'channel:storage:theme', 'writes-key'));
  assert.ok(edge(m, 'src/ui/a.ts', 'channel:storage:lang', 'reads-key'));
});

test('xproc: storage and runtime calls on any extension API object count', () => {
  const m = build(repo({
    'src/bg/c.js': "class C { lock() { this.extension.storage.session.set({ isFirst: false }); } }\nbrowserApi.runtime.sendMessage({ type: 'x' });\n",
    'src/ui/r.ts': "browserApi.storage.session.get('isFirst');\nchrome?.runtime?.onMessage?.addListener((m) => { if (m.type === 'x') return; });\n",
  }));
  assert.equal(m.nodes['channel:storage:isFirst'].state, 'paired');
  assert.ok(edge(m, 'src/bg/c.js', 'channel:storage:isFirst', 'writes-key'));
  assert.equal(m.nodes['channel:message:type=x'].state, 'paired');
});

test('xproc: manifests in a manifest folder are found; entries resolve from an ancestor folder, a unique page of that name and html includes', () => {
  const root = repo({
    'manifest.json': 'not a manifest',
    'app/manifest/v3/_base.json': { manifest_version: 3, background: { service_worker: 'service-worker.ts' }, action: { default_popup: 'popup.html' }, content_scripts: [{ js: ['scripts/contentscript.js'] }] },
    'app/manifest/v3/chrome.json': { side_panel: { default_path: 'sidepanel.html' }, options_page: 'home.html' },
    'app/service-worker.ts': 'export const a = 1;\n',
    'app/scripts/contentscript.js': 'export const a = 1;\n',
    'app/scripts/ui.ts': 'export const a = 1;\n',
    'app/html/ui/popup.html': '<body><%~ include("html/partials/body.html") %></body>\n',
    'app/html/partials/body.html': '<script src="../../scripts/ui.ts" defer></script>\n',
    'app/html/a/home.html': '<p></p>\n',
    'app/html/b/home.html': '<p></p>\n',
  });
  const m = build(root);
  assert.deepEqual(xproc.detect({ files: ['app/manifest/v3/_base.json'], read: () => '{"manifest_version":3}' }), ['app/manifest/v3/_base.json:manifest_version']);
  const runs = (f, id) => assert.ok(edge(m, f, id, 'runs-in'), `${f} runs in ${id}`);
  runs('app/service-worker.ts', 'entry:background:service-worker.ts');
  runs('app/scripts/contentscript.js', 'entry:content:scripts/contentscript.js');
  runs('app/html/ui/popup.html', 'entry:popup:popup.html');
  runs('app/scripts/ui.ts', 'entry:popup:popup.html');
  assert.ok(m.unresolved.some((u) => u.from === 'app/manifest/v3/chrome.json' && /sidepanel\.html/.test(u.detail)), 'an overlay entry with no source is reported');
  assert.ok(m.unresolved.some((u) => /home\.html.*2 files/.test(u.detail)), 'two pages of that name are reported, not guessed');
});

test('xproc: calls by name through a module-level dispatcher are reported on both sides, never silent', () => {
  const root = repo({
    'ui/conn.ts': 'let background;\nexport function submitRequestToBackground(method, args = []) {\n  return background[method](...args);\n}\n',
    'ui/actions.ts': "import { submitRequestToBackground } from './conn';\nexport const a = () => submitRequestToBackground('setSwapsTokens', [1]);\n",
    'app/rpc.js': 'export function createHandler(api) {\n  return (data) => api[data.method](...data.params);\n}\n',
  });
  const m = build(root);
  assert.equal(m.nodes['channel:rpc:setSwapsTokens'].state, 'unknown');
  assert.ok(unresolvedAt(m, 'ui/actions.ts:2').some((u) => u.kind === 'unknown-name' && /setSwapsTokens/.test(u.detail)));
  assert.deepEqual(unresolvedAt(m, 'app/rpc.js:2').map((u) => u.kind), ['unknown-name'], 'the dispatcher takes any name');
  assert.ok(!m.unresolved.some((u) => u.from === 'ui/conn.ts'), 'the wrapper\'s own call is framing');
  assert.equal(impact(root, ['ui/actions.ts'], { map: m }).status, 'partial');
});

const PROXY_FILES = {
  'src/bg/base.ts': 'class BaseController {\n  getAccounts = () => [];\n}\nexport default BaseController;\n',
  'src/bg/wallet.ts': [
    "import BaseController from './base';",
    'export class WalletController extends BaseController {',
    '  approveToken = async (spender: string) => {',
    '    return spender;',
    '  };',
    '  async unlock(password: string) { return password; }',
    '  unused() {}',
    '}',
    'const wallet = new WalletController();',
    'export default wallet;',
  ].join('\n'),
  'src/bg/index.ts': [
    "export { default as walletController } from './wallet';",
  ].join('\n'),
  'src/bg/main.ts': [
    "import { walletController } from './index';",
    'export const handle = (data) => walletController[data.method](...data.params);',
  ].join('\n'),
  'src/ui/types.ts': [
    "import type { WalletController as C } from '../bg/wallet';",
    'export type WalletType = { [key in keyof C]: (...a: any[]) => Promise<any> };',
  ].join('\n'),
  'src/ui/createWallet.ts': [
    "import type { WalletType } from './types';",
    'export const createWallet = (request) => {',
    '  const wallet = new Proxy({}, {',
    "    get(_t, key) { return (...params) => request({ type: 'controller', method: key, params }); },",
    '  }) as WalletType;',
    '  return { wallet };',
    '};',
  ].join('\n'),
  'src/ui/wallet.ts': "import { createWallet } from './createWallet';\nconst client = createWallet(() => 1);\nexport const wallet = client.wallet;\n",
  'src/ui/hooks.ts': "import type { WalletType } from './types';\nexport const useWallet = () => (globalThis.ctx as unknown) as WalletType;\n",
  'src/ui/a.ts': "import { wallet } from './wallet';\nwallet.approveToken('0x1');\nwallet.switchSceneAccount(1);\n",
  'src/ui/b.tsx': "import { useWallet } from './hooks';\nexport function B() {\n  const wallet = useWallet();\n  wallet?.approveToken<string>('0x2');\n}\n",
  'src/ui/c.ts': "import type { WalletType } from './types';\nexport const f = async (w: WalletType) => w.getAccounts();\n",
  'src/ui/d.ts': 'export const g = (wallet) => wallet.unlock("pw");\n',
};

test('xproc: proxy calls join the controller method of the same name, confirmed on both sides', () => {
  const root = repo(PROXY_FILES);
  const m = build(root);
  const member = 'member:WalletController.approveToken';
  assert.deepEqual(m.nodes[member], { kind: 'member', contract: 'contract:src/bg/wallet.ts', file: 'src/bg/wallet.ts', line: 3, state: 'paired', callers: 2 });
  assert.ok(edge(m, 'src/bg/wallet.ts', member, 'defines'));
  for (const f of ['src/ui/a.ts', 'src/ui/b.tsx']) assert.deepEqual([edge(m, f, member, 'calls').basis, edge(m, f, member, 'calls').confidence], ['contract', 1]);
  assert.ok(edge(m, 'src/ui/c.ts', 'member:WalletController.getAccounts', 'calls'), 'base class members and typed parameters count');
  assert.equal(edge(m, 'src/ui/d.ts', 'member:WalletController.unlock', 'calls').basis, 'name', 'binding by name alone is weaker');
  assert.equal(m.nodes['member:WalletController.unused'].state, 'receiver-only');
  assert.equal(m.nodes['member:WalletController.switchSceneAccount'].state, 'sender-only');
  assert.ok(m.unresolved.some((u) => u.at === 'src/ui/a.ts:3' && u.kind === 'unresolved-call'));
  assert.equal(m.nodes['contract:src/bg/wallet.ts'].confirmed, 'src/bg/main.ts:2');
  assert.ok(edge(m, 'src/ui/createWallet.ts', 'contract:src/bg/wallet.ts', 'proxies-to'));
  const r = impact(root, [member], { map: m });
  assert.deepEqual(r.candidates.map((c) => c.file).slice(0, 3).sort(), ['src/bg/wallet.ts', 'src/ui/a.ts', 'src/ui/b.tsx']);
});

test('xproc: renaming a controller method leaves its callers sender-only (planted fault)', () => {
  const files = { ...PROXY_FILES, 'src/bg/wallet.ts': PROXY_FILES['src/bg/wallet.ts'].replace('approveToken =', 'approveTokens =') };
  const m = build(repo(files));
  assert.equal(m.nodes['member:WalletController.approveToken'].state, 'sender-only');
  assert.ok(m.unresolved.some((u) => u.at === 'src/ui/b.tsx:4' && u.kind === 'unresolved-call'));
});

test('xproc: a typed router client joins nested router procedures', () => {
  const m = build(repo({
    'src/bg/wallet/send.ts': 'export const sendHandler = os.handler(async () => 1);\n',
    'src/bg/wallet/index.ts': "import { sendHandler } from './send';\nexport const walletRouter = {\n  sendTransaction: sendHandler,\n};\n",
    'src/bg/router.ts': [
      "import { walletRouter } from './wallet';",
      'export const popupRouter = {',
      '  wallet: os.use(m).router(walletRouter),',
      '  ping: os.handler(() => 1),',
      '};',
      'export type PopupRouter = typeof popupRouter;',
      'const handler = new RPCHandler(popupRouter);',
    ].join('\n'),
    'src/ui/client.ts': [
      "import type { PopupRouter } from '../bg/router';",
      'export const popupClient: RouterClient<PopupRouter, Ctx> = createClient();',
      'export const popupUtils = createQueryUtils(popupClient, {});',
    ].join('\n'),
    'src/ui/a.ts': "import { popupClient, popupUtils } from './client';\npopupClient.wallet.sendTransaction({});\npopupUtils.ping.queryOptions();\npopupClient.wallet.gone();\n",
  }));
  const send = 'member:popupRouter.wallet.sendTransaction';
  assert.equal(m.nodes[send].state, 'paired');
  assert.ok(edge(m, 'src/bg/wallet/send.ts', send, 'defines'), 'the procedure is defined where its handler is');
  assert.equal(edge(m, 'src/ui/a.ts', send, 'calls').confidence, 1);
  assert.ok(edge(m, 'src/ui/a.ts', 'member:popupRouter.ping', 'calls'), 'derived query utils count');
  assert.equal(m.nodes['member:popupRouter.wallet.gone'].state, 'sender-only');
});

test('xproc: two builds give the same map', () => {
  const root = repo(PROXY_FILES);
  assert.equal(serialize(build(root)), serialize(build(root)));
});
