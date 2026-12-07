// File ownership and sharing, in Node's built-in SQLite.
// shortcut: SQLite file next to the documents; move to PostgreSQL (PRD 5.2) when running more than one WOPI host.
const { DatabaseSync } = require('node:sqlite');

const PERMS = ['view', 'edit'];

// user: { username, roles }. writeRoles: roles allowed to edit at all; a share can never exceed the user's role.
function openDb(file, { writeRoles = ['editor', 'admin'] } = {}) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS files (
      name TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shares (
      name TEXT NOT NULL REFERENCES files(name) ON DELETE CASCADE,
      username TEXT NOT NULL,
      perm TEXT NOT NULL CHECK (perm IN ('view', 'edit')),
      PRIMARY KEY (name, username)
    );`);
  const q = {
    file: db.prepare('SELECT name, owner FROM files WHERE name = ?'),
    dropFile: db.prepare('DELETE FROM files WHERE name = ?'),
    addFile: db.prepare('INSERT INTO files (name, owner, created_at) VALUES (?, ?, ?)'),
    share: db.prepare('SELECT perm FROM shares WHERE name = ? AND username = ?'),
    shares: db.prepare('SELECT username, perm FROM shares WHERE name = ? ORDER BY username'),
    setShare: db.prepare(`INSERT INTO shares (name, username, perm) VALUES (?, ?, ?)
      ON CONFLICT (name, username) DO UPDATE SET perm = excluded.perm`),
    removeShare: db.prepare('DELETE FROM shares WHERE name = ? AND username = ?'),
  };
  const isAdmin = user => user.roles.includes('admin');

  // 'edit' | 'view' | null. Files with no owner record (created before sharing existed) are admin-only.
  function access(name, user) {
    const f = q.file.get(name);
    let level = null;
    if (isAdmin(user) || (f && f.owner === user.username)) level = 'edit';
    else if (f) level = q.share.get(name, user.username)?.perm || null;
    if (level === 'edit' && !user.roles.some(r => writeRoles.includes(r))) level = 'view';
    return level;
  }

  return {
    access,
    owner: name => q.file.get(name)?.owner || null,
    // Owner or admin: may share, delete.
    canManage: (name, user) => isAdmin(user) || q.file.get(name)?.owner === user.username,
    // A leftover row (file deleted from disk) is replaced, and its shares go with it.
    addFile(name, owner) {
      db.exec('BEGIN');
      try {
        q.dropFile.run(name);
        q.addFile.run(name, owner, new Date().toISOString());
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    removeFile: name => q.dropFile.run(name), // shares go too (ON DELETE CASCADE)
    shares: name => q.shares.all(name),
    setShare(name, username, perm) {
      if (!PERMS.includes(perm)) throw new Error('bad permission');
      q.setShare.run(name, username, perm);
    },
    removeShare: (name, username) => q.removeShare.run(name, username),
  };
}

module.exports = { openDb };
