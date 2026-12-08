// editoutside.test.js — v503: tap/click anywhere outside an open edit box (.mb modal backdrop) closes it, same as
// Cancel/✕ (discard, no save). Closes only when the press started AND ended on the backdrop with little movement.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { appJs } = require('./appsrc');
const { extractFn } = require('./extract');

const ROOT = path.join(__dirname, '../app');
const JS = appJs();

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
    page.on('dialog', d => d.dismiss().catch(() => {}));
    await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.wc, .leap-card, .v2-home', { timeout: 20000 });
    await page.evaluate(() => { const l = document.getElementById('loading-overlay'); if (l) l.style.display = 'none'; });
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
async function swipe(page, cdp, from, to, y = 450) {
  const n = 12;
  await touch(cdp, 'touchStart', from, y);
  for (let i = 1; i <= n; i++) { await touch(cdp, 'touchMove', from + (to - from) * i / n, y); await page.waitForTimeout(16); }
  await touch(cdp, 'touchEnd');
  await page.waitForTimeout(800);
}
const openModals = page => page.evaluate(() => [...document.querySelectorAll('.mb.open')].map(m => m.id));
// a point on the open modal's backdrop (outside its .mbox panel)
const backdropPoint = page => page.evaluate(() => {
  const mb = document.querySelector('.mb.open'); if (!mb) return null;
  const box = mb.querySelector('.mbox').getBoundingClientRect(), mr = mb.getBoundingClientRect();
  const c = [[innerWidth / 2, (box.top + mr.top) / 2], [innerWidth / 2, (box.bottom + mr.bottom) / 2],
    [(box.left + mr.left) / 2, innerHeight / 2], [(box.right + mr.right) / 2, innerHeight / 2]];
  for (const [x, y] of c) if (document.elementFromPoint(x, y) === mb) return { x, y };
  return null;
});
const panelPoint = page => page.evaluate(() => {
  const t = document.querySelector('.mb.open .mtitle'); const r = t.getBoundingClientRect();
  return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2 };
});
async function tap(page, phone, pt) { if (phone) await page.touchscreen.tap(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(250); }
// demo data as stored (debounced save → give it a moment)
async function demoData(page) {
  await page.waitForTimeout(400);
  return page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^optrack-demo:/.test(k) && !/view|pref/i.test(k)) o[k] = localStorage.getItem(k); } return JSON.stringify(o); });
}
// every visible Edit / ••• button that opens an edit modal, one per distinct opener
// Every Edit button that opens an edit modal and can actually be tapped where it is (on screen, nothing painted
// over it). Phones: the wheel-card Edit sits in the ⋯ menu, so open that menu first when no Edit is reachable.
async function editButtons(page, phone) {
  const scan = () => page.evaluate(() => {
    const seen = new Set(), out = [];
    for (const el of document.querySelectorAll('button[onclick]')) {
      const oc = (el.getAttribute('onclick') || '').replace(/;?\s*event\.stopPropagation\(\)/g, '').replace(/^;/, '');
      const m = oc.match(/^(openEditTrade|openEditWheel|openLeapEdit|openPmccLegEdit|openOptEdit)\('([^']+)'\)$/);
      if (!m || seen.has(m[1])) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 80 && r.bottom < innerHeight - 80)) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!(hit === el || el.contains(hit))) continue;
      seen.add(m[1]);
      out.push({ fn: m[1], call: oc, x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    return out;
  });
  let out = await scan();
  if (phone && !out.some(b => b.fn === 'openEditWheel')) {
    const opened = await page.evaluate(() => {
      const pane = [...document.querySelectorAll('#track>.pane')].find(p => Math.abs(p.getBoundingClientRect().left) < 2);
      const d = pane && [...pane.querySelectorAll('details.card-more')].find(d => [...d.querySelectorAll('button')].some(b => /openEditWheel/.test(b.getAttribute('onclick') || '')));
      if (!d) return false;
      d.scrollIntoView({ block: 'center' });
      d.open = true;
      return true;
    });
    if (opened) { await page.waitForTimeout(200); out = out.concat((await scan()).filter(b => b.fn === 'openEditWheel')); }
  }
  return out;
}

// ── static ──
test('one shared outside-tap helper replaces the old per-modal backdrop click; Escape unchanged', () => {
  assert.match(JS, /function bindEditOutsideClose\(/);
  assert.equal((JS.match(/bindEditOutsideClose\(\);/g) || []).length, 1, 'bound once');
  assert.ok(!/querySelectorAll\('\.mb'\)\.forEach\(el=>\{el\.addEventListener\('click'/.test(JS), 'old backdrop click removed');
  assert.match(JS, /keydown',e=>\{if\(e\.key==='Escape'\)document\.querySelectorAll\('\.mb\.open'\)/);
});

test('helper: closes only when down AND up are on the backdrop and movement is small', () => {
  const src = ['editOutsideIsBackdrop', 'editOutsideDown', 'editOutsideUp', 'editOutsideCancel', 'editOutsideClick'].map(extractFn).join('\n');
  const run = (steps) => {
    const closed = [];
    const f = new Function('closeModal', 'const EDIT_OUTSIDE_MOVE=10;let _eoDown=null;\n' + src + '\nreturn {editOutsideDown,editOutsideUp,editOutsideCancel,editOutsideClick};')(id => closed.push(id));
    const backdrop = { id: 'mTrade', classList: { contains: c => c === 'mb' || c === 'open' } };
    const panel = { id: 'tf-ticker', classList: { contains: () => false } };
    const T = { backdrop, panel };
    for (const [ev, tgt, x, y] of steps) f[ev]({ target: T[tgt], clientX: x, clientY: y, button: 0, preventDefault() {}, stopPropagation() {} });
    return closed;
  };
  assert.deepEqual(run([['editOutsideDown', 'backdrop', 5, 5], ['editOutsideUp', 'backdrop', 6, 5], ['editOutsideClick', 'backdrop', 6, 5]]), ['mTrade'], 'tap on backdrop closes');
  assert.deepEqual(run([['editOutsideDown', 'panel', 200, 300], ['editOutsideUp', 'panel', 200, 300], ['editOutsideClick', 'panel', 200, 300]]), [], 'tap inside stays open');
  assert.deepEqual(run([['editOutsideDown', 'panel', 200, 300], ['editOutsideUp', 'backdrop', 5, 5], ['editOutsideClick', 'backdrop', 5, 5]]), [], 'drag from inside to outside stays open');
  assert.deepEqual(run([['editOutsideDown', 'backdrop', 5, 5], ['editOutsideUp', 'panel', 200, 300], ['editOutsideClick', 'backdrop', 5, 5]]), [], 'drag from outside to inside stays open');
  assert.deepEqual(run([['editOutsideDown', 'backdrop', 300, 5], ['editOutsideUp', 'backdrop', 60, 5], ['editOutsideClick', 'backdrop', 60, 5]]), [], 'swipe on backdrop stays open');
  assert.deepEqual(run([['editOutsideDown', 'backdrop', 5, 5], ['editOutsideCancel'], ['editOutsideClick', 'backdrop', 5, 5]]), [], 'cancelled gesture never closes');
});

// ── browser ──
for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  const phone = vp.width < 701;
  test(`${vp.width}: Edit opens; tap inside stays open; tap outside closes with no save; Edit opens again`, async () => {
    await withPage(vp, async ({ page, errors }) => {
      const btns = await editButtons(page, phone);
      assert.ok(btns.length >= 1, 'at least one visible Edit button');
      for (const b of btns) {
        const before = await demoData(page);
        await tap(page, phone, b); // real tap on the Edit button
        let open = await openModals(page);
        assert.equal(open.length, 1, `${b.fn}: Edit opens one modal (got ${open})`);
        const id = open[0];
        assert.ok(['mTrade', 'mWheel', 'mLeap', 'mLeapLots', 'mPmccLeg', 'mOpt'].includes(id), `${b.fn} opened ${id}`);
        // type something, then tap inside → stays open
        const field = await page.evaluate(id => { const el = [...document.querySelectorAll(`#${id} input[type=text], #${id} textarea`)].find(e => e.offsetParent); return el ? el.id || null : null; }, id);
        if (field) await page.fill('#' + field, 'ZZTEST');
        await tap(page, phone, await panelPoint(page));
        assert.deepEqual(await openModals(page), [id], `${id}: tap inside keeps it open`);
        // tap outside → closes
        const bp = await backdropPoint(page);
        assert.ok(bp, `${id}: backdrop reachable`);
        await tap(page, phone, bp);
        assert.deepEqual(await openModals(page), [], `${id}: tap outside closes`);
        assert.equal(await demoData(page), before, `${id}: outside close saved nothing`);
        // Edit still opens, and the typed change was discarded
        await tap(page, phone, b);
        open = await openModals(page);
        assert.deepEqual(open, [id], `${b.fn}: Edit opens again after an outside close`);
        if (field) assert.notEqual(await page.inputValue('#' + field), 'ZZTEST', `${id}: typed change discarded`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
      }
      assert.deepEqual(errors, []);
    });
  });

  test(`${vp.width}: drag from inside the panel to the backdrop, and a swipe across the backdrop, keep it open`, async () => {
    await withPage(vp, async ({ page, errors }) => {
      await page.evaluate(() => openEditTrade('dt14'));
      await page.waitForTimeout(250);
      assert.deepEqual(await openModals(page), ['mTrade']);
      const box = await page.evaluate(() => { const r = document.querySelector('#mTrade .mbox').getBoundingClientRect(); return { top: r.top, left: r.left }; });
      const bp = await backdropPoint(page);
      // text-selection style drag: down inside panel, up on backdrop
      await page.mouse.move(box.left + 120, box.top + 30); await page.mouse.down();
      await page.mouse.move(bp.x, bp.y, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
      assert.deepEqual(await openModals(page), ['mTrade'], 'drag inside→outside keeps it open');
      // reverse drag
      await page.mouse.move(bp.x, bp.y); await page.mouse.down();
      await page.mouse.move(box.left + 120, box.top + 30, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
      assert.deepEqual(await openModals(page), ['mTrade'], 'drag outside→inside keeps it open');
      // horizontal swipe on the backdrop
      await page.mouse.move(bp.x + 120, bp.y); await page.mouse.down();
      await page.mouse.move(bp.x - 120, bp.y, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(200);
      assert.deepEqual(await openModals(page), ['mTrade'], 'swipe on the backdrop keeps it open');
      // a real tap still closes
      await tap(page, phone, bp);
      assert.deepEqual(await openModals(page), [], 'tap on backdrop closes');
      assert.deepEqual(errors, []);
    });
  });
}

test('390: carousel swipes Home <-> Wheels <-> LEAPs still work; Edit opens on each pane; no modal left open', async () => {
  await withPage({ width: 390, height: 844 }, async ({ page, cdp, errors }) => {
    const st = () => page.evaluate(() => ({ sl: Math.round(document.getElementById('track').scrollLeft), view: (document.querySelector('#tabbar .nav-item.active') || {}).dataset?.view }));
    assert.equal((await st()).sl, 390);
    for (const [a, b, sl] of [[330, 40, 780], [60, 350, 390], [60, 350, 0], [330, 40, 390]]) {
      await swipe(page, cdp, a, b);
      assert.equal((await st()).sl, sl);
      assert.deepEqual(await openModals(page), [], 'swiping never opens a modal');
      const btns = await editButtons(page, true);
      if (!btns.length) continue;
      await tap(page, true, btns[0]);
      const open = await openModals(page);
      assert.equal(open.length, 1, `Edit on pane ${sl / 390} opens`);
      // a touch swipe across the backdrop does not close the modal
      const bp = await backdropPoint(page);
      await swipe(page, cdp, bp.x + 150, bp.x - 150, bp.y);
      assert.deepEqual(await openModals(page), open, 'touch swipe on the backdrop keeps the modal open');
      await tap(page, true, bp);
      assert.deepEqual(await openModals(page), [], 'touch tap on the backdrop closes');
      assert.equal((await st()).sl, sl, 'carousel position unchanged by the modal');
    }
    const tabs = await page.evaluate(() => [...document.querySelectorAll('#tabbar .nav-item')].filter(el => el.offsetParent && getComputedStyle(el).display !== 'none').map(el => el.innerText.trim()));
    assert.deepEqual(tabs, ['Home', 'Wheels', 'LEAPs']);
    assert.deepEqual(errors, []);
  });
});

test('1280: desktop stays data-mode="desk" with no track/panes', async () => {
  await withPage({ width: 1280, height: 800 }, async ({ page, errors }) => {
    const r = await page.evaluate(() => ({ mode: document.getElementById('content').dataset.mode, track: !!document.getElementById('track'), panes: document.querySelectorAll('.pane').length }));
    assert.equal(r.mode, 'desk'); assert.equal(r.track, false); assert.equal(r.panes, 0);
    assert.deepEqual(errors, []);
  });
});
