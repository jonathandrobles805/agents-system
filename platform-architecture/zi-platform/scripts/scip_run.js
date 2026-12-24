// scip_run.js: runs SCIP (scip-typescript, pinned in ../tools) over every JavaScript and TypeScript file. Started by
// connections.js in a process of its own; no commands.
//   node scip_run.js TASK.json     { tools, project, files, configs, own, index, out }
//
// SCIP's own command reads what each tsconfig.json names. When such a file cannot be loaded it leaves the whole folder out,
// and files no tsconfig names are never read; its --infer-tsconfig writes into the project. So its indexer is given the
// files here: first with the project's own settings, then once more for every file still missing. Nothing is written
// except the two files named in the task.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const task = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const { project } = task;
const scip = path.join(task.tools, 'node_modules/@sourcegraph/scip-typescript');
const need = createRequire(path.join(scip, 'package.json'));
const ts = need('typescript');
const { ProjectIndexer } = await import(pathToFileURL(path.join(scip, 'dist/src/ProjectIndexer.js')).href);
// These two can only be loaded as modules, so the way in is read from their package file.
const load = async (name) => {
  const dir = path.join(task.tools, 'node_modules', name);
  const main = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).exports?.['.'];
  const entry = [main?.import, main?.default, main].flatMap((x) => [x?.default, x]).find((x) => typeof x === 'string');
  return import(pathToFileURL(path.join(dir, entry)).href);
};
const { create, toBinary } = await load('@bufbuild/protobuf');
const { IndexSchema } = await load('@scip-code/scip');

const full = (f) => path.join(project, f).split(path.sep).join('/');
const wanted = new Map(task.files.map((f) => [full(f), f]));
const cache = { sources: new Map(), parsedCommandLines: new Map(), indexedFiles: new Set(), sourceInfos: new Map() };
const docs = [];
const notes = [];
const output = fs.openSync(task.index, 'w');
const writeIndex = (index) => { docs.push(...index.documents); fs.writeSync(output, toBinary(IndexSchema, index)); };
writeIndex(create(IndexSchema, {}));

// The project's own settings. A part that cannot be read (a base file in a package that is not installed) is left out, not the folder.
const read = (config) => {
  const file = full(config);
  const raw = ts.readConfigFile(file, ts.sys.readFile);
  if (!raw.config) { notes.push(`${config} could not be read`); return { options: {}, names: [] }; }
  const r = ts.parseJsonConfigFileContent(raw.config, ts.sys, path.posix.dirname(file), undefined, undefined, undefined, [{ extension: '.svelte', isMixedContent: true, scriptKind: ts.ScriptKind.Deferred }]);
  if (r.errors.some((e) => e.code !== 18003)) notes.push(`${config}: ${ts.flattenDiagnosticMessageText(r.errors.find((e) => e.code !== 18003).messageText, ' ').replaceAll(`${project}/`, '')}`);
  const options = r.options;
  // Short names lead to whole paths, and the project's own packages lead to their source, not to a built copy.
  const base = options.baseUrl ?? options.pathsBasePath ?? path.posix.dirname(file);
  const names = Object.fromEntries(Object.entries(options.paths ?? {}).map(([k, v]) => [k, v.map((t) => path.posix.resolve(base, t))]));
  return { options: { ...options, paths: { ...names, ...ownPaths } }, names: r.fileNames.map((f) => f.split(path.sep).join('/')).filter((f) => wanted.has(f)) };
};
const ownPaths = Object.fromEntries(Object.entries(task.own).map(([spec, f]) => [spec, [full(f)]]));
const run = (options, fileNames, name) => {
  const config = { options: { ...options, noEmit: true, skipLibCheck: true, composite: false, incremental: false, tsBuildInfoFile: undefined }, fileNames, errors: [] };
  if (fileNames.some((f) => f.endsWith('.svelte'))) Object.assign(config.options, { allowNonTsExtensions: true, allowJs: true });
  try {
    new ProjectIndexer(config, { cwd: project, projectRoot: project, projectDisplayName: name, progressBar: false, globalCaches: true, maxFileByteSizeNumber: 5_000_000, maxFileByteSize: '5mb', writeIndex, indexedProjects: new Set() }, cache).index();
  } catch (error) { notes.push(`${name}: ${String(error.message).split('\n')[0]}`); }
};
const seen = () => new Set(docs.map((d) => d.relativePath));

const settings = new Map(task.configs.map((c) => [c, read(c)]));
// The settings nearest to a file decide what its short names mean, also when settings higher up name the file too.
const nearest = (f) => [...settings.keys()].filter((c) => /^[tj]sconfig\.json$/.test(path.posix.basename(c)) && (path.posix.dirname(c) === '.' || f.startsWith(`${path.posix.dirname(c)}/`))).sort((a, b) => b.length - a.length)[0] ?? '';
for (const [c, { options, names }] of settings) {
  const mine = names.filter((f) => path.posix.dirname(nearest(wanted.get(f)) || '.').length <= path.posix.dirname(c).length);
  const have = seen();
  if (mine.some((f) => !have.has(wanted.get(f)))) run(options, mine, c);
}
// What no settings file names: tests, scripts, plain JavaScript.
const groups = new Map();
const have = seen();
for (const f of task.files) if (!have.has(f)) groups.set(nearest(f), [...(groups.get(nearest(f)) ?? []), full(f)]);
for (const [c, files] of groups) {
  const o = settings.get(c)?.options ?? { paths: ownPaths, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ESNext };
  run({ ...o, allowJs: true, checkJs: false, jsx: o.jsx ?? ts.JsxEmit.Preserve }, files, `files beside ${c || 'any settings'}`);
}
fs.closeSync(output);

// Which file uses which: a name used in one file and defined in another. A name the browser or JavaScript has already
// (Window, ArrayBuffer) and that a project only adds to in a .d.ts file is no link, and neither is a pattern such as '*.scss'.
const lib = path.dirname(need.resolve('typescript'));
const builtIn = new Set(fs.readdirSync(lib).filter((f) => /^lib\..*\.d\.ts$/.test(f)).flatMap((f) => [...fs.readFileSync(path.join(lib, f), 'utf8').matchAll(/^\s*(?:declare )?(?:interface|var|type|namespace|function) (\w+)/gm)].map((m) => m[1])));
const nameOf = (symbol) => symbol.match(/([^/#.`():]+)[/#.`():]*$/)?.[1] ?? '';
const defs = new Map();
for (const d of docs) for (const o of d.occurrences) if ((o.symbolRoles & 1) && !o.symbol.startsWith('local ')) { if (!defs.has(o.symbol)) defs.set(o.symbol, new Set()); defs.get(o.symbol).add(d.relativePath); }
const links = new Map();
for (const d of docs) for (const o of d.occurrences) for (const to of defs.get(o.symbol) ?? []) {
  if (to === d.relativePath || defs.get(o.symbol).has(d.relativePath)) continue;
  if (/\.d\.[cm]?ts$/.test(to) && (/\*\.?/.test(o.symbol) || builtIn.has(nameOf(o.symbol)))) continue;
  const key = `${d.relativePath}\0${to}`;
  if (!links.has(key)) links.set(key, { from: d.relativePath, to, line: o.range[0] + 1, name: nameOf(o.symbol) });
}
const read2 = seen();
fs.writeFileSync(task.out, JSON.stringify({ read: [...read2].filter((f) => wanted.has(full(f))), not_read: task.files.filter((f) => !read2.has(f)), links: [...links.values()], notes }));
