// A parse worker for tree-sitter.js parseAll: parses one share of the files
// with the pack's own grammar and extractor, then signals the waiting thread.
import { workerData } from 'node:worker_threads';
import { parseTexts } from './tree-sitter.js';

const { url, texts, port, done } = workerData;
try {
  const pack = await import(url);
  port.postMessage({ results: parseTexts(pack.g, texts, pack.extract) });
} catch (err) {
  port.postMessage({ error: String(err?.message ?? err) });
} finally {
  const flag = new Int32Array(done);
  Atomics.add(flag, 0, 1);
  Atomics.notify(flag, 0);
}
