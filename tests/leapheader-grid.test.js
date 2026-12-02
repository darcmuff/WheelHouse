// v499: desktop collapsed LEAP / Wheel headers use a 5-column grid whose
// tracks are JS-measured separately for open vs closed+expired groups, so
// Net P&L is ruler-straight within a group and centred in that group's gap.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { appCss } = require('./appsrc');
const CSS = appCss();

test('desktop collapsed LEAP and Wheel headers use separate open/closed 5-column tracks, with tabular-nums and a consistent CLOSED/EXPIRED min-width', () => {
  const openLeap = CSS.match(/\.lcw\.lc-mini-bar\.lc-open>\.lc-h\{\s*grid-template-columns:var\(--lc-open-left,max-content\)\s+1fr\s+var\(--lc-open-pnl,max-content\)\s+1fr\s+var\(--lc-open-right,max-content\);\s*}/);
  const closedLeap = CSS.match(/\.lcw\.lc-mini-bar\.lc-closed>\.lc-h\{\s*grid-template-columns:var\(--lc-closed-left,max-content\)\s+1fr\s+var\(--lc-closed-pnl,max-content\)\s+1fr\s+var\(--lc-closed-right,max-content\);\s*}/);
  const openWheel = CSS.match(/\.wc\.rot-mini-bar\.rot-open>\.lc-h\{\s*grid-template-columns:var\(--wc-open-left,max-content\)\s+1fr\s+var\(--wc-open-pnl,max-content\)\s+1fr\s+var\(--wc-open-right,max-content\);\s*}/);
  const closedWheel = CSS.match(/\.wc\.rot-mini-bar\.rot-closed>\.lc-h\{\s*grid-template-columns:var\(--wc-closed-left,max-content\)\s+1fr\s+var\(--wc-closed-pnl,max-content\)\s+1fr\s+var\(--wc-closed-right,max-content\);\s*}/);
  assert.ok(openLeap, 'desktop collapsed open-LEAP 5-column grid missing');
  assert.ok(closedLeap, 'desktop collapsed closed-LEAP 5-column grid missing');
  assert.ok(openWheel, 'desktop collapsed open-Wheel 5-column grid missing');
  assert.ok(closedWheel, 'desktop collapsed closed-Wheel 5-column grid missing');
  assert.match(CSS, /@media\(min-width:701px\)\{[\s\S]*?\.lcw\.lc-mini-bar>\.lc-h,\s*\.wc\.rot-mini-bar>\.lc-h\{[\s\S]*?display:\s*grid/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-now,[\s\S]*?grid-column:\s*3/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-now,[\s\S]*?justify-self:\s*start/);
  assert.match(CSS, /\.lcw\.lc-mini-bar>\.lc-h>\.lc-h-right,[\s\S]*?grid-column:\s*5/);
  assert.match(CSS, /\.lcw>\.lc-h \.lc-h-now b\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(CSS, /\.lcw \.leap-badge\.cl\{[^}]*min-width:\s*[\d.]+rem/);
  assert.doesNotMatch(CSS, /@media\(max-width:700px\)\{[\s\S]*?lc-mini-bar>\.lc-h\{[^}]*display:\s*grid/);
  assert.doesNotMatch(CSS, /--lc-h-left|--wc-h-left|--lc-h-right|--wc-h-right/);
  assert.match(CSS, /@media\(min-width:701px\)\s*and\s*\(max-width:1024px\)\{[\s\S]*?lc-dte-cue/);
  const app = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  assert.match(app, /function sizeCollapsedHeaderTracks\(/);
  assert.match(app, /sizeCollapsedHeaderTracks\(\)/);
  assert.match(app, /--lc-open-left/);
  assert.match(app, /--lc-closed-pnl/);
  assert.match(app, /--wc-open-left/);
  assert.match(app, /--wc-closed-right/);
  assert.match(app, /function leapFitNarrowLeft\(/);
  assert.match(app, /lc-open':' lc-closed/);
  assert.match(app, /lc-dte-days/);
  assert.match(app, /lc-dte-cue/);
});
