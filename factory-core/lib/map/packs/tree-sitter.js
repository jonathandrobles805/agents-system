// The optional tree-sitter add-on shared by the language packs (go, python,
// solidity). web-tree-sitter and the grammar packages are optionalDependencies:
// the core stays zero-dependency, and without them these packs never detect, so
// their files stay text-only and impact answers about them stay "unknown".
// Not a pack itself: index.js loads only `<id>.pack.js` and `<id>/pack.js`.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const ts = await import('web-tree-sitter').then(
  async (m) => (await m.Parser.init(), m),
  () => null,
);

// A grammar from its npm package (which ships `<pkg>.wasm`), or null without the add-on.
export async function grammar(pkg) {
  if (!ts) return null;
  try {
    const dir = dirname(require.resolve(`${pkg}/package.json`));
    const parser = new ts.Parser();
    const lang = await ts.Language.load(join(dir, `${pkg}.wasm`));
    parser.setLanguage(lang);
    const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return { name: `${pkg}@${version}`, parser, query: (src) => new ts.Query(lang, src) };
  } catch {
    return null;
  }
}

export function detectFiles(g, files, what) {
  return g && files.length ? [`${files.length} ${what} file(s), parsed with ${g.name}`] : null;
}

export const lineOf = (node) => node.startPosition.row + 1;

// Parses each file and returns { coverage, data } where data maps a file to
// what `extract(rootNode)` returned. A file with a syntax error, or one
// `extract` throws on, is unread (extractor-error) and gives no data: links
// read from a broken tree would be guesses, so impact answers about it stay unknown.
export function parseAll(ctx, g, files, extract) {
  const coverage = {};
  const data = new Map();
  for (const f of files) {
    const text = ctx.read(f);
    if (text === null) continue; // already unread, with the core's reason
    const tree = g.parser.parse(text);
    try {
      if (tree.rootNode.hasError) throw new Error('syntax error');
      data.set(f, extract(tree.rootNode));
      coverage[f] = { read: 'syntactic' };
    } catch {
      coverage[f] = { read: 'unread', reason: 'extractor-error' };
    } finally {
      tree.delete();
    }
  }
  return { coverage, data };
}
