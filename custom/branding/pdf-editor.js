import * as pdfjsLib from '/static/vendor/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/static/vendor/pdf.worker.min.mjs';

const cfg = JSON.parse(document.getElementById('pdf-config').textContent);
const app = document.getElementById('pdf-app');
if (!cfg.canEdit) app.classList.add('is-readonly');

const SVG = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  back: '<path d="m15 18-6-6 6-6"/>',
  sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  select: '<path d="m3 3 7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/>',
  text: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" x2="15" y1="20" y2="20"/><line x1="12" x2="12" y1="4" y2="20"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  draw: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  sign: '<path d="M2 17c1.5-1.5 3-3 4.5-1.5s.5 3 2 1.5 3-4.5 4.5-3 0 3 1.5 2 2.5-1 3.5-1"/><path d="M2 21h20"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  addPage: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M12 11v6"/><path d="M9 14h6"/>',
  delPage: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  prev: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  pdf: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8"/><path d="M8 17h5"/><path d="M8 9h3"/>',
};

const state = {
  originalBytes: null,
  pdfDoc: null,
  pages: [],
  annotations: [],
  currentPageIndex: 0,
  scale: 1.15,
  tool: 'select',
  color: '#111827',
  highlightColor: '#facc15',
  fontSize: 16,
  strokeWidth: 3,
  selectedId: null,
  pendingImage: null,
  sidebarOpen: true,
  dirty: false,
  saving: false,
  undoStack: [],
  redoStack: [],
};

let uidCounter = 1;
const uid = (p = 'a') => `${p}${uidCounter++}`;

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return { r: 0.07, g: 0.09, b: 0.15 };
  return { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 };
}

function toast(msg, isErr = false) {
  let el = document.getElementById('pdf-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pdf-toast';
    el.className = 'pdf-toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

function pushHistory() {
  state.undoStack.push(JSON.stringify({ pages: state.pages, annotations: state.annotations }));
  if (state.undoStack.length > 30) state.undoStack.shift();
  state.redoStack.length = 0;
  setDirty(true);
  updateToolbarState();
}

function undo() {
  if (!state.undoStack.length) return;
  state.redoStack.push(JSON.stringify({ pages: state.pages, annotations: state.annotations }));
  const prev = JSON.parse(state.undoStack.pop());
  state.pages = prev.pages;
  state.annotations = prev.annotations;
  state.selectedId = null;
  if (state.currentPageIndex >= state.pages.length) state.currentPageIndex = Math.max(0, state.pages.length - 1);
  setDirty(true);
  renderAll();
}

function redo() {
  if (!state.redoStack.length) return;
  state.undoStack.push(JSON.stringify({ pages: state.pages, annotations: state.annotations }));
  const next = JSON.parse(state.redoStack.pop());
  state.pages = next.pages;
  state.annotations = next.annotations;
  state.selectedId = null;
  if (state.currentPageIndex >= state.pages.length) state.currentPageIndex = Math.max(0, state.pages.length - 1);
  setDirty(true);
  renderAll();
}

function setDirty(flag) {
  state.dirty = flag;
  const el = document.getElementById('pdf-dirty');
  if (!el) return;
  el.textContent = state.saving ? 'Saving…' : flag ? 'Unsaved changes' : 'Saved';
  el.classList.toggle('unsaved', flag && !state.saving);
}

function buildShell() {
  const editBar = cfg.canEdit ? `
  <div class="pdf-toolbar" role="toolbar" aria-label="PDF editing tools">
    <div class="pdf-tool-group">
      <button class="tbtn" data-tool="select" title="Select / move (V)">${SVG(IC.select)}<span>Select</span></button>
      <button class="tbtn" data-tool="text" title="Add text (T)">${SVG(IC.text)}<span>Text</span></button>
      <button class="tbtn" data-tool="highlight" title="Highlight area (H)">${SVG(IC.highlight)}<span>Highlight</span></button>
      <button class="tbtn" data-tool="draw" title="Freehand draw (D)">${SVG(IC.draw)}<span>Draw</span></button>
      <button class="tbtn" data-tool="sign" title="Add signature">${SVG(IC.sign)}<span>Signature</span></button>
      <button class="tbtn" data-tool="image" title="Insert image">${SVG(IC.image)}<span>Image</span></button>
    </div>
    <div class="pdf-sep"></div>
    <div class="pdf-tool-group">
      <input type="color" id="pdf-color" class="pdf-color" value="${state.color}" title="Color">
      <select id="pdf-fontsize" class="pdf-select" title="Text size">
        <option value="12">12 pt</option>
        <option value="16" selected>16 pt</option>
        <option value="20">20 pt</option>
        <option value="28">28 pt</option>
        <option value="36">36 pt</option>
      </select>
      <select id="pdf-stroke" class="pdf-select" title="Pen width">
        <option value="2">Thin</option>
        <option value="3" selected>Medium</option>
        <option value="6">Thick</option>
      </select>
    </div>
    <div class="pdf-sep"></div>
    <div class="pdf-tool-group">
      <button class="tbtn" id="btn-rotate" title="Rotate current page 90°">${SVG(IC.rotate)}<span>Rotate</span></button>
      <button class="tbtn" id="btn-add-page" title="Add blank page after current">${SVG(IC.addPage)}<span>Add page</span></button>
      <button class="tbtn danger" id="btn-del-page" title="Delete current page">${SVG(IC.delPage)}<span>Delete page</span></button>
    </div>
    <div class="pdf-sep"></div>
    <div class="pdf-tool-group">
      <button class="tbtn icon-only" id="btn-undo" title="Undo (Ctrl+Z)">${SVG(IC.undo)}</button>
      <button class="tbtn icon-only" id="btn-redo" title="Redo (Ctrl+Shift+Z)">${SVG(IC.redo)}</button>
    </div>
    <input type="file" id="pdf-img-input" accept="image/png,image/jpeg" class="visually-hidden">
  </div>` : '';

  app.innerHTML = `
  <header class="pdf-header">
    <div class="pdf-header-left">
      <a class="tbtn" href="/" title="Back to Documents">${SVG(IC.back)}<span>Documents</span></a>
      <button class="tbtn icon-only" id="btn-sidebar" title="Toggle thumbnails">${SVG(IC.sidebar)}</button>
      <span class="ficon k-pdf">${SVG(IC.pdf)}</span>
      <span class="pdf-title" title="${esc(cfg.name)}">${esc(cfg.name)}</span>
      ${cfg.canEdit ? '<span id="pdf-dirty" class="pdf-dirty">Saved</span>' : '<span class="pill">View only</span>'}
    </div>
    <div class="pdf-header-center">
      <div class="pdf-page-ctrl">
        <button class="tbtn icon-only" id="btn-prev" title="Previous page">${SVG(IC.prev)}</button>
        <span id="pdf-page-label">- / -</span>
        <button class="tbtn icon-only" id="btn-next" title="Next page">${SVG(IC.next)}</button>
      </div>
      <div class="pdf-zoom-ctrl">
        <button class="tbtn icon-only" id="btn-zoom-out" title="Zoom out">${SVG(IC.minus)}</button>
        <span id="pdf-zoom-label">115%</span>
        <button class="tbtn icon-only" id="btn-zoom-in" title="Zoom in">${SVG(IC.plus)}</button>
      </div>
    </div>
    <div class="pdf-header-right">
      ${cfg.canManage ? `<a class="btn btn-quiet" href="/versions/${encodeURIComponent(cfg.id)}">Versions</a>` : ''}
      <button class="btn btn-secondary" id="btn-download" title="Download PDF">${SVG(IC.download)}<span>Download</span></button>
      ${cfg.canEdit ? `<button class="btn btn-primary" id="btn-save" title="Save (Ctrl+S)">${SVG(IC.save)}<span>Save</span></button>` : ''}
    </div>
  </header>
  ${editBar}
  <div class="pdf-workspace" id="pdf-workspace">
    <aside class="pdf-sidebar" id="pdf-sidebar" aria-label="Page thumbnails"></aside>
    <main class="pdf-stage" id="pdf-stage"><div class="pdf-loading">Loading PDF…</div></main>
  </div>`;

  bindHeaderAndToolbar();
}

function setTool(tool) {
  state.tool = tool;
  if (tool !== 'select') state.selectedId = null;
  const colorEl = document.getElementById('pdf-color');
  if (colorEl) colorEl.value = tool === 'highlight' ? state.highlightColor : state.color;
  updateToolbarState();
  for (const ov of document.querySelectorAll('.pdf-overlay')) {
    ov.className = `pdf-overlay tool-${tool}`;
  }
  renderAnnotationsAll();
}

function updateToolbarState() {
  for (const b of document.querySelectorAll('[data-tool]')) {
    b.classList.toggle('active', b.dataset.tool === state.tool);
  }
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  const delBtn = document.getElementById('btn-del-page');
  if (undoBtn) undoBtn.disabled = !state.undoStack.length;
  if (redoBtn) redoBtn.disabled = !state.redoStack.length;
  if (delBtn) delBtn.disabled = state.pages.length <= 1;
  const pl = document.getElementById('pdf-page-label');
  if (pl) pl.textContent = state.pages.length ? `${state.currentPageIndex + 1} / ${state.pages.length}` : '- / -';
  const zl = document.getElementById('pdf-zoom-label');
  if (zl) zl.textContent = `${Math.round(state.scale * 100)}%`;
  const saveBtn = document.getElementById('btn-save');
  if (saveBtn) saveBtn.disabled = state.saving;
}

function bindHeaderAndToolbar() {
  document.getElementById('btn-sidebar').onclick = () => {
    state.sidebarOpen = !state.sidebarOpen;
    document.getElementById('pdf-workspace').classList.toggle('no-sidebar', !state.sidebarOpen);
  };
  document.getElementById('btn-prev').onclick = () => scrollToPage(state.currentPageIndex - 1);
  document.getElementById('btn-next').onclick = () => scrollToPage(state.currentPageIndex + 1);
  document.getElementById('btn-zoom-in').onclick = () => setZoom(state.scale + 0.15);
  document.getElementById('btn-zoom-out').onclick = () => setZoom(state.scale - 0.15);
  document.getElementById('btn-download').onclick = downloadPdf;

  if (!cfg.canEdit) return;

  document.getElementById('btn-save').onclick = savePdf;
  document.getElementById('btn-undo').onclick = undo;
  document.getElementById('btn-redo').onclick = redo;

  for (const b of document.querySelectorAll('[data-tool]')) {
    b.onclick = () => {
      const t = b.dataset.tool;
      if (t === 'sign') { openSignatureModal(); return; }
      if (t === 'image') { document.getElementById('pdf-img-input').click(); return; }
      setTool(t);
    };
  }

  document.getElementById('pdf-color').oninput = e => {
    if (state.tool === 'highlight') state.highlightColor = e.target.value;
    else state.color = e.target.value;
  };
  document.getElementById('pdf-fontsize').onchange = e => { state.fontSize = Number(e.target.value); };
  document.getElementById('pdf-stroke').onchange = e => { state.strokeWidth = Number(e.target.value); };

  document.getElementById('pdf-img-input').onchange = e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        placeImageOnCurrentPage(reader.result, f.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', img.naturalWidth, img.naturalHeight);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  };

  document.getElementById('btn-rotate').onclick = () => {
    const p = state.pages[state.currentPageIndex];
    if (!p) return;
    pushHistory();
    p.extraRotation = (p.extraRotation + 90) % 360;
    const oldW = p.widthPt;
    p.widthPt = p.heightPt;
    p.heightPt = oldW;
    renderAll();
  };

  document.getElementById('btn-add-page').onclick = () => {
    pushHistory();
    const newPage = { id: uid('p'), sourceIndex: null, extraRotation: 0, widthPt: 595, heightPt: 842 };
    const idx = Math.min(state.currentPageIndex + 1, state.pages.length);
    state.pages.splice(idx, 0, newPage);
    state.currentPageIndex = idx;
    renderAll().then(() => scrollToPage(idx));
  };

  document.getElementById('btn-del-page').onclick = () => {
    if (state.pages.length <= 1) return;
    if (!confirm(`Delete page ${state.currentPageIndex + 1}?`)) return;
    pushHistory();
    const [removed] = state.pages.splice(state.currentPageIndex, 1);
    state.annotations = state.annotations.filter(a => a.pageId !== removed.id);
    if (state.currentPageIndex >= state.pages.length) state.currentPageIndex = state.pages.length - 1;
    state.selectedId = null;
    renderAll();
  };

  window.addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    const inEdit = document.activeElement && (document.activeElement.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName));
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); savePdf(); return; }
    if (inEdit) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId) {
      e.preventDefault();
      pushHistory();
      state.annotations = state.annotations.filter(a => a.id !== state.selectedId);
      state.selectedId = null;
      renderAnnotationsAll();
    }
    if (e.key === 'Escape') { state.selectedId = null; setTool('select'); }
  });

  window.addEventListener('beforeunload', e => {
    if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
  });
}

function setZoom(next) {
  state.scale = Math.max(0.5, Math.min(2.5, Math.round(next * 100) / 100));
  renderAll();
}

function scrollToPage(idx) {
  if (idx < 0 || idx >= state.pages.length) return;
  state.currentPageIndex = idx;
  updateToolbarState();
  highlightActiveThumb();
  const el = document.querySelector(`.pdf-page-wrap[data-page-idx="${idx}"]`);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function highlightActiveThumb() {
  for (const t of document.querySelectorAll('.pdf-thumb')) {
    t.classList.toggle('active', Number(t.dataset.pageIdx) === state.currentPageIndex);
  }
}

async function loadDocument() {
  try {
    const r = await fetch(`/pdf/${encodeURIComponent(cfg.id)}/file`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Server returned ${r.status}`);
    const buf = await r.arrayBuffer();
    state.originalBytes = new Uint8Array(buf);
    state.pdfDoc = await pdfjsLib.getDocument({ data: state.originalBytes.slice() }).promise;
    state.pages = [];
    for (let i = 1; i <= state.pdfDoc.numPages; i++) {
      const page = await state.pdfDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      state.pages.push({
        id: uid('p'),
        sourceIndex: i - 1,
        extraRotation: 0,
        widthPt: vp.width,
        heightPt: vp.height,
      });
    }
    state.annotations = [];
    state.undoStack = [];
    state.redoStack = [];
    state.selectedId = null;
    if (state.currentPageIndex >= state.pages.length) state.currentPageIndex = 0;
    setDirty(false);
    await renderAll();
  } catch (err) {
    console.error(err);
    document.getElementById('pdf-stage').innerHTML = `<div class="pdf-loading">Could not load PDF: ${esc(err.message)}</div>`;
  }
}

async function renderPageToCanvas(pageState, canvas, scale) {
  const dpr = window.devicePixelRatio || 1;
  if (pageState.sourceIndex === null) {
    const w = Math.round(pageState.widthPt * scale);
    const h = Math.round(pageState.heightPt * scale);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    return { width: w, height: h };
  }
  const pdfPage = await state.pdfDoc.getPage(pageState.sourceIndex + 1);
  const totalRot = (pdfPage.rotate + pageState.extraRotation) % 360;
  const vp = pdfPage.getViewport({ scale, rotation: totalRot });
  canvas.width = Math.round(vp.width * dpr);
  canvas.height = Math.round(vp.height * dpr);
  canvas.style.width = `${Math.round(vp.width)}px`;
  canvas.style.height = `${Math.round(vp.height)}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
  return { width: Math.round(vp.width), height: Math.round(vp.height) };
}

async function renderAll() {
  updateToolbarState();
  const stage = document.getElementById('pdf-stage');
  const sidebar = document.getElementById('pdf-sidebar');
  stage.innerHTML = '';
  sidebar.innerHTML = '';

  for (let i = 0; i < state.pages.length; i++) {
    const p = state.pages[i];

    // Main page wrapper
    const wrap = document.createElement('div');
    wrap.className = 'pdf-page-wrap';
    wrap.dataset.pageId = p.id;
    wrap.dataset.pageIdx = String(i);

    const canvas = document.createElement('canvas');
    canvas.className = 'pdf-page-canvas';
    wrap.appendChild(canvas);

    const overlay = document.createElement('div');
    overlay.className = `pdf-overlay tool-${state.tool}`;
    overlay.dataset.pageId = p.id;
    wrap.appendChild(overlay);
    stage.appendChild(wrap);

    const dims = await renderPageToCanvas(p, canvas, state.scale);
    wrap.style.width = `${dims.width}px`;
    wrap.style.height = `${dims.height}px`;

    if (cfg.canEdit) bindOverlayEvents(overlay, p);
    renderAnnotationsForPage(overlay, p);

    // Thumbnail
    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = `pdf-thumb${i === state.currentPageIndex ? ' active' : ''}`;
    thumb.dataset.pageIdx = String(i);
    const tc = document.createElement('canvas');
    const tn = document.createElement('span');
    tn.className = 'pdf-thumb-num';
    tn.textContent = String(i + 1);
    thumb.append(tc, tn);
    thumb.onclick = () => scrollToPage(i);
    sidebar.appendChild(thumb);
    renderPageToCanvas(p, tc, 120 / p.widthPt);
  }

  stage.onscroll = () => {
    const stageRect = stage.getBoundingClientRect();
    let best = 0, bestDist = Infinity;
    for (const w of stage.querySelectorAll('.pdf-page-wrap')) {
      const r = w.getBoundingClientRect();
      const d = Math.abs((r.top + r.bottom) / 2 - (stageRect.top + stageRect.bottom) / 2);
      if (d < bestDist) { bestDist = d; best = Number(w.dataset.pageIdx); }
    }
    if (best !== state.currentPageIndex) {
      state.currentPageIndex = best;
      updateToolbarState();
      highlightActiveThumb();
    }
  };
}

function renderAnnotationsAll() {
  for (const p of state.pages) {
    const ov = document.querySelector(`.pdf-overlay[data-page-id="${p.id}"]`);
    if (ov) renderAnnotationsForPage(ov, p);
  }
}

function renderAnnotationsForPage(overlay, pageState) {
  overlay.innerHTML = '';
  const list = state.annotations.filter(a => a.pageId === pageState.id);
  const wPx = pageState.widthPt * state.scale;
  const hPx = pageState.heightPt * state.scale;

  // SVG layer for freehand drawings
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'pdf-draw-svg');
  svg.setAttribute('viewBox', `0 0 ${wPx} ${hPx}`);
  for (const a of list.filter(x => x.type === 'draw')) {
    const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke', a.color);
    pl.setAttribute('stroke-width', String(a.strokeWidth * state.scale));
    pl.setAttribute('stroke-linecap', 'round');
    pl.setAttribute('stroke-linejoin', 'round');
    pl.setAttribute('points', a.points.map(pt => `${(pt.nx * wPx).toFixed(1)},${(pt.ny * hPx).toFixed(1)}`).join(' '));
    svg.appendChild(pl);
  }
  overlay.appendChild(svg);

  for (const a of list) {
    if (a.type === 'draw') {
      // Bounding box hit target for selecting/deleting freehand strokes
      const xs = a.points.map(pt => pt.nx), ys = a.points.map(pt => pt.ny);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const box = document.createElement('div');
      box.className = `ann${cfg.canEdit && state.tool === 'select' ? ' selectable' : ''}${state.selectedId === a.id ? ' selected' : ''}`;
      box.style.left = `${Math.max(0, minX * 100 - 0.5)}%`;
      box.style.top = `${Math.max(0, minY * 100 - 0.5)}%`;
      box.style.width = `${Math.max(2, (maxX - minX) * 100 + 1)}%`;
      box.style.height = `${Math.max(2, (maxY - minY) * 100 + 1)}%`;
      attachAnnControls(box, a, overlay, pageState, false);
      overlay.appendChild(box);
      continue;
    }

    const el = document.createElement('div');
    el.className = `ann ann-${a.type}${cfg.canEdit && state.tool === 'select' ? ' selectable' : ''}${state.selectedId === a.id ? ' selected' : ''}`;
    el.style.left = `${a.nx * 100}%`;
    el.style.top = `${a.ny * 100}%`;

    if (a.type === 'highlight') {
      el.style.width = `${a.nw * 100}%`;
      el.style.height = `${a.nh * 100}%`;
      el.style.backgroundColor = a.color;
      attachAnnControls(el, a, overlay, pageState, true);
    } else if (a.type === 'image') {
      el.style.width = `${a.nw * 100}%`;
      el.style.height = `${a.nh * 100}%`;
      const img = document.createElement('img');
      img.src = a.dataUrl;
      img.alt = '';
      el.appendChild(img);
      attachAnnControls(el, a, overlay, pageState, true);
    } else if (a.type === 'text') {
      el.style.color = a.color;
      el.style.fontSize = `${a.fontSize * state.scale}px`;
      el.textContent = a.text;
      if (cfg.canEdit) {
        el.ondblclick = e => {
          e.stopPropagation();
          startEditText(el, a, overlay, pageState);
        };
      }
      attachAnnControls(el, a, overlay, pageState, false);
    }
    overlay.appendChild(el);
  }
}

function startEditText(el, ann, overlay, pageState) {
  el.contentEditable = 'true';
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  el.onblur = () => {
    el.contentEditable = 'false';
    const nextText = el.innerText.replace(/\r/g, '').trimEnd();
    if (!nextText) {
      state.annotations = state.annotations.filter(x => x.id !== ann.id);
    } else if (nextText !== ann.text) {
      ann.text = nextText;
      setDirty(true);
    }
    renderAnnotationsForPage(overlay, pageState);
  };
}

function attachAnnControls(el, ann, overlay, pageState, resizable) {
  if (!cfg.canEdit) return;

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'ann-del';
  del.title = 'Delete';
  del.textContent = '×';
  del.onmousedown = e => e.stopPropagation();
  del.onclick = e => {
    e.stopPropagation();
    pushHistory();
    state.annotations = state.annotations.filter(x => x.id !== ann.id);
    state.selectedId = null;
    renderAnnotationsForPage(overlay, pageState);
  };
  el.appendChild(del);

  if (resizable) {
    const handle = document.createElement('div');
    handle.className = 'ann-resize';
    handle.onmousedown = e => {
      e.stopPropagation();
      e.preventDefault();
      pushHistory();
      const rect = overlay.getBoundingClientRect();
      const startX = e.clientX, startY = e.clientY;
      const origW = ann.nw, origH = ann.nh;
      const ratio = ann.type === 'image' ? (origW * pageState.widthPt) / (origH * pageState.heightPt) : null;
      const onMove = mv => {
        const dx = (mv.clientX - startX) / rect.width;
        const dy = (mv.clientY - startY) / rect.height;
        ann.nw = Math.max(0.03, Math.min(1 - ann.nx, origW + dx));
        ann.nh = ratio
          ? Math.max(0.02, Math.min(1 - ann.ny, (ann.nw * pageState.widthPt) / (ratio * pageState.heightPt)))
          : Math.max(0.015, Math.min(1 - ann.ny, origH + dy));
        el.style.width = `${ann.nw * 100}%`;
        el.style.height = `${ann.nh * 100}%`;
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };
    el.appendChild(handle);
  }

  el.onmousedown = e => {
    if (state.tool !== 'select' || el.isContentEditable) return;
    e.stopPropagation();
    state.selectedId = ann.id;
    renderAnnotationsAll();
    const freshEl = overlay.querySelector(`.ann.selected`);
    if (!freshEl) return;

    const rect = overlay.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    let moved = false;
    const origNx = ann.nx, origNy = ann.ny;
    const origPts = ann.type === 'draw' ? ann.points.map(pt => ({ ...pt })) : null;

    const onMove = mv => {
      const dx = (mv.clientX - startX) / rect.width;
      const dy = (mv.clientY - startY) / rect.height;
      if (!moved && (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002)) {
        moved = true;
        pushHistory();
      }
      if (!moved) return;
      if (ann.type === 'draw') {
        ann.points = origPts.map(pt => ({
          nx: Math.max(0, Math.min(1, pt.nx + dx)),
          ny: Math.max(0, Math.min(1, pt.ny + dy)),
        }));
        renderAnnotationsForPage(overlay, pageState);
      } else {
        ann.nx = Math.max(0, Math.min(1 - (ann.nw || 0.05), origNx + dx));
        ann.ny = Math.max(0, Math.min(1 - (ann.nh || 0.03), origNy + dy));
        freshEl.style.left = `${ann.nx * 100}%`;
        freshEl.style.top = `${ann.ny * 100}%`;
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
}

function bindOverlayEvents(overlay, pageState) {
  overlay.onmousedown = e => {
    if (e.target !== overlay) return;
    const rect = overlay.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    if (state.tool === 'select') {
      if (state.selectedId) { state.selectedId = null; renderAnnotationsAll(); }
      return;
    }

    if (state.tool === 'text') {
      pushHistory();
      const ann = { id: uid('t'), pageId: pageState.id, type: 'text', nx, ny, text: '', fontSize: state.fontSize, color: state.color };
      state.annotations.push(ann);
      state.selectedId = ann.id;
      renderAnnotationsForPage(overlay, pageState);
      const textEl = overlay.querySelector('.ann-text.selected');
      if (textEl) startEditText(textEl, ann, overlay, pageState);
      return;
    }

    if (state.tool === 'highlight') {
      e.preventDefault();
      pushHistory();
      const ann = { id: uid('h'), pageId: pageState.id, type: 'highlight', nx, ny, nw: 0.01, nh: 0.02, color: state.highlightColor };
      state.annotations.push(ann);
      const onMove = mv => {
        const cx = Math.max(0, Math.min(1, (mv.clientX - rect.left) / rect.width));
        const cy = Math.max(0, Math.min(1, (mv.clientY - rect.top) / rect.height));
        ann.nx = Math.min(nx, cx);
        ann.ny = Math.min(ny, cy);
        ann.nw = Math.max(0.01, Math.abs(cx - nx));
        ann.nh = Math.max(0.012, Math.abs(cy - ny));
        renderAnnotationsForPage(overlay, pageState);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (state.tool === 'draw') {
      e.preventDefault();
      pushHistory();
      const ann = { id: uid('d'), pageId: pageState.id, type: 'draw', points: [{ nx, ny }], strokeWidth: state.strokeWidth, color: state.color };
      state.annotations.push(ann);
      const onMove = mv => {
        const cx = Math.max(0, Math.min(1, (mv.clientX - rect.left) / rect.width));
        const cy = Math.max(0, Math.min(1, (mv.clientY - rect.top) / rect.height));
        const last = ann.points[ann.points.length - 1];
        if (Math.hypot(cx - last.nx, cy - last.ny) > 0.002) {
          ann.points.push({ nx: cx, ny: cy });
          renderAnnotationsForPage(overlay, pageState);
        }
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (ann.points.length < 2) {
          ann.points.push({ nx: nx + 0.002, ny });
          renderAnnotationsForPage(overlay, pageState);
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
  };
}

function placeImageOnCurrentPage(dataUrl, mime, naturalW, naturalH) {
  const pageState = state.pages[state.currentPageIndex];
  if (!pageState) return;
  pushHistory();
  const maxW = 0.35;
  const nw = Math.min(maxW, Math.max(0.12, (naturalW / 2) / pageState.widthPt));
  const nh = (nw * pageState.widthPt * (naturalH / naturalW)) / pageState.heightPt;
  const ann = {
    id: uid('i'),
    pageId: pageState.id,
    type: 'image',
    nx: Math.max(0.05, (1 - nw) / 2),
    ny: Math.max(0.05, (1 - nh) / 2),
    nw,
    nh: Math.min(0.8, nh),
    dataUrl,
    mime,
  };
  state.annotations.push(ann);
  state.selectedId = ann.id;
  setTool('select');
  renderAnnotationsAll();
  toast('Placed on page — drag or resize to adjust');
}

function openSignatureModal() {
  const backdrop = document.createElement('div');
  backdrop.className = 'pdf-modal-backdrop';
  backdrop.innerHTML = `
  <div class="pdf-modal" role="dialog" aria-modal="true" aria-label="Add signature">
    <h2>Add signature</h2>
    <div class="pdf-tabs">
      <button type="button" class="tbtn active" data-tab="draw">Draw</button>
      <button type="button" class="tbtn" data-tab="type">Type</button>
    </div>
    <div id="sig-draw-pane">
      <canvas id="sig-pad" class="sig-pad" width="880" height="320"></canvas>
    </div>
    <div id="sig-type-pane" style="display:none;gap:10px;">
      <input id="sig-type-input" placeholder="Type your signature…" maxlength="40" autocomplete="off">
      <div id="sig-type-preview" class="sig-type-preview"></div>
    </div>
    <div class="pdf-modal-actions">
      <button type="button" class="btn btn-quiet" id="sig-clear">Clear</button>
      <button type="button" class="btn btn-secondary" id="sig-cancel">Cancel</button>
      <button type="button" class="btn btn-primary" id="sig-insert">Insert signature</button>
    </div>
  </div>`;
  document.body.appendChild(backdrop);

  const pad = backdrop.querySelector('#sig-pad');
  const ctx = pad.getContext('2d');
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#111827';

  let mode = 'draw', drawing = false, hasInk = false;
  const pt = e => {
    const r = pad.getBoundingClientRect();
    const src = e.touches ? e.touches[0] : e;
    return { x: (src.clientX - r.left) * (pad.width / r.width), y: (src.clientY - r.top) * (pad.height / r.height) };
  };
  const start = e => { e.preventDefault(); drawing = true; hasInk = true; const p = pt(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
  const move = e => { if (!drawing) return; e.preventDefault(); const p = pt(e); ctx.lineTo(p.x, p.y); ctx.stroke(); };
  const end = () => { drawing = false; };
  pad.addEventListener('mousedown', start);
  pad.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  pad.addEventListener('touchstart', start, { passive: false });
  pad.addEventListener('touchmove', move, { passive: false });
  window.addEventListener('touchend', end);

  const typeInput = backdrop.querySelector('#sig-type-input');
  const typePreview = backdrop.querySelector('#sig-type-preview');
  typeInput.oninput = () => { typePreview.textContent = typeInput.value; };

  for (const tb of backdrop.querySelectorAll('[data-tab]')) {
    tb.onclick = () => {
      mode = tb.dataset.tab;
      for (const b of backdrop.querySelectorAll('[data-tab]')) b.classList.toggle('active', b === tb);
      backdrop.querySelector('#sig-draw-pane').style.display = mode === 'draw' ? 'block' : 'none';
      backdrop.querySelector('#sig-type-pane').style.display = mode === 'type' ? 'grid' : 'none';
      if (mode === 'type') typeInput.focus();
    };
  }

  backdrop.querySelector('#sig-clear').onclick = () => {
    ctx.clearRect(0, 0, pad.width, pad.height);
    hasInk = false;
    typeInput.value = '';
    typePreview.textContent = '';
  };

  const close = () => {
    window.removeEventListener('mouseup', end);
    window.removeEventListener('touchend', end);
    backdrop.remove();
  };
  backdrop.querySelector('#sig-cancel').onclick = close;
  backdrop.onclick = e => { if (e.target === backdrop) close(); };

  backdrop.querySelector('#sig-insert').onclick = () => {
    if (mode === 'draw') {
      if (!hasInk) { toast('Draw a signature first', true); return; }
      const url = pad.toDataURL('image/png');
      close();
      placeImageOnCurrentPage(url, 'image/png', pad.width, pad.height);
    } else {
      const text = typeInput.value.trim();
      if (!text) { toast('Type your signature first', true); return; }
      const c = document.createElement('canvas');
      c.width = 720; c.height = 180;
      const tctx = c.getContext('2d');
      tctx.font = 'italic 84px "Brush Script MT", "Segoe Script", Georgia, cursive';
      tctx.fillStyle = '#111827';
      tctx.textAlign = 'center';
      tctx.textBaseline = 'middle';
      tctx.fillText(text, c.width / 2, c.height / 2);
      const url = c.toDataURL('image/png');
      close();
      placeImageOnCurrentPage(url, 'image/png', c.width, c.height);
    }
  };
}

// Map normalized visual top-left point (nx, ny) in [0..1] to unrotated PDF MediaBox coordinates.
function mapPt(nx, ny, W, H, rot) {
  if (rot === 90) return { x: ny * W, y: nx * H };
  if (rot === 180) return { x: (1 - nx) * W, y: ny * H };
  if (rot === 270) return { x: (1 - ny) * W, y: (1 - nx) * H };
  return { x: nx * W, y: (1 - ny) * H };
}

async function buildPdfBytes() {
  const { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle } = window.PDFLib;
  const srcDoc = await PDFDocument.load(state.originalBytes.slice());
  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.Helvetica);

  for (const p of state.pages) {
    let page;
    if (p.sourceIndex !== null) {
      const [copied] = await outDoc.copyPages(srcDoc, [p.sourceIndex]);
      page = outDoc.addPage(copied);
    } else {
      page = outDoc.addPage([595, 842]);
    }

    const baseRot = ((page.getRotation().angle % 360) + 360) % 360;
    const rot = (baseRot + p.extraRotation) % 360;
    if (p.extraRotation) page.setRotation(degrees(rot));

    const W = page.getWidth();
    const H = page.getHeight();
    const visW = rot % 180 === 0 ? W : H;
    const visH = rot % 180 === 0 ? H : W;

    const anns = state.annotations.filter(a => a.pageId === p.id);
    for (const a of anns) {
      if (a.type === 'highlight') {
        const c = hexToRgb(a.color);
        const pos = mapPt(a.nx, a.ny + a.nh, W, H, rot);
        page.drawRectangle({
          x: pos.x,
          y: pos.y,
          width: a.nw * visW,
          height: a.nh * visH,
          color: rgb(c.r, c.g, c.b),
          opacity: 0.35,
          rotate: degrees(rot),
        });
      } else if (a.type === 'draw') {
        const c = hexToRgb(a.color);
        for (let i = 1; i < a.points.length; i++) {
          const s = mapPt(a.points[i - 1].nx, a.points[i - 1].ny, W, H, rot);
          const e = mapPt(a.points[i].nx, a.points[i].ny, W, H, rot);
          page.drawLine({
            start: s,
            end: e,
            thickness: a.strokeWidth,
            color: rgb(c.r, c.g, c.b),
            lineCap: LineCapStyle.Round,
          });
        }
      } else if (a.type === 'image') {
        const bytes = await (await fetch(a.dataUrl)).arrayBuffer();
        const img = a.mime === 'image/jpeg' ? await outDoc.embedJpg(bytes) : await outDoc.embedPng(bytes);
        const pos = mapPt(a.nx, a.ny + a.nh, W, H, rot);
        page.drawImage(img, {
          x: pos.x,
          y: pos.y,
          width: a.nw * visW,
          height: a.nh * visH,
          rotate: degrees(rot),
        });
      } else if (a.type === 'text' && a.text.trim()) {
        const c = hexToRgb(a.color);
        const lines = a.text.split('\n');
        const lineHeight = a.fontSize * 1.25;
        for (let i = 0; i < lines.length; i++) {
          const dyNorm = ((a.fontSize * 0.95) + i * lineHeight) / visH;
          const pos = mapPt(a.nx, a.ny + dyNorm, W, H, rot);
          page.drawText(lines[i], {
            x: pos.x,
            y: pos.y,
            size: a.fontSize,
            font,
            color: rgb(c.r, c.g, c.b),
            rotate: degrees(rot),
          });
        }
      }
    }
  }
  return await outDoc.save();
}

async function savePdf() {
  if (!cfg.canEdit || state.saving) return;
  state.saving = true;
  setDirty(state.dirty);
  updateToolbarState();
  try {
    const bytes = await buildPdfBytes();
    const r = await fetch(`/pdf/${encodeURIComponent(cfg.id)}/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: bytes,
    });
    if (!r.ok) throw new Error(await r.text() || `HTTP ${r.status}`);
    state.originalBytes = bytes;
    state.pdfDoc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    state.pages = [];
    for (let i = 1; i <= state.pdfDoc.numPages; i++) {
      const page = await state.pdfDoc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      state.pages.push({ id: uid('p'), sourceIndex: i - 1, extraRotation: 0, widthPt: vp.width, heightPt: vp.height });
    }
    state.annotations = [];
    state.undoStack = [];
    state.redoStack = [];
    state.selectedId = null;
    if (state.currentPageIndex >= state.pages.length) state.currentPageIndex = Math.max(0, state.pages.length - 1);
    state.saving = false;
    setDirty(false);
    await renderAll();
    toast('Saved to Pandora Office');
  } catch (err) {
    console.error(err);
    state.saving = false;
    setDirty(state.dirty);
    updateToolbarState();
    toast(`Save failed: ${err.message}`, true);
  }
}

async function downloadPdf() {
  try {
    const bytes = state.dirty ? await buildPdfBytes() : state.originalBytes;
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cfg.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    toast(`Download failed: ${err.message}`, true);
  }
}

buildShell();
loadDocument();
