// The tree-sitter language packs (go, python, solidity): an optional add-on.
// With it, imports resolve the way each language does; without it, nothing
// changes: those files stay text-only and impact answers about them are unknown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap, serialize } from '../lib/map/build.js';
import { impact } from '../lib/impact.js';
import { parseAll, parseTexts } from '../lib/map/packs/tree-sitter.js';
import * as go from '../lib/map/packs/go/pack.js';
import { CLI, cleanup, makeFixture, runCli } from './helpers.js';

const skip = await import('web-tree-sitter').then(() => false, () => 'web-tree-sitter (optional add-on) is not installed');
const links = (map, from) => [...new Set(map.edges.filter((e) => e.from === from && e.type === 'imports').map((e) => e.to))].sort();

test('go: an import links the files defining the names used; siblings link by package-level names', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'go.mod': 'module example.com/app\n\nrequire example.com/lib v1.0.0\n\nreplace example.com/lib => ./third/lib\n',
      'go.work': 'go 1.22\n\nuse (\n\t.\n\t./tools\n)\n',
      'pkg/api/api.go': 'package api\n\nimport (\n\t"example.com/app/pkg/store"\n\tlib "example.com/lib/util"\n\t"example.com/tools/gen"\n\t"fmt"\n\t_ "example.com/app/pkg/plugins"\n)\n\nvar tracer = store.Open()\n\nfunc Register() { fmt.Println(lib.X, gen.Run) }\n',
      'pkg/api/server.go': 'package api\n\nfunc Serve() { _ = tracer; Register() }\n',
      'pkg/api/check.go': 'package api\n\nvar _ = 1 // the blank identifier is never a name\n',
      'cmd/a.go': 'package main\n',
      'cmd/main.go': 'package main\n\nfunc main() {}\n',
      'pkg/api/server_test.go': 'package api\n\nfunc TestServe() { Serve() }\n',
      'pkg/store/open.go': 'package store\n\nfunc Open() int { return 1 }\n',
      'pkg/store/close.go': 'package store\n\nfunc Close() {}\n',
      'pkg/plugins/a.go': 'package plugins\n\nfunc init() {}\n',
      'pkg/plugins/b.go': 'package plugins\n',
      'pkg/nested/go.mod': 'module example.com/other\n',
      'pkg/nested/n.go': 'package nested\n\nfunc N() {}\n',
      'pkg/use/use.go': 'package use\n\nimport (\n\t"example.com/app/pkg/nested"\n\t"example.com/app/pkg/gone"\n)\n\nvar _ = nested.N\n',
      'third/lib/go.mod': 'module example.com/lib\n',
      'third/lib/util/u.go': 'package util\n\nvar X = 1\n',
      'tools/go.mod': 'module example.com/tools\n',
      'tools/gen/gen.go': 'package gen\n\nfunc Run() {}\n',
      'svc/go.mod': 'module example.com/svc\n',
      'svc/vendor/modules.txt': '# example.com/dep v1.0.0\n',
      'svc/vendor/example.com/dep/d.go': 'package dep\n\nfunc D() {}\n',
      'svc/main.go': 'package main\n\nimport "example.com/dep"\n\nfunc main() { dep.D() }\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  // store.Open is in open.go only; a local replace and a go.work module resolve; the blank import links its package.
  assert.deepEqual(links(map, 'pkg/api/api.go'), ['pkg/plugins/a.go', 'pkg/plugins/b.go', 'pkg/store/open.go', 'third/lib/util/u.go', 'tools/gen/gen.go']);
  assert.deepEqual(links(map, 'pkg/api/server.go'), ['pkg/api/api.go']);
  assert.deepEqual(links(map, 'pkg/api/server_test.go'), ['pkg/api/server.go']);
  assert.deepEqual(links(map, 'cmd/a.go'), [], 'the package clause is not a use of func main');
  assert.equal(map.edges.find((e) => e.from === 'pkg/api/server.go').basis, 'same-package');
  // A directory inside a nested module is not part of the outer module.
  assert.deepEqual(links(map, 'pkg/use/use.go'), []);
  assert.deepEqual(
    map.unresolved.filter((u) => u.from === 'pkg/use/use.go').map((u) => u.detail),
    ['example.com/app/pkg/nested', 'example.com/app/pkg/gone'],
  );
  assert.deepEqual(links(map, 'svc/main.go'), ['svc/vendor/example.com/dep/d.go']);
  assert.equal(map.nodes['pkg/api/api.go'].read, 'syntactic');
  assert.equal(map.nodes['pkg/api/api.go'].extractor, 'pack:go@3');
  assert.match(map.packs.find((p) => p.id === 'go').evidence[0], /\.go file\(s\), parsed with tree-sitter-go@/);
  assert.equal(serialize(buildMap(root)), serialize(map), 'same code, same map');
});

test('go: planted new package imported by pkg/api: its impact includes api.go', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'go.mod': 'module example.com/app\n',
      'pkg/api/api.go': 'package api\n\nimport "example.com/app/pkg/fresh"\n\nfunc Routes() { fresh.Handle() }\n',
      'pkg/fresh/fresh.go': 'package fresh\n\nfunc Handle() {}\n',
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  assert.ok(impact(root, ['pkg/fresh/fresh.go']).candidates.some((c) => c.file === 'pkg/api/api.go'));
});

test('a Go file with a syntax error and a .zig file are unread: impact says unknown, check names them', { skip }, (t) => {
  const root = makeFixture({
    files: { 'go.mod': 'module example.com/app\n', 'src/api/broken.go': 'package api\n\nfunc Broken( {\n', 'src/api/tool.zig': 'const std = @import("std");\n' },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['src/api/broken.go']);
  assert.equal(r.status, 'unknown');
  assert.deepEqual(r.unknown.targets, [{ target: 'src/api/broken.go', read: 'unread', reason: 'extractor-error', lang: 'go' }]);
  assert.equal(impact(root, ['src/api/tool.zig']).status, 'unknown');
  const check = runCli(root, ['map', 'check']);
  assert.equal(check.code, 1);
  assert.match(check.out, /src\/api\/: 2 file\(s\): broken\.go, tool\.zig \(extractor-error 1, no-extractor-for-language: zig 1\)/);
});

test('python: relative imports, packages, src layout, project roots and split namespace packages', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'netbox/manage.py': 'from dcim.models import Device\nimport django\n',
      'netbox/dcim/__init__.py': '',
      'netbox/dcim/models/__init__.py': 'from .devices import Device\n',
      'netbox/dcim/models/devices.py': 'class Device: pass\n',
      'netbox/dcim/views.py': 'from . import models\nfrom .models import devices, Device\nfrom ..nowhere import missing\nfrom .nothere import x\n',
      'src/ns/alpha.py': 'A = 1\n',
      'plugins/ns/beta.py': 'B = 1\n',
      'plugins/setup.py': '',
      'app.py': 'from ns import alpha, beta\nimport ns\nimport ns.gamma\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  assert.deepEqual(links(map, 'netbox/manage.py'), ['netbox/dcim/__init__.py', 'netbox/dcim/models/__init__.py']);
  assert.deepEqual(links(map, 'netbox/dcim/models/__init__.py'), ['netbox/dcim/models/devices.py']);
  assert.deepEqual(links(map, 'netbox/dcim/views.py'), ['netbox/dcim/models/__init__.py', 'netbox/dcim/models/devices.py']);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'netbox/dcim/views.py').map((u) => u.detail), ['..nowhere', '.nothere']);
  // ns is split across src/ and plugins/ (plugins/ holds setup.py, so it is a root): both portions link.
  assert.deepEqual(links(map, 'app.py'), ['plugins/ns/beta.py', 'src/ns/alpha.py']);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'app.py').map((u) => u.detail), ['ns.gamma']);
});

test('go: a required module under the main module path is third-party; interface methods and method names are not uses', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'go.mod': 'module gitea.dev\n\nrequire (\n\tgitea.dev/actionslib v1.7.2\n\tgithub.com/x/y v1.0.0 // indirect\n)\n',
      'svc/run.go': 'package svc\n\nimport (\n\t"gitea.dev/actionslib/model"\n\t"gitea.dev/models/db"\n)\n\nvar _ = model.X\nvar _ = db.Delete\n',
      'models/db/context.go': 'package db\n\nfunc Delete() {}\n\nfunc Insert() {}\n',
      'models/db/engine.go': 'package db\n\ntype Session interface {\n\tDelete(...any) (int64, error)\n}\n\ntype E struct{ Insert func() }\n\nfunc (e *E) Insert() {}\n',
      'models/db/use.go': 'package db\n\nfunc Use() { Delete() }\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  assert.deepEqual(links(map, 'svc/run.go'), ['models/db/context.go']);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'svc/run.go'), []);
  assert.deepEqual(links(map, 'models/db/engine.go'), []);
  assert.deepEqual(links(map, 'models/db/use.go'), ['models/db/context.go']);
});

test('python: importing a submodule also links every parent package __init__.py, weak', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'shop/__init__.py': '',
      'shop/core/__init__.py': '',
      'shop/core/types/__init__.py': 'X = 1\n',
      'shop/core/types/common.py': 'C = 1\n',
      'shop/pay/mutations/capture.py': 'from ...core.types import common\nimport shop.core.types.common\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  const out = map.edges.filter((e) => e.from === 'shop/pay/mutations/capture.py' && e.type === 'imports');
  const strong = [...new Set(out.filter((e) => !e.weak).map((e) => e.to))].sort();
  const weak = [...new Set(out.filter((e) => e.weak).map((e) => e.to))].sort();
  assert.deepEqual(strong, ['shop/core/types/common.py']);
  assert.deepEqual(weak, ['shop/__init__.py', 'shop/core/__init__.py', 'shop/core/types/__init__.py']);
  runCli(root, ['map', 'build']);
  assert.ok(impact(root, ['shop/core/types/__init__.py']).candidates.some((c) => c.file === 'shop/pay/mutations/capture.py'));
});

test('python: __import__ and import_module of a literal link; a computed name is a dynamic-import, with the package its static prefix names', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'py/lib/__init__.py': '',
      'py/lib/core.py': 'def core():\n    return 1\n',
      'py/app/__init__.py': '',
      'py/app/dyn.py': "import importlib\nfrom importlib import import_module\nname = 'core'\nmod = importlib.import_module('lib.' + name)\nm2 = __import__('lib.core')\nm3 = import_module('lib.core')\nm4 = __import__(name)\nm5 = import_module(f\"lib.{name}\")\n",
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  const at = map.edges.filter((e) => e.from === 'py/app/dyn.py' && e.to === 'py/lib/core.py').map((e) => e.at);
  assert.deepEqual(at, ['py/app/dyn.py:5', 'py/app/dyn.py:6']);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'py/app/dyn.py').map((u) => `${u.kind} ${u.at} ${u.detail || ''}`), ['dynamic-import py/app/dyn.py:4 py/lib/*', 'dynamic-import py/app/dyn.py:7 ', 'dynamic-import py/app/dyn.py:8 py/lib/*']);
});

test('solidity: relative paths, the closest remappings, foundry lib, inheritance through imports', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'remappings.txt': '@lib/=shared/\n',
      'foundry.toml': '[profile.default]\nremappings = ["@oz/=contracts/"]\n',
      'contracts/Base.sol': 'pragma solidity ^0.8.0;\ncontract Base {}\n',
      'contracts/Token.sol': 'import "./Mid.sol";\nimport "@oz/Base.sol";\nimport "forge-std/Test.sol";\ncontract Token is Mid, Root {}\n',
      'contracts/Mid.sol': 'import {Root} from "../shared/Root.sol";\ncontract Mid {}\n',
      'contracts/Bad.sol': 'import "./Nope.sol";\ncontract Bad is Lost {}\n',
      'contracts/Odd.sol': 'import {Base as B} from "./Base.sol";\ncontract Odd is B, Ghost {}\n',
      'shared/Root.sol': 'contract Root {}\n',
      'lib/forge-std/src/Test.sol': 'contract Test {}\n',
      'pkg/remappings.txt': '@lib/=local/\n',
      'pkg/local/X.sol': 'contract X {}\n',
      'pkg/A.sol': 'import "@lib/X.sol";\nimport "@openzeppelin/contracts/token/ERC20.sol";\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  assert.deepEqual(links(map, 'contracts/Token.sol'), ['contracts/Base.sol', 'contracts/Mid.sol', 'lib/forge-std/src/Test.sol', 'shared/Root.sol']);
  assert.equal(map.edges.find((e) => e.from === 'contracts/Token.sol' && e.to === 'shared/Root.sol').basis, 'inherits');
  // pkg/remappings.txt is closer than the root one; a package outside git is not "unresolved".
  assert.deepEqual(links(map, 'pkg/A.sol'), ['pkg/local/X.sol']);
  assert.ok(!map.unresolved.some((u) => u.from === 'pkg/A.sol'));
  // A base behind an unresolved import is not reported twice; an alias names a direct import.
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'contracts/Bad.sol').map((u) => [u.kind, u.detail]), [['unresolved-import', './Nope.sol']]);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'contracts/Odd.sol').map((u) => [u.kind, u.detail]), [['unknown-name', 'Ghost']]);
});

test('worker threads parse exactly what one thread parses', { skip }, () => {
  const texts = Array.from({ length: 300 }, (_, i) => [`p${i}/a.go`, i === 7 ? 'package p\nfunc (' : `package p${i}\nimport "x/y"\nvar V${i} = y.Z\n`]);
  const ctx = { read: (f) => texts.find(([n]) => n === f)[1] };
  const { coverage, data } = parseAll(ctx, go.g, texts.map(([f]) => f), go.extract);
  const one = parseTexts(go.g, texts, go.extract);
  assert.deepEqual(Object.entries(coverage), one.map(([f, c]) => [f, c]));
  assert.deepEqual([...data], one.filter(([, , d]) => d).map(([f, , d]) => [f, d]));
  assert.equal(coverage['p7/a.go'].reason, 'extractor-error');
});

test('without the add-on, the packs do not detect and Go files stay text-only', (t) => {
  const root = makeFixture({ files: { 'go.mod': 'module example.com/app\n', 'main.go': 'package main\n' } });
  t.after(() => cleanup(root));
  // A loader hook that makes web-tree-sitter impossible to import.
  const hook = `data:text/javascript,export async function resolve(s, c, next) { if (s === 'web-tree-sitter') throw new Error('absent'); return next(s, c); }`;
  const register = `data:text/javascript,import { register } from 'node:module'; register(${JSON.stringify(hook)});`;
  const r = spawnSync(process.execPath, ['--import', register, CLI, 'map', 'build'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const map = JSON.parse(runCli(root, ['impact', 'main.go', '--json']).out);
  assert.equal(map.status, 'unknown');
  assert.equal(map.unknown.targets[0].reason, 'no-extractor-for-language');
});

test('python: a renamed import_module or importlib module is still an import', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'py/lib/__init__.py': '',
      'py/lib/core.py': 'def core():\n    return 1\n',
      'py/app/__init__.py': '',
      'py/app/alias.py': 'from importlib import import_module as im\nimport importlib as il\nm = im("lib.core")\nn = il.import_module("lib.core")\no = im(name)\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  assert.deepEqual(map.edges.filter((e) => e.from === 'py/app/alias.py' && e.to === 'py/lib/core.py').map((e) => e.at), ['py/app/alias.py:3', 'py/app/alias.py:4']);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'py/app/alias.py').map((u) => `${u.kind} ${u.at}`), ['dynamic-import py/app/alias.py:5']);
});

test('impact: a Python string that names a module by its dotted name, with no link, makes the answer partial', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'py/lib/__init__.py': '',
      'py/lib/core.py': 'def core():\n    return 1\n',
      'py/app/settings.py': 'HANDLERS = ["lib.core:core"]\nOTHER = "lib.corex"\n',
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const r = impact(root, ['py/lib/core.py']);
  assert.equal(r.status, 'partial');
  assert.deepEqual(r.unknown.mentions.map((m) => m.at), ['py/app/settings.py:1']);
});

// Tester A, re-test 5 (W5, W10): saleor's settings list "pkg.mod.Class" for
// a loader; tests patch "pkg.mod.name".
test('python: a dotted string "pkg.mod.Attr" names the module (the longest prefix that is a module); mock.patch of one links as mocks', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'py/lib/__init__.py': '',
      'py/lib/core.py': 'def main():\n    return 1\n',
      'py/lib/sub/__init__.py': '',
      'py/lib/sub/x.py': 'TABLE = {}\n',
      'py/settings.py': 'PLUGINS = ["lib.core.main", "lib.sub.x.Thing"]\nOTHER = "lib.sub.Thing"\nNOPE = "lib.corex.main"\n',
      'py/tests/test_p.py': 'from unittest import mock\n\n@mock.patch("lib.core.main", return_value=2)\ndef test_x(m):\n    with mock.patch.dict("lib.sub.x.TABLE", {}):\n        assert m() == 2\n',
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const map = JSON.parse(readFileSync(join(root, 'factory/map/map.json'), 'utf8'));
  assert.deepEqual(map.edges.filter((e) => e.type === 'mocks').map((e) => `${e.to} ${e.at}`).sort(), ['py/lib/core.py py/tests/test_p.py:3', 'py/lib/sub/x.py py/tests/test_p.py:5']);
  const net = (f) => impact(root, [f]).unknown.mentions.map((m) => m.at);
  assert.deepEqual(net('py/lib/core.py'), ['py/settings.py:1']);
  assert.deepEqual(net('py/lib/sub/x.py'), ['py/settings.py:1']);
  assert.deepEqual(net('py/lib/sub/__init__.py'), ['py/settings.py:2']);
  assert.equal(impact(root, ['py/lib/core.py']).status, 'partial');
  assert.ok(Object.values(impact(root, ['py/lib/core.py']).impacted).flat().some((f) => f.file === 'py/tests/test_p.py'));
});

// Tester A, re-test 5 (W3): code that puts a folder on sys.path.
test('python: a constant sys.path.insert/append, pytest pythonpath and a script\'s own folder add a root; a first-party module no root reaches is unresolved', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'py/lib/__init__.py': '',
      'py/lib/core.py': 'def main():\n    return 1\n',
      'py/app/run.py': 'import os, sys\nsys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "lib"))\nimport core\n',
      'tools/gen/helper.py': 'X = 1\n',
      'tools/a.py': 'import sys\nfrom pathlib import Path\nsys.path.append(str(Path(__file__).resolve().parent / "gen"))\nimport helper\n',
      'tools/b.py': 'import os, sys\nsys.path.insert(0, os.environ["X"])\nimport deep\nimport django\n',
      'pkgx/__init__.py': '',
      'pkgx/inner/__init__.py': '',
      'pkgx/inner/deep.py': '',
      'svc/pyproject.toml': '[tool.pytest.ini_options]\npythonpath = ["src2"]\n',
      'svc/src2/util.py': '',
      'svc/tests/test_u.py': 'import util\n',
      'jobs/worker.py': '',
      'jobs/json.py': '',
      'jobs/requests.py': '',
      'jobs/run.py': 'import worker\n',
      'requirements.txt': 'requests==2.0\n',
      'scripts/tool.py': 'import worker\nimport json\nimport requests\nimport numpy\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  for (const [from, to] of [['py/app/run.py', 'py/lib/core.py'], ['tools/a.py', 'tools/gen/helper.py'], ['svc/tests/test_u.py', 'svc/src2/util.py'], ['jobs/run.py', 'jobs/worker.py']]) {
    assert.deepEqual(links(map, from), [to], from);
  }
  assert.deepEqual(map.unresolved.filter((u) => /^(scripts|tools)\//.test(u.from)).map((u) => `${u.at} ${u.detail}`), ['scripts/tool.py:1 worker', 'tools/b.py:3 deep']);
});

// Tester A, re-test 3 (S3, S4).
test('python: console-script entry points in pyproject.toml, setup.cfg and setup.py link the module they run', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'py/lib/__init__.py': '',
      'py/lib/core.py': 'def main():\n    return 1\n',
      'py/lib/cli.py': 'def run():\n    return 1\n',
      'py/lib/web.py': 'def app():\n    return 1\n',
      'py/pyproject.toml': '[project]\nname = "x"\ndependencies = ["requests"]\n[project.scripts]\nxcli = "lib.core:main"\n"x-ext" = "requests.cli:main"\n',
      'py/setup.cfg': '[options.entry_points]\nconsole_scripts =\n    xrun = lib.cli:run\n',
      'py/setup.py': 'from setuptools import setup\nsetup(entry_points={"gui_scripts": ["xweb = lib.web:app"]})\n',
    },
  });
  t.after(() => cleanup(root));
  runCli(root, ['map', 'build']);
  const map = JSON.parse(readFileSync(join(root, 'factory/map/map.json'), 'utf8'));
  assert.deepEqual(map.edges.filter((e) => e.type === 'runs').map((e) => `${e.from} ${e.to} ${e.at}`).sort(), [
    'py/pyproject.toml py/lib/core.py py/pyproject.toml:5',
    'py/setup.cfg py/lib/cli.py py/setup.cfg:3',
    'py/setup.py py/lib/web.py py/setup.py:2',
  ]);
  const r = impact(root, ['py/lib/core.py']);
  assert.equal(r.unknown.mentions.length, 0);
  assert.ok(Object.values(r.impacted).flat().some((f) => f.file === 'py/pyproject.toml'));
});

// Tester A, re-test 5 (W7).
test('go: //go:generate go run links the program it runs (a file, a folder or a package of the module; a local path from the folder, else the root); one naming nothing is unresolved', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'go.mod': 'module example.com/x\n\ngo 1.22\n',
      'tools/gen/main.go': 'package main\n\nfunc main() {}\n',
      'tools/gen/main_test.go': 'package main\n',
      'tools/other/main.go': 'package main\n\nfunc main() {}\n',
      'pkg/m/m.go': 'package m\n\n//go:generate go run ../../tools/gen/main.go -out x.go\n//go:generate go run -mod=mod ../../tools/gen\n//go:generate go run example.com/x/tools/other\n//go:generate go run golang.org/x/tools/cmd/stringer@v0.1.0 -type=T\n//go:generate go run ./nope\n//go:generate go run ./tools/other/main.go\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  assert.deepEqual(map.edges.filter((e) => e.type === 'runs' && e.from === 'pkg/m/m.go').map((e) => `${e.to} ${e.at}`).sort(), [
    'tools/gen/main.go pkg/m/m.go:3', 'tools/gen/main.go pkg/m/m.go:4', 'tools/other/main.go pkg/m/m.go:5', 'tools/other/main.go pkg/m/m.go:8',
  ]);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'pkg/m/m.go').map((u) => `${u.at} ${u.detail}`), ['pkg/m/m.go:7 ./nope']);
});

test('go: //go:embed links the Go file to each file its patterns match (a glob or a folder); a pattern matching nothing is unresolved', { skip }, (t) => {
  const root = makeFixture({
    files: {
      'go.mod': 'module example.com/x\n\ngo 1.22\n',
      'cmd/main.go': 'package main\n\nimport _ "embed"\n\n//go:embed assets/*.js "assets/a b.css"\nvar js string\n\n//go:embed all:tpl\nvar tpl string\n\n//go:embed gone.txt\nvar gone string\n\nfunc main() {}\n',
      'cmd/assets/app.js': "console.log('app')\n",
      'cmd/assets/a b.css': 'p {}\n',
      'cmd/assets/skip.txt': 'x\n',
      'cmd/tpl/sub/page.tmpl': 'x\n',
    },
  });
  t.after(() => cleanup(root));
  const map = buildMap(root);
  assert.deepEqual(map.edges.filter((e) => e.type === 'embeds').map((e) => `${e.to} ${e.at}`).sort(), [
    'cmd/assets/a b.css cmd/main.go:5',
    'cmd/assets/app.js cmd/main.go:5',
    'cmd/tpl/sub/page.tmpl cmd/main.go:8',
  ]);
  assert.deepEqual(map.unresolved.filter((u) => u.from === 'cmd/main.go').map((u) => `${u.kind} ${u.at} ${u.detail}`), ['unresolved-import cmd/main.go:11 gone.txt']);
  runCli(root, ['map', 'build']);
  assert.ok(Object.values(impact(root, ['cmd/assets/app.js']).impacted).flat().some((f) => f.file === 'cmd/main.go'));
});
