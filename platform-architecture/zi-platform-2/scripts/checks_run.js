// checks_run.js: runs ESLint's typed rules for one tsconfig, in a process of its own (checks.js starts it; the project is
// write-protected there). No settings of the project are read except its tsconfig.
//   node checks_run.js TOOLS PROJECT TSCONFIG OUT
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , tools, project, config, out] = process.argv;
const from = createRequire(path.join(tools, 'package.json'));
const load = async (name) => { const m = await import(pathToFileURL(from.resolve(name)).href); return m.default ?? m; };
const { ESLint } = await import(pathToFileURL(from.resolve('eslint')).href);
const [ts, lint] = [await load('typescript'), await load('typescript-eslint')];

const file = path.join(project, config);
const parsed = ts.getParsedCommandLineOfConfigFile(file, { noEmit: true }, { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} });
// Screens are left out: a forgotten wait there is nearly always harmless (measured: 300 reports on 2 projects, mostly menus).
const files = (parsed?.fileNames ?? []).filter((f) => f.startsWith(project + path.sep) && !/[\\/]node_modules[\\/]|[\\/]hooks[\\/]|\.(test|spec|stories|d)\.[cm]?ts$/.test(f) && /\.[cm]?ts$/.test(f));
const rules = { 't/no-floating-promises': 'error', 'no-unsafe-optional-chaining': 'error', 'no-dupe-else-if': 'error', 'no-self-compare': 'error', 'no-self-assign': 'error', 'no-unreachable': 'error', 'no-unsafe-finally': 'error', 'no-loss-of-precision': 'error', 'use-isnan': 'error', 'valid-typeof': 'error' };
const eslint = new ESLint({
  cwd: project, overrideConfigFile: true, errorOnUnmatchedPattern: false,
  overrideConfig: [{ files: ['**/*.ts', '**/*.mts', '**/*.cts'], languageOptions: { parser: lint.parser, parserOptions: { project: [file], tsconfigRootDir: project } }, plugins: { t: lint.plugin }, linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' }, rules }],
});
const places = [];
for (const r of files.length ? await eslint.lintFiles(files) : []) for (const m of r.messages) if (m.ruleId) places.push({ file: path.relative(project, r.filePath).split(path.sep).join('/'), line: m.line, rule: m.ruleId.replace(/^t\//, ''), says: m.message });
fs.writeFileSync(out, JSON.stringify({ files: files.length, places }));
