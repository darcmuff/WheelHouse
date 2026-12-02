// v493: LEAP cards with several lots. The ledger books one event per sell (average cost, same as the card),
// so LEAP card Realised, Report / Monthly (optsMonthly, legPnL) and the chart (OT_LEDGER) agree to the penny.
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractFn, extractConst, withLedger } = require('./extract');
const Ledger = require('../app/ledger.js');

const names = ['leapLot', 'leapKeepFilledAt', 'leapLotsFrom', 'leapRunLots', 'leapSyncFromLots', 'leapApplyBuy', 'leapApplySell',
  'leapExpireLeg', 'leapCampaign', 'optsMonthly', 'sharesLeapsDaily', '_bucketKey', 'pnlBuckets', 'reportDeltaLeapItems'];
const F = new Function(withLedger(
  extractFn('optionsLib') + '\nconst OPTS=optionsLib();\n' + extractConst('PNL_RANGES') + extractConst('PNL_DEFAULT_GRAN') + extractConst('_iso') +
  names.map(extractFn).join('\n') + '\nreturn {OPTS,' + names.join(',') + '};'))();

const TODAY = '2026-12-02';
const r2 = n => Math.round(n * 100) / 100;
const base = { id: 'L', groupId: 'L', underlying: 'X', type: 'C', side: 'long', strike: 100, expiry: '2027-06-18', fees: 0, status: 'open', mark: null };
const B = (date, qty, price, fee, filledAt) => ({ type: 'buy', date, qty, price, fee, ...(filledAt ? { filledAt } : {}) });
const S = (date, qty, price, fee, filledAt) => ({ type: 'sell', date, qty, price, fee, ...(filledAt ? { filledAt } : {}) });
// Build a card the way the app does: first buy, then Buy more / Sell some in order.
function card(lots, extra) {
  const f = lots[0];
  let l = F.leapSyncFromLots({ ...base, ...(extra || {}), qty: f.qty, entryPrice: f.price, entryDate: f.date, fees: f.fee }, [f]);
  lots.slice(1).forEach(x => { if (x.type === 'buy') l = F.leapApplyBuy(l, x); else { const r = F.leapApplySell(l, x); if (r.err) throw new Error(r.err); l = r.leg; } });
  return l;
}
const evs = (legs, today) => Ledger.buildLedger([], [], Array.isArray(legs) ? legs : [legs], { today: today || TODAY }).events.filter(e => e.kind === 'leap');
const pairs = l => evs(l).map(e => [e.date, e.amount]);
const sum = a => r2(a.reduce((s, e) => s + e.amount, 0));
const cardR = l => F.leapCampaign(l, []).realised;
const monthTot = l => r2(Object.values(F.optsMonthly([l]).byMonth).reduce((a, v) => a + v, 0));
// card = ledger = legPnL = optsMonthly, to the penny
function agree(l, expected) {
  const led = sum(evs(l));
  assert.equal(led, expected, 'ledger');
  assert.equal(cardR(l), expected, 'card Realised');
  assert.equal(F.OPTS.legPnL(l).realized, expected, 'legPnL');
  assert.equal(monthTot(l), expected, 'optsMonthly');
}

test('1. single lot: one event, +996', () => {
  const l = card([B('2026-02-01', 2, 10, 2), S('2026-03-01', 2, 15, 2)]);
  assert.deepEqual(pairs(l), [['2026-03-01', 996]]);
  assert.equal(evs(l)[0].partial, false);
  agree(l, 996);
});

test('2. multi-buy, no trim (1@10, 1@20, sell 2@25): one event, +1,996', () => {
  const l = card([B('2026-01-05', 1, 10, 1), B('2026-01-20', 1, 20, 1), S('2026-04-01', 2, 25, 2)]);
  assert.deepEqual(pairs(l), [['2026-04-01', 1996]]);
  agree(l, 1996);
});

test('3. trim then close: +498 on the trim date, +396 on the close date', () => {
  const l = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1), S('2026-03-01', 2, 12, 2)]);
  assert.deepEqual(pairs(l), [['2026-02-01', 498], ['2026-03-01', 396]]);
  assert.deepEqual(evs(l).map(e => e.partial), [true, false]);
  agree(l, 894);
});

test('4. trim then Expired: +498 and −2,002 (only the 2 remaining contracts), total −1,504', () => {
  const l0 = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1)]);
  const x = F.leapExpireLeg(l0, '2026-06-18', TODAY);
  assert.ok(!x.err, x.err);
  assert.equal(x.leg.status, 'expired');
  assert.deepEqual(pairs(x.leg), [['2026-02-01', 498], ['2026-06-18', -2002]]);
  agree(x.leg, -1504);
});

test('5. multiple trims then close: +498, +798, −204 = 1,092', () => {
  const l = card([B('2026-01-05', 4, 10, 4), S('2026-02-01', 1, 15, 1), S('2026-02-15', 1, 18, 1), S('2026-03-01', 2, 9, 2)]);
  assert.deepEqual(pairs(l), [['2026-02-01', 498], ['2026-02-15', 798], ['2026-03-01', -204]]);
  agree(l, 1092);
});

test('6. cross-year (buy + trim 2025, close 2026): 2026 YTD slice is 396, 2025 keeps 498', () => {
  const l = card([B('2025-11-03', 3, 10, 3), S('2025-12-01', 1, 15, 1), S('2026-02-01', 2, 12, 2)]);
  assert.deepEqual(pairs(l), [['2025-12-01', 498], ['2026-02-01', 396]]);
  assert.equal(Ledger.groupEventsByPeriod(evs(l), { gran: 'Year', from: '2026-01-01' }).net, 396);
  assert.equal(Ledger.groupEventsByPeriod(evs(l), { gran: 'Year', to: '2025-12-31' }).net, 498);
  const mo = F.optsMonthly([l]).byMonth;
  assert.equal(mo['2025-12'], 498); assert.equal(mo['2026-02'], 396);
  agree(l, 894);
  // cross-year expiry too
  const x = F.leapExpireLeg(card([B('2025-11-03', 3, 10, 3), S('2025-12-01', 1, 15, 1)]), '2026-06-18', TODAY).leg;
  assert.deepEqual(pairs(x), [['2025-12-01', 498], ['2026-06-18', -2002]]);
  agree(x, -1504);
});

test('7. buy fees are pro-rata: the trim carries 1/3 (cost 1,001), the close 2/3 (cost 2,002)', () => {
  const l = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1), S('2026-03-01', 2, 12, 2)]);
  const e = evs(l);
  assert.deepEqual(e.map(x => x.capital), [1001, 2002]);
  assert.deepEqual(e.map(x => x.fees), [2, 4]);   // sell fee + its share of buy fees
  assert.deepEqual(e.map(x => [x.grossIn, x.grossOut]), [[498, 0], [396, 0]]);
});

test('8. trim on a still-open card: +498 booked on the trim date (partial), card stays open, unrealised on the rest unchanged', () => {
  const l = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1)]);
  assert.equal(l.status, 'open'); assert.equal(l.qty, 2);
  const e = evs(l);
  assert.deepEqual(e.map(x => [x.date, x.amount, x.partial]), [['2026-02-01', 498, true]]);
  agree(l, 498);
  const marked = { ...l, mark: 12 };
  const L = Ledger.buildLedger([], [], [marked], { today: TODAY });
  const o = L.open.find(x => x.legId === 'L');
  assert.equal(r2(o.unrealised), r2(2 * 12 * 100 - 2002));
  assert.equal(F.OPTS.legPnL(marked).unrealized, r2(2 * 12 * 100 - 2002));
  assert.equal(F.leapCampaign(marked, []).leapUnreal, r2(2 * 12 * 100 - 2002));
});

test('9. sold out by trims only: +498 and +998, closed, total 1,496', () => {
  const l = card([B('2026-01-05', 2, 10, 2), S('2026-02-01', 1, 15, 1), S('2026-02-10', 1, 20, 1)]);
  assert.equal(l.status, 'closed');
  assert.deepEqual(pairs(l), [['2026-02-01', 498], ['2026-02-10', 998]]);
  agree(l, 1496);
});

test('10. exercised/assigned after a trim (Close modal path: $0 sell, status assigned): −2,002 on the remaining 2 only', () => {
  const l0 = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1)]);
  const sold = F.leapApplySell(l0, { qty: 2, price: 0, fee: 0, date: '2026-06-18' });
  const l = { ...sold.leg, status: 'assigned' };
  assert.deepEqual(pairs(l), [['2026-02-01', 498], ['2026-06-18', -2002]]);
  agree(l, -1504); // exercise proceeds / share lot not modelled (unchanged, separate product call)
});

test('11. HOOD 3/19/27 $75C regression: +138.91 and +847.82 = 986.73 (was 1,272.28)', () => {
  const l = card([B('2026-02-12', 3, 20, 1.62), S('2026-02-19', 1, 21.4, 0.55), S('2026-03-10', 2, 24.25, 1.1)]);
  assert.deepEqual(pairs(l), [['2026-02-19', 138.91], ['2026-03-10', 847.82]]);
  agree(l, 986.73);
});

test('12. invariant: sum of ledger events per card = card Realised = legPnL = optsMonthly, per month too (seeded random books)', () => {
  let seed = 493; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const day = n => new Date(Date.UTC(2025, 0, 1) + n * 864e5).toISOString().slice(0, 10);
  for (let k = 0; k < 300; k++) {
    let d = Math.floor(rnd() * 300), open = 0; const lots = [];
    const n = 1 + Math.floor(rnd() * 7);
    for (let i = 0; i < n; i++) {
      d += Math.floor(rnd() * 40);
      const px = r2(0.5 + rnd() * 40), fee = r2(rnd() * 3);
      if (open > 0 && (i > 0 && rnd() < 0.55)) { const q = 1 + Math.floor(rnd() * open); lots.push(S(day(d), q, px, fee)); open -= q; }
      else { const q = 1 + Math.floor(rnd() * 5); lots.push(B(day(d), q, px, fee)); open += q; }
      if (!open) break;
    }
    let l = card(lots, { id: 'R' + k });
    if (l.status === 'open' && rnd() < 0.4) { const x = F.leapExpireLeg(l, day(d + 1) > TODAY ? TODAY : day(d + 1), TODAY); if (!x.err) l = x.leg; }
    const e = evs(l), exp = cardR(l);
    assert.equal(sum(e), exp, 'ledger vs card #' + k);
    assert.equal(F.OPTS.legPnL(l).realized, exp, 'legPnL #' + k);
    const mo = F.optsMonthly([l]).byMonth, led = {};
    e.forEach(x => { const ym = x.date.slice(0, 7); led[ym] = r2((led[ym] || 0) + x.amount); });
    Object.keys(led).forEach(ym => assert.equal(r2(mo[ym]), led[ym], 'month ' + ym + ' #' + k));
    assert.equal(e.filter(x => !x.partial).length, l.status === 'open' ? 0 : 1, 'exactly one final event on a closed card #' + k);
  }
});

test('13. average cost, not FIFO (pinned): 1@10 + 1@20, trim 1@15 on an open card books −2.00, not FIFO +498', () => {
  const l = card([B('2026-01-05', 1, 10, 1), B('2026-01-06', 1, 20, 1), S('2026-02-01', 1, 15, 1)]);
  assert.deepEqual(pairs(l), [['2026-02-01', -2]]);
  agree(l, -2);
});

test('15. trims do not inflate win / closed counts: income stats ignore LEAP events; one closed-LEAP row per card', () => {
  const l = card([B('2026-01-05', 4, 10, 4), S('2026-02-01', 1, 15, 1), S('2026-02-15', 1, 18, 1), S('2026-03-01', 2, 9, 2)]);
  const open = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1)], { id: 'O' });
  const L = Ledger.buildLedger([], [], [l, open], { today: TODAY });
  assert.equal(L.events.filter(e => e.kind === 'leap').length, 4);
  assert.equal(Ledger.summarizeIncome(L.events).count, 0);
  const rows = F.reportDeltaLeapItems([l, open], null);
  assert.equal(rows.length, 1, 'only the closed card');
  assert.equal(rows[0].amount, 1092); assert.equal(rows[0].win, true);
  assert.equal(L.events.filter(e => e.kind === 'leap' && !e.partial).length, 1, 'one closing event per closed card');
});

test('(a) two trims on the same date sum in daily and period chart totals (no overwrite by legId + date)', () => {
  const l = card([B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1), S('2026-02-01', 1, 9, 1)]);
  assert.deepEqual(pairs(l), [['2026-02-01', 498], ['2026-02-01', -102]]);
  const day = Ledger.groupEventsByPeriod(evs(l), { gran: 'Day' }).buckets;
  assert.deepEqual(day, [{ key: '2026-02-01', gain: 498, loss: 102, net: 396 }]);
  const daily = F.sharesLeapsDaily([], [l], TODAY, []);
  assert.deepEqual(daily, [{ date: '2026-02-01', gain: 498, loss: 102, amount: 396 }]);
  const pb = F.pnlBuckets(daily, 'YTD', 'Month', TODAY);
  assert.equal(pb.buckets.find(b => b.key === '2026-02-01').net, 396);
  assert.equal(pb.net, 396);
  assert.equal(F.optsMonthly([l]).byMonth['2026-02'], 396);
});

test('(b) out-of-order lot arrays replay chronologically; same-day fill times order the day', () => {
  const ordered = [B('2026-01-05', 3, 10, 3), S('2026-02-01', 1, 15, 1), S('2026-03-01', 2, 12, 2)];
  const a = card(ordered);
  const shuffled = { ...a, lots: [a.lots[2], a.lots[0], a.lots[1]] };
  const rev = { ...a, lots: a.lots.slice().reverse() };
  [shuffled, rev].forEach(x => { assert.deepEqual(pairs(x), [['2026-02-01', 498], ['2026-03-01', 396]]); agree(x, 894); });
  // Same day, every lot timed: buy@10 09:31, sell 10:00 (against 10.01 avg), buy@20 11:00, listed out of order
  const timed = { ...base, status: 'open', lots: [
    B('2026-01-05', 1, 20, 1, '2026-01-05T11:00:00+00:00'), S('2026-01-05', 1, 15, 1, '2026-01-05T10:00:00+00:00'), B('2026-01-05', 1, 10, 1, '2026-01-05T09:31:00+00:00')] };
  const t = F.leapSyncFromLots(timed, timed.lots);
  assert.deepEqual(pairs(t), [['2026-01-05', 498]]);
  agree(t, 498);
  // Same lots without times: buys first, then the sell at the 15.01 average
  const untimed = F.leapSyncFromLots({ ...base }, timed.lots.map(({ filledAt, ...x }) => x));
  assert.deepEqual(pairs(untimed), [['2026-01-05', -2]]);
  agree(untimed, -2);
  assert.deepEqual(Ledger.leapOrderLots(timed.lots).map(x => x.price), [10, 15, 20]);
});
