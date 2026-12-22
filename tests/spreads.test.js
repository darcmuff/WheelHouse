const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SP = require('../app/spreads-math.js');
const LEDGER = require('../app/ledger.js');
const TIER = require('../app/entitlement.js');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'app', 'sw.js'), 'utf8');
const DEMO = fs.readFileSync(path.join(ROOT, 'app', 'demo.js'), 'utf8');
const BRAND_SRC = fs.readFileSync(path.join(ROOT, 'app', 'brand.js'), 'utf8');
const brandWin = {};
new Function('window', BRAND_SRC)(brandWin);
const PLANS = brandWin.BRAND.plans;

test('PCS (Put Credit Spread): fee-inclusive width, credit, max risk/profit, breakeven, MTM, captured %, realised & AROC', () => {
  const openSp = {
    id: 'sp-pcs-1', ticker: 'AAPL', subtype: 'PCS', status: 'open', qty: 2,
    expiry: '2027-01-15', openDate: '2026-12-01', openFees: 1.30, closeFees: 0,
    shortLeg: { strike: 230, type: 'P', openPrice: 2.35, mark: 1.10, fees: 0.65 },
    longLeg:  { strike: 225, type: 'P', openPrice: 1.15, mark: 0.45, fees: 0.65 }
  };
  const m = SP.calcSpread(openSp, { today: '2026-12-16' });
  assert.equal(m.width, 1000);
  assert.equal(m.netCredit, 238.7);           // (2.35 - 1.15) * 200 - 1.30
  assert.equal(m.maxProfit, 238.7);
  assert.equal(m.maxRisk, 761.3);             // 1000 - 238.7
  assert.equal(m.breakeven, 228.81);          // 230 - 238.7 / 200 = 228.8065 -> 228.81
  assert.equal(m.bothPriced, true);
  assert.equal(m.openMtm, 108.7);             // 238.7 - (1.10 - 0.45)*200 = 238.7 - 130
  assert.equal(m.netPnLNow, 108.7);
  assert.equal(m.capturedPct, 46);            // Math.round(108.7 / 238.7 * 100)
  assert.equal(m.maxRoR, 31.35);              // 238.7 / 761.3 * 100

  // Closed early
  const closedSp = {
    ...openSp, status: 'closed', closeDate: '2026-12-21', closeFees: 1.30,
    shortLeg: { ...openSp.shortLeg, closePrice: 0.60 },
    longLeg:  { ...openSp.longLeg,  closePrice: 0.20 }
  };
  const mc = SP.calcSpread(closedSp, { today: '2026-12-22' });
  assert.equal(mc.realisedPnL, 157.4);        // 238.7 - (0.60 - 0.20)*200 - 1.30
  assert.equal(mc.daysHeld, 20);
  assert.equal(mc.realisedRoR, 20.68);        // 157.4 / 761.3 * 100
  assert.equal(mc.annualisedRoR, 377.32);     // (157.4 / 761.3) * (365/20) * 100

  // Expired worthless ($0 / $0)
  const expSp = {
    ...openSp, status: 'expired', closeDate: '2027-01-15', closeFees: 0,
    shortLeg: { ...openSp.shortLeg, closePrice: null },
    longLeg:  { ...openSp.longLeg,  closePrice: null }
  };
  const me = SP.calcSpread(expSp, { today: '2027-01-16' });
  assert.equal(me.realisedPnL, 238.7);
});

test('CCS (Call Credit Spread): strikes, breakeven, MTM & realised', () => {
  const sp = {
    id: 'sp-ccs-1', ticker: 'AMD', subtype: 'CCS', status: 'open', qty: 1,
    expiry: '2027-01-15', openDate: '2026-12-01', openFees: 1.30, closeFees: 0,
    shortLeg: { strike: 170, type: 'C', openPrice: 3.10, mark: 1.50 },
    longLeg:  { strike: 175, type: 'C', openPrice: 1.60, mark: 0.70 }
  };
  const m = SP.calcSpread(sp, { today: '2026-12-10' });
  assert.equal(m.width, 500);
  assert.equal(m.netCredit, 148.7);
  assert.equal(m.maxRisk, 351.3);
  assert.equal(m.breakeven, 171.49);          // 170 + 148.7/100
  assert.equal(m.openMtm, 68.7);              // 148.7 - (1.50 - 0.70)*100
  assert.equal(m.capturedPct, 46);
});

test('CDS (Call Debit Spread) and PDS (Put Debit Spread): net debit, max risk/profit, breakeven, MTM & realised', () => {
  const cds = {
    id: 'sp-cds-1', ticker: 'MSFT', subtype: 'CDS', status: 'open', qty: 1,
    expiry: '2027-01-15', openDate: '2026-12-01', openFees: 1.30, closeFees: 0,
    longLeg:  { strike: 440, type: 'C', openPrice: 14.50, mark: 18.00 },
    shortLeg: { strike: 450, type: 'C', openPrice: 9.00,  mark: 11.00 }
  };
  const mc = SP.calcSpread(cds, { today: '2026-12-10' });
  assert.equal(mc.width, 1000);
  assert.equal(mc.netDebit, 551.3);           // (14.50 - 9.00)*100 + 1.30
  assert.equal(mc.maxRisk, 551.3);
  assert.equal(mc.maxProfit, 448.7);          // 1000 - 551.3
  assert.equal(mc.breakeven, 445.51);         // 440 + 5.513
  assert.equal(mc.openMtm, 148.7);            // (18 - 11)*100 - 551.3
  assert.equal(mc.capturedPct, 33);           // round(148.7 / 448.7 * 100)

  const pds = {
    id: 'sp-pds-1', ticker: 'NVDA', subtype: 'PDS', status: 'closed', qty: 2,
    expiry: '2027-01-15', openDate: '2026-12-01', closeDate: '2026-12-11', openFees: 2.60, closeFees: 2.60,
    longLeg:  { strike: 180, type: 'P', openPrice: 8.50, closePrice: 12.00 },
    shortLeg: { strike: 170, type: 'P', openPrice: 4.50, closePrice: 6.50 }
  };
  const mp = SP.calcSpread(pds, { today: '2026-12-22' });
  assert.equal(mp.width, 2000);
  assert.equal(mp.netDebit, 802.6);           // (8.50 - 4.50)*200 + 2.60
  assert.equal(mp.maxRisk, 802.6);
  assert.equal(mp.maxProfit, 1197.4);
  assert.equal(mp.breakeven, 175.99);         // 180 - 802.6/200 = 175.987
  assert.equal(mp.realisedPnL, 294.8);        // (12 - 6.5)*200 - 802.6 - 2.60 = 1100 - 805.2
});

test('Strict unpriced invariant: missing EITHER leg mark or BOTH marks yields null Net P&L and hides captured % (zero fake green)', () => {
  const base = {
    id: 'sp-u', ticker: 'AAPL', subtype: 'PCS', status: 'open', qty: 1,
    expiry: '2027-01-15', openDate: '2026-12-01', openFees: 1.30,
    shortLeg: { strike: 230, type: 'P', openPrice: 2.00, mark: 0.80 },
    longLeg:  { strike: 225, type: 'P', openPrice: 1.00, mark: null }
  };
  // One leg missing (long mark null)
  const m1 = SP.calcSpread(base, { today: '2026-12-10' });
  assert.equal(m1.bothPriced, false);
  assert.equal(m1.openMtm, null);
  assert.equal(m1.netPnLNow, null);
  assert.equal(m1.capturedPct, null);

  // Other leg missing (short mark null)
  const m2 = SP.calcSpread({ ...base, shortLeg: { ...base.shortLeg, mark: null }, longLeg: { ...base.longLeg, mark: 0.40 } }, { today: '2026-12-10' });
  assert.equal(m2.bothPriced, false);
  assert.equal(m2.netPnLNow, null);
  assert.equal(m2.capturedPct, null);

  // Both legs missing
  const m3 = SP.calcSpread({ ...base, shortLeg: { ...base.shortLeg, mark: null }, longLeg: { ...base.longLeg, mark: null } }, { today: '2026-12-10' });
  assert.equal(m3.bothPriced, false);
  assert.equal(m3.netPnLNow, null);
  assert.equal(m3.capturedPct, null);

  // Guard Max Risk <= 0 -> maxRoR is null
  const zeroRisk = SP.calcSpread({ ...base, shortLeg: { strike: 100, type: 'P', openPrice: 6, mark: 1 }, longLeg: { strike: 95, type: 'P', openPrice: 0, mark: 0 }, openFees: 0 });
  assert.equal(zeroRisk.maxRoR, null);

  // Pane summary returns null Net P&L (now) when any open spread is unpriced
  const sum = SP.summarizeSpreads([base], { today: '2026-12-10' });
  assert.equal(sum.unpricedOpen, 1);
  assert.equal(sum.netPnLNow, null);
});

test('Rolled spread Chained ledger, Broker close-date bridge & Total Account parity (Wheels + LEAPs + Spreads)', () => {
  const sp1 = {
    id: 'sp-r1', ticker: 'AAPL', subtype: 'PCS', status: 'closed', qty: 1,
    expiry: '2026-12-18', openDate: '2026-11-15', closeDate: '2026-11-28', openFees: 1, closeFees: 1,
    shortLeg: { strike: 230, type: 'P', openPrice: 2.00, closePrice: 3.00 },
    longLeg:  { strike: 225, type: 'P', openPrice: 1.00, closePrice: 1.50 }
  }; // Realised = (100 - 1) - (150) - 1 = -52
  const sp2Open = {
    id: 'sp-r2', ticker: 'AAPL', subtype: 'PCS', status: 'open', qty: 1,
    expiry: '2027-01-15', openDate: '2026-11-28', openFees: 1, closeFees: 0,
    rolledFrom: 'sp-r1',
    shortLeg: { strike: 225, type: 'P', openPrice: 2.60, mark: 1.60 },
    longLeg:  { strike: 220, type: 'P', openPrice: 1.10, mark: 0.70 }
  }; // Net credit = 149, openMtm = 149 - 90 = +59

  // While sp2 is open: sp1 (-52) is deferred into Unrealised; chained realised = 0
  const L1 = LEDGER.buildChainedLedger([], [], [], { today: '2026-12-10', spreads: [sp1, sp2Open] });
  assert.equal(L1.events[0].amount + 0, 0);
  assert.equal(L1.deferredSpread, -52);
  assert.equal(L1.deferredTotal, -52);
  // Invariant: Chained Realised + Deferred + Open MTM === Close-date Realised + Open MTM
  assert.equal(0 + L1.deferredSpread + 59, -52 + 59);

  // Close sp2 in December -> crosses Nov->Dec boundary!
  const sp2Closed = {
    ...sp2Open, status: 'closed', closeDate: '2026-12-15', closeFees: 1,
    shortLeg: { ...sp2Open.shortLeg, closePrice: 0.50 },
    longLeg:  { ...sp2Open.longLeg,  closePrice: 0.10 }
  }; // sp2 own realised = 149 - 40 - 1 = +108; chained total in Dec = 108 - 52 = +56
  const L2 = LEDGER.buildChainedLedger([], [], [], { today: '2026-12-22', spreads: [sp1, sp2Closed] });
  assert.equal(L2.deferredSpread, 0);
  const novEv = L2.events.find(e => e.legId === 'sp-r1');
  const decEv = L2.events.find(e => e.legId === 'sp-r2');
  assert.equal(novEv.amount + 0, 0);
  assert.equal(decEv.amount, 56);

  // Broker close-date bridge for Dec: chained = +56, closeDate = +108, rolledIn = -52
  const brDec = LEDGER.chainBridge(L2, '2026-12-01', '2026-12-31');
  assert.equal(brDec.chained, 56);
  assert.equal(brDec.closeDate, 108);
  assert.equal(brDec.rolledIn, -52);

  // Capital intervals include spread maxRisk
  const ivs = LEDGER.buildCapitalIntervals([], [], [], { today: '2026-12-22', spreads: [sp1] });
  assert.equal(ivs.length, 1);
  assert.equal(ivs[0].kind, 'spread');
  assert.equal(ivs[0].capital, 401); // width 500 - netCredit 99
});

test('CSV & SmartScan multi-leg pairing: detects vertical spreads (open & closed) without touching Wheel legs', () => {
  const rows = [
    // Open AAPL PCS (STO 230P + BTO 225P same day/expiry/qty)
    { ticker: 'AAPL', action: 'CSP', optType: 'P', entered: '2026-12-01', expiry: '2027-01-15', strike: 230, shares: 200, premium: 2.35, fees: 0.65 },
    { ticker: 'AAPL', action: 'BTO', optType: 'P', entered: '2026-12-01', expiry: '2027-01-15', strike: 225, shares: 200, premium: 1.15, fees: 0.65 },
    // Closed MSFT CDS (BTO 440C + STO 450C, closed with STC 440C + BTC 450C)
    { ticker: 'MSFT', action: 'BTO', optType: 'C', entered: '2026-11-10', expiry: '2026-12-18', strike: 440, shares: 100, premium: 14.50, fees: 0.65 },
    { ticker: 'MSFT', action: 'STOC', optType: 'C', entered: '2026-11-10', expiry: '2026-12-18', strike: 450, shares: 100, premium: 9.00, fees: 0.65 },
    { ticker: 'MSFT', action: 'STC', optType: 'C', entered: '2026-12-05', expiry: '2026-12-18', strike: 440, shares: 100, premium: 18.00, fees: 0.65 },
    { ticker: 'MSFT', action: 'BTC', optType: 'C', entered: '2026-12-05', expiry: '2026-12-18', strike: 450, shares: 100, premium: 11.00, fees: 0.65 },
    // Standalone Wheel CSP (must stay in remaining)
    { ticker: 'KO', action: 'CSP', optType: 'P', entered: '2026-12-02', expiry: '2027-01-15', strike: 67, shares: 100, premium: 0.90, fees: 0.65 }
  ];
  const res = SP.pairSpreadRows(rows);
  assert.equal(res.spreads.length, 2);
  assert.equal(res.remaining.length, 1);
  assert.equal(res.remaining[0].ticker, 'KO');

  const aapl = res.spreads.find(x => x.ticker === 'AAPL');
  assert.equal(aapl.subtype, 'PCS');
  assert.equal(aapl.status, 'open');
  assert.equal(aapl.qty, 2);
  assert.equal(aapl.openFees, 1.3);

  const msft = res.spreads.find(x => x.ticker === 'MSFT');
  assert.equal(msft.subtype, 'CDS');
  assert.equal(msft.status, 'closed');
  assert.equal(msft.closeDate, '2026-12-05');
  assert.equal(msft.closeFees, 1.3);
  assert.ok(SP.spreadFingerprint(aapl).startsWith('AAPL|PCS|'));
});

test('Entitlements: Free = 1 active spread + close-only when over cap; Pro/Trial = unlimited + live option prices', () => {
  const free = TIER.getEffectiveTier(null);
  const pro = TIER.getEffectiveTier({ plan: 'pro' });
  const trial = TIER.getEffectiveTier({ trialEndsAt: new Date(Date.now() + 5 * TIER.DAY).toISOString() });

  assert.equal(PLANS.free.maxOpenSpreads, 1);
  assert.equal(TIER.canOpenSpread(free, 0, PLANS), true);
  assert.equal(TIER.canOpenSpread(free, 1, PLANS), false);
  assert.equal(TIER.canRollSpread(free, 1, PLANS), true);
  assert.equal(TIER.canRollSpread(free, 2, PLANS), false); // close-only when over cap
  assert.equal(TIER.liveOptionPrices(free), false);

  assert.equal(TIER.canOpenSpread(pro, 10, PLANS), true);
  assert.equal(TIER.canRollSpread(pro, 10, PLANS), true);
  assert.equal(TIER.liveOptionPrices(pro), true);
  assert.equal(TIER.canOpenSpread(trial, 5, PLANS), true);
  assert.equal(TIER.liveOptionPrices(trial), true);
});

test('Wiring: 4-item nav (Home, Wheels, LEAPs, Spreads), SW precaches spreads-math.js, /demo seeds 2 spreads', () => {
  assert.match(HTML, /data-view="spreads"/);
  assert.match(HTML, /<script src="spreads-math\.js"/);
  assert.match(SW, /'\.\/spreads-math\.js'/);
  assert.match(SW, /const CACHE='optrack-v518'/);
  assert.match(DEMO, /ds-aapl-pcs/);
  assert.match(DEMO, /ds-amd-pcs/);
});
