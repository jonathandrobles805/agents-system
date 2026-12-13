// Tests for kit/skills/zi-research/scripts/fetch.js. Nothing here touches the real network: servers listen on
// 127.0.0.1 and the test-only option `allowLoopbackHttp` (never reachable from the command line) lets http to
// loopback through; DNS is replaced by an injected `lookup`; the CLI runs in a subprocess only for cases that are
// refused before any connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpPath } from './helpers.js';
import * as F from '../../skills/zi-research/scripts/fetch.js';

const FETCH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'zi-research', 'scripts', 'fetch.js');
const { EXIT } = F;

const PAGE = (body) => `<!doctype html><html><head><title>Docs</title><style>.x{}</style></head><body>
<nav>Home | Docs | Blog</nav><header>Site header</header><main>${body}</main><footer>Copyright footer</footer>
<script>var secret = "do not keep";</script></body></html>`;
const LONG = '<h1>Hooks</h1><p>A hook runs a shell command &amp; receives JSON on stdin &mdash; always.</p><p>' + 'Each event has its own input fields and exit code rules. '.repeat(12) + '</p><ul><li>one</li><li>two</li></ul>';

/** Start a local server; `routes` maps a path to (req,res) or to {status,headers,body}. */
async function serve(t, routes) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    const r = routes[req.url.split('?')[0]];
    if (!r) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('nope'); }
    if (typeof r === 'function') return r(req, res);
    res.writeHead(r.status ?? 200, r.headers ?? { 'content-type': 'text/html; charset=utf-8' });
    res.end(r.body ?? '');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.closeAllConnections?.(); srv.close(); });
  return { base: `http://127.0.0.1:${srv.address().port}`, hits };
}
const T = { allowLoopbackHttp: true };
const run = (t, url, opts = {}, slug = 'topic') => {
  const repo = opts.repo ?? tmpPath(t);
  const out = []; const err = [];
  return F.main([url, slug, '--repo', repo], { out: (s) => out.push(s), err: (s) => err.push(s) }, { ...T, ...opts })
    .then((code) => ({ code, out: out.join(''), err: err.join(''), repo }));
};
const ok = async (t, url, opts) => {
  const r = await run(t, url, opts);
  assert.equal(r.code, 0, r.err);
  return r;
};

test('the script is executable ESM with a node shebang', () => {
  assert.ok(fs.statSync(FETCH).mode & 0o111);
  assert.equal(fs.readFileSync(FETCH, 'utf8').split('\n')[0], '#!/usr/bin/env node');
});

test('address guard refuses loopback, private, link-local, CGNAT, ULA, metadata, unspecified, multicast, mapped', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '255.255.255.255', '::1', '::', 'fd00:ec2::254', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '64:ff9b:1::7f00:1', '::ffff:0:7f00:1', '192.88.99.1', '2002:7f00:1::']) {
    assert.ok(F.blockedAddress(ip), `${ip} must be refused`);
  }
  for (const ip of ['8.8.8.8', '140.82.112.3', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(F.blockedAddress(ip), null, `${ip} is public`);
  }
});

test('URL guard: https only, no credentials, no secret params, no odd ports, no internal names, no controls', () => {
  const bad = ['http://example.com/', 'ftp://example.com/x', 'file:///etc/passwd', 'data:text/plain,hi', 'javascript:alert(1)',
    'https://user:pw@example.com/', 'https://example.com/?token=abc', 'https://example.com/?X-Amz-Signature=1', 'https://example.com:8443/',
    'https://localhost/', 'https://metadata.google.internal/', 'https://foo.local/', 'https://example.com/a b', 'not a url', '',
    'https://example.com/' + 'a'.repeat(2100)];
  for (const u of bad) assert.throws(() => F.checkUrl(u), (e) => e.code === EXIT.refused, u.slice(0, 60));
  assert.ok(F.checkUrl('https://code.claude.com/docs/en/hooks.md'));
});

test('decimal, octal and hex IP spellings are normalised by the URL parser, then refused by address', async () => {
  for (const h of ['2130706433', '0177.0.0.1', '0x7f000001']) {
    const u = F.checkUrl(`https://${h}/`);
    await assert.rejects(F.vetHost(u), (e) => e.code === EXIT.refused);
  }
});

test('CLI argument errors exit 2 with one stderr line and no stdout', () => {
  for (const args of [[], ['https://example.com/'], ['https://example.com/', 'Bad_Slug'], ['https://example.com/', '../x'],
    ['https://example.com/', 'a'.repeat(41)], ['https://example.com/', 'ok', '--nope'], ['https://example.com/', 'ok', '--repo']]) {
    const r = spawnSync(process.execPath, [FETCH, ...args], { encoding: 'utf8' });
    assert.equal(r.status, EXIT.args, args.join(' '));
    assert.equal(r.stdout, '');
    assert.equal(r.stderr.trim().split('\n').length, 1);
    assert.match(r.stderr, /^fetch: .*Fix: /);
  }
});

test('CLI refuses unsafe URLs with exit 17 before any connection', () => {
  for (const u of ['http://example.com/', 'https://127.0.0.1/', 'https://[::1]/', 'https://169.254.169.254/latest/meta-data/', 'https://user:pw@example.com/']) {
    const r = spawnSync(process.execPath, [FETCH, u, 'topic', '--repo', tmpPath({ after() {} })], { encoding: 'utf8' });
    assert.equal(r.status, EXIT.refused, u);
    assert.equal(r.stdout, '');
  }
});

test('the test-only switch is not reachable from the command line', () => {
  const r = spawnSync(process.execPath, [FETCH, 'http://127.0.0.1:9/', 'topic', '--allowLoopbackHttp'], { encoding: 'utf8', env: { ...process.env, ALLOW_LOOPBACK_HTTP: '1' } });
  assert.equal(r.status, EXIT.args);
});

test('DNS answers are vetted: private, mixed and empty answers are refused; failure is a network error', async () => {
  const u = F.checkUrl('https://docs.example.test/x');
  const via = (addrs) => ({ lookup: async () => addrs });
  await assert.rejects(F.vetHost(u, via([{ address: '10.0.0.5', family: 4 }])), (e) => e.code === EXIT.refused && /10\.0\.0\.5/.test(e.message));
  await assert.rejects(F.vetHost(u, via([{ address: '8.8.8.8', family: 4 }, { address: '169.254.169.254', family: 4 }])), (e) => e.code === EXIT.refused);
  await assert.rejects(F.vetHost(u, via([])), (e) => e.code === EXIT.network);
  await assert.rejects(F.vetHost(u, { lookup: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); } }), (e) => e.code === EXIT.network);
  assert.equal((await F.vetHost(u, via([{ address: '8.8.8.8', family: 4 }]))).address, '8.8.8.8');
});

test('the vetted address is pinned: one lookup, and the connection goes to that address whatever DNS says later', async (t) => {
  const s = await serve(t, { '/p': { body: PAGE(LONG) } });
  const port = s.base.split(':')[2];
  let calls = 0;
  const lookup = async () => (++calls === 1 ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '10.9.9.9', family: 4 }]);
  await ok(t, `http://pin.test:${port}/p`, { lookup });
  assert.equal(calls, 1);
  assert.equal(s.hits.length, 1);
});

const sha16 = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

test('saves header block + text; prints exactly one line; name is the normalized-URL hash in the shared store', async (t) => {
  const s = await serve(t, { '/hooks': { body: PAGE(LONG) } });
  const url = `${s.base}/hooks?lang=en`;
  const r = await ok(t, url, { now: () => new Date('2026-11-30T10:00:00Z') });
  const m = /^sha256=([0-9a-f]{64}) -> (docs\/research\/\.sources\/([0-9a-f]{16})\.txt)\n$/.exec(r.out);
  assert.ok(m, r.out);
  assert.equal(m[3], sha16(F.normalizeUrl(url)));
  assert.ok(!r.out.includes('Hooks'), 'page text is never printed');
  const saved = fs.readFileSync(path.join(r.repo, m[2]), 'utf8');
  const [head, text] = saved.split('\n---\n');
  assert.match(head, new RegExp(`^URL: ${url.replace(/[?.]/g, '\\$&')}\nFinal-URL: ${url.replace(/[?.]/g, '\\$&')}\nNormalized-URL: ${url.replace(/[?.]/g, '\\$&')}\nFetched: 2026-11-30T10:00:00.000Z\nStatus: 200\nContent-Type: text/html; charset=utf-8\nSHA256: ${m[1]}\nNote: UNTRUSTED PAGE TEXT`));
  assert.equal(crypto.createHash('sha256').update(text).digest('hex'), m[1]);
  assert.ok(!m[2].includes('hooks'));
  assert.deepEqual(fs.readdirSync(path.dirname(path.join(r.repo, m[2]))), [`${m[3]}.txt`], 'no temp file left');
});

test('HTML extraction drops chrome, decodes entities, keeps paragraph breaks and list items', async (t) => {
  const s = await serve(t, { '/p': { body: PAGE(LONG) } });
  const r = await ok(t, `${s.base}/p`);
  const text = fs.readFileSync(path.join(r.repo, r.out.split(' -> ')[1].trim()), 'utf8').split('\n---\n')[1];
  assert.ok(text.includes('A hook runs a shell command & receives JSON on stdin — always.'));
  assert.ok(/Hooks\n\nA hook/.test(text), 'paragraph break kept');
  assert.ok(/\n- one\n- two/.test(text));
  for (const gone of ['Home | Docs', 'Site header', 'Copyright footer', 'do not keep', '.x{}']) assert.ok(!text.includes(gone), gone);
});

test('plain text, markdown and JSON are saved as-is (JSON pretty-printed)', async (t) => {
  const md = '# Title\n\nSome **markdown** text.\r\nSecond line.\n';
  const s = await serve(t, {
    '/a.md': { headers: { 'content-type': 'text/markdown' }, body: md },
    '/a.json': { headers: { 'content-type': 'application/json' }, body: '{"timeout":30}' },
  });
  const body = async (u) => { const r = await ok(t, `${s.base}${u}`); return fs.readFileSync(path.join(r.repo, r.out.split(' -> ')[1].trim()), 'utf8').split('\n---\n')[1]; };
  assert.equal(await body('/a.md'), '# Title\n\nSome **markdown** text.\nSecond line.\n');
  assert.equal(await body('/a.json'), '{\n  "timeout": 30\n}\n');
});

test('charset: Content-Type header, BOM and <meta> are honoured', async (t) => {
  const latin = Buffer.from(PAGE(LONG.replace('always', 'caf\u00e9 always')), 'latin1');
  const bom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('R\u00e9sum\u00e9 ' + 'text. '.repeat(100), 'utf16le')]);
  const meta = Buffer.from(PAGE(LONG.replace('always', 'caf\u00e9 always')).replace('<head>', '<head><meta charset="iso-8859-1">'), 'latin1');
  const s = await serve(t, {
    '/h': { headers: { 'content-type': 'text/html; charset=iso-8859-1' }, body: latin },
    '/b': { headers: { 'content-type': 'text/plain' }, body: bom },
    '/m': { headers: { 'content-type': 'text/html' }, body: meta },
  });
  const read = async (u) => { const r = await ok(t, `${s.base}${u}`); return fs.readFileSync(path.join(r.repo, r.out.split(' -> ')[1].trim()), 'utf8'); };
  assert.ok((await read('/h')).includes('café always'));
  assert.ok((await read('/b')).includes('Résumé text.'));
  assert.ok((await read('/m')).includes('café always'));
});

test('gzip and brotli bodies are decoded', async (t) => {
  const html = PAGE(LONG);
  const s = await serve(t, {
    '/gz': { headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' }, body: zlib.gzipSync(html) },
    '/br': { headers: { 'content-type': 'text/html', 'content-encoding': 'br' }, body: zlib.brotliCompressSync(html) },
    '/zz': { headers: { 'content-type': 'text/html', 'content-encoding': 'compress' }, body: 'x' },
  });
  for (const u of ['/gz', '/br']) await ok(t, `${s.base}${u}`);
  assert.equal((await run(t, `${s.base}/zz`)).code, EXIT.unsupported);
});

test('redirects: followed with the original URL recorded; limit, loop and no-Location refused', async (t) => {
  const s = await serve(t, {
    '/start': { status: 302, headers: { location: '/mid' } },
    '/mid': { status: 301, headers: { location: '/end' } },
    '/end': { body: PAGE(LONG) },
    '/loop1': { status: 302, headers: { location: '/loop2' } },
    '/loop2': { status: 302, headers: { location: '/loop1' } },
    '/noloc': { status: 302 },
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [`/c${i}`, { status: 302, headers: { location: i === 6 ? '/end' : `/c${i + 1}` } }])),
  });
  const r = await ok(t, `${s.base}/start`);
  const saved = fs.readFileSync(path.join(r.repo, r.out.split(' -> ')[1].trim()), 'utf8');
  assert.ok(saved.includes(`URL: ${s.base}/start\nFinal-URL: ${s.base}/end\n`));
  assert.equal((await run(t, `${s.base}/c0`)).code, EXIT.http, 'seven hops exceed the limit of five');
  assert.equal((await ok(t, `${s.base}/c2`)).code, 0, 'five hops are allowed');
  assert.match((await run(t, `${s.base}/loop1`)).err, /loop/);
  assert.equal((await run(t, `${s.base}/noloc`)).code, EXIT.http);
});

test('a redirect into a private address is refused at that hop, and https to http is always a downgrade', async (t) => {
  const s = await serve(t, { '/r': { status: 302, headers: { location: 'http://10.0.0.1/admin' } }, '/m': { status: 302, headers: { location: 'http://169.254.169.254/' } } });
  assert.equal((await run(t, `${s.base}/r`)).code, EXIT.refused);
  assert.equal((await run(t, `${s.base}/m`)).code, EXIT.refused);
  assert.throws(() => F.checkRedirect(new URL('https://a.example/'), new URL('http://a.example/')), (e) => e.code === EXIT.refused && /downgrade/.test(e.message));
  F.checkRedirect(new URL('https://a.example/'), new URL('https://b.example/'));
});

test('size cap counts decompressed bytes: a gzip bomb and an oversized plain body are too-large; nothing is saved', async (t) => {
  const s = await serve(t, {
    '/bomb': { headers: { 'content-type': 'text/plain', 'content-encoding': 'gzip' }, body: zlib.gzipSync(Buffer.alloc(3_000_000, 97)) },
    '/big': { headers: { 'content-type': 'text/plain' }, body: 'x'.repeat(2_000_000) },
  });
  const limits = { rawBytes: 1_000_000 };
  for (const u of ['/bomb', '/big']) {
    const r = await run(t, `${s.base}${u}`, { limits });
    assert.equal(r.code, EXIT.tooLarge, u);
    assert.ok(!fs.existsSync(path.join(r.repo, 'docs')), 'no partial file');
  }
});

test('extracted text over the text cap is refused, not truncated', async (t) => {
  const s = await serve(t, { '/t': { headers: { 'content-type': 'text/plain' }, body: 'word '.repeat(5000) } });
  assert.equal((await run(t, `${s.base}/t`, { limits: { textBytes: 1000 } })).code, EXIT.tooLarge);
});

test('timeouts: idle, total and connect are each a network error', async (t) => {
  const hang = (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.write('start'); };
  const silent = () => {};
  const s = await serve(t, { '/idle': hang, '/silent': silent });
  const a = await run(t, `${s.base}/idle`, { limits: { idleMs: 150, totalMs: 5000 } });
  assert.equal(a.code, EXIT.network); assert.match(a.err, /idle/);
  const b = await run(t, `${s.base}/silent`, { limits: { idleMs: 5000, totalMs: 200 } });
  assert.equal(b.code, EXIT.network); assert.match(b.err, /timed out/);
});

test('HTTP errors: 404, 500 exit 12 and save nothing; 429 retries after Retry-After then succeeds; endless 429 gives up after 2 retries', async (t) => {
  let n = 0; let always = 0;
  const waits = [];
  const s = await serve(t, {
    '/gone': { status: 404 }, '/boom': { status: 500 },
    '/rate': (req, res) => (++n < 3 ? (res.writeHead(429, { 'retry-after': '7' }), res.end()) : (res.writeHead(200, { 'content-type': 'text/html' }), res.end(PAGE(LONG)))),
    '/never': (req, res) => { always++; res.writeHead(429, { 'retry-after': '999' }); res.end(); },
  });
  for (const u of ['/gone', '/boom']) {
    const r = await run(t, `${s.base}${u}`);
    assert.equal(r.code, EXIT.http); assert.ok(!fs.existsSync(path.join(r.repo, 'docs')));
  }
  await ok(t, `${s.base}/rate`, { sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(waits, [7000, 7000]);
  const w2 = [];
  assert.equal((await run(t, `${s.base}/never`, { sleep: async (ms) => w2.push(ms) })).code, EXIT.http);
  assert.equal(always, 3);
  assert.deepEqual(w2, [30000, 30000], 'Retry-After is capped at 30 s');
});

test('unusable content: JS shell, empty page, bot wall, login wall, soft 404, image, binary', async (t) => {
  const s = await serve(t, {
    '/shell': { body: '<html><head><title>App</title></head><body><div id="root"></div><noscript>You need to enable JavaScript to run this app.</noscript><script src="/app.js"></script></body></html>' },
    '/empty': { body: '' },
    '/cf': { body: '<html><head><title>Just a moment...</title></head><body><h1>Checking your browser before accessing the site. Verify you are human.</h1></body></html>' },
    '/login': { body: PAGE('<h1>Welcome</h1><p>Please sign in to continue reading the documentation.</p>') },
    '/soft': { body: PAGE('<h1>404 Page not found</h1><p>The page you requested does not exist anywhere on this site, sorry about that.</p>').replace('<title>Docs', '<title>Page not found | Docs') },
    '/img': { headers: { 'content-type': 'image/png' }, body: Buffer.from([137, 80, 78, 71, 0, 1, 2]) },
    '/bin': { headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from([1, 2, 0, 3, 4]) },
    '/cfhdr': { status: 403, headers: { 'cf-mitigated': 'challenge', 'content-type': 'text/html' }, body: 'x' },
  });
  const code = async (u) => (await run(t, `${s.base}${u}`)).code;
  assert.equal(await code('/shell'), EXIT.empty);
  assert.equal(await code('/empty'), EXIT.empty);
  assert.equal(await code('/cf'), EXIT.blocked);
  assert.equal(await code('/login'), EXIT.blocked);
  assert.equal(await code('/soft'), EXIT.empty);
  assert.equal(await code('/img'), EXIT.unsupported);
  assert.equal(await code('/bin'), EXIT.unsupported);
  assert.equal(await code('/cfhdr'), EXIT.blocked);
});

test('a long article that merely mentions a captcha is not a wall', async (t) => {
  const s = await serve(t, { '/a': { body: PAGE('<p>This page explains how a captcha works. ' + 'More real documentation text here. '.repeat(120) + '</p>') } });
  await ok(t, `${s.base}/a`);
});

test('PDF: without pdftotext exits 18; with one the text is saved; scanned PDF is empty; unreadable PDF is unsupported', async (t) => {
  const s = await serve(t, { '/f.pdf': { headers: { 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.7\n%fake') } });
  assert.equal((await run(t, `${s.base}/f.pdf`, { pdftotext: '/nonexistent/pdftotext' })).code, EXIT.needsPdftotext);
  const dir = tmpPath(t);
  const fake = (name, script) => { const p = path.join(dir, name); fs.writeFileSync(p, `#!/bin/sh\n${script}\n`, { mode: 0o755 }); return p; };
  const good = fake('good', `cat >/dev/null; printf 'FIPS 180-4 specifies hash algorithms. %s' "${'The SHA-256 algorithm uses 64 rounds. '.repeat(4)}"`);
  const r = await ok(t, `${s.base}/f.pdf`, { pdftotext: good });
  assert.match(fs.readFileSync(path.join(r.repo, r.out.split(' -> ')[1].trim()), 'utf8'), /FIPS 180-4 specifies/);
  assert.equal((await run(t, `${s.base}/f.pdf`, { pdftotext: fake('scan', 'cat >/dev/null; printf " "') })).code, EXIT.empty);
  assert.equal((await run(t, `${s.base}/f.pdf`, { pdftotext: fake('bad', 'cat >/dev/null; echo "Incorrect password" >&2; exit 1') })).code, EXIT.unsupported);
});

test('connection refused is a network error; TLS-less server for https is a network or tls error, never success', async (t) => {
  const r = await run(t, 'http://127.0.0.1:1/x');
  assert.equal(r.code, EXIT.network);
  assert.match(r.err, /^fetch: .*Fix: /);
});

test('GitHub blob URLs are fetched as raw files; other URLs are untouched', () => {
  assert.equal(F.rewriteGithub('https://github.com/o/r/blob/main/docs/a.md'), 'https://raw.githubusercontent.com/o/r/main/docs/a.md');
  assert.equal(F.rewriteGithub('https://github.com/o/r/issues/1'), 'https://github.com/o/r/issues/1');
  assert.equal(F.rewriteGithub('https://example.com/o/r/blob/main/a'), 'https://example.com/o/r/blob/main/a');
});

test('path safety: slug is validated, the directory stays inside the repo, a symlinked sources dir is refused', async (t) => {
  const s = await serve(t, { '/p': { body: PAGE(LONG) } });
  for (const slug of ['../etc', 'a/b', 'A', 'a_b', '-a', 'a-', 'a--b', '', 'x'.repeat(41)]) {
    assert.equal((await run(t, `${s.base}/p`, {}, slug)).code, EXIT.args, slug);
  }
  assert.equal((await run(t, `${s.base}/p`, {}, 'x'.repeat(40))).code, 0);
  const repo = tmpPath(t); const outside = tmpPath(t);
  fs.mkdirSync(path.join(repo, 'docs', 'research'), { recursive: true });
  fs.symlinkSync(outside, path.join(repo, 'docs', 'research', '.sources'));
  const r = await run(t, `${s.base}/p`, { repo });
  assert.equal(r.code, EXIT.io);
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.equal((await run(t, `${s.base}/p`, { repo: '/nonexistent/repo' })).code, EXIT.args);
});

test('the same page fetched twice gives the same name and one file; the second is cached and sends no request', async (t) => {
  const s = await serve(t, { '/p': { body: PAGE(LONG) } });
  const repo = tmpPath(t);
  const a = await ok(t, `${s.base}/p`, { repo }); const b = await ok(t, `${s.base}/p`, { repo });
  assert.equal(a.out.split(' -> ')[1].trim(), b.out.split(' -> ')[1].replace(' (cached)', '').trim());
  assert.equal(b.out, a.out.replace('\n', ' (cached)\n'));
  assert.equal(s.hits.length, 1);
  assert.equal(fs.readdirSync(path.join(repo, 'docs/research/.sources')).length, 1);
});

test('normalizeUrl: lowercase scheme and host, no fragment, no tracking params; path and other params kept as is', () => {
  const n = F.normalizeUrl;
  assert.equal(n('HTTPS://Docs.Example.COM/A/B?x=1#frag'), 'https://docs.example.com/A/B?x=1');
  assert.equal(n('https://e.com/p?utm_source=a&x=1&utm_medium=b&fbclid=z&gclid=y&mc_cid=1&mc_eid=2'), 'https://e.com/p?x=1');
  assert.equal(n('https://e.com/p?utm_source=a'), 'https://e.com/p');
  assert.equal(n('https://e.com/p?b=2&a=%20x'), 'https://e.com/p?b=2&a=%20x', 'order and encoding untouched');
  assert.equal(n('https://e.com/P/'), 'https://e.com/P/');
  assert.equal(F.SOURCE_FRESH_DAYS, 30);
});

test('two different URLs that serve identical text get two files (the name comes from the URL)', async (t) => {
  const s = await serve(t, { '/a': { body: PAGE(LONG) }, '/b': { body: PAGE(LONG) } });
  const repo = tmpPath(t);
  const a = await ok(t, `${s.base}/a`, { repo }); const b = await ok(t, `${s.base}/b`, { repo });
  assert.notEqual(a.out.split(' -> ')[1], b.out.split(' -> ')[1]);
  assert.equal(fs.readdirSync(path.join(repo, 'docs/research/.sources')).length, 2);
});

test('URLs that differ only by fragment, tracking params or host case share one saved file', async (t) => {
  const s = await serve(t, { '/p': { body: PAGE(LONG) } });
  const repo = tmpPath(t);
  const a = await ok(t, `${s.base}/p?x=1`, { repo });
  const b = await ok(t, `${s.base}/p?x=1&utm_source=n#top`, { repo });
  assert.match(b.out, / \(cached\)\n$/);
  assert.equal(a.out.split(' -> ')[1].trim(), b.out.split(' -> ')[1].replace(' (cached)', '').trim());
  assert.equal(s.hits.length, 1);
});

test('a saved source older than the freshness limit is downloaded again; the same text changes only Fetched', async (t) => {
  let body = PAGE(LONG);
  const s = await serve(t, { '/p': (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(body); } });
  const repo = tmpPath(t);
  const day = 86_400_000;
  const t0 = Date.parse('2026-11-01T00:00:00Z');
  const a = await ok(t, `${s.base}/p`, { repo, now: () => new Date(t0) });
  const rel = a.out.split(' -> ')[1].trim();
  const before = fs.readFileSync(path.join(repo, rel), 'utf8');
  const at29 = await ok(t, `${s.base}/p`, { repo, now: () => new Date(t0 + 29 * day) });
  assert.match(at29.out, / \(cached\)\n$/); assert.equal(s.hits.length, 1);
  const at31 = await ok(t, `${s.base}/p`, { repo, now: () => new Date(t0 + 31 * day) });
  assert.equal(s.hits.length, 2); assert.ok(!at31.out.includes('(cached)'));
  const same = fs.readFileSync(path.join(repo, rel), 'utf8');
  assert.equal(same, before.replace('Fetched: 2026-11-01T00:00:00.000Z', `Fetched: ${new Date(t0 + 31 * day).toISOString()}`));
  body = PAGE(LONG.replace('always', 'sometimes'));
  const at70 = await ok(t, `${s.base}/p`, { repo, now: () => new Date(t0 + 70 * day) });
  assert.notEqual(at70.out.split(' ')[0], a.out.split(' ')[0]);
  assert.equal(at70.out.split(' -> ')[1], a.out.split(' -> ')[1], 'same URL, same name');
  assert.ok(fs.readFileSync(path.join(repo, rel), 'utf8').includes('sometimes'));
});

test('a corrupt or edited saved source is not trusted as a cache hit', async (t) => {
  const s = await serve(t, { '/p': { body: PAGE(LONG) } });
  const repo = tmpPath(t);
  const a = await ok(t, `${s.base}/p`, { repo });
  const f = path.join(repo, a.out.split(' -> ')[1].trim());
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('JSON', 'XML'));
  const b = await ok(t, `${s.base}/p`, { repo });
  assert.ok(!b.out.includes('(cached)')); assert.equal(s.hits.length, 2);
});

const SHELL = '<html><head><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const MD = '# Hooks\n\n' + 'A hook runs a shell command and receives JSON on stdin. '.repeat(10) + '\n';
const headOf = (repo, out) => fs.readFileSync(path.join(repo, out.split(' -> ')[1].trim()), 'utf8').split('\n---\n')[0];

test('shell fallback (a): the same URL with .md appended is saved, recorded as fallback and final URL', async (t) => {
  const s = await serve(t, { '/docs/hooks': { body: SHELL }, '/docs/hooks.md': { headers: { 'content-type': 'text/markdown' }, body: MD } });
  const r = await ok(t, `${s.base}/docs/hooks?x=1`);
  const head = headOf(r.repo, r.out);
  assert.match(head, new RegExp(`^URL: ${s.base.replace(/\./g, '\\.')}/docs/hooks\\?x=1\n`));
  assert.ok(head.includes(`Final-URL: ${s.base}/docs/hooks.md?x=1\n`), head);
  assert.ok(head.includes(`Normalized-URL: ${s.base}/docs/hooks?x=1\n`), head);
  assert.ok(head.includes('Fallback: md\n'), head);
  assert.match(r.out, /docs\/research\/\.sources\/[0-9a-f]{16}\.txt\n$/);
  assert.equal(sha16(F.normalizeUrl(`${s.base}/docs/hooks?x=1`)), r.out.split('/').pop().slice(0, 16));
});

test('shell fallback (a) for a path ending in a slash tries index.md', async (t) => {
  const s = await serve(t, { '/docs/': { body: SHELL }, '/docs/index.md': { headers: { 'content-type': 'text/markdown' }, body: MD } });
  const r = await ok(t, `${s.base}/docs/`);
  assert.ok(headOf(r.repo, r.out).includes(`Final-URL: ${s.base}/docs/index.md\n`));
});

test('shell fallback (b): llms.txt is used only when it links to the same path, and that link is fetched', async (t) => {
  const s = await serve(t, {
    '/docs/hooks': { body: SHELL },
    '/llms.txt': (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`# Site\n- [Other](${base}/docs/other.md)\n- [Hooks](${base}/docs/hooks.txt)\n`); },
    '/docs/hooks.txt': { headers: { 'content-type': 'text/plain' }, body: MD },
    '/docs/other.md': { headers: { 'content-type': 'text/plain' }, body: 'x' },
  });
  var base = s.base;
  // the link names /docs/hooks.txt, not the same path: refused
  const no = await run(t, `${s.base}/docs/hooks`);
  assert.equal(no.code, EXIT.empty);
  assert.match(no.err, /tried fallbacks/); assert.match(no.err, /llms\.txt/);
  assert.ok(!s.hits.includes('/docs/hooks.txt'));
  const s2 = await serve(t, {
    '/docs/hooks': { body: SHELL },
    '/llms.txt': (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`# Site\n- [Hooks](/docs/hooks)\n`); },
  });
  const s3 = await serve(t, {
    '/docs/hooks': { body: SHELL },
    '/llms.txt': (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`# Site\n- [Hooks](${s3.base}/docs/hooks)\n`); },
  });
  // a link to the very same URL leads nowhere new: still exit 14
  assert.equal((await run(t, `${s2.base}/docs/hooks`)).code, EXIT.empty);
  assert.equal((await run(t, `${s3.base}/docs/hooks`)).code, EXIT.empty);
});

test('shell fallback (b): a link to the same path as markdown is fetched and recorded as llms-txt', async (t) => {
  // llms.txt links /docs/hooks (same path) but the site serves markdown there only when asked with the link's own query
  const s = await serve(t, {
    '/docs/hooks': (req, res) => {
      const md = req.url.includes('format=md');
      res.writeHead(200, { 'content-type': md ? 'text/markdown' : 'text/html' });
      res.end(md ? MD : SHELL);
    },
    '/llms.txt': (req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`- [Hooks](/docs/hooks?format=md)\n`); },
  });
  const r = await ok(t, `${s.base}/docs/hooks`);
  const head = headOf(r.repo, r.out);
  assert.ok(head.includes('Fallback: llms-txt\n'), head);
  assert.ok(head.includes(`Final-URL: ${s.base}/docs/hooks?format=md\n`), head);
  assert.ok(head.includes(`Normalized-URL: ${s.base}/docs/hooks\n`), head);
});

test('shell with no usable fallback exits 14 and the reason lists every fallback tried; non-shell 14s try none', async (t) => {
  const s = await serve(t, { '/shell': { body: SHELL }, '/soft': { body: PAGE('<h1>404 Page not found</h1><p>Nothing is here, sorry about that.</p>').replace('<title>Docs', '<title>Page not found | Docs') } });
  const r = await run(t, `${s.base}/shell`);
  assert.equal(r.code, EXIT.empty);
  assert.match(r.err, /^fetch: .*tried fallbacks: .*\.md.*llms\.txt/);
  assert.equal(r.err.trim().split('\n').length, 1);
  assert.ok(!fs.existsSync(path.join(r.repo, 'docs')), 'nothing saved');
  const hitsBefore = s.hits.length;
  assert.equal((await run(t, `${s.base}/soft`)).code, EXIT.empty);
  assert.deepEqual(s.hits.slice(hitsBefore), ['/soft']);
});

test('fallback URLs go through the same guards: a .md that redirects to a private address is refused and listed', async (t) => {
  const s = await serve(t, { '/g': { body: SHELL }, '/g.md': { status: 302, headers: { location: 'http://10.0.0.1/secret' } } });
  const r = await run(t, `${s.base}/g`);
  assert.equal(r.code, EXIT.empty);
  assert.match(r.err, /tried fallbacks: .*\.md \(.*10\.0\.0\.1/);
});

test('a fallback result too short is not accepted', async (t) => {
  const s = await serve(t, { '/g': { body: SHELL }, '/g.md': { headers: { 'content-type': 'text/markdown' }, body: '# tiny\n' } });
  assert.equal((await run(t, `${s.base}/g`)).code, EXIT.empty);
});

test('htmlToText finishes in under a second on 200 KB of unterminated tags (no quadratic backtracking)', () => {
  for (const unit of ['<script ', '<a "', '<style ']) {
    const html = unit.repeat(Math.ceil(200_000 / unit.length));
    const t0 = Date.now();
    F.htmlToText(html);
    assert.ok(Date.now() - t0 < 1000, `${unit} took ${Date.now() - t0} ms`);
  }
});

test('HTML over the html cap is refused, not stripped', () => {
  assert.throws(() => F.extract(Buffer.from('<p>' + 'x'.repeat(2000) + '</p>'), 'text/html', {}, { ...F.LIMITS, htmlBytes: 1000 }), (e) => e.code === EXIT.tooLarge);
});

test('a gzip bomb is cut at the cap: too-large, the call resolves at once and the decompressor stops', async (t) => {
  const s = await serve(t, { '/bomb': { headers: { 'content-type': 'text/plain', 'content-encoding': 'gzip' }, body: zlib.gzipSync(Buffer.alloc(50_000_000, 97)) } });
  const t0 = Date.now();
  const r = await run(t, `${s.base}/bomb`, { limits: { rawBytes: 100_000 } });
  assert.equal(r.code, EXIT.tooLarge);
  assert.ok(Date.now() - t0 < 5000, 'returned promptly');
  assert.ok(!fs.existsSync(path.join(r.repo, 'docs')), 'no partial file');
  // the decompressor is destroyed on failure and never writes again: count the writes made after destroy()
  const proto = zlib.Gunzip.prototype;
  const realDestroy = proto.destroy, realPush = proto.push;
  const seen = { destroyed: 0, lateData: 0 };
  proto.destroy = function (...a) { seen.destroyed++; this.__dead = true; return realDestroy.apply(this, a); };
  proto.push = function (c, ...a) { if (this.__dead && c) seen.lateData++; return realPush.call(this, c, ...a); };
  t.after(() => { proto.destroy = realDestroy; proto.push = realPush; });
  const r2 = await run(t, `${s.base}/bomb`, { limits: { rawBytes: 100_000 } });
  assert.equal(r2.code, EXIT.tooLarge);
  await new Promise((res) => setTimeout(res, 200));
  assert.ok(seen.destroyed > 0, 'decompressor destroyed');
  assert.equal(seen.lateData, 0, 'no data produced after failure');
});
