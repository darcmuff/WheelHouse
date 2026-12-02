// v500: closed / expired LEAP cards — 5-tile closed strip (Avg Entry, Avg Exit, LEAP P&L, Shorts P&L, Campaign P&L), no stale open-position
// tiles (Mark / Breakeven / Remaining risk), no recovery bar, closed/expired date in the header instead of Δ / Xd / theta / Roll window,
// Tranches popup tie-out footer, and the grey lots-vs-close-details data check. UI only: the maths is the existing campaign ledger.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { extractFn } = require('./extract');

const ROOT = path.join(__dirname, '../app');
const HOOD = require('./fixtures/hood85-campaign.json');

// ---------- unit: leapLotsHealth ----------
const F = new Function(['leapLot', 'leapLotsHealth', 'esc', 'leapLotsHealthHtml'].map(extractFn).join('\n') + '\nreturn {leapLot,leapLotsHealth,leapLotsHealthHtml};')();
const base = (o = {}) => Object.assign({ id: 'T1', underlying: 'TSLA', type: 'C', side: 'long', strike: 310, expiry: '2027-03-19', status: 'closed', qty: 3, entryPrice: 40, fees: 1.62, closePrice: 12, closeDate: '2026-11-01', closeFees: 1.62 }, o);
const buy = (date, qty, price, fee) => ({ type: 'buy', date, qty, price, fee });
const sell = (date, qty, price, fee) => ({ type: 'sell', date, qty, price, fee });

test('data health: matching lots and close details are silent; open cards and card-without-lots are never flagged', () => {
  assert.deepEqual(F.leapLotsHealth(base({ lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 3, 12, 1.62)] })), []);
  assert.deepEqual(F.leapLotsHealth(base({ status: 'open', lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 3, 12, 9)] })), []);
  assert.deepEqual(F.leapLotsHealth(base()), []);
  assert.equal(F.leapLotsHealthHtml(base()), '');
});
test('data health: TSLA 3x $310C style drift (close fees 1.62 on the card, 2.22 in the sell fill) is flagged, grey and non-destructive', () => {
  const l = base({ lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 3, 12, 2.22)] });
  const h = F.leapLotsHealth(l);
  assert.equal(h.length, 1);
  assert.match(h[0], /Close fees: card \$1\.62, sell fill \$2\.22/);
  const html = F.leapLotsHealthHtml(l, 'lc-tr-health');
  assert.match(html, /class="lc-tr-health" role="note"/);
  assert.match(html, /nothing was changed/);
  assert.equal(l.closeFees, 1.62, 'card is not edited');
  assert.equal(l.lots[1].fee, 2.22);
});
test('data health: multi-sell cards compare against the last sell fill (what leapSyncFromLots writes), so legit trims are not flagged', () => {
  const l = base({ qty: 3, closePrice: 41, closeFees: 1.1, closeDate: '2026-03-10', lots: [buy('2026-01-02', 3, 33, 1), sell('2026-02-01', 1, 38, 0.55), sell('2026-03-10', 2, 41, 1.1)] });
  assert.deepEqual(F.leapLotsHealth(l), []);
});
test('data health: price/date drift, unsold contracts and a closed card with no sell are flagged; expired expects a $0 exit', () => {
  const p = F.leapLotsHealth(base({ closePrice: 13, lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 3, 12, 1.62)] }));
  assert.match(p.join(' '), /Close price: card \$13\.00, sell fill \$12\.00/);
  const d = F.leapLotsHealth(base({ closeDate: '2026-11-02', lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 3, 12, 1.62)] }));
  assert.match(d.join(' '), /Close date: card 2026-11-02, sell fill 2026-11-01/);
  assert.match(F.leapLotsHealth(base({ lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 2, 12, 1.62)] })).join(' '), /2 of 3 contracts sold/);
  assert.match(F.leapLotsHealth(base({ lots: [buy('2026-01-02', 3, 40, 1.62)] })).join(' '), /no sell fill/);
  assert.deepEqual(F.leapLotsHealth(base({ status: 'expired', closePrice: 0, closeFees: 0, closeDate: '2026-05-15', lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-05-15', 3, 0, 0)] })), []);
  assert.match(F.leapLotsHealth(base({ status: 'expired', closePrice: 0, closeFees: 0, closeDate: '2026-05-15', lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-05-15', 3, 2, 0)] })).join(' '), /Close price: card \$0\.00, sell fill \$2\.00/);
});

// ---------- browser ----------
function mime(fp) {
  if (fp.endsWith('.html')) return 'text/html; charset=utf-8';
  if (fp.endsWith('.css')) return 'text/css; charset=utf-8';
  if (fp.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (fp.endsWith('.svg')) return 'image/svg+xml';
  if (fp.endsWith('.png')) return 'image/png';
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

const SEED = () => {
  const L = o => Object.assign({ type: 'C', side: 'long', fees: 0, closeFees: 0, mark: 50, notes: '', wheelId: null }, o);
  return [
    // closed winning, no shorts (lots)
    L({ id: 'v5-win', groupId: 'v5-win', underlying: 'HOOD', qty: 3, strike: 85, expiry: '2027-12-17', status: 'closed', entryPrice: 33, entryDate: '2026-04-21', fees: 1.62, closePrice: 41, closeDate: '2026-07-23', closeFees: 1.89,
      lots: [buy('2026-04-21', 3, 33, 1.62), sell('2026-07-23', 3, 41, 1.89)] }),
    // closed losing campaign with ten shorts (the real HOOD $85C figures)
    ...HOOD.map(l => Object.assign({}, l, { id: 'v5-' + l.id, groupId: 'v5-' + (l.groupId), parentLeapId: l.parentLeapId ? 'v5-' + l.parentLeapId : undefined, mark: 50 })),
    // expired, all lost (TSLA 3x $450C style)
    L({ id: 'v5-exp', groupId: 'v5-exp', underlying: 'TSLA', qty: 3, strike: 450, expiry: '2026-05-15', status: 'expired', entryPrice: 86.16, entryDate: '2025-10-06', fees: 1.62, closePrice: 0, closeDate: '2026-05-15', closeFees: 0 }),
    // closed with fills that disagree with the close details
    L({ id: 'v5-drift', groupId: 'v5-drift', underlying: 'TSLA', qty: 3, strike: 310, expiry: '2027-03-19', status: 'closed', entryPrice: 40, entryDate: '2026-01-02', fees: 1.62, closePrice: 12, closeDate: '2026-11-01', closeFees: 1.62,
      lots: [buy('2026-01-02', 3, 40, 1.62), sell('2026-11-01', 3, 12, 2.22)] }),
  ];
};

async function load(browser, base, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height: height || 1400 }, deviceScaleFactor: 1 });
  await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/, r => r.abort());
  const page = await ctx.newPage();
  await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
  await page.evaluate(() => { switchView('options'); });
  await page.waitForSelector('.leap-card.lc', { timeout: 20000 });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.evaluate(seed => {
    const store = window._db;
    const keep = (store.opts || []).filter(o => !(o.id || '').startsWith('v5-'));
    store.opts = seed.concat(keep);
    if (typeof toggleShowClosedLeaps === 'function') toggleShowClosedLeaps(true);
    if (typeof collapsedLeaps !== 'undefined') collapsedLeaps.clear();
    switchView('options');
    document.querySelectorAll('.leap-card.lcw').forEach(c => {
      if (!(c.getAttribute('data-leap') || '').startsWith('v5-')) { c.style.display = 'none'; }
    });
  }, SEED());
  await page.waitForTimeout(300);
  return { ctx, page };
}

const CARDS = [
  { id: 'v5-win', label: 'closed winning', entry: '$33.00', entrySub: '$9,901.62 in', exit: '$41.00', exitSub: '$12,298.11 out', leap: '+$2,396.49', leapSub: '+24.2%', shorts: '$0.00', shortsSub: 'No shorts', camp: '+$2,396.49', closedLbl: 'Closed 23 Jul 26', tie: [239649, 0, 239649] },
  { id: 'v5-rhhood006'.replace('v5-rhhood006', 'v5-rhhood006'), label: 'closed losing with shorts', entry: '$33.00', entrySub: '$9,901.62 in', exit: '$41.00', exitSub: '$12,298.11 out', leap: '+$2,396.49', leapSub: '+24.2%', shorts: '-$2,901.81', shortsSub: '10 calls', camp: '-$505.32', closedLbl: 'Closed 23 Jul 26', tie: [239649, -290181, -50532] },
  { id: 'v5-exp', label: 'expired', entry: '$86.16', entrySub: '$25,849.62 in', exit: '$0.00', exitSub: 'Expired', leap: '-$25,849.62', leapSub: '-100.0%', shorts: '$0.00', shortsSub: 'No shorts', camp: '-$25,849.62', closedLbl: 'Expired 15 May 26', tie: [-2584962, 0, -2584962] },
];

async function cardInfo(page, id) {
  return page.evaluate(id => {
    const c = document.querySelector(`.leap-card.lcw[data-leap="${id}"]`);
    if (!c) return null;
    const tiles = [...c.querySelectorAll('.lc-body .lc-facts .wl-f')].map(t => ({ k: t.querySelector('span').textContent.trim(), b: t.querySelector('b').textContent.trim(), s: (t.querySelector('small') || {}).textContent || '' }));
    const strip = c.querySelector('.lc-facts-closed');
    return {
      tiles, tie: strip ? strip.getAttribute('data-tie') : null,
      body: c.querySelector('.lc-body').innerText,
      hasRecover: !!c.querySelector('.lc-recover'), hasBreak: !!c.querySelector('.lc-break'),
      header: c.querySelector('.lc-h').innerText, sub: (c.querySelector('.lc-sub') || {}).innerText || '',
      health: [...c.querySelectorAll('.lc-body .lc-health')].map(x => x.innerText),
    };
  }, id);
}

test('closed winning / closed losing with shorts / expired: 5 closed tiles, exact tie-out, no stale open-position tiles, no recovery bar, header date only', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const { ctx, page } = await load(browser, base, 1280);
    for (const c of CARDS) {
      const info = await cardInfo(page, c.id);
      assert.ok(info, `${c.label}: card rendered`);
      assert.deepEqual(info.tiles.map(t => t.k), ['Avg Entry', 'Avg Exit', 'LEAP P&L', 'Shorts P&L', 'Campaign P&L'], `${c.label} tiles`);
      const t = info.tiles;
      assert.deepEqual([t[0].b, t[0].s], [c.entry, c.entrySub], `${c.label} Avg Entry`);
      assert.deepEqual([t[1].b, t[1].s], [c.exit, c.exitSub], `${c.label} Avg Exit`);
      assert.deepEqual([t[2].b, t[2].s], [c.leap, c.leapSub], `${c.label} LEAP P&L`);
      assert.deepEqual([t[3].b, t[3].s], [c.shorts, c.shortsSub], `${c.label} Shorts P&L`);
      assert.equal(t[4].b, c.camp, `${c.label} Campaign P&L`);
      if (c.id === 'v5-rhhood006') assert.equal(t[4].s, '-5.1% · 93d', 'campaign sub');
      assert.doesNotMatch(info.body, /Mark|Breakeven|Remaining risk|Net at Risk|recovered|Cost basis/i, `${c.label}: stale open-position text`);
      assert.equal(info.hasRecover, false, `${c.label}: no recovery bar`);
      assert.equal(info.hasBreak, false, `${c.label}: no breakdown`);
      // exact tie-out in integer cents, and the visible figures equal the tie data
      const [a, b, s] = info.tie.split('|').map(Number);
      assert.deepEqual([a, b, s], c.tie, `${c.label} tie data`);
      assert.equal(a + b, s, `${c.label}: LEAP + Shorts === Campaign`);
      const cents = x => Math.round(parseFloat(x.replace(/[$,+]/g, '').replace('-', '-')) * 100);
      assert.equal(cents(t[2].b) + cents(t[3].b), cents(t[4].b), `${c.label}: visible tiles tie`);
      // header: end date only
      assert.ok(info.header.includes(c.closedLbl), `${c.label} header "${info.header.replace(/\n/g, ' ')}"`);
      assert.ok(info.sub === '' || info.sub.includes(c.closedLbl), `${c.label} sub line (hidden on desktop, or the closed date)`);
      assert.doesNotMatch(info.header + info.sub, /Δ|∆|Roll window|theta|\b\d+d\b/, `${c.label}: live Δ / dte / theta removed`);
      assert.equal(info.health.length, 0, `${c.label}: no data warning`);
    }
    const nan = await page.evaluate(() => (document.body.innerText.match(/\$NaN|NaN/g) || []).length);
    assert.equal(nan, 0, '$NaN');
    await ctx.close();
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
});

test('open LEAP card strip is unchanged (Mark / Breakeven / Net at Risk / recovery bar still render for open cards)', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
    await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/, r => r.abort());
    const page = await ctx.newPage();
    await page.goto(`${base}/demo`, { waitUntil: 'networkidle' });
    await page.evaluate(() => { switchView('options'); });
    await page.waitForSelector('.leap-card.lc', { timeout: 20000 });
    const r = await page.evaluate(() => {
      if (typeof collapsedLeaps !== 'undefined') collapsedLeaps.clear();
      switchView('options');
      const open = [...document.querySelectorAll('.leap-card.lcw.lc-open')];
      return open.map(c => ({ strip: !!c.querySelector('.lc-facts-closed'), text: c.querySelector('.lc-body') ? c.querySelector('.lc-body').innerText : '' }));
    });
    assert.ok(r.length >= 1, 'demo has open LEAPs');
    for (const c of r) { assert.equal(c.strip, false); assert.match(c.text, /Mark/); }
    await ctx.close();
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
});

test('Tranches popup: with shorts the footer ties LEAP + Shorts = Campaign and says Tranches lists LEAP fills only; no shorts keeps the old footer; drift shows a grey data check', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const { ctx, page } = await load(browser, base, 1280);
    const pop = id => page.evaluate(id => { const p = document.getElementById('lc-tr-' + id); return p ? { text: p.innerText, html: p.innerHTML } : null; }, id);
    const hood = await pop('v5-rhhood006');
    assert.ok(hood, 'popup present');
    assert.match(hood.text, /LEAP \+\$2,396\.49 · Shorts -\$2,901\.81 = Campaign -\$505\.32/);
    assert.match(hood.text, /Tranches lists LEAP fills only/);
    assert.doesNotMatch(hood.text, /figures of record/);
    assert.doesNotMatch(hood.html, /lc-tr-health/);
    const win = await pop('v5-win');
    assert.match(win.text, /Per-fill breakdown only\. The campaign's Net P&L, Net at Risk and recovered figures use weighted-average cost and are the figures of record\./);
    assert.doesNotMatch(win.text, /Shorts/);
    const drift = await pop('v5-drift');
    assert.match(drift.html, /<div class="lc-tr-health" role="note">/);
    assert.match(drift.text, /Close fees: card \$1\.62, sell fill \$2\.22/);
    const card = await cardInfo(page, 'v5-drift');
    assert.equal(card.health.length, 1, 'card shows the same grey data check');
    const grey = await page.evaluate(() => { const e = document.querySelector('.leap-card[data-leap="v5-drift"] .lc-body .lc-health'); const cs = getComputedStyle(e); return { r: cs.borderRadius, bg: cs.backgroundColor }; });
    assert.equal(grey.r, '6px');
    assert.match(grey.bg, /rgba\(255, 255, 255, 0\.0\d*\)/, 'grey (white tint), not amber/red');
    await ctx.close();
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
});

test('header: closed date is not clipped and the header does not overflow at 1280 / 1024 / 1440 (collapsed and expanded)', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    for (const width of [1280, 1024, 1440]) {
      const { ctx, page } = await load(browser, base, width);
      for (const mode of ['expanded', 'collapsed']) {
        if (mode === 'collapsed') {
          await page.evaluate(() => { [...document.querySelectorAll('.leap-card.lcw')].filter(c => /^v5-/.test(c.getAttribute('data-leap') || '')).forEach(c => toggleLeapExpand(c.getAttribute('data-leap'))); document.querySelectorAll('.leap-card.lcw').forEach(c => { if (!(c.getAttribute('data-leap') || '').startsWith('v5-')) c.style.display = 'none'; }); (window.fitLeapHeaders || window.sizeCollapsedHeaderTracks || (() => {}))(); });
          await page.waitForTimeout(250);
        }
        const rows = await page.evaluate(() => [...document.querySelectorAll('.leap-card.lcw')].filter(c => /^v5-/.test(c.getAttribute('data-leap')) && c.style.display !== 'none' && c.querySelector('.lc-dte-closed')).map(c => {
          const h = c.querySelector('.lc-h'), w = c.querySelector('.lc-dte-wrap'), hr = h.getBoundingClientRect(), wr = w ? w.getBoundingClientRect() : null;
          const pnl = c.querySelector('.lc-mini-pnl, .lc-mini-net, .wl-mini-pnl');
          const meta = c.querySelector('.lc-h-meta');
          return { id: c.getAttribute('data-leap'), hOver: h.scrollWidth - h.clientWidth, mOver: meta ? meta.scrollWidth - meta.clientWidth : 0,
            dteVisible: !!w && wr.width > 0 && getComputedStyle(w).display !== 'none', dteIn: !!w && wr.left >= hr.left - 1 && wr.right <= hr.right + 1,
            dteClip: w ? w.scrollWidth - w.clientWidth : 0, text: w ? w.innerText.trim() : '' };
        }));
        assert.ok(rows.length >= 4, `${mode} @${width}: rows ${rows.length}`);
        for (const r of rows) {
          assert.ok(r.hOver <= 1, `${mode} @${width} ${r.id} header overflow ${r.hOver}`);
          assert.ok(r.mOver <= 1, `${mode} @${width} ${r.id} meta overflow ${r.mOver}`);
          assert.ok(r.dteVisible, `${mode} @${width} ${r.id}: closed date hidden (${r.text})`);
          assert.ok(r.dteIn, `${mode} @${width} ${r.id}: closed date outside header`);
          assert.ok(r.dteClip <= 1, `${mode} @${width} ${r.id}: closed date clipped`);
        }
      }
      await ctx.close();
    }
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
});

test('phone 390: closed / expired cards expanded are clean — 0 overflow, 3-item tab bar, no $NaN, Tranches popup within the screen', async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-dev-shm-usage'] });
  try {
    const { ctx, page } = await load(browser, base, 390, 844);
    for (const c of CARDS) {
      const info = await cardInfo(page, c.id);
      assert.deepEqual(info.tiles.map(t => t.k), ['Avg Entry', 'Avg Exit', 'LEAP P&L', 'Shorts P&L', 'Campaign P&L'], `${c.label} @390`);
      assert.doesNotMatch(info.body, /Mark|Breakeven|Remaining risk/, `${c.label} @390`);
      assert.equal(info.hasRecover, false);
    }
    const m = await page.evaluate(() => {
      const de = document.documentElement, b = document.body;
      const cards = [...document.querySelectorAll('.leap-card.lcw')].filter(c => (c.getAttribute('data-leap') || '').startsWith('v5-') && c.style.display !== 'none');
      const bad = cards.filter(c => { const r = c.getBoundingClientRect(); return r.right > de.clientWidth + 1 || [...c.querySelectorAll('.lc-facts .wl-f')].some(t => { const q = t.getBoundingClientRect(); return q.right > de.clientWidth + 1 || t.scrollWidth > t.clientWidth + 1; }); }).map(c => c.getAttribute('data-leap'));
      const names = [...document.querySelectorAll('#tabbar .nav-item, #tabbar a, #tabbar button')].filter(el => el.offsetParent && getComputedStyle(el).display !== 'none').map(el => (el.innerText || '').trim()).filter(Boolean);
      return { overflow: Math.max(de.scrollWidth, b.scrollWidth) - de.clientWidth, nan: (document.body.innerText.match(/\$NaN/g) || []).length, tabs: names, bad };
    });
    assert.equal(m.overflow, 0, `390 overflow ${m.overflow}`);
    assert.equal(m.nan, 0);
    assert.equal(m.tabs.length, 3, `tab bar ${m.tabs.join(',')}`);
    assert.deepEqual(m.bad, [], 'tiles within the screen');
    // Tranches popup stays inside the viewport
    await page.evaluate(() => { const p = document.getElementById('lc-tr-v5-rhhood006'); p.hidden = false; });
    const pr = await page.evaluate(() => { const r = document.getElementById('lc-tr-v5-rhhood006').getBoundingClientRect(); return { l: r.left, r: r.right, w: document.documentElement.clientWidth, over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth }; });
    assert.ok(pr.l >= -1 && pr.r <= pr.w + 1, `popup ${JSON.stringify(pr)}`);
    assert.equal(pr.over, 0, 'no page overflow with popup open');
    await ctx.close();
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
});
