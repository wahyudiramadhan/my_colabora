// Run: node --test backend/wopi/pdf.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const STORAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'yo-pdf-'));
process.env.STORAGE_DIR = STORAGE;
process.env.WOPI_SECRET = 'test-secret';
const test = require('node:test');
const assert = require('node:assert');
const { toId, fromId, seal, server, setDb } = require('./server');
const { openDb } = require('./db');

const ana = { sub: 'u1', username: 'ana', name: 'Ana', roles: ['editor'] };
const budi = { sub: 'u2', username: 'budi', name: 'Budi', roles: ['viewer'] };
const dewi = { sub: 'u3', username: 'dewi', name: 'Dewi', roles: ['editor'] };
let db;
let base;

test.before(async () => {
  db = openDb(':memory:');
  setDb(db);
  await new Promise(ok => server.listen(0, ok));
  base = `http://localhost:${server.address().port}`;
});

test.after(() => {
  server.close();
  fs.rmSync(STORAGE, { recursive: true, force: true });
});

const asUser = (user, p, opts = {}) => fetch(base + p, {
  ...opts, redirect: 'manual',
  headers: { ...opts.headers, cookie: `yo_session=${seal({ ...user, exp: Date.now() + 60000 })}` },
});

test('pdf file ids are accepted', () => {
  assert.equal(fromId(toId('Contract.pdf')), 'Contract.pdf');
});

test('creating a new PDF writes a valid blank PDF and opens the built-in editor', async () => {
  const r = await asUser(ana, '/new', {
    method: 'POST',
    body: 'ext=pdf&name=Contract',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
  assert.equal(r.status, 303);
  const id = toId('Contract.pdf');
  assert.equal(r.headers.get('location'), `/open/${id}`);

  const fileBytes = fs.readFileSync(path.join(STORAGE, 'Contract.pdf'));
  assert.equal(fileBytes.subarray(0, 5).toString('ascii'), '%PDF-');

  const openRes = await asUser(ana, `/open/${id}`);
  assert.equal(openRes.status, 200);
  const html = await openRes.text();
  assert.match(html, /pdf-editor\.js/);
  assert.match(html, /"canEdit":true/);
});

test('PDF file endpoint enforces access control and serves application/pdf', async () => {
  const id = toId('Contract.pdf');
  assert.equal((await asUser(dewi, `/pdf/${id}/file`)).status, 404);

  const ok = await asUser(ana, `/pdf/${id}/file`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'application/pdf');
  const buf = Buffer.from(await ok.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');

  db.setShare('Contract.pdf', 'budi', 'view');
  assert.equal((await asUser(budi, `/pdf/${id}/file`)).status, 200);
  const budiOpen = await (await asUser(budi, `/open/${id}`)).text();
  assert.match(budiOpen, /"canEdit":false/);
});

test('PDF save validates payload, enforces permissions, and keeps version history', async () => {
  const id = toId('Contract.pdf');
  const original = fs.readFileSync(path.join(STORAGE, 'Contract.pdf'));
  const updated = Buffer.concat([original, Buffer.from('\n% edited\n')]);

  // View-only user cannot save
  const ro = await asUser(budi, `/pdf/${id}/save`, { method: 'POST', body: updated });
  assert.equal(ro.status, 403);

  // Invalid non-PDF payload is rejected
  const bad = await asUser(ana, `/pdf/${id}/save`, { method: 'POST', body: 'not a pdf' });
  assert.equal(bad.status, 400);

  // Valid save succeeds and stores previous version
  const saved = await asUser(ana, `/pdf/${id}/save`, { method: 'POST', body: updated });
  assert.equal(saved.status, 200);
  const json = await saved.json();
  assert.equal(json.ok, true);
  assert.equal(json.size, updated.length);

  const vdir = path.join(STORAGE, '.versions', 'Contract.pdf');
  const versions = fs.readdirSync(vdir);
  assert.equal(versions.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(vdir, versions[0])), original);

  // Versions page omits Compare for PDFs and allows Restore
  const vHtml = await (await asUser(ana, `/versions/${id}`)).text();
  assert.doesNotMatch(vHtml, /\/compare\?/);
  const restored = await asUser(ana, `/versions/${id}`, {
    method: 'POST',
    body: `restore=${encodeURIComponent(versions[0])}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
  assert.equal(restored.status, 303);
  assert.deepEqual(fs.readFileSync(path.join(STORAGE, 'Contract.pdf')), original);
});

test('uploading a PDF and serving vendor static assets work safely', async () => {
  const up = await asUser(ana, '/upload?name=invoice.pdf', {
    method: 'POST',
    body: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  assert.equal(up.status, 201);
  const body = await up.json();
  assert.equal(body.name, 'invoice.pdf');

  assert.equal((await fetch(`${base}/static/pdf-editor.js`)).status, 200);
  assert.equal((await fetch(`${base}/static/pdf-editor.css`)).status, 200);
  assert.equal((await fetch(`${base}/static/vendor/pdf-lib.min.js`)).status, 200);
  assert.equal((await fetch(`${base}/static/vendor/pdf.min.mjs`)).status, 200);
  assert.equal((await asUser(ana, '/static/vendor/..%2F..%2Fbackend/wopi/server.js')).status, 404);
  assert.equal((await asUser(ana, '/static/vendor/nonexistent.js')).status, 404);
});
