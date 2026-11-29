// leapedit.test.js — Edit/Close in a LEAP card header must not collapse the card.
const {appSrc} = require('./appsrc');
const assert = require('node:assert/strict');
const test = require('node:test');
const SRC = appSrc();

test('LEAP header Edit and Close stop the click from bubbling to toggleLeapExpand (same as wheel cards)', () => {
  const m = SRC.match(/function leapHeaderRightHtml\([\s\S]*?^function /m);
  assert.ok(m, 'leapHeaderRightHtml is present');
  const fn = m[0];
  assert.match(fn, /class="card-acts-inline" onclick="event\.stopPropagation\(\)"/);
  assert.match(fn, /openLeapEdit\(/);
  assert.match(fn, /openOptClose\(/);
});
