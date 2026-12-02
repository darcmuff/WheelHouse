// v495: desktop collapsed LEAP / Wheel headers use a 3-column grid so Net P&L starts at the same x.
const test = require('node:test');
const assert = require('node:assert/strict');
const { appCss } = require('./appsrc');
const CSS = appCss();

test('desktop collapsed LEAP and Wheel headers share a 3-column grid, tabular-nums, and a consistent CLOSED/EXPIRED min-width', () => {
  const leap = CSS.match(/\.lcw\.lc-mini-bar>\.lc-h\{grid-template-columns:(minmax\(0,\s*1fr\)\s+[\d.]+rem\s+[\d.]+rem)\}/);
  const wheel = CSS.match(/\.wc\.rot-mini-bar>\.lc-h\{grid-template-columns:(minmax\(0,\s*1fr\)\s+[\d.]+rem\s+[\d.]+rem)\}/);
  assert.ok(leap, 'desktop collapsed LEAP grid-template-columns missing');
  assert.ok(wheel, 'desktop collapsed Wheel grid-template-columns missing');
  assert.match(CSS, /@media\(min-width:701px\)\{[\s\S]*?\.lcw\.lc-mini-bar>\.lc-h,[\s\S]*?display:\s*grid/);
  assert.match(CSS, /\.lcw>\.lc-h \.lc-h-now b\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(CSS, /\.lcw \.leap-badge\.cl\{[^}]*min-width:\s*[\d.]+rem/);
  assert.match(CSS, /@media\(min-width:701px\)\{[\s\S]*?text-overflow:\s*ellipsis[\s\S]*?white-space:\s*nowrap/);
  assert.doesNotMatch(CSS, /@media\(max-width:700px\)\{[\s\S]*?lc-mini-bar>\.lc-h\{[^}]*display:\s*grid/);
});
