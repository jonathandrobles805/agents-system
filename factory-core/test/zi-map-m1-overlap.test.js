// M1: patterns init wrote itself that overlap on a re-run are a question for a person, not a failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tempDir, writeFiles, git, commitAll, runCli } from './helpers.js';

const setup = (root) => {
  const { code, out } = runCli(root, ['setup', '--json']);
  return { code, out, ...JSON.parse(out) };
};
const ok = (root, ...args) => {
  const r = runCli(root, args);
  assert.equal(r.code, 0, r.out);
};

test('a new file claimed by a moved folder and by another rule ends with one owner or one question', () => {
  const root = tempDir('overlap-');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  // Mostly .tsx files: init proposes the whole folder as ui.
  writeFiles(root, {
    'package.json': { name: 'acme', private: true, scripts: { test: 'node --test' } },
    'kiosk/App.tsx': 'export const App = () => null;\n',
    'kiosk/Menu.tsx': 'export const Menu = () => null;\n',
    'kiosk/Cart.tsx': 'export const Cart = () => null;\n',
    'kiosk/src/lib/clock.ts': 'export const now = () => Date.now();\n',
  });
  commitAll(root);
  assert.equal(setup(root).code, 3);
  ok(root, 'review', 'place:kiosk/**', 'move', 'backend');
  const settled = setup(root);
  assert.notEqual(settled.code, 1, settled.out);

  const file = 'kiosk/src/lib/password-reset.ts';
  writeFiles(root, { [file]: "import bcrypt from 'bcrypt';\nexport const reset = (p) => bcrypt.hash(p, 10);\n" });
  commitAll(root);
  const again = setup(root);
  assert.ok(again.code === 0 || again.code === 3, again.error);
  const { out } = runCli(root, ['sections']);
  assert.doesNotMatch(out, /matches more than one section/);
  const asked = again.review.filter((i) => !i.settled && /password-reset|kiosk\/src\/lib\b/.test(i.text) && /\bbackend\b/.test(i.text) && /\bsecurity\b/.test(i.text));
  // Either one section owns the file (nothing to ask), or a person is asked once.
  if (!asked.length) return assert.ok(!out.includes(`${file}: belongs to no section`), out);
  assert.equal(asked.length, 1, JSON.stringify(again.review, null, 2));

  // Answer it: give the file to security, or confirm if the item takes no move.
  if (runCli(root, ['review', asked[0].id, 'move', 'security']).code !== 0) ok(root, 'review', asked[0].id, 'confirm');
  assert.notEqual(setup(root).code, 1);
  ok(root, 'sections');
});
