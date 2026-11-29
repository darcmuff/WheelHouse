// OpTrack free calculators: pure maths, no DOM. Used by /tools/ pages only (never loaded by /app or /demo).
// Each formula mirrors the app (app/app.js); tests/tools-calc.test.js checks them against the live app functions.
(function (root) {
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  // A typed number, or null when blank / not a number. Never turns "" into 0.
  function num(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string') { v = v.replace(/[$,\s]/g, ''); if (v === '') return null; }
    var n = +v;
    return isFinite(n) ? n : null;
  }

  // Same as app.js chainCapturedNow: 2+ trades, priced buy-back, % hidden when credit <= 0 (no sign-flip).
  function chainCapturedNow(credit, buyBack, tradeCount) {
    if (!(tradeCount >= 2)) return null;
    if (buyBack == null || buyBack === '' || isNaN(+buyBack) || +buyBack < 0) return null;
    var c = +credit;
    if (isNaN(c)) return null;
    var now = Math.round((c - +buyBack) * 100) / 100;
    var pct = c > 0 ? Math.round((now / c) * 100) : null;
    return { now: now, credit: c, pct: pct, buyBack: +buyBack };
  }

  // Rolled option chain.
  // o = { contracts, type:'put'|'call', mark, legs:[{ premium, buyBack, fees, strike }] }
  // premium / buyBack / mark are per-share option prices; fees are $ per contract on each trade (the sell, and the buy-back).
  // Every leg but the last was bought back (rolled); the last leg is still open.
  function rolledChain(o) {
    o = o || {};
    var errors = [];
    var contracts = num(o.contracts);
    if (!(contracts > 0) || Math.round(contracts) !== contracts) { errors.push('contracts'); contracts = null; }
    var legsIn = Array.isArray(o.legs) ? o.legs : [];
    if (legsIn.length < 1) errors.push('legs');
    var shares = contracts ? contracts * 100 : 0;
    var legs = legsIn.map(function (l, i) {
      l = l || {};
      var last = i === legsIn.length - 1;
      var prem = num(l.premium), bb = num(l.buyBack), fee = num(l.fees), strike = num(l.strike);
      if (fee == null) fee = 0;
      if (prem == null || prem < 0) errors.push('leg' + (i + 1) + '.premium');
      if (!last && (bb == null || bb < 0)) errors.push('leg' + (i + 1) + '.buyBack');
      if (fee < 0) errors.push('leg' + (i + 1) + '.fees');
      // Trade totals as the app stores them: sell = premium × shares − fees (net credit); buy-back = price × shares + fees (debit).
      var sell = prem != null && contracts ? r2(prem * shares - fee * contracts) : null;
      var close = !last && bb != null && contracts ? r2(bb * shares + fee * contracts) : null;
      return { premium: prem, buyBack: last ? null : bb, fees: fee, strike: strike, open: last, sellTotal: sell, closeTotal: close,
        result: close != null && sell != null ? r2(sell - close) : null };
    });
    if (errors.length) return { ok: false, errors: errors };
    var tip = legs[legs.length - 1];
    // Chain Net Credit: every sell-to-open credit minus every buy-to-close debit, after fees (buildRollChain().net).
    var net = r2(legs.reduce(function (s, l) { return s + l.sellTotal - (l.closeTotal || 0); }, 0));
    var realised = r2(legs.reduce(function (s, l) { return s + (l.open ? 0 : l.result); }, 0));
    var mark = num(o.mark);
    var priced = mark != null && mark >= 0;
    // rollChainStatus: closeCost = mark × open shares; open-leg P&L = its own credit − closeCost; chain now = net − closeCost.
    var closeCost = priced ? r2(mark * shares) : null;
    var openPnl = closeCost != null ? r2(tip.sellTotal - closeCost) : null;
    var chainNow = closeCost != null ? r2(net - closeCost) : null;
    var tradeCount = legs.length * 2 - 1;
    var cap = legs.length >= 2 ? chainCapturedNow(net, closeCost, tradeCount) : null;
    // Open-leg Captured as the app's trade list shows it: (premium − mark) ÷ premium.
    var openPct = priced && tip.premium > 0 ? Math.round((tip.premium - mark) / tip.premium * 100) : null;
    // Break-even buy-back per share: close the open leg below this and the whole chain is green (buildRollChain().breakeven).
    var breakevenBuyBack = net > 0 ? r2(net / shares) : null;
    // If assigned (puts): strike − chain net per share (rollChainStatus().assignedBasis).
    var assignedBasis = (o.type || 'put') === 'put' && tip.strike != null && tip.strike > 0 ? r2((tip.strike * shares - net) / shares) : null;
    return {
      ok: true, contracts: contracts, shares: shares, legs: legs, tradeCount: tradeCount,
      chainNetCredit: net, realised: realised, openCredit: tip.sellTotal, mark: priced ? mark : null,
      closeCost: closeCost, openPnl: openPnl, openPct: openPct, chainNow: chainNow,
      capturedPct: cap && cap.pct != null ? cap.pct : null,
      ifExpires: net, breakevenBuyBack: breakevenBuyBack, assignedBasis: assignedBasis
    };
  }

  // Wheel after assignment (shares still held, nothing sold yet).
  // o = { contracts, strike, cspCredits, ccCredits, dividends, days, price } — credits are $ totals net of fees, closed or expired options only.
  function wheelBasis(o) {
    o = o || {};
    var errors = [];
    var contracts = num(o.contracts), strike = num(o.strike);
    var csp = num(o.cspCredits), cc = num(o.ccCredits), divs = num(o.dividends), days = num(o.days), price = num(o.price);
    if (!(contracts > 0) || Math.round(contracts) !== contracts) errors.push('contracts');
    if (strike == null || strike < 0) errors.push('strike');
    if (csp == null) csp = 0;
    if (cc == null) cc = 0;
    if (divs == null) divs = 0;
    if (divs < 0) errors.push('dividends');
    if (errors.length) return { ok: false, errors: errors };
    var shares = contracts * 100;
    var shareCost = r2(strike * shares);
    var premiumNet = r2(csp + cc);
    // calcWheel: breakeven = (share cost − net option premium − dividends) ÷ shares held.
    var breakeven = r2((shareCost - premiumNet - divs) / shares);
    // calcWheel: realisedPnL = realised premium + share P&L (none while held) + dividends.
    var realised = r2(premiumNet + divs);
    // wheelPeakCapital: the put's collateral (strike × shares) becomes the share cost once; capital at risk = strike × shares.
    var capital = shareCost;
    // cycleReturn: raw = realised ÷ capital; annualised × 365 ÷ days. Open wheel under 14 days shows ROC, not AROC.
    var daysOk = days != null && days > 0;
    var roc = capital > 0 ? realised / capital * 100 : null;
    var aroc = roc != null && daysOk && days >= 14 ? roc * 365 / days : null;
    var arocNote = !(capital > 0) ? 'no-capital' : !daysOk ? 'no-days' : days < 14 ? 'under-14-days' : null;
    // rotationShareStats: unrealised = price × shares − share cost. wheelNetPnlNow: realised + unrealised.
    var priced = price != null && price >= 0;
    var unrealised = priced ? r2(price * shares - shareCost) : null;
    var netNow = unrealised != null ? r2(realised + unrealised) : null;
    return {
      ok: true, contracts: contracts, shares: shares, shareCost: shareCost, premiumNet: premiumNet, dividends: divs,
      breakeven: breakeven, realised: realised, capital: capital, days: daysOk ? days : null,
      roc: roc, aroc: aroc, arocNote: arocNote, price: priced ? price : null, unrealised: unrealised, netNow: netNow
    };
  }

  // Display helpers shared by the pages.
  function money(n, signed) {
    if (n == null || !isFinite(n)) return '—';
    var a = Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-' : signed && n > 0 ? '+' : '') + '$' + a;
  }
  function pct(n, dp) {
    if (n == null || !isFinite(n)) return '—';
    return (dp ? n.toFixed(dp) : String(Math.round(n))) + '%';
  }

  var api = { num: num, chainCapturedNow: chainCapturedNow, rolledChain: rolledChain, wheelBasis: wheelBasis, money: money, pct: pct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OT_CALC = api;
})(typeof window !== 'undefined' ? window : this);
