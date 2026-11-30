// leapcampaign.test.js — LEAPS Campaign & House Money (weighted-average lots)
const test = require('node:test');
const assert = require('node:assert');
const { extractFn } = require('./extract');

const OPTS = new Function(extractFn('optionsLib') + '\nreturn optionsLib();')();
const names = [
  'leapLot', 'leapLotsFrom', 'leapRunLots', 'leapTimeValueLeft', 'leapDteState',
  'leapCampaignStripOn', 'leapCampaign', 'leapSyncFromLots', 'leapApplyBuy',
  'leapApplySell', 'leapBuyPreview', 'leapSellPreview'
];
const F = new Function('OPTS', names.map(extractFn).join('\n') + '\nreturn {' + names.join(',') + '};')(OPTS);

const r2 = n => Math.round(n * 100) / 100;
const leap = (o = {}) => Object.assign({
  id: 'L1', groupId: 'L1', underlying: 'AAPL', type: 'C', side: 'long',
  strike: 150, expiry: '2028-01-21', qty: 5, entryPrice: 20, entryDate: '2026-01-02',
  fees: 6.50, status: 'open', mark: 25, closePrice: null, closeDate: null, closeFees: 0
}, o);
const short = (o = {}) => Object.assign({
  id: 'S1', groupId: 'S1', parentLeapId: 'L1', underlying: 'AAPL', type: 'C', side: 'short',
  strike: 200, expiry: '2026-06-18', qty: 1, entryPrice: 4, entryDate: '2026-02-01',
  fees: 1.30, status: 'closed', closePrice: 0.5, closeDate: '2026-03-01', closeFees: 1.30
}, o);

function ident(C) {
  if (C.netPnlNow == null) return null;
  return r2(C.recovered + (C.openLeapMv || 0) + (C.hasOpenShort ? C.shortOpenMtm : 0) - C.deployed);
}

test('legacy single-lot open: lots, cost with fees, avg, identity', () => {
  const l = leap();
  const lots = F.leapLotsFrom(l);
  assert.strictEqual(lots.length, 1);
  assert.strictEqual(lots[0].type, 'buy');
  assert.strictEqual(lots[0].qty, 5);
  assert.strictEqual(lots[0].price, 20);
  assert.strictEqual(lots[0].fee, 6.5);
  const C = F.leapCampaign(l, []);
  assert.strictEqual(C.openQty, 5);
  assert.strictEqual(C.buyLots, 1);
  assert.strictEqual(C.sellLots, 0);
  assert.strictEqual(C.deployed, 10006.5);
  assert.strictEqual(C.remainingCost, 10006.5);
  assert.strictEqual(r2(C.avgCostPerShare), 20.01);
  assert.strictEqual(C.openLeapMv, 12500);
  assert.strictEqual(C.realised, 0);
  assert.strictEqual(C.unrealised, 2493.5);
  assert.strictEqual(C.netPnlNow, 2493.5);
  assert.strictEqual(C.netAtRisk, 10006.5);
  assert.strictEqual(C.houseMoney, false);
  assert.strictEqual(ident(C), C.netPnlNow);
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('legacy closed LEAP becomes one buy lot and one sell lot, zero data loss', () => {
  const l = leap({ status: 'closed', closePrice: 36, closeDate: '2026-09-01', closeFees: 1, mark: null });
  const lots = F.leapLotsFrom(l);
  assert.strictEqual(lots.length, 2);
  assert.strictEqual(lots[0].type, 'buy');
  assert.strictEqual(lots[0].qty, 5);
  assert.strictEqual(lots[0].price, 20);
  assert.strictEqual(lots[0].fee, 6.5);
  assert.strictEqual(lots[1].type, 'sell');
  assert.strictEqual(lots[1].qty, 5);
  assert.strictEqual(lots[1].price, 36);
  assert.strictEqual(lots[1].fee, 1);
  const C = F.leapCampaign(l, []);
  assert.strictEqual(C.openQty, 0);
  // proceeds 36*500 - 1 = 17999; cost 10006.50; trim = 7992.50
  assert.strictEqual(C.trimRealised, 7992.5);
  assert.strictEqual(C.realised, 7992.5);
  assert.strictEqual(C.netPnlNow, 7992.5);
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('legacy expired LEAP is a sell at $0, not a dropped close', () => {
  const l = leap({ status: 'expired', closePrice: 0, closeDate: '2028-01-21', closeFees: 0, mark: null });
  const lots = F.leapLotsFrom(l);
  assert.strictEqual(lots[1].type, 'sell');
  assert.strictEqual(lots[1].price, 0);
  const C = F.leapCampaign(l, []);
  assert.strictEqual(C.openQty, 0);
  assert.strictEqual(C.trimRealised, -10006.5);
  assert.strictEqual(C.netPnlNow, -10006.5);
});

test('scale-in weighted average cost includes fees on both buys', () => {
  const first = leap();
  const added = F.leapApplyBuy(first, { qty: 2, price: 30, fee: 2.60, date: '2026-03-15' });
  assert.strictEqual(added.lots.length, 2);
  assert.strictEqual(added.qty, 7);
  const C = F.leapCampaign(added, []);
  assert.strictEqual(C.deployed, 16009.1); // 10006.50 + 6002.60
  assert.strictEqual(C.openQty, 7);
  assert.strictEqual(r2(C.avgCostPerShare), r2(16009.1 / 700));
  assert.strictEqual(C.buyLots, 2);
  assert.ok(C.lots[0].price === 20 && C.lots[1].price === 30, 'original entry price is kept on its lot');
  // synced entryPrice is the fee-inclusive average, fees field 0 so cost is not double-counted
  assert.strictEqual(added.fees, 0);
  assert.strictEqual(r2(added.entryPrice * 100 * added.qty), C.remainingCost);
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('buy → buy → sell → buy keeps a running average and banks trim P&L net of fees', () => {
  let l = leap();
  l = F.leapApplyBuy(l, { qty: 2, price: 30, fee: 2.60, date: '2026-03-15' });
  const afterBuys = F.leapCampaign(l, []);
  const sold = F.leapApplySell(l, { qty: 2, price: 28, fee: 2, date: '2026-04-10' });
  assert.ok(!sold.err);
  l = sold.leg;
  const afterSell = F.leapCampaign(l, []);
  assert.strictEqual(afterSell.openQty, 5);
  assert.strictEqual(afterSell.sellLots, 1);
  const proceeds = 28 * 200 - 2; // 5598
  const costSold = r2(2 * afterBuys.avgCostPerShare * 100);
  assert.strictEqual(afterSell.trimRealised, r2(proceeds - costSold));
  assert.strictEqual(afterSell.recoveredSells, 5598);
  // re-buy
  l = F.leapApplyBuy(l, { qty: 1, price: 18, fee: 1.05, date: '2026-05-01' });
  const C = F.leapCampaign(l, []);
  assert.strictEqual(C.openQty, 6);
  assert.strictEqual(C.buyLots, 3);
  assert.strictEqual(C.sellLots, 1);
  assert.strictEqual(C.deployed, r2(16009.1 + 1801.05));
  assert.strictEqual(C.trimRealised, afterSell.trimRealised);
  assert.strictEqual(C.identity, C.netPnlNow);
  assert.ok(l.lots.some(x => x.type === 'buy' && x.price === 20));
  assert.ok(l.lots.some(x => x.type === 'buy' && x.price === 30));
  assert.ok(l.lots.some(x => x.type === 'sell' && x.price === 28));
  assert.ok(l.lots.some(x => x.type === 'buy' && x.price === 18));
});

test('short-call history stays on the same card after a partial sell (same id, shorts still attach)', () => {
  const l0 = leap();
  const sold = F.leapApplySell(l0, { qty: 2, price: 28, fee: 2, date: '2026-04-10' });
  assert.strictEqual(sold.leg.id, 'L1');
  assert.strictEqual(sold.leg.groupId, 'L1');
  assert.strictEqual(sold.leg.status, 'open');
  assert.strictEqual(sold.leg.qty, 3);
  const sh = [short()];
  const C = F.leapCampaign(sold.leg, sh);
  assert.ok(C.shortRealised !== 0);
  assert.strictEqual(C.realised, r2(C.trimRealised + C.shortRealised));
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('House Money flip from trims alone', () => {
  const l0 = leap({ qty: 2, entryPrice: 10, fees: 0, mark: 12 });
  const sold = F.leapApplySell(l0, { qty: 1, price: 25, fee: 0, date: '2026-06-01' });
  const C = F.leapCampaign(sold.leg, []);
  assert.strictEqual(C.deployed, 2000);
  assert.strictEqual(C.recovered, 2500);
  assert.strictEqual(C.houseMoney, true);
  assert.strictEqual(C.houseSurplus, 500);
  assert.strictEqual(C.netAtRisk, 0);
  assert.strictEqual(C.openQty, 1);
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('House Money flip from short calls alone', () => {
  // one short, realised: openCredit 4*100-1.30=398.70, close 0.5*100+1.30=51.30, pnl=347.40 — not enough
  // use a richer closed short: sold at 14, bought back at 0.50, 1 contract, fees 1.30 / 1.30
  const rich = short({ entryPrice: 14, closePrice: 0.5 });
  const C = F.leapCampaign(leap({ qty: 1, entryPrice: 10, fees: 0, mark: 11 }), [rich]);
  // deployed 1000; short realised = (14*100-1.30) - (0.5*100+1.30) = 1398.70 - 51.30 = 1347.40
  assert.ok(C.shortRealised > 1000, C.shortRealised);
  assert.strictEqual(C.recoveredSells, 0);
  assert.strictEqual(C.houseMoney, true);
  assert.strictEqual(C.netAtRisk, 0);
  assert.ok(C.houseSurplus > 0);
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('House Money flip from trims and short calls combined', () => {
  // buy 2 @ 20 = 4000; sell 1 @ 15 = 1500 (loss trim); short income must cover the gap
  const l0 = leap({ qty: 2, entryPrice: 20, fees: 0, mark: 21 });
  const sold = F.leapApplySell(l0, { qty: 1, price: 15, fee: 0, date: '2026-06-01' });
  const rich = short({ entryPrice: 28, closePrice: 0.25, fees: 1, closeFees: 1, qty: 1 });
  const C = F.leapCampaign(sold.leg, [rich]);
  assert.strictEqual(C.deployed, 4000);
  assert.strictEqual(C.recoveredSells, 1500);
  assert.ok(C.shortRealised > 2500, C.shortRealised);
  assert.ok(C.recovered >= C.deployed);
  assert.strictEqual(C.houseMoney, true);
  assert.strictEqual(C.openQty, 1);
  assert.strictEqual(C.identity, C.netPnlNow);
});

test('cash-flow-to-Net-P&L identity holds with open short MTM', () => {
  const openSh = short({ status: 'open', closePrice: null, closeDate: null, closeFees: 0, mark: 1.10, entryPrice: 4, fees: 1.30 });
  const C = F.leapCampaign(leap(), [openSh]);
  assert.strictEqual(C.hasOpenShort, true);
  assert.ok(C.shortOpenMtm !== 0);
  assert.strictEqual(C.unpriced, false);
  assert.strictEqual(C.identity, C.netPnlNow);
  assert.strictEqual(ident(C), C.netPnlNow);
});

test('campaign strip is off for a single buy lot with no shorts, on for 2+ events', () => {
  const one = F.leapRunLots(F.leapLotsFrom(leap()));
  assert.strictEqual(F.leapCampaignStripOn(one, []), false);
  const twoBuys = F.leapRunLots([
    { type: 'buy', qty: 2, price: 20, fee: 1, date: '2026-01-01' },
    { type: 'buy', qty: 1, price: 22, fee: 1, date: '2026-02-01' }
  ]);
  assert.strictEqual(F.leapCampaignStripOn(twoBuys, []), true);
  const sell = F.leapRunLots([
    { type: 'buy', qty: 2, price: 20, fee: 1, date: '2026-01-01' },
    { type: 'sell', qty: 1, price: 24, fee: 1, date: '2026-02-01' }
  ]);
  assert.strictEqual(F.leapCampaignStripOn(sell, []), true);
  assert.strictEqual(F.leapCampaignStripOn(one, [short()]), true);
});

test('DTE boundary states: 181 normal, 180 and 61 roll window, 60 and 0 theta cue', () => {
  const a = F.leapDteState(181);
  assert.strictEqual(a.tone, 'ok');
  assert.strictEqual(a.label, '181d');
  assert.strictEqual(a.cue, '');
  const b = F.leapDteState(180);
  assert.strictEqual(b.tone, 'roll');
  assert.strictEqual(b.cue, 'Roll window');
  const c = F.leapDteState(61);
  assert.strictEqual(c.tone, 'roll');
  assert.strictEqual(c.cue, 'Roll window');
  const d = F.leapDteState(60);
  assert.strictEqual(d.tone, 'theta');
  assert.ok(/60d/.test(d.cue) || /theta/.test(d.cue));
  assert.strictEqual(d.label, '60d');
  const e = F.leapDteState(0);
  assert.strictEqual(e.tone, 'theta');
  assert.ok(/theta/.test(e.cue) || /60d/.test(e.cue));
  assert.strictEqual(e.label, '0d');
});

test('ITM extrinsic value is mark minus intrinsic; hidden when unpriced or OTM', () => {
  assert.strictEqual(F.leapTimeValueLeft(120, 100, 28), 8);
  assert.strictEqual(F.leapTimeValueLeft(100, 100, 4), null); // ATM / not ITM
  assert.strictEqual(F.leapTimeValueLeft(90, 100, 5), null); // OTM
  assert.strictEqual(F.leapTimeValueLeft(120, 100, null), null);
  assert.strictEqual(F.leapTimeValueLeft(null, 100, 28), null);
});

test('unpriced dash fallback: open LEAP or open short without a mark → netPnlNow is null', () => {
  const noMark = F.leapCampaign(leap({ mark: null }), []);
  assert.strictEqual(noMark.netPnlNow, null);
  assert.strictEqual(noMark.unpriced, true);
  assert.strictEqual(noMark.unrealised, null);
  const openSh = short({ status: 'open', mark: null, closePrice: null, closeDate: null });
  const noShortMark = F.leapCampaign(leap({ mark: 25 }), [openSh]);
  assert.strictEqual(noShortMark.netPnlNow, null);
  assert.strictEqual(noShortMark.unpriced, true);
  // realised is still known
  assert.ok(typeof noShortMark.realised === 'number');
});

test('Buy more preview shows new avg, previous avg and breakeven', () => {
  const p = F.leapBuyPreview(leap(), 2, 30, 2.60);
  assert.ok(p.newAvg > 20);
  assert.strictEqual(r2(p.was), 20.01);
  assert.strictEqual(p.breakeven, r2(150 + p.newAvg));
});

test('Sell some preview: trim P&L, post-trim net at risk, remaining contracts, House Money flip', () => {
  const l = leap({ qty: 2, entryPrice: 10, fees: 0, mark: 12 });
  const p = F.leapSellPreview(l, [], 1, 25, 0, '2026-06-01');
  assert.ok(!p.err);
  assert.strictEqual(p.trimPnl, 1500); // 2500 proceeds - 1000 cost
  assert.strictEqual(p.remainQty, 1);
  assert.strictEqual(p.houseMoney, true);
  assert.strictEqual(p.houseSurplus, 500);
  assert.strictEqual(p.netAtRisk, 0);
});

test('Sell some will not sell more than is open', () => {
  const r = F.leapApplySell(leap({ qty: 2 }), { qty: 3, price: 28, fee: 0, date: '2026-04-10' });
  assert.ok(r.err);
  assert.match(r.err, /Only 2/);
});

const fs=require('fs');
const path=require('path');
const css=fs.readFileSync(path.join(__dirname,'../app/app.css'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
test('LEAP header padding and ticker scale match the Wheel header template',()=>{
  assert.match(css,/\.wc>\.rot-header\{padding:1\.125rem 1\.375rem 0\.25rem!important\}/);
  assert.match(css,/\.lcw>\.lc-h\{padding:1\.125rem 1\.375rem 0\.25rem!important/);
  assert.match(css,/\.wc \.rot-ticker\{font-size:1\.125rem!important/);
  assert.match(css,/\.lcw>\.lc-h \.rot-ticker,\.lcw>\.lc-h \.lc-tk\{font-size:1\.125rem!important/);
  assert.match(css,/\.lcw>\.lc-h \.lc-h-now\{display:inline-flex;flex-direction:row/);
});
test('Buy more and Sell some modals use a 2×2 field grid on phones',()=>{
  assert.match(html,/class="lc-lot-grid"/);
  assert.match(html,/class="lc-lot-grid lc-lot-grid-sell"/);
  assert.match(css,/@media\(max-width:700px\)[\s\S]*?\.lc-lot-grid,\s*\.lc-lot-grid\.lc-lot-grid-sell\{grid-template-columns:1fr 1fr\}/);
});
test('LEAP facts strip uses Wheel label/value tokens and a uniform 5-column grid',()=>{
  assert.match(css,/\.lcw \.lc-facts \.wl-f span\{font-size:0\.78rem;color:var\(--text3\)\}/);
  assert.match(css,/\.lcw \.lc-facts \.wl-f b,\s*\.lcw \.lc-facts \.wl-f\.wl-be b\{font-size:0\.825rem;line-height:1\.2;font-weight:480;color:rgba\(255,255,255,\.92\)\}/);
  assert.match(css,/\.lcw>\.lc-h \.lc-h-now b\{[^}]*font-size:0\.9375rem;[^}]*font-weight:600/);
  assert.match(css,/\.lcw>\.lc-h \.lc-now-k\{[^}]*font-weight:480/);
  assert.match(css,/@media\(max-width:700px\)[\s\S]*?\.lcw>\.lc-h \.lc-h-now b\{[^}]*font-size:0\.9375rem;[^}]*font-weight:600/);
  // v468: the LEAP carbon texture is at the Wheel card's strength (.85) so both surfaces match exactly
  assert.match(css,/\.lcw>\.lc-tex\{[^}]*opacity:\s*\.85/);
  assert.match(css,/\.lcw \.lc-facts\{[^}]*display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(css,/\.lcw \.lc-facts>\.wl-f,\s*\.lcw \.lc-facts>\.wl-f:last-child:not\(:first-child\)\{text-align:left!important/);
});

const hdrFns = new Function(
  extractFn('esc') + '\n' + extractFn('leapHeaderRightHtml') +
  '\nreturn {leapHeaderRightHtml};'
)();

test('Buy more and Sell some are in the LEAP header action group, not the trades list', () => {
  const js = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  const pmcc = js.slice(js.indexOf('function renderPmcc'), js.indexOf('function pmccDeleteLegFrom'));
  assert.match(pmcc, /openPmccSell/);
  assert.match(pmcc, />Add trade</);
  assert.doesNotMatch(pmcc, /openLeapBuyMore/);
  assert.doesNotMatch(pmcc, /openLeapSellSome/);

  const h = js.slice(js.indexOf('function leapHeaderRightHtml'), js.indexOf('function leapMiniRealisedHtml'));
  assert.match(h, /openLeapBuyMore/);
  assert.match(h, /openLeapSellSome/);
  assert.match(h, /event\.stopPropagation/);
  assert.match(h, /lc-lacts/);
  assert.match(h, /card-more-menu[\s\S]*openLeapBuyMore[\s\S]*openLeapSellSome/);
});

test('open LEAP header offers Buy more and Sell some, and stops the click from collapsing the card', () => {
  const html = hdrFns.leapHeaderRightHtml({id:'L1',underlying:'AAPL',status:'open'}, true, true, 'L1', 2);
  assert.match(html, /event\.stopPropagation/);
  assert.match(html, /openLeapBuyMore\('L1'\)/);
  assert.match(html, /openLeapSellSome\('L1'\)/);
  assert.match(html, /lc-lacts/);
  assert.match(html, /card-more-menu[\s\S]*Buy more[\s\S]*Sell some[\s\S]*Close/);
  assert.match(html, /openLeapEdit/);
});

test('closed LEAP header hides Buy more and Sell some', () => {
  const html = hdrFns.leapHeaderRightHtml({id:'L1',underlying:'AAPL',status:'closed'}, false, true, 'L1', 2);
  assert.doesNotMatch(html, /openLeapBuyMore/);
  assert.doesNotMatch(html, /openLeapSellSome/);
  assert.match(html, /openLeapEdit/);
});

test('open qty 0 hides Sell some but keeps Buy more', () => {
  const html = hdrFns.leapHeaderRightHtml({id:'L1',underlying:'AAPL',status:'open'}, true, true, 'L1', 0);
  assert.match(html, /openLeapBuyMore/);
  assert.doesNotMatch(html, /openLeapSellSome/);
});

const factFns = new Function(
  extractFn('fmtMoney') + '\n' + extractFn('esc') + '\n' +
  extractFn('leapFactsHtml') + '\n' + extractFn('leapRecoverHtml') +
  '\nreturn {leapFactsHtml, leapRecoverHtml};'
)();

test('LEAP facts bar is five uniform columns with muted sub-lines', () => {
  const C = {
    openQty: 2, avgCostPerShare: 50.01, deployed: 10001.3, mark: 65.5,
    openLeapMv: 13100, leapUnpriced: false, strike: 200,
    rawBreakeven: 250.01, breakeven: 248.12,
    recovered: 377.4, recoveredPct: 4, houseMoney: false, houseSurplus: 0, netAtRisk: 9623.9,
    unrealised: 3098, unpriced: false, realised: 377.4, netPnlNow: 3475.4
  };
  const h = factFns.leapFactsHtml(C);
  assert.match(h, /class="wl-facts lc-facts wl-mbox"/);
  assert.match(h, /<span>Avg Cost<\/span><b>\$50\.01<\/b>/);
  assert.match(h, /\$10,001\.30 in/);
  assert.match(h, /<span>Mark<\/span><b>\$65\.50<\/b>/);
  assert.match(h, /\$13,100 value/);
  // v479 slot 3: Net P&L (now) headline, unrealised + % of open cost on the sub-line (positive realised not repeated)
  assert.match(h, /<div class="wl-f wl-cur"><span>Net P&amp;L \(now\)<\/span><b class="g">\+\$3,475\.40<\/b><small>\+\$3,098\.00 unrealised · \+31\.0%<\/small><\/div>/);
  assert.match(h, /<span>Breakeven<\/span><b>\$248\.12<\/b>/);
  assert.match(h, /\$250\.01 raw/);
  assert.doesNotMatch(h, /<span>Cash Back<\/span>/);
  assert.match(h, /<span>Net at Risk<\/span><b>\$9,623\.90<\/b><small>Remaining risk<\/small>/);
  assert.doesNotMatch(h, /class="wl-be"/);
});

test('LEAP facts: unpriced mark and Unrealised are dashes; House Money flips Net at Risk', () => {
  const h = factFns.leapFactsHtml({
    openQty: 1, avgCostPerShare: 96.01, deployed: 19201.3, mark: null,
    openLeapMv: null, leapUnpriced: true, unpriced: true, unrealised: null, strike: 400,
    rawBreakeven: 496.01, breakeven: 400,
    recovered: 19395.45, recoveredPct: 100, houseMoney: true, houseSurplus: 194.15, netAtRisk: 0
  });
  assert.match(h, /<span>Mark<\/span><b>—<\/b>/);
  assert.match(h, /<span>Net P&amp;L \(now\)<\/span><b class="m">—<\/b><\/div>/);
  assert.doesNotMatch(h, /<span>Cash Back<\/span>/);
  assert.match(h, /<span>Net at Risk<\/span><b class="g">\$0<\/b><small class="g">House Money<\/small>/);
  assert.doesNotMatch(h, /\$0 · House Money<\/b>/, 'value is just $0; House Money is the sub-line, not duplicated');
  assert.match(h, /<span>Breakeven<\/span><b>\$400\.00<\/b>/);
  assert.match(h, /\$0 risk · House Money/);
});

test('recovery bar is a tight row: percent recovered or HOUSE MONEY, no duplicated at-risk amount', () => {
  const at = factFns.leapRecoverHtml({houseMoney:false,netAtRisk:9623.9,recovered:377.4,recoveredPct:4,houseSurplus:0,openQty:2}, {id:'L1'});
  assert.match(at, /\$377\.40 recovered · 4%/);
  assert.doesNotMatch(at, /at risk/);
  assert.match(at, /lc-recover-row/);
  assert.match(at, /wlWhatIf\('L1'\)">What if\?<\/button>/);
  const house = factFns.leapRecoverHtml({houseMoney:true,netAtRisk:0,recoveredPct:100,houseSurplus:194.15,openQty:1}, {id:'L2'});
  assert.match(house, /HOUSE MONEY · \+\$194\.15 locked · 1 free/);
  assert.match(house, /wlWhatIf\('L2'\)">What if\?<\/button>/);
});

test('v480 recovery bar: negative realised reads "-$X.XX realised · 0% recovered" with 0% fill; positive unchanged', () => {
  const txt = h => h.match(/<div class="lc-recover-txt">([^<]*)<\/div>/)[1];
  const fill = h => h.match(/<i style="width:([^%]*)%"><\/i>/)[1];
  const neg = factFns.leapRecoverHtml({houseMoney:false,netAtRisk:10125.2,recovered:-123.9,recoveredPct:-1,houseSurplus:0,openQty:2,realised:-123.9}, {id:'L1'});
  assert.strictEqual(txt(neg), '-$123.90 realised · 0% recovered');
  assert.strictEqual(fill(neg), '0');
  assert.doesNotMatch(neg, /-\$[\d,.]+ recovered/, 'never "-$X recovered"');
  const negWhole = factFns.leapRecoverHtml({houseMoney:false,netAtRisk:100,recovered:-120,recoveredPct:0,houseSurplus:0,openQty:1}, null);
  assert.strictEqual(txt(negWhole), '-$120.00 realised · 0% recovered', 'cents always shown on the negative label');
  // realised >= 0: unchanged "$X.XX recovered · Y%" and fill = recoveredPct
  const pos = factFns.leapRecoverHtml({houseMoney:false,netAtRisk:9623.9,recovered:377.4,recoveredPct:4,houseSurplus:0,openQty:2}, {id:'L1'});
  assert.strictEqual(txt(pos), '$377.40 recovered · 4%');
  assert.strictEqual(fill(pos), '4');
  const zero = factFns.leapRecoverHtml({houseMoney:false,netAtRisk:500,recovered:0,recoveredPct:0,houseSurplus:0,openQty:1}, null);
  assert.strictEqual(txt(zero), '$0 recovered · 0%');
});

test('campaign dot strip is not rendered on the LEAP card', () => {
  const js = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  const card = js.slice(js.indexOf('function renderLeapCard'), js.indexOf('function goToLeap'));
  assert.doesNotMatch(card, /leapDotsHtml/);
  assert.doesNotMatch(card, /lc-dots/);
  assert.doesNotMatch(css, /\.lcw \.lc-dots\{/);
  assert.doesNotMatch(css, /\.lc-dot-buy/);
});


test('LEAP header action cluster is unsrinkable and lower-priority items can give way', () => {
  const js = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  const h = js.slice(js.indexOf('function leapHeaderRightHtml'), js.indexOf('function leapMiniRealisedHtml'));
  assert.match(h, /class="[^"]*lc-acts-cluster[^"]*"[^>]*onclick="event\.stopPropagation\(\)"/);
  assert.match(h, /lc-acts-cluster[\s\S]*lc-lacts[\s\S]*\$\{minBtn\}\$\{hideBtn\}/);
  assert.match(h, /toggleLeapExpand/);
  assert.match(h, /toggleHideLeap/);
  assert.match(h, /return`<span class="lc-h-right">\$\{badge\}\$\{tsH\|\|''\}\$\{acts\}\$\{more\}<\/span>`/); // v479: to strike beside the actions
  assert.match(h, /const acts=`<span class="lc-acts-cluster"[^>]*>[\s\S]*?\$\{minBtn\}\$\{hideBtn\}<\/span>`/);
  const spot = js.slice(js.indexOf('function leapSpotHtml'), js.indexOf('function leapDayOpen'));
  assert.match(spot, /lc-spot-chg/);
  assert.match(js, /function leapFitHeader\(/);
  assert.match(js, /function fitLeapHeaders\(/);
  const fit = js.slice(js.indexOf('function leapFitHeader'), js.indexOf('function fitLeapHeaders'));
  // Give-way order: SAMPLE PRICES, close-change, house badge, Realised
  const live = fit.indexOf('live-desk');
  const chg = fit.indexOf('lc-spot-chg');
  const house = fit.indexOf('lc-house');
  const real = fit.indexOf('lc-now-real');
  assert.ok(live >= 0 && chg > live && house > chg && real > house, 'give-way order should be live-desk, lc-spot-chg, lc-house, lc-now-real');
  const nowK = fit.indexOf('lc-now-k');
  assert.ok(nowK > real, 'last resort (1024 House Money): the Net P&L (now) label gives way after Realised, figure stays');
  assert.match(css, /\.lcw>\.lc-h \.lc-acts-cluster\{[^}]*flex-shrink:\s*0/);
  assert.match(css, /\.lcw>\.lc-h \.lc-away\{[^}]*display:\s*none/);
  assert.match(css, /\.lcw>\.lc-h \.lc-house\.lc-house-dot\{/);
  assert.match(js, /fitLeapHeaders\(\)/);
});



test('adjusted breakeven is strike + Net at Risk / (openQty * 100); raw shown when Cash Back > 0', () => {
  // Synthetic SPCX-like example (these exact figures were not in the repo):
  // 1× $150C bought at $33.70 + $1.00 fee → raw BE $183.71.
  // $95 realised short-call cash back → Net at Risk $3,276 → adjusted BE $182.76.
  const spcx = leap({
    underlying: 'SPCX', strike: 150, qty: 1, entryPrice: 33.70, fees: 1.00,
    lots: [{ type: 'buy', date: '2026-01-02', qty: 1, price: 33.70, fee: 1.00 }],
    mark: 40
  });
  const closed = short({
    id: 's1', qty: 1, strike: 180, entryPrice: 1.00, entryDate: '2026-03-01', fees: 0,
    status: 'closed', closePrice: 0.05, closeDate: '2026-04-01', closeFees: 0
  });
  const C = F.leapCampaign(spcx, [closed]);
  assert.strictEqual(C.rawBreakeven, 183.71);
  assert.strictEqual(C.breakeven, 182.76);
  assert.strictEqual(C.netAtRisk, 3276);
  assert.ok(C.recovered > 0);
  const h = factFns.leapFactsHtml(C);
  assert.match(h, /<span>Breakeven<\/span><b>\$182\.76<\/b>/);
  assert.match(h, /\$183\.71 raw/);
  assert.doesNotMatch(h, /\$0 risk · House Money/);
});

test('House Money breakeven shows the strike and a $0 risk sub-line', () => {
  const l = leap({
    strike: 150, qty: 1, entryPrice: 10, fees: 0,
    lots: [
      { type: 'buy', date: '2026-01-02', qty: 1, price: 10, fee: 0 },
    ],
    mark: 20
  });
  // Fully recovered via a closed short: $1,000 credit, no debit.
  const closed = short({
    id: 's2', qty: 1, strike: 180, entryPrice: 10, entryDate: '2026-03-01', fees: 0,
    status: 'closed', closePrice: 0, closeDate: '2026-04-01', closeFees: 0
  });
  const C = F.leapCampaign(l, [closed]);
  assert.ok(C.houseMoney);
  assert.strictEqual(C.netAtRisk, 0);
  assert.strictEqual(C.breakeven, 150);
  assert.strictEqual(C.rawBreakeven, 160);
  const h = factFns.leapFactsHtml(C);
  assert.match(h, /<span>Breakeven<\/span><b>\$150\.00<\/b>/);
  assert.match(h, /\$0 risk · House Money/);
});

test('Buy more preview breakeven uses the adjusted (cash-back) definition', () => {
  const l = leap({
    underlying: 'SPCX', strike: 150, qty: 1, entryPrice: 33.70, fees: 1.00,
    lots: [{ type: 'buy', date: '2026-01-02', qty: 1, price: 33.70, fee: 1.00 }],
    mark: 40
  });
  const closed = short({
    id: 's1', qty: 1, strike: 180, entryPrice: 1.00, entryDate: '2026-03-01', fees: 0,
    status: 'closed', closePrice: 0.05, closeDate: '2026-04-01', closeFees: 0
  });
  const p = F.leapBuyPreview(l, 1, 33.70, 1.00, [closed]);
  // After buying a second identical lot, raw stays $183.71; cash back is diluted across 2 contracts.
  // netAtRisk = 3371*2 - 95 = 6647; adj = 150 + 6647/200 = 183.235 → 183.24
  assert.strictEqual(p.rawBreakeven, 183.71);
  assert.strictEqual(p.breakeven, 183.24);
});

test('open contract count is baked into the unsrinkable LEAP header spec', () => {
  const js = fs.readFileSync(path.join(__dirname, '../app/app.js'), 'utf8');
  const card = js.slice(js.indexOf('function renderLeapCard'), js.indexOf('function goToLeap'));
  assert.match(card, /qtyN.*×/);
  assert.match(card, /const mid=phone\?esc\(`\$\{qtyN\}× /);
  assert.doesNotMatch(card, /lc-qty-wrap/);
  const css = fs.readFileSync(path.join(__dirname, '../app/app.css'), 'utf8');
  assert.match(css, /\.lcw>\.lc-h \.lc-ct\{[^}]*flex:\s*0 0 auto/);
});


test('Net P&L (now) equals Realised plus Unrealised (open MTM identity)', () => {
  const C = F.leapCampaign(leap({ qty: 2, entryPrice: 20, fees: 6.50, mark: 25 }), []);
  assert.notStrictEqual(C.unrealised, null);
  assert.strictEqual(C.netPnlNow, r2(C.realised + C.unrealised));
  const withShort = F.leapCampaign(
    leap({ qty: 2, entryPrice: 20, fees: 6.50, mark: 25 }),
    [short({ status: 'closed', entryPrice: 4, closePrice: 0.5, closeDate: '2026-03-01', fees: 1.30, closeFees: 1.30 })]
  );
  assert.notStrictEqual(withShort.unrealised, null);
  assert.strictEqual(withShort.netPnlNow, r2(withShort.realised + withShort.unrealised));
});
