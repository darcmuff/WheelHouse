// leapphoneheader.test.js — v505: phone (<701px) open LEAP cards. Row 1 = arrow, logo, ticker, Wheel-format quote ("$135.13 +6.92 (+5.40%)"),
// ⋯. Row 2 (.lc-h2) = "5× $150C · 374d" (+ Net P&L (now) on the right when collapsed). "+X.X% to strike" leaves the header and becomes
// the 6th "To Strike" tile under Breakeven. Closed/expired cards: no live price, no To Strike. Desktop (≥701px) and the 3-item tab bar unchanged.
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
const F = new Function(['toStrike', 'fmt2', 'quoteChangeReady', 'leapPhoneQuoteHtml', 'leapToStrikeTileHtml'].map(n => extractFn(n)).join('\n') + '\nfunction pricePendingHtml(){return \'\';}' + '\nreturn {leapPhoneQuoteHtml,leapToStrikeTileHtml};')();
const txt = h => h.replace(/<[^>]+>/g, '');

test('quote html: Wheel format, signed, green/red, never NaN/undefined', () => {
  assert.equal(txt(F.leapPhoneQuoteHtml({ price: 135.13, change: 6.92, pct: 5.4 }, 'X')), '$135.13+6.92 (+5.40%)');
  const dn = F.leapPhoneQuoteHtml({ price: 135.13, change: -1.5, pct: -1.1 }, 'X');
  assert.equal(txt(dn), '$135.13-1.50 (-1.10%)');
  assert.match(dn, /var\(--red\)/);
  assert.match(F.leapPhoneQuoteHtml({ price: 10, change: 0.2, pct: 2 }, 'X'), /var\(--green\)/);
  assert.equal(txt(F.leapPhoneQuoteHtml({ price: 135.13 }, 'X')), '$135.13', 'price without a day move shows the price only');
  for (const q of [null, undefined, {}, { price: 0 }, { price: NaN }, { price: 'abc' }, { price: 5, change: NaN, pct: NaN }]) {
    const h = F.leapPhoneQuoteHtml(q, 'X');
    assert.ok(!/NaN|undefined|null/.test(h), JSON.stringify(q) + ' → ' + h);
  }
});
test('To Strike tile: +% below the strike with $ distance, -% and ITM above it, dash with no quote', () => {
  const up = F.leapToStrikeTileHtml(135.13, 150);
  assert.match(up, /<span>To Strike<\/span><b>\+11\.0%<\/b><small>\$14\.87 to \$150<\/small>/);
  const itm = F.leapToStrikeTileHtml(238.2, 200);
  assert.match(itm, /<b>-16\.0%<\/b><small>\$38\.20 to \$200 · ITM<\/small>/);
  assert.match(F.leapToStrikeTileHtml(100, 102.5), /\$2\.50 to \$102\.50/);
  for (const sp of [null, undefined, 0, NaN, '']) {
    const h = F.leapToStrikeTileHtml(sp, 150);
    assert.ok(!/NaN|undefined|null/.test(h), String(sp) + ' → ' + h);
    assert.match(h, /<b class="m">—<\/b>/);
  }
});
test('phone header CSS lives only inside the max-width:700px block; desktop rules untouched', () => {
  const i = CSS.indexOf('/* v505 phone open LEAP header');
  assert.ok(i > 0);
  const before = CSS.slice(0, i), open = (before.match(/\{/g) || []).length - (before.match(/\}/g) || []).length;
  assert.ok(open >= 1, 'inside an @media block');
  assert.ok(before.lastIndexOf('@media(max-width:700px)') > before.lastIndexOf('@media(min-width:701px)'), 'the enclosing block is the phone one');
  const pre = CSS.slice(0, i);
  assert.ok(!/\.lc-qt(?![\w-])|\.lc-qp(?![\w-])|\.lc-qc(?![\w-])|\.lc-ts-tile/.test(pre), 'no v505 selector before the phone block');
  assert.equal((pre.match(/\.lc-h2/g) || []).length, 1, 'only the text-colour variable list names .lc-h2 outside the phone block');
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
const L = o => Object.assign({ type: 'C', side: 'long', fees: 0, closeFees: 0, mark: 50, notes: '', wheelId: null, status: 'open', qty: 2, entryDate: '2026-04-21', expiry: '2027-12-17', closePrice: null }, o);
const SEED = () => [
  L({ id: 'v505-up', groupId: 'v505-up', underlying: 'META', strike: 700, entryPrice: 80 }),               // below strike: positive To Strike
  L({ id: 'v505-noq', groupId: 'v505-noq', underlying: 'ZZQX', strike: 150, entryPrice: 40 }),            // no quote at all
  L({ id: 'v505-cl', groupId: 'v505-cl', underlying: 'MSFT', strike: 400, status: 'closed', entryPrice: 33, closePrice: 41, closeDate: '2026-07-23', closeFees: 1 }),
  L({ id: 'v505-ex', groupId: 'v505-ex', underlying: 'AAPL', strike: 300, status: 'expired', expiry: '2026-05-15', entryPrice: 12, closePrice: 0, closeDate: '2026-05-15' }),
];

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
    await page.evaluate(seed => {
      const store = window._db;
      store.opts = seed.concat((store.opts || []).filter(o => !(o.id || '').startsWith('v505-')));
      toggleShowClosedLeaps(true);
      if (typeof collapsedLeaps !== 'undefined') collapsedLeaps.clear();
      switchView('options');
    }, SEED());
    await page.waitForTimeout(600);
    if (phone) await page.waitForFunction(() => { const c = document.querySelector('.leap-card[data-leap="v505-up"] .lc-qc'); return !!c; }, null, { timeout: 15000 });
    await fn({ page, errors });
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
}
const collapse = (page, id, want) => page.evaluate(([id, want]) => {
  const c = document.querySelector(`.leap-card.lcw[data-leap="${id}"]`);
  const isCol = c.classList.contains('lc-mini-bar');
  if (isCol !== want) toggleLeapExpand(id);
}, [id, want]).then(() => page.waitForTimeout(350));

// geometry + text of one card, relative to the card box
const probe = (page, id) => page.evaluate(id => {
  const c = document.querySelector(`.leap-card.lcw[data-leap="${id}"]`);
  const cr = c.getBoundingClientRect();
  const rr = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left - cr.left, r: r.right - cr.left, t: r.top - cr.top, b: r.bottom - cr.top, w: r.width, h: r.height }; };
  const hdr = c.querySelector('.lc-h');
  const qp = c.querySelector('.lc-h .lc-qp'), qc = c.querySelector('.lc-h .lc-qc');
  const ct = c.querySelector('.lc-h2-ct'), now = c.querySelector('.lc-h2-now');
  const tiles = [...c.querySelectorAll('.lc-body .lc-facts>.wl-f')].map(t => ({ k: t.querySelector('span').textContent.trim(), b: t.querySelector('b').textContent.trim(), s: (t.querySelector('small') || {}).textContent || '', r: rr(t) }));
  const kids = [...hdr.querySelectorAll('.lc-h-meta>*, .lc-h-right>*')].filter(e => e.offsetParent !== null && !e.classList.contains('lc-away')).map(rr);
  return {
    collapsed: c.classList.contains('lc-mini-bar'), cardW: cr.width,
    qp: qp && qp.textContent.trim(), qc: qc && qc.textContent.trim(), qcColor: qc && getComputedStyle(qc).color, qpFs: qp && getComputedStyle(qp).fontSize, qcFs: qc && getComputedStyle(qc).fontSize, qpFw: qp && getComputedStyle(qp).fontWeight, qcFw: qc && getComputedStyle(qc).fontWeight,
    tnum: qp && getComputedStyle(qp.parentElement).fontVariantNumeric,
    hdrText: hdr.innerText, hasTs: !!hdr.querySelector('.lc-ts'), hasQt: !!hdr.querySelector('.lc-qt'),
    h2: c.querySelector('.lc-h2') && c.querySelector('.lc-h2').innerText, h2Box: rr(c.querySelector('.lc-h2')),
    ct: ct && ct.textContent, ctBox: rr(ct), ctClipped: ct && ct.scrollWidth > ct.clientWidth + 1, nowTxt: now && now.textContent.trim(), nowBox: rr(now),
    hdrBox: rr(hdr), kids, tiles, hasTile: !!c.querySelector('.lc-ts-tile'),
    all: c.innerText,
    docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    cardOverflow: c.scrollWidth - c.clientWidth,
  };
}, id);
const BAD = /\$NaN|NaN|undefined|\[object/;
const WHEEL_CHG = /^[+-]\d+\.\d{2} \([+-]\d+\.\d{2}%\)$/;

for (const W of [390, 360]) {
  test(`${W}: open LEAP header = Wheel-format quote, row 2 summary, no "to strike" chip; expanded and collapsed, no overflow or clipping`, async () => {
    await withPage(W, async ({ page, errors }) => {
      for (const id of ['v505-up', 'v505-noq']) {
        for (const want of [false, true]) {
          await collapse(page, id, want);
          const p = await probe(page, id);
          const tag = `${id} ${want ? 'collapsed' : 'expanded'} @${W}`;
          assert.equal(p.collapsed, want, tag);
          assert.ok(!p.hasTs, tag + ': "+X.X% to strike" is gone from the phone header');
          assert.ok(!/to strike/i.test(p.hdrText + (p.h2 || '')), tag + ': no "to strike" wording in header rows');
          assert.ok(!BAD.test(p.all), tag + ': no NaN/undefined → ' + (p.all.match(BAD) || [])[0]);
          if (id === 'v505-up') {
            assert.match(p.qp, /^\$\d[\d,]*\.\d{2}$/, tag);
            assert.match(p.qc, WHEEL_CHG, tag);
            const wf = await page.evaluate(() => { const w = document.querySelector('.wc .rot-header-price>span:first-child'), c = document.querySelector('.wc .rot-chg'); return { p: w && getComputedStyle(w).fontSize, c: c && getComputedStyle(c).fontSize, pw: w && getComputedStyle(w).fontWeight, cw: c && getComputedStyle(c).fontWeight }; });
            assert.ok(wf.p && wf.c, 'a Wheel header quote exists to compare with');
            assert.equal(p.qpFs, wf.p, tag + ': price size = Wheel price size');
            assert.equal(p.qcFs, wf.c, tag + ': change size = Wheel change size');
            assert.equal(p.qpFw, wf.pw, tag + ': price weight = Wheel');
            assert.equal(p.qcFw, wf.cw, tag + ': change weight = Wheel');
            assert.ok(/tabular-nums/.test(p.tnum), tag + ': tabular-nums');
            assert.ok(/^rgb\(61, 220, 132\)$/.test(p.qcColor) || /^rgb\(255, 138, 138\)$/.test(p.qcColor), tag + ': green/red ' + p.qcColor);
          } else {
            assert.equal(p.qc, null, tag + ': no quote → no move');
          }
          // row 2
          assert.match(p.ct, /^2× \$(700|150)C · \d+d/, tag);
          assert.ok(p.h2Box.t >= p.hdrBox.b - 1, tag + ': row 2 sits below row 1');
          assert.ok(p.h2Box.l >= 0 && p.h2Box.r <= p.cardW + 0.5, tag + ': row 2 inside the card');
          if (want) {
            assert.match(p.nowTxt, /Net P&L \(now\)\s*[+-]?\$[\d,]+\.\d{2}|Net P&L \(now\)\s*—/, tag);
            assert.ok(p.ctBox.r <= p.nowBox.l + 0.5, tag + ': summary and Net P&L do not overlap');
            assert.ok(p.nowBox.r <= p.cardW + 0.5, tag + ': Net P&L not clipped on the right');
            assert.ok(!p.ctClipped, tag + ': summary not truncated');
          } else {
            assert.equal(p.nowTxt, null, tag + ': Net P&L (now) only on collapsed cards');
          }
          // row 1: nothing overflows the card or the header, and nothing overlaps its neighbour
          const ks = p.kids.slice().sort((a, b) => a.l - b.l);
          for (const k of ks) assert.ok(k.l >= -0.5 && k.r <= p.cardW + 0.5, tag + ': header item inside card');
          for (let i = 1; i < ks.length; i++) assert.ok(ks[i].l >= ks[i - 1].r - 1, tag + ': header items do not overlap');
          assert.ok(p.docOverflow <= 0 && p.cardOverflow <= 0, `${tag}: horizontal overflow doc ${p.docOverflow} card ${p.cardOverflow}`);
        }
      }
      assert.deepEqual(errors, []);
    });
  });

  test(`${W}: 6th tile "To Strike" sits bottom-right under Breakeven, 6 balanced tiles; no quote → dash`, async () => {
    await withPage(W, async ({ page, errors }) => {
      await collapse(page, 'v505-up', false);
      const p = await probe(page, 'v505-up');
      assert.equal(p.tiles.length, 6);
      assert.deepEqual(p.tiles.map(t => t.k), ['Avg Cost', 'Mark', 'Net P&L (now)', 'Breakeven', 'Net at Risk', 'To Strike']);
      const [, , , be, risk, ts] = p.tiles;
      assert.ok(Math.abs(ts.r.l - be.r.l) <= 1 && ts.r.t > be.r.t, 'To Strike is under Breakeven');
      assert.ok(Math.abs(ts.r.t - risk.r.t) <= 1 && ts.r.l > risk.r.l, 'To Strike is next to Net at Risk');
      for (const t of p.tiles) assert.ok(Math.abs(t.r.w - p.tiles[0].r.w) <= 1, 'equal widths');
      assert.ok(Math.abs(ts.r.h - risk.r.h) <= 1 && Math.abs(be.r.h - p.tiles[2].r.h) <= 1, 'rows are balanced');
      assert.match(ts.b, /^[+-]\d+\.\d%$/);
      assert.equal(ts.b, '+14.3%', 'META $700 strike vs the demo quote');
      assert.match(ts.s, /^\$\d+\.\d{2} to \$700$/);
      assert.ok(ts.r.r <= p.cardW + 0.5);
      const q = await probe(page, 'v505-noq');
      const nts = q.tiles[5];
      assert.equal(q.tiles.length, 6);
      assert.equal(nts.k, 'To Strike');
      assert.equal(nts.b, '—');
      assert.ok(!BAD.test(q.all));
      assert.deepEqual(errors, []);
    });
  });

  test(`${W}: closed and expired LEAP cards keep the old header: no live price, no row 2, no To Strike`, async () => {
    await withPage(W, async ({ page, errors }) => {
      for (const id of ['v505-cl', 'v505-ex']) {
        const p = await probe(page, id);
        assert.ok(p, id);
        assert.ok(!p.hasQt && p.qp === null && p.qc === null, id + ': no live quote');
        assert.equal(p.h2, null, id + ': no row 2');
        assert.ok(!p.hasTile && !p.tiles.some(t => t.k === 'To Strike'), id + ': no To Strike tile');
        assert.ok(!BAD.test(p.all), id + ': no NaN/undefined');
        assert.ok(p.docOverflow <= 0, id + ': no horizontal overflow');
      }
      assert.deepEqual(errors, []);
    });
  });
}

test('390: phone tab bar is still exactly Home, Wheels, LEAPs, Spreads and the carousel has 4 panes', async () => {
  await withPage(390, async ({ page, errors }) => {
    const items = await page.evaluate(() => [...document.querySelectorAll('#tabbar .nav-item')].filter(e => e.offsetParent !== null).map(e => e.textContent.trim()));
    assert.deepEqual(items, ['Home', 'Wheels', 'LEAPs', 'Spreads']);
    const car = await page.evaluate(() => ({ mode: document.getElementById('content').dataset.mode, panes: document.querySelectorAll('#track>.pane').length, hook: typeof window.otCarousel }));
    assert.deepEqual(car, { mode: 'phone', panes: 4, hook: 'object' });
    assert.deepEqual(errors, []);
  });
});

test('1280 desktop: LEAP header and 5-tile strip unchanged (no quote row, no row 2, no To Strike tile, "to strike" chip still there)', async () => {
  await withPage(1280, async ({ page, errors }) => {
    const r = await page.evaluate(() => {
      const open = [...document.querySelectorAll('.leap-card.lcw')].filter(c => c.getAttribute('data-leap').startsWith('v505-up'));
      const c = open[0];
      return {
        n: open.length, qt: document.querySelectorAll('.lc-qt,.lc-h2,.lc-ts-tile').length, ts: !!c.querySelector('.lc-h .lc-ts'),
        tiles: c.querySelectorAll('.lc-body .lc-facts>.wl-f').length, track: !!document.getElementById('track'), mode: document.getElementById('content').dataset.mode || '',
        tab: [...document.querySelectorAll('#tabbar .nav-item')].filter(e => e.offsetParent !== null).length,
        over: document.documentElement.scrollWidth - window.innerWidth, bad: /NaN|undefined/.test(document.getElementById('content').innerText),
      };
    });
    assert.equal(r.n, 1);
    assert.equal(r.qt, 0);
    assert.ok(r.ts, 'desktop still has the to-strike readout in the header');
    assert.equal(r.tiles, 5);
    assert.ok(!r.track && r.mode !== 'phone');
    assert.equal(r.tab, 0, 'no phone tab bar on desktop');
    assert.ok(r.over <= 0 && !r.bad);
    assert.deepEqual(errors, []);
  });
});
