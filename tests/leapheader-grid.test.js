// v497: desktop collapsed LEAP / Wheel headers use a 5-column grid so Net P&L is centred
// in the gap (1fr spacers) and still starts at the same x on every row. Left/right tracks
// are CSS vars sized to the widest row; theta/delta may ellipsis if the left meta cannot fit.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { appCss } = require('./appsrc');
const CSS = appCss();

test('desktop collapsed LEAP and Wheel headers centre Net P&L in a 5-column grid, with tabular-nums and a consistent CLOSED/EXPIRED min-width', () => {
  const leap = CSS.match(/\.lcw\.lc-mini-bar>\.lc-h\{grid-template-columns:(var\(--lc-h-left,minmax\(0,\s*[\d.]+rem\)\)\s+1fr\s+[\d.]+rem\s+1fr\s+var\(--lc-h-right,\s*[\d.]+rem\))\}/);
  const wheel = CSS.match(/\.wc\.rot-mini-bar>\.lc-h\{grid-template-columns:(var\(--wc-h-left,minmax\(0,\s*[\d.]+rem\)\)\s+1fr\s+[\d.]+rem\s+1fr\s+var\(--wc-h-right,\s*[\d.]+rem\))\}/);
  assert.ok(leap, 'desktop collapsed LEAP 5-column grid missing');
  assert.ok(wheel, 'desktop collapsed Wheel 5-column grid missing');
  assert.match(CSS, /@media\(min-width:701px\)\{[\s\S]*?\.lcw\.lc-mini-bar>\.lc-h,\s*\.wc\.rot-mini-bar>\.lc-h\{[\s\S]*?display:\s*grid/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-now,[\s\S]*?grid-column:\s*3/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-right,[\s\S]*?grid-column:\s*5/);
  assert.match(CSS, /\.lcw>\.lc-h \.lc-h-now b\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(CSS, /\.lcw \.leap-badge\.cl\{[^}]*min-width:\s*[\d.]+rem/);
  assert.match(CSS, /@media\(min-width:701px\)\{[\s\S]*?text-overflow:\s*ellipsis[\s\S]*?white-space:\s*nowrap/);
  assert.doesNotMatch(CSS, /@media\(max-width:700px\)\{[\s\S]*?lc-mini-bar>\.lc-h\{[^}]*display:\s*grid/);
  // Price / HOUSE / contracts must not be the shrinkable fallback — theta/delta (and Wheel strike text) are.
  assert.match(CSS, /\.lc-dte-wrap,[\s\S]*?\.lc-delta-wrap,[\s\S]*?text-overflow:\s*ellipsis/);
  assert.match(CSS, /\.lc-h-meta \.lc-spot,[\s\S]*?flex:\s*0 0 auto/);
  assert.match(CSS, /\.lc-h-meta \.lc-house,[\s\S]*?flex:\s*0 0 auto/);
  const app = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  assert.match(app, /function sizeCollapsedHeaderTracks\(/);
  assert.match(app, /sizeCollapsedHeaderTracks\(\)/);
});
