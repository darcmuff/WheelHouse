// /tools/rolled-option-calculator/ UI. Maths lives in calc.js (OT_CALC.rolledChain).
(function () {
  var C = window.OT_CALC; if (!C) return;
  var $ = function (id) { return document.getElementById(id); };
  var MAX = 4, MIN = 2;
  var DEFAULT = { ticker: 'AMD', contracts: '1', type: 'put', mark: '1.60',
    legs: [{ strike: '160', premium: '3.20', buyBack: '5.10', fees: '0.65' }, { strike: '155', premium: '2.75', fees: '0.65' }] };
  var box = $('rc-legs');

  function field(k, label, hint, v, id) {
    return '<label class="f">' + label + ' <small>' + hint + '</small><input' + (id ? ' id="' + id + '"' : '') + ' data-k="' + k +
      '" type="number" inputmode="decimal" step="0.01" min="0" value="' + (v == null ? '' : String(v).replace(/"/g, '')) + '"></label>';
  }
  function legHtml(l, i, n, mark) {
    var open = i === n - 1;
    return '<fieldset class="leg" data-leg="' + i + '"><div class="leg-h"><b>Leg ' + (i + 1) + '</b><span class="tag' + (open ? ' o">Open' : '">Rolled') + '</span></div><div class="row r4">' +
      field('strike', 'Strike', '$', l.strike) + field('premium', 'Sold for', '$ / share', l.premium) +
      (open ? field('mark', 'Current mark', 'buy-back $ / share', mark, 'rc-mark') : field('buyBack', 'Bought back', '$ / share', l.buyBack)) +
      field('fees', 'Fees', '$ / contract', l.fees) + '</div></fieldset>';
  }
  function read() {
    var legs = [].map.call(box.querySelectorAll('.leg'), function (fs) {
      var o = {}; [].forEach.call(fs.querySelectorAll('input[data-k]'), function (inp) { o[inp.getAttribute('data-k')] = inp.value; }); return o;
    });
    var mark = legs.length ? legs[legs.length - 1].mark : '';
    return { ticker: $('rc-ticker').value, contracts: $('rc-contracts').value, type: $('rc-type').value, mark: mark, legs: legs };
  }
  function draw(s) {
    box.innerHTML = s.legs.map(function (l, i) { return legHtml(l, i, s.legs.length, s.mark); }).join('');
    $('rc-add').disabled = s.legs.length >= MAX;
    $('rc-del').disabled = s.legs.length <= MIN;
  }
  function set(id, text, cls) { var e = $(id); e.textContent = text; e.className = cls || ''; }
  function setDd(id, text, tone, small) { var e = $(id); e.className = tone || ''; e.innerHTML = ''; e.appendChild(document.createTextNode(text)); if (small) { var s = document.createElement('small'); s.textContent = small; e.appendChild(s); } }
  var tone = function (n) { return n == null ? 'm' : n > 0 ? 'g' : n < 0 ? 'r' : ''; };
  function calc() {
    var s = read();
    [].forEach.call(document.querySelectorAll('#rc input'), function (i) { i.removeAttribute('aria-invalid'); });
    var r = C.rolledChain({ contracts: s.contracts, type: s.type, mark: s.mark, legs: s.legs.map(function (l, i) { return { strike: l.strike, premium: l.premium, buyBack: l.buyBack, fees: l.fees }; }) });
    var warn = $('o-warn'), msgs = [];
    if (!r.ok) {
      r.errors.forEach(function (e) {
        if (e === 'contracts') { $('rc-contracts').setAttribute('aria-invalid', 'true'); msgs.push('Contracts must be a whole number of 1 or more.'); return; }
        var m = /^leg(\d+)\.(\w+)$/.exec(e); if (!m) return;
        var inp = box.querySelector('.leg[data-leg="' + (m[1] - 1) + '"] input[data-k="' + m[2] + '"]'); if (inp) inp.setAttribute('aria-invalid', 'true');
        msgs.push('Leg ' + m[1] + ': ' + (m[2] === 'premium' ? 'enter the price it was sold for.' : m[2] === 'buyBack' ? 'enter the buy-back price.' : 'fees can’t be negative.'));
      });
      ['o-broker', 'o-chain'].forEach(function (id) { set(id, '—', 'big m'); });
      $('o-broker-sub').textContent = ''; $('o-chain-sub').textContent = '';
      ['o-net', 'o-real', 'o-mtm', 'o-cap', 'o-exp', 'o-be', 'o-asg'].forEach(function (id) { setDd(id, '—', 'm'); });
      warn.textContent = msgs.join(' '); warn.hidden = false; return;
    }
    var n = r.legs.length, tk = String(s.ticker || '').trim().toUpperCase();
    set('o-broker', C.money(r.openPnl, true), 'big ' + tone(r.openPnl));
    $('o-broker-sub').textContent = r.openPct != null ? r.openPct + '% of the ' + C.money(r.openCredit) + ' credit kept' : 'Enter the current mark';
    set('o-chain', C.money(r.chainNow, true), 'big ' + tone(r.chainNow));
    $('o-chain-sub').textContent = (tk ? tk + ' · ' : '') + n + ' legs · ' + r.contracts + ' contract' + (r.contracts === 1 ? '' : 's');
    setDd('o-net', C.money(r.chainNetCredit, true), tone(r.chainNetCredit));
    setDd('o-real', C.money(r.realised, true), tone(r.realised));
    setDd('o-mtm', C.money(r.openPnl, true), tone(r.openPnl));
    setDd('o-cap', r.capturedPct != null ? r.capturedPct + '%' : '—', r.capturedPct != null ? tone(r.capturedPct) : 'm',
      r.capturedPct != null ? 'of the ' + C.money(r.chainNetCredit) + ' chain credit' : r.chainNetCredit <= 0 ? 'net-debit chain' : r.mark == null ? 'needs a current mark' : '');
    setDd('o-exp', C.money(r.ifExpires, true), tone(r.ifExpires));
    setDd('o-be', r.breakevenBuyBack != null ? C.money(r.breakevenBuyBack) : '—', r.breakevenBuyBack != null ? '' : 'm', r.breakevenBuyBack != null ? 'per share, chain at $0' : 'no credit left to keep');
    $('o-asg-l').textContent = s.type === 'put' ? 'If assigned' : 'If called away';
    setDd('o-asg', r.assignedBasis != null ? C.money(r.assignedBasis) : '—', r.assignedBasis != null ? '' : 'm', r.assignedBasis != null ? 'cost per share' : s.type === 'put' ? 'enter the open strike' : 'puts only');
    if (r.mark == null) msgs.push('No current mark for the open leg, so Open Leg MTM, Chain Net P&L (now) and Chain Captured % show a dash.');
    if (r.chainNetCredit <= 0) msgs.push('This chain is a net debit: the buy-backs cost more than the credits brought in, so there is no Chain Captured % to show.');
    warn.textContent = msgs.join(' '); warn.hidden = !msgs.length;
  }
  $('rc').addEventListener('input', calc);
  $('rc').addEventListener('change', calc);
  $('rc-add').addEventListener('click', function () {
    var s = read(); if (s.legs.length >= MAX) return;
    var last = s.legs[s.legs.length - 1];
    last.buyBack = s.mark; s.mark = '';
    s.legs.push({ strike: last.strike, premium: '', fees: last.fees });
    draw(s); calc();
    var inp = box.querySelector('.leg:last-child input[data-k="premium"]'); if (inp) inp.focus();
  });
  $('rc-del').addEventListener('click', function () {
    var s = read(); if (s.legs.length <= MIN) return;
    s.legs.pop(); var last = s.legs[s.legs.length - 1]; s.mark = last.buyBack || ''; delete last.buyBack;
    draw(s); calc();
  });
  $('rc-reset').addEventListener('click', function () {
    $('rc-ticker').value = DEFAULT.ticker; $('rc-contracts').value = DEFAULT.contracts; $('rc-type').value = DEFAULT.type;
    draw(JSON.parse(JSON.stringify(DEFAULT))); calc();
  });
  draw(read()); calc();
})();
