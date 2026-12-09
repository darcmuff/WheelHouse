// metricbox.test.js — v466/v467: the Wheel facts box and the LEAP facts box share one metric-box layout
// (equal 5-column grid, all left-aligned, LEAP values at the Wheel's metric size).
const test=require('node:test');const assert=require('node:assert');
const{appJs,appCss}=require('./appsrc');
const JS=appJs(),CSS=appCss();
const noWs=s=>s.replace(/\s+/g,'');
const C=noWs(CSS);

test('both boxes carry the shared wl-mbox class', () => {
  assert.match(JS, /<div class="wl-facts wl-mbox">\$\{_f2\}\$\{_pair\?_fTs:\'\'\}\$\{_fPrem\}\$\{_fCur\}/, 'Wheel facts box uses wl-mbox');
  assert.match(JS, /<div class="wl-facts lc-facts wl-mbox">/, 'LEAP facts box uses wl-mbox');
});

test('shared desktop grid (v467): content-sized columns spread space-between, tops aligned, same padding and gap for Wheel and LEAP', () => {
  const m=C.match(/@media\(min-width:701px\)\{\.wc\.wl-facts\.wl-mbox,\.lcw\.lc-facts\.wl-mbox\{([^}]*)\}/);
  assert.ok(m, 'one shared desktop rule for both boxes');
  assert.match(m[1], /display:grid/);
  assert.match(m[1], /grid-template-columns:repeat\(5,minmax\(0,max-content\)\)/, 'columns hug their content, no 209px empty tracks');
  assert.doesNotMatch(m[1], /1fr/, 'no equal-fraction tracks');
  assert.match(m[1], /justify-content:space-between/, 'leftover width becomes equal gaps between columns');
  assert.match(m[1], /align-items:start/, 'column tops line up');
  assert.match(m[1], /gap:0\.875rem2rem/, 'minimum column gap 2rem');
  assert.match(m[1], /padding:1\.125rem1\.375rem/, 'same inset as v466 so both boxes share left/right edges');
  assert.match(C, /\.wl-mbox>\.wl-f,\.wl-mbox>\.wl-f:last-child:not\(:first-child\)\{text-align:left!important;[^}]*min-width:0/, 'every column left-aligned, last one too');
});

test('v477: the roll/chain sub-line is gone from the metric box (it lives in the header now)', () => {
  assert.doesNotMatch(C, /wl-chain-cap/);
  assert.doesNotMatch(JS, /wl-chain-cap/);
});

test('LEAP values, labels and sub-lines use the Wheel metric sizes', () => {
  assert.match(C, /\.wc\.wl-mbox>\.wl-f>b,\.lcw\.wl-mbox>\.wl-f>b\{[^}]*font-size:0\.95rem;font-weight:480/, 'one value size for both');
  assert.match(C, /\.wc\.wl-mbox>\.wl-f>span,\.lcw\.wl-mbox>\.wl-f>span\{[^}]*font-size:0\.78rem/, 'one label size for both');
  assert.match(C, /\.wc\.wl-mbox>\.wl-f>small,\.lcw\.wl-mbox>\.wl-f>small\{[^}]*font-size:0\.78rem[^}]*overflow-wrap:break-word/, 'one sub size; long sub-lines wrap in their column');
  assert.match(C, /\.wc\.wl-mbox>\.wl-cur>b\{font-weight:600\}/, 'Net P&L (now) stays semibold');
  // Wheel's own metric size is still 0.95rem, so parity holds
  assert.match(C, /\.wc\.wl-fb\{font-size:0\.95rem\}/);
});

test('phone (v467): Wheel and LEAP boxes sit 8px in from the card edge and share the sub-line size', () => {
  const m=C.match(/@media\(max-width:700px\)\{\.wc\.wl-facts\.wl-mbox\{margin-inline:calc\(8px-0\.65rem\)\}([^}]*\}){1}/);
  assert.ok(m, 'Wheel box cancels the extra 0.65rem body inset so both boxes share the LEAP 8px edges');
});
