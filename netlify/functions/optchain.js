// optchain — delayed option marks + greeks for specific contracts.
// Source order: 1) Cboe public delayed quotes (no key)  2) Nasdaq public option-chain (no key)
//  3) Finnhub option chain (app's FINNHUB_KEY; skipped silently on any failure/unauthorised)
//  4) nothing → the app falls back to manual marks + local Black-Scholes.
// GET /.netlify/functions/optchain?symbol=TSLA&contracts=TSLA251114C00450000,TSLA251121C00400000
const INDEX = new Set(['SPX', 'SPXW', 'NDX', 'RUT', 'VIX', 'XSP', 'DJX', 'OEX', 'XEO']);
// OCC root + expiry/right/strike. Matching is exact on that tail. A shorter root that merely
// shares a prefix (F vs FCX) is a different contract and must not be used.
const PARTS = /^([A-Z.]+)(\d{6}[CP]\d{8})$/;
const parts = sym => { const m = PARTS.exec(sym); return m ? { root: m[1], tail: m[2] } : null; };
const rootsMatch = (a, b) => a === b || ([a, b].sort().join() === 'SPX,SPXW'); // Cboe lists SPX weeklies under SPXW
function matchWanted(sym, want) {
  sym = String(sym || '').replace(/\s+/g, '');
  if (want.has(sym)) return sym;
  const got = parts(sym); if (!got) return undefined;
  for (const w of want) {
    const need = parts(w);
    if (need && need.tail === got.tail && rootsMatch(need.root, got.root)) return w;
  }
  return undefined;
}
// Exact root wins over an alias. An alias never replaces a quote already stored for that contract.
function take(list, want, symOf, rowOf) {
  const contracts = {}, exact = new Set();
  for (const o of list) {
    const sym = String(symOf(o) || '').replace(/\s+/g, '');
    const hit = matchWanted(sym, want);
    if (!hit || exact.has(hit)) continue;
    if (sym === hit) exact.add(hit);
    else if (contracts[hit]) continue;
    contracts[hit] = rowOf(o);
  }
  return contracts;
}

// Cboe's timestamp is UTC (checked 21 Oct 2026 against wall clock)
function pick(raw, wanted) {
  const d = raw && raw.data ? raw.data : {};
  const want = new Set(wanted);
  const contracts = take(d.options || [], want, o => o.option, o => (
    { src: 'cboe', bid: o.bid, ask: o.ask, last: o.last_trade_price, prevClose: o.prev_day_close > 0 ? o.prev_day_close : null, iv: o.iv, delta: o.delta, gamma: o.gamma, theta: o.theta, vega: o.vega, oi: o.open_interest, volume: o.volume }));
  return { asOf: raw && raw.timestamp ? raw.timestamp.replace(' ', 'T') + 'Z' : null, spot: d.current_price ?? d.close ?? null, contracts };
}
// Finnhub /stock/option-chain shape: {lastTradePrice?, data:[{expirationDate, options:{CALL:[...], PUT:[...]}}]}
function pickFinnhub(raw, wanted) {
  const want = new Set(wanted), list = [];
  for (const exp of (raw && raw.data) || []) {
    for (const side of ['CALL', 'PUT']) for (const o of ((exp.options || {})[side]) || []) list.push(o);
  }
  const contracts = take(list, want, o => o.contractName, o => {
    let iv = o.impliedVolatility; if (iv > 0) iv = iv / 100; // Finnhub IV is percent (2.5 → 0.025)
    return { src: 'finnhub', bid: o.bid, ask: o.ask, last: o.lastPrice, prevClose: o.previousClose > 0 ? o.previousClose : null, iv, delta: o.delta, gamma: o.gamma, theta: o.theta, vega: o.vega, oi: o.openInterest, volume: o.volume };
  });
  return { spot: raw && raw.lastTradePrice || null, contracts };
}
// Nasdaq /api/quote/{sym}/option-chain: one row holds the call and put at a strike. The OCC lives in drillDownURL
// as ".../tsla--261120c00400000" (always the call form); the put is the same expiry/strike with P.
function num(v) { if (v == null) return null; const s = String(v).replace(/[$,]/g, '').trim(); if (!s || s === '--') return null; const n = +s; return Number.isFinite(n) ? n : null; }
function pickNasdaq(raw, wanted) {
  const d = raw && raw.data ? raw.data : {};
  const list = [];
  for (const r of (d.table && d.table.rows) || []) {
    const m = /([A-Z0-9]+)--(\d{6})[cC](\d{8})/i.exec(String(r.drillDownURL || '').replace(/\s+/g, ''));
    if (!m) continue;
    const root = m[1].toUpperCase();
    const call = root + m[2] + 'C' + m[3], put = root + m[2] + 'P' + m[3];
    const add=(option,side)=>{const o={option,bid:num(r[side+'_Bid']),ask:num(r[side+'_Ask']),last:num(r[side+'_Last']),volume:num(r[side+'_Volume']),oi:num(r[side+'_Openinterest'])};if(o.bid==null&&o.ask==null&&o.last==null)return;list.push(o);};
    add(call,'c');add(put,'p');
  }
  const contracts = take(list, new Set(wanted), o => o.option, o => (
    { src: 'nasdaq', bid: o.bid, ask: o.ask, last: o.last, prevClose: null, iv: null, delta: null, gamma: null, theta: null, vega: null, oi: o.oi, volume: o.volume }));
  const spotM = /\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)/.exec(String(d.lastTrade || ''));
  return { spot: spotM ? +spotM[1].replace(/,/g, '') : null, contracts };
}
function nasdaqUrl(sym) {
  const iso = d => d.toISOString().slice(0, 10);
  const from = new Date(); from.setUTCDate(from.getUTCDate() - 5);
  const to = new Date(); to.setUTCFullYear(to.getUTCFullYear() + 3);
  const asset = INDEX.has(sym) ? 'index' : 'stocks';
  return `https://api.nasdaq.com/api/quote/${encodeURIComponent(sym)}/option-chain?assetclass=${asset}&fromdate=${iso(from)}&todate=${iso(to)}`;
}
// Cboe moved the file to cdn-api.cboe.com and Cloudflare 403s requests that have no www.cboe.com Referer
// (the old UA-only fetch followed the 307 and got an empty challenge page).
const CBOE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 OpTrack',
  'Accept': 'application/json,text/plain,*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': 'https://www.cboe.com/'
};
const NASDAQ_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json,text/plain,*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': 'https://www.nasdaq.com/',
  'Origin': 'https://www.nasdaq.com'
};

// v508: US regular trading hours, 9:30 <= t < 16:00 America/New_York, Mon-Fri (DST handled by Intl; exchange holidays are not modelled).
function isUsRegularHours(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now || new Date()).map(x => [x.type, x.value]));
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const m = (+p.hour % 24) * 60 + (+p.minute);
  return m >= 570 && m < 960;
}
const STALE_CBOE_MS = 15 * 60 * 1000;

async function getMarks(sym, wanted, { fetchImpl = fetch, finnhubKey, now } = {}) {
  const nowD = now instanceof Date ? now : (now != null ? new Date(now) : new Date());
  const out = { asOf: null, spot: null, delayed: true, sources: [], contracts: {} };
  const tryJson = async (url, opts) => { try { const r = await fetchImpl(url, opts); if (!r.ok) return null; return await r.json(); } catch (e) { return null; } };
  const cboeUrl = `https://cdn-api.cboe.com/api/global/delayed_quotes/options/${encodeURIComponent(INDEX.has(sym) ? '_' + sym : sym)}.json`;
  const cboeOpts = () => ({ headers: CBOE_HEADERS, signal: AbortSignal.timeout(8000), redirect: 'follow' });
  let cboe = await tryJson(cboeUrl, cboeOpts());
  if (!cboe) cboe = await tryJson(cboeUrl, cboeOpts()); // one retry on timeout / network / non-OK
  if (cboe) { const p = pick(cboe, wanted); Object.assign(out.contracts, p.contracts); out.asOf = p.asOf; out.spot = p.spot; if (Object.keys(p.contracts).length) out.sources.push('cboe'); }
  // A Cboe row with no bid and no ask (pre-open snapshot) counts as not found, so a live fallback quote can replace it.
  const quoted = c => c && (c.bid > 0 || c.ask > 0);
  const keep = (p) => { for (const k in p.contracts) if (!out.contracts[k] || quoted(p.contracts[k])) out.contracts[k] = p.contracts[k]; };
  let missing = wanted.filter(w => !quoted(out.contracts[w]));
  // v508: during US regular hours a Cboe snapshot more than 15 minutes old is stale (SPCX 9 Dec 2026: a 12:33 UTC pre-open snapshot
  // still served at 16:06 UTC, bid/ask 0.28/0.29 against a live 0.10/0.12). Ask Nasdaq for every wanted contract and let a
  // two-sided Nasdaq quote replace the Cboe row. If Nasdaq fails or has no quote, the Cboe row stays exactly as before.
  const cboeAge = out.asOf ? nowD - Date.parse(out.asOf) : null;
  const stale = cboeAge != null && cboeAge > STALE_CBOE_MS && isUsRegularHours(nowD);
  const askNasdaq = stale ? wanted.slice() : missing;
  if (askNasdaq.length) {
    const nd = await tryJson(nasdaqUrl(sym), { headers: NASDAQ_HEADERS, signal: AbortSignal.timeout(8000) });
    if (nd) {
      const p = pickNasdaq(nd, askNasdaq);
      // Per-contract flag: a Nasdaq quote is current, so it must NOT be adjusted from Cboe's (older) spot. It carries Nasdaq's own
      // underlying price as `spot` (null when Nasdaq gave none); the client uses that as the quote spot and skips the
      // stale-spot adjustment when it is null. Only rows that really replace/fill a contract are flagged.
      for (const k in p.contracts) {
        if (!out.contracts[k] || quoted(p.contracts[k])) { p.contracts[k].fresh = true; p.contracts[k].spot = p.spot > 0 ? p.spot : null; }
      }
      keep(p);
      if (out.spot == null) out.spot = p.spot;
      if (Object.keys(p.contracts).length) out.sources.push('nasdaq');
      // every wanted contract is Nasdaq-fresh: the response-level spot and time describe that quote too
      if (wanted.length && wanted.every(w => out.contracts[w] && out.contracts[w].fresh)) { if (p.spot > 0) out.spot = p.spot; out.asOf = nowD.toISOString(); }
    }
    missing = wanted.filter(w => !quoted(out.contracts[w]));
  }
  if (missing.length && finnhubKey) {
    const fh = await tryJson(`https://finnhub.io/api/v1/stock/option-chain?symbol=${encodeURIComponent(sym)}&token=${finnhubKey}`, { signal: AbortSignal.timeout(8000) });
    if (fh && !fh.error) { const p = pickFinnhub(fh, missing); keep(p); if (out.spot == null) out.spot = p.spot; if (Object.keys(p.contracts).length) out.sources.push('finnhub'); }
  }
  if (!out.asOf) out.asOf = nowD.toISOString();
  return out;
}

exports.isUsRegularHours = isUsRegularHours; exports.pick = pick; exports.pickFinnhub = pickFinnhub; exports.pickNasdaq = pickNasdaq; exports.getMarks = getMarks;
const _handler = async (event) => {
  const q = event.queryStringParameters || {};
  const sym = String(q.symbol || '').toUpperCase().replace(/[^A-Z.]/g, '');
  const wanted = String(q.contracts || '').toUpperCase().split(',').map(s => s.trim()).filter(s => /^[A-Z.]+\d{6}[CP]\d{8}$/.test(s)).slice(0, 60);
  if (!sym || !wanted.length) return { statusCode: 400, body: JSON.stringify({ error: 'symbol and contracts required' }) };
  const out = await getMarks(sym, wanted, { finnhubKey: process.env.FINNHUB_KEY });
  // 200 even when empty: the app shows "no quote" for that contract. A manual mark is left alone.
  return { statusCode: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': 'no-store' }, body: JSON.stringify(out) };
};

exports.handler = require('../lib/origin').guard(_handler);
