// landing-v482.test.js — hero showcase is the real /demo NVDA rolled chain (green carbon) + META House Money LEAP (blue carbon).
// Figures come from the app's own roll/chain code and the demo price feed; the landing quotes them. Plus: exact subhead on two
// lines at 1280, previews link to /demo with no dead controls, Free/Pro buttons share one baseline, and the NVDA phone header fits at 360.
const test=require('node:test');const assert=require('node:assert/strict');
const http=require('http'),fs=require('fs'),path=require('path'),vm=require('vm');
const{chromium}=require('playwright');
const{extractFn,extractConst}=require('./extract');
const A=path.join(__dirname,'..','app');const DEMO=fs.readFileSync(path.join(A,'demo.js'),'utf8');const L=fs.readFileSync(path.join(A,'landing.html'),'utf8');

function env(host='x.app'){
  class Storage{constructor(){this._m={};}getItem(k){return k in this._m?this._m[k]:null;}setItem(k,v){this._m[k]=String(v);}removeItem(k){delete this._m[k];}}
  const ls=new Storage();
  const P=new Proxy(ls,{ownKeys:()=>Object.keys(ls._m),getOwnPropertyDescriptor:(t,k)=>k in ls._m?{enumerable:true,configurable:true,value:ls._m[k]}:undefined});
  const win={location:{pathname:'/demo',hostname:host,href:'https://'+host+'/demo',origin:'https://'+host,reload(){}},confirm:()=>true,localStorage:P,sessionStorage:new Storage(),fetch:()=>Promise.resolve({ok:true,json:async()=>({})})};
  const ctx={window:win,location:win.location,localStorage:P,Storage,confirm:win.confirm,URL,
    Response:class{constructor(b,o){this.b=b;this.status=(o&&o.status)||200;this.ok=this.status<300;}async json(){return JSON.parse(this.b);}},
    Promise,JSON,Math,Date,setTimeout:(f)=>f(),clearTimeout(){},Object};
  vm.runInNewContext(DEMO,ctx);return{win,ls};
}
const fns=['isCredit','walkLegPairs','normWheelShortStcClosers','strikeStep','nearStrike','exactSubset','withInferredRolls','buildRollChain','isChainTip','chainCapturedNow'];
const F=new Function(extractConst('CREDITS')+'\nconst _effRollCache=new WeakMap();\n'+fns.map(extractFn).join('\n')+'\nreturn{buildRollChain,isChainTip,chainCapturedNow};')();
const r2=n=>Math.round(n*100)/100;
const occ=(tk,exp,strike,cp)=>tk+exp.slice(2,4)+exp.slice(5,7)+exp.slice(8,10)+cp+String(Math.round(strike*1000)).padStart(8,'0');

test('NVDA chain (seed): 2 rolls, live, chain net credit $549.80 > 0, realised -$90.16 < 0, Net P&L (now) > 0 from the demo feed',async()=>{
  const e=env(),d=e.win.OT_DEMO.load();
  const w=d.wheels.find(x=>x.id==='dw-nvdac');assert.ok(w&&w.ticker==='NVDA'&&w.status==='open');
  const trades=d.trades.filter(t=>t.wheelId==='dw-nvdac');assert.equal(trades.length,5);
  // Same rule as the app (isChainTip). 'First CSP with expiry >= today' picks the rolled middle put on Fridays, when fri(-6) lands on today.
  const tip=trades.find(t=>F.isChainTip(trades,t));assert.ok(tip&&tip.strike===165);
  const ch=F.buildRollChain(trades,tip.id);assert.ok(ch);assert.equal(ch.rolls,2);assert.equal(ch.live,true);assert.equal(ch.trades.length,5);
  assert.equal(r2(ch.net),549.80,'chain net credit (premiums less 4¢ fees per leg)');
  const closed=trades.filter(t=>t.id!==tip.id),realised=r2(closed.reduce((s,t)=>s+(t.action==='BTC'?-t.total:t.total),0));
  assert.equal(realised,-90.16,'closed legs: a realised loss');
  const code=occ('NVDA',tip.expiry,tip.strike,'P');
  const j=await (await e.win.fetch('/.netlify/functions/optchain?symbol=NVDA&contracts='+code)).json();
  const c=j.contracts[code];assert.ok(c&&c.last>0&&c.last<tip.premium,'open put priced below its credit');
  const now=F.chainCapturedNow(ch.net,c.last*100,ch.trades.length);
  assert.ok(now.now>0&&now.pct>0&&now.pct<100,'positive Net P&L (now), mid-flight capture: '+JSON.stringify(now));
  assert.equal(r2(now.now),r2(realised+tip.total-c.last*100),'Net P&L (now) = realised + open credit - buy-back');
});

test('META LEAP (seed): two $550 calls, one sold, six calls against them; ids stable; spots and IV known',()=>{
  const e=env(),d=e.win.OT_DEMO.load(),S=e.win.OT_DEMO.spots;
  const m=d.opts.find(o=>o.id==='dl-meta');assert.ok(m&&m.underlying==='META'&&m.strike===550&&m.side==='long'&&m.status==='open');
  assert.equal(JSON.stringify(m.lots.map(l=>[l.type,l.qty,l.price])),JSON.stringify([['buy',2,102],['sell',1,158]]));
  const calls=d.opts.filter(o=>o.parentLeapId==='dl-meta');assert.equal(calls.length,6);assert.ok(calls.every(c=>c.side==='short'&&c.type==='C'&&c.status!=='open'&&c.strike>S.META));
  assert.ok(S.META>m.strike);const ids=d.opts.map(o=>o.id);assert.equal(new Set(ids).size,ids.length,'unique opt ids');
  assert.ok(d.opts.some(o=>o.underlying==='MSFT')&&d.wheels.some(x=>x.id==='dw-intc'),'INTC and MSFT stay in the demo');
});

test('saved demos: the retired dev-only NVDA test wheel is dropped, NVDA chain + META LEAP are added, the visitor\'s own trades stay',()=>{
  const e=env('dev--wheelhouse-tracker.netlify.app'),O=e.win.OT_DEMO,d=O.load();
  const old={wheels:d.wheels.filter(w=>w.id!=='dw-nvdac').concat([{id:'dw-nvda',ticker:'NVDA',status:'open',notes:'Test wheel (dev only)'}]),
    trades:d.trades.filter(t=>t.wheelId!=='dw-nvdac').concat([{id:'dt99',wheelId:'dw-nvda',ticker:'NVDA',action:'CSP'},{id:'mine',wheelId:'dw-ko',ticker:'KO',action:'CSP'}]),
    opts:d.opts.filter(o=>o.id!=='dl-meta'&&o.parentLeapId!=='dl-meta')};
  e.ls._m['optrack-demo:data-v1']=JSON.stringify(old);
  const a=O.load();
  assert.ok(!a.wheels.some(w=>w.id==='dw-nvda')&&!a.trades.some(t=>t.wheelId==='dw-nvda'),'dev test wheel gone');
  assert.equal(a.wheels.filter(w=>w.ticker==='NVDA').length,1);assert.equal(a.trades.filter(t=>t.wheelId==='dw-nvdac').length,5);
  assert.equal(a.opts.filter(o=>o.id==='dl-meta'||o.parentLeapId==='dl-meta').length,7);assert.ok(a.trades.some(t=>t.id==='mine'));
  assert.ok(!/Test wheel \(dev only\)',createdAt/.test(DEMO),'the seed no longer creates it');
});

test('landing: NVDA + META showcase linked to /demo, exact subhead, proof figures match the card alt text',()=>{
  const hero=(L.match(/<section class="hero"[\s\S]*?<\/section>/)||[''])[0];
  const sub=(hero.match(/<p class="sub">([\s\S]*?)<\/p>/)||[])[1]||'';
  assert.equal(sub.replace(/<[^>]+>/g,''),'OpTrack nets every rolled chain into one true number—realised plus open mark-to-market—and tracks LEAP and PMCC House Money until Net at Risk hits $0.');
  assert.ok(sub.includes('<span class="nw">mark-to-market</span>'),'never split mark-to-market at its hyphens');
  assert.ok(/NVDA/.test(hero)&&/META/.test(hero)&&!/INTC|MSFT/.test(L),'NVDA/META only');
  assert.equal((hero.match(/<a (?:class="lx" )?href="\/demo" onclick="otCount\('\/demo'\)" aria-label="Open the live demo"><picture>/g)||[]).length,2,'both previews open /demo');
  const alt=hero.match(/alt="Wheel card for NVDA[^"]*"/)[0]+hero.match(/alt="LEAP card for META[^"]*"/)[0];
  for(const v of ['+$243.80','44% of $550','-$90.16']) assert.ok(alt.includes(v),v);
  for(const v of ['$102.01','$550.00']) assert.ok(alt.includes(v),v);
  const dd=[...L.matchAll(/<dd(?: class="[^"]*")?>([^<]+)<\/dd>/g)].map(m=>m[1]);
  assert.ok(dd.includes('-$90.16')&&dd.includes('+$243.80')&&dd.includes('44% of $550')&&dd.includes('$102.01')&&dd.includes('$550.00')&&dd.includes('$0'));
  for(const f of ['lp-wheel.webp','lp-leap.webp','lp-wheel-m.webp','lp-leap-m.webp'])assert.ok(fs.statSync(path.join(A,'img',f)).size<40000,f);
});

function serve(){return new Promise(r=>{const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/landing.html';if(u==='/demo'||u==='/app'||u==='/app/')u='/index.html';const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
  s.listen(0,'127.0.0.1',()=>r(s));});}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;

test('browser: subhead is two lines at 1280, Start free / Go Pro share a baseline, no NaN on / and /?home',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{for(const route of ['/','/?home']){
    const c=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});await c.route(BLOCK,r=>r.abort());const p=await c.newPage();
    await p.goto(base+route,{waitUntil:'load'});await p.evaluate(()=>document.fonts.ready);
    const r=await p.evaluate(()=>{const s=document.querySelector('.hero .sub'),lh=parseFloat(getComputedStyle(s).lineHeight);
      const f=document.querySelector('#tier-free .btn').getBoundingClientRect(),g=document.getElementById('go-pro').getBoundingClientRect();
      return{lines:Math.round(s.getBoundingClientRect().height/lh),fb:f.bottom,gb:g.bottom,ft:f.top,gt:g.top,nan:/NaN/.test(document.body.innerText)};});
    assert.equal(r.lines,2,route+' subhead lines');assert.ok(Math.abs(r.ft-r.gt)<0.5&&Math.abs(r.fb-r.gb)<0.5,route+' buttons aligned '+JSON.stringify(r));assert.equal(r.nan,false);
    await c.close();}
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});

test('browser /demo: NVDA and META cards show the showcase state; at 360 the rolled NVDA header keeps ⋯ inside the card after quotes land',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    const c=await b.newContext({viewport:{width:1280,height:1600},serviceWorkers:'block'});await c.route(BLOCK,r=>r.abort());const p=await c.newPage();
    await p.goto(base+'/demo',{waitUntil:'load'});await p.waitForFunction(()=>window._db&&window._db.opts&&window._db.opts.length,null,{timeout:20000});
    await p.evaluate(()=>switchView('positions'));
    await p.waitForFunction(()=>{const c=document.querySelector('.wc[data-ticker=NVDA]');return c&&c.querySelector('.rot-roll-pct')&&/\$/.test((c.querySelector('.wl-f.wl-cur b')||{}).textContent||'');},null,{timeout:20000});
    const nv=await p.evaluate(()=>{const c=document.querySelector('.wc[data-ticker=NVDA]');const f=[...c.querySelectorAll('.wl-facts .wl-f')].map(x=>[x.querySelector('span').textContent.trim(),x.querySelector('b').textContent.trim()]);
      return{cue:c.querySelector('.rot-roll-cue').textContent.replace(/\s+/g,' ').trim(),f:Object.fromEntries(f)};});
    assert.match(nv.cue,/^Roll \+\$\d+ · \d+% of \$550$/);assert.equal(nv.f['Realised'],'$0'); // v511: NVDA's -$90.16 rolled leg is chained into the still-open replacement (was close-date -$90.16)assert.match(nv.f['Net P&L (now)'],/^\+\$\d{3}\.\d\d$/);
    await p.evaluate(()=>switchView('options'));
    await p.waitForFunction(()=>!!document.querySelector('.leap-card.lc[data-ticker=META] .lc-recover'),null,{timeout:20000});
    const me=await p.evaluate(()=>{const c=document.querySelector('.leap-card.lc[data-ticker=META]');return{h:c.querySelector('.lc-h').innerText,f:c.querySelector('.lc-facts').innerText.replace(/\s+/g,' '),rec:c.querySelector('.lc-recover').innerText};});
    assert.match(me.h,/HOUSE MONEY/i);assert.match(me.f,/Avg Cost \$102\.01/);assert.match(me.f,/Breakeven \$550\.00/);assert.match(me.f,/Net at Risk \$0 /);assert.match(me.rec,/HOUSE MONEY · \+\$[\d.,]+ locked/);
    await c.close();
    const ph=await b.newContext({viewport:{width:360,height:900},isMobile:true,hasTouch:true,deviceScaleFactor:2,serviceWorkers:'block'});await ph.route(BLOCK,r=>r.abort());const q=await ph.newPage();
    await q.goto(base+'/demo',{waitUntil:'load'});await q.waitForFunction(()=>window._db&&window._db.opts&&window._db.opts.length,null,{timeout:20000});
    await q.evaluate(()=>switchView('positions'));
    await q.waitForFunction(()=>!!document.querySelector('.wc[data-ticker=NVDA] .rot-chg'),null,{timeout:20000});await q.evaluate(()=>document.fonts.ready);await q.waitForTimeout(300);
    const rows=await q.evaluate(()=>[...document.querySelectorAll('.wc')].map(c=>{const m=c.querySelector('.rot-header .card-more'),cr=c.getBoundingClientRect(),mr=m.getBoundingClientRect();
      const kids=[...c.querySelector('.rot-header').children].filter(e=>e.getBoundingClientRect().width>0);
      return{t:c.dataset.ticker,in:mr.width>0&&mr.right<=cr.right+0.5,maxR:Math.max(...kids.map(e=>e.getBoundingClientRect().right)),cardR:cr.right,chgAway:!!c.querySelector('.rot-chg.lc-away'),cue:!!c.querySelector('.rot-roll-cue:not(.lc-away)')};}));
    const n=rows.find(r=>r.t==='NVDA');assert.ok(n,'NVDA card at 360');
    for(const r of rows){assert.ok(r.in,r.t+' ⋯ inside the card');assert.ok(r.maxR<=r.cardR+0.5,r.t+' header content inside the card');}
    assert.equal(n.chgAway,true,'day change gives way first');assert.equal(n.cue,true,'Roll cue stays');
    await ph.close();
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
