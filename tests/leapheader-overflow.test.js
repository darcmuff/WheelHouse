// leapheader-overflow.test.js — action cluster must stay inside the LEAP card
// at standard desktop widths (AAPL, MSFT House Money, and a long-ticker stress case).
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

async function measure(page) {
  return page.evaluate(() => {
    const ellipsis = el => {
      if (!el) return false;
      const st = getComputedStyle(el);
      return (st.textOverflow || '').includes('ellipsis') && el.scrollWidth > el.clientWidth + 1;
    };
    const out = [];
    for (const card of document.querySelectorAll('.leap-card.lc')) {
      const ticker = card.getAttribute('data-ticker');
      if (!['AAPL', 'MSFT', 'GOOGL'].includes(ticker)) continue;
      const hdr = card.querySelector('.lc-h');
      const cluster = card.querySelector('.lc-acts-cluster');
      const more = card.querySelector('.card-more');
      const cr = card.getBoundingClientRect();
      const pick = (cluster && cluster.getBoundingClientRect().width > 1) ? cluster : more;
      if (!pick) {
        out.push({ ticker, inBounds: false, actsWidth: 0, headerText: hdr ? hdr.innerText : '', reason: 'no acts' });
        continue;
      }
      const ar = pick.getBoundingClientRect();
      const deltaWrap = hdr.querySelector('.lc-delta-wrap');
      const vs = hdr.querySelector('.lc-ts'); // v479: "±X.X% to strike" beside the actions
      out.push({
        ticker,
        cardLeft: cr.left,
        cardRight: cr.right,
        actsLeft: ar.left,
        actsRight: ar.right,
        actsWidth: ar.width,
        inBounds: ar.width > 0 && ar.right <= cr.right + 0.5 && ar.left >= cr.left - 0.5,
        actsText: (pick.innerText || '').replace(/\s+/g, ' ').trim(),
        headerText: (hdr.innerText || '').replace(/\s+/g, ' ').trim(),
        deltaText: deltaWrap ? deltaWrap.innerText.trim() : '',
        vsText: vs ? vs.innerText.trim() : '',
        deltaEllipsis: ellipsis(deltaWrap) || ellipsis(hdr.querySelector('.tr-delta')),
        vsEllipsis: ellipsis(vs),
        // v505: phone open cards carry the contract count in row 2 (.lc-h2-ct); desktop and closed cards keep .lc-ct in the header
        ctText: ((card.querySelector('.lc-h2-ct') || hdr.querySelector('.lc-ct')) && (card.querySelector('.lc-h2-ct') || hdr.querySelector('.lc-ct')).innerText || '').replace(/\s+/g, ' ').trim(),
        ctEllipsis: ellipsis(card.querySelector('.lc-h2-ct') || hdr.querySelector('.lc-ct')),
        // v479: Net P&L (now) is slot 3 of the metric bar (the header pill is gone)
        heroSize: parseFloat(getComputedStyle((card.querySelector('.lc-facts .wl-cur b')||document.body)).fontSize)||0,
        heroWeight: parseInt(getComputedStyle((card.querySelector('.lc-facts .wl-cur b')||document.body)).fontWeight,10)||0,
        labelWeight: parseInt(getComputedStyle((card.querySelector('.lc-facts .wl-cur span')||document.body)).fontWeight,10)||0,
        metaSize: parseFloat(getComputedStyle((hdr.querySelector('.lc-delta-wrap, .lc-dte-wrap')||document.body)).fontSize)||0,
        pill: !!(hdr.querySelector('.lc-h-now b') && hdr.querySelector('.lc-h-now b').getBoundingClientRect().width > 0),
        factsSize: parseFloat(getComputedStyle((card.querySelector('.lc-facts .wl-f b')||document.body)).fontSize)||0,
        factsLabels: [...(card.querySelectorAll('.lc-facts .wl-f span')||[])].map(s=>s.textContent.trim()),
        recoverTxt: ((card.querySelector('.lc-recover-txt')||{}).textContent||'').replace(/\s+/g,' ').trim()
      });
    }
    return out;
  });
}

test('LEAP header action cluster stays within the card at 1024, 1280 and 1440 (AAPL, MSFT, GOOGL)', async (t) => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    for (const width of [1024, 1280, 1440]) {
      const ctx = await browser.newContext({ viewport: { width, height: 1600 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
      await page.evaluate(() => { if (typeof switchView === 'function') switchView('options'); });
      await page.waitForSelector('.leap-card.lc', { timeout: 20000 });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        const src = document.querySelector('.leap-card.lc[data-ticker="MSFT"]') || document.querySelector('.leap-card.lc');
        const clone = src.cloneNode(true);
        clone.setAttribute('data-ticker', 'GOOGL');
        clone.setAttribute('data-leap', 'synthetic-googl');
        const tk = clone.querySelector('.rot-ticker, .lc-tk');
        if (tk) tk.textContent = 'GOOGL';
        const pnl = clone.querySelector('.lc-facts .wl-cur b');
        if (pnl) pnl.textContent = '+$123,456.78';
        const ts = clone.querySelector('.lc-ts');
        if (ts) ts.textContent = '-123.4% to strike'; // widest realistic readout
        src.parentNode.appendChild(clone);
        if (typeof leapFitHeader === 'function') leapFitHeader(clone.querySelector('.lc-h'));
      });
      const rows = await measure(page);
      const tickers = rows.map(r => r.ticker);
      assert.ok(tickers.includes('AAPL'), `AAPL missing @${width}: ${tickers}`);
      assert.ok(tickers.includes('MSFT'), `MSFT missing @${width}: ${tickers}`);
      assert.ok(tickers.includes('GOOGL'), `GOOGL missing @${width}: ${tickers}`);
      for (const m of rows) {
        assert.ok(
          m.inBounds,
          `${m.ticker} @${width}: action cluster overflows (actsRight=${m.actsRight}, cardRight=${m.cardRight}, acts=${m.actsText}, header=${m.headerText})`
        );
        assert.equal(m.deltaEllipsis, false, `${m.ticker} @${width}: Delta truncated (${m.deltaText})`);
        assert.equal(m.vsEllipsis, false, `${m.ticker} @${width}: to strike truncated (${m.vsText})`);
        assert.match(m.vsText, /^[+-]\d+\.\d% to strike$/, `${m.ticker} @${width}: to strike readout`);
        assert.equal(m.pill, false, `${m.ticker} @${width}: no Net P&L pill in the header`);
        assert.match(m.actsText, /Trade/);
        assert.match(m.actsText, /Close/);
        assert.match(m.actsText, /Edit/);
        assert.match(m.ctText, /\d+×\s*\$/);
        assert.equal(m.ctEllipsis, false, `${m.ticker} @${width}: contract count truncated (${m.ctText})`);
        if (m.ticker === 'AAPL') assert.match(m.ctText, /2×\s*\$200C/);
        if (m.ticker === 'MSFT') assert.match(m.ctText, /1×\s*\$400C/);
        if (m.ticker === 'AAPL' || m.ticker === 'MSFT') {
          assert.equal(m.heroWeight, 600, `${m.ticker} @${width}: Net P&L weight ${m.heroWeight} should be 600`);
          assert.ok(m.labelWeight <= m.heroWeight, `${m.ticker} @${width}: label weight ${m.labelWeight} heavier than figure ${m.heroWeight}`);
          assert.ok(m.heroSize > m.metaSize, `${m.ticker} @${width}: hero ${m.heroSize}px should beat meta ${m.metaSize}px`);
          assert.ok(m.heroSize >= m.factsSize, `${m.ticker} @${width}: hero ${m.heroSize}px at least the facts size ${m.factsSize}px`);
          assert.deepEqual(m.factsLabels.filter(s=>['Avg Cost','Mark','Net P&L (now)','Breakeven','Net at Risk'].includes(s)),
            ['Avg Cost','Mark','Net P&L (now)','Breakeven','Net at Risk']);
          assert.doesNotMatch(m.factsLabels.join(' '), /Cash Back/);
          if (m.ticker === 'AAPL') assert.match(m.recoverTxt, /recovered · /);
          if (m.ticker === 'MSFT') assert.match(m.recoverTxt, /HOUSE MONEY/);
        }
      }
      const googl = rows.find(r => r.ticker === 'GOOGL');
      assert.ok(googl.headerText.includes('-123.4% to strike'), `GOOGL @${width} missing wide to strike readout: ${googl.headerText}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});


test('LEAP phone header keeps the ⋯ and contract count in bounds at 390', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
    await page.evaluate(() => { if (typeof switchView === 'function') switchView('options'); });
    await page.waitForSelector('.leap-card.lc', { timeout: 20000 });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(500);
    const rows = await measure(page);
    for (const ticker of ['AAPL', 'MSFT']) {
      const m = rows.find(r => r.ticker === ticker);
      assert.ok(m, `${ticker} missing at 390`);
      assert.ok(m.inBounds, `${ticker} @390: ⋯ overflows (actsRight=${m.actsRight}, cardRight=${m.cardRight}, header=${m.headerText})`);
      assert.match(m.ctText, /\d+×\s*\$/);
      assert.equal(m.ctEllipsis, false, `${ticker} @390: count truncated (${m.ctText})`);
      assert.equal(m.heroWeight, 600, `${ticker} @390: Net P&L weight ${m.heroWeight} should be 600`);
    }
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});

// v476: phone header give-way. Every demo LEAP (open AAPL/MSFT and the closed TSLA, whose "-255d · theta" label and
// CLOSED badge pushed the ⋯ past the card) keeps the whole right-hand group, ⋯ included, inside the card at
// 360/375/390/414, with the 53.4px header (Wheel/v475 parity), the contract count and the 600-weight Net P&L intact.
test('LEAP phone header: ⋯ and right-side group inside the card for every demo LEAP at 360/375/390/414', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    for (const width of [360, 375, 390, 414]) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/, r => r.abort());
      const page = await ctx.newPage();
      await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
      await page.evaluate(() => { switchView('options'); toggleShowClosedLeaps(true); });
      await page.waitForSelector('.leap-card.lc[data-ticker="TSLA"]', { timeout: 20000 });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      await page.waitForTimeout(400);
      const rows = await page.evaluate(() => [...document.querySelectorAll('.leap-card.lc')].map(c => {
        const cr = c.getBoundingClientRect(), h = c.querySelector('.lc-h');
        const more = c.querySelector('.card-more'), mr = more.getBoundingClientRect(), rg = c.querySelector('.lc-h-right').getBoundingClientRect();
        const ct = c.querySelector('.lc-h2-ct') || h.querySelector('.lc-ct'), b = c.querySelector('.lc-facts .wl-cur b'), pill = h.querySelector('.lc-h-now b'), ts = h.querySelector('.lc-ts');
        return { t: c.dataset.ticker, cardL: cr.left, cardR: cr.right, moreL: mr.left, moreR: mr.right, moreW: mr.width, grpR: rg.right,
          hdr: +h.getBoundingClientRect().height.toFixed(1), ct: ct ? ct.textContent.trim() : '', ctClip: ct ? ct.scrollWidth > ct.clientWidth + 1 : true,
          w: b ? +getComputedStyle(b).fontWeight : 0, pill: !!(pill && pill.getBoundingClientRect().width > 0),
          ts: ts && ts.getBoundingClientRect().width > 0 ? ts.textContent.trim() : null, tsR: ts ? ts.getBoundingClientRect().right : 0 };
      }));
      assert.deepStrictEqual(rows.map(r => r.t).sort(), ['AAPL', 'META', 'MSFT', 'TSLA'], `@${width} all demo LEAPs present`);
      for (const r of rows) {
        assert.ok(r.moreW > 0, `${r.t} @${width}: ⋯ visible`);
        assert.ok(r.moreR <= r.cardR + 0.5 && r.moreL >= r.cardL - 0.5, `${r.t} @${width}: ⋯ outside the card (${r.moreL}-${r.moreR} vs card ${r.cardL}-${r.cardR})`);
        assert.ok(r.grpR <= r.cardR + 0.5, `${r.t} @${width}: right-side group past the card (${r.grpR} > ${r.cardR})`);
        assert.strictEqual(r.hdr, 53.4, `${r.t} @${width}: header height ${r.hdr} (parity 53.4)`);
        assert.match(r.ct, /\d+×\s*\$/, `${r.t} @${width}: contract count`);
        assert.strictEqual(r.ctClip, false, `${r.t} @${width}: contract count clipped`);
        assert.strictEqual(r.w, 600, `${r.t} @${width}: Net P&L weight`);
        assert.strictEqual(r.pill, false, `${r.t} @${width}: no Net P&L pill (it is slot 3 of the bar)`);
        if (r.t !== 'TSLA') assert.strictEqual(r.ts, null, `${r.t} @${width}: v505 moved the phone "to strike" readout into the To Strike tile`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});
