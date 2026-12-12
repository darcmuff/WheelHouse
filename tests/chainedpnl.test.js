// v510/v511 Chained P&L — OT_LEDGER.chainIncomeEvents / buildChainedLedger and every consumer (Overview, Report, Wheel card).
// v511: no toggle. Chained is the only displayed basis; close-date ('close') survives only as the internal bridge reference.
// Chained moves a rolled leg's P&L along the stored roll link (wheel rollId, PMCC rolledFrom) and books it when the chain ends. Conservation:
// Chained Realised + Chained Unrealised === Close-date Realised + Close-date Unrealised, priced or unpriced.
const test = require('node:test');
const assert = require('node:assert');
const { load, extractFn, extractConst, withLedger } = require('./extract');

const L = require('../app/ledger.js');
const A = new Function(withLedger(
  extractFn('optionsLib') + '\nconst OPTS=optionsLib();\n' +
  ['leapLot', 'leapLotsFrom', 'leapRunLots', 'walkLegPairs', 'shareRealisations', 'optsMonthly', 'monthlyExtraSources',
    'calcMonthlyRealised', 'homeFigures', 'tickerPnL', 'calcAllUnrealised', 'realisedDaily', 'optionsAllDaily', 'sharesLeapsDaily', 'mergePnlDaily',
    'pnlDailyForMeasure', 'calcMonthlyForMeasure'].map(extractFn).join('\n') +
  '\nreturn {walkLegPairs,calcMonthlyRealised,homeFigures,tickerPnL,calcAllUnrealised,calcMonthlyForMeasure,monthlyExtraSources};'
))();
const RC = load([
  { kind: 'const', name: 'CREDITS' }, { kind: 'fn', name: 'isCredit' }, { kind: 'fn', name: 'walkLegPairs' },
  { kind: 'fn', name: 'strikeStep' }, { kind: 'fn', name: 'nearStrike' }, { kind: 'fn', name: 'exactSubset' },
  { kind: 'const', name: '_effRollCache' }, { kind: 'fn', name: 'withInferredRolls' }, { kind: 'fn', name: 'buildRollChain' },
]);

const r2 = n => Math.round(n * 100) / 100;
const W = [{ id: 'w', ticker: 'SPCX', status: 'open' }];
const T = (id, action, entered, expiry, strike, shares, total, rollId) =>
  ({ id, wheelId: 'w', ticker: 'SPCX', action, entered, expiry, strike, shares, total, premium: shares ? total / shares : 0, ...(rollId ? { rollId } : {}) });
const inc = ev => ev.filter(e => e.bucket === 'income');
const months = ev => { const o = {}; inc(ev).forEach(e => { const k = e.date.slice(0, 7); o[k] = r2((o[k] || 0) + e.amount); }); Object.keys(o).forEach(k => { if (o[k] === 0) o[k] = 0; }); return o; };
const sum = ev => inc(ev).reduce((a, e) => a + e.amount, 0);
function both(trades, today, marks, legs) {
  const led = L.buildLedger(W, trades, legs || [], { today, wheelMarkOf: o => (marks && marks[o.id] != null ? marks[o.id] : null) });
  const C = L.chainIncomeEvents(led.events, trades, legs || []);
  const unr = led.open.filter(o => o.priced).reduce((a, o) => a + o.unrealised, 0);
  return { led, C, unr, close: months(led.events), chain: months(C.events) };
}
function conserved(b) {
  const lhs = sum(b.led.events) + b.unr, rhs = sum(b.C.events) + b.C.deferredTotal + b.unr;
  assert.ok(Number.isFinite(lhs) && Number.isFinite(rhs), 'finite');
  assert.strictEqual(r2(lhs), r2(rhs), 'Chained realised + unrealised === close-date realised + unrealised');
}

// Fee-inclusive anchor: Nov −1,069.60 / Dec +3,380.12 close-date; 24 Nov roll 27 Nov $133P → 4 Dec $130P.
const base = [T('x', 'CSP', '2026-10-20', '2026-11-06', 120, 100, 1142.72), T('y', 'CSP', '2026-12-01', '2026-12-11', 120, 100, 560.36)];
const ANCHOR = base.concat([
  T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 475.34), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2687.66, 'R1'),
  T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2879.76, 'R1'), T('d', 'BTC', '2026-12-03', '2026-12-04', 130, 400, 60)]);

test('anchor: close-date Nov −1,069.60 / Dec +3,380.12 → chained Nov +1,142.72 / Dec +1,167.80, both +2,310.52', () => {
  const b = both(ANCHOR, '2026-12-12');
  assert.deepStrictEqual(b.close, { '2026-11': -1069.6, '2026-12': 3380.12 });
  assert.deepStrictEqual(b.chain, { '2026-11': 1142.72, '2026-12': 1167.8 });
  assert.strictEqual(r2(sum(b.C.events)), 2310.52);
  assert.strictEqual(b.C.deferredTotal, 0);
  conserved(b);
  // input events are never mutated (close-date stays 100% intact)
  assert.ok(b.led.events.every(e => !e.chained));
});

test('anchor through the Overview functions: chained by default; close-date only when asked for (bridge reference)', () => {
  const close = A.calcMonthlyRealised(ANCHOR, [], '2026-12-12', 'close');
  const chain = A.calcMonthlyRealised(ANCHOR, [], '2026-12-12', 'chain');
  assert.deepStrictEqual(A.calcMonthlyRealised(ANCHOR, [], '2026-12-12'), chain); // v511: chained is the default
  assert.strictEqual(A.homeFigures(close, '2026-12-12').month.total, 3380.12);
  assert.strictEqual(A.homeFigures(chain, '2026-12-12').month.total, 1167.8);
  assert.strictEqual(A.homeFigures(close, '2026-11-30').month.total, -1069.6);
  assert.strictEqual(A.homeFigures(chain, '2026-11-30').month.total, 1142.72);
  assert.strictEqual(A.homeFigures(chain, '2026-12-12').year.total, A.homeFigures(close, '2026-12-12').year.total);
  const nov = chain.find(r => r.ym === '2026-11');
  assert.strictEqual(nov.loss, 0); // the rolled leg's buyback no longer shows as a November loss
  const tc = A.tickerPnL(ANCHOR, W, [], '2026', '2026-12-12', 'close'), th = A.tickerPnL(ANCHOR, W, [], '2026', '2026-12-12', 'chain');
  assert.strictEqual(tc[0].all, th[0].all);
  for (const m of ['optionsall', 'options', 'wheel', 'all']) {
    const rc = A.calcMonthlyForMeasure(m, ANCHOR, [], '2026-12-12', W, 'close'), rh = A.calcMonthlyForMeasure(m, ANCHOR, [], '2026-12-12', W, 'chain');
    assert.strictEqual(rh.find(r => r.ym === '2026-11').net, 1142.72, m);
    assert.strictEqual(rh.find(r => r.ym === '2026-12').net, 1167.8, m);
    assert.strictEqual(rc.find(r => r.ym === '2026-11').net, -1069.6, m);
    assert.deepStrictEqual(A.calcMonthlyForMeasure(m, ANCHOR, [], '2026-12-12', W), rh, m + ' default is chained');
  }
});

test('conservation across dates, replacement leg priced AND unpriced (Free tier / no mark): zero dollars vanish', () => {
  // calcAllUnrealised reads the real clock, so the anchor is shifted to have "now" at each checkpoint.
  const REAL = new Date().toISOString().slice(0, 10);
  const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  const shift = (tr, n) => tr.map(t => ({ ...t, entered: t.entered && add(t.entered, n), expiry: t.expiry && add(t.expiry, n) }));
  for (const at of ['2026-11-20', '2026-11-24', '2026-11-26', '2026-12-01', '2026-12-03', '2026-12-12']) {
    const n = days(at, REAL), tr = shift(ANCHOR.filter(t => t.entered <= at), n);
    for (const marks of [{}, { c: 0.5 }, { c: 9.99 }]) {
      const b = both(tr, REAL, marks);
      conserved(b);
      const mk = o => (marks[o.id] != null ? marks[o.id] : null);
      const uc = A.calcAllUnrealised(W, tr, () => null, [], mk, 'close'), uh = A.calcAllUnrealised(W, tr, () => null, [], mk, 'chain');
      const rc = A.calcMonthlyRealised(tr, [], REAL, 'close').reduce((a, r) => a + r.profit, 0);
      const rh = A.calcMonthlyRealised(tr, [], REAL, 'chain').reduce((a, r) => a + r.profit, 0);
      assert.strictEqual(r2(rc + uc.value), r2(rh + uh.value), at + ' ' + JSON.stringify(marks));
      assert.strictEqual(uc.deferred, 0);
      assert.ok(Number.isFinite(uh.value) && Number.isFinite(uh.deferred));
      if (at === '2026-12-01') { // mid-roll: the −2,212.32 buyback is carried as deferred, priced or not
        assert.strictEqual(uh.deferred, -2212.32);
        assert.strictEqual(r2(uh.premium - uc.premium), -2212.32);
        if (!Object.keys(marks).length) assert.strictEqual(uh.value, -2212.32);
      }
    }
  }
});

test('assignment ends the chain: carried P&L released on the IN date', () => {
  const tr = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R1'), { id: 'd', wheelId: 'w', ticker: 'SPCX', action: 'IN', entered: '2026-12-04', strike: 130, shares: 400, total: 52000 }];
  const b = both(tr, '2026-12-12');
  assert.deepStrictEqual(b.close, { '2026-11': -2208, '2026-12': 2884 });
  assert.deepStrictEqual(b.chain, { '2026-11': 0, '2026-12': 676 });
  assert.ok(inc(b.C.events).some(e => e.date === '2026-12-04' && r2(e.amount) === 676));
  conserved(b);
});

test('scale-down BTC 4 roll 2: 50% books on the BTC date, 50% carries', () => {
  const tr = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 200, 1442, 'R1'), T('d', 'BTC', '2026-12-03', '2026-12-04', 130, 200, 30)];
  const b = both(tr, '2026-12-12');
  assert.deepStrictEqual(b.close, { '2026-11': -2208, '2026-12': 1412 });
  assert.deepStrictEqual(b.chain, { '2026-11': -1104, '2026-12': 308 });
  conserved(b);
});

test('scale-up BTC 3 roll 5: 100% of the closed contracts carries into the 5-lot', () => {
  const tr = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 300, 357), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 300, 2013, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 500, 3605, 'R1'), T('d', 'BTC', '2026-12-03', '2026-12-04', 130, 500, 75)];
  const b = both(tr, '2026-12-12');
  assert.deepStrictEqual(b.close, { '2026-11': -1656, '2026-12': 3530 });
  assert.deepStrictEqual(b.chain, { '2026-11': 0, '2026-12': 1874 });
  conserved(b);
});

test('replacement opener closed across two months: carry released pro rata on each slice, rest deferred', () => {
  const tr = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R1'), T('d1', 'BTC', '2026-11-28', '2026-12-04', 130, 200, 100), T('d2', 'BTC', '2026-12-03', '2026-12-04', 130, 200, 60)];
  const b = both(tr, '2026-12-12');
  assert.deepStrictEqual(b.close, { '2026-11': -866, '2026-12': 1382 });
  assert.deepStrictEqual(b.chain, { '2026-11': 238, '2026-12': 278 });
  conserved(b);
  // between the two closes: half of the −2,208 released in Nov, half still deferred on the 2 open contracts
  for (const marks of [{}, { c: 0.3 }]) {
    const m = both(tr.slice(0, 4), '2026-11-30', marks);
    assert.deepStrictEqual(m.chain, { '2026-11': 238 });
    assert.strictEqual(r2(m.C.deferredTotal), -1104);
    conserved(m);
  }
});

test('multi-hop A → B → C carries (own + carryIn) × f at each hop', () => {
  const tr = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R1'), T('d', 'BTC', '2026-12-02', '2026-12-04', 130, 400, 1200, 'R2'),
    T('e', 'CSP', '2026-12-02', '2027-01-08', 128, 200, 800, 'R2'), T('f', 'BTC', '2027-01-05', '2027-01-08', 128, 200, 40)];
  const b = both(tr, '2027-01-10');
  assert.deepStrictEqual(b.close, { '2026-11': -2208, '2026-12': 1684, '2027-01': 760 });
  // hop 2 slice: own +1,684 + carryIn −2,208 = −524; f = 200/400 → −262 booked 2 Dec, −262 carried; Jan = 760 − 262
  assert.deepStrictEqual(b.chain, { '2026-11': 0, '2026-12': -262, '2027-01': 498 });
  conserved(b);
  // three full hops: everything lands when the chain ends
  const full = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R1'), T('d', 'BTC', '2026-12-02', '2026-12-04', 130, 400, 1200, 'R2'),
    T('e', 'CSP', '2026-12-02', '2027-01-08', 128, 400, 1600, 'R2'), T('f', 'BTC', '2027-01-05', '2027-01-08', 128, 400, 80)];
  const bf = both(full, '2027-01-10');
  assert.deepStrictEqual(bf.chain, { '2026-11': 0, '2026-12': 0, '2027-01': 996 });
  conserved(bf);
});

test('dangling link (M = 0): f = 0, booked 100% on the close date; cyclic links terminate and leak nothing', () => {
  const dang = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R9')];
  const b = both(dang, '2026-12-12');
  assert.deepStrictEqual(b.chain, b.close);
  assert.strictEqual(b.C.deferredTotal, 0);
  conserved(b);
  // opener with a rollId but no closer (N = 0) gets nothing
  const orphanOpen = both([T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R7'), T('d', 'BTC', '2026-12-03', '2026-12-04', 130, 400, 60)], '2026-12-12');
  assert.deepStrictEqual(orphanOpen.chain, orphanOpen.close);
  // corrupted cycle: a(rollId RX) closed by b(RY); c(RY) closed by d(RX) → a ⇄ c
  const cyc = [T('a', 'CSP', '2026-11-01', '2026-11-20', 133, 400, 476, 'RX'), T('b', 'BTC', '2026-11-10', '2026-11-20', 133, 400, 2684, 'RY'),
    T('c', 'CSP', '2026-11-10', '2026-11-28', 130, 400, 2884, 'RY'), T('d', 'BTC', '2026-11-20', '2026-11-28', 130, 400, 300, 'RX')];
  const bc = both(cyc, '2026-12-12');
  assert.ok(inc(bc.C.events).every(e => Number.isFinite(e.amount)));
  conserved(bc);
  // PMCC self / mutual rolledFrom loops
  const loop = [{ id: 'p', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 2, closePrice: 1, qty: 1, fees: 0, closeFees: 0, entryDate: '2026-11-01', closeDate: '2026-11-10', expiry: '2026-11-20', rolledFrom: 'q' },
    { id: 'q', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 3, closePrice: 1, qty: 1, fees: 0, closeFees: 0, entryDate: '2026-11-10', closeDate: '2026-11-20', expiry: '2026-11-28', rolledFrom: 'p' },
    { id: 's', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 3, closePrice: 1, qty: 1, fees: 0, closeFees: 0, entryDate: '2026-11-10', closeDate: '2026-11-20', expiry: '2026-11-28', rolledFrom: 's' }];
  const bl = both([], '2026-12-12', {}, loop);
  assert.strictEqual(r2(sum(bl.C.events) + bl.C.deferredTotal), r2(sum(bl.led.events)));
});

test('cross-year Dec → Jan roll: chained P&L lands in January, so YTD shifts', () => {
  const tr = [T('a', 'CSP', '2026-12-10', '2026-12-24', 133, 400, 476), T('b', 'BTC', '2026-12-22', '2026-12-24', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-12-22', '2027-01-08', 130, 400, 2884, 'R1'), T('d', 'BTC', '2027-01-06', '2027-01-08', 130, 400, 60)];
  const b = both(tr, '2027-01-10');
  assert.deepStrictEqual(b.close, { '2026-12': -2208, '2027-01': 2824 });
  assert.deepStrictEqual(b.chain, { '2026-12': 0, '2027-01': 616 });
  const rc = A.calcMonthlyRealised(tr, [], '2027-01-10', 'close'), rh = A.calcMonthlyRealised(tr, [], '2027-01-10', 'chain');
  assert.strictEqual(A.homeFigures(rc, '2026-12-31').year.total, -2208);
  assert.strictEqual(A.homeFigures(rh, '2026-12-31').year.total, 0);
  assert.strictEqual(A.homeFigures(rc, '2027-01-10').year.total, 2824);
  assert.strictEqual(A.homeFigures(rh, '2027-01-10').year.total, 616);
  const tk = A.tickerPnL(tr, W, [], '2027', '2027-01-10', 'chain')[0];
  assert.strictEqual(tk.year, 616);
});

const LEAP = { id: 'L', side: 'long', type: 'C', underlying: 'X', status: 'open', entryPrice: 10, qty: 3, fees: 0, entryDate: '2026-01-05', expiry: '2027-06-18',
  lots: [{ id: 'b1', type: 'buy', date: '2026-01-05', qty: 2, price: 10, fee: 1 }, { id: 'b2', type: 'buy', date: '2026-03-02', qty: 1, price: 16, fee: 1 },
    { id: 's1', type: 'sell', date: '2026-11-03', qty: 1, price: 20, fee: 1 }, { id: 's2', type: 'sell', date: '2026-12-01', qty: 1, price: 8, fee: 1 }] };

test('leapRealisedEvents untouched: multi-lot average-cost trims identical in Chained', () => {
  const rolledLeap = { ...LEAP, id: 'L2', rolledFrom: 'L' };
  const legs = [LEAP, rolledLeap];
  const led = L.buildLedger([], [], legs, { today: '2026-12-12' });
  const C = L.chainIncomeEvents(led.events, [], legs);
  const leaps = led.events.filter(e => e.kind === 'leap');
  assert.ok(leaps.length === 4 && leaps.every(e => e.bucket === 'asset'));
  leaps.forEach(e => assert.strictEqual(C.events[led.events.indexOf(e)], e));
  assert.deepStrictEqual(L.leapRealisedEvents(LEAP).map(x => x.realised), L.leapRealisedEvents(JSON.parse(JSON.stringify(LEAP))).map(x => x.realised));
  assert.strictEqual(C.deferredTotal, 0);
});

test('PMCC short roll: linked (rolledFrom) chains, unlinked scan save stays close-date; LEAP line unchanged', () => {
  const P = { id: 'p1', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 2, closePrice: 5, qty: 1, fees: 0.65, closeFees: 0.65, entryDate: '2026-11-03', closeDate: '2026-11-24', expiry: '2026-11-28' };
  const C1 = { id: 'p2', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 4, closePrice: 0.5, qty: 1, fees: 0.65, closeFees: 0.65, entryDate: '2026-11-24', closeDate: '2026-12-05', expiry: '2026-12-12', rolledFrom: 'p1' };
  const linked = both([], '2026-12-12', {}, [LEAP, P, C1]);
  assert.deepStrictEqual(linked.close, { '2026-11': -301.3, '2026-12': 348.7 });
  assert.deepStrictEqual(linked.chain, { '2026-11': 0, '2026-12': 47.4 });
  conserved(linked);
  const unlinked = both([], '2026-12-12', {}, [LEAP, P, { ...C1, rolledFrom: undefined }]);
  assert.deepStrictEqual(unlinked.chain, unlinked.close);
  // Overview PMCC line (monthlyExtraSources → homeFigures.pmcc) follows the basis
  const fc = A.homeFigures(A.calcMonthlyRealised([], A.monthlyExtraSources([LEAP, P, C1], 'close'), '2026-12-12', 'close'), '2026-12-12');
  const fh = A.homeFigures(A.calcMonthlyRealised([], A.monthlyExtraSources([LEAP, P, C1], 'chain'), '2026-12-12', 'chain'), '2026-12-12');
  assert.strictEqual(fc.month.pmcc, 348.7);
  assert.strictEqual(fh.month.pmcc, 47.4);
  assert.strictEqual(fc.year.total, fh.year.total);
  // mid-roll PMCC with the replacement open and unpriced: carried into Unrealised (LEAPs line)
  const open = { ...C1, status: 'open', closePrice: null, closeDate: null, closeFees: 0, mark: null };
  const u = A.calcAllUnrealised([], [], () => null, [P, open], () => null, 'chain');
  assert.strictEqual(u.deferred, -301.3);
  assert.strictEqual(u.leaps, -301.3);
});

test('buildRollChain membership parity for fully linked non-partial chains', () => {
  const full = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R1'), T('d', 'BTC', '2026-12-02', '2026-12-04', 130, 400, 1200, 'R2'),
    T('e', 'CSP', '2026-12-02', '2027-01-08', 128, 400, 1600, 'R2'), T('f', 'BTC', '2027-01-05', '2027-01-08', 128, 400, 80)];
  for (const [tr, tip] of [[ANCHOR.slice(2), 'c'], [full, 'e']]) {
    const chain = RC.buildRollChain(tr, tip);
    const led = L.buildLedger(W, tr, [], { today: '2027-01-10' });
    const C = L.chainIncomeEvents(led.events, tr, []);
    const ids = new Set();
    C.events.forEach(e => { if (e.chained) { ids.add(e.legId); if (e.closerId) ids.add(e.closerId); } });
    assert.deepStrictEqual([...ids].sort(), chain.trades.map(t => t.id).sort());
  }
});

test('walkLegPairs parity: app.js pairs === ledger.js slices (legId, closerId, shares)', () => {
  const sets = [ANCHOR, [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 476), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2684, 'R1'),
    T('c', 'CSP', '2026-11-24', '2026-12-04', 130, 400, 2884, 'R1'), T('d1', 'BTC', '2026-11-28', '2026-12-04', 130, 200, 100), T('d2', 'BTC', '2026-12-03', '2026-12-04', 130, 200, 60)]];
  for (const tr of sets) {
    const { pairs } = A.walkLegPairs(tr);
    const app = [];
    Object.entries(pairs).forEach(([cid, ps]) => ps.forEach(p => app.push(`${p.legId}|${cid}|${p.shares}`)));
    const led = L.buildLedger(W, tr, [], { today: '2026-12-12' }).events.filter(e => e.closerId && e.openerShares != null).map(e => `${e.legId}|${e.closerId}|${e.shares}`);
    assert.deepStrictEqual(led.sort(), app.sort());
  }
});


// ───────────── v511: one chained ledger everywhere, no toggle, read-only broker bridge ─────────────
const fs = require('fs'), path = require('path');
const APPDIR = path.join(__dirname, '..', 'app');
const R = new Function(withLedger(
  ['returnBase', 'monthReturnPct', 'monthReturnCapital', 'averageAutoMonthReturn', 'reportLastYm', 'reportMonthEnd', 'reportYmInPeriod', 'reportDateInPeriod', 'reportMonthName', 'reportFigures', 'reportPeriods',
    'reportPeriodBounds', 'brokerBridgeText', 'reportBridgeLines'].map(extractFn).join('\n') +
  '\nreturn {reportFigures,reportPeriods,reportBridgeLines,brokerBridgeText};'
))();
const WC = new Function('db', withLedger(
  extractFn('optionsLib') + '\nconst OPTS=optionsLib();\n' +
  ['walkLegPairs', 'shareRealisations', 'normWheelShortStcClosers', 'realisedPremium', 'calcWheel', 'wheelRollDeferred', 'daysBetweenUTC',
    'wheelPeakCapital', 'wheelCycleEndDate', 'cycleReturn', 'wheelNetPnlNow'].map(extractFn).join('\n') +
  '\nreturn {calcWheel,wheelRollDeferred,cycleReturn,wheelNetPnlNow};'
));

test('v511: zero toggle elements and zero optrack-pnl-basis references anywhere in app/', () => {
  const files = fs.readdirSync(APPDIR).filter(f => /\.(js|html|css)$/.test(f));
  for (const f of files) {
    const src = fs.readFileSync(path.join(APPDIR, f), 'utf8');
    for (const needle of ['optrack-pnl-basis', 'setPnlBasis', 'pnlBasis', 'home-basis', 'data-basis=', 'ledgerForBasis', 'PNL_BASES', 'hm-links'])
      assert.ok(!src.includes(needle), `${f} still contains ${needle}`);
  }
  const home = extractFn('renderHome');
  assert.ok(home.includes('<p class="home-more"><a onclick="switchView(\'analytics\')">More data</a> · <a onclick="switchView(\'report\')">Report</a></p>'));
  assert.ok(home.includes('const wl=calcWinLoss()')); // Win rate / Avg win-loss stay close-date
  assert.ok(!extractFn('calcWinLoss').includes('chainIncomeEvents'));
});

test('v511: Overview and Report read the same chained rows — anchor Nov +1,142.72 / Dec +1,167.80 / +2,310.52 to the penny', () => {
  const rows = A.calcMonthlyRealised(ANCHOR, [], '2026-12-12');
  const home = A.homeFigures(rows, '2026-12-12');
  const F = R.reportFigures(rows, '2026-12-12', 0, null, [], null);
  const per = R.reportPeriods(rows, '2026-12-12', []);
  assert.strictEqual(home.month.total, 1167.8);
  assert.strictEqual(F.thisMonth, 1167.8);
  assert.strictEqual(A.homeFigures(rows, '2026-11-30').month.total, 1142.72);
  assert.strictEqual(per.find(p => p.key === 'lastMonth').income, 1142.72);
  assert.strictEqual(home.year.total, 2310.52);
  assert.strictEqual(per.find(p => p.key === 'ytd').income, 2310.52);
  assert.strictEqual(per.find(p => p.key === 'total').realised, 2310.52);
  // Σ chained Wheel card Realised (the wheel is finished, nothing deferred) === Report === Overview
  const db = { trades: ANCHOR };
  const w = WC(db), m = w.calcWheel(W[0]);
  assert.strictEqual(m.rollDeferred, 0);
  assert.strictEqual(m.realisedPnL, 2310.52);
});

test('v511: broker bridge shows +$3,380.12 / $2,212.32 only when a cross-month roll exists, empty otherwise', () => {
  const led = L.buildChainedLedger(W, ANCHOR, [], { today: '2026-12-12' });
  const dec = L.chainBridge(led, '2026-12-01', '2026-12-12'), nov = L.chainBridge(led, '2026-11-01', '2026-11-30');
  assert.deepStrictEqual([dec.chained, dec.closeDate, dec.rolledIn, dec.rolledOut], [1167.8, 3380.12, -2212.32, 0]);
  assert.deepStrictEqual([nov.chained, nov.closeDate, nov.rolledIn, nov.rolledOut], [1142.72, -1069.6, 0, -2212.32]);
  assert.strictEqual(L.chainBridge(led, '2026-01-01', '2026-12-12').diff, 0);
  const t = R.brokerBridgeText(1167.8, 3380.12, dec, 'a prior month');
  assert.strictEqual(t, 'Broker close-date: +$3,380.12 (-$2,212.32 rolled in from a prior month).');
  assert.strictEqual(R.brokerBridgeText(1142.72, -1069.6, nov, 'a prior month'), 'Broker close-date: -$1,069.60 (-$2,212.32 rolled forward).');
  assert.strictEqual(R.brokerBridgeText(2310.52, 2310.52, L.chainBridge(led, '2026-01-01', '2026-12-12'), 'last year'), '');
  assert.strictEqual(R.brokerBridgeText(1, 1.004, null, 'x'), '');
  // Report footnotes: Dec (this month) and Nov (last month) only; YTD/Total match so stay silent
  const rows = A.calcMonthlyRealised(ANCHOR, [], '2026-12-12'), rowsC = A.calcMonthlyRealised(ANCHOR, [], '2026-12-12', 'close');
  const lines = R.reportBridgeLines(R.reportPeriods(rows, '2026-12-12', []), R.reportPeriods(rowsC, '2026-12-12', []), 1167.8, 3380.12, led, '2026-12-12');
  assert.deepStrictEqual(lines, [
    'This month option income, broker close-date: +$3,380.12 (-$2,212.32 rolled in from a prior month).',
    'Last month (November 2026) option income, broker close-date: -$1,069.60 (-$2,212.32 rolled forward).']);
  // same-month roll / no roll: no bridge at all
  const same = base.concat([T('a', 'CSP', '2026-11-03', '2026-11-14', 133, 400, 475.34), T('b', 'BTC', '2026-11-10', '2026-11-14', 133, 400, 2687.66, 'R1'),
    T('c', 'CSP', '2026-11-10', '2026-11-21', 130, 400, 2879.76, 'R1'), T('d', 'BTC', '2026-11-20', '2026-11-21', 130, 400, 60)]);
  const ls = L.buildChainedLedger(W, same, [], { today: '2026-12-12' });
  const rs = A.calcMonthlyRealised(same, [], '2026-12-12'), rsc = A.calcMonthlyRealised(same, [], '2026-12-12', 'close');
  assert.deepStrictEqual(rs.map(r => [r.ym, r.profit]), rsc.map(r => [r.ym, r.profit])); // profit identical; gross collected/loss net within the chain
  assert.deepStrictEqual(R.reportBridgeLines(R.reportPeriods(rs, '2026-12-12', []), R.reportPeriods(rsc, '2026-12-12', []), 560.36, 560.36, ls, '2026-12-12'), []);
  // Home wires the bridge into the month and This year ⓘ tooltips
  const home = extractFn('renderHome');
  assert.ok(/brokerBridgeText\(/.test(home) && /a prior month/.test(home) && /last year/.test(home));
  assert.ok(extractFn('renderReport').includes('reportBridgeLines('));
});

test('v511: mid-roll Wheel card — Realised = chained ledger, AROC reads it, Net P&L (now) unchanged priced, dash unpriced', () => {
  // live roll: closed $133P leg bought back, $130P replacement still open (far expiry so the real clock never ends it)
  const tr = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 475.34), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2687.66, 'R1'),
    T('c', 'CSP', '2026-11-24', '2099-12-18', 130, 400, 2879.76, 'R1')];
  const db = { trades: tr }, w = WC(db), m = w.calcWheel(W[0]);
  const led = L.buildChainedLedger(W, tr, [], {});
  const chainedRealised = r2(sum(led.events.filter(e => e.wheelId === 'w')));
  assert.strictEqual(m.premiumRealisedClose, -2212.32);
  assert.strictEqual(m.rollDeferred, -2212.32);
  assert.strictEqual(m.realisedPnL, chainedRealised);
  assert.strictEqual(m.realisedPnL, 0);
  assert.strictEqual(m.breakeven, null); // no shares; Breakeven stays cash-basis (premiumNet unchanged)
  assert.strictEqual(r2(m.premiumNet), r2(475.34 - 2687.66 + 2879.76));
  const cr = w.cycleReturn(W[0], m, null, 0, '2026-12-12');
  assert.strictEqual(cr.realised, m.realisedPnL);
  // card wiring: Net = chained Realised + (open leg MTM + deferred carry) === close-date Realised + open leg MTM
  const legPft = 1500.4;
  const closeNet = w.wheelNetPnlNow({ realised: m.premiumRealisedClose, hasOpenOption: true, optionPriced: true, openOptionPnl: legPft, hasOpenShares: false });
  const chainNet = w.wheelNetPnlNow({ realised: m.realisedPnL, hasOpenOption: true, optionPriced: true, openOptionPnl: r2(legPft + m.rollDeferred), hasOpenShares: false });
  assert.strictEqual(chainNet, closeNet);
  assert.strictEqual(chainNet, r2(-2212.32 + 1500.4));
  assert.strictEqual(w.wheelNetPnlNow({ realised: m.realisedPnL, hasOpenOption: true, optionPriced: false, openOptionPnl: null, hasOpenShares: false }), null);
  // conservation on the card for priced and unpriced legs
  assert.strictEqual(r2(m.realisedPnL + m.rollDeferred), m.premiumRealisedClose);
  const card = extractFn('renderRotationWindow');
  assert.ok(card.includes('const _rollDef=+m.rollDeferred||0;'));
  assert.ok(card.includes('openOptionPnl:_legPft!=null?Math.round((_legPft+_rollDef)*100)/100:_legPft'));
  // Chain Captured % untouched
  assert.ok(!extractFn('buildRollChain').includes('chainIncomeEvents'));
});

test('v511: Σ chained Wheel cards === Report realised === Overview, with an open roll on one wheel and a finished roll on another', () => {
  const W2 = [{ id: 'w', ticker: 'SPCX', status: 'open' }, { id: 'v', ticker: 'NVDX', status: 'open' }];
  const live = [T('a', 'CSP', '2026-11-19', '2026-11-27', 133, 400, 475.34), T('b', 'BTC', '2026-11-24', '2026-11-27', 133, 400, 2687.66, 'R1'),
    T('c', 'CSP', '2026-11-24', '2099-12-18', 130, 400, 2879.76, 'R1')];
  const done = ANCHOR.map(t => ({ ...t, id: 'v' + t.id, wheelId: 'v', ticker: 'NVDX', rollId: t.rollId ? 'V' + t.rollId : undefined }));
  const all = live.concat(done);
  const today = new Date().toISOString().slice(0, 10);
  const rows = A.calcMonthlyRealised(all, [], today);
  const overview = r2(rows.reduce((a, r) => a + r.profit, 0));
  const report = R.reportPeriods(rows, today, []).find(p => p.key === 'total').realised;
  const w = WC({ trades: all });
  const cards = r2(W2.reduce((a, x) => a + w.calcWheel(x).realisedPnL, 0));
  assert.strictEqual(overview, 2310.52);
  assert.strictEqual(report, overview);
  assert.strictEqual(cards, overview);
  const closeTotal = r2(A.calcMonthlyRealised(all, [], today, 'close').reduce((a, r) => a + r.profit, 0));
  const u = A.calcAllUnrealised(W2, all, () => null, [], () => null);
  assert.strictEqual(r2(overview + u.deferred), closeTotal); // unpriced replacement: carried, not lost
  assert.strictEqual(u.deferred, -2212.32);
});
