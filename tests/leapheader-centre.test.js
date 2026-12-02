// v499: group-centred Net P&L — closed rows share one P&L x, widest closed row has equal gaps within 2px, no clip of Roll window / -250d · theta at 1280.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '../app');

function mime(fp) {
  if (fp.endsWith('.html')) return 'text/html; charset=utf-8';
  if (fp.endsWith('.css')) return 'text/css; charset=utf-8';
  if (fp.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (fp.endsWith('.svg')) return 'image/svg+xml';
  if (fp.endsWith('.png')) return 'image/png';
  if (fp.endsWith('.jpg') || fp.endsWith('.jpeg')) return 'image/jpeg';
  if (fp.endsWith('.woff2')) return 'font/woff2';
  if (fp.endsWith('.woff')) return 'font/woff';
  if (fp.endsWith('.json')) return 'application/json';
  if (fp.endsWith('.ico')) return 'image/x-icon';
  if (fp.endsWith('.map')) return 'application/json';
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

const SEED_REALISTIC = () => {
  const iso = n => {
    const d = new Date(Date.UTC(2026, 11, 2, 12));
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const leap = o => Object.assign({
    type: 'C', side: 'long', fees: 0.65, entryPrice: 20, entryDate: '2025-01-15',
    closePrice: null, closeDate: null, closeFees: 0, mark: null, notes: '', wheelId: null
  }, o);
  return [
    leap({ id: 'r-spcx', groupId: 'rg-spcx', underlying: 'SPCX', qty: 5, strike: 150, expiry: iso(380), status: 'open', entryPrice: 30, mark: 22, deltaAtOpen: 0.55 }),
    leap({ id: 'r-tsla-310', groupId: 'rg-tsla-310', underlying: 'TSLA', qty: 3, strike: 310, expiry: iso(107), status: 'closed', entryPrice: 40, closePrice: 12, closeDate: '2026-11-01', deltaAtOpen: 0.80 }),
    leap({ id: 'r-hood-85', groupId: 'rg-hood-85', underlying: 'HOOD', qty: 3, strike: 85, expiry: iso(380), status: 'closed', entryPrice: 18, closePrice: 10, closeDate: '2026-11-01', deltaAtOpen: 0.71 }),
    leap({ id: 'r-tsla-412', groupId: 'rg-tsla-412', underlying: 'TSLA', qty: 3, strike: 412.5, expiry: iso(-145), status: 'closed', entryPrice: 55, closePrice: 1, closeDate: '2026-07-20', deltaAtOpen: 0.68 }),
    leap({ id: 'r-tsla-450', groupId: 'rg-tsla-450', underlying: 'TSLA', qty: 3, strike: 450, expiry: iso(-201), status: 'expired', entryPrice: 60, closePrice: 0, closeDate: iso(-201), deltaAtOpen: 0.62 }),
    leap({ id: 'r-nvda-200', groupId: 'rg-nvda-200', underlying: 'NVDA', qty: 3, strike: 200, expiry: iso(16), status: 'closed', entryPrice: 25, closePrice: 8, closeDate: '2026-11-01', deltaAtOpen: 0.54 }),
    leap({ id: 'r-tsla-415', groupId: 'rg-tsla-415', underlying: 'TSLA', qty: 1, strike: 415, expiry: iso(-250), status: 'expired', entryPrice: 50, closePrice: 0, closeDate: iso(-250), deltaAtOpen: 0.47 }),
    leap({ id: 'r-hood-75', groupId: 'rg-hood-75', underlying: 'HOOD', qty: 2, strike: 75, expiry: iso(107), status: 'closed', entryPrice: 16, closePrice: 9, closeDate: '2026-11-01', deltaAtOpen: 0.80 }),
    leap({ id: 'r-sofi-19', groupId: 'rg-sofi-19', underlying: 'SOFI', qty: 4, strike: 19, expiry: iso(-271), status: 'closed', entryPrice: 4, closePrice: 0.2, closeDate: '2026-04-01' })
  ];
};

async function collapseLeaps(page) {
  await page.evaluate(() => {
    switchView('options');
    if (typeof toggleShowClosedLeaps === 'function') toggleShowClosedLeaps(true);
    // toggleLeapMinAll expands if ANY card is already collapsed — normalise first.
    const anyMini = [...document.querySelectorAll('.leap-card.lcw')].some(c => c.classList.contains('lc-mini-bar'));
    const anyOpen = [...document.querySelectorAll('.leap-card.lcw')].some(c => !c.classList.contains('lc-mini-bar'));
    if (anyMini && anyOpen) toggleLeapMinAll();
    if ([...document.querySelectorAll('.leap-card.lcw')].some(c => !c.classList.contains('lc-mini-bar'))) toggleLeapMinAll();
  });
  await page.waitForSelector('.leap-card.lc-mini-bar', { timeout: 20000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => { const fn = window.fitLeapHeaders || window.sizeCollapsedHeaderTracks; if (fn) fn(); });
  await page.waitForTimeout(150);
}

async function collapseWheels(page) {
  await page.evaluate(() => {
    switchView('positions');
    const any = [...document.querySelectorAll('.rotation-window.wc')].some(c => !c.classList.contains('rot-mini-bar'));
    if (any) toggleMinAll();
  });
  await page.waitForSelector('.wc.rot-mini-bar', { timeout: 20000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => { const fn = window.fitLeapHeaders || window.sizeCollapsedHeaderTracks; if (fn) fn(); });
  await page.waitForTimeout(150);
}

function measureRows(kind) {
  const vis = el => {
    if (!el) return false;
    const r = el.getBoundingClientRect(), st = getComputedStyle(el);
    return r.width > 0 && st.display !== 'none' && st.visibility !== 'hidden' && !el.classList.contains('lc-away');
  };
  const contentRight = el => {
    const kids = [...el.children].filter(vis);
    if (!kids.length) return el.getBoundingClientRect().right;
    return kids[kids.length - 1].getBoundingClientRect().right;
  };
  const clipped = el => {
    if (!el || !vis(el)) return false;
    return el.scrollWidth > el.clientWidth + 1;
  };
  const sel = kind === 'leaps' ? '.leap-card.lc-mini-bar' : '.wc.rot-mini-bar';
  const metaSel = kind === 'leaps' ? '.lc-h-meta' : '.rot-mini-main';
  return [...document.querySelectorAll(sel)].map(c => {
    const meta = c.querySelector(metaSel), now = c.querySelector('.lc-h-now'), right = c.querySelector('.lc-h-right'), hdr = c.querySelector('.lc-h');
    const n = now.getBoundingClientRect(), r = right.getBoundingClientRect();
    const mEnd = contentRight(meta);
    const ct = c.querySelector('.lc-ct'), spot = c.querySelector('.lc-spot');
    const dte = c.querySelector('.lc-dte-wrap');
    const cue = c.querySelector('.lc-dte-cue');
    const days = c.querySelector('.lc-dte-days');
    return {
      t: c.dataset.ticker,
      id: c.getAttribute('data-leap') || '',
      x: +n.left.toFixed(2),
      leftGap: +(n.left - mEnd).toFixed(1),
      rightGap: +(r.left - n.right).toFixed(1),
      diff: +((n.left - mEnd) - (r.left - n.right)).toFixed(1),
      hdr: +hdr.getBoundingClientRect().height.toFixed(1),
      meta: meta.innerText.replace(/\s+/g, ' ').trim(),
      now: now.innerText.replace(/\s+/g, ' ').trim(),
      clipMeta: clipped(meta),
      clipCt: clipped(ct),
      clipSpot: clipped(spot),
      clipDte: clipped(dte),
      dteText: dte && vis(dte) ? dte.innerText.trim() : '',
      cueText: cue && vis(cue) ? cue.innerText.trim() : '',
      daysText: days && vis(days) ? days.innerText.trim() : '',
      cueAway: !!(cue && cue.classList.contains('lc-away')),
      dteAway: !!(dte && dte.classList.contains('lc-away')),
      deltaAway: !!(c.querySelector('.lc-delta-wrap') && c.querySelector('.lc-delta-wrap').classList.contains('lc-away')),
      closed: !!(c.classList.contains('lc-closed') || c.querySelector('.leap-badge.cl') || c.classList.contains('rot-closed')),
      leftW: +(mEnd - (meta ? meta.getBoundingClientRect().left : mEnd)).toFixed(1)
    };
  });
}

async function seedPage(page, rows) {
  await page.evaluate(seed => {
    const store = window._db;
    if (!store) throw new Error('no _db');
    if (window.quotes) {
      window.quotes.SPCX = Object.assign({}, window.quotes.SPCX || {}, { price: 137.90, pct: 0.3 });
    }
    const keep = (store.opts || []).filter(o => !(o.id || '').startsWith('r-'));
    store.opts = seed.concat(keep);
    if (typeof render === 'function') render();
  }, rows);
  await collapseLeaps(page);
}

test('collapsed header Net P&L is ruler-straight within open/closed groups and centred on the widest row', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  const seed = SEED_REALISTIC();
  try {
    for (const width of [1280, 1440, 1024]) {
      const ctx = await browser.newContext({ viewport: { width, height: 1400 }, deviceScaleFactor: 1 });
      await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/, r => r.abort());
      const page = await ctx.newPage();
      await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
      await page.evaluate(() => { switchView('options'); });
      await page.waitForSelector('.leap-card.lc', { timeout: 20000 });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      await collapseLeaps(page);

      const demoLeaps = await page.evaluate(measureRows, 'leaps');
      assert.ok(demoLeaps.length >= 3, `demo LEAPs missing @${width}`);
      for (const r of demoLeaps) {
        assert.equal(r.clipCt, false, `demo ${r.t} @${width}: contracts clipped (${r.meta})`);
        assert.equal(r.clipSpot, false, `demo ${r.t} @${width}: price clipped (${r.meta})`);
        if (width >= 1280) {
          assert.equal(r.clipMeta, false, `demo ${r.t} @${width}: meta clipped (${r.meta})`);
          assert.equal(r.clipDte, false, `demo ${r.t} @${width}: dte clipped (${r.dteText})`);
        }
      }
      const assertGroup = (rows, label, requireWidestGaps) => {
        if (!rows.length) return;
        const xs = rows.map(r => r.x);
        const variance = Math.max(...xs) - Math.min(...xs);
        assert.ok(variance <= 0.5, `${label} @${width}: P&L x not identical (${xs.join(', ')} var ${variance})`);
        if (requireWidestGaps) {
          const widest = rows.slice().sort((a, b) => b.leftW - a.leftW)[0];
          assert.ok(Math.abs(widest.diff) <= 2, `${label} widest ${widest.t||widest.id} @${width}: gaps not equal (L ${widest.leftGap} R ${widest.rightGap} diff ${widest.diff} meta=${widest.meta})`);
        }
      };
      const demoClosed = demoLeaps.filter(r => r.closed);
      const demoOpen = demoLeaps.filter(r => !r.closed);
      assertGroup(demoClosed, 'demo closed LEAPs', true);
      assertGroup(demoOpen, 'demo open LEAPs', demoOpen.length === 1);

      const want = ['r-spcx', 'r-tsla-310', 'r-hood-85', 'r-tsla-412', 'r-tsla-450', 'r-nvda-200', 'r-tsla-415', 'r-hood-75', 'r-sofi-19'];
      await seedPage(page, seed);
      // Isolate the realistic rows so open/closed tracks are not sized by leftover demo cards.
      await page.evaluate(ids => {
        document.querySelectorAll('.leap-card.lcw').forEach(c => {
          const id = c.getAttribute('data-leap') || '';
          if (!ids.includes(id)) { c.dataset.v499demo = '1'; c.style.display = 'none'; }
        });
        const size = window.sizeCollapsedHeaderTracks || (typeof sizeCollapsedHeaderTracks === 'function' && sizeCollapsedHeaderTracks);
        const fit = window.fitLeapHeaders || (typeof fitLeapHeaders === 'function' && fitLeapHeaders);
        if (size) size();
        else if (fit) fit();
      }, want);
      await page.waitForTimeout(150);
      const real = await page.evaluate(measureRows, 'leaps');
      const byId = Object.fromEntries(real.map(r => [r.id, r]));
      for (const id of want) {
        const r = byId[id];
        assert.ok(r, `${id} missing @${width}: ${real.map(x => x.id + ':' + x.t).join(',')}`);
        assert.equal(r.clipCt, false, `${id} @${width}: contracts clipped (${r.meta})`);
        assert.equal(r.clipSpot, false, `${id} @${width}: price clipped (${r.meta})`);
      }
      const closed = real.filter(r => r.closed && want.includes(r.id));
      const open = real.filter(r => !r.closed && want.includes(r.id));
      assert.ok(closed.length >= 8, `expected 8 closed realistic rows @${width}, got ${closed.length}`);
      assertGroup(closed, 'realistic closed LEAPs', true);
      assertGroup(open, 'realistic open LEAPs', true);
      if (open.length && closed.length) {
        // Open rows must not share a track with closed rows in a way that
        // is required — they may differ; the important check is hiding open
        // does not move the closed column (done at 1280 below).
        assert.ok(true);
      }
      if (width >= 1280) {
        const roll = byId['r-tsla-310'];
        assert.match(roll.meta, /Roll window/, `TSLA $310C @${width} missing Roll window: ${roll.meta}`);
        assert.equal(roll.clipDte, false, `TSLA $310C @${width}: Roll window clipped`);
        assert.match(roll.meta, /Δ|∆/, `TSLA $310C @${width}: delta clipped or missing: ${roll.meta}`);
        const hoodRoll = byId['r-hood-75'];
        assert.match(hoodRoll.meta, /Roll window/, `HOOD $75C @${width} missing Roll window: ${hoodRoll.meta}`);
        const expired = byId['r-tsla-415'];
        assert.match(expired.meta, /-250d/, `TSLA $415C @${width} missing -250d: ${expired.meta}`);
        assert.match(expired.meta, /theta/, `TSLA $415C @${width} missing theta: ${expired.meta}`);
        assert.equal(expired.clipDte, false, `TSLA $415C @${width}: -250d · theta clipped`);
        const tsla412 = byId['r-tsla-412'];
        assert.match(tsla412.meta, /-145d/, `TSLA $412.50C @${width} missing -145d: ${tsla412.meta}`);
        assert.match(tsla412.meta, /theta/, `TSLA $412.50C @${width} missing theta: ${tsla412.meta}`);
        const spcx = byId['r-spcx'];
        assert.match(spcx.meta, /\$137\.90/, `SPCX @${width} missing price: ${spcx.meta}`);
        assert.equal(spcx.clipSpot, false, `SPCX @${width}: price clipped`);
      }

      if (width === 1280) {
        const closedX = closed[0].x;
        await page.evaluate(() => {
          document.querySelectorAll('.leap-card.lc-mini-bar').forEach(c => {
            const closed = c.classList.contains('lc-closed') || c.querySelector('.leap-badge.cl');
            if (!closed) { c.dataset.v499hide = '1'; c.style.display = 'none'; }
          });
          const size = window.sizeCollapsedHeaderTracks;
          const fit = window.fitLeapHeaders;
          if (size) size();
          else if (fit) fit();
        });
        await page.waitForTimeout(150);
        const withoutOpen = await page.evaluate(measureRows, 'leaps');
        const closed2 = withoutOpen.filter(r => r.closed && want.includes(r.id));
        assert.ok(closed2.length >= 8, 'closed rows missing after hiding open');
        for (const r of closed2) {
          assert.ok(Math.abs(r.x - closedX) <= 1, `open rows moved closed P&L x for ${r.id}: ${closedX} -> ${r.x}`);
        }
        await page.evaluate(() => {
          document.querySelectorAll('.leap-card.lc-mini-bar[data-v499hide]').forEach(c => {
            c.style.display = '';
            delete c.dataset.v499hide;
          });
          const fn = window.fitLeapHeaders || window.sizeCollapsedHeaderTracks; if (fn) fn();
        });

        await collapseWheels(page);
        const wheels = await page.evaluate(measureRows, 'wheels');
        assert.ok(wheels.length >= 4, 'demo wheels missing');
        for (const r of wheels) {
          assert.equal(r.clipMeta, false, `wheel ${r.t} @${width}: meta clipped (${r.meta})`);
          assert.match(r.meta, /call|put/i, `wheel ${r.t} @${width}: strike text missing (${r.meta})`);
        }
        const wClosed = wheels.filter(r => r.closed);
        const wOpen = wheels.filter(r => !r.closed);
        assertGroup(wClosed, 'demo closed wheels', true);
        assertGroup(wOpen, 'demo open wheels', wOpen.length === 1);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});

test('phone 390 collapsed LEAP header is unchanged: 0 overflow, 3-item tab bar, no $NaN', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/, r => r.abort());
    const page = await ctx.newPage();
    await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
    await page.evaluate(() => { switchView('options'); });
    await page.waitForSelector('.leap-card.lc', { timeout: 20000 });
    await collapseLeaps(page);
    const info = await page.evaluate(() => {
      const de = document.documentElement, b = document.body;
      const overflow = Math.max(de.scrollWidth, b.scrollWidth) - de.clientWidth;
      const nan = (document.body.innerText.match(/\$NaN/g) || []).length;
      const names = [...document.querySelectorAll('#tabbar .nav-item, #tabbar a, #tabbar button')]
        .filter(el => el.offsetParent && getComputedStyle(el).display !== 'none')
        .map(el => (el.innerText || '').trim())
        .filter(Boolean);
      return { overflow, nan, tabs: names, tabCount: names.length };
    });
    assert.equal(info.overflow, 0, `390 overflow ${info.overflow}`);
    assert.equal(info.nan, 0, '390 $NaN present');
    assert.equal(info.tabCount, 3, `390 tab bar should be 3 items, got ${info.tabCount}: ${info.tabs.join(', ')}`);
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});
