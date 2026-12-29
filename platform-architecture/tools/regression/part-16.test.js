// Passwords never reach the AI through the reading, and database files do not push request handling code down.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.ZI_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zi16-home-'));
const S = '../../zi-platform/scripts';
const { hideSecrets, MARK } = await import(`${S}/hide.js`);
const { buildMap } = await import(`${S}/inspect_project.js`);
const { takeInventory } = await import(`${S}/inventory.js`);
const { readingList } = await import(`${S}/reading_list.js`);
const { makeCopy, copyFolder, hiddenFiles } = await import(`${S}/code_copy.js`);
const P = await import(`${S}/problems.js`);
const { folderOf, makeFolder } = await import(`${S}/store.js`);

function make(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zi16-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
const listOf = (dir) => { const map = buildMap(dir); return readingList(dir, map, takeInventory(dir, map), { chars: Infinity, eachAtMost: Infinity }); };
const P1 = 'Tr0ub4dor';

test('a password is hidden in every usual way of writing it, and the line stays', () => {
  const settings = [
    ['docker-compose.yml', `      POSTGRES_PASSWORD: ${P1}`], ['docker-compose.yml', `      - DB_PASSWORD=${P1}`],
    ['docker-compose.yml', `      DATABASE_URL: postgres://admin:${P1}@db:5432/app`], ['Dockerfile', `ENV API_KEY ${P1}`],
    ['Dockerfile', `ENV A=1 MYSQL_PWD="${P1}"`], ['main.tf', `  password = "${P1}"`], ['setup.sql', `CREATE USER app WITH PASSWORD '${P1}';`],
    ['setup.sql', `INSERT INTO u VALUES ('a', crypt('${P1}', gen_salt('bf')));`], ['.github/workflows/a.yml', `      NPM_TOKEN: ${P1}`],
  ];
  for (const [file, line] of settings) {
    const out = hideSecrets(file, `a\n${line}\nb`, { settings: true });
    assert.ok(!out.includes(P1), `${file}: ${line} -> ${out}`);
    assert.ok(out.includes(MARK));
    assert.equal(out.split('\n').length, 3);
  }
  for (const line of [`const DB_PASSWORD = "${P1}";`, `  apiKey: '${P1}',`, `const url = "mongodb://root:${P1}@host/db";`, `const k = process.env.API_KEY || "${P1}";`, `const adminPassword = "My${P1}Password1";`]) {
    assert.ok(!hideSecrets('a.js', line, { settings: false }).includes(P1), line);
  }
});

test('what is not a password stays as it is', () => {
  const settings = 'PASSWORD_FILE: /run/secrets/db\nPOSTGRES_PASSWORD: ${DB_PASSWORD}\nTOKEN: ${{ secrets.NPM }}\n  id-token: write\n  secrets: inherit\nTOKEN_EXPIRY: 3600\nurl: postgres://u:${PASS}@db/x\npassword = var.db_password\n';
  assert.equal(hideSecrets('docker-compose.yml', settings, { settings: true }), settings);
  const sql = 'UPDATE i SET "token" = i."token";\nSET "token" = replace(gen_random_uuid()::text, \'-\', \'\');\nUPDATE u SET password = old_password;\n';
  assert.equal(hideSecrets('1.sql', sql, { settings: true }), sql);
  assert.equal(hideSecrets('main.tf', 'password = aws_secret.db.value\n', { settings: true }), 'password = aws_secret.db.value\n');
  assert.equal(hideSecrets('1.sql', "SET api_key = 'Tr0ub4dor';", { settings: true }), `SET api_key = '${MARK}';`);
  const code = "const token = 'USDC-mint';\ninput.type = 'password';\nconst secretKey = 'auth:secretKey';\nconst passwordLabel = 'Password';\nconst t = masked ? 'password' : 'text';\nDB_PASSWORD: 'string',\nAPI_KEY_PREFIX = 'umami_';\n'sendPasswordResetEmail': 'admin:users',\nai_api_key: '**********',\n";
  assert.equal(hideSecrets('a.js', code, { settings: false }), code);
});

test('a line the secret scanner flagged loses its long texts', () => {
  const out = hideSecrets('a.js', 'ok();\nsend("abcdef1234567890");', { settings: false, lines: new Set([2]) });
  assert.equal(out, `ok();\nsend("${MARK}");`);
});

test('the AI gets a copy with hidden values, a password over several lines is not sent at all', () => {
  const dir = make({ 'docker-compose.yml': `services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: ${P1}\n`, 'main.tf': 'resource "x" "y" {}\n', 'compose.prod.yml': `private_key: |\n  ${P1}\n` });
  makeCopy(dir);
  assert.match(fs.readFileSync(path.join(copyFolder(dir), 'docker-compose.yml'), 'utf8'), new RegExp(`POSTGRES_PASSWORD: ${MARK}`));
  assert.ok(!fs.existsSync(path.join(copyFolder(dir), 'compose.prod.yml')));
  assert.deepEqual(hiddenFiles(dir), ['docker-compose.yml']);
  const l = listOf(dir);
  assert.ok(!l.order.some((f) => f.file === 'compose.prod.yml'));
  assert.match(l.could_not_read.find((c) => c.file === 'compose.prod.yml').why, /cannot be hidden/);
});

test('a problem about a hidden password is kept, quoted from the copy', () => {
  const dir = make({ 'docker-compose.yml': `services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: ${P1}\n` });
  makeFolder(dir);
  makeCopy(dir);
  const work = path.join(folderOf(dir), 'work');
  P.prepareFiles(dir, [{ file: 'docker-compose.yml', chars: 90, why: [] }]);
  fs.writeFileSync(path.join(work, 'found-1.json'), JSON.stringify({ read: ['docker-compose.yml'], problems: [{ title: 'password written in the file', file: 'docker-compose.yml', line: 4, quote: `POSTGRES_PASSWORD: ${MARK}`, what_happens: 'x', cause: 'y', harm: 'high' }] }));
  const r = P.toCheck(dir);
  assert.deepEqual([r.problems, r.dropped], [1, []]);
});

test('a database file does not come before code that receives requests', () => {
  const sql = Array.from({ length: 12 }, (_, i) => `CREATE TABLE t${i} (id int);\nGRANT SELECT ON t${i} TO app;\n`).join('');
  const l = listOf(make({ 'db/migrations/1.sql': sql, 'src/pay.js': 'app.post("/pay", async (req, res) => { res.end(); });\n', 'src/health.js': `app.get("/health", (req, res) => res.end());\n${'// long\n'.repeat(3000)}` }));
  assert.equal(l.order.at(-1).file, 'db/migrations/1.sql');
});
