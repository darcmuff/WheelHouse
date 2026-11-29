// /tools/wheel-cost-basis-calculator/ UI. Maths lives in calc.js (OT_CALC.wheelBasis).
(function () {
  var C = window.OT_CALC; if (!C) return;
  var $ = function (id) { return document.getElementById(id); };
  var DEFAULT = { contracts: '1', strike: '50', csp: '162', cc: '118', div: '24', days: '74', price: '47.20' };
  var tone = function (n) { return n == null ? 'm' : n > 0 ? 'g' : n < 0 ? 'r' : ''; };
  function dd(id, text, cls, small) { var e = $(id); e.className = cls || ''; e.textContent = text; if (small) { var s = document.createElement('small'); s.textContent = small; e.appendChild(s); } }
  function calc() {
    var v = function (k) { return $('wc-' + k).value; };
    [].forEach.call(document.querySelectorAll('#wc input'), function (i) { i.removeAttribute('aria-invalid'); });
    var r = C.wheelBasis({ contracts: v('contracts'), strike: v('strike'), cspCredits: v('csp'), ccCredits: v('cc'), dividends: v('div'), days: v('days'), price: v('price') });
    var warn = $('o-warn'), msgs = [];
    if (!r.ok) {
      var map = { contracts: ['contracts', 'Contracts must be a whole number of 1 or more.'], strike: ['strike', 'Enter the assigned strike.'], dividends: ['div', 'Dividends can’t be negative.'] };
      r.errors.forEach(function (e) { var m = map[e]; if (!m) return; $('wc-' + m[0]).setAttribute('aria-invalid', 'true'); msgs.push(m[1]); });
      ['o-paid', 'o-be'].forEach(function (id) { $(id).textContent = '—'; $(id).className = 'big m'; });
      ['o-real', 'o-cap', 'o-aroc', 'o-unr', 'o-now'].forEach(function (id) { dd(id, '—', 'm'); });
      warn.textContent = msgs.join(' '); warn.hidden = false; return;
    }
    $('o-paid').textContent = C.money(+v('strike')); $('o-paid').className = 'big';
    $('o-be').textContent = C.money(r.breakeven); $('o-be').className = 'big ' + (r.breakeven < +v('strike') ? 'g' : r.breakeven > +v('strike') ? 'r' : '');
    dd('o-real', C.money(r.realised, true), tone(r.realised));
    dd('o-cap', C.money(r.capital), '', 'strike × ' + r.shares + ' shares');
    var lbl = $('o-aroc-l');
    if (r.aroc != null) { lbl.textContent = 'AROC'; dd('o-aroc', C.pct(r.aroc, 1), tone(r.aroc), C.pct(r.roc, 1) + ' over ' + r.days + ' days'); }
    else if (r.arocNote === 'under-14-days') { lbl.textContent = 'ROC'; dd('o-aroc', C.pct(r.roc, 1), tone(r.roc), 'under 14 days, not annualised'); }
    else { lbl.textContent = 'AROC'; dd('o-aroc', '—', 'm', r.arocNote === 'no-capital' ? 'needs capital above $0' : 'needs days in trade'); }
    if (r.unrealised != null) { dd('o-unr', C.money(r.unrealised, true), tone(r.unrealised), 'at ' + C.money(r.price)); dd('o-now', C.money(r.netNow, true), tone(r.netNow)); }
    else { dd('o-unr', '—', 'm', 'enter a stock price'); dd('o-now', '—', 'm', 'enter a stock price'); }
    if (r.arocNote === 'no-days') msgs.push('Enter the days in trade to see AROC.');
    if (r.arocNote === 'no-capital') msgs.push('With $0 capital at risk there is no return on capital to show.');
    warn.textContent = msgs.join(' '); warn.hidden = !msgs.length;
  }
  $('wc').addEventListener('input', calc);
  $('wc-reset').addEventListener('click', function () { Object.keys(DEFAULT).forEach(function (k) { $('wc-' + k).value = DEFAULT[k]; }); calc(); });
  calc();
})();
