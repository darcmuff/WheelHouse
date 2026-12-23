// phonecarousel.test.js — v502 phone carousel: Home / Wheels / LEAPs as three mounted panes in one native
// scroll-snap track (#track), phones (<701px) only. Desktop (>=701px) never builds the track.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const { appJs, appCss } = require('./appsrc');
const { extractFn, extractConst } = require('./extract');

const ROOT = path.join(__dirname, '../app');
const JS = appJs(), CSS = appCss();

function mime(fp) {
  if (fp.endsWith('.html')) return 'text/html; charset=utf-8';
  if (fp.endsWith('.css')) return 'text/css; charset=utf-8';
  if (fp.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (fp.endsWith('.svg')) return 'image/svg+xml';
  if (fp.endsWith('.png')) return 'image/png';
  if (fp.endsWith('.woff2')) return 'font/woff2';
  if (fp.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}
function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let url = decodeURIComponent((req.url || '/').split('?')[0]);
      if (url === '/demo' || url === '/app' || url === '/app/' || url === '/') url = '/index.html';
      const fp = path.normalize(path.join(ROOT, url.replace(/^\//, '')));
      if (!fp.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(fp, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': mime(fp) });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}
const AD_BLOCK = /ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/;

async function withPage(viewport, fn) {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const phone = viewport.width < 701;
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: phone, isMobile: phone });
    await ctx.route(AD_BLOCK, r => r.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.wc, .leap-card, .v2-home', { timeout: 20000 });
    // Locally the quote proxy is absent, so drop the boot overlay the way a finished quote fetch does.
    await page.evaluate(() => { const l = document.getElementById('loading-overlay'); if (l) l.style.display = 'none'; });
    // let the boot renders (demo quotes fetch → render) finish: wait until the content stops changing for 1500ms
    await page.evaluate(() => new Promise(res => {
      let t = setTimeout(done, 1500); const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, 1500); });
      function done() { mo.disconnect(); res(); }
      mo.observe(document.getElementById('content'), { childList: true, subtree: true });
      setTimeout(done, 8000);
    }));
    const cdp = phone ? await ctx.newCDPSession(page) : null;
    await fn({ page, ctx, cdp, errors });
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
}
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
async function swipe(page, cdp, from, to, opts = {}) {
  const y = 450, n = 12;
  await touch(cdp, 'touchStart', from, y);
  for (let i = 1; i <= n; i++) {
    await touch(cdp, 'touchMove', from + (to - from) * i / n, y);
    await page.waitForTimeout(16);
    if (opts.mid && i === 6) await opts.mid();
  }
  await touch(cdp, opts.cancel ? 'touchCancel' : 'touchEnd');
  await page.waitForTimeout(opts.wait || 700);
}
const state = page => page.evaluate(() => {
  const t = document.getElementById('track');
  return {
    sl: t ? Math.round(t.scrollLeft) : null,
    view: (document.querySelector('#tabbar .nav-item.active') || {}).dataset?.view,
    queued: window.otCarousel.state.queued,
    tops: [...document.querySelectorAll('#track>.pane')].map(p => Math.round(p.scrollTop))
  };
});

// ── static ──
test('legacy preview-clone swipe is gone from app.js and app.css', () => {
  for (const s of ['phoneSwipe', 'swipe-peek', 'swipe-lock', 'swipe-drag', 'swipe-anim', '_phoneSwipeScroll'])
    assert.ok(!JS.includes(s) && !CSS.includes(s), s + ' still present');
  assert.ok(!/touch-action:\s*pan-y/.test(CSS), 'touch-action:pan-y would block native horizontal panning');
});

test('carousel CSS (scroll-snap, #track, .pane) lives only inside @media(max-width:700px)', () => {
  // walk the stylesheet, tracking the enclosing @media prelude for every rule
  const stack = [];
  let i = 0, prelude = '', found = 0;
  while (i < CSS.length) {
    const ch = CSS[i];
    if (ch === '/' && CSS[i + 1] === '*') { i = CSS.indexOf('*/', i + 2) + 2; continue; }
    if (ch === '{') { stack.push(prelude.trim()); prelude = ''; i++; continue; }
    if (ch === '}') { stack.pop(); prelude = ''; i++; continue; }
    if (ch === ';') { prelude = ''; i++; continue; }
    prelude += ch; i++;
    const inner = stack[stack.length - 1] || '';
    if (/scroll-snap|#track|\.pane\b/.test(prelude) && !/^@media/.test(prelude)) {
      found++;
      const media = stack.filter(s => s.startsWith('@media'));
      assert.ok(media.some(m => /max-width:\s*700px/.test(m)), `outside the phone media query: "${(inner + ' ' + prelude).slice(0, 80)}"`);
      prelude = '';
    }
  }
  assert.ok(found >= 3, 'carousel rules found');
  const block = CSS.slice(CSS.indexOf('#track{'), CSS.indexOf('body.pc-lock #track>.pane'));
  assert.match(block, /scroll-snap-type:x mandatory/);
  assert.match(block, /scroll-snap-stop:always/);
  assert.match(block, /overscroll-behavior-x:contain/);
  assert.match(block, /overscroll-behavior-y:contain/);
  assert.match(block, /scroll-behavior:auto/);
  assert.ok(!/transform|filter|contain:|will-change|z-index/.test(block.replace(/overscroll-behavior-[xy]:contain/g, '')), 'no containing-block / stacking props on #track or .pane');
});

test('x-pixel.js is untouched', () => {
  const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'x-pixel.js'))).digest('hex');
  assert.equal(h, '441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed');
});

test('paneIndexFromScroll rounds to the nearest pane and clamps', () => {
  const f = new Function(extractConst('PHONE_PANES') + extractFn('paneIndexFromScroll') + '; return paneIndexFromScroll;')(); // v518+: default k = PHONE_PANES.length (4 panes)
  assert.equal(f(0, 390), 0);
  assert.equal(f(194, 390), 0);
  assert.equal(f(196, 390), 1);
  assert.equal(f(780, 390), 2);
  assert.equal(f(5000, 390), 3); // 4 panes: clamps to Spreads (index 3), not LEAPs
  assert.equal(f(-40, 390), 0);
  assert.equal(f(100, 0), -1); // no width yet: never commit a tab
});

// ── phone 390 ──
test('390 /demo: banner + #content + 4-item tab bar fit the 100dvh shell, no overflow, no dup ids, no $NaN', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, errors }) => {
    const r = await page.evaluate(() => {
      const ids = {};
      document.querySelectorAll('[id]').forEach(e => { if (!e.closest('svg')) ids[e.id] = (ids[e.id] || 0) + 1; });
      const rect = id => document.getElementById(id).getBoundingClientRect();
      const tabs = [...document.querySelectorAll('#tabbar .nav-item')].filter(el => el.offsetParent && getComputedStyle(el).display !== 'none').map(el => el.innerText.trim());
      return {
        mode: document.getElementById('content').dataset.mode,
        panes: [...document.querySelectorAll('#track>.pane')].map(p => p.dataset.pane),
        filled: [...document.querySelectorAll('#track>.pane')].map(p => p.children.length > 0),
        dups: Object.entries(ids).filter(([, n]) => n > 1).map(([k]) => k),
        banner: rect('demo-banner'), content: rect('content'), tab: rect('tabbar'),
        ih: innerHeight, docH: document.documentElement.scrollHeight, bodyH: document.body.scrollHeight,
        overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth,
        tabs, nan: (document.body.innerText.match(/\$NaN/g) || []).length,
        sl: document.getElementById('track').scrollLeft, w: document.getElementById('track').clientWidth
      };
    });
    assert.equal(r.mode, 'phone');
    assert.deepEqual(r.panes, ['dash', 'positions', 'options', 'spreads']);
    assert.deepEqual(r.filled, [true, true, true, true], 'all four panes mounted');
    assert.deepEqual(r.dups, [], 'duplicate ids: ' + r.dups.join(','));
    assert.equal(Math.round(r.banner.top), 0);
    assert.ok(r.content.top >= r.banner.bottom - 1, 'content below the trial banner');
    assert.equal(Math.round(r.content.bottom), r.ih, 'content fills to the bottom of the shell');
    assert.equal(Math.round(r.tab.bottom), r.ih, 'tab bar pinned to the bottom');
    assert.equal(r.docH, r.ih, 'document does not scroll; panes do');
    assert.equal(r.bodyH, r.ih);
    assert.equal(r.overflow, 0);
    assert.deepEqual(r.tabs, ['Home', 'Wheels', 'LEAPs', 'Spreads']);
    assert.equal(r.nan, 0);
    assert.equal(r.sl, r.w, 'lands on Wheels (pane 2)');
    assert.deepEqual(errors, []);
  });
});

test('390: swipe forward and back Home <-> Wheels <-> LEAPs; each pane keeps its own vertical scroll, no DOM swap', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, cdp, errors }) => {
    await page.evaluate(() => {
      const ps = [...document.querySelectorAll('#track>.pane')];
      ps[0].scrollTop = 200; ps[1].scrollTop = 300; ps[2].scrollTop = 500;
      ps.forEach(p => { p.firstElementChild._keep = 1; });
    });
    const tops0 = (await state(page)).tops;
    assert.ok(tops0[1] > 0 && tops0[2] > 0, 'panes are tall enough to scroll');
    const steps = [[330, 40, 780, 'options'], [60, 350, 390, 'positions'], [60, 350, 0, 'dash'], [330, 40, 390, 'positions'], [330, 40, 780, 'options']];
    for (const [a, b, sl, v] of steps) {
      await swipe(page, cdp, a, b);
      const s = await state(page);
      assert.equal(s.sl, sl, `scrollLeft after swipe to ${v}`);
      assert.equal(s.view, v);
      assert.deepEqual(s.tops, tops0, 'per-pane scrollTop preserved');
    }
    const kept = await page.evaluate(() => [...document.querySelectorAll('#track>.pane')].every(p => p.firstElementChild._keep === 1));
    assert.ok(kept, 'swipes never re-render or swap pane DOM');
    const saved = await page.evaluate(() => localStorage.getItem('wh-view'));
    assert.equal(saved, 'options');
    assert.deepEqual(errors, []);
  });
});

test('390: render() during a drag is queued and flushed on settle without moving any scroll', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, cdp, errors }) => {
    await page.evaluate(() => {
      const ps = [...document.querySelectorAll('#track>.pane')];
      ps[1].scrollTop = 400; ps[2].scrollTop = 250;
      ps.forEach(p => { p.firstElementChild._keep = 1; });
    });
    const tops0 = (await state(page)).tops;
    let mid;
    await swipe(page, cdp, 330, 40, { mid: async () => {
      mid = await page.evaluate(() => { window.otCarousel.render(); return { q: window.otCarousel.state.queued, kept: document.querySelector('#track>.pane[data-pane="positions"]').firstElementChild._keep === 1 }; });
    } });
    assert.deepEqual(mid, { q: true, kept: true }, 'render held mid-drag');
    const s = await state(page);
    assert.equal(s.queued, false, 'flushed on settle');
    assert.equal(s.sl, 780);
    assert.deepEqual(s.tops, tops0, 'scroll positions untouched by the flushed render');
    const fresh = await page.evaluate(() => [...document.querySelectorAll('#track>.pane')].every(p => p.firstElementChild._keep !== 1));
    assert.ok(fresh, 'the queued render did run');
    assert.deepEqual(errors, []);
  });
});

test('390: cancel paths (touchcancel, pointercancel) and the 700ms safety timeout always flush the queue', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, cdp, errors }) => {
    // native touchcancel mid-drag
    await swipe(page, cdp, 330, 120, { cancel: true, mid: async () => { await page.evaluate(() => window.otCarousel.render()); } });
    let s = await state(page);
    assert.equal(s.queued, false, 'touchcancel flushes');
    assert.ok([390, 780].includes(s.sl), 'track rests on a pane: ' + s.sl);
    // synthetic pointercancel: finger down, track moved, render queued, gesture cancelled
    const viaCancel = await page.evaluate(async () => {
      const t = document.getElementById('track');
      t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
      t.scrollLeft += t.scrollLeft > t.clientWidth * 1.5 ? -250 : 250;
      await new Promise(r => setTimeout(r, 40));
      window.otCarousel.render();
      const q1 = window.otCarousel.state.queued;
      document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }));
      await new Promise(r => setTimeout(r, 400));
      return { q1, q2: window.otCarousel.state.queued, down: window.otCarousel.state.down, rest: t.scrollLeft % t.clientWidth };
    });
    assert.deepEqual(viaCancel, { q1: true, q2: false, down: false, rest: 0 });
    // lost gesture: no up/cancel ever arrives — the safety timeout releases render() (quote polls)
    const viaTimeout = await page.evaluate(async () => {
      const t = document.getElementById('track');
      t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
      t.scrollLeft += t.scrollLeft > t.clientWidth * 1.5 ? -250 : 250;
      await new Promise(r => setTimeout(r, 40));
      window.otCarousel.render();
      const q1 = window.otCarousel.state.queued;
      await new Promise(r => setTimeout(r, 400));
      const q2 = window.otCarousel.state.queued;
      await new Promise(r => setTimeout(r, 500));
      return { q1, q2, q3: window.otCarousel.state.queued, down: window.otCarousel.state.down };
    });
    assert.deepEqual(viaTimeout, { q1: true, q2: true, q3: false, down: false });
    assert.deepEqual(errors, []);
  });
});

test('390: tab taps scroll smoothly to the pane; a touch during the scroll cancels the index lock', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, errors }) => {
    await page.click('#tabbar .nav-item[data-view="options"]');
    await page.waitForTimeout(900);
    let s = await state(page);
    assert.equal(s.sl, 780); assert.equal(s.view, 'options');
    await page.click('#tabbar .nav-item[data-view="dash"]');
    await page.waitForTimeout(900);
    s = await state(page);
    assert.equal(s.sl, 0); assert.equal(s.view, 'dash');
    const r = await page.evaluate(async () => {
      const t = document.getElementById('track');
      document.querySelector('#tabbar .nav-item[data-view="options"]').click();
      const locked = window.otCarousel.state.lock;
      await new Promise(r => setTimeout(r, 30));
      t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
      const after = window.otCarousel.state.lock;
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      return { locked, after };
    });
    assert.equal(r.locked, 2, 'tab tap sets the lock');
    assert.equal(r.after, -1, 'touch cancels it');
    await page.waitForTimeout(900);
    // programmatic switchView (not a tab tap) jumps instantly
    const jump = await page.evaluate(() => { switchView('positions'); return Math.round(document.getElementById('track').scrollLeft); });
    assert.equal(jump, 390);
    assert.deepEqual(errors, []);
  });
});

test('390: sort dropdowns work independently on Wheels and LEAPs', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, errors }) => {
    const r = await page.evaluate(async () => {
      const shown = () => [...document.querySelectorAll('.sort-dropdown')].map(d => (d.closest('.pane') || {}).dataset?.pane + ':' + (d.style.display === 'block'));
      const btn = pane => document.querySelector(`#track>.pane[data-pane="${pane}"] .sort-dropdown`).parentElement.querySelector('button');
      btn('options').click();
      const a = shown();
      btn('positions').click();
      const b = shown();
      document.body.click();
      const c = shown();
      return { a, b, c };
    });
    assert.deepEqual(r.a, ['positions:false', 'options:true']);
    assert.deepEqual(r.b, ['positions:true', 'options:false']);
    assert.deepEqual(r.c, ['positions:false', 'options:false']);
    assert.deepEqual(errors, []);
  });
});

test('390: Home chart sized from its pane; fullscreen chart stays viewport-fixed and locks the track', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, errors }) => {
    const r = await page.evaluate(async () => {
      const svg = document.querySelector('#track>.pane[data-pane="dash"] #pnl-curve svg');
      const w0 = svg.getAttribute('width'), bw = svg.getBoundingClientRect().width, pw = svg.closest('.pane').clientWidth;
      switchView('dash');
      togglePnlFull(true);
      await new Promise(r => setTimeout(r, 50));
      const full = document.getElementById('pnl-curve').getBoundingClientRect();
      const ox = getComputedStyle(document.getElementById('track')).overflowX;
      togglePnlFull(false);
      await new Promise(r => setTimeout(r, 50));
      const ox2 = getComputedStyle(document.getElementById('track')).overflowX;
      const w1 = document.querySelector('#pnl-curve svg').getAttribute('width');
      return { w0, w1, bw, pw, full: [full.left, full.top, full.width, full.height], ox, ox2, ih: innerHeight };
    });
    assert.equal(r.w0, '600'); assert.equal(r.w1, '600', 'no resize after settle/redraw');
    assert.ok(r.bw <= r.pw, 'chart fits its pane');
    assert.deepEqual(r.full, [0, 0, 390, r.ih], 'fullscreen covers the viewport');
    assert.equal(r.ox, 'hidden', 'track pan locked while fullscreen');
    assert.equal(r.ox2, 'auto');
    assert.deepEqual(errors, []);
  });
});

test('crossing the breakpoint rebuilds the right mode (390 -> 1280 -> 390)', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, errors }) => {
    await page.evaluate(() => switchView('options'));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(400);
    const d = await page.evaluate(() => ({ mode: document.getElementById('content').dataset.mode, track: !!document.getElementById('track'), panes: document.querySelectorAll('.pane').length, leaps: document.querySelectorAll('#content .leap-card').length }));
    assert.deepEqual({ ...d, leaps: d.leaps > 0 }, { mode: 'desk', track: false, panes: 0, leaps: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    const p = await page.evaluate(() => ({ mode: document.getElementById('content').dataset.mode, panes: document.querySelectorAll('#track>.pane').length, sl: Math.round(document.getElementById('track').scrollLeft) }));
    assert.deepEqual(p, { mode: 'phone', panes: 4, sl: 780 });
    assert.deepEqual(errors, []);
  });
});

// ── desktop 1280 ──
test('1280: data-mode="desk", no #track, no panes, page scrolls as before', async () => {
  await withPage({ width: 1280, height: 900 }, async ({ page, errors }) => {
    for (const v of ['dash', 'positions', 'options', 'log']) {
      const r = await page.evaluate(v => {
        switchView(v);
        const c = document.getElementById('content'), cs = getComputedStyle(c), bs = getComputedStyle(document.body);
        return {
          mode: c.dataset.mode, track: !!document.getElementById('track'), panes: document.querySelectorAll('.pane,[data-pane]').length,
          bodyOverflowY: bs.overflowY, bodyDisplay: bs.display, padL: cs.paddingLeft, scrolls: document.documentElement.scrollHeight > innerHeight,
          topnav: getComputedStyle(document.getElementById('topnav')).position, tabbar: getComputedStyle(document.getElementById('tabbar')).display,
          sortIds: document.querySelectorAll('#sort-dropdown,#leap-sort-dropdown').length,
          nan: (document.body.innerText.match(/\$NaN/g) || []).length
        };
      }, v);
      assert.equal(r.mode, 'desk', v); assert.equal(r.track, false, v); assert.equal(r.panes, 0, v);
      assert.notEqual(r.bodyOverflowY, 'hidden', v); assert.equal(r.bodyDisplay, 'block', v);
      assert.equal(r.padL, '28px', v); assert.equal(r.topnav, 'sticky', v); assert.equal(r.tabbar, 'none', v);
      assert.ok(r.sortIds <= 1, v + ' one sort menu in the DOM');
      assert.equal(r.nan, 0, v);
      if (v !== 'log') assert.ok(r.scrolls, v + ' window still scrolls');
    }
    assert.deepEqual(errors, []);
  });
});
