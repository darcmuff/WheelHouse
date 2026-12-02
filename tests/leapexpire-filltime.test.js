// LEAP cards: optional fill time on buy / sell lots, and an Expired action that books the cost as an expiry.
const test = require('node:test');
const assert = require('node:assert');
const { appSrc } = require('./appsrc');
const { extractFn } = require('./extract');
const Ledger = require('../app/ledger.js');
const DeltaOpen = require('../app/delta.js').DeltaOpen || require('../app/delta.js');

const SRC = appSrc();
const OPTS = new Function(extractFn('optionsLib') + '\nreturn optionsLib();')();
const names = ['leapLot', 'leapKeepFilledAt', 'leapLotsFrom', 'leapRunLots', 'leapSyncFromLots', 'leapApplyBuy', 'leapApplySell', 'leapExpireLeg', 'leapCampaign'];
const F = new Function('OPTS', names.map(extractFn).join('\n') + '\nreturn {' + names.join(',') + '};')(OPTS);

const r2 = n => Math.round(n * 100) / 100;
const leap = (o = {}) => Object.assign({
  id: 'L1', groupId: 'L1', underlying: 'TSLA', type: 'C', side: 'long',
  strike: 415, expiry: '2026-03-27', qty: 1, entryPrice: 26.6, entryDate: '2026-02-13',
  fees: 0.54, status: 'open', mark: null, closePrice: null, closeDate: null, closeFees: 0
}, o);
const opened = (o = {}) => { const l = leap(o); return F.leapSyncFromLots(l, [{ type: 'buy', date: l.entryDate, qty: l.qty, price: l.entryPrice, fee: l.fees }]); };
const eventsOf = (leg, today) => Ledger.buildLedger([], [], [leg], { today: today || '2026-12-02' }).events;

test('Expired books -cost (fees included) on the expiry date as an expiry, status expired, closePrice 0', () => {
  const l = opened();
  const r = F.leapExpireLeg(l, '2026-03-27', '2026-12-02');
  assert.ok(!r.err, r.err);
  assert.strictEqual(r.leg.status, 'expired');
  assert.strictEqual(r.leg.closePrice, 0);
  assert.strictEqual(r.leg.closeDate, '2026-03-27');
  assert.strictEqual(r.leg.closeFees, 0);
  const cost = r2(1 * 26.6 * 100 + 0.54);
  assert.strictEqual(r.loss, cost);
  const ev = eventsOf(r.leg).filter(e => e.legId === 'L1');
  assert.strictEqual(ev.length, 1);
  assert.strictEqual(ev[0].date, '2026-03-27');
  assert.strictEqual(r2(ev[0].amount), -cost);
  assert.strictEqual(ev[0].bucket, 'asset');
  // the realised figure on the card agrees
  assert.strictEqual(F.leapCampaign(r.leg, []).realised, -cost);
});

test('Expired defaults to the card expiry, accepts an edited date, and rejects future or pre-buy dates', () => {
  const l = opened();
  assert.strictEqual(F.leapExpireLeg(l, '', '2026-12-02').leg.closeDate, '2026-03-27');
  assert.strictEqual(F.leapExpireLeg(l, '2026-03-28', '2026-12-02').leg.closeDate, '2026-03-28');
  assert.match(F.leapExpireLeg(l, '2027-01-01', '2026-12-02').err, /not happened yet/);
  assert.match(F.leapExpireLeg(l, '2026-02-01', '2026-12-02').err, /before the buy date/);
  assert.match(F.leapExpireLeg({ ...l, status: 'closed' }, '2026-03-27').err, /not open/);
});

test('Expired closes all still-open contracts of a campaign, and never shows NaN', () => {
  let l = opened({ qty: 3, entryPrice: 10, fees: 3 });
  l = F.leapApplyBuy(l, { qty: 1, price: 12, fee: 1, date: '2026-02-20' });
  const r = F.leapExpireLeg(l, '2026-03-27', '2026-12-02');
  assert.ok(!r.err, r.err);
  assert.strictEqual(r.qty, 4);
  assert.strictEqual(r.loss, r2(3 * 10 * 100 + 3 + 1 * 12 * 100 + 1));
  assert.ok(!JSON.stringify(r).includes('NaN'));
  assert.strictEqual(F.leapRunLots(F.leapLotsFrom(r.leg)).openQty, 0);
});

test('an expired leg is an expiry, not a sale: no sale-price row, only an EXP row in the trade log shape', () => {
  const r = F.leapExpireLeg(opened(), '2026-03-27', '2026-12-02');
  // the log builder turns status expired / closePrice 0 into an EXP row (premium 0), never an STC
  assert.match(SRC, /if\(l\.status==='expired'\|\|cp===0\)out\.push\(\{\.\.\.base,id:l\.id\+':x',action:'EXP'/);
  assert.strictEqual(r.leg.status, 'expired');
  assert.strictEqual(r.leg.closePrice, 0);
});

test('fill time round-trips: lots keep filledAt, leg-level filledAt follows the first buy, sells keep their own', () => {
  const b = DeltaOpen.filledAtFromDateAndTime('2026-07-23', '14:52').value;
  const s = DeltaOpen.filledAtFromDateAndTime('2026-10-21', '16:14').value;
  assert.strictEqual(b, '2026-07-23T14:52:00+01:00');
  let l = F.leapSyncFromLots(leap({ id: 'T', qty: 3, entryPrice: 60.35, entryDate: '2026-07-23', fees: 1.62 }),
    [{ type: 'buy', date: '2026-07-23', qty: 3, price: 60.35, fee: 1.62, filledAt: b }]);
  assert.strictEqual(l.filledAt, b);
  assert.strictEqual(l.lots[0].filledAt, b);
  const sold = F.leapApplySell(l, { qty: 3, price: 93.5, fee: 1.62, date: '2026-10-21', id: 'x', filledAt: s });
  assert.ok(!sold.err);
  const back = JSON.parse(JSON.stringify(sold.leg)); // what Firestore stores and returns
  const lots = F.leapLotsFrom(back);
  assert.strictEqual(lots.find(x => x.type === 'buy').filledAt, b);
  assert.strictEqual(lots.find(x => x.type === 'sell').filledAt, s);
  assert.strictEqual(DeltaOpen.fillTimeFromFilledAt(lots.find(x => x.type === 'sell').filledAt), '16:14');
  assert.strictEqual(back.filledAt, b);
});

test('old records without a time keep working (no filledAt key invented, maths unchanged)', () => {
  const old = leap({ id: 'OLD', qty: 3, entryPrice: 60.35, entryDate: '2026-07-23', fees: 1.62, status: 'closed', closePrice: 93.5, closeDate: '2026-10-21', closeFees: 1.62 });
  const lots = F.leapLotsFrom(old);
  assert.ok(lots.every(x => !('filledAt' in x)));
  const l2 = F.leapApplyBuy(F.leapSyncFromLots(leap(), [{ type: 'buy', date: '2026-02-13', qty: 1, price: 26.6, fee: 0.54 }]), { qty: 1, price: 20, fee: 0, date: '2026-03-01' });
  assert.ok(!('filledAt' in l2) && l2.lots.every(x => !('filledAt' in x)));
  assert.strictEqual(F.leapLot({ type: 'buy', qty: 1, price: 2 }).filledAt, undefined);
  const run = F.leapRunLots(lots);
  assert.strictEqual(run.trimRealised, r2((3 * 93.5 * 100 - 1.62) - (3 * 60.35 * 100 + 1.62)));
});

test('a saved fill time is dropped when its lot moves to another day, kept when the date is unchanged', () => {
  const t = '2026-07-23T14:52:00+01:00';
  assert.strictEqual(F.leapKeepFilledAt(t, '2026-07-23'), t);
  assert.strictEqual(F.leapKeepFilledAt(t, '2026-07-24'), null);
  assert.strictEqual(F.leapKeepFilledAt(null, '2026-07-24'), null);
});

test('bad or blank times: blank is no time, malformed is rejected with a grey hint', () => {
  assert.strictEqual(DeltaOpen.resolveFilledAt('2026-07-23', '', null).value, null);
  assert.strictEqual(DeltaOpen.resolveFilledAt('2026-07-23', '25:00', null).error, 'malformed');
  assert.match(DeltaOpen.fillTimeHintText('malformed'), /Use a time like 14:52/);
});

test('markup: time field next to the date on Add LEAP, Buy more, Sell some, plus Edit lots and the Close modal', () => {
  for (const [idp, date] of [['lf', 'lf-date'], ['lb', 'lb-date'], ['ls', 'ls-date']]) {
    const i = SRC.indexOf(`id="${idp}-fill-time"`);
    assert.ok(i > 0, idp);
    const chunk = SRC.slice(Math.max(0, i - 500), i + 700);
    assert.match(chunk, /placeholder="14:52"/);
    assert.match(chunk, new RegExp(`id="${date}"`));
    assert.match(chunk, new RegExp(`id="${idp}-fill-time-hint"[^>]*class="fill-time-hint"`));
    assert.doesNotMatch(SRC.match(new RegExp(`<input id="${idp}-fill-time"[^>]*>`))[0], /required/);
  }
  assert.match(extractFn('openLeapLotsEdit'), /class="ll-time"/);
  assert.match(extractFn('saveLeapLots'), /DeltaOpen\.resolveFilledAt\(date,tv,null\)/);
  assert.match(extractFn('saveLeapLots'), /filledAt:fa\.value\|\|undefined/);
  assert.match(extractFn('openOptClose'), /class="oc-time"/);
  assert.match(extractFn('saveLeap'), /readFilledAtField\('lf-date','lf-fill-time','lf-fill-time-hint',null\)/);
  assert.match(extractFn('saveLeapBuyMore'), /readFilledAtField\('lb-date','lb-fill-time','lb-fill-time-hint',null\)/);
  assert.match(extractFn('saveLeapSellSome'), /readFilledAtField\('ls-date','ls-fill-time','ls-fill-time-hint',null\)/);
});

test('Expired action: card button + phone menu item, modal, handlers on window, nudge offers it, grey errors', () => {
  const hdr = extractFn('leapHeaderRightHtml');
  assert.match(hdr, /openLeapExpire\('\$\{esc\(l\.id\)\}'\)\">Expired<\/button>/g);
  assert.strictEqual((hdr.match(/openLeapExpire\(/g) || []).length, 2); // desktop button + phone ⋯ menu
  for (const n of ['openLeapExpire', 'leapExpirePreview', 'saveLeapExpire']) assert.match(SRC, new RegExp(`window\\.${n}\\s*=`));
  assert.match(SRC, /id="mLeapExpire"/);
  assert.match(SRC, /id="lx-date" type="date"/);
  assert.match(SRC, /id="lx-err" style="display:none;[^"]*color:var\(--text2\);background:var\(--bg3\);border:1px solid var\(--border2\);border-radius:6px/);
  const ha = extractFn('healthAction');
  assert.match(ha, /label:'Mark expired',fn:`openLeapExpire\(/);
  assert.match(ha, /alt:\{label:'Close it'/);
  assert.match(extractFn('healthItemHtml'), /act\.alt/);
  // the nudge text itself is unchanged
  assert.match(SRC, /LEAP expired — close it/);
});

test('Expired modal shows the refusal reason as grey preview text, never red', () => {
  const f = extractFn('leapExpirePreview');
  assert.match(f, /if\(r\.err\)\{el\.textContent=r\.err;return;\}/);
  assert.doesNotMatch(f.split('el.innerHTML')[0], /var\(--red\)|color:red/);
});

test('the Expired modal is Urbanist, 6px corners, no red', () => {
  const i = SRC.indexOf('id="mLeapExpire"');
  const chunk = SRC.slice(i, SRC.indexOf('<!--', i));
  assert.match(chunk, /border-radius:6px;font-family:Urbanist/);
  assert.doesNotMatch(chunk, /var\(--red\)|#f00|color:red/);
});
