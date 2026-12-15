// Tests for string-keyed links (lib/map/keys.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findKeys, MIN_REGISTRY_CASES } from '../lib/map/keys.js';
import { lineIndex, stripComments } from '../lib/map/source.js';

const run = (src) => {
  const code = stripComments(src);
  return findKeys(code, lineIndex(code));
};
const defs = (src) => run(src).defines.map((d) => `${d.kind}:${d.key}`);
const calls = (src) => run(src).calls.map((c) => `${c.kind}:${c.key}`);

const registry = (disc, before = '') =>
  `${before}\nswitch (${disc}) {\n` +
  Array.from({ length: MIN_REGISTRY_CASES }, (_, i) => `  case 'item-${i}':\n    return ${i};`).join('\n') +
  '\n}';

// ---------- defines ----------

test('defines: registration calls (RPC method, IPC handle)', () => {
  assert.deepEqual(defs(`app.method('account-create', createAccount);`), ['call:account-create']);
  assert.deepEqual(defs(`ipcMain.handle('start-sync-server', async () => start());`), ['call:start-sync-server']);
  assert.deepEqual(defs(`registerHandler("export-data", fn);`), ['call:export-data']);
});

test('defines: line numbers point at the registration', () => {
  const r = run(`const a = 1;\n\napp.method('budget-load', load);`);
  assert.deepEqual(r.defines, [{ kind: 'call', key: 'budget-load', line: 3 }]);
});

test('defines: assignment into a handlers table, not comparison or call', () => {
  assert.deepEqual(defs(`handlers['app-focused'] = async function () {};`), ['call:app-focused']);
  assert.deepEqual(defs(`serverHandlers["get-version"] = fn;`), ['call:get-version']);
  assert.deepEqual(defs(`if (handlers['app-focused'] == null) {}`), []);
  assert.deepEqual(defs(`await app.handlers['account-group-create']({ name });`), []);
});

test('defines: top-level keys of a named table, with kind from its name', () => {
  const src = `const DEFAULT_FEATURE_FLAG_STATE: Record<FeatureFlag, boolean> = {
    goalTemplatesEnabled: false,
    'formula-mode': false,
    nested: { notAKey: 1 },
  };`;
  assert.deepEqual(defs(src), ['flag:goalTemplatesEnabled', 'flag:formula-mode', 'flag:nested']);
  assert.deepEqual(defs(`const modals = { 'confirm-delete': ConfirmDelete };`), ['modal:confirm-delete']);
  assert.deepEqual(defs(`export const commandHandlers = { syncNow: run, 'sync-all': all };`), ['call:syncNow', 'call:sync-all']);
});

test('defines: objects with ordinary names are ignored', () => {
  assert.deepEqual(defs(`const style = { color: 'red', fontSize: 12 };`), []);
  assert.deepEqual(defs(`const options = { 'retry-count': 3 };`), []);
});

test('defines: a big switch on a name is a registry; modal context sets the kind', () => {
  const modal = defs(registry('name', 'const modals = modalStack.map((modal) => { const { name } = modal;'));
  assert.equal(modal.length, MIN_REGISTRY_CASES);
  assert.ok(modal.every((k) => k.startsWith('modal:item-')));
  const cmd = defs(registry('command.type'));
  assert.ok(cmd.length === MIN_REGISTRY_CASES && cmd.every((k) => k.startsWith('call:')));
});

test('defines: small switches (menu handlers) do not count', () => {
  const src = `switch (name) { case 'transfer': a(); break; case 'cover': b(); break; }`;
  assert.deepEqual(defs(src), []);
});

test('defines: switch on something not name-like is ignored', () => {
  assert.deepEqual(defs(registry('value')), []);
});

test('defines: cases of a nested switch are not claimed by the outer one', () => {
  const inner = `case 'outer-x': switch (mode) { case 'inner-a': break; case 'inner-b': break; } break;`;
  const outer = Array.from({ length: MIN_REGISTRY_CASES }, (_, i) => `case 'outer-${i}': break;`).join(' ');
  const keys = defs(`switch (name) { ${inner} ${outer} }`);
  assert.ok(keys.includes('call:outer-x'));
  assert.ok(!keys.some((k) => k.includes('inner')));
});

// ---------- calls ----------

test('calls: RPC and IPC verbs', () => {
  assert.deepEqual(calls(`await send('payees-get');`), ['call:payees-get']);
  assert.deepEqual(calls(`window.$send('save-global-prefs', { a: 1 });`), ['call:save-global-prefs']);
  assert.deepEqual(calls(`ipcRenderer.invoke('relaunch');`), ['call:relaunch']);
  assert.deepEqual(calls(`rpc("sync-now")`), ['call:sync-now']);
});

test('calls: feature flags', () => {
  assert.deepEqual(calls(`const on = useFeatureFlag('goalTemplatesEnabled');`), ['flag:goalTemplatesEnabled']);
  assert.deepEqual(calls(`isFeatureEnabled("currency")`), ['flag:currency']);
});

test('calls: modals by first argument or by a name property inside the call', () => {
  assert.deepEqual(calls(`dispatch(pushModal('confirm-delete'));`), ['modal:confirm-delete']);
  assert.deepEqual(calls(`dispatch(pushModal({ modal: { name: 'keyboard-shortcuts' } }));`), ['modal:keyboard-shortcuts']);
  const multi = `pushModal({\n  modal: {\n    name: 'account-menu',\n    options: { name: 'x' },\n  },\n})`;
  assert.deepEqual(run(multi).calls, [{ kind: 'modal', key: 'account-menu', line: 3 }]);
});

test('calls: a name property outside a modal call is not a modal call', () => {
  assert.deepEqual(calls(`const user = { name: 'account-menu' };`), []);
});

// ---------- things that must not create keys ----------

test('negatives: plain sentences, URL paths, logging, map lookups, short keys', () => {
  assert.deepEqual(calls(`send('please try again later')`), []);
  assert.deepEqual(calls(`res.send('/api/history')`), []);
  assert.deepEqual(calls(`console.log('account-create')`), []);
  assert.deepEqual(calls(`cache.get('account-create')`), []);
  assert.deepEqual(defs(`map.set('account-create', 1)`), []);
  assert.deepEqual(calls(`send('ab')`), []);
  assert.deepEqual(calls(`send('123-abc')`), []);
});

test('negatives: commented-out code makes no keys', () => {
  assert.deepEqual(run(`// await send('payees-get');\n/* app.method('payees-get', f) */`), { defines: [], calls: [] });
});

test('negatives: send with a variable name is skipped', () => {
  assert.deepEqual(calls(`send(name, args)`), []);
});

test('the same text in two kinds stays apart', () => {
  const r = run(`await send('duplicate-budget'); dispatch(pushModal({ modal: { name: 'duplicate-budget' } }));`);
  assert.deepEqual(r.calls.map((c) => c.kind).sort(), ['call', 'modal']);
});
