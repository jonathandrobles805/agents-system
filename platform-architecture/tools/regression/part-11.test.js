// From a button to its API. Run: ZI_SCIP=/path node --test tools/regression/part-11.test.js (without ZI_SCIP all of it is skipped)
import test from 'node:test';
import './zi_home.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { listForAI, traceActions, withAI } from '../../zi-platform/scripts/actions.js';
import { ready } from '../../zi-platform/scripts/connections.js';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { takeInventory } from '../../zi-platform/scripts/inventory.js';

const skip = ready() ? false : 'ZI_SCIP is not set to a folder with the pinned SCIP';
const trace = async (files) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part11-')));
  for (const [f, t] of Object.entries({ 'package.json': '{"name":"x"}', ...files })) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  const before = fs.readdirSync(d, { recursive: true }).sort();
  const map = buildMap(d);
  const r = await traceActions(d, map, takeInventory(d, map));
  assert.deepEqual(fs.readdirSync(d, { recursive: true }).sort(), before, 'nothing is added to the project');
  return r;
};
// 'label' -> 'result: API' for each link
const told = (r) => Object.fromEntries(r.actions.map((a) => [a.label ?? `${a.element} ${a.event}`, a.links.length ? a.links.map((l) => `${l.result}: ${l.api ?? l.call}`).join(' + ') : a.result]));
const page = (body, top = '') => `${top}\nexport function Page() {\n${body}\n}\n`;

test('addresses: a changing id is proven; a changing part that chooses the API, a wrong type of call and an unknown address are not', { skip }, async () => {
  const r = await trace({
    'pages/api/teams/[id]/index.ts': "export default function h(req, res) { if (req.method !== 'DELETE') return res.status(405).end(); }",
    'pages/api/teams/[id]/survey.ts': "export default function h(req, res) { if (req.method === 'POST') res.end(); else if (req.method === 'GET') res.end(); }",
    'pages/api/teams/new.ts': 'export default function h(req, res) { res.end(); }',
    'lib/http.ts': "const API = process.env.API_URL;\nexport const call = (method: string, path: string) => fetch(API + path, { method });",
    'app/page.tsx': page(`  const id = useId(); const kind = useKind();
  return <div>
    <button onClick={() => fetch(\`/api/teams/\${id}/survey\`, { method: 'POST' })}>Send</button>
    <button onClick={() => call('DELETE', \`/api/teams/\${id}\`)}>Through a helper</button>
    <button onClick={() => fetch(\`/api/teams/\${id}/survey\`, { method: 'PUT' })}>Wrong type</button>
    <button onClick={() => fetch(\`/api/teams/\${id}/\${kind}\`)}>Kind</button>
    <button onClick={() => fetch('/api/nothing')}>Nothing there</button>
    <button onClick={() => fetch('https://example.org/x')}>Outside</button>
    <button onClick={() => fetch(kind)}>Made later</button>
    <button onClick={() => fetch(\`/old/\${id}\`, { method: 'DELETE' })}>Sent on</button>
  </div>;`, "import { useId, useKind } from './ids';\nimport { call } from '../lib/http';"),
    'next.config.js': "module.exports = { headers: () => [{ source: '/api/:path*', headers: [{ key: 'x' }] }], rewrites: () => [{ source: '/old/:id', destination: '/api/teams/:id' }] };",
    'app/ids.ts': 'export const useId = () => window.name;\nexport const useKind = () => window.name;',
  });
  assert.deepEqual(told(r), {
    Send: 'proven: GET|POST /api/teams/[id]/survey', 'Through a helper': 'best guess: DELETE /api/teams/[id]', 'Wrong type': 'not proven: PUT /api/teams/*/survey',
    Kind: 'best guess: GET|POST /api/teams/[id]/survey', 'Nothing there': 'not proven: GET /api/nothing', Outside: 'proven: example.org', 'Made later': 'not proven: GET *', 'Sent on': 'proven: DELETE /api/teams/[id]',
  });
  assert.deepEqual(r.actions.find((a) => a.label === 'Outside').goes, ['outside service']);
  assert.deepEqual(r.apis.filter((a) => !a.reached).map((a) => a.name), ['ANY /api/teams/new']);
});

test('tRPC: the whole name decides; what happens after success counts; a value that is only read does not', { skip }, async () => {
  const r = await trace({
    'server/trpc.ts': "import { initTRPC } from '@trpc/server';\nconst t = initTRPC.create();\nexport const createTRPCRouter = t.router;\nexport const publicProcedure = t.procedure;",
    'server/a.ts': "import { createTRPCRouter, publicProcedure } from './trpc';\nexport const aRouter = createTRPCRouter({\n  remove: publicProcedure.mutation(() => 1),\n  one: publicProcedure.query(() => 1),\n});",
    'server/b.ts': "import { createTRPCRouter, publicProcedure } from './trpc';\nexport const bRouter = createTRPCRouter({ remove: publicProcedure.mutation(() => 1) });",
    'server/root.ts': "import { createTRPCRouter } from './trpc';\nimport { aRouter } from './a';\nimport { bRouter } from './b';\nexport const appRouter = createTRPCRouter({ a: aRouter, b: bRouter });",
    'app/api.ts': "import { createTRPCReact } from '@trpc/react-query';\nexport const api = createTRPCReact();",
    'app/page.tsx': page(`  const { data } = api.a.one.useQuery();
  const removeB = api.b.remove.useMutation();
  const { mutateAsync } = api.a.remove.useMutation({ onSuccess: () => removeB.mutate() });
  return <div><button onClick={async () => { await mutateAsync({ id: data.id }); }}>Remove</button><button onClick={() => console.log(data.id)}>Show</button></div>;`, "import { api } from './api';"),
  });
  assert.deepEqual(told(r), { 'Page shown': 'proven: query a.one', Remove: 'proven: mutation a.remove + proven: mutation b.remove', Show: 'not connected yet' });
});

test('forms, functions given to a component, and listeners', { skip }, async () => {
  const r = await trace({
    'app/api/save/route.ts': 'export async function POST() { return new Response(); }',
    'app/api/old/route.ts': 'export async function GET() { return new Response(); }',
    'app/dialog.tsx': "export const Dialog = ({ onYes, run }: any) => <div><button onClick={onYes}>Yes</button><button onClick={() => run()}>Run</button></div>;",
    'app/page.tsx': page(`  const form = useForm();
  const save = async () => { await fetch('/api/save', { method: 'POST' }); };
  const listen = () => { window.addEventListener('focus', () => fetch('/api/old')); };
  return <div>
    <form onSubmit={form.handleSubmit(save)} title="Form" />
    <Dialog onYes={save} title="Given" />
    <Dialog run={save} title="Given by another name" />
    <button onClick={listen}>Listen</button>
    <button onClick={() => pay()}>Unknown package</button>
    <button onClick={() => toast('hi')}>Harmless package</button>
  </div>;`, "import { useForm } from 'react-hook-form';\nimport { toast } from 'sonner';\nimport { pay } from 'some-bank';\nimport { Dialog } from './dialog';"),
  });
  const save = 'proven: POST /api/save';
  assert.deepEqual(told(r), { Form: save, Given: save, 'Given by another name': save, Listen: 'only the screen', 'Unknown package': 'not proven', 'Harmless package': 'only the screen' });
  assert.deepEqual(r.passed.map((p) => p.name), ['onYes', 'run']);
});

test('server actions, SWR, and what a screen loads', { skip }, async () => {
  const r = await trace({
    'app/actions.ts': "'use server';\nexport async function pay(id: string) { return id; }",
    'pages/api/me.ts': 'export default function h(req, res) { res.end(); }',
    'lib/fetcher.ts': 'export const fetcher = (url: string) => fetch(url).then((r) => r.json());',
    'app/page.tsx': page(`  const { data, mutate } = useSWR(ready ? '/api/me' : null, fetcher);
  return <div><button onClick={() => pay('1')}>Pay</button><form action={pay} title="Form" /><button onClick={() => mutate()}>Again</button></div>;`, "import useSWR from 'swr';\nimport { fetcher } from '../lib/fetcher';\nimport { pay } from './actions';\nconst ready = true;"),
  });
  assert.deepEqual(told(r), { 'Page shown': 'proven: ANY /api/me', Pay: 'proven: server action pay', Form: 'proven: server action pay', Again: 'proven: ANY /api/me' });
});

test('messages of a browser extension go to the other side, never to a listener on the same page', { skip }, async () => {
  const r = await trace({
    'background.ts': "chrome.runtime.onConnect.addListener((port) => {\n  port.onMessage.addListener((m) => { handle(m.method); });\n});\nconst handlers = new Map();\nconst register = (name: string, f: any) => { handlers.set(name, f); };\nregister('sign', () => 1);\nconst handle = (method: string) => handlers.get(method)();\nchrome.runtime.onMessage.addListener((m) => { switch (m.type) { case 'LOCK': return 1; } });",
    'popup.tsx': page(`  const port = chrome.runtime.connect({ name: 'x' });
  port.onMessage.addListener((m) => { if (m.method === 'wipe') location.reload(); });
  return <div>
    <button onClick={() => port.postMessage({ method: 'sign' })}>Sign</button>
    <button onClick={() => port.postMessage({ method: 'wipe' })}>Wipe</button>
    <button onClick={() => chrome.runtime.sendMessage({ type: 'LOCK' })}>Lock</button>
  </div>;`),
  });
  const t = told(r);
  assert.equal(t.Sign, 'proven: message method: sign');
  assert.equal(t.Lock, 'proven: message type: LOCK');
  assert.match(t.Wipe, /^not proven/);
});

test('found by the checkers: a word that is given, a function kept in state, a flag, a catch-all, and code that is only made', { skip }, async () => {
  const r = await trace({
    'pages/api/[kind]/start.ts': 'export default function h(req, res) { res.end(); }',
    'pages/api/a/move.ts': 'export default function h(req, res) { res.end(); }',
    'pages/api/folders/[...name].ts': 'export default function h(req, res) { res.end(); }',
    'pages/api/folders/index.ts': 'export default function h(req, res) { res.end(); }',
    'pages/api/late.ts': 'export default function h(req, res) { res.end(); }',
    'lib/run.ts': "export const run = (what: string, preview = false) => { if (preview) fetch('/api/late'); return what === 'move' ? fetch('/api/a/move') : fetch(`/api/x/${what}`); };",
    'lib/client.ts': "export class Client { send() { return fetch('/api/a/move'); } }",
    'lib/late.ts': "import { useCallback } from 'react';\nexport const useLate = () => useCallback(() => fetch('/api/late'), []);",
    'app/page.tsx': page(`  const [client, setClient] = useState<Client | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { setClient(new Client()); }, []);
  const late = useLate();
  const either = () => { if (open) fetch('/api/late'); else fetch('/api/folders'); };
  return <div>
    <button onClick={() => run('start')}>Start</button>
    <button onClick={() => run('move', false)}>Move</button>
    <button onClick={() => client?.send()}>State</button>
    <button onClick={() => fetch('/api/folders')}>Folders</button>
    {!open && <button onClick={either}>Closed</button>}
    <button onClick={() => late()}>Late</button>
  </div>;`, "import { useEffect, useState } from 'react';\nimport { run } from '../lib/run';\nimport { Client } from '../lib/client';\nimport { useLate } from '../lib/late';"),
  });
  assert.deepEqual(told(r), {
    Start: 'proven: ANY /api/[kind]/start', Move: 'proven: ANY /api/a/move', State: 'proven: ANY /api/a/move', Folders: 'proven: ANY /api/folders', Closed: 'proven: ANY /api/folders', Late: 'proven: ANY /api/late',
  });
  assert.ok(!r.actions.some((a) => a.event === 'shown'));
});

test('a choice that could not be read is never proven, and data that is loaded again is told apart', { skip }, async () => {
  const r = await trace({
    'pages/api/a.ts': 'export default function h(req, res) { res.end(); }', 'pages/api/b.ts': 'export default function h(req, res) { res.end(); }',
    'lib/run.ts': "export const run = (kind: string) => { if (kind === 'a') return fetch('/api/a'); return fetch('/api/b'); };",
    'app/page.tsx': page(`  const [kind, setKind] = useState('a');
  useSWR('/api/b?kind=' + kind, (u: string) => fetch(u));
  const { mutate } = useSWRConfig();
  return <div><button onClick={(e) => run(e.currentTarget.value)}>Run</button><button onClick={() => mutate('/api/a')}>Again</button><button onClick={() => setKind('b')}>Kind</button></div>;`, "import { useState } from 'react';\nimport useSWR, { useSWRConfig } from 'swr';\nimport { run } from '../lib/run';"),
  });
  const t = told(r);
  assert.doesNotMatch(t.Run, /proven: ANY \/api\/a/);
  assert.match(t.Again, /^best guess: ANY \/api\/a/);
  assert.equal(r.actions.find((a) => a.label === 'Again').links[0].reload, true);
});

test('found by the checkers, second round: other events, both sides of a button, a kind that is never in the list, and code nobody opens', { skip }, async () => {
  const h = (m) => `export default function h(req, res) { if (req.method === '${m}') res.end(); }`;
  const files = {
    'pages/api/a.ts': h('POST'), 'pages/api/b.ts': h('POST'), 'pages/api/c.ts': h('POST'), 'pages/api/file/[id].ts': h('GET'), 'pages/api/list.ts': "export default function h(req, res) { if (req.method === 'GET' || req.method === 'POST') res.end(); }",
    'lib/listen.ts': 'export const listen = (target: EventTarget, what: string, run: () => void) => { target.addEventListener(what, run); };',
    'lib/debounce.ts': 'export const debounce = (f: () => void, wait: number) => () => { setTimeout(f, wait); };',
    'components/input.tsx': "import { forwardRef } from 'react';\nexport const Input = forwardRef<HTMLInputElement, any>(({ onPick }, ref) => { const pick = () => { onPick('x'); }; return <input ref={ref} onKeyDown={pick} aria-label=\"Inner\" />; });",
    'components/alone.tsx': "export function Alone() { return <button onClick={() => fetch('/api/a', { method: 'POST' })}>Alone</button>; }",
    'app/page.tsx': page(`  const isNew = window.name === 'new';
  const kind = window.name;
  const { mutate } = useSWRConfig();
  const post = (u: string) => fetch(u, { method: 'POST' });
  const send = () => fetch(isNew ? '/api/a' : '/api/b', { method: 'POST' });
  const latePost = () => { post('/api/c'); };
  const byKind: Record<string, () => void> = { a: () => { post('/api/a'); } };
  const again = () => mutate('/api/list');
  const channel = new BroadcastChannel('x');
  return <div>
    <button onClick={isNew ? send : undefined}>Side</button>
    <button onClick={() => { document.addEventListener('visibilitychange', latePost); }}>Listens</button>
    <button onClick={() => { listen(document, 'x', latePost); }}>Listens through a helper</button>
    <button onClick={() => (byKind[kind] ? byKind[kind]() : post('/api/b'))}>Kind</button>
    <button onClick={() => { const link = document.createElement('a'); link.href = \`/api/file/\${kind}\`; link.click(); }}>Download</button>
    <button onClick={() => mutate('/api/list', [], false)}>Only shown</button>
    <button onClick={() => { mutate('/api/list'); post('/api/list'); }}>Both</button>
    <button onClick={() => post('/api/a').then(again)}>Then</button>
    <button onClick={() => channel.postMessage('x')}>Windows</button>
    <Input onPick={() => post('/api/c')} title="Outer" />
  </div>;`, "import { useSWRConfig } from 'swr';\nimport { Input } from '../components/input';\nimport { listen } from '../lib/listen';"),
  };
  const r = await trace(files);
  assert.deepEqual(told(r), {
    Side: 'proven: POST /api/a', Listens: 'only the screen', 'Listens through a helper': 'only the screen', Kind: 'best guess: POST /api/a + best guess: POST /api/b', Download: 'proven: GET /api/file/[id]', 'Only shown': 'only the screen',
    Both: 'best guess: GET|POST /api/list + proven: GET|POST /api/list', Then: 'best guess: GET|POST /api/list + proven: POST /api/a', Windows: 'not proven', Outer: 'proven: POST /api/c', Alone: 'best guess: POST /api/a',
  });
  assert.equal(r.actions.find((a) => a.label === 'Both').links[1].call, 'POST /api/list', 'the type of call belongs to the way that is shown');
  assert.ok(r.passed.some((p) => p.file === 'components/input.tsx'), 'a component behind forwardRef passes on what its users give');
  const l = listForAI(r, 5);
  assert.deepEqual(l, listForAI(r, 5));
  assert.equal(l.open.length, 1);
  assert.equal(l.sample.filter((x) => x.says === 'only the screen').length, 3);
});

test('parts that are handed over: a port of a class, a function that gives a port, a type with one maker, and a table of screens', { skip }, async () => {
  const h = "export default function h(req, res) { if (req.method === 'POST') res.end(); }";
  const files = {
    'pages/api/save.ts': h, 'pages/api/lock.ts': h, 'pages/api/other.ts': h, 'pages/api/two.ts': h,
    'lib/ports.ts': 'export interface Store { save(): Promise<unknown>; lock(): Promise<unknown>; }\nexport interface Alone { other(): Promise<unknown>; }\nexport interface Deps { store: Store; write?: Store; }',
    'lib/store.ts': "import type { Store } from './ports';\nconst post = (u: string) => fetch(u, { method: 'POST' });\nexport class WebStore implements Store { save() { return post('/api/save'); } lock() { return post('/api/lock'); } }",
    'lib/alone.ts': "import type { Alone } from './ports';\nexport const makeAlone = (): Alone => ({ other: () => fetch('/api/other', { method: 'POST' }) });",
    'lib/core.ts': "import type { Deps, Store } from './ports';\nexport class Core { constructor(private readonly deps: Deps) {} save() { return this.deps.store.save(); } write() { return approve(() => this.deps.store); } }\nconst approve = (need: () => Store) => { const port = need(); return port.lock(); };",
    'app/page.tsx': page(`  const [at, setAt] = useState('home');
  const alone = useContext(AloneContext) as Alone;
  const SCREENS: Record<string, (nav: Nav) => any> = { home: (nav) => <button onClick={() => nav.go('x')}>Table</button> };
  return <div>
    <button onClick={() => core.save()}>Port</button>
    <button onClick={() => core.write()}>Given port</button>
    <button onClick={() => alone.other()}>Type</button>
    {SCREENS[at]({ go: () => fetch('/api/two', { method: 'POST' }) })}
  </div>;`, "import { useContext, useState } from 'react';\nimport { AloneContext } from './context';\nimport type { Alone } from '../lib/ports';\nimport { Core } from '../lib/core';\nimport { WebStore } from '../lib/store';\nconst core = new Core({ store: new WebStore() });\ntype Nav = { go: (x: string) => void };"),
    'app/context.ts': "import { createContext } from 'react';\nexport const AloneContext = createContext<unknown>(null);",
  };
  const r = await trace(files);
  assert.deepEqual(told(r), { Port: 'proven: POST /api/save', 'Given port': 'proven: POST /api/lock', Type: 'best guess: POST /api/other', Table: 'proven: POST /api/two' });
});

test('every place that is left open goes to the AI, and its answers change the totals', () => {
  const gap = (n, why = 'what x runs could not be found') => ({ file: 'a.tsx', line: n, text: 'x', why });
  const action = (n, why) => ({ file: 'a.tsx', line: n, event: 'onClick', element: 'button', label: null, result: 'not proven', goes: [], links: [], gaps: [gap(n, why)] });
  const r = { totals: { results: { proven: 0, 'best guess': 0, 'not proven': 102, 'only the screen': 0 } }, actions: [...Array.from({ length: 100 }, (_, i) => action(i + 1)), action(200, 'nav is given from outside, and it was not found by whom'), action(201, 'nav is given from outside, and it was not found by whom')] };
  const l = listForAI(r);
  assert.equal(l.open.length, 101, 'none is left out, and one thing that is given is asked once');
  const answers = l.open.map((o) => ({ id: o.id, result: o.also_at.length ? 'only the screen' : 'cannot tell' }));
  const now = withAI(r, [{ open: l.open, sample: [] }], [{ answers }]);
  assert.deepEqual([now.totals.results['not proven'], now.totals.results['only the screen'], now.totals.by_ai], [100, 2, 2]);
  assert.equal(withAI(r, [{ open: l.open, sample: [] }], [{ answers }], () => false).totals.by_ai, 0, 'an answer without its line in the code changes nothing');
});

test('the command: it gives every open place to an agent, and uses the answers the next time', { skip }, () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part11-')));
  fs.mkdirSync(path.join(d, 'app'));
  fs.writeFileSync(path.join(d, 'package.json'), '{"name":"x"}');
  fs.writeFileSync(path.join(d, 'app/page.tsx'), page(`  return <div>${Array.from({ length: 45 }, (_, i) => `<button onClick={() => some${i}.go()}>B${i}</button>`).join('\n')}</div>;`));
  const run = (...a) => execFileSync(process.execPath, [new URL('../../zi-platform/scripts/discover.js', import.meta.url).pathname, d, ...a], { encoding: 'utf8' });
  const first = run('--start', 'existing', '--said', 'a test');
  assert.match(first, /Buttons check 1:[^\n]*actions-list-1\.json[\s\S]*Buttons check 2:[^\n]*actions-list-2\.json/);
  assert.match(first, /45 not proven/);
  const list = first.match(/the list (\S+actions-list-2\.json)/)[1];
  const { open } = JSON.parse(fs.readFileSync(list, 'utf8'));
  assert.equal(open.length, 5);
  fs.writeFileSync(list.replace('list-2', 'check-2'), JSON.stringify({ answers: open.map((o) => ({ id: o.id, result: 'only the screen', why: 'x', evidence: { file: 'app/page.tsx', line: Number(o.stopped_at.split(':')[1]), quote: o.code } })), checked: [], wrong: [] }));
  const second = run();
  assert.match(second, /40 not proven, 5 only the screen, 0 not connected yet \(5 of these answers come from the AI/);
  assert.doesNotMatch(second, /Buttons check 2/);
});

test('where an action goes, on any platform: blockchains, databases, this device, outside services, and only the screen', { skip }, async () => {
  const button = (label, code) => `<button onClick={async () => { ${code} }}>${label}</button>`;
  const r = await trace({
    'pages/api/save.ts': "export default function h(req, res) { if (req.method === 'POST') res.end(); }",
    'lib/node.ts': "export const ask = (method: string, params: unknown[]) => fetch(process.env.NODE_URL!, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });",
    'app/page.tsx': page(`  const program = new Program(idl); const wallet = createWalletClient({}); const signer = new ethers.Wallet('x'); const db = createClient('u', 'k'); const client = new SuiClient({});
  const save = () => fetch('/api/save', { method: 'POST' });
  return <div>
    ${button('Anchor', 'await program.methods.create().accounts({}).rpc(); await save();')}
    ${button('Viem', 'await wallet.writeContract({}); await save();')}
    ${button('Ethers', 'await signer.sendTransaction({});')}
    ${button('Sui', 'await client.signAndExecuteTransaction({});')}
    ${button('Plain call', "await ask('sendTransaction', []);")}
    ${button('Plain read', "await ask('eth_getBalance', []);")}
    ${button('Injected', "await window.ethereum.request({ method: 'eth_sendTransaction' });")}
    ${button('Makes a key', "setKey(new PublicKey('x').toBase58());")}
    ${button('Supabase', "await db.from('t').insert({});")}
    ${button('Kept here', "localStorage.setItem('a', 'b');")}
    ${button('Desktop', "await invoke('open_file');")}
    ${button('Pay', 'await stripe.confirmPayment({});')}
    ${button('Color', "setKey('red');")}
  </div>;`, "import { useState } from 'react';\nimport { Program } from '@coral-xyz/anchor';\nimport { PublicKey } from '@solana/web3.js';\nimport { createWalletClient } from 'viem';\nimport { ethers } from 'ethers';\nimport { SuiClient } from '@mysten/sui';\nimport { createClient } from '@supabase/supabase-js';\nimport { invoke } from '@tauri-apps/api/core';\nimport { stripe } from '@stripe/stripe-js';\nimport { ask } from '../lib/node';\nconst idl = {} as any; const setKey = useState('')[1];"),
  });
  const goes = Object.fromEntries(r.actions.map((a) => [a.label, `${a.result}: ${a.goes.join(' + ')}${a.no_copy ? ', no copy' : ''}`]));
  assert.deepEqual(goes, {
    Anchor: 'proven: API + blockchain', Viem: 'proven: API + blockchain', Ethers: 'proven: blockchain, no copy', Sui: 'proven: blockchain, no copy', 'Plain call': 'proven: blockchain, no copy', 'Plain read': 'proven: blockchain',
    Injected: 'proven: blockchain, no copy', 'Makes a key': 'only the screen: ', Supabase: 'proven: database', 'Kept here': 'proven: this device', Desktop: 'proven: this device', Pay: 'best guess: outside service', Color: 'only the screen: ',
  });
  assert.deepEqual([r.totals.goes.blockchain, r.totals.no_copy], [7, 4]);
});

test('not connected yet: a part that only a demo shows, and a part that only waits for a value when it opens', { skip }, async () => {
  const r = await trace({
    'pages/api/a.ts': 'export default function h(req, res) { res.end(); }', 'pages/api/b.ts': 'export default function h(req, res) { res.end(); }',
    'ui/index.ts': "export * from './send';\nexport * from './used';",
    'ui/send.tsx': "export function SendForm({ onSend }: any) { return <div><button onClick={onSend}>Send</button><SendRow /></div>; }\nexport function SendRow() { return <button onClick={() => fetch('/api/a')}>Row</button>; }",
    'ui/used.tsx': "export function Used({ onGo }: any) { return <button onClick={onGo}>Used</button>; }",
    'app/edit/page.tsx': "import { Editor } from '../../ui/editor';\nexport default Editor;", 'app/list/page.tsx': "export { List as default } from '../../ui/list';",
    'ui/editor.tsx': "export const Editor = () => <button onClick={() => 1}>Editor</button>;", 'ui/list.tsx': "export function List() { return <button onClick={() => 1}>List</button>; }",
    'ui/send.stories.tsx': "import { SendForm } from './send';\nexport const Demo = () => <SendForm onSend={() => 1} />;",
    'app/page.tsx': page(`  const [sure, setSure] = useState(false);
  const [step, setStep] = useState('ask');
  useEffect(() => { if (!sure) return; fetch('/api/a'); }, [sure]);
  useEffect(() => { if (step === 'send') fetch('/api/b'); }, [step]);
  return <div><button onClick={() => setSure(true)}>Sure</button><Used onGo={() => fetch('/api/b')} title="Go" /></div>;`, "import { useEffect, useState } from 'react';\nimport { Used } from '../ui';"),
  });
  assert.deepEqual(Object.fromEntries(r.actions.map((a) => [a.label ?? a.event, `${a.result} ${a.links.map((l) => l.api).join()}`])), { Send: 'not connected yet ', Row: 'not connected yet ANY /api/a', Sure: 'best guess ANY /api/a', Go: 'proven ANY /api/b', Editor: 'only the screen ', List: 'only the screen ' });
  assert.equal(listForAI(r).open.length, 0, 'the AI is not asked about parts that are not connected');
});

test('found by the last checkers: a wallet that is a Proxy, screens picked by name, a hook with many users, and a load that waits', { skip }, async () => {
  const r = await trace({
    'package.json': '{"name":"x","dependencies":{"react":"19"}}',
    'pages/api/a.ts': 'export default function h(req, res) { res.end(); }', 'pages/api/b.ts': 'export default function h(req, res) { res.end(); }', 'pages/api/c.ts': 'export default function h(req, res) { res.end(); }',
    'lib/port.ts': "export abstract class Base { abstract send(u: string): void; request = (x: { method: string }) => { this.send('/api/a'); }; }\nexport class Web extends Base { send = (u: string) => { fetch(u); }; }\nexport class Other extends Base { send = (u: string) => { fetch('/api/b'); }; }",
    'lib/wallet.tsx': "import { createContext, useContext } from 'react';\nimport { Web } from './port';\nexport const make = ({ channel = new Web() }: any) => { const request = (x: any) => channel.request(x); return new Proxy({}, { get(_t, method) { if (method === 'then') return undefined; return (...params: unknown[]) => request({ method, params }); } }) as any; };\nconst Ctx = createContext<any>(null);\nexport const WalletProvider = ({ wallet, children }: any) => <Ctx.Provider value={wallet}>{children}</Ctx.Provider>;\nexport const useWallet = () => useContext(Ctx) as any;\nexport const Lost = createContext<any>(null);",
    'lib/draft.ts': 'export const useDraft = (save: () => void) => { const edit = () => { save(); }; return { edit }; };',
    'lib/list.ts': "import { useQuery } from '@tanstack/react-query';\nexport const useList = ({ id, enabled = true }: { id: string; enabled?: boolean }) => useQuery({ queryKey: [id], queryFn: () => fetch('/api/c'), enabled });",
    'views/index.ts': "export * from './reject';",
    'views/reject.tsx': "import { useWallet } from '../lib/wallet';\nexport function Reject() { const wallet = useWallet(); return <button onClick={() => wallet.rejectAll()}>Reject</button>; }",
    'app/page.tsx': page(`  const [open, setOpen] = useState(false);
  const one = useDraft(() => fetch('/api/a')); const two = useDraft(() => fetch('/api/b'));
  const lost = useContext(Lost);
  useQuery({ queryKey: ['c'], queryFn: () => fetch('/api/c'), enabled: open }); useList({ id: 'x', enabled: open });
  const View = (Views as any)[window.name];
  return <WalletProvider wallet={wallet}><View /><button onClick={() => lost.go()}>Lost</button><button onClick={() => one.edit()}>One</button><button onClick={() => log.info('x')}>Log</button><button onClick={() => console.log('swap')}>Swap</button><button onClick={() => {}}>Empty</button><button onClick={() => { console.log('x'); setOpen(true); }}>Opens</button><button onClick={() => { if (mode === 'camera') fetch('/api/c'); }}>Mode</button><button onClick={(e) => { if (e.key === 'Enter') fetch('/api/c'); }}>Key</button><button onClick={() => { addScopedListener('done', () => fetch('/api/c')); }}>Later</button></WalletProvider>;`, "import { useContext, useState } from 'react';\nimport { useQuery } from '@tanstack/react-query';\nimport pino from 'pino';\nimport * as Views from '../views';\nimport { useList } from '../lib/list';\nimport { useDraft } from '../lib/draft';\nimport { Lost, WalletProvider, make } from '../lib/wallet';\nconst wallet = make({}); const log = pino(); const mode = window.name; const addScopedListener = (n: string, f: () => void) => { document.addEventListener(n, f); };"),
  });
  assert.deepEqual(Object.fromEntries(r.actions.map((a) => [a.label ?? a.event, `${a.result} ${a.links.map((l) => l.api).join()}`])), { Reject: 'proven ANY /api/a', Lost: 'not proven ', One: r.actions.find((a) => a.label === 'One').result === 'proven' ? 'proven ANY /api/a' : 'best guess ANY /api/a,ANY /api/b', Log: 'only the screen ', Swap: 'not connected yet ', Empty: 'not connected yet ', Opens: 'best guess ANY /api/c', Mode: 'best guess ANY /api/c', Key: 'proven ANY /api/c', Later: 'only the screen ' });
});

test('nothing disappears: Vue actions are counted as not followed, and two runs give the same', { skip }, async () => {
  const files = { 'a.vue': '<template><button @click="save">x</button><form @submit.prevent="go" /></template>', 'b.tsx': page('  return <button onClick={() => alert(1)}>B</button>;') };
  const [a, b] = [await trace(files), await trace(files)];
  assert.equal(a.totals.not_followed, 2);
  assert.deepEqual(a.count_differs, []);
  assert.deepEqual(a.actions, b.actions);
  assert.equal(a.actions.length, a.totals.results.proven + a.totals.results['best guess'] + a.totals.results['not proven'] + a.totals.results['only the screen'] + a.totals.results['not connected yet']);
});

test('a button is not taken for an event because of a word in its name', { skip }, async () => {
  const buttons = ['onImportKey', 'onLoadMore', 'onChangePermission', 'onCompleteSetup', 'onTouchId', 'onScrollToTop', 'onCloseAccount', 'onFocusWord'];
  const events = ['onKeyDown', 'onEscapeKeyDown', 'onValueChange', 'onLoad', 'onUploadComplete', 'onMouseEnter', 'onScroll', 'onDragOver', 'onPointerDownCapture', 'onClose', 'onChangeText'];
  const r = await trace({ 'app/page.tsx': page(`  return <div>${[...buttons, ...events].map((e) => `<Thing ${e}={() => console.log('x')} />`).join('')}</div>;`, "import { Thing } from 'some-library';") });
  const how = Object.fromEntries(r.actions.map((a) => [a.event, a.result]));
  for (const b of buttons) assert.equal(how[b], 'not connected yet', b);
  for (const e of events) assert.notEqual(how[e], 'not connected yet', e);
});
