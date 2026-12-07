// Minimal WOPI host for Pandora Office: Keycloak sign-in, dashboard, CheckFileInfo/GetFile/PutFile.
// Node stdlib only. Pandora Office is the WOPI client.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createOidc } = require('./oidc');
const { openDb } = require('./db');
const { odfLines, diffLines } = require('./compare');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

const PORT = Number(process.env.PORT || 3000);
const STORAGE = path.resolve(process.env.STORAGE_DIR || path.join(__dirname, '../../storage'));
const COLLABORA_URL = process.env.COLLABORA_URL || 'http://localhost:9980'; // reachable from this server
const WOPI_BASE = process.env.WOPI_BASE || `http://localhost:${PORT}`; // reachable from Collabora
const PUBLIC_URL = process.env.PUBLIC_URL || `http://localhost:${PORT}`; // what users' browsers open
const SECRET = process.env.WOPI_SECRET;
if (!SECRET) throw new Error('WOPI_SECRET is required');
const TOKEN_TTL_MS = 10 * 60 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const TRASH = path.join(STORAGE, '.trash'); // deleted files land here, for restore by an administrator
const VERSIONS = path.join(STORAGE, '.versions'); // .versions/<file name>/<ms timestamp>-<username>: earlier contents
// shortcut: keeps the newest 50 versions per file, counted not sized; switch to an age/size policy if storage grows.
const MAX_VERSIONS = 50;
const VERSION_RE = /^\d{13}-[\w.@-]{1,60}$/;
const COOKIE_FLAGS = `HttpOnly; SameSite=Lax; Path=/${PUBLIC_URL.startsWith('https:') ? '; Secure' : ''}`;
const WRITE_ROLES = ['editor', 'admin'];
const ACCESS_ROLES = ['editor', 'admin', 'viewer'];
const THEME = fs.readFileSync(path.join(__dirname, '../../custom/theme/css-variables.txt'), 'utf8')
  .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).join(';');
const BRAND = JSON.parse(fs.readFileSync(path.join(__dirname, '../../custom/branding/brand.json'), 'utf8'));

const NEW_TYPES = { docx: 'Document', xlsx: 'Workbook', pptx: 'Presentation', pdf: 'PDF' };
const UPLOAD_ACCEPT = '.docx,.doc,.odt,.rtf,.xlsx,.xls,.ods,.csv,.pptx,.ppt,.odp,.pdf';
const NAME_RE = /^[\w][\w .()-]{0,120}\.(docx|doc|odt|rtf|xlsx|xls|ods|csv|pptx|ppt|odp|pdf)$/i;

function blankPdf() {
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += o;
  }
  const xrefPos = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

// --- file ids: base64url of a validated basename, so ids can never escape STORAGE
const toId = name => Buffer.from(name).toString('base64url');
function fromId(id) {
  const name = Buffer.from(id, 'base64url').toString();
  if (!NAME_RE.test(name) || path.basename(name) !== name) return null;
  return name;
}

// --- sealed values (WOPI tokens, session and login cookies): base64url(JSON).HMAC, with an exp field
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function seal(obj) {
  const body = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${body}.${sign(body)}`;
}
function unseal(str) {
  const [body, mac] = String(str || '').split('.');
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  const v = JSON.parse(Buffer.from(body, 'base64url').toString());
  return v.exp > Date.now() ? v : null;
}
const canWrite = roles => roles.some(r => WRITE_ROLES.includes(r));
// The token says who the user is; what they may do is looked up on every WOPI call, so revoking a share is immediate.
function makeToken(id, session) {
  const exp = Date.now() + TOKEN_TTL_MS;
  const { sub, username, name, roles } = session;
  return { token: seal({ id, sub, username, name, roles, exp }), exp };
}
function readToken(token, id) {
  const t = unseal(token);
  return t && t.id === id ? t : null;
}

let db; // opened at startup, see bottom of file

// --- sessions
const oidc = process.env.OIDC_ISSUER && createOidc({
  issuer: process.env.OIDC_ISSUER,
  internalUrl: process.env.OIDC_INTERNAL_URL,
  clientId: process.env.OIDC_CLIENT_ID,
  clientSecret: process.env.OIDC_CLIENT_SECRET,
  redirectUri: `${PUBLIC_URL}/auth/callback`,
});
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';')
  .map(c => c.trim().split('=')).filter(([k, v]) => k && v));
const sessionOf = req => {
  const s = unseal(cookies(req).yo_session);
  return s && s.username ? s : null; // sessions from before usernames were stored must sign in again
};
const redirect = (res, location, setCookies = []) => {
  res.writeHead(303, { Location: location, 'Set-Cookie': setCookies });
  res.end();
};

// --- Collabora discovery: ext -> editor URL
let discovery = null;
async function editorUrl(ext) {
  if (!discovery) {
    const xml = await (await fetch(`${COLLABORA_URL}/hosting/discovery`)).text();
    const found = {};
    for (const [tag] of xml.matchAll(/<action\b[^>]*>/g)) {
      const a = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
      if (a.name === 'edit' && a.ext && a.urlsrc) found[a.ext] = a.urlsrc.replace(/&amp;/g, '&');
    }
    discovery = found;
  }
  return discovery[ext];
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const send = (res, code, body, type = 'text/html; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type });
  res.end(body);
};
// A free file name in STORAGE, or null if the result isn't an allowed name/type.
function freeName(base, ext) {
  base = String(base).replace(/[^\w .()-]/g, '').replace(/^[^A-Za-z0-9_]+/, '').trim().slice(0, 100) || 'Untitled';
  let name = `${base}.${ext}`;
  for (let i = 2; fs.existsSync(path.join(STORAGE, name)); i++) name = `${base} (${i}).${ext}`;
  return NAME_RE.test(name) ? name : null;
}
const readBody = (req, maxBytes = Infinity) => new Promise((ok, fail) => {
  const chunks = [];
  let size = 0;
  req.on('data', c => {
    size += c.length;
    if (size > maxBytes) { req.destroy(); fail(Object.assign(new Error('too large'), { tooLarge: true })); return; }
    chunks.push(c);
  }).on('end', () => ok(Buffer.concat(chunks))).on('error', fail);
});

// --- versions
const versionsOf = name => {
  try {
    return fs.readdirSync(path.join(VERSIONS, name)).filter(v => VERSION_RE.test(v)).sort().reverse(); // newest first
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
};
// Copies the file's current content into its version folder, then drops the oldest beyond MAX_VERSIONS.
function saveVersion(name, username) {
  const file = path.join(STORAGE, name);
  if (!fs.statSync(file).size) return; // a new 0-byte document has nothing worth keeping
  const dir = path.join(VERSIONS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(file, path.join(dir, `${Date.now()}-${username}`));
  for (const old of versionsOf(name).slice(MAX_VERSIONS)) fs.rmSync(path.join(dir, old));
}
// Write to a temp file then rename, so a failed write never truncates the document.
function replaceFile(name, data, username) {
  const file = path.join(STORAGE, name);
  saveVersion(name, username);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="icon" href="/static/logo.svg"><link rel="stylesheet" href="/static/portal.css"></head><body>${body}
<script>for (const t of document.querySelectorAll('time[datetime]')) t.textContent = new Date(t.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });</script></body></html>`;
}

// Lucide paths (ISC, see custom/icons/LICENSE-lucide).
const SVG = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const FILE = '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>';
const KIND = {
  doc: FILE + '<path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  sheet: FILE + '<path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
  slides: FILE + '<path d="M8 18v-1"/><path d="M12 18v-6"/><path d="M16 18v-3"/>',
  pdf: FILE + '<path d="M8 13h8"/><path d="M8 17h5"/><path d="M8 9h3"/>',
};
const ICON = {
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
};
const kindOf = name => ({
  xlsx: 'sheet', xls: 'sheet', ods: 'sheet', csv: 'sheet',
  pptx: 'slides', ppt: 'slides', odp: 'slides',
  pdf: 'pdf',
})[path.extname(name).slice(1).toLowerCase()] || 'doc';
const fileIcon = name => `<span class="ficon k-${kindOf(name)}">${SVG(KIND[kindOf(name)])}</span>`;
const kb = bytes => `${(bytes / 1024).toFixed(1)} KB`;
const when = ms => { const iso = new Date(ms).toISOString(); return `<time datetime="${iso}">${iso.replace('T', ' ').slice(0, 16)} UTC</time>`; };
const initials = name => esc(String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase());
const accessPill = level => level === 'edit' ? '<span class="pill pill-edit">Can edit</span>' : '<span class="pill">View only</span>';

function topbar(session) {
  return `<header class="topbar"><a class="brand" href="/"><img src="/static/logo.svg" alt="" width="24" height="24"><span>${esc(BRAND.productName)}</span></a>
<div class="me"><span class="avatar" aria-hidden="true">${initials(session.name)}</span><span class="me-name">${esc(session.name)}</span>
<a class="btn btn-quiet" href="/logout">Sign out</a></div></header>`;
}
const back = `<a class="back" href="/">${SVG(ICON.back)}Documents</a>`;

function dashboard(session) {
  const files = fs.readdirSync(STORAGE).filter(n => NAME_RE.test(n)).sort((a, b) => a.localeCompare(b))
    .map(n => ({ n, level: db.access(n, session), owner: db.owner(n) })).filter(f => f.level);
  const rows = files.map(({ n, level, owner }) => {
    const st = fs.statSync(path.join(STORAGE, n));
    const who = owner === session.username ? 'You' : esc(owner || 'Unowned');
    const manage = db.canManage(n, session) ? `<a class="btn btn-quiet" href="/share/${toId(n)}">Share</a><a class="btn btn-quiet" href="/versions/${toId(n)}">Versions</a>
<form method="post" action="/delete/${toId(n)}" data-name="${esc(n)}" class="del"><button class="btn btn-quiet danger">Delete</button></form>` : '';
    return `<tr><td class="c-name"><a class="file" href="/open/${toId(n)}">${fileIcon(n)}<span>${esc(n)}</span></a></td>
<td class="c-owner">${who}</td><td class="c-access">${accessPill(level)}</td><td class="c-mod">${when(st.mtimeMs)}</td>
<td class="c-size num">${kb(st.size)}</td><td class="c-act"><div class="acts">${manage}</div></td></tr>`;
  }).join('');
  const newBtns = Object.entries(NEW_TYPES).map(([ext, label]) =>
    `<button name="ext" value="${ext}" class="tile">${fileIcon(`x.${ext}`)}<span>New ${label.toLowerCase()}</span></button>`).join('');
  const create = canWrite(session.roles) ? `<section class="start" aria-labelledby="start-h"><h2 id="start-h">Create</h2>
<form method="post" action="/new" class="start-form">
<label class="field"><span>File name <small>optional</small></span><input name="name" placeholder="Untitled" maxlength="100" autocomplete="off"></label>
<div class="tiles">${newBtns}
<label class="tile tile-upload"><span class="ficon k-upload">${SVG(ICON.upload)}</span><span>Upload file</span><input type="file" id="upload" class="visually-hidden" accept="${UPLOAD_ACCEPT}"></label></div></form>
<p id="upload-status" class="status" role="status"></p></section>`
    : '<p class="notice">You have view-only access. Documents shared with you appear below.</p>';
  const table = rows ? `<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Name</th><th scope="col" class="c-owner">Owner</th>
<th scope="col" class="c-access">Access</th><th scope="col" class="c-mod">Modified</th><th scope="col" class="c-size num">Size</th>
<th scope="col" class="c-act"><span class="visually-hidden">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<div class="empty"><p class="empty-title">No documents yet</p><p>${canWrite(session.roles)
      ? 'Create a document, workbook or presentation above, or upload a file you already have.'
      : 'When someone shares a document with you, it shows up here.'}</p></div>`;
  return page(BRAND.productName, `${topbar(session)}
<main class="wrap"><h1 class="visually-hidden">${esc(BRAND.productName)}</h1>${create}
<section aria-labelledby="docs-h"><div class="section-head"><h2 id="docs-h">Documents</h2>${files.length ? `<span class="count">${files.length} ${files.length === 1 ? 'file' : 'files'}</span>` : ''}</div>
${table}</section></main>
<script>
for (const f of document.querySelectorAll('form.del')) {
  f.onsubmit = () => confirm('Delete "' + f.dataset.name + '"? It moves to the trash; an administrator can restore it.');
}
const up = document.getElementById('upload'), status = document.getElementById('upload-status');
if (up) up.onchange = async () => {
  const file = up.files[0];
  if (!file) return;
  status.textContent = 'Uploading ' + file.name + '…';
  const r = await fetch('/upload?name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
  if (r.ok) location.reload(); else status.textContent = await r.text();
  up.value = '';
};
</script>`);
}

function pdfEditor(id, name, level, session) {
  const cfg = JSON.stringify({
    id,
    name,
    canEdit: level === 'edit',
    canManage: db.canManage(name, session),
    productName: BRAND.productName,
  }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)} - ${esc(BRAND.productName)}</title>
<link rel="icon" href="/static/logo.svg"><link rel="stylesheet" href="/static/portal.css"><link rel="stylesheet" href="/static/pdf-editor.css"></head>
<body class="pdf-body">
<div id="pdf-app" class="pdf-app"></div>
<script id="pdf-config" type="application/json">${cfg}</script>
<script src="/static/vendor/pdf-lib.min.js"></script>
<script type="module" src="/static/pdf-editor.js"></script>
</body></html>`;
}

async function editor(id, session) {
  const name = fromId(id);
  if (!name || !fs.existsSync(path.join(STORAGE, name))) return null;
  const level = db.access(name, session);
  if (!level) return null;
  const ext = path.extname(name).slice(1).toLowerCase();
  if (ext === 'pdf') return pdfEditor(id, name, level, session);
  const url = await editorUrl(ext);
  if (!url) return null;
  const { token, exp } = makeToken(id, session);
  // revisionhistory=1 shows File > "See revision history"; Collabora then posts UI_FileVersions to this page.
  const history = db.canManage(name, session) ? '&revisionhistory=1' : '';
  const action = `${url}${url.endsWith('?') ? '' : '&'}WOPISrc=${encodeURIComponent(`${WOPI_BASE}/wopi/files/${id}`)}&lang=en${history}`;
  // Form-POSTs the token into the iframe so it never appears in a URL.
  return page(`${name} - ${BRAND.productName}`, `
<form id="f" target="office" action="${esc(action)}" method="post">
<input type="hidden" name="access_token" value="${esc(token)}">
<input type="hidden" name="access_token_ttl" value="${exp}">
<input type="hidden" name="css_variables" value="${esc(THEME)}">
<input type="hidden" name="ui_defaults" value="${esc(BRAND.uiDefaults)}">
</form><iframe name="office" class="office" title="${esc(name)}" allow="clipboard-read *; clipboard-write *; fullscreen"></iframe>
<script>
document.getElementById('f').submit();
addEventListener('message', e => {
  if (e.origin !== ${JSON.stringify(new URL(url).origin)}) return;
  let msg;
  try { msg = JSON.parse(e.data).MessageId; } catch { return; }
  if (msg === 'UI_FileVersions') location.href = '/versions/${id}';
  if (msg === 'Pandora_Home') location.href = '/'; // header logo click, sent by custom/theme/branding.js
});
</script>`);
}

async function wopi(req, res, url) {
  const m = url.pathname.match(/^\/wopi\/files\/([\w-]+)(\/contents)?$/);
  const name = m && fromId(m[1]);
  const t = m && readToken(url.searchParams.get('access_token'), m[1]);
  const level = name && t && db.access(name, t);
  if (!level) return send(res, 401, 'unauthorized', 'text/plain');
  const file = path.join(STORAGE, name);
  if (!fs.existsSync(file)) return send(res, 404, 'not found', 'text/plain');

  if (!m[2] && req.method === 'GET') { // CheckFileInfo
    const st = fs.statSync(file);
    return send(res, 200, JSON.stringify({
      BaseFileName: name, Size: st.size, Version: String(st.mtimeMs),
      LastModifiedTime: st.mtime.toISOString(),
      OwnerId: db.owner(name) || 'admin', UserId: t.sub, UserFriendlyName: t.name,
      UserCanWrite: level === 'edit', UserCanNotWriteRelative: true,
      PostMessageOrigin: PUBLIC_URL,
    }), 'application/json');
  }
  if (m[2] && req.method === 'GET') { // GetFile
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  }
  if (m[2] && req.method === 'POST') { // PutFile
    if (level !== 'edit') return send(res, 401, 'read-only', 'text/plain');
    replaceFile(name, await readBody(req), t.username);
    return send(res, 200, JSON.stringify({ LastModifiedTime: new Date().toISOString() }), 'application/json');
  }
  return send(res, 501, 'not implemented', 'text/plain');
}

async function authRoutes(req, res, url) {
  if (url.pathname === '/login') {
    const { url: to, pending } = oidc.start();
    return redirect(res, to, [`yo_oidc=${seal({ ...pending, exp: Date.now() + 10 * 60 * 1000 })}; Max-Age=600; ${COOKIE_FLAGS}`]);
  }
  if (url.pathname === '/auth/callback') {
    const pending = unseal(cookies(req).yo_oidc);
    const clear = `yo_oidc=; Max-Age=0; ${COOKIE_FLAGS}`;
    if (!pending || url.searchParams.get('state') !== pending.state || !url.searchParams.get('code')) {
      return redirect(res, '/login', [clear]); // expired or forged callback: start over
    }
    const user = await oidc.finish(url.searchParams.get('code'), pending);
    if (!user.roles.some(r => ACCESS_ROLES.includes(r))) {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': [clear] });
      return res.end(page('No access', `<main class="gate"><img src="/static/logo.svg" alt="" width="40" height="40"><h1>No access</h1>
<p>Your account has no ${esc(BRAND.productName)} role yet. Ask an administrator to give you access, then sign in again.</p>
<a class="btn btn-primary" href="${esc(oidc.logoutUrl(`${PUBLIC_URL}/`))}">Sign out</a></main>`));
    }
    const session = seal({ ...user, exp: Date.now() + SESSION_TTL_MS });
    return redirect(res, '/', [clear, `yo_session=${session}; Max-Age=${SESSION_TTL_MS / 1000}; ${COOKIE_FLAGS}`]);
  }
  if (url.pathname === '/logout') {
    return redirect(res, oidc.logoutUrl(`${PUBLIC_URL}/`), [`yo_session=; Max-Age=0; ${COOKIE_FLAGS}`]);
  }
  return false;
}

// Raw file bytes in the body (sent by fetch), name in ?name=. Streams to a temp file so size is capped without buffering.
async function upload(req, res, url, session) {
  if (!canWrite(session.roles)) return send(res, 403, 'You have view-only access.', 'text/plain');
  const original = path.basename(url.searchParams.get('name') || '');
  const ext = path.extname(original).slice(1).toLowerCase();
  const base = path.basename(original, path.extname(original));
  if (!freeName(base, ext)) return send(res, 400, 'Unsupported file type. Upload Word, Excel, PowerPoint, PDF, OpenDocument, RTF or CSV files.', 'text/plain');
  if (Number(req.headers['content-length']) > MAX_UPLOAD_BYTES) return send(res, 413, 'File is larger than 100 MB.', 'text/plain');
  const tmp = path.join(STORAGE, `.upload-${crypto.randomUUID()}`);
  let size = 0;
  try {
    await pipeline(req, new Transform({
      transform(chunk, _, cb) {
        size += chunk.length;
        cb(size > MAX_UPLOAD_BYTES ? Object.assign(new Error('too large'), { tooLarge: true }) : null, chunk);
      },
    }), fs.createWriteStream(tmp));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (e.tooLarge) return send(res, 413, 'File is larger than 100 MB.', 'text/plain');
    throw e;
  }
  if (size === 0) {
    fs.rmSync(tmp, { force: true });
    return send(res, 400, 'The file is empty.', 'text/plain');
  }
  const final = freeName(base, ext); // re-check: another upload may have taken the name meanwhile
  fs.renameSync(tmp, path.join(STORAGE, final));
  db.addFile(final, session.username);
  return send(res, 201, JSON.stringify({ id: toId(final), name: final }), 'application/json');
}

const USERNAME_RE = /^[\w.@-]{1,60}$/;
async function sharePage(req, res, id, session) {
  const name = fromId(id);
  // Same answer for "missing" and "not yours", so file names don't leak.
  if (!name || !fs.existsSync(path.join(STORAGE, name)) || !db.canManage(name, session)) return send(res, 404, 'not found', 'text/plain');
  let error = '';
  if (req.method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString());
    const username = (form.get('username') || '').trim().toLowerCase();
    if (form.get('remove')) {
      db.removeShare(name, form.get('remove'));
      return redirect(res, `/share/${id}`);
    }
    if (!USERNAME_RE.test(username)) error = 'Enter a valid username.';
    else if (username === db.owner(name)) error = 'That user already owns this file.';
    else if (!['view', 'edit'].includes(form.get('perm'))) error = 'Pick view or edit.';
    else {
      // shortcut: the username isn't checked against Keycloak; a typo creates a share nobody uses. Check via the Keycloak admin API later.
      db.setShare(name, username, form.get('perm'));
      return redirect(res, `/share/${id}`);
    }
  }
  const owner = db.owner(name) || 'Unowned';
  const rows = db.shares(name).map(s => `<li><span class="avatar" aria-hidden="true">${initials(s.username)}</span><span class="who">${esc(s.username)}</span>
${accessPill(s.perm)}<form method="post"><button name="remove" value="${esc(s.username)}" class="btn btn-quiet danger" aria-label="Remove ${esc(s.username)}">Remove</button></form></li>`).join('');
  return send(res, error ? 400 : 200, page(`Share ${name} - ${BRAND.productName}`, `${topbar(session)}
<main class="wrap narrow">${back}<div class="title">${fileIcon(name)}<div><h1>Share <span class="fname">${esc(name)}</span></h1></div></div>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<form method="post" class="panel share-form"><label class="field grow"><span>Username</span><input name="username" placeholder="Keycloak username, e.g. dewi" maxlength="60" required autocomplete="off"${error ? ' aria-invalid="true"' : ''}></label>
<label class="field"><span>Permission</span><select name="perm"><option value="view">View only</option><option value="edit">Can edit</option></select></label>
<button class="btn btn-primary">Share</button></form>
<p class="hint">A viewer account stays read-only even with <em>Can edit</em>.</p>
<h2>People with access</h2><ul class="list"><li><span class="avatar" aria-hidden="true">${initials(owner)}</span><span class="who">${esc(owner)}</span><span class="pill pill-owner">Owner</span></li>${rows}</ul></main>`));
}

async function versionsPage(req, res, id, session) {
  const name = fromId(id);
  // Same answer for "missing" and "not yours", so file names don't leak.
  if (!name || !fs.existsSync(path.join(STORAGE, name)) || !db.canManage(name, session)) return send(res, 404, 'not found', 'text/plain');
  if (req.method === 'POST') {
    const v = new URLSearchParams((await readBody(req)).toString()).get('restore');
    if (!versionsOf(name).includes(v)) return send(res, 400, 'unknown version', 'text/plain');
    // The current content becomes a version first, so restoring never loses anything.
    replaceFile(name, fs.readFileSync(path.join(VERSIONS, name, v)), session.username);
    return redirect(res, `/versions/${id}`);
  }
  const isPdf = kindOf(name) === 'pdf';
  const rows = versionsOf(name).map(v => {
    const [ts, ...who] = v.split('-');
    const cmp = isPdf ? '' : `<a class="btn btn-quiet" href="/versions/${id}/compare?v=${encodeURIComponent(v)}">Compare</a>`;
    return `<li><div class="v-main"><span class="v-time">${when(Number(ts))}</span><span class="v-meta">Saved over by ${esc(who.join('-'))} · ${kb(fs.statSync(path.join(VERSIONS, name, v)).size)}</span></div>
${cmp}
<form method="post" class="restore"><button name="restore" value="${esc(v)}" class="btn btn-secondary">Restore</button></form></li>`;
  }).join('');
  return send(res, 200, page(`Versions of ${name} - ${BRAND.productName}`, `${topbar(session)}
<main class="wrap narrow">${back}<div class="title">${fileIcon(name)}<div><h1>Versions of <span class="fname">${esc(name)}</span></h1></div>
<a class="btn btn-primary" href="/open/${id}">Open current</a></div>
<p class="hint">Restoring keeps the current content as a version too. Anyone with the document open should close it first, or their next save replaces the restored content.</p>
${rows ? `<ul class="list">${rows}</ul>` : '<div class="empty"><p class="empty-title">No earlier versions yet</p><p>One is kept each time the document is saved, up to 50.</p></div>'}</main>
<script>for (const f of document.querySelectorAll('form.restore')) f.onsubmit = () => confirm('Restore this version?');</script>`));
}

// Visible text of a document file as lines, via Collabora's convert-to (flat ODF works for every type we accept).
const FLAT = { doc: 'fodt', sheet: 'fods', slides: 'fodp' };
async function textLines(file, name) {
  const data = fs.readFileSync(file);
  if (!data.length) return []; // a new, never-saved document
  const form = new FormData();
  form.append('data', new Blob([data]), name);
  const r = await fetch(`${COLLABORA_URL}/cool/convert-to/${FLAT[kindOf(name)]}`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`convert-to answered ${r.status}`);
  return odfLines(await r.text());
}

const CONTEXT = 3; // unchanged lines shown around each change
function diffHtml(ops) {
  const line = o => `<div class="d d-${o.op}"><span class="d-mark" aria-hidden="true">${o.op === 'add' ? '+' : o.op === 'del' ? '−' : ''}</span>`
    + `${o.op === 'same' ? '' : `<span class="visually-hidden">${o.op === 'add' ? 'Only in this version: ' : 'Only in current: '}</span>`}<span class="d-text">${esc(o.text)}</span></div>`;
  let html = '';
  for (let i = 0; i < ops.length;) {
    if (ops[i].op !== 'same') { html += line(ops[i++]); continue; }
    let j = i;
    while (j < ops.length && ops[j].op === 'same') j++;
    const head = i === 0 ? 0 : CONTEXT, tail = j === ops.length ? 0 : CONTEXT; // context only next to a change
    if (j - i > head + tail + 1) {
      html += ops.slice(i, i + head).map(line).join('')
        + `<details class="d-gap"><summary>${j - i - head - tail} unchanged lines</summary>${ops.slice(i + head, j - tail).map(line).join('')}</details>`
        + ops.slice(j - tail, j).map(line).join('');
    } else html += ops.slice(i, j).map(line).join('');
    i = j;
  }
  return html;
}

async function comparePage(res, id, v, session) {
  const name = fromId(id);
  if (!name || !fs.existsSync(path.join(STORAGE, name)) || !db.canManage(name, session)) return send(res, 404, 'not found', 'text/plain');
  if (!versionsOf(name).includes(v)) return send(res, 404, 'unknown version', 'text/plain');
  if (kindOf(name) === 'pdf') return send(res, 400, 'Text comparison is not supported for PDF files.', 'text/plain');
  const [ts, ...who] = v.split('-');
  let body, code = 200;
  try {
    // Current first: the diff reads as "what restoring this version would change".
    const ops = diffLines(await textLines(path.join(STORAGE, name), name), await textLines(path.join(VERSIONS, name, v), name));
    const added = ops.filter(o => o.op === 'add').length, removed = ops.filter(o => o.op === 'del').length;
    body = added || removed
      ? `<p class="d-summary">${added ? `<span class="d-count d-count-add">+${added}</span> only in this version` : ''}${removed ? `<span class="d-count d-count-del">−${removed}</span> only in current` : ''}</p>
<div class="diff" role="region" aria-label="Differences">${diffHtml(ops)}</div>`
      : '<div class="empty"><p class="empty-title">No text differences</p><p>The text is the same. Formatting, images or layout may still differ.</p></div>';
  } catch (e) {
    console.error('compare', name, v, e);
    code = 502;
    body = '<p class="error" role="alert">Could not read the two versions to compare them. The editor service may be busy or down; try again in a moment.</p>';
  }
  return send(res, code, page(`Compare ${name} - ${BRAND.productName}`, `${topbar(session)}
<main class="wrap">
<a class="back" href="/versions/${id}">${SVG(ICON.back)}Versions</a>
<div class="title">${fileIcon(name)}<div><h1>Compare with current</h1><p class="sub"><span class="fname">${esc(name)}</span></p></div>
<form method="post" action="/versions/${id}" class="restore"><button name="restore" value="${esc(v)}" class="btn btn-primary">Restore this version</button></form></div>
<div class="d-sides"><div class="d-side d-side-del"><span class="d-swatch" aria-hidden="true">−</span><div><strong>Current</strong><span>Content now. Lines only here are removed if you restore.</span></div></div>
<div class="d-side d-side-add"><span class="d-swatch" aria-hidden="true">+</span><div><strong>Version from ${when(Number(ts))}</strong><span>Saved over by ${esc(who.join('-'))}. Lines only here come back if you restore.</span></div></div></div>
${body}
<p class="hint">Compares text only, paragraph by paragraph; spreadsheets row by row. Formatting, images and comments are not compared.</p></main>
<script>for (const f of document.querySelectorAll('form.restore')) f.onsubmit = () => confirm('Restore this version? The current content is kept as a version too.');</script>`));
}

async function pdfApi(req, res, id, action, session) {
  const name = fromId(id);
  if (!name || path.extname(name).toLowerCase() !== '.pdf' || !fs.existsSync(path.join(STORAGE, name))) {
    return send(res, 404, 'not found', 'text/plain');
  }
  const level = db.access(name, session);
  if (!level) return send(res, 404, 'not found', 'text/plain');
  const file = path.join(STORAGE, name);
  if (action === 'file' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name.replace(/"/g, '')}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return fs.createReadStream(file).pipe(res);
  }
  if (action === 'save' && req.method === 'POST') {
    if (level !== 'edit') return send(res, 403, 'You have view-only access.', 'text/plain');
    if (Number(req.headers['content-length']) > MAX_UPLOAD_BYTES) return send(res, 413, 'File is larger than 100 MB.', 'text/plain');
    let data;
    try {
      data = await readBody(req, MAX_UPLOAD_BYTES);
    } catch (e) {
      if (e.tooLarge) return send(res, 413, 'File is larger than 100 MB.', 'text/plain');
      throw e;
    }
    if (data.length < 5 || data.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return send(res, 400, 'Invalid PDF data.', 'text/plain');
    }
    replaceFile(name, data, session.username);
    return send(res, 200, JSON.stringify({ ok: true, size: data.length, lastModified: new Date().toISOString() }), 'application/json');
  }
  return send(res, 405, 'method not allowed', 'text/plain');
}

const STATIC = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
};
const STATIC_DIR = path.resolve(__dirname, '../../custom/branding');

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p.startsWith('/wopi/')) return await wopi(req, res, url); // Collabora authenticates with the WOPI token
    const st = p.match(/^\/static\/((?:vendor\/)?[\w.-]+)$/);
    if (st && STATIC[path.extname(st[1])]) {
      const target = path.resolve(STATIC_DIR, st[1]);
      if (target.startsWith(STATIC_DIR + path.sep) && fs.existsSync(target)) {
        return send(res, 200, fs.readFileSync(target), STATIC[path.extname(st[1])]);
      }
    }
    if (await authRoutes(req, res, url) !== false) return;

    // Everything below needs a signed-in user.
    const session = sessionOf(req);
    if (!session) return redirect(res, '/login');
    if (p === '/' && req.method === 'GET') return send(res, 200, dashboard(session));
    if (p === '/new' && req.method === 'POST') {
      if (!canWrite(session.roles)) return send(res, 403, 'forbidden', 'text/plain');
      const form = new URLSearchParams((await readBody(req)).toString());
      const ext = form.get('ext');
      if (!NEW_TYPES[ext]) return send(res, 400, 'bad type', 'text/plain');
      const name = freeName(form.get('name') || `New ${NEW_TYPES[ext]}`, ext);
      if (!name) return send(res, 400, 'bad name', 'text/plain');
      fs.writeFileSync(path.join(STORAGE, name), ext === 'pdf' ? blankPdf() : ''); // LibreOffice opens a 0-byte file as a new document of that type
      db.addFile(name, session.username);
      return redirect(res, `/open/${toId(name)}`);
    }
    const open = p.match(/^\/open\/([\w-]+)$/);
    if (open && req.method === 'GET') {
      const html = await editor(open[1], session);
      return html ? send(res, 200, html) : send(res, 404, 'not found', 'text/plain');
    }
    const pdfReq = p.match(/^\/pdf\/([\w-]+)\/(file|save)$/);
    if (pdfReq) return await pdfApi(req, res, pdfReq[1], pdfReq[2], session);
    if (p === '/upload' && req.method === 'POST') return await upload(req, res, url, session);
    const del = p.match(/^\/delete\/([\w-]+)$/);
    if (del && req.method === 'POST') {
      const name = fromId(del[1]);
      if (!name || !fs.existsSync(path.join(STORAGE, name)) || !db.canManage(name, session)) return send(res, 404, 'not found', 'text/plain');
      fs.mkdirSync(TRASH, { recursive: true });
      const trashed = path.join(TRASH, `${Date.now()}-${session.username}-${name}`);
      fs.renameSync(path.join(STORAGE, name), trashed);
      if (fs.existsSync(path.join(VERSIONS, name))) fs.renameSync(path.join(VERSIONS, name), `${trashed}.versions`);
      db.removeFile(name);
      return redirect(res, '/');
    }
    const share = p.match(/^\/share\/([\w-]+)$/);
    if (share) return await sharePage(req, res, share[1], session);
    const versions = p.match(/^\/versions\/([\w-]+)$/);
    if (versions) return await versionsPage(req, res, versions[1], session);
    const compare = req.method === 'GET' && p.match(/^\/versions\/([\w-]+)\/compare$/);
    if (compare) return await comparePage(res, compare[1], url.searchParams.get('v'), session);
    send(res, 404, 'not found', 'text/plain');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, 'server error', 'text/plain');
  }
});
if (require.main === module) {
  if (!oidc) throw new Error('OIDC_ISSUER is required');
  db = openDb(process.env.DB_FILE || path.join(STORAGE, 'youroffice.db'), { writeRoles: WRITE_ROLES });
  server.listen(PORT, () => console.log(`Pandora Office WOPI host on :${PORT}, storage ${STORAGE}`));
}

module.exports = { toId, fromId, seal, unseal, makeToken, readToken, server, setDb: d => { db = d; } };
