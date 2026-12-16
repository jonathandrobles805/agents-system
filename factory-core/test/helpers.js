// Builds a small fixture "platform" repository for the tests.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Every temporary folder a test creates lives under one folder per test
// process, removed when the process exits, so test runs leave nothing behind.
const TEMP_ROOT = mkdtempSync(join(tmpdir(), 'factory-test-'));
process.on('exit', () => rmSync(TEMP_ROOT, { recursive: true, force: true }));
export function tempDir(prefix = 'tmp-') {
  return mkdtempSync(join(TEMP_ROOT, prefix));
}

export const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CLI = join(PKG, 'bin', 'factory.js');
export const HOOK = join(PKG, 'hooks', 'scope-guard.js');

export function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
  }
}

export function commitAll(root, msg = 'change') {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', msg);
  return git(root, 'rev-parse', 'HEAD');
}

export function runCli(root, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

export function runHook(root, input, args = []) {
  const r = spawnSync(process.execPath, [HOOK, ...args], { cwd: root, encoding: 'utf8', input: JSON.stringify(input) });
  return { code: r.status, stderr: r.stderr || '', stdout: r.stdout || '' };
}

export const NO_TESTS = '!**/*.test.*';

export function baseSections() {
  return {
    version: 1,
    ignore: ['factory/**', '.claude/**'],
    aliases: { '@/': 'src/' },
    sections: {
      ui: { paths: ['src/ui/**', NO_TESTS] },
      api: { paths: ['src/api/**', NO_TESTS] },
      backend: { paths: ['src/services/**', 'src/events/**', 'src/lib/**', NO_TESTS] },
      data: { paths: ['prisma/**'] },
      security: { paths: ['src/security/**', NO_TESTS] },
      platform: { paths: ['.env', '.env.example', 'package.json', '.gitignore'] },
      quality: { paths: ['**/*.test.*'] },
      knowledge: { paths: ['docs/**', 'README.md'] },
    },
  };
}

const card = (section, extra = {}) => ({
  section,
  owner_agent: `${section}-agent`,
  purpose: `Owns the ${section} section.`,
  skills: [],
  verify: [`npm test -- ${section}`],
  ...extra,
});

export function baseCards() {
  return {
    ui: card('ui', { consumes: ['api'] }),
    api: card('api', {
      contracts: [{ id: 'history-api', files: ['src/api/history.js'] }],
      co_change: [{ when: ['src/api/history.js'], also_update: ['docs/api.md'], why: 'API docs describe every route' }],
    }),
    backend: card('backend'),
    data: card('data'),
    security: card('security', { risk: [{ paths: ['src/security/**'], tags: ['auth'] }] }),
    platform: card('platform'),
    quality: card('quality'),
    knowledge: card('knowledge'),
  };
}

export function sourceFiles() {
  return {
    'package.json': '{ "name": "fixture-platform", "private": true }\n',
    'README.md': '# Fixture platform\n',
    'docs/api.md': '# API\nGET /api/history\n',
    '.env.example': 'HISTORY_TTL=\nDATABASE_URL=\n',
    '.env': 'SECRET_KEY=do-not-read-me\nHISTORY_TTL=30\n',
    'prisma/schema.prisma': 'datasource db {\n  provider = "postgresql"\n}\n\nmodel History {\n  id Int @id\n  createdAt DateTime\n}\n',
    'src/api/index.js': [
      "const express = require('express');",
      "const historyRouter = require('./history');",
      'const app = express();',
      "app.use('/api', historyRouter);",
      'module.exports = app;',
      '',
    ].join('\n'),
    'src/api/history.js': [
      "const router = require('express').Router();",
      "const { canRead } = require('../security/permissions');",
      "const { listHistory } = require('../services/history-service');",
      "router.get('/history', canRead, async (req, res) => res.json(await listHistory()));",
      "router.get('/history/:id', canRead, async (req, res) => res.json({ id: req.params.id }));",
      'module.exports = router;',
      '',
    ].join('\n'),
    'src/security/permissions.js': 'export function canRead(req, res, next) { next(); }\n',
    'src/services/history-service.js': [
      "import { prisma } from '../lib/db';",
      "import { emitter } from '../events';",
      'export async function listHistory() {',
      '  const ttl = Number(process.env.HISTORY_TTL);',
      '  const rows = await prisma.history.findMany({ take: ttl });',
      "  emitter.emit('history.updated', rows.length);",
      '  return rows;',
      '}',
      '',
    ].join('\n'),
    'src/lib/db.js': 'export const prisma = {};\n',
    'src/lib/format.js': 'export const fmt = (d) => String(d);\n',
    'src/events/index.js': "import { EventEmitter } from 'node:events';\nexport const emitter = new EventEmitter();\n",
    'src/events/listeners.js': [
      "import { emitter } from './index';",
      "emitter.on('history.updated', (n) => console.log(n));",
      '',
    ].join('\n'),
    'src/ui/history.js': [
      "import { fmt } from '@/lib/format';",
      'export async function loadHistory() {',
      "  const res = await fetch('/api/history');",
      '  return (await res.json()).map(fmt);',
      '}',
      '',
    ].join('\n'),
    'src/ui/widget.js': [
      "import axios from 'axios';",
      'const BASE = window.location.origin;',
      'export const loadOne = (id) => axios.get(`${BASE}/api/history/${id}`);',
      '',
    ].join('\n'),
    'src/ui/old.js': [
      '// fetch(\'/api/history\')',
      "/* axios.get('/api/history/1') */",
      'export const nothing = 1;',
      '',
    ].join('\n'),
    'src/ui/history.test.js': "import { loadHistory } from './history';\ntest('x', () => loadHistory);\n",
  };
}

export function makeFixture({ sections = baseSections(), cards = baseCards(), files = {}, map = true } = {}) {
  const root = realpathSync(tempDir('fixture-'));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  const cardFiles = {};
  for (const [id, c] of Object.entries(cards)) cardFiles[`factory/cards/${id}.json`] = c;
  const mapFiles = map
    ? {
        'factory/map/consumers.json': [{ name: 'mobile-app', owner: 'mobile team', uses: ['route:/api/history'] }],
        'factory/map/declared.json': [
          { from: 'docs/api.md', to: 'src/api/history.js', why: 'docs describe the history routes' },
        ],
      }
    : {};
  writeFiles(root, {
    ...sourceFiles(),
    'factory/sections.json': sections,
    ...cardFiles,
    ...mapFiles,
    ...files,
  });
  commitAll(root, 'initial');
  return root;
}

export function cleanup(root) {
  rmSync(root, { recursive: true, force: true });
}
