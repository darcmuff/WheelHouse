// v513: Monthly P&L table fills calendar gaps between the earliest and latest active month. Active = chained realised activity OR
// close-date activity that rolled forward out of the month. Rolled-forward month -> $0 + muted "rolled forward"; genuinely idle month -> "—".
// calcMonthlyForMeasure stays active-only, so Projected yearly, YTD / All-time sums, win rate and bridge footnotes cannot move.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { extractFn, extractConst, withLedger } = require('./extract');
const L = require('../app/ledger.js');

const SRC = withLedger(
  extractFn('optionsLib') + '\nconst OPTS=optionsLib();\n' + extractConst('PNL_MEASURES') + extractConst('PNL_CHAIN_TIP') + extractConst('RET_LEGACY_BEFORE') +
  ['leapLot', 'leapLotsFrom', 'leapRunLots', 'walkLegPairs', 'realisedPremium', 'shareRealisations', 'optsMonthly', 'monthlyExtraSources', 'calcMonthlyRealised',
    'realisedDaily', 'optionsAllDaily', 'sharesLeapsDaily', 'mergePnlDaily', 'pnlDailyForMeasure', 'calcMonthlyForMeasure', 'fillMonthlyGaps', 'calcMonthlyTableRows',
    'homeFigures', 'calcProjectedYearly', 'returnBase', 'earliestTradeDate', 'fmtMoney', 'esc', 'colorN', 'ii', 'monthReturnCapital', 'monthReturnPct', 'capitalTipMoney',
    'returnSettings', 'renderMonthlyForMeasure', 'reportLastYm', 'reportMonthEnd', 'reportYmInPeriod', 'reportMonthName', 'averageAutoMonthReturn', 'reportFigures'].map(extractFn).join('\n') +
  '\nreturn {calcMonthlyForMeasure,calcMonthlyTableRows,fillMonthlyGaps,renderMonthlyForMeasure,calcMonthlyRealised,homeFigures,calcProjectedYearly,reportFigures,monthlyExtraSources,setDb(d){db=d;}};');
const mk = (trades, opts = []) => {
  const db = { wheels: [{ id: 'w', ticker: 'SPCX', status: 'open' }], trades, opts };
  const env = new Function('db0', 'localStorage', 'dateFmt', 'let db=db0;\n' + SRC.replace('return {calc', 'return {getDb(){return db;},calc'))(db, { getItem: () => null }, 'us');
  return { db, env };
};
const T = (id, action, entered, expiry, strike, shares, total, rollId) =>
  ({ id, wheelId: 'w', ticker: 'SPCX', action, entered, expiry, strike, shares, total, premium: shares ? total / shares : 0, ...(rollId ? { rollId } : {}) });
const TODAY = '2026-12-12';
const yms = rows => rows.map(r => r.ym);
const net = rows => Object.fromEntries(rows.map(r => [r.ym, r.profit]));

// Aug 300 (normal) · Sep ONLY a rolled leg (CSP 200, BTC 600 rolled to the Oct CSP) · Oct chained +50 · Nov idle · Dec +400
const ROLL = [T('x', 'CSP', '2026-08-03', '2026-08-14', 120, 100, 300),
  T('a', 'CSP', '2026-09-01', '2026-09-25', 133, 100, 200), T('b', 'BTC', '2026-09-24', '2026-09-25', 133, 100, 600, 'R1'),
  T('c', 'CSP', '2026-09-24', '2026-10-16', 130, 100, 500, 'R1'), T('d', 'BTC', '2026-10-14', '2026-10-16', 130, 100, 50),
  T('y', 'CSP', '2026-12-01', '2026-12-10', 120, 100, 400)];

test('middle month whose closes all rolled forward stays in the table as $0 + "rolled forward"; idle month is "—" without the cue', () => {
  const { env } = mk(ROLL);
  const act = env.calcMonthlyForMeasure('wheel', ROLL, [], TODAY, env.getDb().wheels);
  assert.deepStrictEqual(yms(act), ['2026-12', '2026-10', '2026-08'], 'calcMonthlyForMeasure is unchanged: active months only (Sep and Nov absent)');
  const rows = env.calcMonthlyTableRows('wheel', ROLL, [], TODAY, env.getDb().wheels);
  assert.deepStrictEqual(yms(rows), ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08']);
  const by = Object.fromEntries(rows.map(r => [r.ym, r]));
  assert.ok(by['2026-09'].rolled && !by['2026-09'].idle && by['2026-09'].profit === 0);
  assert.ok(by['2026-11'].idle && !by['2026-11'].rolled);
  assert.ok(!by['2026-10'].rolled && !by['2026-10'].idle && by['2026-10'].profit === 50);
  const html = env.renderMonthlyForMeasure('wheel');
  const row = ym => { const m = new RegExp('<tr class="[^"]*"><td class="mpl-month">' + ym + '[\\s\\S]*?</tr>').exec(html); assert.ok(m, ym + ' row'); return m[0]; };
  const sep = row('Sep 2026'), nov = row('Nov 2026'), oct = row('Oct 2026');
  assert.ok(/class="mpl-roll">rolled forward</.test(sep) && /mpl-net m"[^>]*>\$0</.test(sep) && !/NaN/.test(sep));
  assert.ok(/<tr class="mpl-rolled">/.test(sep));
  assert.ok(/<tr class="mpl-idle">/.test(nov) && !/rolled forward/.test(nov) && /mpl-net m"[^>]*>—</.test(nov));
  assert.ok(!/rolled forward/.test(oct) && /\+\$50\.00/.test(oct));
  assert.strictEqual((html.match(/rolled forward<\/span>/g) || []).length, 1);
  // every measure that carries option rolls shows it; the shares measure never does
  for (const m of ['optionsall', 'options', 'all']) assert.ok(/Sep 2026<span class="mpl-roll">rolled forward/.test(env.renderMonthlyForMeasure(m)), m);
});

test('span edges: earliest month rolled forward anchors the start; latest rolled month is included; nothing padded before or after', () => {
  // earliest = Sep (only a rolled leg), then Oct. Today is far later (Dec) — no Nov/Dec padding.
  const tr = ROLL.filter(t => !['x', 'y'].includes(t.id));
  const { env } = mk(tr);
  assert.deepStrictEqual(yms(env.calcMonthlyTableRows('wheel', tr, [], TODAY, env.getDb().wheels)), ['2026-10', '2026-09']);
  // latest month's closes all rolled into a still-open leg: the open replacement has no income yet
  const open = [T('a', 'CSP', '2026-10-01', '2026-10-30', 133, 100, 200), T('b', 'BTC', '2026-10-28', '2026-10-30', 133, 100, 600, 'R1'),
    T('c', 'CSP', '2026-10-28', '2099-12-18', 130, 100, 500, 'R1')];
  const o = mk(open);
  assert.deepStrictEqual(o.env.calcMonthlyForMeasure('wheel', open, [], TODAY, o.env.getDb().wheels), []);
  const rows = o.env.calcMonthlyTableRows('wheel', open, [], TODAY, o.env.getDb().wheels);
  assert.deepStrictEqual(yms(rows), ['2026-10']);
  assert.ok(rows[0].rolled);
  assert.ok(/Oct 2026<span class="mpl-roll">rolled forward/.test(o.env.renderMonthlyForMeasure('wheel')));
  // fillMonthlyGaps: pure edge cases
  const f = new Function(extractFn('fillMonthlyGaps') + 'return fillMonthlyGaps;')();
  assert.deepStrictEqual(f([], []), []);
  assert.deepStrictEqual(f(null, null), []);
  assert.deepStrictEqual(f([{ ym: '2026-05', collected: 5, loss: 0 }], []).map(r => r.ym), ['2026-05']);
  assert.deepStrictEqual(f([{ ym: '2025-11', collected: 1, loss: 0 }, { ym: '2026-02', collected: 1, loss: 0 }], []).map(r => r.ym), ['2026-02', '2026-01', '2025-12', '2025-11']); // across a year end
  assert.deepStrictEqual(f([{ ym: '2026-03', collected: 1, loss: 0 }], [{ ym: '2026-01', collected: 9, loss: 0 }, { ym: '2026-03', collected: 1, loss: 0 }]).map(r => r.ym), ['2026-03', '2026-02', '2026-01']);
});

test('empty account stays empty (renders the empty string, no rows)', () => {
  const { env } = mk([]);
  assert.deepStrictEqual(env.calcMonthlyTableRows('wheel', [], [], TODAY, env.getDb().wheels), []);
  for (const m of ['all', 'optionsall', 'options', 'wheel', 'pmcc', 'shares']) assert.strictEqual(env.renderMonthlyForMeasure(m), '', m);
});

test('shares measure: no rolled-forward cue ever, inactive middle months show "—"', () => {
  const tr = [T('i1', 'IN', '2026-01-05', null, 0, 100, 1000), T('o1', 'OUT', '2026-02-05', null, 0, 100, 1100),
    T('i2', 'IN', '2026-04-05', null, 0, 100, 1000), T('o2', 'OUT', '2026-05-05', null, 0, 100, 1050)];
  const { env } = mk(tr);
  const rows = env.calcMonthlyTableRows('shares', tr, [], TODAY, env.getDb().wheels);
  assert.deepStrictEqual(yms(rows), ['2026-05', '2026-04', '2026-03', '2026-02']);
  assert.ok(rows.every(r => !r.rolled) && rows.find(r => r.ym === '2026-03').idle);
  const html = env.renderMonthlyForMeasure('shares');
  assert.ok(!/rolled forward/.test(html) && /<tr class="mpl-idle">/.test(html));
});

test('PMCC short roll month that fully rolled forward is kept in the pmcc/options/all tables', () => {
  const LEAP = { id: 'L', side: 'long', type: 'C', underlying: 'X', status: 'open', entryPrice: 10, qty: 1, fees: 0, entryDate: '2026-01-05', expiry: '2027-06-18', lots: [{ id: 'b1', type: 'buy', date: '2026-01-05', qty: 1, price: 10, fee: 0 }] };
  const P = { id: 'p1', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 2, closePrice: 5, qty: 1, fees: 0.65, closeFees: 0.65, entryDate: '2026-10-03', closeDate: '2026-10-24', expiry: '2026-10-28' };
  const C1 = { id: 'p2', side: 'short', type: 'C', underlying: 'X', parentLeapId: 'L', status: 'closed', entryPrice: 4, closePrice: 0.5, qty: 1, fees: 0.65, closeFees: 0.65, entryDate: '2026-10-24', closeDate: '2026-12-05', expiry: '2026-12-12', rolledFrom: 'p1' };
  const { env } = mk([], [LEAP, P, C1]);
  const rows = env.calcMonthlyTableRows('pmcc', [], [LEAP, P, C1], TODAY, []);
  assert.deepStrictEqual(yms(rows), ['2026-12', '2026-11', '2026-10']);
  assert.ok(rows[2].rolled && rows[1].idle && !rows[0].rolled && rows[0].profit === 47.4);
});

test('Report needs no change: its rows already carry the rolled month and reportFigures already fills the gaps (span parity with the table)', () => {
  const { env } = mk(ROLL);
  const rows = env.calcMonthlyRealised(ROLL, [], TODAY);
  assert.ok(rows.some(r => r.ym === '2026-09' && r.profit === 0), 'chained rows keep the rolled Sep as a zero row');
  const F = env.reportFigures(rows, TODAY, 0, null, [], null);
  assert.strictEqual(F.firstYm, '2026-08'); assert.strictEqual(F.lastYm, '2026-12'); assert.strictEqual(F.months, 5);
  const table = env.calcMonthlyTableRows('wheel', ROLL, [], TODAY, env.getDb().wheels);
  assert.strictEqual(table.length, F.months);
  assert.strictEqual(table[table.length - 1].ym, F.firstYm); assert.strictEqual(table[0].ym, F.lastYm);
  // an earliest month that fully rolled forward still anchors Report's span as well
  const early = ROLL.filter(t => t.id !== 'x');
  const F2 = env.reportFigures(env.calcMonthlyRealised(early, [], TODAY), TODAY, 0, null, [], null);
  assert.strictEqual(F2.firstYm, '2026-09');
  // app.js: the Report path does not use the table helper
  assert.ok(!extractFn('renderReport').includes('calcMonthlyTableRows') && !extractFn('reportFigures').includes('fillMonthlyGaps'));
});

test('summary stats invariance: the table helper adds zero-value rows only — Σ, YTD, All-time, Projected yearly, win rate, bridge are untouched', () => {
  const { env } = mk(ROLL);
  const W = env.getDb().wheels;
  const act = env.calcMonthlyForMeasure('wheel', ROLL, [], TODAY, W), filled = env.calcMonthlyTableRows('wheel', ROLL, [], TODAY, W);
  const sum = rs => Math.round(rs.reduce((a, r) => a + r.net, 0) * 100) / 100;
  assert.strictEqual(sum(filled), sum(act));
  assert.strictEqual(sum(filled.filter(r => r.ym.startsWith('2026'))), sum(act.filter(r => r.ym.startsWith('2026'))));
  filled.filter(r => r.rolled || r.idle).forEach(r => assert.ok(r.collected === 0 && r.loss === 0 && r.net === 0 && r.profit === 0));
  // calcMonthlyForMeasure output is byte-identical to the v512 behaviour (active rows only, newest first)
  assert.deepStrictEqual(act, env.calcMonthlyForMeasure('wheel', ROLL, [], TODAY, W));
  assert.ok(act.every(r => r.collected || r.loss));
  // every other caller of calcMonthlyForMeasure in app.js is the table's own total helper; nothing divides by rows.length
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const uses = [...app.matchAll(/calcMonthlyForMeasure\(/g)].length;
  assert.strictEqual(uses, 4, 'definition + calcMonthlyTableRows (x2) + the render _sumNet footnote total');
  assert.ok(!extractFn('calcProjectedYearly').includes('calcMonthlyForMeasure') && !extractFn('calcProjectedYearly').includes('calcMonthlyTableRows'));
  assert.ok(extractFn('renderMonthlyForMeasure').includes('const _sumNet=m=>Math.round(calcMonthlyForMeasure('), '_sumNet still reads the active-only rows');
  // Projected yearly and Overview figures are computed from the daily series / chained rows, not the table rows
  const py = env.calcProjectedYearly(ROLL, [], TODAY);
  assert.strictEqual(Math.round(py.total * 100) / 100, 750, 'YTD chained total (Aug 300 + Oct 50 + Dec 400)');
  const hf = env.homeFigures(env.calcMonthlyRealised(ROLL, [], TODAY), TODAY);
  assert.strictEqual(hf.month.total, 400); assert.strictEqual(hf.year.total, 750);
  // bridge + Win rate code paths are untouched by this change
  assert.ok(!/fillMonthlyGaps|calcMonthlyTableRows/.test(extractFn('calcWinLoss') + extractFn('brokerBridgeText') + extractFn('reportBridgeLines') + extractFn('homeFigures')));
});

test('CSS: rolled-forward cue is small, muted, single-line, and the idle month is muted; no horizontal overflow hooks', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.css'), 'utf8');
  const m = /\.mpl-table \.mpl-roll\{([^}]*)\}/.exec(css);
  assert.ok(m && /font-size:0\.6875rem/.test(m[1]) && /color:var\(--text3\)/.test(m[1]) && /white-space:nowrap/.test(m[1]));
  assert.ok(/\.mpl-table tr\.mpl-idle td\.mpl-month\{color:var\(--text3\)/.test(css));
});
