// tools-calc.test.js — /tools/ calculators: pure maths (app/tools/calc.js) matches the live app formulas,
// edge-case guards, static SEO pages, and zero footprint on /app and /demo.
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const X = require('./extract');
const C = require('../app/tools/calc.js');
const A = path.join(__dirname, '..', 'app'), T = path.join(A, 'tools');
const read = f => fs.readFileSync(path.join(A, f), 'utf8');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

// Live app functions, extracted from app/app.js so the parity checks never go stale.
const APP = new Function(X.extractConst('CREDITS') + X.extractConst('_effRollCache') +
  ['isCredit', 'walkLegPairs', 'normWheelShortStcClosers', 'withInferredRolls', 'buildRollChain', 'rollChainStatus', 'chainCapturedNow',
   'realisedPremium', 'shareRealisations', 'calcWheel', 'daysBetweenUTC', 'wheelPeakCapital', 'wheelCycleEndDate', 'cycleReturn',
   'rotationShareStats', 'wheelNetPnlNow'].map(X.extractFn).join('\n') +
  '\nlet db;return{set:d=>db=d,buildRollChain,rollChainStatus,chainCapturedNow,walkLegPairs,calcWheel,cycleReturn,rotationShareStats,wheelNetPnlNow};')();

const DEF_ROLL = { contracts: 1, type: 'put', mark: 1.60, legs: [{ strike: 160, premium: 3.20, buyBack: 5.10, fees: 0.65 }, { strike: 155, premium: 2.75, fees: 0.65 }] };
const DEF_WHEEL = { contracts: 1, strike: 50, cspCredits: 162, ccCredits: 118, dividends: 24, days: 74, price: 47.20 };

// Turn calculator legs into app trades (CSP → BTC+CSP per roll) and run the app's own chain maths.
function appChain(o) {
  const sh = o.contracts * 100, tr = [];
  o.legs.forEach((l, i) => {
    const last = i === o.legs.length - 1, rid = i ? 'r' + i : undefined;
    tr.push({ id: 's' + i, action: 'CSP', entered: day(-40 + i * 10), expiry: last ? day(30) : day(-35 + i * 10), strike: l.strike, shares: sh, premium: l.premium, fees: l.fees * o.contracts, total: Math.round((l.premium * sh - l.fees * o.contracts) * 100) / 100, rollId: rid, wheelId: 'w', ticker: 'AMD' });
    if (!last) tr.push({ id: 'b' + i, action: 'BTC', entered: day(-30 + i * 10), expiry: day(-35 + i * 10), strike: l.strike, shares: sh, premium: l.buyBack, fees: l.fees * o.contracts, total: Math.round((l.buyBack * sh + l.fees * o.contracts) * 100) / 100, rollId: 'r' + (i + 1), wheelId: 'w', ticker: 'AMD' });
  });
  const tip = 's' + (o.legs.length - 1);
  const ch = APP.buildRollChain(tr, tip);
  const open = APP.walkLegPairs(tr).open.find(x => x.id === tip);
  const st = APP.rollChainStatus(ch.trades, open, o.mark);
  return { ch, st, cap: APP.chainCapturedNow(ch.net, st.closeCost, ch.trades.length) };
}

test('2-leg rolled put: open leg green alone, chain underwater (the default example)', () => {
  const r = C.rolledChain(DEF_ROLL);
  assert.strictEqual(r.chainNetCredit, 83.05); assert.strictEqual(r.realised, -191.30); assert.strictEqual(r.openPnl, 114.35);
  assert.strictEqual(r.chainNow, -76.95); assert.strictEqual(r.capturedPct, -93); assert.strictEqual(r.openPct, 42);
  assert.strictEqual(r.breakevenBuyBack, 0.83); assert.strictEqual(r.assignedBasis, 154.17); assert.strictEqual(r.ifExpires, 83.05);
  assert.ok(r.openPnl > 0 && r.chainNow < 0, 'broker green, chain red');
});

test('2-leg and 3-leg chains match the app (buildRollChain, rollChainStatus, chainCapturedNow)', () => {
  const three = { contracts: 2, type: 'put', mark: 2.05, legs: [{ strike: 50, premium: 1.40, buyBack: 2.60, fees: 0.65 }, { strike: 48, premium: 1.95, buyBack: 2.20, fees: 0.65 }, { strike: 46, premium: 2.30, fees: 0.65 }] };
  for (const o of [DEF_ROLL, three]) {
    const r = C.rolledChain(o), a = appChain(o);
    assert.strictEqual(a.ch.trades.length, o.legs.length * 2 - 1);
    assert.strictEqual(r.chainNetCredit, Math.round(a.ch.net * 100) / 100);
    assert.strictEqual(r.chainNow, a.st.chainNow); assert.strictEqual(r.openPnl, a.st.openPnl); assert.strictEqual(r.closeCost, a.st.closeCost);
    assert.strictEqual(r.assignedBasis, a.st.assignedBasis); assert.strictEqual(r.capturedPct, a.cap.pct);
    assert.strictEqual(r.breakevenBuyBack, Math.round(a.ch.breakeven * 100) / 100);
  }
  const r3 = C.rolledChain(three);
  // 280 − 520 + 390 − 440 + 460 = 170, less $1.30 fees on each of 5 trades = 163.50; now = 163.50 − 410 = −246.50 → −151%
  assert.strictEqual(r3.chainNetCredit, 163.5); assert.strictEqual(r3.realised, -295.2); assert.strictEqual(r3.chainNow, -246.5); assert.strictEqual(r3.capturedPct, -151);
  assert.strictEqual(r3.capturedPct, Math.round(r3.chainNow / r3.chainNetCredit * 100));
});

test('net-debit roll: Chain Captured % and break-even buy-back hidden, never sign-flipped', () => {
  const r = C.rolledChain({ contracts: 1, mark: 0.40, legs: [{ premium: 1.00, buyBack: 4.00, fees: 0 }, { premium: 1.50, fees: 0 }] });
  assert.strictEqual(r.chainNetCredit, -150); assert.strictEqual(r.chainNow, -190);
  assert.strictEqual(r.capturedPct, null); assert.strictEqual(r.breakevenBuyBack, null);
  const zero = C.rolledChain({ contracts: 1, mark: 0.40, legs: [{ premium: 1.00, buyBack: 2.50, fees: 0 }, { premium: 1.50, fees: 0 }] });
  assert.strictEqual(zero.chainNetCredit, 0); assert.strictEqual(zero.capturedPct, null);
});

test('blank or bad mark: open MTM, chain now and Chain Captured % fall back to null (dash), totals still shown', () => {
  for (const mark of ['', null, undefined, 'abc', -1]) {
    const r = C.rolledChain({ ...DEF_ROLL, mark });
    assert.strictEqual(r.ok, true); assert.strictEqual(r.openPnl, null); assert.strictEqual(r.chainNow, null); assert.strictEqual(r.capturedPct, null);
    assert.strictEqual(r.chainNetCredit, 83.05); assert.strictEqual(r.realised, -191.30);
  }
  const zeroMark = C.rolledChain({ ...DEF_ROLL, mark: 0 });
  assert.strictEqual(zeroMark.chainNow, 83.05); assert.strictEqual(zeroMark.capturedPct, 100);
});

test('single leg never shows Chain Captured %; missing inputs are errors, not zeros', () => {
  const one = C.rolledChain({ contracts: 1, mark: 1, legs: [{ premium: 2 }] });
  assert.strictEqual(one.capturedPct, null);
  assert.deepStrictEqual(C.rolledChain({ contracts: 1, mark: 1, legs: [{ premium: 2 }, { premium: '' }] }).errors, ['leg1.buyBack', 'leg2.premium']);
  assert.deepStrictEqual(C.rolledChain({ ...DEF_ROLL, contracts: 1.5 }).errors, ['contracts']);
});

test('multi-contract and fee scaling: dollars scale with contracts, % does not', () => {
  const one = C.rolledChain({ ...DEF_ROLL, legs: DEF_ROLL.legs.map(l => ({ ...l, fees: 0 })) });
  const five = C.rolledChain({ ...DEF_ROLL, contracts: 5, legs: DEF_ROLL.legs.map(l => ({ ...l, fees: 0 })) });
  assert.strictEqual(five.chainNetCredit, Math.round(one.chainNetCredit * 5 * 100) / 100);
  assert.strictEqual(five.chainNow, Math.round(one.chainNow * 5 * 100) / 100);
  assert.strictEqual(five.capturedPct, one.capturedPct); assert.strictEqual(five.breakevenBuyBack, one.breakevenBuyBack);
  // Fees: $0.65 × contracts on each of the 3 trades
  const f5 = C.rolledChain({ ...DEF_ROLL, contracts: 5 });
  assert.strictEqual(Math.round((five.chainNetCredit - f5.chainNetCredit) * 100) / 100, 9.75);
  assert.strictEqual(Math.round((one.chainNetCredit - C.rolledChain(DEF_ROLL).chainNetCredit) * 100) / 100, 1.95);
  assert.strictEqual(f5.legs[0].sellTotal, 1596.75); assert.strictEqual(f5.legs[0].closeTotal, 2553.25);
});

test('wheel: adjusted cost basis, realised, AROC, unrealised and Net P&L (now) match the app on the same trades', () => {
  const r = C.wheelBasis(DEF_WHEEL);
  assert.strictEqual(r.breakeven, 46.96); assert.strictEqual(r.realised, 304); assert.strictEqual(r.capital, 5000);
  assert.strictEqual(r.unrealised, -280); assert.strictEqual(r.netNow, 24); assert.strictEqual(r.aroc.toFixed(1), '30.0'); assert.strictEqual(r.roc.toFixed(1), '6.1');
  // Same wheel as app trades: two expired puts + assigned put ($162), IN at $50, expired call $118, $24 dividend, 74 days.
  const W = { id: 'w1', status: 'open', ticker: 'X' };
  const tr = [{ id: 'a', action: 'CSP', entered: '2026-01-01', expiry: '2026-01-16', strike: 50, shares: 100, premium: 0.6, total: 60 },
    { id: 'b', action: 'CSP', entered: '2026-01-19', expiry: '2026-02-06', strike: 50, shares: 100, premium: 0.52, total: 52 },
    { id: 'c', action: 'CSP', entered: '2026-02-09', expiry: '2026-02-27', strike: 50, shares: 100, premium: 0.5, total: 50 },
    { id: 'd', action: 'IN', entered: '2026-02-27', strike: 50, shares: 100, price: 50, total: 5000 },
    { id: 'e', action: 'STOC', entered: '2026-03-02', expiry: '2026-03-13', strike: 52, shares: 100, premium: 1.18, total: 118 },
    { id: 'f', action: 'DIV', entered: '2026-03-10', total: 24 }].map(t => ({ ...t, wheelId: 'w1', ticker: 'X' }));
  APP.set({ trades: tr, wheels: [W] });
  const m = APP.calcWheel(W), rss = APP.rotationShareStats(W, tr, () => 47.2), cr = APP.cycleReturn(W, m, rss, 24, '2026-03-16');
  assert.strictEqual(r.breakeven, m.breakeven); assert.strictEqual(r.realised, m.realisedPnL); assert.strictEqual(r.capital, cr.cap);
  assert.strictEqual(r.days, cr.days); assert.strictEqual(r.roc, cr.raw); assert.strictEqual(r.aroc, cr.ann); assert.strictEqual(r.unrealised, rss.unrealised);
  assert.strictEqual(r.netNow, APP.wheelNetPnlNow({ realised: m.realisedPnL, hasOpenOption: false, hasOpenShares: true, sharesPriced: true, openSharePnl: rss.unrealised }));
});

test('wheel scales with contracts; no price means no unrealised or Net P&L (now)', () => {
  const r = C.wheelBasis({ ...DEF_WHEEL, contracts: 3, cspCredits: 486, ccCredits: 354, dividends: 72, price: '' });
  assert.strictEqual(r.shares, 300); assert.strictEqual(r.breakeven, 46.96); assert.strictEqual(r.capital, 15000);
  assert.strictEqual(r.aroc.toFixed(1), '30.0'); assert.strictEqual(r.unrealised, null); assert.strictEqual(r.netNow, null);
});

test('AROC guards: 0 days, blank days, $0 capital, and under 14 days (ROC only)', () => {
  const z = C.wheelBasis({ ...DEF_WHEEL, days: 0 });
  assert.strictEqual(z.aroc, null); assert.strictEqual(z.arocNote, 'no-days'); assert.ok(isFinite(z.roc));
  assert.strictEqual(C.wheelBasis({ ...DEF_WHEEL, days: '' }).aroc, null);
  const c0 = C.wheelBasis({ ...DEF_WHEEL, strike: 0 });
  assert.strictEqual(c0.aroc, null); assert.strictEqual(c0.roc, null); assert.strictEqual(c0.arocNote, 'no-capital');
  const young = C.wheelBasis({ ...DEF_WHEEL, days: 10 });
  assert.strictEqual(young.aroc, null); assert.strictEqual(young.arocNote, 'under-14-days'); assert.strictEqual(young.roc, 6.08);
  assert.ok(isFinite(C.wheelBasis({ ...DEF_WHEEL, days: 14 }).aroc));
  assert.deepStrictEqual(C.wheelBasis({ contracts: 0, strike: '' }).errors, ['contracts', 'strike']);
});

const PAGES = { 'tools/index.html': 'https://optrack.app/tools/', 'tools/rolled-option-calculator/index.html': 'https://optrack.app/tools/rolled-option-calculator/', 'tools/wheel-cost-basis-calculator/index.html': 'https://optrack.app/tools/wheel-cost-basis-calculator/' };
const CTA = 'Track every roll automatically — try the live demo, no sign-up needed';

test('tool pages: static SEO head, JSON-LD, one demo CTA, FAQ in raw HTML, no X Pixel', () => {
  const titles = new Set(), descs = new Set();
  for (const [f, url] of Object.entries(PAGES)) {
    const h = read(f);
    const title = (h.match(/<title>([^<]+)<\/title>/) || [])[1], desc = (h.match(/<meta name="description" content="([^"]+)">/) || [])[1];
    assert.ok(title && desc, f); titles.add(title); descs.add(desc); assert.ok(desc.length <= 170, f + ' description length');
    assert.ok(h.includes(`<link rel="canonical" href="${url}">`) && h.includes(`<meta property="og:url" content="${url}">`), f);
    ['og:title', 'og:description', 'og:image', 'twitter:card'].forEach(k => assert.ok(h.includes(k), f + ' ' + k));
    const img = (h.match(/og:image" content="https:\/\/optrack\.app\/(tools\/og-[a-z]+\.png)"/) || [])[1];
    assert.ok(img && fs.existsSync(path.join(A, img)), f + ' og image file');
    const lds = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    assert.ok(lds.length >= 1, f);
    assert.strictEqual((h.match(/href="https:\/\/optrack\.app\/demo"/g) || []).length, 1, f + ' one CTA');
    assert.ok(h.includes(`<a class="go" href="https://optrack.app/demo">${CTA}</a>`), f + ' CTA text');
    assert.ok(!/x-pixel|tw-riuhw|twq|ads-twitter/.test(h), f + ' no X Pixel');
    if (f !== 'tools/index.html') {
      const faq = lds.find(x => x['@type'] === 'FAQPage'), app = lds.find(x => x['@type'] === 'SoftwareApplication');
      assert.ok(faq && app, f + ' schema');
      faq.mainEntity.forEach(q => assert.ok(h.includes('<summary>' + q.name.replace(/&/g, '&amp;') + '</summary>'), f + ' FAQ in HTML: ' + q.name));
      assert.ok(/<h2>Worked example/.test(h), f + ' worked example');
      assert.ok(h.includes('src="/tools/calc.js?v='), f + ' uses calc.js');
    }
  }
  assert.strictEqual(titles.size, 3); assert.strictEqual(descs.size, 3);
  for (const f of fs.readdirSync(T).filter(f => /\.(js|css)$/.test(f))) assert.ok(!/tw-riuhw|twq\(|x-pixel/.test(fs.readFileSync(path.join(T, f), 'utf8')), f);
});

test('pre-rendered outputs match the module for the default examples', () => {
  const h = read('tools/rolled-option-calculator/index.html'), r = C.rolledChain(DEF_ROLL);
  const has = (id, v) => assert.ok(new RegExp('id="' + id + '"[^>]*>' + v.replace(/[$.+]/g, '\\$&')).test(h), id + ' ' + v);
  has('o-broker', C.money(r.openPnl, true)); has('o-chain', C.money(r.chainNow, true)); has('o-net', C.money(r.chainNetCredit, true));
  has('o-real', C.money(r.realised, true)); has('o-mtm', C.money(r.openPnl, true)); has('o-cap', r.capturedPct + '%'); has('o-be', C.money(r.breakevenBuyBack)); has('o-asg', C.money(r.assignedBasis));
  const w = read('tools/wheel-cost-basis-calculator/index.html'), b = C.wheelBasis(DEF_WHEEL);
  const hw = (id, v) => assert.ok(new RegExp('id="' + id + '"[^>]*>' + v.replace(/[$.+]/g, '\\$&')).test(w), id + ' ' + v);
  hw('o-be', C.money(b.breakeven)); hw('o-real', C.money(b.realised, true)); hw('o-cap', C.money(b.capital)); hw('o-aroc', C.pct(b.aroc, 1)); hw('o-unr', C.money(b.unrealised, true)); hw('o-now', C.money(b.netNow, true));
});

test('sitemap, robots and the landing tools strip list the three tool URLs; paths are not rewritten to the app shell', () => {
  const sm = read('sitemap.xml'), L = read('landing.html'), R = read('_redirects');
  for (const url of Object.values(PAGES)) assert.ok(sm.includes('<loc>' + url + '</loc>'), url);
  assert.ok(read('robots.txt').includes('Sitemap: https://optrack.app/sitemap.xml'));
  const strip = (L.match(/<section id="tools">[\s\S]*?<\/section>/) || [''])[0];
  ['/tools/', '/tools/rolled-option-calculator/', '/tools/wheel-cost-basis-calculator/'].forEach(u => assert.ok(strip.includes('href="' + u + '"'), 'tools strip ' + u));
  R.split('\n').filter(l => l.trim() && !l.startsWith('#')).forEach(l => { const from = l.trim().split(/\s+/)[0]; assert.ok(!/^\/(tools|\*)/.test(from), 'no rewrite over /tools: ' + l); });
});

test('zero footprint on /app and /demo: the app shell and service worker precache never reference /tools/', () => {
  assert.ok(!/\/?tools\//.test(read('index.html')), 'index.html');
  const sw = read('sw.js'); const st = sw.slice(sw.indexOf('const STATIC'), sw.indexOf('];', sw.indexOf('const STATIC')));
  assert.ok(!/tools/.test(st), 'sw STATIC');
  assert.ok(!/OT_CALC|tools\/calc\.js/.test(read('app.js')), 'app.js');
});
