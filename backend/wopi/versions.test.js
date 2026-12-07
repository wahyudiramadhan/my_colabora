// Run: node --test backend/wopi/versions.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const STORAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'yo-versions-'));
process.env.STORAGE_DIR = STORAGE;
process.env.WOPI_SECRET = 'test-secret';
const test = require('node:test');
const assert = require('node:assert');
const { toId, seal, makeToken, server, setDb } = require('./server');
const { openDb } = require('./db');

const ana = { sub: 'u1', username: 'ana', name: 'Ana', roles: ['editor'] };
const dewi = { sub: 'u3', username: 'dewi', name: 'Dewi', roles: ['editor'] };
const NAME = 'plan.docx';
const ID = toId(NAME);
const VDIR = path.join(STORAGE, '.versions', NAME);
const versions = () => fs.readdirSync(VDIR).sort();
let base;

test.before(async () => {
  const db = openDb(':memory:');
  db.addFile(NAME, 'ana');
  db.setShare(NAME, 'dewi', 'edit');
  setDb(db);
  await new Promise(ok => server.listen(0, ok));
  base = `http://localhost:${server.address().port}`;
});
test.after(() => {
  server.close();
  fs.rmSync(STORAGE, { recursive: true, force: true });
});

const putFile = (user, body) => fetch(`${base}/wopi/files/${ID}/contents?access_token=${makeToken(ID, user).token}`, { method: 'POST', body });
const asUser = (user, p, opts = {}) => fetch(base + p, {
  ...opts, redirect: 'manual',
  headers: { ...opts.headers, cookie: `yo_session=${seal({ ...user, exp: Date.now() + 60000 })}` },
});
const restore = (user, v) => asUser(user, `/versions/${ID}`, {
  method: 'POST', body: `restore=${encodeURIComponent(v)}`, headers: { 'content-type': 'application/x-www-form-urlencoded' },
});
const content = () => fs.readFileSync(path.join(STORAGE, NAME), 'utf8');

test('PutFile keeps the previous content as a version, skipping an empty new file', async () => {
  fs.writeFileSync(path.join(STORAGE, NAME), '');
  assert.equal((await putFile(ana, 'one')).status, 200);
  assert.equal(fs.existsSync(VDIR), false);
  assert.equal((await putFile(dewi, 'two')).status, 200);
  assert.equal(content(), 'two');
  const [v] = versions();
  assert.match(v, /^\d{13}-dewi$/);
  assert.equal(fs.readFileSync(path.join(VDIR, v), 'utf8'), 'one');
});

test('only the owner or admin can list and restore versions', async () => {
  assert.equal((await asUser(dewi, `/versions/${ID}`)).status, 404);
  assert.equal((await restore(dewi, versions()[0])).status, 404);
  const page = await (await asUser(ana, `/versions/${ID}`)).text();
  assert.match(page, /saved over by dewi/i);
});

test('restoring keeps the current content as a new version', async () => {
  const [v] = versions();
  assert.equal((await restore(ana, v)).status, 303);
  assert.equal(content(), 'one');
  const all = versions();
  assert.equal(all.length, 2);
  assert.equal(fs.readFileSync(path.join(VDIR, all[1]), 'utf8'), 'two');
  assert.equal((await restore(ana, '../../plan.docx')).status, 400);
});

test('versions are capped per file', async () => {
  const now = Date.now();
  for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(VDIR, `${now - 100000 + i}-old`), 'x');
  await putFile(ana, 'three');
  const all = versions();
  assert.equal(all.length, 50);
  assert.ok(!all.includes(`${now - 100000}-old`), 'the oldest version is dropped');
});

test('compare refuses non-owners and unknown versions', async () => {
  const v = encodeURIComponent(versions()[0]);
  assert.equal((await asUser(dewi, `/versions/${ID}/compare?v=${v}`)).status, 404);
  assert.equal((await asUser(ana, `/versions/${ID}/compare?v=../../etc/passwd`)).status, 404);
  assert.equal((await asUser(ana, `/versions/${ID}/compare`)).status, 404);
});

test('deleting a file moves its versions to the trash with it', async () => {
  assert.equal((await asUser(ana, `/delete/${ID}`, { method: 'POST' })).status, 303);
  assert.equal(fs.existsSync(VDIR), false);
  const trash = fs.readdirSync(path.join(STORAGE, '.trash'));
  assert.deepEqual(trash.map(n => n.replace(/^\d+-/, '')).sort(), ['ana-plan.docx', 'ana-plan.docx.versions']);
});

