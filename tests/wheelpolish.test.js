// wheelpolish.test.js — v463 Wheel card polish: the "-96% of $669.52 chain" under "+$552.24" audit,
// LEAP-style OTM/ITM, coral Add trade, hidden 0 shares, no redundant "Put open", firmer facts box.
const test=require('node:test');const assert=require('node:assert');
const{extractFn,extractConst}=require('./extract');
const{appJs,appCss}=require('./appsrc');
const JS=appJs(),CSS=appCss();
const fns=['isCredit','walkLegPairs','normWheelShortStcClosers','strikeStep','nearStrike','exactSubset','withInferredRolls','buildRollChain',
  'chainCapturedNow','chainCapturedCard','chainCapturedPopover','wheelNetPnlNow','wheelCurrentValue','wheelCurrentProfit','strikeMoneyness'];
const F=new Function(extractConst('CREDITS')+'\nconst _effRollCache=new WeakMap();\n'+fns.map(extractFn).join('\n')+'\nreturn{'+fns.join(',')+'};')();
const fut=d=>{const x=new Date();x.setUTCDate(x.getUTCDate()+d);return x.toISOString().slice(0,10);};
const ago=d=>fut(-d);

// Synthetic cycle: an earlier put opened and closed for +$1,194.98, then a separate put rolled once.
// Root put $500 credit, rolled (BTC $900 debit) into a new put for $1,069.52 → chain net credit $669.52.
// The live put now costs $1,312.26 to buy back.
function cycle(){
  return[
    {id:'e1',ticker:'XYZ',action:'CSP',strike:120,expiry:ago(60),entered:ago(90),shares:100,premium:13.05,fees:0,total:1305},
    {id:'e2',ticker:'XYZ',action:'BTC',strike:120,expiry:ago(60),entered:ago(70),shares:100,premium:1.1002,fees:0,total:110.02},
    {id:'r0',ticker:'XYZ',action:'CSP',strike:130,expiry:ago(5),entered:ago(40),shares:100,premium:5,fees:0,total:500},
    {id:'r1',ticker:'XYZ',action:'BTC',strike:130,expiry:ago(5),entered:ago(10),shares:100,premium:9,fees:0,total:900,rollId:'R1'},
    {id:'r2',ticker:'XYZ',action:'CSP',strike:130,expiry:fut(5),entered:ago(10),shares:100,premium:10.6952,fees:0,total:1069.52,rollId:'R1'},
  ];
}

test('reproduces +$552.24 Net P&L above a -96% chain: legitimate, the chain excludes $1,194.98 of earlier closed gains',()=>{
  const T=cycle();
  const ch=F.buildRollChain(T,'r2');
  assert.ok(ch,'the live put tips a roll chain');
  assert.deepStrictEqual(ch.trades.map(t=>t.id).sort(),['r0','r1','r2'],'the earlier closed put is NOT in the chain');
  assert.strictEqual(Math.round(ch.net*100)/100,669.52);
  const opt={id:'r2',premium:10.6952,contracts:1,openCredit:1069.52};
  const curVal=F.wheelCurrentValue(opt,13.1226);
  assert.strictEqual(curVal,1312.26);
  const cap=F.chainCapturedNow(ch.net,curVal,ch.trades.length);
  assert.strictEqual(cap.now,-642.74);
  assert.strictEqual(cap.pct,-96,'Math.round(-642.74 / 669.52 × 100) = -96 — no sign or numerator bug');
  // Cycle realised = earlier pair (+1,194.98) + rolled-away leg (500 − 900 = −400)
  const realised=(1305-110.02)+(500-900);
  const net=F.wheelNetPnlNow({realised,hasOpenOption:true,optionPriced:true,openOptionPnl:F.wheelCurrentProfit(opt,curVal),hasOpenShares:false});
  assert.strictEqual(net,552.24);
  assert.strictEqual(Math.round((net-cap.now)*100)/100,1194.98,'the gap is exactly the earlier closed trade');
  // The card label now carries the chain's own dollars, so a green headline never sits over an unexplained red %
  const card=F.chainCapturedCard(cap,net);
  assert.strictEqual(card.text,'Roll -$643 · -96% of $670','v467: compact one-line form');
  assert.ok(card.text.length<=28,'short enough to sit on one line in its column at 1024+');
  assert.strictEqual(card.tone,'r');
  assert.doesNotMatch(card.text,/^-?\d+% of/);
});

test('a chain that IS the whole cycle keeps the short "N% of $X chain" label',()=>{
  const cap=F.chainCapturedNow(200,100,3);
  assert.strictEqual(F.chainCapturedCard(cap,100).text,'50% of $200 chain');
  assert.strictEqual(F.chainCapturedCard(cap).text,'50% of $200 chain');
  assert.strictEqual(F.chainCapturedCard(F.chainCapturedNow(1234.5,100,2),1500).text,'Roll +$1,135 · 92% of $1,235');
  // Hidden rules unchanged: credit <= 0, legs < 2, unpriced open leg
  assert.strictEqual(F.chainCapturedCard(F.chainCapturedNow(-50,10,3),99),null);
  assert.strictEqual(F.chainCapturedNow(200,100,1),null);
  assert.strictEqual(F.chainCapturedNow(200,null,3),null);
});

test('v477: the wheel card builds its header chain cue from chainCapturedNow (metric bar stays cycle-only)',()=>{
  const rw=extractFn('renderRotationWindow');
  assert.match(rw,/chainCueText\(_capNow,'Roll'\)/);
  assert.doesNotMatch(rw,/chainCapturedCard\(_capNow,_netNow\)/);
});

test('strikeMoneyness: LEAP format, correct put and call direction',()=>{
  assert.deepStrictEqual(F.strikeMoneyness(133.6,130,'P').text,'2.8% OTM');
  assert.strictEqual(F.strikeMoneyness(125,130,'P').text,'3.8% ITM');
  assert.strictEqual(F.strikeMoneyness(210,200,'C').text,'5.0% ITM');
  assert.strictEqual(F.strikeMoneyness(190,200,'C').text,'5.0% OTM');
  assert.strictEqual(F.strikeMoneyness(null,200,'C'),null);
  assert.strictEqual(F.strikeMoneyness(100,0,'C'),null);
  assert.doesNotMatch(extractFn('leapSpotHtml'),/strikeMoneyness\(/); // v479: LEAP header uses leapToStrikeHtml (spot denominator)
});

test('wheel header: X% OTM/ITM instead of To Strike, and no "0 shares"',()=>{
  const rw=extractFn('renderRotationWindow');
  assert.doesNotMatch(rw,/To Strike/);
  assert.doesNotMatch(rw,/% OTM|% ITM/); // v478: header reads "±X.X% to strike" via wheelMoneyness
  assert.match(rw,/wheelMoneyness\(rawP,_strike,openLegForDTE\.action==='CSP'\?'P':'C'\)/); // v477: spot denominator, same as To strike
  assert.match(rw,/m\.sharesHeld>0\?`<span class="rot-shares">/);
});

test('Add trade is the coral primary CTA, same as the LEAP card',()=>{
  assert.doesNotMatch(CSS,/\.wc \.trade-body>\.lc-acts \.btn-primary\{background:var\(--text\)/);
  assert.match(extractFn('renderRotationWindow'),/class="btn btn-primary btn-sm" onclick="openPasteTrade/);
});

test('no redundant "Put open" over the stepper; minimised bar keeps its status',()=>{
  assert.match(CSS,/\.wc \.wl-stage-open\{display:none\}/);
  assert.match(extractFn('renderRotationWindow'),/wl-leg/);
  assert.match(JS,/detail=`\$\{kind\} open\$\{k\}\$\{dte\}`/);
});

test('facts box: firmer backing, softer watermark, Net P&L at 600',()=>{
  assert.match(CSS,/\.wc \.wl-facts\{background:rgba\(0,0,0,\.44\)/);
  assert.match(CSS,/\.wc>\.wc-art \.wc-lgw(,\.lcw>\.wc-art \.wc-lgw)?\{opacity:\.7\}/);
  assert.match(CSS,/\.wc \.wl-cur>b\{font-weight:600\}/);
  assert.doesNotMatch(CSS,/\.wc \.wl-cur>b\{font-weight:7/);
});

test('phone tab bar stays strictly Home, Wheels, LEAPs, Spreads',()=>{
  const html=require('./appsrc').appHtml();
  const m=html.match(/<nav id="tabbar">[\s\S]*?<\/nav>/);
  assert.ok(m,'tabbar found');
  // Activity is in the markup for desktop but hidden on phone, leaving exactly three visible tabs
  assert.match(CSS,/#tabbar a\.nav-item\[data-view="log"\]\{display:none\}/);
  const items=(m[0].match(/<a class="nav-item[^"]*" data-view="(?!log")[^"]*"[^>]*>([A-Za-z]+)/g)||[]).map(x=>x.replace(/.*>/,''));
  assert.deepStrictEqual(items,['Home','Wheels','LEAPs','Spreads']);
});

test('wheel header gives way (SAMPLE, then day move) so ⋯ never leaves the card',()=>{
  const fit=extractFn('wheelFitHeader');
  assert.ok(fit.indexOf('.live-phone')<fit.indexOf('.rot-chg'));
  assert.match(extractFn('fitLeapHeaders'),/\.wc>\.rot-header'\)\.forEach\(wheelFitHeader\)/);
  assert.match(extractFn('renderRotationWindow'),/class="rot-chg"/);
  assert.match(CSS,/\.wc>\.rot-header \.lc-away\{display:none!important\}|\.wc>\.rot-header \.lc-away\{/);
});

test('wheel give-way only measures a visible action (never strips the header when nothing is laid out)',()=>{
  const fit=extractFn('wheelFitHeader');
  assert.match(fit,/filter\(vis\)/);
  assert.match(fit,/if\(!acts\|\|leapActsInBounds\(card,acts\)\)return;/);
  assert.doesNotMatch(fit,/leapHeaderActsEl/);
});
