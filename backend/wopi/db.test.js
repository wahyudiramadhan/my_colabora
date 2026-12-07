// Run: node --test backend/wopi/db.test.js
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('./db');

const ana = { username: 'ana', roles: ['editor'] };
const budi = { username: 'budi', roles: ['viewer'] };
const dewi = { username: 'dewi', roles: ['editor'] };
const boss = { username: 'boss', roles: ['admin'] };

test('owner edits, strangers see nothing, admin sees all', () => {
  const db = openDb(':memory:');
  db.addFile('plan.docx', 'ana');
  assert.equal(db.access('plan.docx', ana), 'edit');
  assert.equal(db.access('plan.docx', dewi), null);
  assert.equal(db.access('plan.docx', boss), 'edit');
  assert.equal(db.canManage('plan.docx', ana), true);
  assert.equal(db.canManage('plan.docx', dewi), false);
});

test('shares grant view or edit and can be revoked', () => {
  const db = openDb(':memory:');
  db.addFile('plan.docx', 'ana');
  db.setShare('plan.docx', 'dewi', 'view');
  assert.equal(db.access('plan.docx', dewi), 'view');
  db.setShare('plan.docx', 'dewi', 'edit');
  assert.equal(db.access('plan.docx', dewi), 'edit');
  db.removeShare('plan.docx', 'dewi');
  assert.equal(db.access('plan.docx', dewi), null);
  assert.throws(() => db.setShare('plan.docx', 'dewi', 'own'));
});

test('an edit share never lifts a viewer above read-only', () => {
  const db = openDb(':memory:');
  db.addFile('plan.docx', 'ana');
  db.setShare('plan.docx', 'budi', 'edit');
  assert.equal(db.access('plan.docx', budi), 'view');
});

test('files without an owner record are admin-only', () => {
  const db = openDb(':memory:');
  assert.equal(db.access('old.docx', ana), null);
  assert.equal(db.access('old.docx', boss), 'edit');
});

test('re-creating a file name resets owner and shares', () => {
  const db = openDb(':memory:');
  db.addFile('plan.docx', 'ana');
  db.setShare('plan.docx', 'budi', 'view');
  db.addFile('plan.docx', 'dewi');
  assert.equal(db.owner('plan.docx'), 'dewi');
  assert.deepEqual(db.shares('plan.docx'), []);
});

test('removing a file drops its shares and access', () => {
  const db = openDb(':memory:');
  db.addFile('plan.docx', 'ana');
  db.setShare('plan.docx', 'dewi', 'edit');
  db.removeFile('plan.docx');
  assert.equal(db.access('plan.docx', ana), null);
  assert.deepEqual(db.shares('plan.docx'), []);
});
