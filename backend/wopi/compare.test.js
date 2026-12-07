// Run: node --test backend/wopi/compare.test.js
const test = require('node:test');
const assert = require('node:assert');
const { odfLines, diffLines } = require('./compare');

const doc = inner => `<?xml version="1.0"?><office:document><office:styles><text:p>style junk</text:p></office:styles><office:body>${inner}</office:body></office:document>`;

test('odfLines reads paragraphs, spacing and entities, and skips comments and notes', () => {
  const xml = doc(`<office:text><text:h>Title</text:h><text:p>a<text:s text:c="2"/>b<text:tab/>c &amp; d</text:p><text:p/>
<text:p>x<office:annotation><text:p>a comment</text:p></office:annotation>y</text:p></office:text>`);
  assert.deepEqual(odfLines(xml), ['Title', 'a b c & d', 'xy']);
});

test('odfLines reads sheets row by row, with repeated cells and without trailing empty cells', () => {
  const xml = doc(`<office:spreadsheet><table:table table:name="Q1 &amp; Q2">
<table:table-row><table:table-cell><text:p>Item</text:p></table:table-cell><table:table-cell><text:p>Qty</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1000"/></table:table-row>
<table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="2"><text:p>7</text:p></table:table-cell></table:table-row>
<table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="1024"/></table:table-row>
</table:table></office:spreadsheet>`);
  assert.deepEqual(odfLines(xml), ['[Q1 & Q2]', 'Item | Qty', '7 | 7', '7 | 7']);
});

test('odfLines marks slides and leaves out speaker notes', () => {
  const xml = doc(`<office:presentation><draw:page draw:name="p1"><draw:frame><draw:text-box><text:p>Hello</text:p></draw:text-box></draw:frame>
<presentation:notes><draw:frame><draw:text-box><text:p>say hi</text:p></draw:text-box></draw:frame></presentation:notes></draw:page>
<draw:page draw:name="p2"/></office:presentation>`);
  assert.deepEqual(odfLines(xml), ['[Slide 1]', 'Hello', '[Slide 2]']);
});

const ops = (a, b) => diffLines(a, b).map(o => ({ same: ' ', del: '-', add: '+' })[o.op] + o.text);

test('diffLines finds edits, inserts and deletes, removed before added', () => {
  assert.deepEqual(ops(['a', 'b', 'c', 'd'], ['a', 'B', 'c', 'e', 'd']), [' a', '-b', '+B', ' c', '+e', ' d']);
  assert.deepEqual(ops(['a', 'b'], []), ['-a', '-b']);
  assert.deepEqual(ops([], ['x']), ['+x']);
  assert.deepEqual(ops(['same'], ['same']), [' same']);
});

test('diffLines keeps every line from both sides, in order', () => {
  const a = Array.from({ length: 300 }, (_, i) => `line ${i % 37}`);
  const b = a.filter((_, i) => i % 5).concat(['new end']);
  const d = diffLines(a, b);
  assert.deepEqual(d.filter(o => o.op !== 'add').map(o => o.text), a);
  assert.deepEqual(d.filter(o => o.op !== 'del').map(o => o.text), b);
});
