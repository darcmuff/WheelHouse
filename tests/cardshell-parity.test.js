// cardshell-parity.test.js — v468: Wheel and LEAP cards share one card shell and one watermark anchor,
// so switching between the Wheels and LEAPs tabs on desktop (and phone) has no visual jump.
const test=require('node:test');const assert=require('node:assert');
const{appCss}=require('./appsrc');
const CSS=appCss().replace(/\/\*[\s\S]*?\*\//g,'');
// Every declaration block whose selector list contains `sel` exactly (top level or inside @media).
function rulesFor(sel){
  const out=[];const re=/([^{}]+)\{([^{}]*)\}/g;let m;
  while((m=re.exec(CSS))){const sels=m[1].replace(/^[\s\S]*@media[^{]*\{/,'').split(',').map(s=>s.trim());if(sels.includes(sel))out.push(m[2]);}
  return out;
}
test('LEAP watermark has no LEAP-only scale, top or right override (same anchor as the Wheel)',()=>{
  for(const b of rulesFor('.lcw .wc-lgw'))assert.doesNotMatch(b,/--s:|(^|;)\s*top:|(^|;)\s*right:/,'LEAP override: '+b);
  for(const b of rulesFor('.lcw .wc-tk'))assert.doesNotMatch(b,/font-size/,'LEAP letters override: '+b);
  // the shared anchor stays pixel-based from the card's top-right, never from the card's height
  const base=rulesFor('.wc-lgw').join(';');
  assert.match(base,/top:calc\(var\(--y\)\*var\(--s\)\*1px\)/);
  assert.match(base,/right:calc\(var\(--x\)\*var\(--s\)\*1px \+ 12%\)/);
  assert.doesNotMatch(base,/bottom:|top:\s*\d+%/);
});
test('LEAP watermark uses the Wheel opacity',()=>{
  assert.ok(rulesFor('.lcw>.wc-art .wc-lgw').some(b=>/opacity:\.7/.test(b)));
  assert.ok(rulesFor('.wc>.wc-art .wc-lgw').some(b=>/opacity:\.7/.test(b)));
});
test('same card surface: carbon texture at the Wheel strength, same fade, same facts backing',()=>{
  const wTex=rulesFor('.rotation-window.wc::after').join(';');
  assert.match(wTex,/opacity:\.85/);
  assert.ok(rulesFor('.lcw>.lc-tex').some(b=>/opacity:\.85/.test(b)));
  assert.ok(!rulesFor('.lcw>.lc-tex').some(b=>/display:none|opacity:\.(?!85)\d+/.test(b)));
  assert.ok(rulesFor('.leap-card.lcw').some(b=>/--v2-fade/.test(b))&&rulesFor('.rotation-window.wc').some(b=>/--v2-fade/.test(b)));
  assert.match(CSS,/\.lcw \.lc-facts\{background:rgba\(0,0,0,\.44\)/);
  assert.match(CSS,/\.wc \.wl-facts\{background:rgba\(0,0,0,\.44\)/);
});
test('same breathing room: trades panel inset and bottom match the Wheel on desktop',()=>{
  assert.match(CSS,/\.wc \.trade-body\{[^}]*margin:0 1\.375rem 1\.375rem/);
  assert.ok(rulesFor('.lcw>.trade-body').some(b=>/margin:0 1\.375rem 1\.375rem!important/.test(b)));
});
test('same card-to-card spacing: LEAP list spaces cards like the Wheel list',()=>{
  assert.ok(rulesFor('.leap-grid>.leap-card.lcw').some(b=>/margin-bottom:1rem/.test(b)));
  assert.ok(rulesFor('.leap-grid>.leap-card.lcw.lc-mini-bar').some(b=>/margin-bottom:0\.625rem/.test(b)));
  assert.match(CSS,/\.wc\.rot-mini-bar\{margin-bottom:0\.625rem\}/);
  assert.match(CSS,/\.rotation-window\.wc\{[^}]*margin-bottom:1rem/);
  assert.ok(rulesFor('.leap-grid').some(b=>/gap:0(;|$)/.test(b)));
});
