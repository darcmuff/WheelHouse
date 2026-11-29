// metricbox.test.js — v466: the Wheel facts box and the LEAP facts box share one metric-box layout
// (equal 5-column grid, all left-aligned, LEAP values at the Wheel's metric size).
const test=require('node:test');const assert=require('node:assert');
const{appJs,appCss}=require('./appsrc');
const JS=appJs(),CSS=appCss();
const noWs=s=>s.replace(/\s+/g,'');
const C=noWs(CSS);

test('both boxes carry the shared wl-mbox class', () => {
  assert.match(JS, /<div class="wl-facts wl-mbox">\$\{_f2\}\$\{_fCur\}/, 'Wheel facts box uses wl-mbox');
  assert.match(JS, /<div class="wl-facts lc-facts wl-mbox">/, 'LEAP facts box uses wl-mbox');
});

test('shared desktop grid: equal 5 columns, same padding and gap for Wheel and LEAP', () => {
  const m=C.match(/@media\(min-width:701px\)\{\.wc\.wl-facts\.wl-mbox,\.lcw\.lc-facts\.wl-mbox\{([^}]*)\}/);
  assert.ok(m, 'one shared desktop rule for both boxes');
  assert.match(m[1], /display:grid/);
  assert.match(m[1], /grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(m[1], /gap:/);
  assert.match(m[1], /padding:/);
  assert.match(C, /\.wl-mbox>\.wl-f,\.wl-mbox>\.wl-f:last-child:not\(:first-child\)\{text-align:left!important;[^}]*min-width:0/, 'every column left-aligned, last one too');
});

test('LEAP values, labels and sub-lines use the Wheel metric sizes', () => {
  assert.match(C, /\.wc\.wl-mbox>\.wl-f>b,\.lcw\.wl-mbox>\.wl-f>b\{[^}]*font-size:0\.95rem;font-weight:480/, 'one value size for both');
  assert.match(C, /\.wc\.wl-mbox>\.wl-f>span,\.lcw\.wl-mbox>\.wl-f>span\{[^}]*font-size:0\.78rem/, 'one label size for both');
  assert.match(C, /\.wc\.wl-mbox>\.wl-f>small,\.lcw\.wl-mbox>\.wl-f>small\{[^}]*font-size:0\.78rem[^}]*overflow-wrap:break-word/, 'one sub size; long sub-lines wrap in their column');
  assert.match(C, /\.wc\.wl-mbox>\.wl-cur>b\{font-weight:600\}/, 'Net P&L (now) stays semibold');
  // Wheel's own metric size is still 0.95rem, so parity holds
  assert.match(C, /\.wc\.wl-fb\{font-size:0\.95rem\}/);
});
