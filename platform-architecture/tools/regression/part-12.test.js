// Part 12: the copy of the code without comments that the AI reads.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import './zi_home.js';
import { checkCode } from '../../zi-platform/scripts/check_proof.js';
import { makeCopy, withoutComments } from '../../zi-platform/scripts/code_copy.js';

const skip = process.env.ZI_SCIP ? false : 'needs TypeScript: set ZI_SCIP';
// Each line: a language, the code, and what must be left. `~` marks where only a comment was.
const same = (file, text) => assert.equal(withoutComments(file, text), text, `${file}: ${text}`);

test('JavaScript: comments go; addresses, patterns, texts and words of a page stay', { skip }, () => {
  assert.equal(withoutComments('a.tsx', "#!/usr/bin/env node\n// one\nconst u = 'https://x.com'; // two\nconst r = /\\/\\/[/*]/g; /* three\nfour */ const t = `// ${a /* five */} /* no */`;\nconst p = <p title=\"// x\">see https://x.com /* words */{/* six */}</p>;"),
    "#!/usr/bin/env node\n\nconst u = 'https://x.com';\nconst r = /\\/\\/[/*]/g;\n const t = `// ${a  } /* no */`;\nconst p = <p title=\"// x\">see https://x.com /* words */{ }</p>;");
});

test('other languages: only comments go, and what looks like one stays', () => {
  for (const [file, before, after] of [
    ['a.rs', "/// doc\nfn a<'a>(x: &'a str) -> char { let s = r#\"// \" no\"#; '/' /* a /* b */ c */ } // end\nlet u = \"http://x\";", "\nfn a<'a>(x: &'a str) -> char { let s = r#\"// \" no\"#; '/'   }\nlet u = \"http://x\";"],
    ['a.go', '//go:embed x\n// gone\ns := `// stays`\nr := \'"\' // gone', '//go:embed x\n\ns := `// stays`\nr := \'"\''],
    ['a.py', '# gone\nx = "# stays" # gone\ny = """\n# stays\n"""', '\nx = "# stays"\ny = """\n# stays\n"""'],
    ['a.java', 'String s = "// no"; // gone\nchar c = \'"\'; /* a\nb */ int d;', 'String s = "// no";\nchar c = \'"\';\n int d;'],
    ['a.cs', 'var p = @"C:\\"; // gone\nvar q = "x"; // gone', 'var p = @"C:\\";\nvar q = "x";'],
    ['a.php', "<?php\n# gone\n#[Route('/a')]\n$a = 'http://x'; // gone", "<?php\n\n#[Route('/a')]\n$a = 'http://x';"],
    ['a.rb', '# gone\na = "#{b}" # stays, the script is not sure\n', '\na = "#{b}" # stays, the script is not sure\n'],
  ]) assert.equal(withoutComments(file, before), after, file);
  same('a.kt', 'val a = "${f("x // y")}" // stays, there is code inside the text');
  for (const [file, text] of [['a.rb', 's = <<~SQL\n  # not a comment\nSQL\n'], ['a.php', 'words <?php // a ?> words // no'], ['a.vue', '<template>// words</template>'], ['a.java', 'String s = "not closed\n// x']]) assert.equal(withoutComments(file, text), null, file);
});

test('the copy: outside the project, same lines, only changed files again, and a quote from it is still proof', () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zi-part12-')));
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
  put('src/a.go', 'package a\n// why\nfunc A(x int /* cents */, y int) { // go\n\tpay(x)\n}\n');
  put('src/b.go', 'package a\n');
  put('.env', 'KEY=1\n');
  put('notes.md', '# notes\n');
  const print = () => execFileSync('sh', ['-c', 'find . -type f | sort | xargs cat | cksum'], { cwd: d, encoding: 'utf8' });
  const before = print();
  const c = makeCopy(d);
  assert.equal(c.files, 2);
  assert.ok(!c.folder.startsWith(d) && c.left < c.chars);
  assert.equal(print(), before, 'the project is only read');
  const copy = fs.readFileSync(path.join(c.folder, 'src/a.go'), 'utf8');
  assert.equal(copy.split('\n').length, 6);
  const guard = { withheld: new Set(), notRead: new Map() };
  const say = (line, quote) => checkCode(d, { label: 'x', evidence: { file: 'src/a.go', line, quote } }, new Map(), guard);
  assert.equal(say(3, copy.split('\n')[2]), null);
  assert.match(say(3, 'func A(z int'), /does not contain/);
  const old = fs.statSync(path.join(c.folder, 'src/a.go')).mtimeMs;
  put('src/c.go', 'package a // new\n');
  fs.rmSync(path.join(d, 'src/b.go'));
  makeCopy(d);
  assert.equal(fs.statSync(path.join(c.folder, 'src/a.go')).mtimeMs, old);
  assert.deepEqual(fs.readdirSync(path.join(c.folder, 'src')).sort(), ['a.go', 'c.go']);
});
