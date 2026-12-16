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
  assert.equal(m.nodes['channel:message:ping'].state, 'paired');
  assert.ok(edge(m, 'src/ui/a.ts', 'channel:message:ping', 'sends'));
  assert.ok(edge(m, 'src/bg/b.ts', 'channel:message:ping', 'receives'));
  assert.ok(!Object.keys(m.nodes).some((id) => /^channel:message:topic=/.test(id)), 'the wrapper\'s own topic field is framing');
  assert.equal(m.nodes['channel:message:message'].state, 'ambiguous');
  assert.ok(!m.edges.some((e) => e.to === 'channel:message:message'));
  assert.ok(m.unresolved.some((u) => u.at === 'src/ui/a.ts:3' && u.kind === 'ambiguous-call'));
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
