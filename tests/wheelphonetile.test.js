// wheelphonetile.test.js — v506 (phone <701px): (1) collapsed LEAP rows never show the CLOSED/EXPIRED pill, the Net P&L figures share one right edge and sit
// >=10px from the ⋯; (2) expanded Wheel cards lose the floating "Put $120 · 2d · -11.2% to strike" line and gain the 6th summary tile
// (To Strike / Shares / Status; none on closed wheels) with no empty cell or overflow. Desktop 1280, carousel and the 3-item tab bar unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { extractFn } = require('./extract');

const ROOT = path.join(__dirname, '../app');
const CSS = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');

// ---------- unit ----------
const F = new Function(['toStrike', 'fmt2', 'wheelPhoneTileHtml'].map(n => extractFn(n)).join('\n') + '\nreturn {wheelPhoneTileHtml};')();
const tile = o => F.wheelPhoneTileHtml(o);
const txt = h => h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
test('Wheel 6th tile: open put/call → To Strike (signed %, Put/Call $K · Nd); shares → Shares qty @ basis; idle → Status; closed → nothing', () => {
  assert.equal(txt(tile({ isOpen: true, leg: { action: 'CSP', strike: 120, dte: 2 }, spot: 135.14 })), '|To Strike|-11.2%|Put $120 · 2d|');
  assert.equal(txt(tile({ isOpen: true, leg: { action: 'STOC', strike: 165, dte: 16 }, spot: 158.4 })), '|To Strike|+4.2%|Call $165 · 16d|');
  assert.match(tile({ isOpen: true, leg: { action: 'CSP', strike: 23.5, dte: 16 }, spot: 24.8 }), /Put \$23\.50 · 16d/);
  assert.equal(txt(tile({ isOpen: true, leg: null, sharesHeld: 400, basis: 120 })), '|Shares|400 @ $120|No open call|');
  assert.equal(txt(tile({ isOpen: true, leg: null, sharesHeld: 400, basis: 119.5 })), '|Shares|400 @ $119.50|No open call|');
  assert.equal(txt(tile({ isOpen: true, leg: null, sharesHeld: 0 })), '|Status|Idle|No open leg|');
  assert.equal(tile({ isOpen: false, leg: { action: 'CSP', strike: 120, dte: 2 }, spot: 100 }), '');
  assert.equal(tile(null), '');
  assert.match(tile({ isOpen: true, leg: null, sharesHeld: 1, wide: true }), /wl-ts-wide/);
  assert.match(tile({ isOpen: true, leg: null, sharesHeld: 1 }), /class="wl-f wl-ts-tile"/);
});
test('Wheel 6th tile: no quote or no basis never prints NaN/undefined/null', () => {
  for (const o of [{ isOpen: true, leg: { action: 'CSP', strike: 120, dte: null }, spot: null }, { isOpen: true, leg: { action: 'STOC', strike: 120, dte: 3 }, spot: NaN }, { isOpen: true, leg: null, sharesHeld: 100, basis: null }, { isOpen: true, leg: null, sharesHeld: 100, basis: NaN }]) {
    const h = tile(o);
    assert.ok(!/NaN|undefined|null/.test(h), h);
  }
  assert.match(txt(tile({ isOpen: true, leg: { action: 'CSP', strike: 120, dte: 2 }, spot: null })), /\|To Strike\|—\|Put \$120 · 2d\|/);
});
test('v506 CSS is inside the max-width:700px block only', () => {
  for (const marker of ['/* v506 phone: collapsed LEAP rows', '/* v506 phone Wheel 6th summary tile']) {
    const i = CSS.indexOf(marker);
    assert.ok(i > 0, marker);
    const before = CSS.slice(0, i);
    assert.ok((before.match(/\{/g) || []).length - (before.match(/\}/g) || []).length >= 1, marker + ' is inside an @media block');
    assert.ok(before.lastIndexOf('@media(max-width:700px)') > before.lastIndexOf('@media(min-width:701px)'), marker + ' is in the phone block');
  }
  assert.ok(!/wl-ts-tile|wl-ts-wide/.test(CSS.slice(0, CSS.indexOf('/* v506 phone Wheel 6th summary tile'))), 'no wheel-tile selector outside the phone block');
});

// ---------- browser ----------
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
const L = o => Object.assign({ type: 'C', side: 'long', fees: 0, closeFees: 0, mark: 50, notes: '', wheelId: null, status: 'closed', qty: 2, entryDate: '2026-04-21', expiry: '2027-12-17', closeDate: '2026-10-02' }, o);
const LEAPS = () => [
  L({ id: 'v6-sofi', groupId: 'v6-sofi', underlying: 'SOFI', qty: 4, strike: 19, entryPrice: 2.5, closePrice: 2.62, closeDate: '2026-11-20' }),
  L({ id: 'v6-tsla', groupId: 'v6-tsla', underlying: 'TSLA', qty: 3, strike: 450, expiry: '2027-06-17', entryPrice: 86.16, closePrice: 13.5 }),
  L({ id: 'v6-hood', groupId: 'v6-hood', underlying: 'HOOD', qty: 3, strike: 85, entryPrice: 33, closePrice: 41 }),
  L({ id: 'v6-nvda', groupId: 'v6-nvda', underlying: 'NVDA', qty: 5, strike: 160, entryPrice: 12, closePrice: 9.5 }),
  L({ id: 'v6-grab', groupId: 'v6-grab', underlying: 'GRAB', qty: 10, strike: 6, entryPrice: 0.9, closePrice: 1.4 }),
  L({ id: 'v6-exp', groupId: 'v6-exp', underlying: 'AAPL', qty: 3, strike: 300, status: 'expired', expiry: '2026-05-15', entryPrice: 12, closePrice: 0, closeDate: '2026-05-15' }),
];
const WHEELS = () => ({
  wheels: [
    { id: 'v6-shr', ticker: 'ZZSH', label: '', company: 'Shares Co', status: 'open', lastPrice: 118, notes: '', createdAt: '2026-10-01', sortOrder: 90 },
    { id: 'v6-idle', ticker: 'ZZID', label: '', company: 'Idle Co', status: 'open', lastPrice: 50, notes: '', createdAt: '2026-10-01', sortOrder: 91 }],
  trades: [{ id: 'v6-t1', wheelId: 'v6-shr', ticker: 'ZZSH', action: 'IN', entered: '2026-11-13', expiry: null, strike: 120, delta: null, premium: 120, fees: 0, shares: 400, total: 48000, days: 0, ppd: 0, verified: true, comment: '', createdAt: '2026-11-13T15:00:00.000Z' }],
});

async function withPage(width, fn) {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const phone = width < 701;
    const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, deviceScaleFactor: 1, hasTouch: phone, isMobile: phone });
    await ctx.route(AD_BLOCK, r => r.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', d => d.dismiss().catch(() => {}));
    await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.wc, .leap-card, .v2-home', { timeout: 20000 });
    await page.evaluate(() => { const l = document.getElementById('loading-overlay'); if (l) l.style.display = 'none'; });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.evaluate(([leaps, w]) => {
      const db = window._db;
      db.opts = leaps.concat((db.opts || []).filter(o => !(o.id || '').startsWith('v6-')));
      db.wheels.push(...w.wheels); db.trades.push(...w.trades);
      toggleShowClosedLeaps(true); toggleShowClosed(true);
      if (typeof collapsedLeaps !== 'undefined') collapsedLeaps.clear();
      switchView('options'); switchView('positions');
    }, [LEAPS(), WHEELS()]);
    await page.waitForTimeout(1200);
    await fn({ page, errors });
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
}

const closedRows = page => page.evaluate(() => {
  document.querySelectorAll('.leap-card.lcw[data-leap^="v6-"]').forEach(c => { if (!c.classList.contains('lc-mini-bar')) toggleLeapExpand(c.getAttribute('data-leap')); });
  return null;
}).then(() => page.waitForTimeout(700)).then(() => page.evaluate(() => {
  const vis = e => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
  return [...document.querySelectorAll('.leap-card.lcw[data-leap^="v6-"]')].map(c => {
    const b = c.querySelector('.lc-h .leap-badge'), n = c.querySelector('.lc-h-now b'), m = c.querySelector('.card-more'), cr = c.getBoundingClientRect();
    return { t: c.dataset.ticker, mini: c.classList.contains('lc-mini-bar'), badge: vis(b), pnl: n && n.textContent, pnlR: n && n.getBoundingClientRect().right, moreL: m.getBoundingClientRect().left, moreR: m.getBoundingClientRect().right, cardR: cr.right, docOver: document.documentElement.scrollWidth - innerWidth, txt: c.innerText };
  });
}));

for (const W of [390, 360, 430]) {
  test(`${W}: collapsed closed/expired LEAP rows — no CLOSED/EXPIRED pill, one P&L right edge, >=10px gap to the ⋯; expanded keeps the pill`, async () => {
    await withPage(W, async ({ page, errors }) => {
      const rows = await closedRows(page);
      assert.equal(rows.length, 6);
      for (const r of rows) {
        assert.ok(r.mini, r.t + ' collapsed');
        assert.equal(r.badge, false, `${r.t} @${W}: no CLOSED/EXPIRED pill on a collapsed phone row`);
        assert.match(r.pnl, /^[+-]\$[\d,]+\.\d{2}$/, r.t);
        assert.ok(r.moreL - r.pnlR >= 10, `${r.t} @${W}: gap between P&L and ⋯ is ${r.moreL - r.pnlR}px`);
        assert.ok(r.moreR <= r.cardR + 0.5 && r.docOver <= 0, `${r.t} @${W}: inside the card, no horizontal overflow`);
        assert.ok(!/NaN|undefined/.test(r.txt), r.t);
      }
      const edges = new Set(rows.map(r => Math.round(r.pnlR * 10) / 10));
      assert.equal(edges.size, 1, `@${W}: every P&L shares one right edge, got ${[...edges]}`);
      assert.ok(rows.some(r => r.t === 'TSLA' && /21,798/.test(r.pnl)), 'wide figure present');
      // expanded: status stays visible
      const exp = await page.evaluate(() => { toggleLeapExpand('v6-sofi'); toggleLeapExpand('v6-exp'); return null; }).then(() => page.waitForTimeout(500)).then(() => page.evaluate(() => ['v6-sofi', 'v6-exp'].map(id => { const b = document.querySelector(`.leap-card.lcw[data-leap="${id}"] .lc-h .leap-badge`); return b && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0 ? b.textContent.trim().toLowerCase() : null; })));
      assert.deepEqual(exp, ['closed', 'expired'], `@${W}: expanded cards still show the status`);
      assert.deepEqual(errors, []);
    });
  });
}

// geometry of the facts grid of one expanded wheel
const wheelProbe = (page, id) => page.evaluate(id => {
  const c = document.getElementById('rw-' + id);
  if (!c) return null;
  const f = c.querySelector('.wl-facts'), fr = f.getBoundingClientRect(), cr = c.getBoundingClientRect();
  const cols = getComputedStyle(f).gridTemplateColumns.split(' ').length;
  const tiles = [...f.children].map(t => { const r = t.getBoundingClientRect(); return { k: t.querySelector('span').textContent.trim(), b: t.querySelector('b').textContent.trim(), s: (t.querySelector('small') || {}).textContent || '', cls: t.className, l: r.left, r: r.right, t: r.top, bt: r.bottom, w: r.width }; });
  // rows: group by top; a row is full when its tiles' widths add up to the grid's content width
  const rowsMap = {}; tiles.forEach(t => { const k = Math.round(t.t); (rowsMap[k] = rowsMap[k] || []).push(t); });
  const rows = Object.values(rowsMap).map(r => r.reduce((a, t) => a + t.w, 0));
  return {
    tiles, cols, rows, fw: fr.width, hasLeg: !!c.querySelector('.wl-leg'), legVisible: [...c.querySelectorAll('.wl-leg')].some(e => e.getBoundingClientRect().width > 0),
    stepsText: c.querySelector('.wl-steps').innerText, cardR: cr.right, over: document.documentElement.scrollWidth - innerWidth, fOver: f.scrollWidth - f.clientWidth, txt: c.innerText,
  };
}, id);

for (const W of [390, 360]) {
  test(`${W}: expanded phone Wheel cards — no floating trade line, 6th tile (To Strike / Shares / Status), no empty cell, no overflow; closed wheel stays clean`, async () => {
    await withPage(W, async ({ page, errors }) => {
      const want = {
        'dw-intc': ['To Strike', /^-\d+\.\d%$/, /^Put \$23\.50 · \d+d$/],     // open put, no shares: the empty 6th slot
        'dw-amd': ['To Strike', /^[+-]\d+\.\d%$/, /^Call \$165 · \d+d$/],     // open call + shares: grid was already full → full-width row
        'v6-shr': ['Shares', /^400 @ \$120$/, /^No open call$/],
        'v6-idle': ['Status', /^Idle$/, /^No open leg$/],
      };
      for (const [id, [k, vRe, sRe]] of Object.entries(want)) {
        const p = await wheelProbe(page, id);
        assert.ok(p, id + ' present');
        const tag = `${id} @${W}`;
        assert.equal(p.cols, 2, tag + ': 2-column grid');
        assert.equal(p.hasLeg, false, tag + ': no floating "Put $… · Nd · …% to strike" line under the stepper');
        assert.ok(!/to strike/i.test(p.stepsText), tag + ': stepper text has no strike line');
        const last = p.tiles[p.tiles.length - 1];
        const tl = p.tiles.find(t => /wl-ts-tile/.test(t.cls)); // v507: on shares + open-call cards the tile sits after Breakeven, not last
        assert.ok(tl, tag + ': tile present');
        assert.equal(tl.k, k, tag);
        assert.match(tl.b, vRe, tag);
        assert.match(tl.s, sRe, tag);
        if (id !== 'dw-amd') assert.equal(last.k, k, tag + ': tile is the last tile');
        assert.equal(p.tiles.filter(t => /wl-ts-tile/.test(t.cls)).length, 1, tag + ': exactly one 6th tile');
        // no empty cell: every row's tiles fill the grid width (a spanning tile counts for the whole row)
        for (const w of p.rows) assert.ok(Math.abs(w - p.fw) < p.fw * 0.2 || w > p.fw * 0.8, `${tag}: row not full (${Math.round(w)} of ${Math.round(p.fw)})`);
        assert.ok(p.rows.every(w => w > p.fw * 0.8), `${tag}: an empty cell remains ${p.rows.map(Math.round)} / ${Math.round(p.fw)}`);
        assert.ok(p.over <= 0 && p.fOver <= 0, `${tag}: horizontal overflow`);
        assert.ok(last.r <= p.cardR + 0.5, tag + ': tile inside card');
        assert.ok(!/NaN|undefined/.test(p.txt), tag + ': no NaN/undefined');
      }
      // bottom-right slot on the 5-tile put card: next to Days in cycle, under AROC
      const intc = await wheelProbe(page, 'dw-intc');
      const names = intc.tiles.map(t => t.k);
      assert.deepEqual(names, ['Collateral', 'Realised', 'Net P&L (now)', 'AROC', 'Days in cycle', 'To Strike']);
      const [, , , aroc, days, ts] = intc.tiles;
      assert.ok(Math.abs(ts.l - aroc.l) <= 1 && ts.t > aroc.t, 'To Strike is under AROC');
      assert.ok(Math.abs(ts.t - days.t) <= 1 && ts.l > days.l, 'To Strike is next to Days in cycle');
      // closed wheel: its own clean summary, no strike/shares/status tile, no stale leg
      const cl = await wheelProbe(page, 'dw-sofi1');
      assert.ok(cl, 'closed wheel shown');
      assert.ok(!cl.tiles.some(t => /wl-ts-tile/.test(t.cls) || ['To Strike', 'Shares', 'Status'].includes(t.k)), 'closed wheel has no 6th strike/shares/status tile');
      assert.equal(cl.hasLeg, false);
      assert.ok(cl.rows.every(w => w > cl.fw * 0.8), 'closed wheel grid has no empty cell');
      assert.ok(cl.over <= 0);
      assert.deepEqual(errors, []);
    });
  });
}

test('390: collapsed open Wheel cards stay readable (ticker, price, ⋯ inside the card, no 6th tile, no overflow)', async () => {
  await withPage(390, async ({ page, errors }) => {
    await page.evaluate(() => { for (const id of ['dw-amd', 'dw-intc']) if (!document.getElementById('rw-' + id).classList.contains('rot-mini-bar')) toggleMinimise(id); });
    await page.waitForTimeout(700);
    const r = await page.evaluate(() => ['dw-amd', 'dw-intc'].map(id => {
      const c = document.getElementById('rw-' + id), cr = c.getBoundingClientRect(), more = c.querySelector('.card-more'), tk = c.querySelector('.rot-ticker, .lc-tk');
      return { id, mini: c.classList.contains('rot-mini-bar'), tile: !!c.querySelector('.wl-ts-tile'), tk: tk ? tk.textContent.trim() : null, tkW: tk ? tk.getBoundingClientRect().width : 0, moreR: more.getBoundingClientRect().right, cardR: cr.right, over: document.documentElement.scrollWidth - innerWidth, txt: c.innerText };
    }));
    for (const c of r) {
      assert.ok(c.mini, c.id + ' collapsed');
      assert.ok(!c.tile && c.tkW > 0 && c.tk, c.id);
      assert.ok(c.moreR <= c.cardR + 0.5 && c.over <= 0, c.id);
      assert.ok(!/NaN|undefined/.test(c.txt), c.id);
    }
    assert.deepEqual(errors, []);
  });
});

test('390: phone tab bar is still exactly Home, Wheels, LEAPs, Spreads and the carousel has 4 panes', async () => {
  await withPage(390, async ({ page, errors }) => {
    const items = await page.evaluate(() => [...document.querySelectorAll('#tabbar .nav-item')].filter(e => e.offsetParent !== null).map(e => e.textContent.trim().replace(/\d+$/, '')));
    assert.deepEqual(items, ['Home', 'Wheels', 'LEAPs', 'Spreads']);
    const car = await page.evaluate(() => ({ mode: document.getElementById('content').dataset.mode, panes: document.querySelectorAll('#track>.pane').length, hook: typeof window.otCarousel }));
    assert.deepEqual(car, { mode: 'phone', panes: 4, hook: 'object' });
    assert.deepEqual(errors, []);
  });
});

test('1280 desktop: Wheel keeps its stepper trade line and 5/7-tile strip (no 6th tile); LEAP collapsed rows unchanged (pill rule not applied, no extra margin)', async () => {
  await withPage(1280, async ({ page, errors }) => {
    const r = await page.evaluate(() => {
      const w = id => document.getElementById('rw-' + id);
      const hasLeg = id => !!w(id).querySelector('.wl-leg');
      const legTxt = w('dw-intc').querySelector('.wl-leg').textContent.replace(/\s+/g, ' ').trim();
      const ls = [...document.querySelectorAll('.leap-card.lcw[data-leap^="v6-"]')];
      ls.forEach(c => { if (!c.classList.contains('lc-mini-bar')) toggleLeapExpand(c.getAttribute('data-leap')); });
      return { leg: hasLeg('dw-intc') && hasLeg('dw-amd'), legTxt, tiles: document.querySelectorAll('.wl-ts-tile').length, tabs: [...document.querySelectorAll('#tabbar .nav-item')].filter(e => e.offsetParent !== null).length, track: !!document.getElementById('track'), over: document.documentElement.scrollWidth - innerWidth, intcTiles: w('dw-intc').querySelectorAll('.wl-facts>.wl-f').length, amdTiles: w('dw-amd').querySelectorAll('.wl-facts>.wl-f').length };
    });
    assert.ok(r.leg, 'stepper trade line still on desktop');
    assert.match(r.legTxt, /^Put \$23\.50 · \d+d/);
    assert.equal(r.tiles, 0);
    assert.equal(r.intcTiles, 5);
    assert.equal(r.amdTiles, 7);
    assert.equal(r.tabs, 0);
    assert.ok(!r.track && r.over <= 0);
    await page.waitForTimeout(600);
    const m = await page.evaluate(() => [...document.querySelectorAll('.leap-card.lcw[data-leap^="v6-"]')].map(c => { const n = c.querySelector('.lc-h-now'); const b = c.querySelector('.lc-h .leap-badge'); return { mr: n ? getComputedStyle(n).marginRight : null, badgeDisp: b ? getComputedStyle(b).display : null }; }));
    for (const x of m) { assert.notEqual(x.mr, '12px', 'no phone margin on desktop'); assert.notEqual(x.badgeDisp, 'none', 'desktop keeps the status pill rule (display not forced off)'); }
    assert.deepEqual(errors, []);
  });
});

// ---------- v507: shares + open-call cards put To Strike beside Breakeven; zero orphan cells at 390 (2 col) and 540 (3 col) ----------
const gridGeom = (page, id) => page.evaluate(id => {
  const c = document.getElementById('rw-' + id), f = c && c.querySelector('.wl-facts');
  if (!f) return null;
  const cs = getComputedStyle(f), fr0 = f.getBoundingClientRect(), fr = { left: fr0.left + (parseFloat(cs.paddingLeft) || 0), width: fr0.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) };
  const cols = cs.gridTemplateColumns.split(' ').length;
  const tiles = [...f.children].map(e => { const r = e.getBoundingClientRect(); return { k: e.querySelector('span').textContent.trim(), cls: e.className, l: r.left - fr.left, r: r.right - fr.left, t: r.top - fr0.top, b: r.bottom - fr0.top, bfs: parseFloat(getComputedStyle(e.querySelector('b')).fontSize) }; });
  // rows by the tile's top edge (grid rows share it; tile heights differ)
  const rows = [];
  for (const t of tiles.slice().sort((a, b) => a.t - b.t || a.l - b.l)) {
    const row = rows.find(r => Math.abs(t.t - r.t) <= 4);
    if (row) row.items.push(t); else rows.push({ t: t.t, items: [t] });
  }
  const gap = parseFloat(cs.columnGap) || 0;
  const desc = rows.map(r => { const items = r.items.sort((a, b) => a.l - b.l); const cov = items.reduce((a, x) => a + (x.r - x.l), 0) + gap * (items.length - 1); return { names: items.map(x => x.k), full: Math.abs(cov - fr.width) <= 3, cov: Math.round(cov), w: Math.round(fr.width) }; });
  return { cols, rows: desc, tiles, over: document.documentElement.scrollWidth - innerWidth, fOver: f.scrollWidth - f.clientWidth, txt: c.innerText };
}, id);

for (const W of [390, 540]) {
  test(`${W}: v507 Wheel summary grid — shares + open-call has To Strike beside Breakeven on row 1; put-stage, shares + no-call, idle and closed cards have zero orphan cells`, async () => {
    await withPage(W, async ({ page, errors }) => {
      const three = W > 480;
      const g = async id => { const x = await gridGeom(page, id); assert.ok(x, id + ' present'); return x; };
      // shares + open call: AMD, PEP
      for (const id of ['dw-amd', 'dw-pep']) {
        const x = await g(id), tag = `${id} @${W}`;
        assert.equal(x.cols, three ? 3 : 2, tag);
        assert.equal(x.rows.length, three ? 3 : 4, tag + ': rows ' + JSON.stringify(x.rows.map(r => r.names)));
        assert.deepEqual(x.rows[0].names, ['Breakeven', 'To Strike'], tag + ': row 1');
        if (three) {
          assert.deepEqual(x.rows[1].names, ['Realised', 'Net P&L (now)', 'Unrealised'], tag);
          assert.deepEqual(x.rows[2].names, ['Profit if called', 'AROC', 'Days in cycle'], tag);
        } else {
          assert.deepEqual(x.rows[1].names, ['Realised', 'Net P&L (now)'], tag);
          assert.deepEqual(x.rows[2].names, ['Unrealised', 'Profit if called'], tag);
          assert.deepEqual(x.rows[3].names, ['AROC', 'Days in cycle'], tag);
        }
        for (const r of x.rows) assert.ok(r.full, `${tag}: empty cell in row ${r.names.join('|')} (${r.cov}/${r.w})`);
        const be = x.tiles.find(t => t.k === 'Breakeven'), other = x.tiles.find(t => t.k === 'Realised');
        if (!three) assert.ok(Math.abs(be.bfs - other.bfs) < 0.6, `${tag}: Breakeven value uses the standard tile size (${be.bfs} vs ${other.bfs})`);
        else assert.ok(be.bfs > other.bfs + 4, `${tag}: 3-col Breakeven keeps its large value`);
        assert.ok(x.over <= 0 && x.fOver <= 0, tag + ': horizontal overflow');
        assert.ok(!/NaN|undefined/.test(x.txt), tag);
      }
      // other stages: unchanged and no orphan cells
      for (const [id, first] of [['dw-intc', 'Collateral'], ['v6-shr', 'Breakeven'], ['dw-sofi1', 'Shares P&L']]) {
        const x = await g(id), tag = `${id} @${W}`;
        assert.equal(x.tiles[0].k, first, tag);
        for (const r of x.rows) assert.ok(r.full, `${tag}: empty cell in row ${r.names.join('|')} (${r.cov}/${r.w})`);
        assert.ok(x.over <= 0 && x.fOver <= 0, tag + ': horizontal overflow');
        if (id === 'dw-sofi1') assert.ok(!x.tiles.some(t => /wl-ts-tile/.test(t.cls)), 'closed wheel: no extra tile');
        if (id === 'v6-shr') assert.ok(x.rows[0].names.length === 1, 'shares + no-call: Breakeven still spans the whole row');
        if (id === 'dw-intc') assert.equal(x.tiles[x.tiles.length - 1].k, 'To Strike', 'put stage: To Strike stays bottom-right');
      }
      const idle = await g('v6-idle');
      assert.ok(idle.over <= 0);
      assert.deepEqual(errors, []);
    });
  });
}
