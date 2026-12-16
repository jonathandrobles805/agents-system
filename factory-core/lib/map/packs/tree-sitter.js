// The optional tree-sitter add-on shared by the language packs (go, python,
// solidity). web-tree-sitter and the grammar packages are optionalDependencies:
// the core stays zero-dependency, and without them these packs never detect, so
// their files stay text-only and impact answers about them stay "unknown".
// Not a pack itself: index.js loads only `<id>.pack.js` and `<id>/pack.js`.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { MessageChannel, Worker, receiveMessageOnPort } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const ts = await import('web-tree-sitter').then(
  async (m) => (await m.Parser.init(), m),
  () => null,
);

// A grammar from its npm package (which ships `<pkg>.wasm`), or null without
// the add-on. `url` is the pack module: parse workers import its `g` and `extract`.
export async function grammar(pkg, url) {
  if (!ts) return null;
  try {
    const dir = dirname(require.resolve(`${pkg}/package.json`));
    const parser = new ts.Parser();
    const lang = await ts.Language.load(join(dir, `${pkg}.wasm`));
    parser.setLanguage(lang);
    const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return { name: `${pkg}@${version}`, url, parser, query: (src) => new ts.Query(lang, src) };
  } catch {
    return null;
  }
}

export function detectFiles(g, files, what) {
  return g && files.length ? [`${files.length} ${what} file(s), parsed with ${g.name}`] : null;
}

export const lineOf = (node) => node.startPosition.row + 1;

// Parses each text: [file, coverage, data] in input order. A file with a
// syntax error, or one `extract(rootNode, text)` throws on, is unread
// (extractor-error) and gives no data: links read from a broken tree would be
// guesses, so impact answers about it stay unknown.
export function parseTexts(g, texts, extract) {
  return texts.map(([f, text]) => {
    const tree = g.parser.parse(text);
    try {
      if (tree.rootNode.hasError) throw new Error('syntax error');
      return [f, { read: 'syntactic' }, extract(tree.rootNode, text)];
    } catch {
      return [f, { read: 'unread', reason: 'extractor-error' }, null];
    } finally {
      tree.delete();
    }
  });
}

// Below this many files, starting workers costs more than it saves.
const WORKER_MIN_FILES = 256;
const WORKER_URL = new URL('./tree-sitter-worker.js', import.meta.url);

// Parses every file and returns { coverage, data }. Large sets are split into
// contiguous shares parsed by worker threads; each file is parsed on its own
// and results are merged in input order, so the output never depends on the
// number of workers. The pack contract is synchronous, so this blocks on
// Atomics.wait and collects results with receiveMessageOnPort.
export function parseAll(ctx, g, files, extract) {
  const texts = files.map((f) => [f, ctx.read(f)]).filter(([, t]) => t !== null); // null: already unread, with the core's reason
  const n = texts.length < WORKER_MIN_FILES ? 1 : Math.min(availableParallelism(), 8);
  let results;
  if (n === 1) results = parseTexts(g, texts, extract);
  else {
    const done = new Int32Array(new SharedArrayBuffer(4));
    const ports = [];
    // Contiguous shares of about equal bytes.
    const share = texts.reduce((sum, [, t]) => sum + t.length, 0) / n;
    let start = 0;
    let bytes = 0;
    texts.forEach(([, t], i) => {
      bytes += t.length;
      if (bytes < share * (ports.length + 1) && i < texts.length - 1) return;
      const { port1, port2 } = new MessageChannel();
      new Worker(WORKER_URL, { workerData: { url: g.url, texts: texts.slice(start, i + 1), port: port2, done: done.buffer }, transferList: [port2] }).unref();
      ports.push(port1);
      start = i + 1;
    });
    for (let seen; (seen = Atomics.load(done, 0)) < ports.length; ) Atomics.wait(done, 0, seen);
    results = ports.flatMap((port) => {
      const { message } = receiveMessageOnPort(port);
      if (message.error) throw new Error(`parse worker: ${message.error}`);
      return message.results;
    });
  }
  const coverage = {};
  const data = new Map();
  for (const [f, c, d] of results) {
    coverage[f] = c;
    if (d) data.set(f, d);
  }
  return { coverage, data };
}
