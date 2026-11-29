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
      const vs = hdr.querySelector('.lc-spot-vs');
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
        ctText: (hdr.querySelector('.lc-ct') && hdr.querySelector('.lc-ct').innerText || '').replace(/\s+/g, ' ').trim(),
        ctEllipsis: ellipsis(hdr.querySelector('.lc-ct'))
      });
    }
    return out;
  });
}

test('LEAP header action cluster stays within the card at 1280 and 1440 (AAPL, MSFT, GOOGL)', async (t) => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    for (const width of [1280, 1440]) {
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
        const pnl = clone.querySelector('.lc-h-now b');
        if (pnl) pnl.textContent = '+$123,456.78';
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
        assert.equal(m.vsEllipsis, false, `${m.ticker} @${width}: ITM/OTM truncated (${m.vsText})`);
        assert.match(m.actsText, /Trade/);
        assert.match(m.actsText, /Close/);
        assert.match(m.actsText, /Edit/);
        assert.match(m.ctText, /\d+×\s*\$/);
        assert.equal(m.ctEllipsis, false, `${m.ticker} @${width}: contract count truncated (${m.ctText})`);
        if (m.ticker === 'AAPL') assert.match(m.ctText, /2×\s*\$200C/);
        if (m.ticker === 'MSFT') assert.match(m.ctText, /1×\s*\$400C/);
      }
      const googl = rows.find(r => r.ticker === 'GOOGL');
      assert.ok(googl.headerText.includes('+$123,456.78') || googl.headerText.includes('$123,456.78'), `GOOGL @${width} missing big P&L: ${googl.headerText}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});
