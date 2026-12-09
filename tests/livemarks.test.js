const{appSrc}=require('./appsrc');
// livemarks.test.js — live prices stay in memory; manual marks persist; expired LEAPs read as Expired.
const { extractFn, leapCampSrc } = require('./extract');
const fs = require('fs'), path = require('path');
const SRC = appSrc();
let pass = 0, fail = 0;
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? '  ✓ ' : '  ✗ ') + n); };

// 1. A fresh quote updates the leg and is saved, including the date
const fom = extractFn('fetchOptionMarks');
check('fetchOptionMarks saves a changed quote', /_saveOpt\(l\)/.test(fom));
const saves = [];
const run = new Function('db', 'fetch', 'quotes', 'OPTS', '_saveOpt', 'AbortSignal',
  `let _optMarkStatus='',view='x';const render=()=>{};` + ['adjMark','clampedDeltaMove','markQuoteSpot','isRegularSession','steadyMark','markNote','_markStamp','markDay','isSameMarkDay'].map(extractFn).join('\n') + '\nasync ' + extractFn('fetchOptchain') + `\nasync ` + fom + `\nreturn fetchOptionMarks(true);`);
const leg = { id: 'a', status: 'open', underlying: 'SPCX', expiry: '2027-12-17', strike: 150, type: 'C', side: 'long', markSrc: 'cboe', mark: 1, markAt: '2026-10-29T15:00:00.000Z' };
run({ opts: [leg] }, async () => ({ ok: true, json: async () => ({ asOf: '2026-11-09T19:28:27Z', spot: 140, contracts: { K: { bid: 30.3, ask: 31.1, delta: 0.6, gamma: 0.005, src: 'cboe' } } }) }), {},
  { occ: () => 'K' }, l => saves.push(l), { timeout: () => null }).then(() => {
  check('refresh updates mark in memory', leg.mark === 30.7);
  check('refresh saves the new mark and date', saves.length === 1 && saves[0].mark === 30.7 && String(saves[0].markAt).slice(0,10) === '2026-11-09');

  // 2. _persistableLeg keeps a live quote and its date, drops display notes
  const P = new Function(extractFn('_persistableLeg') + '\nreturn _persistableLeg;')();
  const live = P({ id: 'a', mark: 30.7, markSrc: 'cboe', markAt: '2026-11-09T19:28:27Z', delta: 0.6, theta: -1, iv: 0.5, strike: 150, markWhy: 'mid', markNote: 'x' });
  check('live mark is persisted and the note is not', live.mark === 30.7 && live.markSrc === 'cboe' && live.markAt === '2026-11-09T19:28:27Z' && live.delta === 0.6 && live.strike === 150 && live.markWhy === undefined);
  const man = P({ id: 'b', mark: 3, markSrc: 'manual' });
  check('manual mark still persisted', man.mark === 3 && man.markSrc === 'manual');
  check('_saveOpt writes through _persistableLeg', /_persistableLeg\(leg\)/.test(extractFn('_saveOpt')));
  check('quote polls do not save wheels', !/lastPrice=quotes\[[^\]]+\]\.price;_saveWheel/.test(SRC) && !/lastPrice = quotes\[w\.ticker\]\.price;\s*_saveWheel/.test(SRC));

  // 3. Expired LEAP
  const OPTS = new Function(extractFn('optionsLib') + '\nreturn optionsLib();')();
  const leapStats = new Function('OPTS', extractFn('leapStats') + '\nreturn leapStats;')(OPTS);
  const S = leapStats({ status: 'open', qty: 5, strike: 150, expiry: '2026-09-30', entryDate: '2025-01-01', entryPrice: 20, mark: 4, side: 'long', type: 'C' }, 160, '2026-10-29');
  check('expired LEAP flagged expired', S.expired === true);
  check('expired LEAP value is unknown (—)', S.value === null && S.pl === null);
  const card = extractFn('renderLeapCard');
  check('header shows Expired instead of negative days', /Expired/.test(card) && /lc-dte/.test(card));
  const h = OPTS.health([{ id: 'x', underlying: 'SPCX', type: 'C', side: 'long', strike: 150, expiry: '2026-09-30', qty: 5, entryPrice: 20, status: 'open' }], [], '2026-10-29');
  check('Needs you: "SPCX LEAP expired — close it"', h.some(i => i.text === 'SPCX LEAP expired — close it'));

  // 4. A typed mark from a previous day does not block today's quote; a same-day typed mark does, until Refresh.
  const mkRun = (force) => new Function('db', 'fetch', 'quotes', 'OPTS', '_saveOpt', 'AbortSignal', 'canUse',
    `let _optMarkStatus='',view='x',_optMarksAt=0;const render=()=>{};` +
    ['adjMark','clampedDeltaMove','markQuoteSpot','isRegularSession','steadyMark','markNote','_markStamp','markDay','isSameMarkDay'].map(extractFn).join('\n') +
    '\nasync ' + extractFn('fetchOptchain') + `\nasync ` + fom + `\nreturn fetchOptionMarks(${force ? 'true' : 'false'});`);
  const todayQuote = async () => ({ ok: true, json: async () => ({ asOf: '2026-11-23T15:28:15Z', spot: 140, contracts: { K: { bid: 30.3, ask: 31.1, delta: 0.6, gamma: 0.005, src: 'cboe' } } }) });
  const occ = { occ: () => 'K' };
  const stale = { id: 'b', status: 'open', underlying: 'SPCX', expiry: '2027-12-17', strike: 150, type: 'C', side: 'long', markSrc: 'manual', mark: 9, markAt: '2026-11-20T21:00:00.000Z' };
  return mkRun(false)({ opts: [stale] }, todayQuote, {}, occ, () => {}, { timeout: () => null }, () => true).then(() => {
    check('previous-day typed mark is replaced by today\'s quote', stale.mark === 30.7 && stale.markSrc === 'cboe');
    const today = { id: 'c', status: 'open', underlying: 'SPCX', expiry: '2027-12-17', strike: 150, type: 'C', side: 'long', markSrc: 'manual', mark: 9, markAt: new Date().toISOString() };
    return mkRun(false)({ opts: [today] }, todayQuote, {}, occ, () => {}, { timeout: () => null }, () => true).then(() => {
      check('same-day typed mark stays until Refresh', today.mark === 9 && today.markSrc === 'manual');
      const forced = { id: 'd', status: 'open', underlying: 'SPCX', expiry: '2027-12-17', strike: 150, type: 'C', side: 'long', markSrc: 'manual', mark: 9, markAt: new Date().toISOString() };
      return mkRun(true)({ opts: [forced] }, todayQuote, {}, occ, () => {}, { timeout: () => null }, () => true).then(() => {
        check('Refresh overwrites a same-day typed mark', forced.mark === 30.7 && forced.markSrc === 'cboe');
        console.log(`\n${pass} passed, ${fail} failed`);
        if (fail) process.exit(1);
      });
    });
  });
});
