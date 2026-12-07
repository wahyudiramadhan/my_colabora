// Text comparison of two document versions. Collabora converts each file to flat ODF XML (one parser for every
// format), odfLines() turns that into lines of visible text, and diffLines() compares the lines.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] !== '#' ? ENTITIES[e] ?? m : String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const attr = (attrs, name) => (attrs.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];
// Comments, speaker notes and accessibility titles are not part of the visible content.
const SKIP = new Set(['office:annotation', 'presentation:notes', 'svg:title', 'svg:desc']);
const MAX_REPEAT = 1000; // shortcut: caps rows/cells written as "repeated N times"; raise if real sheets repeat more

// Lines of visible text from a flat ODF document (fodt, fods, fodp): one line per paragraph, one per table row
// (cells joined by " | "), plus a marker line for each sheet or slide so changes show where they are.
function odfLines(xml) {
  const start = xml.indexOf('<office:body');
  const body = start < 0 ? '' : xml.slice(start);
  const lines = [];
  let skip = 0, para = null, row = null, cell = null, cellRepeat = 1, rowRepeat = 1, slide = 0;
  for (const [, close, tag, attrs = '', selfClose, text] of body.matchAll(/<(\/?)([\w:-]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (text !== undefined) {
      if (!skip && para !== null) para += decode(text);
      continue;
    }
    if (SKIP.has(tag)) {
      if (!selfClose) skip += close ? -1 : 1;
      continue;
    }
    if (skip) continue;
    if (close) {
      if ((tag === 'text:p' || tag === 'text:h') && para !== null) {
        const t = para.replace(/\s+/g, ' ').trim();
        if (cell) { if (t) cell.push(t); } else if (t) lines.push(t);
        para = null;
      } else if (tag === 'table:table-cell' || tag === 'table:covered-table-cell') {
        if (row && cell) for (let i = 0; i < cellRepeat; i++) row.push(cell.join(' '));
        cell = null;
      } else if (tag === 'table:table-row' && row) {
        while (row.length && !row[row.length - 1]) row.pop(); // trailing empty cells fill the sheet's width
        if (row.length) for (let i = 0; i < rowRepeat; i++) lines.push(row.join(' | '));
        row = null;
      }
      continue;
    }
    if (tag === 'text:p' || tag === 'text:h') para = selfClose ? null : '';
    else if (tag === 'text:s') { if (para !== null) para += ' '.repeat(Math.min(Number(attr(attrs, 'text:c')) || 1, 50)); }
    else if (tag === 'text:tab' || tag === 'text:line-break') { if (para !== null) para += ' '; }
    else if (tag === 'table:table') {
      const name = attr(attrs, 'table:name');
      if (name) lines.push(`[${decode(name)}]`);
    } else if (tag === 'draw:page') lines.push(`[Slide ${++slide}]`);
    else if (tag === 'table:table-row') {
      rowRepeat = Math.min(Number(attr(attrs, 'table:number-rows-repeated')) || 1, MAX_REPEAT);
      row = selfClose ? null : [];
    } else if (tag === 'table:table-cell' || tag === 'table:covered-table-cell') {
      cellRepeat = Math.min(Number(attr(attrs, 'table:number-columns-repeated')) || 1, MAX_REPEAT);
      if (selfClose) { if (row) for (let i = 0; i < cellRepeat; i++) row.push(''); } else cell = [];
    }
  }
  return lines;
}

const MAX_CELLS = 4e6; // LCS table size limit (16 MB of Int32)

// Line diff of a -> b as [{ op: 'same' | 'del' | 'add', text }]. Common start and end are matched first, so
// the LCS only runs over the changed middle.
function diffLines(a, b) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const x = a.slice(pre, a.length - suf), y = b.slice(pre, b.length - suf);
  const same = t => ({ op: 'same', text: t });
  const out = a.slice(0, pre).map(same);
  const n = x.length, m = y.length;
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    // shortcut: past the limit the changed middle shows as all removed then all added; switch to Myers' diff if that bites.
    out.push(...x.map(t => ({ op: 'del', text: t })), ...y.map(t => ({ op: 'add', text: t })));
  } else {
    const L = new Int32Array((n + 1) * (m + 1)); // L[i][j] = LCS length of x[i..] and y[j..]
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      L[i * (m + 1) + j] = x[i] === y[j] ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
    }
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) { out.push(same(x[i])); i++; j++; }
      // On a tie remove before adding, so an edited line reads old-then-new.
      else if (i < n && (j === m || L[(i + 1) * (m + 1) + j] >= L[i * (m + 1) + j + 1])) out.push({ op: 'del', text: x[i++] });
      else out.push({ op: 'add', text: y[j++] });
    }
  }
  out.push(...a.slice(a.length - suf).map(same));
  return out;
}

module.exports = { odfLines, diffLines };
