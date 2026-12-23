// Part 2, screens: list every screen, and say which no app uses. Run: node --test tools/regression/part-2.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildMap } from '../../zi-platform/scripts/inspect_project.js';
import { drawPage } from '../../zi-platform/scripts/picture.js';
import { findScreens } from '../../zi-platform/scripts/screens.js';

const screens = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part2-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return findScreens(dir, buildMap(dir));
};
const table = (r) => Object.fromEntries(r.screens.map((s) => [s.name, s.status === 'used' ? s.used_by.join('+') : s.status]).sort());
const screen = (n) => `export function ${n}() { return <div/>; }`;

// A common shape: screens in a shared package, all exported from one file, used by an app.
const shared = {
  'packages/ui/package.json': '{"name":"@me/ui","main":"src/index.ts"}',
  'packages/ui/src/index.ts': "export * from './screens';\nexport { Button } from './button';",
  'packages/ui/src/button.tsx': 'export const Button = () => null;',
  'packages/ui/src/screens/index.ts': "export { HomeScreen } from './HomeScreen';\nexport * from './SendScreen';\nexport { default as LazyScreen } from './LazyScreen';\nexport { SwapScreen as TradeScreen } from './SwapScreen';\nexport { StoryScreen } from './StoryScreen';\nimport { LocalScreen } from './LocalScreen';\nexport { LocalScreen };",
  'packages/ui/src/screens/HomeScreen.tsx': `import { InnerScreen } from './InnerScreen';\nexport type HomeScreenProps = {};\n${screen('HomeScreen')}`,
  'packages/ui/src/screens/InnerScreen.tsx': screen('InnerScreen'),
  'packages/ui/src/screens/SendScreen.tsx': screen('SendScreen'),
  'packages/ui/src/screens/LazyScreen.tsx': 'export default function LazyScreen() { return null; }',
  'packages/ui/src/screens/SwapScreen.tsx': screen('SwapScreen'),
  'packages/ui/src/screens/LocalScreen.tsx': screen('LocalScreen'),
  'packages/ui/src/screens/StoryScreen.tsx': screen('StoryScreen'),
  'packages/ui/src/screens/StoryScreen.stories.tsx': "import { StoryScreen } from './StoryScreen';",
  'packages/ui/src/screens/SendScreen.test.tsx': "import { SendScreen } from './SendScreen';",
  'apps/ext/package.json': '{"name":"ext"}',
  'apps/ext/src/main.tsx': "import { App } from './App';",
  'apps/ext/src/App.tsx': "import { lazy } from 'react';\nimport { HomeScreen, type SendScreenProps } from '@me/ui';\n// import { SendScreen } from '@me/ui';\nconst Later = lazy(() => import('@me/ui').then((m) => ({ default: m.LazyScreen })));\nexport const App = () => <HomeScreen/>;",
};

test('screens behind a shared index are followed by name: used, not used, and used only in tests or stories', () => {
  assert.deepEqual(table(screens(shared)), {
    HomeScreen: 'apps/ext', InnerScreen: 'apps/ext', LazyScreen: 'apps/ext',
    SendScreen: 'tests only', StoryScreen: 'previews only', SwapScreen: 'not used', LocalScreen: 'not used',
  });
});

test('a renamed screen, import * as, and a second app are followed', () => {
  const more = { ...shared, 'apps/web/package.json': '{"name":"web"}', 'apps/web/src/index.tsx': "import { TradeScreen } from '@me/ui';\nimport * as UI from '@me/ui';\nconst x = UI.SendScreen;" };
  const t = table(screens(more));
  assert.equal(t.SwapScreen, 'apps/web');
  assert.equal(t.SendScreen, 'apps/web');
  assert.equal(t.LocalScreen, 'not used');
});

test('pages that a framework opens by their address are used: Next.js, React Router, Expo; an API route is not a screen', () => {
  const page = 'export default function P() { return <p/>; }';
  const next = screens({ 'package.json': '{"dependencies":{"next":"1"}}', 'src/app/(main)/users/[id]/page.tsx': page, 'src/app/api/x/route.ts': 'export const GET = 1;', 'src/app/layout.tsx': page });
  assert.deepEqual(next.screens.map((s) => [s.name, s.status]), [['/users/[id]', 'used']]);
  const remix = screens({ 'package.json': '{"dependencies":{"react-router":"7","@react-router/dev":"7"}}', 'app/routes/home.tsx': page, 'app/routes/api.x.ts': 'export const loader = 1;' });
  assert.deepEqual(remix.screens.map((s) => s.name), ['home']);
  const expo = screens({ 'package.json': '{"dependencies":{"expo-router":"3"}}', 'app/_layout.tsx': page, 'app/settings.tsx': page });
  assert.deepEqual(expo.screens.map((s) => s.name), ['/settings']);
});

test('one app without packages: a page file nothing imports is not used', () => {
  const r = screens({ 'package.json': '{"name":"x"}', 'src/main.tsx': "import App from './App';", 'src/App.tsx': "import Home from './pages/Home';\nexport default function App() { return <Home/>; }", 'src/pages/Home.tsx': 'export default function Home() { return null; }', 'src/pages/Old.tsx': 'const Old = () => null;\nexport default Old;', 'src/pages/helpers.ts': 'export const x = 1;' });
  assert.deepEqual(table(r), { Home: 'the app', Old: 'not used' });
});

test('when the use cannot be followed it says unknown, never "not used"', () => {
  const r = screens({ 'package.json': '{}', 'src/views/Home.vue': '<template/>', 'ios/LoginView.swift': 'struct LoginView: View {}', 'android/MenuScreen.kt': '' });
  assert.deepEqual(table(r), { Home: 'unknown', LoginView: 'unknown', MenuScreen: 'unknown' });
  const lib = screens({ 'packages/a/package.json': '{"name":"a","main":"i.ts"}', 'packages/a/i.ts': "export * from './MenuScreen';", 'packages/a/MenuScreen.tsx': screen('MenuScreen'), 'packages/b/package.json': '{"name":"b","main":"i.ts"}', 'packages/b/i.ts': "export * from 'a';" });
  assert.deepEqual(table(lib), { MenuScreen: 'unknown' });
  assert.match(lib.notes.join(' '), /no app/i);
});

test('every screen has a real file and line, and the numbers add up', () => {
  const r = screens(shared);
  for (const s of r.screens) assert.match(shared[s.file].split('\n')[s.line - 1], new RegExp(s.name));
  assert.equal(r.counts.used + r.counts['not used'] + r.counts['tests only'] + r.counts['previews only'] + r.counts.unknown, r.screens.length);
});

// ---------- found on real projects: Documenso, Bluesky, Rainbow, Umami, Formbricks ----------

test('an app stays an app when another package imports from it, also when it is the top folder', () => {
  const t = (app, extra) => table(screens({ 'package.json': '{"name":"root","main":"index.js"}', [`${app}src/main.ts`]: "import './screens/HomeScreen';", [`${app}src/screens/HomeScreen.tsx`]: screen('HomeScreen'), [`${app}src/x.ts`]: 'export const x = 1;', 'tools/k/package.json': '{"name":"k","main":"i.ts"}', 'tools/k/i.ts': `import '../../${app}src/x';`, ...extra }));
  assert.equal(t('apps/web/', { 'apps/web/package.json': '{"name":"web"}' }).HomeScreen, 'not used');
  assert.equal(t('', {}).HomeScreen, 'not used');
});

test('the web and phone versions of one screen are one screen', () => {
  const r = screens({ 'package.json': '{}', 'src/main.ts': "import { MapScreen } from './screens/MapScreen'; MapScreen;", 'src/screens/MapScreen.tsx': screen('MapScreen'), 'src/screens/MapScreen.web.tsx': screen('MapScreen'), 'src/screens/MapScreen.ios.tsx': screen('MapScreen') });
  assert.deepEqual(r.screens.map((s) => [s.name, s.status]), [['MapScreen', 'used']]);
});

test('parts of a screen are not screens; a folder of screens is', () => {
  const c = (n) => `export default function ${n}() { return null; }`;
  const r = screens({ 'package.json': '{}', 'src/main.ts': '', 'src/scenes/Login/index.tsx': c('Login'), 'src/scenes/Login/Notice.tsx': c('Notice'), 'src/scenes/Doc/components/Row.tsx': c('Row'), 'src/scenes/Settings/Members.tsx': c('Members'), 'src/scenes/Home.tsx': c('Home') });
  assert.deepEqual(r.screens.map((s) => s.name).sort(), ['Home', 'Login', 'Members']);
});

test('a page and the component it shows are one screen, and loading.tsx is not a screen', () => {
  const r = screens({ 'package.json': '{"dependencies":{"next":"1"}}', 'app/users/page.tsx': "import { UsersPage } from './UsersPage';\nexport default function P() { return <UsersPage/>; }", 'app/users/UsersPage.tsx': screen('UsersPage'), 'app/users/loading.tsx': 'export default function LoadingPage() { return null; }', 'app/users/OldPage.tsx': screen('OldPage') });
  assert.deepEqual(table(r), { '/users': 'the app', OldPage: 'not used' });
});

test('page templates that are not followed are named, never "0 screens" in silence', () => {
  const r = screens({ 'app.py': '', 'shop/templates/home.html': '', 'shop/templates/cart.html': '' });
  assert.match(r.notes.join(' '), /2 page templates/);
});

test('the page shows the screens, the unused ones first, and which branch was read', () => {
  const html = drawPage({ files: [], own_packages: [], coverage: buildMap(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-'))).coverage }, 'demo', { screens: screens(shared), branch: 'main at 1a2b3c4' });
  assert.ok(html.includes('main at 1a2b3c4'));
  assert.ok(html.indexOf('SwapScreen') < html.indexOf('HomeScreen') && html.indexOf('SwapScreen') > 0);
  assert.match(html, /7 screens/);
});
