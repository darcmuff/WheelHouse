// v498: desktop collapsed LEAP / Wheel headers use a per-row 5-column grid so
// Net P&L is centred in that row's own gap (max-content left/right, 1fr spacers).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { appCss } = require('./appsrc');
const CSS = appCss();

test('desktop collapsed LEAP and Wheel headers centre Net P&L in each row\'s own gap, with tabular-nums and a consistent CLOSED/EXPIRED min-width', () => {
  const leap = CSS.match(/\.lcw\.lc-mini-bar>\.lc-h,\s*\.wc\.rot-mini-bar>\.lc-h\{[\s\S]*?grid-template-columns:\s*max-content\s+1fr\s+max-content\s+1fr\s+max-content/);
  assert.ok(leap, 'desktop collapsed per-row 5-column grid missing');
  assert.match(CSS, /@media\(min-width:701px\)\{[\s\S]*?\.lcw\.lc-mini-bar>\.lc-h,\s*\.wc\.rot-mini-bar>\.lc-h\{[\s\S]*?display:\s*grid/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-now,[\s\S]*?grid-column:\s*3/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-right,[\s\S]*?grid-column:\s*5/);
  assert.match(CSS, /\.lcw>\.lc-h \.lc-h-now b\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(CSS, /\.lcw \.leap-badge\.cl\{[^}]*min-width:\s*[\d.]+rem/);
  assert.doesNotMatch(CSS, /@media\(max-width:700px\)\{[\s\S]*?lc-mini-bar>\.lc-h\{[^}]*display:\s*grid/);
  assert.doesNotMatch(CSS, /--lc-h-left|--wc-h-left|--lc-h-right|--wc-h-right/);
  assert.match(CSS, /@media\(min-width:701px\)\s*and\s*\(max-width:1024px\)\{[\s\S]*?lc-dte-cue/);
  const app = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  assert.match(app, /function leapFitNarrowLeft\(/);
  assert.doesNotMatch(app, /function sizeCollapsedHeaderTracks\(/);
  assert.match(app, /lc-dte-days/);
  assert.match(app, /lc-dte-cue/);
});
