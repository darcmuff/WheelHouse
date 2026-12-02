// Total Realised (measure key 'all') is the full realised net from OT_LEDGER:
// All options + Shares & LEAPs P&L (shares, dividends and closed long LEAPs).
// There is no separate LEAPs chart view — closed LEAPs already live in Shares & LEAPs —
// so adding them again would double-count. All-time monthly sum must match Report's
// Total realised (reportFigures.realised) to the penny.
const test = require('node:test');
const assert = require('node:assert');
const { extractFn, extractConst, withLedger } = require('./extract');

const stubs = `
function returnBase(rs,cawTotal){return rs&&rs.base==='account'&&rs.account>0?rs.account:(cawTotal||0);}
function monthReturnPct(profit,capital,target){
  if(!(capital>0))return null;
  const pct=(profit||0)/capital*100;return{pct,ok:target>0?pct>=target:null};
}
`;

const S = new Function(withLedger(
  extractFn('optionsLib') + '\nconst OPTS=optionsLib();\n' +
  stubs +
  extractConst('PNL_RANGES') + extractConst('PNL_DEFAULT_GRAN') + extractConst('_iso') +
  ['leapLot','leapLotsFrom','leapRunLots','walkLegPairs','realisedPremium','shareRealisations','optsMonthly','monthlyExtraSources','calcMonthlyRealised',
   'realisedDaily','_bucketKey','pnlBuckets','sharesLeapsDaily','mergePnlDaily','pnlDailyForMeasure','calcMonthlyForMeasure',
   'monthReturnCapital','averageAutoMonthReturn','reportFigures'].map(extractFn).join('\n') +
  '\nreturn {OPTS,pnlDailyForMeasure,calcMonthlyForMeasure,calcMonthlyRealised,monthlyExtraSources,reportFigures};'
))();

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
const legs = [
  { id: 'L1', status: 'closed', side: 'long', type: 'C', underlying: 'AAPL', strike: 200, expiry: '2027-01-15', qty: 1, entryPrice: 50, entryDate: '2025-01-02', closePrice: 40, closeDate: '2026-10-05', fees: 0, closeFees: 0 },
  { id: 'c1', status: 'closed', side: 'short', type: 'C', underlying: 'AAPL', parentLeapId: 'L1', strike: 255, expiry: '2026-10-16', qty: 1, entryPrice: 3, entryDate: '2026-10-01', closePrice: 1, closeDate: '2026-10-10', fees: 0, closeFees: 0 },
];

const rd = n => Math.round(n * 100) / 100;
const byYm = rows => Object.fromEntries((rows || []).map(r => [r.ym, r]));
const netOf = r => r ? (r.net != null ? r.net : rd((r.collected || 0) - (r.loss || 0))) : 0;

test('for every month Total Realised equals All options + Shares & LEAPs, and the all-time sum matches Report Total realised to the penny', () => {
  const total = S.calcMonthlyForMeasure('all', trades, legs, TODAY, W);
  const options = S.calcMonthlyForMeasure('options', trades, legs, TODAY, W);
  const shares = S.calcMonthlyForMeasure('shares', trades, legs, TODAY, W);
  const optM = byYm(options), shM = byYm(shares), trM = byYm(total);
  const months = [...new Set([...Object.keys(trM), ...Object.keys(optM), ...Object.keys(shM)])].sort();
  assert.ok(months.length > 0, 'fixture should produce monthly rows');
  months.forEach(ym => {
    const got = netOf(trM[ym]);
    const expected = rd(netOf(optM[ym]) + netOf(shM[ym]));
    assert.strictEqual(got, expected, ym + ' Total Realised should equal All options + Shares & LEAPs');
  });

  // Fixture covers the required buckets: wheel options, a PMCC short call, a closed share sale, and a closed LEAP
  const dailyAll = S.pnlDailyForMeasure('all', trades, legs, TODAY, W);
  const dailyOpt = S.pnlDailyForMeasure('options', trades, legs, TODAY, W);
  const dailySh = S.pnlDailyForMeasure('shares', trades, legs, TODAY, W);
  // Wheel CSP $300 is booked on the 2026-02-01 assignment (shares IN), buyback on 2026-02-10, PMCC call on 2026-10-10
  assert.ok(dailyOpt.some(d => d.date === '2026-02-01' && d.amount === 300), 'wheel CSP credit in All options');
  assert.ok(dailyOpt.some(d => d.date === '2026-02-10' && d.amount === -150), 'wheel call buyback in All options');
  assert.ok(dailyOpt.some(d => d.date === '2026-10-10' && d.amount === 200), 'PMCC short call close in All options');
  assert.ok(dailySh.some(d => d.date === '2026-10-15' && d.amount === -200), 'closed share sale in Shares & LEAPs');
  assert.ok(dailySh.some(d => d.date === '2026-10-05' && d.amount === -1000), 'closed long LEAP in Shares & LEAPs');
  assert.ok(dailyAll.some(d => d.date === '2026-10-15') && dailyAll.some(d => d.date === '2026-10-05') && dailyAll.some(d => d.date === '2026-10-10'));

  const rows = S.calcMonthlyRealised(trades, S.monthlyExtraSources(legs), TODAY);
  const F = S.reportFigures(rows, TODAY, 20000, { base: 'caw', target: 2 }, []);
  const trSum = rd(total.reduce((a, r) => a + netOf(r), 0));
  assert.strictEqual(trSum, F.realised, 'all-time Total Realised monthly sum must match reportFigures.realised');
});

// v493 (14): LEAP cards with trims (one still open, one trimmed in 2025 then closed in 2026, one trimmed then expired).
// Every sell is its own event, so the chart, Monthly and Report Total realised still agree to the penny.
test('trimmed LEAP cards: chart Total Realised, monthly rows and Report Total realised agree to the penny', () => {
  const lot = (type, date, qty, price, fee) => ({ id: type + date + qty + price, type, date, qty, price, fee });
  const lg = (id, status, lots, o) => Object.assign({ id, status, side: 'long', type: 'C', underlying: 'HOOD', strike: 75, expiry: '2027-03-19',
    qty: 0, entryPrice: 0, entryDate: lots[0].date, fees: 0, closeFees: 0, lots }, o || {});
  const leapLegs = [
    lg('T1', 'open', [lot('buy', '2026-02-12', 3, 20, 1.62), lot('sell', '2026-02-19', 1, 21.4, 0.55)], { qty: 2, entryPrice: 20.0054 }),
    lg('T2', 'closed', [lot('buy', '2025-11-03', 3, 10, 3), lot('sell', '2025-12-01', 1, 15, 1), lot('sell', '2026-02-01', 2, 12, 2)], { qty: 3, closePrice: 12, closeDate: '2026-02-01', closeFees: 2 }),
    lg('T3', 'expired', [lot('buy', '2026-01-05', 3, 10, 3), lot('sell', '2026-02-01', 1, 15, 1), lot('sell', '2026-06-18', 2, 0, 0)], { qty: 3, closePrice: 0, closeDate: '2026-06-18' }),
  ];
  const all = legs.concat(leapLegs);
  const sh = S.calcMonthlyForMeasure('shares', trades, all, TODAY, W);
  const shM = byYm(sh);
  // closed LEAP L1 (−1,000 on 2026-10-05) + trims: Feb 2026 = 138.91 (T1) + 396 (T2) + 498 (T3); Dec 2025 = 498 (T2); Jun 2026 = −2,002 (T3)
  assert.strictEqual(netOf(shM['2026-02']), rd(138.91 + 396 + 498));
  assert.strictEqual(netOf(shM['2025-12']), 498);
  assert.strictEqual(netOf(shM['2026-06']), -2002);
  const total = S.calcMonthlyForMeasure('all', trades, all, TODAY, W);
  const rows = S.calcMonthlyRealised(trades, S.monthlyExtraSources(all), TODAY);
  const F = S.reportFigures(rows, TODAY, 20000, { base: 'caw', target: 2 }, []);
  const trSum = rd(total.reduce((a, r) => a + netOf(r), 0));
  assert.strictEqual(trSum, F.realised, 'all-time Total Realised monthly sum must match reportFigures.realised with trimmed LEAPs');
  const before = rd(S.calcMonthlyForMeasure('all', trades, legs, TODAY, W).reduce((a, r) => a + netOf(r), 0));
  assert.strictEqual(rd(trSum - before), rd(138.91 + 894 - 1504), 'trimmed cards add exactly their card Realised');
});
