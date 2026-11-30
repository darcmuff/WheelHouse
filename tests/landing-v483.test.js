// landing-v483.test.js — proof-card polish: honest LEAP copy (a sold call never changes Avg Cost), Rolled Chains footer gains
// "Realised -$90.16" (red) above Net P&L (now) so every proof card has 3 rows, duplicate disclaimer gone, honest meta/OG/Twitter
// descriptions, the desktop Roll cue sits on a dark translucent pill over bright carbon, and a negative LEAP recovery bar reads
// "-$X.XX realised · 0% recovered" with an empty fill.
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');
const{extractFn}=require('./extract');
const A=path.join(__dirname,'..','app');const L=fs.readFileSync(path.join(A,'landing.html'),'utf8');const CSS=fs.readFileSync(path.join(A,'app.css'),'utf8');
const card=id=>{const s=L.indexOf(`id="${id}"`);assert.ok(s>0,id);return L.slice(s,L.indexOf('</dl></div>',s)+11);};
const rows=id=>[...card(id).matchAll(/<dt>([^<]*)<\/dt><dd([^>]*)>([^<]*)<\/dd>/g)].map(m=>({k:m[1],cls:m[2],v:m[3]}));
const DESC='Track options Wheels, rolled chains, and LEAPs/PMCCs honestly. Live Net P&amp;L (now), Chain Captured %, and House Money tracking — no broker fake green.';

test('LEAP proof card: exact honest copy, never says a sold call lowers Avg Cost; footer rows make no such claim either',()=>{
  const c=card('proof-house');
  assert.ok(c.includes('<p>Each call you sell against a LEAP—or tranche you trim—lowers what you have left at risk. Breakeven and Net at Risk update with every one, until Net at Risk reaches $0.</p>'));
  assert.doesNotMatch(c,/lowers what it cost|Avg Cost, Breakeven/);
  const r=rows('proof-house');assert.deepEqual(r.map(x=>x.k),['Avg Cost','Breakeven','Net at Risk']);
  r.forEach(x=>assert.doesNotMatch(x.v,/lower|drop|↓|▼/i));
});

test('Rolled Chains proof card: Realised -$90.16 (negative colour) first, then Net P&L (now) +$243.80 and Chain Captured; all three cards have 3 rows',()=>{
  const r=rows('proof-chain');
  assert.deepEqual(r.map(x=>x.k+'|'+x.v),['Realised|-$90.16','Net P&amp;L (now)|+$243.80','Chain Captured|44% of $550']);
  assert.match(r[0].cls,/class="neg"/);assert.match(r[1].cls,/class="pos"/);
  assert.match(L,/\.proof-b dd\.neg\{color:#FF8A8A\}/);assert.match(L,/\.proof-b dd\.pos\{color:#3DDC84\}/);
  ['proof-chain','proof-house','proof-import'].forEach(id=>assert.equal(rows(id).length,3,id));
  // consistent with the NVDA hero card
  assert.match(L,/Realised -\$90\.16/);assert.match(L,/\+\$243\.80/);
});

test('duplicate disclaimer under the proof cards is gone; the showcase caption stays',()=>{
  assert.ok(!L.includes('Figures from the demo'));
  assert.ok(L.includes('Real cards from the live demo.'));
});

test('meta description, og:description and twitter:description are the approved honest line; title/image tags intact',()=>{
  assert.ok(!/Realised P&amp;L only|Realised P&L only/.test(L));
  assert.ok(L.includes(`<meta name="description" content="${DESC}">`));
  assert.ok(L.includes(`<meta property="og:description" content="${DESC}">`));
  assert.ok(L.includes(`<meta name="twitter:description" content="${DESC}">`));
  ['<meta property="og:title" content="OpTrack: Options Wheel Tracker">','<meta property="og:image" content="https://optrack.app/optrack-share.png">',
   '<meta name="twitter:card" content="summary_large_image">','<meta name="twitter:image" content="https://optrack.app/optrack-share.png">',
   '<meta property="og:url" content="https://optrack.app/">'].forEach(t=>assert.ok(L.includes(t),t));
});

test('desktop Roll cue sits on a subtle dark translucent pill (desktop only, so the phone give-way is unchanged); % of chain is white',()=>{
  assert.match(CSS,/@media\(min-width:701px\)\{\.wc>\.rot-header \.rot-roll-cue\{background:rgba\(0,0,0,\.5\);padding:\.1rem \.5rem;border-radius:6px[^}]*\}\}/);
  assert.match(CSS,/\.wc>\.rot-header\{--silver:#fff\}/);
  assert.match(CSS,/\.rot-roll-cue \.rot-roll-pct\{color:var\(--silver\)\}/);
});

test('LEAP recovery bar: negative realised reads "-$X.XX realised · 0% recovered" with a 0% fill (v480)',()=>{
  const{leapRecoverHtml}=new Function(extractFn('fmtMoney')+extractFn('esc')+extractFn('leapRecoverHtml')+'return{leapRecoverHtml};')();
  const h=leapRecoverHtml({houseMoney:false,netAtRisk:2400,recovered:-312.4,recoveredPct:0,houseSurplus:0,openQty:1});
  assert.match(h,/-\$312\.40 realised · 0% recovered/);assert.match(h,/width:0%/);assert.doesNotMatch(h,/class="lc-recover house"/);
  const h2=leapRecoverHtml({houseMoney:false,netAtRisk:2400,recovered:-312.4,recoveredPct:-13,houseSurplus:0,openQty:1});
  assert.match(h2,/width:0%/);
});
