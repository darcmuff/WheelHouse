// Standalone realised ledger — pure JS, no DOM. Does not change index.html business logic.
(function (root) {
  const DAY = 864e5;
  const MULT = 100;
  const SPREADS = (root && root.OT_SPREADS) || (typeof require === "function" ? (() => { try { return require("./spreads-math.js"); } catch { try { return require("../app/spreads-math.js"); } catch { return null; } } })() : null);
  const CREDITS = new Set(['CSP', 'STOC', 'STO', 'STC', 'OUT', 'DIV']);

  function isCredit(a) { return CREDITS.has(a); }
  function r2(n) { return Math.round(n * 100) / 100; }
  function todayUTC() { return new Date().toISOString().slice(0, 10); }

  function daysBetweenUTC(startISO, endISO) {
    const d = s => String(s || '').slice(0, 10);
    const startMs = Date.parse(d(startISO) + 'T00:00:00Z');
    const endMs = Date.parse(d(endISO) + 'T00:00:00Z');
    if (isNaN(startMs) || isNaN(endMs)) return 1;
    return Math.max(1, Math.round((endMs - startMs) / DAY));
  }

  function walkLegPairs(wheelTrades) {
    const closing = a => (a === 'BTC' || a === 'STC' || a === 'IN' || a === 'OUT') ? 1 : 0;
    const sorted = [...wheelTrades].sort((a, b) =>
      (a.entered || '').localeCompare(b.entered || '') || closing(a.action) - closing(b.action));
    const open = [];
    const pairs = {};
    const record = (closer, leg, shares) => {
      (pairs[closer.id] = pairs[closer.id] || []).push({ legId: leg.id, shares });
    };
    for (const t of sorted) {
      if (t.action === 'CSP' || t.action === 'STOC') {
        open.push({ ...t, _rem: Number(t.shares) || 0 });
      } else if (t.action === 'BTC' || t.action === 'STC') {
        const ks = Number(t.strike);
        const live = o => !o.expiry || o.expiry >= t.entered;
        const nk = o => !(t.rollId && o.rollId === t.rollId);
        const findLeg = () => {
          let j = open.findIndex(o => nk(o) && !o.expiredWorthless && t.expiry && o.expiry === t.expiry && Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => nk(o) && !o.expiredWorthless && live(o) && Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => nk(o) && !o.expiredWorthless && Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => nk(o) && t.expiry && o.expiry === t.expiry && Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => nk(o) && live(o) && Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => nk(o) && Number(o.strike) === ks);
          if (j < 0 && (t.strike == null || t.strike === '')) j = open.findLastIndex(o => nk(o));
          return j;
        };
        let rem = Number(t.shares) || 0;
        if (rem <= 0) {
          const j = findLeg();
          if (j >= 0) { record(t, open[j], open[j]._rem); open.splice(j, 1); }
        } else {
          while (rem > 0) {
            const j = findLeg();
            if (j < 0) break;
            const o = open[j];
            const take = Math.min(rem, o._rem || rem);
            record(t, o, take);
            o._rem -= take;
            rem -= take;
            if (o._rem <= 0) open.splice(j, 1);
          }
        }
      } else if (t.action === 'IN') {
        if (t.openMarket) continue;
        let ks = Number(t.strike);
        if ((!ks || isNaN(ks)) && t.shares && t.total) ks = Math.round((Number(t.total) / Number(t.shares)) * 100) / 100;
        const bestAssignable = pred => {
          let best = -1, bestExp = '';
          open.forEach((o, idx) => {
            if (o.action !== 'CSP' || !pred(o)) return;
            const e = o.expiry || '';
            if (e && e <= t.entered && e >= bestExp) { best = idx; bestExp = e; }
          });
          return best;
        };
        const findCSP = () => {
          let j = bestAssignable(o => !o.expiredWorthless && Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => o.action === 'CSP' && !o.expiredWorthless && Number(o.strike) === ks);
          if (j < 0) j = bestAssignable(o => !o.expiredWorthless);
          if (j < 0) j = open.findIndex(o => o.action === 'CSP' && !o.expiredWorthless);
          if (j < 0) j = bestAssignable(o => Number(o.strike) === ks);
          if (j < 0) j = open.findIndex(o => o.action === 'CSP' && Number(o.strike) === ks);
          if (j < 0) j = bestAssignable(() => true);
          if (j < 0) j = open.findIndex(o => o.action === 'CSP');
          return j;
        };
        let inRem = Number(t.shares) || 0;
        if (inRem <= 0) {
          const j = findCSP();
          if (j >= 0) { record(t, open[j], open[j]._rem); open.splice(j, 1); }
        } else {
          while (inRem > 0) {
            const j = findCSP();
            if (j < 0) break;
            const o = open[j];
            const take = Math.min(inRem, o._rem || inRem);
            record(t, o, take);
            o._rem -= take;
            inRem -= take;
            if (o._rem <= 0) open.splice(j, 1);
          }
        }
      } else if (t.action === 'OUT') {
        const sh = Number(t.shares) || 0;
        let oks = Number(t.strike);
        if ((!oks || isNaN(oks)) && sh && t.total) oks = Math.round((Number(t.total) / sh) * 100) / 100;
        if (oks) {
          const bestCallable = pred => {
            let best = -1, bestExp = '';
            open.forEach((o, idx) => {
              if (o.action !== 'STOC' || Number(o.strike) !== oks || !pred(o)) return;
              const e = o.expiry || '';
              if (e && e <= t.entered && e >= bestExp) { best = idx; bestExp = e; }
            });
            return best;
          };
          const findSTOC = () => {
            let j = bestCallable(o => !o.expiredWorthless);
            if (j < 0) j = open.findIndex(o => o.action === 'STOC' && !o.expiredWorthless && Number(o.strike) === oks);
            if (j < 0) j = bestCallable(() => true);
            if (j < 0) j = open.findIndex(o => o.action === 'STOC' && Number(o.strike) === oks);
            return j;
          };
          let outRem = sh;
          if (outRem <= 0) {
            const j = findSTOC();
            if (j >= 0) { record(t, open[j], open[j]._rem); open.splice(j, 1); }
          } else {
            while (outRem > 0) {
              const j = findSTOC();
              if (j < 0) break;
              const o = open[j];
              const take = Math.min(outRem, o._rem || outRem);
              record(t, o, take);
              o._rem -= take;
              outRem -= take;
              if (o._rem <= 0) open.splice(j, 1);
            }
          }
        }
      }
    }
    return { open, pairs };
  }

  function normWheelShortStcClosers(trades) {
    if (!trades || !trades.length) return trades || [];
    const stcIds = new Set(trades.filter(t => t.action === 'STC').map(t => t.id));
    if (!stcIds.size) return trades;
    const probe = trades.map(t => t.action === 'STC' ? { ...t, action: 'BTC' } : { ...t });
    const { pairs } = walkLegPairs(probe);
    const flip = new Set(Object.keys(pairs).filter(cid => stcIds.has(cid)));
    if (!flip.size) return trades;
    return trades.map(t => flip.has(t.id) ? { ...t, action: 'BTC' } : t);
  }

  function proRata(total, share, base) {
    const b = Number(base) || 0;
    if (b > 0) return (Number(total) || 0) * (Number(share) || 0) / b;
    return Number(total) || 0;
  }

  function wheelOpenCredit(t) {
    const baseSh = +t.shares || 0;
    const openSh = t._rem > 0 ? t._rem : baseSh;
    const gross = (+t.premium || 0) * openSh;
    const proFees = (+t.fees || 0) * (baseSh ? openSh / baseSh : 1);
    if (baseSh > 0) {
      const tot = t.total;
      if (tot != null && tot !== '' && !isNaN(+tot) && ((+tot) > 0 || proFees >= gross)) return (+tot) * (openSh / baseSh);
      return gross - proFees;
    }
    return 0;
  }

  function instrumentOf(kind) {
    if (kind === 'div') return 'div';
    if (kind === 'shares') return 'share';
    return 'option';
  }

  function optSign(l) { return l.side === 'long' ? 1 : -1; }
  function optOpenCash(l) {
    return -optSign(l) * (+l.entryPrice || 0) * MULT * (+l.qty || 0) - (+l.fees || 0);
  }
  function optCloseCash(l) {
    if (l.status === 'open') return 0;
    const p = l.status === 'expired' ? 0 : (+l.closePrice || 0);
    return optSign(l) * p * MULT * (+l.qty || 0) - (+l.closeFees || 0);
  }
  function optCostBasis(l) {
    return Math.abs((+l.entryPrice || 0) * MULT * (+l.qty || 0)) + (l.side === 'long' ? (+l.fees || 0) : -(+l.fees || 0));
  }

  // ── LEAP lots, average cost (v493). Must match app.js leapRunLots to the penny. ──
  // Order: by date; on the same date by fill time when every lot that day has one, else buys first;
  // ties keep their array position. Pure.
  function leapLotNorm(o, i) {
    o = o || {};
    return { id: o.id || null, type: o.type === 'sell' ? 'sell' : 'buy', date: o.date || null, qty: +o.qty || 0, price: +o.price || 0, fee: +o.fee || 0, filledAt: o.filledAt || null, _i: i };
  }
  function leapOrderLots(lots) {
    const ev = (lots || []).map(leapLotNorm).filter(x => x.qty > 0);
    const timed = {};
    ev.forEach(x => { const d = x.date || ''; timed[d] = (timed[d] !== false) && !!x.filledAt; });
    ev.sort((a, b) => {
      const da = a.date || '', db = b.date || '';
      if (da !== db) return da < db ? -1 : 1;
      if (timed[da]) { const t = Date.parse(a.filledAt) - Date.parse(b.filledAt); if (t) return t; }
      else if (a.type !== b.type) return a.type === 'buy' ? -1 : 1;
      return a._i - b._i;
    });
    return ev;
  }
  // Lots of a long leg: its saved lots, or one buy (and one sell/expiry) built from the leg fields.
  function leapLotsOfLeg(l) {
    if (!l) return [];
    if (Array.isArray(l.lots) && l.lots.length) return l.lots;
    const qty = +l.qty || 0; if (!(qty > 0)) return [];
    const buy = { id: (l.id || 'l') + ':buy0', type: 'buy', date: l.entryDate || null, qty, price: +l.entryPrice || 0, fee: +l.fees || 0 };
    if (l.status === 'open' || !l.status) return [buy];
    const px = (l.status === 'expired' || l.status === 'assigned') ? 0 : (+l.closePrice || 0);
    return [buy, { id: (l.id || 'l') + ':sell0', type: 'sell', date: l.closeDate || l.expiry || null, qty, price: px, fee: +l.closeFees || 0 }];
  }
  // Replay buys and sells at average cost. Each sell realises proceeds − sell fee − its pro-rata share of the
  // remaining cost (buy fees included). Expired / assigned are $0 sells of the contracts still open.
  function leapReplay(lots) {
    const ev = leapOrderLots(lots);
    let openQty = 0, remainingCost = 0, remainingFees = 0, trimRealised = 0, firstBuy = null;
    const sells = [];
    ev.forEach(lot => {
      if (lot.type === 'buy') {
        const out = r2(lot.qty * lot.price * MULT + lot.fee);
        remainingCost = r2(remainingCost + out); remainingFees = r2(remainingFees + lot.fee); openQty += lot.qty;
        if (!firstBuy) firstBuy = lot.date;
        return;
      }
      const q = Math.min(lot.qty, openQty); if (!(q > 0)) return;
      const avg = remainingCost / (openQty * MULT);
      const proceeds = r2(q * lot.price * MULT - lot.fee);
      const costSold = r2(q * avg * MULT);
      const buyFeesSold = r2(remainingFees * q / openQty);
      const realised = r2(proceeds - costSold);
      trimRealised = r2(trimRealised + (proceeds - costSold));
      remainingCost = r2(remainingCost - costSold); remainingFees = r2(remainingFees - buyFeesSold); openQty -= q;
      sells.push({ lotId: lot.id, date: lot.date, qty: q, price: lot.price, proceeds, costSold, fees: r2(lot.fee + buyFeesSold), realised, partial: openQty > 0, openAfter: openQty, firstBuy });
    });
    if (!(openQty > 0)) { openQty = 0; remainingCost = 0; }
    return { openQty, remainingCost, trimRealised, sells };
  }
  // One realised event per sell on a long LEAP card (open or closed), dated on its sell date.
  function leapRealisedEvents(leg) {
    return leapReplay(leapLotsOfLeg(leg)).sells;
  }

  function shareRealisationsWithDates(trades) {
    const byRot = {};
    trades.forEach(t => {
      if (t.action !== 'IN' && t.action !== 'OUT') return;
      const k = t.wheelId || ('tk:' + (t.ticker || ''));
      (byRot[k] = byRot[k] || []).push(t);
    });
    const events = [], open = {};
    Object.entries(byRot).forEach(([k, list]) => {
      list = list.slice().sort((a, b) => (a.entered || '').localeCompare(b.entered || '') || (a.action === b.action ? 0 : a.action === 'IN' ? -1 : 1));
      const lots = [];
      list.forEach(t => {
        const sh = t.shares || 0, v = t.total || 0;
        if (t.action === 'IN') {
          if (sh > 0) lots.push({ shares: sh, cps: v / sh, fps: (+t.fees || 0) / sh, date: t.entered || '' });
          return;
        }
        let left = sh, cost = 0, lotFees = 0, lotInDate = t.entered || '';
        const lotDates = [];
        while (left > 0 && lots.length) {
          const l = lots[0], take = Math.min(left, l.shares);
          cost += take * l.cps;
          lotFees += take * (l.fps || 0);
          lotDates.push({ date: l.date, shares: take });
          l.shares -= take;
          left -= take;
          if (l.shares <= 1e-9) lots.shift();
        }
        if (lotDates.length) lotInDate = lotDates[0].date;
        events.push({ wheelId: k, date: t.entered || '', shares: sh, proceeds: v, cost, pnl: v - cost, lotInDate, ticker: t.ticker, fees: (+t.fees || 0) + lotFees });
      });
      open[k] = { shares: lots.reduce((a, l) => a + l.shares, 0), cost: lots.reduce((a, l) => a + l.shares * l.cps, 0), lots: lots.slice() };
    });
    return { events, open };
  }

  function wheelKind(action) {
    return action === 'STOC' ? 'cc' : 'csp';
  }

  function buildWheelIncomeEvent(o, closer, shares, wheelId, tkr, seq) {
    const grossIn = proRata(o.total, shares, o.shares);
    const isBuyBack = closer && (closer.action === 'BTC' || closer.action === 'STC');
    const grossOut = isBuyBack ? proRata(closer.total, shares, closer.shares) : 0;
    const amount = grossIn - grossOut;
    // Fees logged on the opener (and a buy-back / sell-to-close closer), pro rata. Info only: totals are already net of fees.
    const fees = proRata(o.fees, shares, o.shares) + (isBuyBack ? proRata(closer.fees, shares, closer.shares) : 0);
    const closeDate = closer ? (closer.entered || o.expiry || '') : (o.expiry || '');
    const openDate = o.entered || '';
    const resolvedShares = Number(shares) || Number(o.shares) || 0;
    const strike = +o.strike || 0;
    let capital = strike * resolvedShares;
    if (o.action === 'STOC') {
      const sr = null; // filled below if share cost known — caller may pass shareCostByWheel
    }
    return {
      id: `wi-${wheelId}-${o.id}-${closer ? closer.id : 'exp'}-${seq}`,
      date: closeDate || openDate,
      ticker: o.ticker || tkr,
      strategy: 'wheel',
      bucket: 'income',
      kind: wheelKind(o.action),
      amount,
      grossIn,
      grossOut,
      fees,
      capital,
      daysHeld: daysBetweenUTC(openDate, closeDate || o.expiry || openDate),
      isWin: amount >= 0,
      wheelId,
      legId: o.id,
      openRef: o.id,
      // v510 roll-chain metadata (additive; no close-date figure reads these)
      closerId: closer ? (closer.id || null) : null,
      shares: resolvedShares,
      openerShares: Number(o.shares) || 0
    };
  }

  function ccCapital(o, shareCostPerShare, resolvedShares, strike) {
    if (shareCostPerShare != null && shareCostPerShare > 0) return shareCostPerShare * resolvedShares;
    return strike * resolvedShares;
  }

  function buildLedger(wheels, trades, opts, ctx) {
    ctx = ctx || {};
    const today = ctx.today || todayUTC();
    const priceOf = ctx.priceOf || (() => null);
    const wheelMarkOf = ctx.wheelMarkOf || (() => null);
    const tradesAll = trades || [];
    const optsAll = (opts || []).filter(l => !l.demo);
    const wheelMap = {};
    (wheels || []).forEach(w => { wheelMap[w.id] = w; });

    const groups = {};
    tradesAll.forEach(t => {
      const k = t.wheelId || ('tk:' + (t.ticker || ''));
      (groups[k] = groups[k] || []).push(t);
    });

    const events = [];
    let seq = 0;

    Object.entries(groups).forEach(([wheelId, rawList]) => {
      let list = normWheelShortStcClosers(rawList.map((t, i) => ({ ...t, id: t.id || ('L' + i) })));
      const tkr = (list.find(t => t.ticker) || wheelMap[wheelId] || {}).ticker || '';
      const byId = {};
      list.forEach(t => { byId[t.id] = t; });

      const sr = shareRealisationsWithDates(list);
      const shareCostCps = sr.open[wheelId] && sr.open[wheelId].shares
        ? sr.open[wheelId].cost / sr.open[wheelId].shares
        : (sr.events.length ? null : null);
      // FIFO open cost for CC capital when shares still held: use open lots avg
      const openLots = (sr.open[wheelId] && sr.open[wheelId].lots) || [];

      const { open, pairs } = walkLegPairs(list);
      const pairedCloserIds = new Set(Object.keys(pairs));

      Object.entries(pairs).forEach(([cid, ps]) => {
        const c = byId[cid];
        if (!c) return;
        ps.forEach(p => {
          const o = byId[p.legId];
          if (!o) return;
          const shares = p.shares || 0;
          const ev = buildWheelIncomeEvent(o, c, shares, wheelId, tkr, seq++);
          if (o.action === 'STOC') {
            let cps = null;
            if (openLots.length) cps = openLots[0].cps;
            else if (sr.open[wheelId] && sr.open[wheelId].shares > 0) cps = sr.open[wheelId].cost / sr.open[wheelId].shares;
            ev.capital = ccCapital(o, cps, shares, +o.strike || 0);
          }
          events.push(ev);
        });
      });

      list.forEach(t => {
        const v = t.total || 0;
        if (t.action === 'BTC' && !pairedCloserIds.has(t.id)) {
          events.push({
            id: `wi-orphan-${wheelId}-${t.id}-${seq++}`,
            date: t.entered || '',
            ticker: t.ticker || tkr,
            strategy: 'wheel',
            bucket: 'income',
            kind: 'csp',
            amount: -v,
            grossIn: 0,
            grossOut: v,
            fees: +t.fees || 0,
            capital: (+t.strike || 0) * (Number(t.shares) || 0),
            daysHeld: 1,
            isWin: false,
            wheelId,
            legId: t.id,
            openRef: null,
            closerId: t.id,
            shares: Number(t.shares) || 0,
            openerShares: null
          });
        } else if (t.action === 'STC' && !pairedCloserIds.has(t.id)) {
          events.push({
            id: `wi-stc-${wheelId}-${t.id}-${seq++}`,
            date: t.entered || '',
            ticker: t.ticker || tkr,
            strategy: 'wheel',
            bucket: 'income',
            kind: 'cc',
            amount: v,
            grossIn: v,
            grossOut: 0,
            fees: +t.fees || 0,
            capital: 0,
            daysHeld: 1,
            isWin: v >= 0,
            wheelId,
            legId: t.id,
            openRef: null,
            closerId: t.id,
            shares: Number(t.shares) || 0,
            openerShares: null
          });
        } else if (t.action === 'DIV') {
          events.push({
            id: `div-${wheelId}-${t.id}-${seq++}`,
            date: t.entered || '',
            ticker: t.ticker || tkr,
            strategy: 'wheel',
            bucket: 'asset',
            kind: 'div',
            amount: v,
            grossIn: v >= 0 ? v : 0,
            grossOut: v < 0 ? -v : 0,
            fees: +t.fees || 0,
            capital: 0,
            daysHeld: 1,
            isWin: v >= 0,
            wheelId,
            legId: t.id,
            openRef: null
          });
        }
      });

      open.forEach(o => {
        const rem = o._rem > 0 ? o._rem : (Number(o.shares) || 0);
        const usedFrac = o.shares > 0 ? 1 - rem / Number(o.shares) : 0;
        if (usedFrac > 1 - 1e-9) return;
        const f = o.shares > 0 ? rem / Number(o.shares) : 1;
        const amt = (o.total || 0) * f;
        if (o.expiry && (o.expiry < today || (o.expiredWorthless && o.expiry <= today))) {
          const ev = buildWheelIncomeEvent(o, null, rem, wheelId, tkr, seq++);
          ev.amount = amt;
          ev.grossIn = amt;
          ev.grossOut = 0;
          ev.date = o.expiry;
          ev.daysHeld = daysBetweenUTC(o.entered, o.expiry);
          ev.isWin = amt >= 0;
          if (o.action === 'STOC') {
            let cps = openLots.length ? openLots[0].cps : null;
            ev.capital = ccCapital(o, cps, rem, +o.strike || 0);
          } else {
            ev.capital = (+o.strike || 0) * rem;
          }
          events.push(ev);
        } else if (o.expiredWorthless && !o.expiry) {
          events.push({
            id: `wi-xw-${wheelId}-${o.id}-${seq++}`,
            date: o.entered || '',
            ticker: o.ticker || tkr,
            strategy: 'wheel',
            bucket: 'income',
            kind: wheelKind(o.action),
            amount: amt,
            grossIn: amt,
            grossOut: 0,
            fees: proRata(o.fees, rem, o.shares),
            capital: (+o.strike || 0) * rem,
            daysHeld: daysBetweenUTC(o.entered, o.entered),
            isWin: amt >= 0,
            wheelId,
            legId: o.id,
            openRef: o.id,
            closerId: null,
            shares: rem,
            openerShares: Number(o.shares) || 0
          });
        }
      });

      sr.events.forEach(e => {
        events.push({
          id: `sh-${wheelId}-${e.date}-${seq++}`,
          date: e.date,
          ticker: e.ticker || tkr,
          strategy: 'wheel',
          bucket: 'asset',
          kind: 'shares',
          amount: e.pnl,
          grossIn: e.pnl >= 0 ? e.pnl : 0,
          grossOut: e.pnl < 0 ? -e.pnl : 0,
          fees: e.fees || 0,
          capital: e.cost,
          daysHeld: daysBetweenUTC(e.lotInDate, e.date),
          isWin: e.pnl >= 0,
          wheelId,
          legId: null,
          openRef: null
        });
      });
    });

    const legsById = {};
    optsAll.forEach(l => { legsById[l.id] = l; });

    optsAll.forEach(l => {
      // Long LEAP cards with lots: one event per sell (trims included, even on a still-open card), average cost.
      if (l.side === 'long' && Array.isArray(l.lots) && l.lots.length) {
        leapRealisedEvents(l).forEach(x => {
          const amount = x.realised;
          events.push({
            id: `opt-${l.id}-${seq++}`,
            date: x.date || l.closeDate || l.expiry || l.entryDate || '',
            ticker: l.underlying || '',
            strategy: 'pmcc',
            bucket: 'asset',
            kind: 'leap',
            amount,
            grossIn: amount >= 0 ? amount : 0,
            grossOut: amount < 0 ? -amount : 0,
            fees: x.fees,
            capital: x.costSold,
            daysHeld: daysBetweenUTC(x.firstBuy || l.entryDate, x.date || l.expiry),
            isWin: amount >= 0,
            wheelId: l.wheelId || null,
            legId: l.id,
            openRef: null,
            partial: x.partial,
            lotId: x.lotId || null
          });
        });
        return;
      }
      if (l.status === 'open') return;
      const openCash = optOpenCash(l);
      const closeCash = optCloseCash(l);
      const amount = openCash + closeCash;
      const closeDate = l.closeDate || l.expiry || l.entryDate || '';
      const isShort = l.side === 'short';
      const bucket = isShort ? 'income' : 'asset';
      let kind = 'leap';
      if (isShort && l.type === 'C') kind = l.parentLeapId ? 'pmcc_call' : 'cc';
      else if (isShort && l.type === 'P') kind = 'csp';

      let capital = optCostBasis(l);
      if (isShort && kind === 'pmcc_call' && l.parentLeapId) {
        const parent = legsById[l.parentLeapId];
        if (parent) {
          const pq = +parent.qty || 1;
          capital = optCostBasis(parent) * ((+l.qty || 0) / pq);
        } else {
          capital = (+l.strike || 0) * MULT * (+l.qty || 0);
        }
      } else if (isShort && !l.parentLeapId && l.type === 'P') {
        capital = (+l.strike || 0) * MULT * (+l.qty || 0);
      }

      let grossIn, grossOut;
      if (bucket === 'income') {
        grossIn = openCash;
        grossOut = closeCash < 0 ? -closeCash : 0;
      } else {
        grossIn = amount >= 0 ? amount : 0;
        grossOut = amount < 0 ? -amount : 0;
      }

      events.push({
        id: `opt-${l.id}-${seq++}`,
        date: closeDate,
        ticker: l.underlying || '',
        strategy: 'pmcc',
        bucket,
        kind,
        amount,
        grossIn,
        grossOut,
        fees: (+l.fees || 0) + (+l.closeFees || 0),
        capital,
        daysHeld: daysBetweenUTC(l.entryDate, closeDate || l.expiry),
        isWin: amount >= 0,
        wheelId: l.wheelId || null,
        legId: l.id,
        openRef: null,
        rolledFrom: l.rolledFrom || null,
        qty: +l.qty || 0
      });
    });

    const spreadsAll = ((ctx && ctx.spreads) || []).filter(sp => sp && !sp.demo);
    if (SPREADS && spreadsAll.length) {
      spreadsAll.forEach(sp => {
        const m = SPREADS.calcSpread(sp, { today });
        if (!m.isClosed) return;
        const closeDate = sp.closeDate || sp.expiry || sp.openDate || "";
        const amount = m.realisedPnL != null ? m.realisedPnL : 0;
        events.push({
          id: `sp-${sp.id}-${seq++}`,
          date: closeDate,
          ticker: sp.ticker || "",
          strategy: "spread",
          bucket: "income",
          kind: "spread",
          subtype: m.subtype,
          amount,
          grossIn: amount >= 0 ? amount : 0,
          grossOut: amount < 0 ? -amount : 0,
          fees: (m.openFees || 0) + (m.closeFees || 0),
          capital: m.maxRisk > 0 ? m.maxRisk : 0,
          daysHeld: m.daysHeld,
          isWin: amount >= 0,
          wheelId: null,
          legId: sp.id,
          openRef: null,
          rolledFrom: sp.rolledFrom || null,
          qty: m.qty
        });
      });
    }

    const openOut = [];
    const openWheelIds = (wheels && wheels.length)
      ? new Set(wheels.filter(w => w.status === 'open').map(w => w.id))
      : new Set(Object.keys(groups));

    Object.entries(groups).forEach(([wheelId, rawList]) => {
      if (openWheelIds.size && !openWheelIds.has(wheelId)) return;
      let list = normWheelShortStcClosers(rawList.map((t, i) => ({ ...t, id: t.id || ('L' + i) })));
      const tkr = (list.find(t => t.ticker) || wheelMap[wheelId] || {}).ticker || '';
      const liveOpen = walkLegPairs(list).open.filter(o =>
        !o.expiredWorthless && (!o.expiry || o.expiry >= today) && (o._rem > 0 || !Number(o.shares)));
      liveOpen.forEach(o => {
        if (o.action !== 'CSP' && o.action !== 'STOC') return;
        const rem = o._rem > 0 ? o._rem : (Number(o.shares) || 0);
        const openCredit = wheelOpenCredit(o);
        const mark = wheelMarkOf(o);
        let unrealised = null, priced = false;
        if (mark != null && mark >= 0) {
          unrealised = openCredit - mark * rem;
          priced = true;
        }
        const capitalAtRisk = o.action === 'CSP' ? (+o.strike || 0) * rem : 0;
        openOut.push({
          id: `open-opt-${wheelId}-${o.id}`,
          ticker: o.ticker || tkr,
          strategy: 'wheel',
          kind: wheelKind(o.action),
          wheelId,
          legId: o.id,
          capitalAtRisk,
          unrealised,
          priced
        });
      });
    });

    Object.entries(shareRealisationsWithDates(tradesAll).open).forEach(([wheelId, o]) => {
      if (openWheelIds.size && !openWheelIds.has(wheelId)) return;
      if (!(o.shares > 0)) return;
      const w = wheelMap[wheelId] || {};
      const tkr = w.ticker || '';
      const price = priceOf(tkr);
      let unrealised = null, priced = false;
      if (price != null && price > 0) {
        unrealised = price * o.shares - o.cost;
        priced = true;
      }
      openOut.push({
        id: `open-sh-${wheelId}`,
        ticker: tkr,
        strategy: 'wheel',
        kind: 'shares',
        wheelId,
        legId: null,
        capitalAtRisk: o.cost,
        unrealised,
        priced
      });
    });

    optsAll.forEach(l => {
      if (l.status !== 'open') return;
      const costBasis = optCostBasis(l);
      let capitalAtRisk = costBasis;
      if (l.side === 'short') {
        capitalAtRisk = l.parentLeapId ? 0 : (l.type === 'P' ? (+l.strike || 0) * MULT * (+l.qty || 0) : 0);
      }
      let unrealised = null, priced = false;
      if (l.side === 'long') {
        if (l.expiry && l.expiry < today) { /* expired */ }
        else if (l.mark == null || l.mark === '') { /* unpriced */ }
        else {
          unrealised = optOpenCash(l) + (+l.mark) * MULT * (+l.qty || 0);
          priced = true;
        }
      } else {
        if (l.mark == null || l.mark === '') { /* unpriced */ }
        else {
          unrealised = optOpenCash(l) - (+l.mark) * MULT * (+l.qty || 0);
          priced = true;
        }
      }
      const kind = l.side === 'long' ? 'leap' : (l.parentLeapId ? 'pmcc_call' : (l.type === 'C' ? 'cc' : 'csp'));
      openOut.push({
        id: `open-leg-${l.id}`,
        ticker: l.underlying || '',
        strategy: 'pmcc',
        kind,
        wheelId: l.wheelId || null,
        legId: l.id,
        capitalAtRisk,
        unrealised,
        priced
      });
    });

    if (SPREADS && spreadsAll.length) {
      spreadsAll.forEach(sp => {
        const m = SPREADS.calcSpread(sp, { today });
        if (m.isClosed) return;
        openOut.push({
          id: `open-sp-${sp.id}`,
          ticker: sp.ticker || "",
          strategy: "spread",
          kind: "spread",
          subtype: m.subtype,
          wheelId: null,
          legId: sp.id,
          capitalAtRisk: m.maxRisk > 0 ? m.maxRisk : 0,
          unrealised: m.bothPriced ? m.openMtm : null,
          priced: m.bothPriced
        });
      });
    }

    const unpricedCount = openOut.filter(x => !x.priced).length;
    let puts = 0, sharesCap = 0, leaps = 0, spreadsCap = 0;
    openOut.forEach(x => {
      if (x.kind === 'csp') puts += x.capitalAtRisk || 0;
      else if (x.kind === 'shares') sharesCap += x.capitalAtRisk || 0;
      else if (x.kind === 'leap') leaps += x.capitalAtRisk || 0;
      else if (x.kind === 'spread') spreadsCap += x.capitalAtRisk || 0;
    });

    // Instrument tag on every realised event (v494): 'option' (wheel puts/calls, PMCC short calls, long LEAP sells incl. partial trims),
    // 'share' (share sales) or 'div' (dividends). Tag only: no amount is changed.
    events.forEach(e => { e.instrument = instrumentOf(e.kind); });

    return {
      events,
      open: openOut,
      unpricedCount,
      capitalAtWork: { puts, shares: sharesCap, wheel: puts + sharesCap, leaps, spreads: spreadsCap, total: puts + sharesCap + leaps + spreadsCap }
    };
  }

  // ── Roll-chained (cycle) view of realised option income (v510). Pure post-pass over buildLedger events; the close-date
  // events passed in are never mutated. Only stored links are used (no roll guessing):
  //   wheel: a closer (BTC/STC) and its replacement opener(s) (CSP/STOC) share a rollId (per wheel);
  //   short opts (PMCC calls): child.rolledFrom = parent short leg id. Unlinked rolls stay on their close date.
  // Per roll group: N = closed size, M = replacement size, f = M > 0 && N > 0 ? min(M, N) / N : 0.
  // Each closed slice books (own + carryIn share) × (1 − f) on its date and carries × f into the replacement opener(s), split by size.
  // A replacement releases carryIn × sliceShares / openerShares on each of its own close / expiry / assignment slices;
  // whatever is still open is returned as deferred, so Σ chained amounts + Σ deferred = Σ close-date amounts, to the cent.
  // Dangling links (M = 0) carry nothing; cyclic links are cut (f = 0 for the group that closes the cycle).
  function chainIncomeEvents(events, trades, opts, spreads) {
    const evs = events || [];
    const keyOf = t => t.wheelId || ('tk:' + (t.ticker || ''));
    const groups = {}, nodes = {}, closerGroup = {};
    const G = k => groups[k] || (groups[k] = { N: 0, M: 0, closerIds: {}, cyclic: false, f: 0 });
    (trades || []).forEach(t => {
      if (!t || !t.id || !t.rollId) return;
      const wk = keyOf(t), gk = 'w|' + wk + '|' + t.rollId, sh = Number(t.shares) || 0;
      if (t.action === 'BTC' || t.action === 'STC') {
        const g = G(gk);
        if (!g.closerIds[t.id]) { g.closerIds[t.id] = 1; g.N += sh; }
        closerGroup['w|' + wk + '|' + t.id] = gk;
      } else if (t.action === 'CSP' || t.action === 'STOC') {
        const nk = 'w|' + wk + '|' + t.id;
        if (nodes[nk]) return;
        nodes[nk] = { size: sh, group: gk };
        G(gk).M += sh;
      }
    });
    const legs = (opts || []).filter(l => l && !l.demo && l.id);
    const legById = {};
    legs.forEach(l => { legById[l.id] = l; });
    legs.forEach(l => {
      if (l.side !== 'short' || !l.rolledFrom || l.rolledFrom === l.id) return;
      const gk = 'o|' + l.rolledFrom, g = G(gk), p = legById[l.rolledFrom];
      if (p && p.side === 'short' && !g.closerIds[p.id]) { g.closerIds[p.id] = 1; g.N += +p.qty || 0; closerGroup['o|' + p.id] = gk; }
      const nk = 'o|' + l.id;
      if (nodes[nk]) return;
      nodes[nk] = { size: +l.qty || 0, group: gk };
      g.M += +l.qty || 0;
    });
    const spList = (spreads || []).filter(sp => sp && !sp.demo && sp.id);
    const spById = {};
    spList.forEach(sp => { spById[sp.id] = sp; });
    spList.forEach(sp => {
      if (!sp.rolledFrom || sp.rolledFrom === sp.id) return;
      const gk = "s|" + sp.rolledFrom, g = G(gk), p = spById[sp.rolledFrom];
      if (p && !g.closerIds[p.id]) { g.closerIds[p.id] = 1; g.N += +p.qty || 1; closerGroup["s|" + p.id] = gk; }
      const nk = "s|" + sp.id;
      if (nodes[nk]) return;
      nodes[nk] = { size: +sp.qty || 1, group: gk };
      g.M += +sp.qty || 1;
    });
    // Annotate chain-relevant income events: node (opener it releases carry from) and closer group (roll it carries into).
    const info = evs.map(e => {
      if (!e || e.bucket !== 'income') return null;
      let node = null, rel = 0, gk = null;
      if (e.strategy === 'wheel') {
        if (e.openerShares != null && e.legId != null) {
          node = 'w|' + e.wheelId + '|' + e.legId;
          rel = e.openerShares > 0 ? (Number(e.shares) || 0) / e.openerShares : 1;
        }
        if (e.closerId != null) gk = closerGroup['w|' + e.wheelId + '|' + e.closerId] || null;
      } else if (e.strategy === 'pmcc' && e.legId != null) {
        node = 'o|' + e.legId; rel = 1;
        gk = closerGroup['o|' + e.legId] || null;
      } else if (e.strategy === 'spread' && e.legId != null) {
        node = 's|' + e.legId; rel = 1;
        gk = closerGroup['s|' + e.legId] || null;
      }
      if (node && !nodes[node]) node = null;
      if (!node && !gk) return null;
      return { node, rel, gk };
    });
    const byGroup = {};
    info.forEach((x, i) => { if (x && x.gk) (byGroup[x.gk] = byGroup[x.gk] || []).push(i); });
    // Cycle guard: DFS over node -> nodes it receives carry from; a back edge cuts the receiving node's group.
    const color = {};
    const deps = nk => (byGroup[nodes[nk].group] || []).map(i => info[i].node).filter(Boolean);
    Object.keys(nodes).forEach(start => {
      if (color[start]) return;
      const stack = [[start, deps(start), 0]];
      color[start] = 1;
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top[2] >= top[1].length) { color[top[0]] = 2; stack.pop(); continue; }
        const nx = top[1][top[2]++];
        if (color[nx] === 1) { groups[nodes[top[0]].group].cyclic = true; continue; }
        if (!color[nx]) { color[nx] = 1; stack.push([nx, deps(nx), 0]); }
      }
    });
    Object.values(groups).forEach(g => { g.f = !g.cyclic && g.M > 0 && g.N > 0 ? Math.min(g.M, g.N) / g.N : 0; });
    // carryIn per node, memoised; the visiting set is a second guard so nothing can recurse forever.
    const carry = {}, visiting = {};
    function carryIn(nk) {
      if (carry[nk] != null) return carry[nk];
      const n = nodes[nk], g = n && groups[n.group];
      if (!g || !(g.f > 0) || !(g.M > 0) || visiting[nk]) return 0;
      visiting[nk] = true;
      let c = 0;
      (byGroup[n.group] || []).forEach(i => { c += ownAmount(i) * g.f; });
      visiting[nk] = false;
      carry[nk] = c * (n.size / g.M);
      return carry[nk];
    }
    function relOf(i) { const x = info[i]; return x && x.node ? carryIn(x.node) * x.rel : 0; }
    function ownAmount(i) { return (Number(evs[i].amount) || 0) + relOf(i); }
    const released = {};
    const out = evs.map((e, i) => {
      const x = info[i];
      if (!x) return e;
      const rel = relOf(i);
      if (x.node) released[x.node] = (released[x.node] || 0) + rel;
      const f = x.gk && groups[x.gk] ? groups[x.gk].f : 0;
      if (!rel && !f) return e;
      const own = (Number(e.amount) || 0) + rel, keep = 1 - f;
      return Object.assign({}, e, {
        amount: own * keep,
        grossIn: ((+e.grossIn || 0) + (rel > 0 ? rel : 0)) * keep,
        grossOut: ((+e.grossOut || 0) + (rel < 0 ? -rel : 0)) * keep,
        chained: true,
        chainCarryIn: rel,
        chainCarryOut: own * f,
        closeDateAmount: e.amount
      });
    });
    const deferred = [];
    let deferredTotal = 0, deferredWheel = 0, deferredPmcc = 0, deferredSpread = 0;
    Object.keys(nodes).forEach(nk => {
      const c = carryIn(nk);
      if (!c) return;
      let d = c - (released[nk] || 0);
      if (Math.abs(d) < 1e-9) return;
      const tag = nk.charAt(0), isW = tag === 'w', isS = tag === 's', id = nk.slice(nk.lastIndexOf('|') + 1);
      const src = isW ? (trades || []).find(t => t && t.id === id) : (isS ? spById[id] : legById[id]);
      const strategy = isW ? 'wheel' : (isS ? 'spread' : 'pmcc');
      const ticker = src ? (isW || isS ? src.ticker : src.underlying) || '' : '';
      deferred.push({ legId: id, strategy, wheelId: src ? (isW ? keyOf(src) : (isS ? null : (src.wheelId || null))) : null,
        ticker, amount: d });
      deferredTotal += d;
      if (isW) deferredWheel += d; else if (isS) deferredSpread += d; else deferredPmcc += d;
    });
    return { events: out, deferred, deferredTotal, deferredWheel, deferredPmcc, deferredSpread };
  }

  // v511: the one ledger every realised figure reads. Same as buildLedger, with events swapped for the roll-chained
  // events; the close-date events are kept (closeEvents, index-aligned) only as the broker reconciliation reference.
  function buildChainedLedger(wheels, trades, opts, ctx) {
    const L = buildLedger(wheels, trades, opts, ctx);
    const C = chainIncomeEvents(L.events, trades, opts, ctx && ctx.spreads);
    return Object.assign({}, L, { events: C.events, closeEvents: L.events, deferred: C.deferred,
      deferredTotal: C.deferredTotal, deferredWheel: C.deferredWheel, deferredPmcc: C.deferredPmcc, deferredSpread: C.deferredSpread });
  }
  // v511 read-only broker bridge for a period [from, to] (ISO dates, inclusive; '' = open-ended). Income events only
  // (wheel options + PMCC short calls). chained = closeDate + rolledIn − rolledOut, where rolledIn is chained P&L that
  // arrived from before `from` and rolledOut is P&L of legs closed by `to` that rolled on (later, or into a roll still open).
  function chainBridge(ledger, from, to) {
    const ev = (ledger && ledger.events) || [], ce = (ledger && ledger.closeEvents) || ev;
    let chained = 0, closeDate = 0, before = 0, through = 0;
    ce.forEach((c, i) => {
      if (!c || c.bucket !== 'income') return;
      const e = ev[i] || c, d = String(c.date || '').slice(0, 10);
      const gap = (Number(c.amount) || 0) - (Number(e.amount) || 0);
      if (from && d < from) { before += gap; return; }
      if (to && d > to) return;
      through += gap;
      chained += Number(e.amount) || 0;
      closeDate += Number(c.amount) || 0;
    });
    const r = n => { const v = Math.round(n * 100) / 100; return v === 0 ? 0 : v; };
    return { chained: r(chained), closeDate: r(closeDate), diff: r(chained - closeDate), rolledIn: r(before), rolledOut: r(before + through) };
  }

  function filterEvents(events, filt) {
    filt = filt || {};
    return (events || []).filter(e => {
      if (filt.strategy != null && filt.strategy !== '' && e.strategy !== filt.strategy) return false;
      if (filt.bucket != null && filt.bucket !== '' && e.bucket !== filt.bucket) return false;
      if (filt.ticker != null && filt.ticker !== '' && e.ticker !== filt.ticker) return false;
      if (filt.from != null && filt.from !== '' && (e.date || '').slice(0, 10) < filt.from) return false;
      if (filt.to != null && filt.to !== '' && (e.date || '').slice(0, 10) > filt.to) return false;
      return true;
    });
  }

  function summarizeIncome(events) {
    const inc = (events || []).filter(e => e.bucket === 'income');
    if (!inc.length) return { total: 0, wins: 0, losses: 0, count: 0, wr: null, avgWin: null, avgLoss: null };
    let total = 0, wins = 0, losses = 0, winSum = 0, lossSum = 0;
    inc.forEach(e => {
      total += e.amount;
      if (e.amount >= 0) { wins++; winSum += e.amount; }
      else { losses++; lossSum += -e.amount; }
    });
    const count = inc.length;
    return {
      total: r2(total),
      wins,
      losses,
      count,
      wr: count ? r2(wins / count * 100) : null,
      avgWin: wins ? r2(winSum / wins) : null,
      avgLoss: losses ? r2(lossSum / losses) : null
    };
  }

  function weekKeyUTC(iso) {
    const d = String(iso || '').slice(0, 10);
    const ms = Date.parse(d + 'T00:00:00Z');
    if (isNaN(ms)) return d;
    const dt = new Date(ms);
    const dow = dt.getUTCDay();
    const mondayOff = dow === 0 ? -6 : 1 - dow;
    const mon = new Date(ms + mondayOff * DAY);
    return mon.toISOString().slice(0, 10);
  }

  function periodKey(iso, gran) {
    const d = String(iso || '').slice(0, 10);
    if (gran === 'Day') return d;
    if (gran === 'Week') return weekKeyUTC(d);
    if (gran === 'Month') return d.slice(0, 7);
    return d;
  }

  function normZero(n) {
    const x = r2(n);
    return Object.is(x, -0) ? 0 : x;
  }

  function groupEventsByPeriod(events, opts) {
    opts = opts || {};
    const gran = opts.gran || 'Month';
    const from = opts.from, to = opts.to;
    const buckets = {};
    (events || []).forEach(e => {
      const d = (e.date || '').slice(0, 10);
      if (from && d < from) return;
      if (to && d > to) return;
      const k = periodKey(d, gran);
      if (!buckets[k]) buckets[k] = { gain: 0, loss: 0 };
      if (e.amount >= 0) buckets[k].gain += e.amount;
      else buckets[k].loss += -e.amount;
    });
    let gain = 0, loss = 0;
    const list = Object.keys(buckets).sort().map(key => {
      const g = buckets[key].gain, l = buckets[key].loss;
      gain += g;
      loss += l;
      return { key, gain: normZero(g), loss: normZero(l), net: normZero(g - l) };
    });
    return { buckets: list, gain: normZero(gain), loss: normZero(loss), net: normZero(gain - loss) };
  }

  function weightedAROC(events) {
    let num = 0, den = 0;
    (events || []).forEach(e => {
      if (e.capital > 0 && e.daysHeld > 0) {
        num += e.amount;
        den += e.capital * e.daysHeld;
      }
    });
    if (den <= 0) return null;
    return r2((num / den) * 365 * 100);
  }

  function calcSortino(monthlyNets) {
    const arr = monthlyNets || [];
    if (arr.length < 3) return null;
    const avg = arr.reduce((a, x) => a + x, 0) / arr.length;
    const downsideDev = Math.sqrt(arr.reduce((a, r) => a + (r < 0 ? r * r : 0), 0) / arr.length);
    if (downsideDev === 0 && avg > 0) return Infinity;
    if (downsideDev === 0 && avg <= 0) return 0;
    return r2(avg / downsideDev);
  }

  const OPEN_END = '9999-12-31';

  function isISODate(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  }

  function isoDay(s) {
    return String(s || '').slice(0, 10);
  }

  function monthEndUTC(ym) {
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  }

  function nextYm(ym) {
    let y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    m++;
    if (m > 12) { m = 1; y++; }
    return y + '-' + String(m).padStart(2, '0');
  }

  function earliestTradeYm(trades, opts, spreads) {
    let d = '';
    const consider = x => {
      const s = isoDay(x);
      if (isISODate(s) && (!d || s < d)) d = s;
    };
    (trades || []).forEach(t => consider(t.entered));
    (opts || []).forEach(l => { if (!l.demo) consider(l.entryDate); });
    (spreads || []).forEach(sp => { if (sp && !sp.demo) consider(sp.openDate); });
    return d ? d.slice(0, 7) : '';
  }

  function positionEndForOpenCsp(o, today) {
    const exp = isoDay(o.expiry);
    if (exp && (exp < today || (o.expiredWorthless && exp <= today))) return exp;
    if (o.expiredWorthless && !exp) return isoDay(o.entered) || today;
    return OPEN_END;
  }

  function positionEndForOpt(l, today) {
    const close = isoDay(l.closeDate);
    const exp = isoDay(l.expiry);
    if (l.status === 'open') {
      if (exp && exp < today) return exp;
      return OPEN_END;
    }
    return (isISODate(close) ? close : '') || (isISODate(exp) ? exp : '') || isoDay(l.entryDate);
  }

  // Capital-consuming intervals { start, end, capital } as YYYY-MM-DD.
  // Still-open positions use end = 9999-12-31. Covered calls and PMCC short calls are omitted ($0).
  function buildCapitalIntervals(wheels, trades, opts, ctx) {
    ctx = ctx || {};
    const today = isoDay(ctx.today) || todayUTC();
    const tradesAll = trades || [];
    const optsAll = (opts || []).filter(l => !l.demo);
    const intervals = [];
    const push = (start, end, capital, kind, ticker) => {
      const s = isoDay(start), e = isoDay(end);
      const cap = +capital || 0;
      if (!isISODate(s) || !isISODate(e) || e < s || cap <= 0) return;
      intervals.push({ start: s, end: e, capital: cap, kind, ticker: ticker || '' });
    };

    const groups = {};
    tradesAll.forEach(t => {
      const k = t.wheelId || ('tk:' + (t.ticker || ''));
      (groups[k] = groups[k] || []).push(t);
    });

    Object.entries(groups).forEach(([, rawList]) => {
      let list = normWheelShortStcClosers(rawList.map((t, i) => ({ ...t, id: t.id || ('CI' + i) })));
      const byId = {};
      list.forEach(t => { byId[t.id] = t; });
      const { open, pairs } = walkLegPairs(list);

      Object.entries(pairs).forEach(([cid, ps]) => {
        const c = byId[cid];
        if (!c) return;
        ps.forEach(p => {
          const o = byId[p.legId];
          if (!o || o.action !== 'CSP') return;
          const shares = p.shares || 0;
          push(o.entered, c.entered, (+o.strike || 0) * shares, 'csp', o.ticker || c.ticker);
        });
      });

      open.forEach(o => {
        if (o.action !== 'CSP') return;
        const rem = o._rem > 0 ? o._rem : (Number(o.shares) || 0);
        if (rem <= 0) return;
        push(o.entered, positionEndForOpenCsp(o, today), (+o.strike || 0) * rem, 'csp', o.ticker);
      });

      // FIFO share lots, including open-market buys and standalone (non-wheel) lots.
      const lots = [];
      const flow = list.filter(t => t.action === 'IN' || t.action === 'OUT')
        .slice()
        .sort((a, b) => (a.entered || '').localeCompare(b.entered || '') || (a.action === b.action ? 0 : a.action === 'IN' ? -1 : 1));
      flow.forEach(t => {
        const sh = t.shares || 0, v = t.total || 0;
        if (t.action === 'IN') {
          if (sh > 0) lots.push({ shares: sh, cps: v / sh, date: t.entered || '', ticker: t.ticker });
          return;
        }
        let left = sh;
        while (left > 0 && lots.length) {
          const l = lots[0], take = Math.min(left, l.shares);
          push(l.date, t.entered, take * l.cps, 'shares', l.ticker || t.ticker);
          l.shares -= take;
          left -= take;
          if (l.shares <= 1e-9) lots.shift();
        }
      });
      lots.forEach(l => {
        if (l.shares > 1e-9) push(l.date, OPEN_END, l.shares * l.cps, 'shares', l.ticker);
      });
    });

    optsAll.forEach(l => {
      const start = l.entryDate;
      const ticker = l.underlying || '';
      if (l.side === 'long') {
        push(start, positionEndForOpt(l, today), optCostBasis(l), 'leap', ticker);
        return;
      }
      if (l.side === 'short' && l.type === 'P' && !l.parentLeapId) {
        push(start, positionEndForOpt(l, today), (+l.strike || 0) * MULT * (+l.qty || 0), 'csp', ticker);
      }
      // Covered calls and PMCC short calls: $0 additional collateral, omitted.
    });

    if (SPREADS) {
      ((ctx && ctx.spreads) || []).filter(sp => sp && !sp.demo).forEach(sp => {
        const m = SPREADS.calcSpread(sp, { today });
        if (!(m.maxRisk > 0)) return;
        const end = m.isClosed
          ? (isoDay(sp.closeDate) || isoDay(sp.expiry) || isoDay(sp.openDate))
          : ((isoDay(sp.expiry) && isoDay(sp.expiry) < today) ? isoDay(sp.expiry) : OPEN_END);
        push(sp.openDate, end, m.maxRisk, "spread", sp.ticker || "");
      });
    }

    return intervals;
  }

  function dayDeployedCapital(intervals, d) {
    let morning = 0, afternoon = 0;
    (intervals || []).forEach(p => {
      if (p.start < d && p.end >= d) morning += p.capital;
      if (p.start <= d && (p.end > d || (p.start === d && p.end === d))) afternoon += p.capital;
    });
    return Math.max(morning, afternoon);
  }

  // Monthly peak simultaneous capital for Auto mode. Returns { 'YYYY-MM': peak } from the
  // first trade month through the current month (the current month stops at `today`).
  function monthlyDeployedCapital(wheels, trades, opts, ctx) {
    ctx = ctx || {};
    const today = isoDay(ctx.today) || todayUTC();
    if (!isISODate(today)) return {};
    const todayYm = today.slice(0, 7);
    const intervals = buildCapitalIntervals(wheels, trades, opts, { today, spreads: ctx.spreads });
    const firstYm = earliestTradeYm(trades, opts, ctx.spreads);
    if (!firstYm || firstYm > todayYm) return {};
    const out = {};
    for (let ym = firstYm; ym <= todayYm; ym = nextYm(ym)) {
      const last = ym === todayYm ? today : monthEndUTC(ym);
      const start = ym + '-01';
      let peak = 0;
      if (isISODate(start) && isISODate(last) && last >= start) {
        for (let d = start; d <= last; d = new Date(Date.parse(d + 'T00:00:00Z') + DAY).toISOString().slice(0, 10)) {
          peak = Math.max(peak, dayDeployedCapital(intervals, d));
        }
      }
      out[ym] = r2(peak);
    }
    return out;
  }

  const Ledger = {
    daysBetweenUTC,
    buildLedger,
    chainIncomeEvents,
    buildChainedLedger,
    chainBridge,
    filterEvents,
    summarizeIncome,
    groupEventsByPeriod,
    instrumentOf,
    leapOrderLots,
    leapReplay,
    leapRealisedEvents,
    weightedAROC,
    calcSortino,
    buildCapitalIntervals,
    monthlyDeployedCapital
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Ledger;
  root.OT_LEDGER = Ledger;
})(typeof window !== 'undefined' ? window : globalThis);