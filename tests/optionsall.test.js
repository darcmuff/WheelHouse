// v494: "All options" = every realised option (short legs + long LEAPs, partial trims included), built from
// option-tagged ledger events. "Sold options" (key 'options') = wheel + PMCC short legs only.
// Total Realised = All options + shares + dividends. Saved pref 'options' (the old All options) migrates once.
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractFn, extractConst, withLedger } = require('./extract');
const { appSrc } = require('./appsrc');
const Ledger = require('../app/ledger.js');

const mkS = ls => new Function('localStorage', withLedger(
  extractFn('optionsLib') + '\nconst OPTS=optionsLib();\n' +
  extractConst('PNL_RANGES') + extractConst('PNL_DEFAULT_GRAN') + extractConst('_iso') + extractConst('PNL_MEASURES') +
  ['leapLot', 'leapLotsFrom', 'leapRunLots', 'walkLegPairs', 'realisedPremium', 'shareRealisations', 'optsMonthly', 'monthlyExtraSources', 'calcMonthlyRealised',
    'realisedDaily', '_bucketKey', 'pnlBuckets', 'optionsAllDaily', 'sharesLeapsDaily', 'mergePnlDaily', 'pnlDailyForMeasure', 'calcMonthlyForMeasure',
    'pnlMeasureResolve', '_loadPnlMeasure'].map(extractFn).join('\n') +
  '\nreturn {PNL_MEASURES,pnlDailyForMeasure,calcMonthlyForMeasure,pnlBuckets,pnlMeasureResolve,_loadPnlMeasure};'))(ls);
const store = init => { const m = { ...init }; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, _m: m }; };
const S = mkS(store());

const r2 = n => Math.round(n * 100) / 100;
const TODAY = '2026-11-22';
const W = [{ id: 'w1', status: 'open', ticker: 'PEP' }];
const trades = [
  { id: 'csp1', wheelId: 'w1', ticker: 'PEP', action: 'CSP', entered: '2026-01-05', expiry: '2026-01-30', strike: 50, shares: 100, total: 300, fees: 0, expiredWorthless: true },
  { id: 'in1', wheelId: 'w1', ticker: 'PEP', action: 'IN', entered: '2026-02-01', shares: 100, total: 5000 },
  { id: 'stoc1', wheelId: 'w1', ticker: 'PEP', action: 'STOC', entered: '2026-02-02', expiry: '2026-02-20', strike: 52, shares: 100, total: 250, fees: 0 },
  { id: 'btc1', wheelId: 'w1', ticker: 'PEP', action: 'BTC', entered: '2026-02-10', expiry: '2026-02-20', strike: 52, shares: 100, total: 400, fees: 0 },
  { id: 'out1', wheelId: 'w1', ticker: 'PEP', action: 'OUT', entered: '2026-10-15', shares: 100, total: 4800 },
  { id: 'div1', wheelId: 'w1', ticker: 'PEP', action: 'DIV', entered: '2026-09-10', total: 40 },
];
const lot = (type, date, qty, price, fee) => ({ id: type + date + qty + price, type, date, qty, price, fee });
const legsClosed = [
  { id: 'L1', status: 'closed', side: 'long', type: 'C', underlying: 'AAPL', strike: 200, expiry: '2027-01-15', qty: 1, entryPrice: 50, entryDate: '2025-01-02', closePrice: 40, closeDate: '2026-10-05', fees: 0, closeFees: 0 },
  { id: 'c1', status: 'closed', side: 'short', type: 'C', underlying: 'AAPL', parentLeapId: 'L1', strike: 255, expiry: '2026-10-16', qty: 1, entryPrice: 3, entryDate: '2026-10-01', closePrice: 1, closeDate: '2026-10-10', fees: 0, closeFees: 0 },
  // multi-lot long, cross-year: bought 2025-11-03, trimmed 2025-12-01 (+498), closed 2026-02-01 (+396)
  { id: 'T1', status: 'closed', side: 'long', type: 'C', underlying: 'HOOD', strike: 75, expiry: '2027-03-19', qty: 3, entryPrice: 10.01, entryDate: '2025-11-03', closePrice: 12, closeDate: '2026-02-01', fees: 0, closeFees: 2,
    lots: [lot('buy', '2025-11-03', 3, 10, 3), lot('sell', '2025-12-01', 1, 15, 1), lot('sell', '2026-02-01', 2, 12, 2)] },
  // still-open long with a 2026 trim: the trim (+138.91) is realised, the rest is open
  { id: 'T2', status: 'open', side: 'long', type: 'C', underlying: 'HOOD', strike: 75, expiry: '2027-03-19', qty: 2, entryPrice: 20.0054, entryDate: '2026-02-12', fees: 0, closeFees: 0,
    lots: [lot('buy', '2026-02-12', 3, 20, 1.62), lot('sell', '2026-02-19', 1, 21.4, 0.55)] },
];
// open legs: a plain open short call, and the new open leg of a roll (parent closed with a rollId)
const legsOpen = [
  { id: 'o1', status: 'open', side: 'short', type: 'C', underlying: 'AAPL', parentLeapId: 'L1', strike: 260, expiry: '2026-12-18', qty: 1, entryPrice: 4, entryDate: '2026-11-10', fees: 0, mark: 2 },
  { id: 'rp', status: 'closed', side: 'short', type: 'C', underlying: 'AAPL', parentLeapId: 'L1', strike: 250, expiry: '2026-11-13', qty: 1, entryPrice: 2, entryDate: '2026-11-02', closePrice: 3, closeDate: '2026-11-12', fees: 0, closeFees: 0, rollId: 'rn' },
  { id: 'rn', status: 'open', side: 'short', type: 'C', underlying: 'AAPL', parentLeapId: 'L1', strike: 255, expiry: '2026-12-11', qty: 1, entryPrice: 3.5, entryDate: '2026-11-12', fees: 0, mark: 1 },
];
const legs = legsClosed.concat(legsOpen);

const daily = (m, lg) => S.pnlDailyForMeasure(m, trades, lg || legs, TODAY, W);
const net = rows => r2(rows.reduce((a, r) => a + (r.amount != null ? r.amount : (r.gain || 0) - (r.loss || 0)), 0));
const byDate = rows => Object.fromEntries(rows.map(r => [r.date, r.amount]));
const ledgerEv = lg => Ledger.buildLedger(W, trades, lg || legs, { today: TODAY }).events;
const sumOf = (ev, f) => r2(ev.filter(f).reduce((a, e) => a + e.amount, 0));

test('every realised ledger event is tagged option / share / div, and tagging changes no amount', () => {
  const ev = ledgerEv();
  assert.ok(ev.length > 8);
  ev.forEach(e => assert.ok(['option', 'share', 'div'].includes(e.instrument), e.kind + ' untagged'));
  assert.ok(ev.filter(e => e.kind === 'shares').every(e => e.instrument === 'share'));
  assert.ok(ev.filter(e => e.kind === 'div').every(e => e.instrument === 'div'));
  assert.ok(ev.filter(e => ['csp', 'cc', 'pmcc_call', 'leap'].includes(e.kind)).every(e => e.instrument === 'option'));
  assert.ok(ev.some(e => e.instrument === 'share') && ev.some(e => e.instrument === 'div') && ev.some(e => e.kind === 'leap' && e.partial === true));
  assert.equal(sumOf(ev, e => e.kind === 'leap'), r2(-1000 + 894 + 138.91)); // L1 + T1 + T2's trim, same maths as v493
});

test('All options === Sold options + closed/expired long options (multi-lot trims included), daily and monthly', () => {
  const all = daily('optionsall'), sold = daily('options');
  const longNet = sumOf(ledgerEv(), e => e.kind === 'leap'); // -1000 + 894 + 138.91 = 32.91
  assert.equal(longNet, 32.91);
  assert.equal(net(all), r2(net(sold) + longNet));
  const longDaily = byDate(daily('optionsall')); const soldDaily = byDate(daily('options'));
  assert.equal(longDaily['2026-10-05'], -1000);            // L1 closed
  assert.equal(longDaily['2025-12-01'], 498);              // T1 trim
  assert.equal(longDaily['2026-02-01'], 396 + 300);        // T1 close + the wheel CSP credit booked that day
  assert.equal(soldDaily['2026-02-01'], 300);               // Sold options keeps only the wheel credit
  assert.equal(longDaily['2026-02-19'], 138.91);           // T2 trim on a still-open card
  ['2026-10-05', '2025-12-01', '2026-02-19'].forEach(d => assert.equal(soldDaily[d], undefined, d + ' must not be in Sold options'));
  // month by month: All options net - Sold options net = that month's long-option events
  const mo = m => Object.fromEntries(S.calcMonthlyForMeasure(m, trades, legs, TODAY, W).map(r => [r.ym, r.net]));
  const A = mo('optionsall'), O = mo('options');
  const L = {}; ledgerEv().filter(e => e.kind === 'leap').forEach(e => { const ym = e.date.slice(0, 7); L[ym] = r2((L[ym] || 0) + e.amount); });
  new Set([...Object.keys(A), ...Object.keys(O)]).forEach(ym => assert.equal(r2((A[ym] || 0) - (O[ym] || 0)), L[ym] || 0, ym));
  // Sold options is unchanged from before: wheel + PMCC short legs only
  assert.equal(net(sold), net(S.pnlDailyForMeasure('wheel', trades, [], TODAY, W)) + net(S.pnlDailyForMeasure('pmcc', trades, legs, TODAY, W)) );
});

test('Total Realised === All options + shares + dividends (daily, monthly, and from the instrument tags)', () => {
  const all = daily('all'), opt = daily('optionsall');
  const ev = ledgerEv();
  const sh = sumOf(ev, e => e.instrument === 'share'), dv = sumOf(ev, e => e.instrument === 'div');
  assert.equal(dv, 40);
  assert.equal(net(all), r2(net(opt) + sh + dv));
  assert.equal(net(all), sumOf(ev, () => true));
  const mo = m => Object.fromEntries(S.calcMonthlyForMeasure(m, trades, legs, TODAY, W).map(r => [r.ym, r.net]));
  const T = mo('all'), A = mo('optionsall'), X = {};
  ev.filter(e => e.instrument !== 'option').forEach(e => { const ym = e.date.slice(0, 7); X[ym] = r2((X[ym] || 0) + e.amount); });
  new Set([...Object.keys(T), ...Object.keys(A), ...Object.keys(X)]).forEach(ym => assert.equal(r2((T[ym] || 0)), r2((A[ym] || 0) + (X[ym] || 0)), ym));
});

test('cross-year long (bought 2025, trimmed 2025, closed 2026) lands in the right year under All options and Total Realised', () => {
  const T1 = legsClosed.filter(l => l.id === 'T1');
  const only = (m, lg) => S.pnlDailyForMeasure(m, [], lg, TODAY, []);
  ['optionsall', 'all'].forEach(m => {
    const d = byDate(only(m, T1));
    assert.equal(d['2025-12-01'], 498, m + ': 2025 trim');
    assert.equal(d['2026-02-01'], 396, m + ': 2026 close');
    assert.equal(S.pnlBuckets(only(m, T1), 'YTD', 'Month', TODAY).net, 396, m + ': 2026 YTD holds only the 2026 sell');
    assert.equal(S.pnlBuckets(only(m, T1), 'All', 'Month', TODAY).net, 894, m + ': all time holds both');
  });
  assert.equal(S.pnlBuckets(only('options', T1), 'All', 'Month', TODAY).net, 0, 'Sold options never carries a long');
  const mo = Object.fromEntries(S.calcMonthlyForMeasure('optionsall', [], T1, TODAY, []).map(r => [r.ym, r.net]));
  assert.deepEqual(mo, { '2025-12': 498, '2026-02': 396 });
  // inside the full book the 2026 YTD gap between the two measures is exactly the 2026 long events
  const ytd = m => S.pnlBuckets(daily(m), 'YTD', 'Month', TODAY).net;
  assert.equal(r2(ytd('optionsall') - ytd('options')), r2(396 - 1000 + 138.91));
});

test('open legs and the new open leg of a roll book $0 in both option measures', () => {
  ['optionsall', 'options'].forEach(m => {
    const withOpen = daily(m, legs), without = daily(m, legsClosed.concat(legsOpen.filter(l => l.id === 'rp')));
    assert.deepEqual(withOpen, without, m + ': open legs (incl. roll new leg rn) change nothing');
    const d = byDate(withOpen);
    assert.equal(d['2026-11-10'], undefined); // o1 opened: no cash
    assert.equal(d['2026-11-12'], -100);      // only the rolled-off leg's buyback is booked, not rn's opening credit
  });
  const ev = ledgerEv();
  assert.ok(!ev.some(e => e.legId === 'o1' || e.legId === 'rn'));
  assert.equal(r2(sumOf(ev, e => e.legId === 'rp')), -100); // roll buyback 2 -> 3
  // an open long with no sells books nothing either
  const openLong = { id: 'O9', status: 'open', side: 'long', type: 'C', underlying: 'X', strike: 10, expiry: '2027-06-18', qty: 1, entryPrice: 5, entryDate: '2026-05-01', fees: 1, mark: 6 };
  assert.deepEqual(S.pnlDailyForMeasure('optionsall', [], [openLong], TODAY, []), []);
  assert.deepEqual(S.pnlDailyForMeasure('options', [], [openLong], TODAY, []), []);
});

test('pref migration: a saved options (old All options) becomes optionsall once; a later Sold options pick persists', () => {
  const ls = store({ 'optrack-pnl-measure': 'options' });
  const L = mkS(ls);
  assert.equal(L._loadPnlMeasure(), 'optionsall');
  assert.equal(ls.getItem('optrack-pnl-measure'), 'optionsall');
  assert.equal(ls.getItem('optrack-pnl-measure-v494'), '1');
  // user later picks Sold options (setPnlMeasure writes this key)
  ls.setItem('optrack-pnl-measure', 'options');
  assert.equal(mkS(ls)._loadPnlMeasure(), 'options');
  assert.equal(ls.getItem('optrack-pnl-measure'), 'options');
  assert.equal(mkS(ls)._loadPnlMeasure(), 'options');
  assert.match(extractFn('setPnlMeasure'), /localStorage\.setItem\('optrack-pnl-measure',k\)/);
  // others
  assert.equal(mkS(store())._loadPnlMeasure(), 'optionsall', 'new user default');
  assert.equal(mkS(store({ 'optrack-pnl-measure': 'wheel' }))._loadPnlMeasure(), 'wheel');
  assert.equal(mkS(store({ 'optrack-pnl-measure': 'all' }))._loadPnlMeasure(), 'all');
  assert.equal(mkS(store({ 'optrack-pnl-measure': 'leaps' }))._loadPnlMeasure(), 'pmcc');
  assert.equal(mkS(store({ 'optrack-pnl-measure': 'junk' }))._loadPnlMeasure(), 'optionsall');
  assert.equal(S.pnlMeasureResolve('options', true), 'options');
  assert.equal(S.pnlMeasureResolve('options', false), 'optionsall');
  assert.equal(S.pnlMeasureResolve(null, true), 'optionsall');
});

test('dropdown order and the Sold options tooltip text', () => {
  assert.deepEqual(S.PNL_MEASURES.map(m => m[0] + ':' + m[1]), ['all:Total Realised', 'optionsall:All options', 'options:Sold options', 'wheel:Wheel P&L', 'pmcc:PMCC calls', 'shares:Shares & LEAPs P&L']);
  const chart = extractFn('pnlCurveHtml'), monthly = extractFn('renderMonthlyForMeasure');
  [chart, monthly].forEach(src => { assert.ok(src.includes('Wheel + PMCC short legs')); assert.ok(/Closed long options \(LEAPs\)/.test(src)); assert.ok(/not added to/.test(src)); });
  assert.ok(chart.includes("_m==='options'") && chart.includes("pnlDailyForMeasure('optionsall'"));
  assert.ok(!extractFn('realisedDaily').includes('instrument'));
  assert.ok(extractFn('optionsAllDaily').includes("e.instrument==='option'"));
});
