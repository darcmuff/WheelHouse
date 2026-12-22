// OpTrack vertical spreads maths & CSV/SmartScan pairing — pure JS, no DOM, no Firestore.
// Loaded by app/index.html (window.OT_SPREADS) and required by Node tests & ledger.js.
(function (root) {
  const DAY = 864e5;
  const MULT = 100;
  const SUBTYPES = ['PCS', 'CCS', 'CDS', 'PDS'];

  function r2(n) { return Math.round(n * 100) / 100; }
  function isNum(v) { return v !== null && v !== undefined && v !== '' && typeof Number(v) === 'number' && Number.isFinite(Number(v)); }
  function isoDay(s) { const m = typeof s === 'string' ? /^(\d{4}-\d{2}-\d{2})/.exec(s) : null; return m ? m[1] : ''; }
  function todayUTC() { return new Date().toISOString().slice(0, 10); }

  function daysBetweenUTC(startISO, endISO) {
    const a = Date.parse(isoDay(startISO) + 'T00:00:00Z');
    const b = Date.parse(isoDay(endISO) + 'T00:00:00Z');
    if (isNaN(a) || isNaN(b)) return 1;
    return Math.max(1, Math.round((b - a) / DAY));
  }

  function dteDays(expiryISO, todayISO) {
    const e = Date.parse(isoDay(expiryISO) + 'T12:00:00Z');
    const t = Date.parse((isoDay(todayISO) || todayUTC()) + 'T12:00:00Z');
    if (isNaN(e) || isNaN(t)) return null;
    return Math.round((e - t) / DAY);
  }

  function isCreditSubtype(sub) { return sub === 'PCS' || sub === 'CCS'; }
  function isDebitSubtype(sub) { return sub === 'CDS' || sub === 'PDS'; }
  function optionTypeOf(sub) { return (sub === 'PCS' || sub === 'PDS') ? 'P' : 'C'; }

  function inferSubtype(type, shortStrike, longStrike) {
    const t = String(type || '').toUpperCase().charAt(0);
    const ks = +shortStrike, kl = +longStrike;
    if (!Number.isFinite(ks) || !Number.isFinite(kl) || ks === kl) return null;
    if (t === 'P') return ks > kl ? 'PCS' : 'PDS';
    if (t === 'C') return ks < kl ? 'CCS' : 'CDS';
    return null;
  }

  function subtypeLabel(sub) {
    if (sub === 'PCS') return 'Put Credit Spread';
    if (sub === 'CCS') return 'Call Credit Spread';
    if (sub === 'CDS') return 'Call Debit Spread';
    if (sub === 'PDS') return 'Put Debit Spread';
    return 'Vertical Spread';
  }

  function occCode(ticker, expiry, type, strike) {
    const sym = String(ticker || '').toUpperCase().replace(/[^A-Z0-9.]/g, '');
    const d = isoDay(expiry);
    if (!sym || !d) return '';
    const yy = d.slice(2, 4), mm = d.slice(5, 7), dd = d.slice(8, 10);
    const cp = String(type || 'P').toUpperCase().charAt(0) === 'C' ? 'C' : 'P';
    const k = String(Math.round((+strike || 0) * 1000)).padStart(8, '0');
    return `${sym}${yy}${mm}${dd}${cp}${k}`;
  }

  // Deterministic, fee-inclusive vertical spread maths.
  // opts: { today?: 'YYYY-MM-DD', chainDeferred?: number }
  function calcSpread(sp, opts) {
    opts = opts || {};
    const today = isoDay(opts.today) || todayUTC();
    const s = (sp && sp.shortLeg) || {};
    const l = (sp && sp.longLeg) || {};
    const shortStrike = +s.strike || 0;
    const longStrike = +l.strike || 0;
    const optType = (s.type || l.type || optionTypeOf(sp && sp.subtype)).toUpperCase().charAt(0) === 'C' ? 'C' : 'P';
    const sub = SUBTYPES.includes(sp && sp.subtype) ? sp.subtype : (inferSubtype(optType, shortStrike, longStrike) || 'PCS');
    const credit = isCreditSubtype(sub);
    const qty = Math.max(1, Math.round(+sp.qty || 1));
    const mult = qty * MULT;

    const shortOpen = +s.openPrice || 0;
    const longOpen = +l.openPrice || 0;
    const openFees = r2(isNum(sp.openFees) ? +sp.openFees : ((+s.fees || 0) + (+l.fees || 0)));
    const closeFees = r2(isNum(sp.closeFees) ? +sp.closeFees : ((+s.closeFees || 0) + (+l.closeFees || 0)));

    const width = r2(Math.abs(shortStrike - longStrike) * mult);
    const isClosed = sp.status === 'closed' || sp.status === 'expired';
    const bothPriced = !isClosed && isNum(s.mark) && isNum(l.mark);

    let netCredit = null, netDebit = null, maxProfit = 0, maxRisk = 0, breakeven = null;
    let openMtm = null, realisedPnL = null;

    if (credit) {
      netCredit = r2((shortOpen - longOpen) * mult - openFees);
      maxProfit = netCredit;
      maxRisk = r2(width - netCredit);
      breakeven = sub === 'PCS'
        ? r2(shortStrike - (netCredit / mult))
        : r2(shortStrike + (netCredit / mult));
      if (bothPriced) {
        openMtm = r2(netCredit - ((+s.mark - +l.mark) * mult));
      }
      if (isClosed) {
        const sc = sp.status === 'expired' && !isNum(s.closePrice) ? 0 : (+s.closePrice || 0);
        const lc = sp.status === 'expired' && !isNum(l.closePrice) ? 0 : (+l.closePrice || 0);
        realisedPnL = r2(netCredit - ((sc - lc) * mult) - closeFees);
      }
    } else {
      netDebit = r2((longOpen - shortOpen) * mult + openFees);
      maxRisk = netDebit;
      maxProfit = r2(width - netDebit);
      breakeven = sub === 'CDS'
        ? r2(longStrike + (netDebit / mult))
        : r2(longStrike - (netDebit / mult));
      if (bothPriced) {
        openMtm = r2(((+l.mark - +s.mark) * mult) - netDebit);
      }
      if (isClosed) {
        const sc = sp.status === 'expired' && !isNum(s.closePrice) ? 0 : (+s.closePrice || 0);
        const lc = sp.status === 'expired' && !isNum(l.closePrice) ? 0 : (+l.closePrice || 0);
        realisedPnL = r2(((lc - sc) * mult) - netDebit - closeFees);
      }
    }

    const endDay = isClosed ? (isoDay(sp.closeDate) || isoDay(sp.expiry) || today) : today;
    const daysHeld = daysBetweenUTC(sp.openDate, endDay);
    const dte = isClosed ? null : dteDays(sp.expiry, today);

    const maxRoR = maxRisk > 0 ? r2((maxProfit / maxRisk) * 100) : null;
    const realisedRoR = (isClosed && maxRisk > 0 && realisedPnL != null) ? r2((realisedPnL / maxRisk) * 100) : null;
    const annualisedRoR = (isClosed && maxRisk > 0 && realisedPnL != null)
      ? r2((realisedPnL / maxRisk) * (365 / Math.max(1, daysHeld)) * 100)
      : null;

    const chainDeferred = isNum(opts.chainDeferred) ? +opts.chainDeferred : 0;
    // Strict invariant: an open spread missing EITHER leg's mark has null Net P&L (now) and null capturedPct.
    const netPnLNow = isClosed
      ? realisedPnL
      : (bothPriced ? r2(openMtm + chainDeferred) : null);

    const capturedPct = (!isClosed && bothPriced && maxProfit > 0 && netPnLNow != null)
      ? Math.round((netPnLNow / maxProfit) * 100)
      : null;

    return {
      subtype: sub,
      isCredit: credit,
      optType,
      qty,
      width,
      openFees,
      closeFees,
      netCredit,
      netDebit,
      maxProfit,
      maxRisk,
      breakeven,
      isClosed,
      bothPriced,
      openMtm,
      realisedPnL,
      netPnLNow,
      capturedPct,
      maxRoR,
      realisedRoR,
      annualisedRoR,
      daysHeld,
      dte
    };
  }

  // Summary strip for the Spreads pane header.
  // opts: { today, deferredBySpread?: { [id]: number }, chainedRealised?: number }
  function summarizeSpreads(spreads, opts) {
    opts = opts || {};
    const list = (spreads || []).filter(Boolean);
    const defMap = opts.deferredBySpread || {};
    let openRisk = 0, realised = 0, openMtm = 0, openCount = 0, pricedOpen = 0, unpricedOpen = 0;
    let wins = 0, losses = 0, rorSum = 0, rorCount = 0;
    list.forEach(sp => {
      const m = calcSpread(sp, { today: opts.today, chainDeferred: defMap[sp.id] || 0 });
      if (m.isClosed) {
        realised += m.realisedPnL || 0;
        if (m.realisedPnL != null) {
          if (m.realisedPnL >= 0) wins++; else losses++;
        }
        if (m.realisedRoR != null) { rorSum += m.realisedRoR; rorCount++; }
      } else {
        openCount++;
        if (m.maxRisk > 0) openRisk += m.maxRisk;
        if (m.bothPriced) {
          pricedOpen++;
          openMtm += m.openMtm || 0;
        } else {
          unpricedOpen++;
        }
      }
    });
    const realisedOut = isNum(opts.chainedRealised) ? r2(+opts.chainedRealised) : r2(realised);
    const defTotal = Object.values(defMap).reduce((a, v) => a + (+v || 0), 0);
    // If there are open spreads and ANY is unpriced, Net P&L (now) for the pane is null unless all open spreads are priced (no fake partial sum).
    const allOpenPriced = unpricedOpen === 0;
    const netPnLNow = allOpenPriced ? r2(realisedOut + openMtm + defTotal) : null;
    const closedCount = wins + losses;
    const winRate = closedCount > 0 ? Math.round((wins / closedCount) * 1000) / 10 : null;
    const avgRoR = rorCount > 0 ? r2(rorSum / rorCount) : null;
    return {
      openCount,
      closedCount,
      pricedOpen,
      unpricedOpen,
      openRisk: r2(openRisk),
      realised: realisedOut,
      openMtm: r2(openMtm),
      netPnLNow,
      wins,
      losses,
      winRate,
      avgRoR
    };
  }

  // Deterministic vertical spread pairing for broker CSV & SmartScan rows.
  // Accepts rows shaped like OpTrack's parsed broker rows:
  // { ticker, action, entered, expiry, strike, shares|qty, premium|price, fees, optType|type }
  // Pairs same ticker + same option type (P/C) + same expiry + same entered date + matching contract qty
  // with opposite opening sides (STO/CSP/STOC vs BTO) into a vertical spread object, and pairs matching
  // closing legs (BTC + STC) onto that spread if present in the same batch.
  function _rowOptType(r) {
    if (!r) return null;
    const t = String(r.optType || r.type || '').toUpperCase().charAt(0);
    if (t === 'P' || t === 'C') return t;
    const a = String(r.action || '').toUpperCase();
    if (a === 'CSP') return 'P';
    if (a === 'STOC' || a === 'CC') return 'C';
    return null;
  }
  function _rowQty(r) {
    if (isNum(r.qty) && +r.qty > 0) return Math.round(+r.qty);
    if (isNum(r.shares) && +r.shares > 0) return Math.max(1, Math.round(+r.shares / 100));
    return 0;
  }
  function _rowPrice(r) {
    if (isNum(r.premium)) return Math.abs(+r.premium);
    if (isNum(r.price)) return Math.abs(+r.price);
    const q = _rowQty(r);
    if (q > 0 && isNum(r.total)) return r2(Math.abs(+r.total) / (q * 100));
    return 0;
  }
  function _isOpenShort(a) { return a === 'STO' || a === 'CSP' || a === 'STOC' || a === 'CC'; }
  function _isOpenLong(a) { return a === 'BTO'; }
  function _isCloseShort(a) { return a === 'BTC'; }
  function _isCloseLong(a) { return a === 'STC'; }

  function pairSpreadRows(rows, opts) {
    opts = opts || {};
    const mkId = opts.mkId || ((i) => 'sp-imp-' + (i + 1));
    const list = (rows || []).map((r, idx) => ({ r, idx }));
    const used = new Set();
    const spreads = [];
    const pairs = [];

    // Group opening option legs by ticker|type|expiry|date|qty
    const openShorts = [], openLongs = [];
    list.forEach(item => {
      const r = item.r;
      if (!r || !r.ticker || !r.expiry || !isNum(r.strike)) return;
      const ot = _rowOptType(r);
      const q = _rowQty(r);
      const a = String(r.action || '').toUpperCase();
      if (!ot || !q) return;
      if (_isOpenShort(a)) openShorts.push({ ...item, ot, q, sym: String(r.ticker).toUpperCase(), exp: isoDay(r.expiry), day: isoDay(r.entered) });
      else if (_isOpenLong(a)) openLongs.push({ ...item, ot, q, sym: String(r.ticker).toUpperCase(), exp: isoDay(r.expiry), day: isoDay(r.entered) });
    });

    openShorts.forEach(sh => {
      if (used.has(sh.idx)) return;
      const match = openLongs.find(lg =>
        !used.has(lg.idx) &&
        lg.sym === sh.sym &&
        lg.ot === sh.ot &&
        lg.exp === sh.exp &&
        lg.day === sh.day &&
        lg.q === sh.q &&
        +lg.r.strike !== +sh.r.strike
      );
      if (!match) return;
      const sub = inferSubtype(sh.ot, +sh.r.strike, +match.r.strike);
      if (!sub) return;
      used.add(sh.idx);
      used.add(match.idx);
      const sf = Math.abs(+sh.r.fees || 0), lf = Math.abs(+match.r.fees || 0);
      const sp = {
        id: mkId(spreads.length),
        ticker: sh.sym,
        subtype: sub,
        status: 'open',
        qty: sh.q,
        expiry: sh.exp,
        openDate: sh.day,
        closeDate: null,
        openFees: r2(sf + lf),
        closeFees: 0,
        shortLeg: { strike: +sh.r.strike, type: sh.ot, openPrice: _rowPrice(sh.r), closePrice: null, fees: r2(sf), mark: null, markSrc: null, markAt: null },
        longLeg: { strike: +match.r.strike, type: sh.ot, openPrice: _rowPrice(match.r), closePrice: null, fees: r2(lf), mark: null, markSrc: null, markAt: null },
        rollId: null,
        rolledFrom: null,
        chainId: null,
        notes: ''
      };
      const srcIndices = [sh.idx, match.idx];

      // Check for matching closing legs (BTC short strike + STC long strike on same date/qty/expiry)
      const cShort = list.find(it =>
        !used.has(it.idx) && it.r &&
        String(it.r.ticker || '').toUpperCase() === sh.sym &&
        _isCloseShort(String(it.r.action || '').toUpperCase()) &&
        isoDay(it.r.expiry) === sh.exp &&
        +it.r.strike === sp.shortLeg.strike &&
        _rowQty(it.r) === sh.q &&
        isoDay(it.r.entered) >= sh.day
      );
      if (cShort) {
        const cDay = isoDay(cShort.r.entered);
        const cLong = list.find(it =>
          !used.has(it.idx) && it.r &&
          String(it.r.ticker || '').toUpperCase() === sh.sym &&
          _isCloseLong(String(it.r.action || '').toUpperCase()) &&
          isoDay(it.r.expiry) === sh.exp &&
          +it.r.strike === sp.longLeg.strike &&
          _rowQty(it.r) === sh.q &&
          isoDay(it.r.entered) === cDay
        );
        if (cLong) {
          used.add(cShort.idx);
          used.add(cLong.idx);
          srcIndices.push(cShort.idx, cLong.idx);
          const csf = Math.abs(+cShort.r.fees || 0), clf = Math.abs(+cLong.r.fees || 0);
          sp.status = 'closed';
          sp.closeDate = cDay;
          sp.shortLeg.closePrice = _rowPrice(cShort.r);
          sp.longLeg.closePrice = _rowPrice(cLong.r);
          sp.closeFees = r2(csf + clf);
        }
      }

      spreads.push(sp);
      pairs.push({ spread: sp, indices: srcIndices });
    });

    const remaining = list.filter(it => !used.has(it.idx)).map(it => it.r);
    return { spreads, remaining, pairs, usedIndices: used };
  }

  function spreadFingerprint(sp) {
    if (!sp) return '';
    const s = sp.shortLeg || {}, l = sp.longLeg || {};
    return [
      String(sp.ticker || '').toUpperCase(),
      sp.subtype || '',
      isoDay(sp.openDate),
      isoDay(sp.expiry),
      Math.round(+sp.qty || 1),
      Number(s.strike || 0).toFixed(2),
      Number(l.strike || 0).toFixed(2),
      Number(s.openPrice || 0).toFixed(2),
      Number(l.openPrice || 0).toFixed(2)
    ].join('|');
  }

  const api = {
    SUBTYPES,
    r2,
    isoDay,
    daysBetweenUTC,
    dteDays,
    isCreditSubtype,
    isDebitSubtype,
    optionTypeOf,
    inferSubtype,
    subtypeLabel,
    occCode,
    calcSpread,
    summarizeSpreads,
    pairSpreadRows,
    spreadFingerprint
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OT_SPREADS = api;
})(typeof window !== 'undefined' ? window : globalThis);
